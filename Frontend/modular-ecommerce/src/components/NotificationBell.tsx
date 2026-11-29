'use client';
import { useState, useEffect, useRef } from 'react';

interface Notification {
  id: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

// A storeId propot meghagyjuk opcionálisnak, hogy ne törjön el, 
// ha máshol már átadtad neki, de a lekérdezéseknél MÁR NEM HASZNÁLJUK!
export default function NotificationBell({ storeId }: { storeId?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fetchNotifications = async () => {
      const token = localStorage.getItem('token');
      if (!token) return;
      
      try {
        // MINDIG a globális user végpontot hívjuk! (Nincs storeId szűrés)
        const res = await fetch(`http://localhost:3000/notifications/my-notifications`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setNotifications(Array.isArray(data) ? data : []);
        }
      } catch (error) {
        console.error('Hiba az értesítések lekérésekor', error);
      }
    };

    fetchNotifications();
  }, []); // <-- Kivettük a storeId dependenciát is!

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unreadCount = notifications.filter(n => !n.is_read).length;

  const handleToggleBell = async () => {
    const newIsOpen = !isOpen;
    setIsOpen(newIsOpen);

    // Ha kinyitjuk és van olvasatlan, MINDET olvasottá tesszük globálisan
    if (newIsOpen && unreadCount > 0) {
      const token = localStorage.getItem('token');
      try {
        await fetch(`http://localhost:3000/notifications/read-all`, {
          method: 'PATCH',
          headers: { 'Authorization': `Bearer ${token}` }
        });
        setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      } catch (error) {
        console.error('Hiba az olvasottnak jelöléskor', error);
      }
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation(); 
    const token = localStorage.getItem('token');
    try {
      // Egyedi törlés
      const res = await fetch(`http://localhost:3000/notifications/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        setNotifications(prev => prev.filter(n => n.id !== id));
      }
    } catch (error) {
      console.error('Hiba a törlésnél', error);
    }
  };

  const handleDeleteAll = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Biztosan törlöd az összes értesítésedet?')) return;
    
    const token = localStorage.getItem('token');
    try {
      // Globális összes törlése
      const res = await fetch(`http://localhost:3000/notifications/delete-all`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        setNotifications([]); 
        setIsOpen(false); 
      }
    } catch (error) {
      console.error('Hiba az összes törlésénél', error);
    }
  };

  return (
    <div className="relative z-50" ref={dropdownRef}>
      <button 
        onClick={handleToggleBell}
        className="p-3 bg-slate-800/50 hover:bg-slate-700/50 rounded-full transition-colors relative border border-white/5"
      >
        <span className="text-xl">🔔</span>
        {unreadCount > 0 && (
          <span className="absolute top-0 right-0 -mt-1 -mr-1 bg-red-500 text-white text-[9px] font-black w-5 h-5 flex items-center justify-center rounded-full animate-pulse border-2 border-[#000b1a]">
            {unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute top-14 right-0 w-96 bg-[#001529] border border-blue-900/30 shadow-2xl rounded-2xl overflow-hidden animate-in slide-in-from-top-4 fade-in flex flex-col max-h-[400px]">
          <div className="p-4 border-b border-white/5 bg-[#000b1a] flex justify-between items-center shrink-0">
            <h3 className="font-black text-xs uppercase tracking-widest text-blue-400">Értesítések</h3>
            <span className="text-[9px] text-gray-500 uppercase font-bold">{notifications.length} üzenet</span>
          </div>
          
          <div className="overflow-y-auto flex-1 custom-scrollbar">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-500 italic font-bold">Nincsenek értesítések.</div>
            ) : (
              notifications.map(notif => (
                <div key={notif.id} className={`p-4 border-b border-white/5 relative group transition-colors ${notif.is_read ? 'opacity-70 bg-transparent' : 'bg-blue-900/10'}`}>
                  <p className="text-xs text-gray-200 leading-relaxed pr-6">
                    {notif.message}
                  </p>
                  <p className="text-[9px] text-gray-500 uppercase font-black tracking-widest mt-2">
                    {new Date(notif.created_at).toLocaleString('hu-HU')}
                  </p>
                  
                  <button 
                    onClick={(e) => handleDelete(e, notif.id)}
                    className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 text-gray-500 hover:text-red-500 transition-all text-sm"
                    title="Értesítés törlése"
                  >
                    ✖
                  </button>
                </div>
              ))
            )}
          </div>

          {notifications.length > 0 && (
            <div className="p-3 border-t border-white/5 bg-[#000b1a] shrink-0">
              <button 
                onClick={handleDeleteAll}
                className="w-full py-2 bg-red-950/30 text-red-500 hover:bg-red-600 hover:text-white rounded-lg text-[10px] font-black uppercase tracking-widest transition-colors border border-red-900/30"
              >
                🗑 Összes törlése
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}