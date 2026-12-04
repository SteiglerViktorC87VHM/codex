'use client';
import { fetchWithAuth } from '@/src/lib/api';
import { API_URL } from "../../../lib/api-base";
import { useState, useEffect, useRef } from 'react';

type TabType = 'BROADCAST' | 'STORE' | 'USER';
type BroadcastTarget = 'ALL' | 'OWNERS' | 'CUSTOMERS';

interface TargetItem {
  id: string;
  name: string;
  detail: string;
}

function readTargets(value: unknown): { items: TargetItem[]; total: number } {
  if (!value || typeof value !== 'object' || !('items' in value) || !Array.isArray(value.items) ||
      !('total' in value) || typeof value.total !== 'number' || !Number.isSafeInteger(value.total) || value.total < 0) {
    throw new Error('Érvénytelen címzettlista.');
  }
  const items: unknown[] = value.items;
  return { total: value.total, items: items.map(item => {
    if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string' ||
        !('name' in item) || typeof item.name !== 'string' || !('detail' in item) || typeof item.detail !== 'string') {
      throw new Error('Érvénytelen címzett.');
    }
    return { id: item.id, name: item.name, detail: item.detail };
  }) };
}

const recipientLimit = 30;

export default function AdminNotificationCenter() {
  const [activeTab, setActiveTab] = useState<TabType>('BROADCAST');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error', text: string } | null>(null);

  const [broadcastTarget, setBroadcastTarget] = useState<BroadcastTarget>('ALL');

  const [searchQuery, setSearchQuery] = useState('');
  const [recipientPage, setRecipientPage] = useState(1);
  const [searchResult, setSearchResult] = useState<{ key: string; data?: ReturnType<typeof readTargets> }>();
  const [selectedTargets, setSelectedTargets] = useState<TargetItem[]>([]); 
  
  // ÚJ: Lenyíló menü állapota és referenciája a "kattintás kívülre" érzékeléshez
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const queryKey = JSON.stringify([activeTab, searchQuery, recipientPage]);
  const activeResult = searchResult?.key === queryKey ? searchResult : undefined;
  const searchResults = activeResult?.data?.items ?? [];

  useEffect(() => {
    if (activeTab === 'BROADCAST' || !isDropdownOpen) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ kind: activeTab, search: searchQuery, page: String(recipientPage), limit: String(recipientLimit) });
      try {
        const data = readTargets(await fetchWithAuth(`/notifications/recipient-options?${params}`, { signal: controller.signal }));
        if (!controller.signal.aborted) setSearchResult({ key: queryKey, data });
      } catch {
        if (!controller.signal.aborted) setSearchResult({ key: queryKey });
      }
    }, searchQuery ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [activeTab, isDropdownOpen, queryKey, recipientPage, searchQuery]);

  const selectTab = (next: TabType) => {
    if (next === activeTab) return;
    setActiveTab(next);
    setSelectedTargets([]);
    setSearchQuery('');
    setRecipientPage(1);
    setSearchResult(undefined);
    setFeedback(null);
    setIsDropdownOpen(false);
  };

  const toggleSelection = (item: TargetItem) => setSelectedTargets(current =>
    current.some(target => target.id === item.id)
      ? current.filter(target => target.id !== item.id) : [...current, item]);

  const handleSend = async () => {
    if (!message) return alert("Üzenet megadása kötelező!");
    if (activeTab !== 'BROADCAST' && selectedTargets.length === 0) return alert("Válassz ki legalább egy célpontot!");

    setLoading(true);
    setFeedback(null);
    const token = localStorage.getItem('token');
    let url = `${API_URL}/notifications/`;
    let payload = {};

    if (activeTab === 'BROADCAST') {
      url += 'broadcast';
      payload = { target: broadcastTarget, message };
    } else if (activeTab === 'STORE') {
      url += 'send';
      payload = { store_ids: selectedTargets.map(t => t.id), message }; 
    } else if (activeTab === 'USER') {
      url += 'send-users'; 
      payload = { user_ids: selectedTargets.map(t => t.id), message }; 
    }

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const data = await res.json();
        setFeedback({ type: 'success', text: `Sikeres küldés! ${data.count ? `(${data.count} érintett)` : ''}` });
        setMessage('');
        setSelectedTargets([]); 
      } else {
        setFeedback({ type: 'error', text: 'Hiba történt a küldés során.' });
      }
    } catch (error) {
      setFeedback({ type: 'error', text: 'Hálózati hiba!' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-[#001529] rounded-3xl border border-blue-900/30 p-8 shadow-2xl max-w-4xl mx-auto text-white">
      
      {/* FEJLÉC */}
      <div className="mb-8 border-b border-white/10 pb-6">
        <h2 className="text-2xl font-black uppercase tracking-widest text-blue-400 flex items-center gap-3">
          <span>📢</span> Értesítési Központ
        </h2>
        <p className="text-gray-400 text-sm mt-2 font-medium">Küldj tömeges vagy több elemes, célzott üzeneteket.</p>
      </div>

      {/* FÜLEK (TABS) */}
      <div className="flex gap-2 mb-8 bg-[#000b1a] p-1.5 rounded-xl border border-white/5">
        {[
          { id: 'BROADCAST', label: 'Tömeges (Broadcast)' },
          { id: 'STORE', label: 'Célzott Boltok' },
          { id: 'USER', label: 'Célzott Felhasználók' }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => selectTab(tab.id as TabType)}
            className={`flex-1 py-3 text-xs font-black uppercase tracking-widest rounded-lg transition-all ${
              activeTab === tab.id ? 'bg-blue-600 text-white shadow-lg' : 'text-gray-500 hover:text-white hover:bg-white/5'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="space-y-6">
        
        {/* BROADCAST */}
        {activeTab === 'BROADCAST' && (
          <div className="bg-blue-900/10 p-5 rounded-2xl border border-blue-900/20">
            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-4">Kik kapják meg?</label>
            <div className="flex gap-6">
              {[
                { val: 'ALL', label: 'Mindenki a platformon' },
                { val: 'OWNERS', label: 'Csak Bolt Tulajdonosok' },
                { val: 'CUSTOMERS', label: 'Csak Vásárlók' }
              ].map(opt => (
                <label key={opt.val} className="flex items-center gap-2 cursor-pointer text-sm font-medium hover:text-blue-300 transition-colors">
                  <input 
                    type="radio" 
                    checked={broadcastTarget === opt.val} 
                    onChange={() => setBroadcastTarget(opt.val as BroadcastTarget)}
                    className="accent-blue-500 w-4 h-4"
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          </div>
        )}

        {/* MULTI-SELECT KERESŐ (Boltok és Userek) */}
        {activeTab !== 'BROADCAST' && (
          <div className="bg-blue-900/10 p-5 rounded-2xl border border-blue-900/20 relative">
             
             {/* KIVÁLASZTOTT ELEMEK (CHIPS) */}
             {selectedTargets.length > 0 && (
               <div className="mb-4 flex flex-wrap gap-2">
                 {selectedTargets.map(t => (
                   <span key={t.id} className="bg-blue-600/30 border border-blue-500 text-blue-100 px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 animate-in fade-in zoom-in duration-200">
                     {t.name}
                     <button onClick={() => toggleSelection(t)} className="text-blue-400 hover:text-white rounded-full bg-blue-900/50 w-4 h-4 flex items-center justify-center transition-colors">
                       ×
                     </button>
                   </span>
                 ))}
                 <button onClick={() => setSelectedTargets([])} className="text-[10px] uppercase font-black tracking-widest text-red-400 hover:text-red-300 ml-2">
                   Összes törlése
                 </button>
               </div>
             )}

             <label htmlFor="notification-recipient-search" className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-3">
               Célpontok keresése
             </label>
             
             {/* LENYÍLÓ (DROPDOWN) KERESŐ */}
             <div className="relative" ref={dropdownRef}>
               <input 
                 id="notification-recipient-search"
                 type="search"
                 maxLength={120}
                 value={searchQuery}
                 onFocus={() => setIsDropdownOpen(true)}
                 onChange={(e) => {
                   setSearchQuery(e.target.value);
                   setIsDropdownOpen(true);
                   setRecipientPage(1);
                 }}
                 placeholder={activeTab === 'STORE' ? "Keresés bolt neve alapján..." : "Keresés név vagy email alapján..."}
                 className="w-full bg-[#000b1a] border border-blue-900/50 rounded-lg px-4 py-3 text-white text-sm focus:outline-none focus:border-blue-500 transition-colors"
               />

               {/* LEBEGŐ (ABSOLUTE) GÖRGETHETŐ LISTA */}
               {isDropdownOpen && (
                 <div className="absolute top-full left-0 w-full mt-2 max-h-[250px] overflow-y-auto bg-[#001b36] border border-blue-900/50 rounded-xl shadow-2xl z-50 custom-scrollbar animate-in fade-in slide-in-from-top-1 duration-200">
                   {!activeResult ? <div role="status" className="p-4 text-sm">Címzettek betöltése…</div>
                     : !activeResult.data ? <div role="alert" className="p-4 text-sm">A címzettek betöltése sikertelen.</div>
                     : searchResults.length === 0 ? (
                     <div className="p-4 text-center text-xs text-gray-500 font-bold uppercase">Nincs találat</div>
                   ) : (
                     searchResults.map(item => {
                       const isSelected = selectedTargets.some(t => t.id === item.id);
                       return (
                         <label 
                           key={item.id} 
                           className={`flex items-center gap-4 p-3 border-b border-white/5 cursor-pointer transition-colors ${isSelected ? 'bg-blue-900/60' : 'hover:bg-blue-900/30'}`}
                         >
                           <input 
                             type="checkbox" 
                             checked={isSelected}
                             onChange={() => toggleSelection(item)}
                             className="accent-blue-500 w-5 h-5 rounded cursor-pointer"
                           />
                           <div>
                             <p className={`font-bold text-sm ${isSelected ? 'text-blue-300' : 'text-blue-100'}`}>{item.name}</p>
                             <p className="text-[10px] text-gray-500 uppercase tracking-wider">{item.detail}</p>
                           </div>
                         </label>
                       )
                     })
                   )}
                   {activeResult?.data && (recipientPage > 1 || activeResult.data.total > recipientLimit) && (
                     <nav aria-label="Címzettek lapozása" className="flex items-center justify-between p-3 text-sm">
                       <button type="button" disabled={recipientPage === 1} onClick={() => setRecipientPage(page => page - 1)}>Előző</button>
                       <span aria-live="polite">{recipientPage}. oldal</span>
                       <button type="button" disabled={recipientPage * recipientLimit >= activeResult.data.total}
                         onClick={() => setRecipientPage(page => page + 1)}>Következő</button>
                     </nav>
                   )}
                 </div>
               )}
             </div>

          </div>
        )}

        {/* ÜZENET DOBOZ */}
        <div className="bg-[#000b1a] p-1 rounded-2xl border border-blue-900/30 focus-within:border-blue-500 transition-colors relative">
          <textarea 
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Ide írd az értesítés szövegét..."
            className="w-full bg-transparent p-4 min-h-[140px] resize-none outline-none text-gray-200 text-sm leading-relaxed"
          ></textarea>
          <div className="absolute bottom-4 right-4 text-[10px] text-gray-600 font-black uppercase">
            {message.length} karakter
          </div>
        </div>

        {/* VISSZAJELZÉS */}
        {feedback && (
          <div className={`p-4 rounded-xl font-bold text-sm flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2 ${feedback.type === 'success' ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}`}>
            {feedback.type === 'success' ? '✅' : '❌'} {feedback.text}
          </div>
        )}

        {/* KÜLDÉS GOMB */}
        <button 
          onClick={handleSend}
          disabled={loading || !message || (activeTab !== 'BROADCAST' && selectedTargets.length === 0)}
          className="w-full bg-gradient-to-r from-blue-700 to-blue-500 hover:from-blue-600 hover:to-blue-400 disabled:opacity-50 disabled:grayscale text-white font-black uppercase tracking-[0.2em] py-4 rounded-xl shadow-xl shadow-blue-900/30 transition-all flex justify-center items-center gap-2"
        >
          {loading ? 'Küldés folyamatban...' : (
             activeTab === 'BROADCAST' ? 'Tömeges Értesítés Küldése 🚀' : `Értesítés küldése ${selectedTargets.length} kiválasztottnak 🚀`
          )}
        </button>

      </div>
    </div>
  );
}