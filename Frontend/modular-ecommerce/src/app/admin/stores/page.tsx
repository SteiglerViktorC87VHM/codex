'use client';
import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { fetchWithAuth } from '../../../lib/api';
import Link from 'next/link';

export default function AdminStoresPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [stores, setStores] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Keresési állapot
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');

  // Állapotok a szerkesztéshez
  const [editingStore, setEditingStore] = useState<any>(null);
  const [editForm, setEditForm] = useState({ name: '', slug: '' });

  const loadStores = useCallback(async () => {
    setLoading(true);
    try {
      const storeId = searchParams.get('storeId'); // <--- ÚJ: Kiolvassuk az URL-ből
      const ownerId = searchParams.get('ownerId'); 
      const search = searchParams.get('search');
      
      const queryParts = [];
      if (storeId) queryParts.push(`storeId=${storeId}`); // <--- ÚJ: Hozzáfűzzük a kéréshez
      if (ownerId) queryParts.push(`ownerId=${ownerId}`);
      if (search) queryParts.push(`search=${encodeURIComponent(search)}`);
      
      const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

      const data = await fetchWithAuth(`/store${queryString}`);
      setStores(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Hiba a boltok lekérésekor", error);
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  // Keresés végrehajtása
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const currentQuery = new URLSearchParams(Array.from(searchParams.entries()));
    
    if (searchTerm.trim()) {
      currentQuery.set('search', searchTerm.trim());
    } else {
      currentQuery.delete('search');
    }
    
    router.push(`${pathname}?${currentQuery.toString()}`);
  };

  const handleDelete = async (storeId: string, storeName: string) => {
    if (!confirm(`SZUPERADMIN FIGYELMEZTETÉS!\n\nBiztosan törölni akarod a(z) "${storeName}" nevű boltot? Ez a művelet visszavonhatatlan, és törli a bolt összes termékét, oldalát és rendelését!`)) {
      return;
    }
    try {
      await fetchWithAuth(`/store/${storeId}`, { method: 'DELETE' });
      setStores(stores.filter(s => s.id !== storeId));
      alert('Bolt sikeresen törölve a rendszerből.');
    } catch (err) {
      alert('Hiba történt a törlés során.');
    }
  };

  const openEditModal = (store: any) => {
    setEditingStore(store);
    setEditForm({ name: store.name, slug: store.slug });
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updatedStore = await fetchWithAuth(`/store/${editingStore.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      
      if (updatedStore.error) {
        alert(`Hiba: ${updatedStore.message}`);
        return;
      }

      setStores(stores.map(s => s.id === editingStore.id ? { ...s, ...editForm } : s));
      setEditingStore(null);
    } catch (error) {
      alert('Hiba történt a módosítás során.');
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white relative">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Összes Bolt</h1>
          <p className="text-gray-500 text-sm">A platformon regisztrált összes e-kereskedelmi fiók kezelése.</p>
        </div>
        <div className="px-4 py-2 bg-indigo-900/30 border border-indigo-500/30 rounded-xl text-indigo-300 text-xs font-black uppercase tracking-widest">
          {stores.length} aktív bolt
        </div>
      </div>

      {/* --- KERESŐ SÁV --- */}
      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] p-6 shadow-2xl flex flex-col md:flex-row gap-4 justify-between items-center">
        <form onSubmit={handleSearchSubmit} className="flex w-full md:w-1/2 gap-3">
          <input 
            type="text" 
            placeholder="Keresés név vagy slug (URL) alapján..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="flex-1 bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
          />
          <button 
            type="submit"
            className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black rounded-xl uppercase tracking-widest transition-colors"
          >
            Keresés
          </button>
          {searchParams.get('search') && (
            <button 
              type="button"
              onClick={() => {
                setSearchTerm('');
                const currentQuery = new URLSearchParams(Array.from(searchParams.entries()));
                currentQuery.delete('search');
                router.push(`${pathname}?${currentQuery.toString()}`);
              }}
              className="px-4 py-3 bg-red-900/30 hover:bg-red-900/50 text-red-400 border border-red-500/30 text-xs font-black rounded-xl uppercase tracking-widest transition-colors"
            >
              Törlés
            </button>
          )}
        </form>

        {/* --- ÚJ: VIZUÁLIS VISSZAJELZÉS A SZŰRŐKRŐL --- */}
        <div className="flex gap-2">
          {searchParams.get('storeId') && (
             <div className="text-[10px] text-emerald-400 uppercase tracking-widest font-black border border-emerald-500/30 bg-emerald-900/20 px-4 py-2 rounded-full">
               Kiválasztott Boltra szűrve
             </div>
          )}
          {searchParams.get('ownerId') && (
             <div className="text-[10px] text-emerald-400 uppercase tracking-widest font-black border border-emerald-500/30 bg-emerald-900/20 px-4 py-2 rounded-full">
               Tulajdonosra szűrve
             </div>
          )}
        </div>
      </div>

      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          {loading ? (
             <div className="p-12 text-center text-indigo-400 font-bold animate-pulse text-lg">Adatok frissítése...</div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#000b1a] text-[10px] text-indigo-500 font-black uppercase tracking-[0.2em] border-b border-indigo-900/30">
                  <th className="p-6">Bolt Név & URL</th>
                  <th className="p-6">Tulajdonos</th>
                  <th className="p-6">Regisztráció</th>
                  <th className="p-6 text-right">Műveletek</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {stores.map((store) => (
                  <tr key={store.id} className="border-b border-white/5 hover:bg-white/5 transition-colors group">
                    <td className="p-6">
                      <p className="font-bold text-white text-lg">{store.name}</p>
                      <Link href={`/shop/${store.slug}`} target="_blank" className="text-[10px] text-indigo-400 hover:text-indigo-300 mt-1 font-mono hover:underline">
                        /shop/{store.slug} ↗
                      </Link>
                    </td>
                    <td className="p-6">
                      {store.owner ? (
                        <>
                          <p className="font-bold text-gray-300">{store.owner.username || store.owner.email}</p>
                          <p className="text-[10px] text-gray-500 font-mono mt-1">ID: {store.owner.id.substring(0,8)}</p>
                        </>
                      ) : (
                        <span className="text-xs text-red-400 italic">Nincs tulajdonos (Árva bolt)</span>
                      )}
                    </td>
                    <td className="p-6 text-gray-400 text-xs font-bold">
                      {store.createdAt ? new Date(store.createdAt).toLocaleDateString('hu-HU') : '-'}
                    </td>
                    <td className="p-6 text-right space-x-3">
                      <button 
                        onClick={() => alert('Itt később beléphetsz a bolt vezérlőpultjába Admin módban (Impersonation).')}
                        className="px-4 py-2 bg-slate-800/50 text-gray-300 hover:bg-slate-700 hover:text-white rounded-lg text-xs font-bold transition-all border border-slate-600/50 uppercase"
                      >
                        Kezelés
                      </button>
                      <button 
                        onClick={() => openEditModal(store)}
                        className="px-4 py-2 bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-indigo-500/30 uppercase"
                      >
                        Szerkesztés
                      </button>
                      <button 
                        onClick={() => handleDelete(store.id, store.name)}
                        className="px-4 py-2 bg-red-600/10 text-red-500 hover:bg-red-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-red-500/30 uppercase"
                      >
                        Törlés
                      </button>
                    </td>
                  </tr>
                ))}
                {stores.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-12 text-center text-gray-500 italic">Nincs regisztrált bolt a megadott szűrésekkel.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Sötét Glassmorphic Modál a Szerkesztéshez */}
      {editingStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-[#000b1a] border border-indigo-500/30 p-8 rounded-2xl shadow-2xl w-full max-w-md animate-in zoom-in-95 duration-200">
            <h2 className="text-2xl font-black uppercase italic mb-6 text-indigo-400">Bolt Szerkesztése</h2>
            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Bolt Neve</label>
                <input 
                  type="text" 
                  value={editForm.name}
                  onChange={(e) => setEditForm({...editForm, name: e.target.value})}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">URL Azonosító (Slug)</label>
                <input 
                  type="text" 
                  value={editForm.slug}
                  onChange={(e) => setEditForm({...editForm, slug: e.target.value})}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  required
                />
              </div>
              <div className="flex justify-end space-x-4 mt-8">
                <button 
                  type="button" 
                  onClick={() => setEditingStore(null)}
                  className="px-6 py-3 text-sm font-bold text-gray-400 hover:text-white uppercase tracking-widest transition-colors"
                >
                  Mégse
                </button>
                <button 
                  type="submit" 
                  className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-black rounded-xl uppercase tracking-widest transition-colors shadow-[0_0_20px_rgba(79,70,229,0.4)]"
                >
                  Mentés
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}