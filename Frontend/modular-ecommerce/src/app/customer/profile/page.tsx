'use client';

import { ExternalConnections } from '@/src/components/ExternalAuth';
import { fetchWithAuth } from "../../../lib/api";
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function CustomerProfile() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    username: '',
    fullName: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    zip: ''
  });

  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) { router.replace('/login'); return; }

    let currentUserId: string;
    try {
      const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(encoded));
      currentUserId = payload.sub || payload.id;
      if (typeof currentUserId !== 'string' || !currentUserId) throw new Error('Missing account ID');
    } catch {
      localStorage.removeItem('token');
      router.replace('/login');
      return;
    }

    const request = new AbortController();
    fetchWithAuth(`/user/${currentUserId}`, { signal: request.signal, cache: 'no-store' })
      .then(data => {
        if (request.signal.aborted) return;
        setFormData({
          username: data.username || '',
          fullName: data.fullName || '',
          email: data.email || '',
          phone: data.phone || '',
          address: data.address || '',
          city: data.city || '',
          zip: data.zip || '',
        });
        setUserId(currentUserId);
      })
      .catch(() => { if (!request.signal.aborted) setLoadFailed(true); });
    return () => request.abort();
  }, [router]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;

    try {
      const { username, fullName, phone, address, city, zip } = formData;
      await fetchWithAuth(`/user/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ username, fullName, phone, address, city, zip }),
      });
      alert('✅ Profil adatok sikeresen frissítve az adatbázisban!');
    } catch (error) {
      if (!localStorage.getItem('token')) return;
      alert(error instanceof Error ? error.message : 'A profil mentése sikertelen.');
    }
  };

  return (
    <div className="min-h-screen bg-[#000b1a] text-white">
      <nav className="bg-[#001529] border-b border-blue-900/30 px-8 py-4 flex justify-between items-center">
        <button onClick={() => router.push('/customer/dashboard')} className="text-xs font-black text-blue-400 hover:text-white transition-all uppercase">← Vissza</button>
        <h1 className="text-sm font-black tracking-[0.2em] uppercase">Profil Beállítások</h1>
        <div className="w-10"></div>
      </nav>

      <main className="max-w-4xl mx-auto p-6 py-12">
        {loadFailed && <p role="alert">Nem sikerült betölteni a profilt. Frissítsd az oldalt.</p>}
        <form onSubmit={handleSave} className="space-y-12">
          
          <section className="flex flex-col items-center gap-6">
            <div className="relative group">
              <div className="w-32 h-32 bg-slate-800 rounded-full border-4 border-blue-600/30 flex items-center justify-center text-5xl overflow-hidden shadow-2xl transition-all group-hover:border-blue-500">
                👤
              </div>
              <label className="absolute bottom-0 right-0 bg-blue-600 p-2 rounded-full cursor-pointer hover:bg-blue-500 shadow-xl transition-all">
                📷
                <input type="file" className="hidden" />
              </label>
            </div>
            <p className="text-[10px] text-slate-300 font-bold uppercase tracking-widest">Kattints az ikonra a kép módosításához</p>
          </section>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="space-y-6">
              <h3 className="text-blue-400 text-[10px] font-black uppercase tracking-[0.3em] border-b border-blue-900/30 pb-2">Személyes adatok</h3>
              <div>
                <label htmlFor="profile-username" className="block text-[10px] font-bold text-slate-300 uppercase mb-2">Felhasználónév</label>
                <input id="profile-username" type="text" value={formData.username} onChange={e => setFormData({...formData, username: e.target.value})} className="w-full bg-slate-900 border border-slate-800 p-3 rounded-xl outline-none focus:border-blue-500 transition-all text-sm" />
              </div>
              <div>
                <label htmlFor="profile-full-name" className="block text-[10px] font-bold text-slate-300 uppercase mb-2">Teljes név</label>
                <input id="profile-full-name" type="text" autoComplete="name" maxLength={120} value={formData.fullName}
                  onChange={event => setFormData({ ...formData, fullName: event.target.value })}
                  className="w-full rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm focus:border-blue-500" />
              </div>
              <div>
                <label htmlFor="profile-email" className="block text-[10px] font-bold text-slate-300 uppercase mb-2">Email cím</label>
                <input id="profile-email" type="email" disabled value={formData.email} className="w-full bg-slate-900/50 border border-slate-800/50 p-3 rounded-xl text-slate-300 text-sm cursor-not-allowed" />
              </div>
              <div>
                <label htmlFor="profile-phone" className="block text-[10px] font-bold text-slate-300 uppercase mb-2">Telefonszám</label>
                <input id="profile-phone" type="tel" placeholder="+36 30 123 4567" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className="w-full bg-slate-900 border border-slate-800 p-3 rounded-xl outline-none focus:border-blue-500 transition-all text-sm" />
              </div>
            </div>

            <div className="space-y-6">
              <h3 className="text-blue-400 text-[10px] font-black uppercase tracking-[0.3em] border-b border-blue-900/30 pb-2">Szállítási cím</h3>
              <div className="grid grid-cols-3 gap-4">
                <div className="col-span-1">
                  <label htmlFor="profile-zip" className="block text-[10px] font-bold text-slate-300 uppercase mb-2">Irsz.</label>
                  <input id="profile-zip" type="text" placeholder="1234" value={formData.zip} onChange={e => setFormData({...formData, zip: e.target.value})} className="w-full bg-slate-900 border border-slate-800 p-3 rounded-xl outline-none focus:border-blue-500 transition-all text-sm" />
                </div>
                <div className="col-span-2">
                  <label htmlFor="profile-city" className="block text-[10px] font-bold text-slate-300 uppercase mb-2">Város</label>
                  <input id="profile-city" type="text" placeholder="Budapest" value={formData.city} onChange={e => setFormData({...formData, city: e.target.value})} className="w-full bg-slate-900 border border-slate-800 p-3 rounded-xl outline-none focus:border-blue-500 transition-all text-sm" />
                </div>
              </div>
              <div>
                <label htmlFor="profile-address" className="block text-[10px] font-bold text-slate-300 uppercase mb-2">Utca, házszám</label>
                <input id="profile-address" type="text" placeholder="Példa utca 12." value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} className="w-full bg-slate-900 border border-slate-800 p-3 rounded-xl outline-none focus:border-blue-500 transition-all text-sm" />
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-blue-900/30 flex justify-end gap-4">
             <button type="button" onClick={() => router.push('/customer/dashboard')} className="px-8 py-3 text-[10px] font-black uppercase text-slate-300 hover:text-white transition-all">Mégse</button>
             <button type="submit" disabled={!userId} className="px-10 py-3 bg-blue-600 rounded-full text-[10px] font-black uppercase hover:bg-blue-500 transition-all shadow-lg shadow-blue-600/20">Változtatások mentése</button>
          </div>
        </form>
        {userId && <ExternalConnections returnTo="/customer/profile" />}
      </main>
    </div>
  );
}