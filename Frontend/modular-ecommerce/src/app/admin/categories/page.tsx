'use client';
import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { fetchWithAuth } from '../../../lib/api';

export default function AdminCategoriesPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Keresési állapot
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');

  // Állapotok a szerkesztéshez
  const [editingCategory, setEditingCategory] = useState<any>(null);
  const [editForm, setEditForm] = useState({ name: '', slug: '' });

  const loadCategories = useCallback(async () => {
    setLoading(true);
    try {
      // Szűrők beolvasása az URL-ből (a globális layout vagy a helyi kereső rakta be)
      const storeId = searchParams.get('storeId');
      const search = searchParams.get('search');
      
      const queryParts = [];
      if (storeId) queryParts.push(`storeId=${storeId}`);
      if (search) queryParts.push(`search=${encodeURIComponent(search)}`);
      
      const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

      const data = await fetchWithAuth(`/categories${queryString}`);
      setCategories(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Hiba a kategóriák lekérésekor", error);
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  // Keresés gomb kattintás / Enter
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

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Biztosan törlöd a(z) "${name}" kategóriát? A művelet elutasításra kerül, ha vannak még benne termékek!`)) {
      return;
    }
    try {
      const res = await fetchWithAuth(`/categories/${id}`, { method: 'DELETE' });
      if (res.error) {
        alert(`Hiba: ${res.message}`); 
      } else {
        setCategories(categories.filter(c => c.id !== id));
        alert('Kategória sikeresen törölve.');
      }
    } catch (err) {
      alert('Kritikus hiba a törlés során.');
    }
  };

  const openEditModal = (cat: any) => {
    setEditingCategory(cat);
    setEditForm({ name: cat.name, slug: cat.slug });
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updatedCat = await fetchWithAuth(`/categories/${editingCategory.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      
      if (updatedCat.error) {
        alert(`Hiba: ${updatedCat.message}`);
        return;
      }

      setCategories(categories.map(c => c.id === editingCategory.id ? { ...c, ...editForm } : c));
      setEditingCategory(null);
    } catch (error) {
      alert('Hiba történt a módosítás során.');
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white relative">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Összes Kategória</h1>
          <p className="text-gray-500 text-sm">A platformon lévő összes termékkategória áttekintése és moderálása.</p>
        </div>
        <div className="px-4 py-2 bg-indigo-900/30 border border-indigo-500/30 rounded-xl text-indigo-300 text-xs font-black uppercase tracking-widest">
          {categories.length} kategória
        </div>
      </div>

      {/* --- KERESŐ SÁV ÉS SZŰRŐK VIZUÁLIS VISSZAJELZÉSE --- */}
      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] p-6 shadow-2xl flex flex-col md:flex-row gap-4 justify-between items-center">
        <form onSubmit={handleSearchSubmit} className="flex w-full md:w-1/2 gap-3">
          <input 
            type="text" 
            placeholder="Keresés kategória neve vagy URL (slug) alapján..." 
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

        {/* Visszajelzés a bolt szűrőről */}
        <div className="flex gap-2">
          {searchParams.get('storeId') && (
             <div className="text-[10px] text-emerald-400 uppercase tracking-widest font-black border border-emerald-500/30 bg-emerald-900/20 px-4 py-2 rounded-full">
               Boltra szűrve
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
                  <th className="p-6">Kategória Név & URL</th>
                  <th className="p-6">Hozzárendelt Bolt</th>
                  <th className="p-6 text-right">Műveletek</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {categories.map((cat) => (
                  <tr key={cat.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                    <td className="p-6">
                      <p className="font-bold text-white text-lg">{cat.name}</p>
                      <p className="text-[10px] text-gray-500 font-mono mt-1">/{cat.slug}</p>
                    </td>
                    <td className="p-6">
                      {cat.store ? (
                        <span className="text-xs text-indigo-300 font-mono bg-indigo-900/20 px-2 py-1 rounded">Store: {cat.store.name || cat.store.id.substring(0,8)}</span>
                      ) : (
                        <span className="text-xs text-red-400 italic">Árva kategória</span>
                      )}
                    </td>
                    <td className="p-6 text-right space-x-3">
                      <button 
                        onClick={() => openEditModal(cat)}
                        className="px-4 py-2 bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-indigo-500/30 uppercase"
                      >
                        Szerkesztés
                      </button>
                      <button 
                        onClick={() => handleDelete(cat.id, cat.name)}
                        className="px-4 py-2 bg-red-600/10 text-red-500 hover:bg-red-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-red-500/30 uppercase"
                      >
                        Törlés
                      </button>
                    </td>
                  </tr>
                ))}
                {categories.length === 0 && (
                  <tr>
                    <td colSpan={3} className="p-12 text-center text-gray-500 italic">Nincs kategória a megadott szűrésekkel.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Sötét Glassmorphic Modál a Szerkesztéshez */}
      {editingCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-[#000b1a] border border-indigo-500/30 p-8 rounded-2xl shadow-2xl w-full max-w-md animate-in zoom-in-95 duration-200">
            <h2 className="text-2xl font-black uppercase italic mb-6 text-indigo-400">Kategória Szerkesztése</h2>
            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Kategória Neve</label>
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
                  onClick={() => setEditingCategory(null)}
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