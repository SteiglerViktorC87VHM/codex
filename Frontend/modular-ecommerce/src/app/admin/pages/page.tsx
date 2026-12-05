'use client';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import EditorDialog from '@/src/components/EditorDialog';
import { fetchWithAuth } from '../../../lib/api';

interface AdminPage {
  id: string;
  title: string;
  slug: string;
  storeId: string;
}

export default function AdminPagesPage() {
  const storeId = useSearchParams().get('storeId') || '';
  return <AdminPagesList key={storeId} storeId={storeId} />;
}

function AdminPagesList({ storeId }: { storeId: string }) {
  const [pages, setPages] = useState<AdminPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  
  // Állapotok a szerkesztéshez
  const [editingPage, setEditingPage] = useState<AdminPage | null>(null);
  const [editForm, setEditForm] = useState({ title: '', slug: '' });

  useEffect(() => {
    const controller = new AbortController();
    const query = storeId ? `?${new URLSearchParams({ storeId })}` : '';
    fetchWithAuth(`/page${query}`, { signal: controller.signal })
      .then(data => {
        if (!Array.isArray(data)) throw new Error('Invalid page list');
        setPages(data);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [storeId, attempt]);

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Biztosan törlöd a(z) "${title}" oldalt? Ez az összes rajta lévő komponenst is eltünteti!`)) {
      return;
    }
    try {
      await fetchWithAuth(`/page/${id}`, { method: 'DELETE' });
      setPages(current => current.filter(p => p.id !== id));
    } catch (err) {
      alert('Hiba történt a törlés során.');
    }
  };

  const openEditModal = (page: AdminPage) => {
    setEditingPage(page);
    setEditForm({ title: page.title, slug: page.slug });
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPage) return;
    try {
      const updatedPage = await fetchWithAuth(`/page/${editingPage.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      
      // Frissítjük a listát a módosított adatokkal
      setPages(current => current.map(p => p.id === editingPage.id ? { ...p, ...updatedPage } : p));
      setEditingPage(null);
    } catch (error) {
      alert('Hiba történt a módosítás során.');
    }
  };

  if (loading) return <div className="p-8 text-indigo-400 font-bold animate-pulse text-xl">Oldalak betöltése...</div>;
  if (loadError) return (
    <div className="p-8 text-slate-300" role="alert">
      <p>Az oldalak betöltése nem sikerült.</p>
      <button type="button" className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-white" onClick={() => {
        setLoading(true);
        setLoadError(false);
        setAttempt(current => current + 1);
      }}>Újrapróbálkozás</button>
    </div>
  );

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white relative">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Globális Oldalak</h1>
          <p className="text-gray-500 text-sm">Az összes webshop dinamikus aloldalainak áttekintése és moderálása.</p>
        </div>
        <div className="px-4 py-2 bg-indigo-900/30 border border-indigo-500/30 rounded-xl text-indigo-300 text-xs font-black uppercase tracking-widest">
          {pages.length} oldal
        </div>
      </div>

      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#000b1a] text-[10px] text-indigo-500 font-black uppercase tracking-[0.2em] border-b border-indigo-900/30">
              <th className="p-6">Oldal Címe & URL</th>
              <th className="p-6">Bolt ID</th>
              <th className="p-6 text-right">Műveletek</th>
            </tr>
          </thead>
          <tbody className="text-sm">
            {pages.map((page) => (
              <tr key={page.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                <td className="p-6">
                  <p className="font-bold text-white text-lg">{page.title}</p>
                  <p className="text-[10px] text-gray-500 font-mono mt-1">/{page.slug}</p>
                </td>
                <td className="p-6">
                  <span className="text-xs text-indigo-300 font-mono bg-indigo-900/20 px-2 py-1 rounded">
                    {page.storeId.substring(0,8)}
                  </span>
                </td>
                <td className="p-6 text-right space-x-3">
                  <button 
                    onClick={() => openEditModal(page)}
                    className="px-4 py-2 bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-indigo-500/30 uppercase"
                  >
                    Szerkesztés
                  </button>
                  <button 
                    onClick={() => handleDelete(page.id, page.title)}
                    className="px-4 py-2 bg-red-600/10 text-red-500 hover:bg-red-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-red-500/30 uppercase"
                  >
                    Törlés
                  </button>
                </td>
              </tr>
            ))}
            {pages.length === 0 && (
              <tr>
                <td colSpan={3} className="p-12 text-center text-gray-500 italic">Nincsenek létrehozott oldalak.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <EditorDialog title="Oldal szerkesztése" open={!!editingPage} onClose={() => setEditingPage(null)}>
            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label htmlFor="admin-page-title" className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Oldal Címe (Title)</label>
                <input id="admin-page-title"
                  type="text" 
                  value={editForm.title}
                  onChange={(e) => setEditForm({...editForm, title: e.target.value})}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  required
                />
              </div>
              <div>
                <label htmlFor="admin-page-slug" className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">URL Azonosító (Slug)</label>
                <input id="admin-page-slug"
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
                  onClick={() => setEditingPage(null)}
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
      </EditorDialog>
    </div>
  );
}
