'use client';
import { useEffect, useState } from 'react';
import EditorDialog from '@/src/components/EditorDialog';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import ListPagination from '../../../components/ListPagination';
import { fetchWithAuth } from '../../../lib/api';
import React from 'react';

export default function AdminUsersPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  
  const [users, setUsers] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [revision, setRevision] = useState(0);
  const requestedPage = Number(searchParams.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const limit = 30;

  const changePage = (next: number) => {
    const query = new URLSearchParams(searchParams.toString());
    query.set('page', String(next));
    router.push(`${pathname}?${query.toString()}`);
  };
  const [loading, setLoading] = useState(true);
  
  // Szöveges keresés állapota
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');

  // Állapotok a szerkesztéshez
  const [editingUser, setEditingUser] = useState<any>(null);
  const [editForm, setEditForm] = useState({ username: '', role: '' });

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    const query = new URLSearchParams(searchParams.toString());
    query.set('page', String(page));
    query.set('limit', String(limit));
    fetchWithAuth(`/user?${query}`, { signal: abort.signal })
      .then(data => {
        if (abort.signal.aborted) return;
        if (!Array.isArray(data.items)) throw new Error('Érvénytelen oldal.');
        setUsers(data.items);
        setTotal(data.total);
      })
      .catch(error => {
        if (abort.signal.aborted) return;
        setUsers([]);
        setTotal(0);
        console.error('Hiba a felhasználók lekérésekor', error);
      })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [searchParams, page, revision]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const currentQuery = new URLSearchParams(Array.from(searchParams.entries()));
    
    if (searchTerm.trim()) {
      currentQuery.set('search', searchTerm.trim());
    } else {
      currentQuery.delete('search');
    }
    
    currentQuery.delete('page');
    router.push(`${pathname}?${currentQuery.toString()}`);
  };

  const handleDeleteUser = async (userId: string, email: string) => {
    if (!confirm(`BIZTONSÁGI FIGYELMEZTETÉS!\n\nBiztosan törölni akarod a(z) ${email} felhasználót? Ez minden hozzá tartozó adatot eltávolíthat!`)) {
      return;
    }
    try {
      const res = await fetchWithAuth(`/user/${userId}/admin-delete`, { method: 'DELETE' });
      
      if (res.error) {
        alert(`Hiba a törlés során: ${res.message}`);
      } else {
        if (users.length === 1 && page > 1) changePage(page - 1);
        else setRevision(value => value + 1);
        alert('Felhasználó sikeresen törölve.');
      }
    } catch (err) {
      alert('Kritikus hiba a törlés során.');
    }
  };

  const openEditModal = (user: any) => {
    setEditingUser(user);
    const initialRole = user.role ? String(user.role).toUpperCase() : 'USER';
    setEditForm({ username: user.username || '', role: initialRole });
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: any = { role: editForm.role };
      
      if (editForm.username && editForm.username.trim() !== '') {
        payload.username = editForm.username.trim();
      }

      const updatedUser = await fetchWithAuth(`/user/${editingUser.id}/admin-update`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      
      if (updatedUser.error) {
        alert(`Hiba: ${updatedUser.message}`);
        return;
      }

      setRevision(value => value + 1);
      setEditingUser(null);
      alert('Felhasználó sikeresen módosítva!');
    } catch (error) {
      alert('Hiba történt a módosítás során.');
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role?.toUpperCase()) {
      case 'ADMIN':
        return <span className="px-3 py-1 bg-pink-900/40 text-pink-400 border border-pink-500/30 rounded-full text-[10px] font-black tracking-widest inline-block">PLATFORM ADMIN</span>;
      case 'STORE_OWNER':
        return <span className="px-3 py-1 bg-indigo-900/40 text-indigo-400 border border-indigo-500/30 rounded-full text-[10px] font-black tracking-widest inline-block">PLATFORM TULAJDONOS</span>;
      default:
        return <span className="px-3 py-1 bg-emerald-900/40 text-emerald-400 border border-emerald-500/30 rounded-full text-[10px] font-black tracking-widest inline-block">VÁSÁRLÓ</span>;
    }
  };

  // --- ÚJ: BOLT SZINTŰ RANGOK MEGJELENÍTÉSE ---
  const getStoreRoleBadges = (user: any) => {
  const badges: React.ReactNode[] = [];

    // 1. Saját boltjai (Ha ő a tulaj)
    if (user.stores && user.stores.length > 0) {
      user.stores.forEach((store: any) => {
        badges.push(
          <span key={`owner-${store.id}`} className="px-3 py-1 bg-blue-900/40 text-blue-400 border border-blue-500/30 rounded-full text-[10px] font-black tracking-widest mt-1 mr-1 inline-block">
            TULAJDONOS ({store.name})
          </span>
        );
      });
    }

    // 2. Csapattagságai
    if (user.storeMembers && user.storeMembers.length > 0) {
      user.storeMembers.forEach((member: any) => {
        const storeName = member.store?.name || 'Ismeretlen bolt';
        const roleName = member.role?.name || 'Csapattag';
        badges.push(
          <span key={`member-${member.id}`} className="px-3 py-1 bg-purple-900/40 text-purple-400 border border-purple-500/30 rounded-full text-[10px] font-black tracking-widest mt-1 mr-1 inline-block">
            {roleName.toUpperCase()} ({storeName})
          </span>
        );
      });
    }

    return badges;
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white relative">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Felhasználók</h1>
          <p className="text-gray-500 text-sm">A platformhoz hozzáférő összes fiók kezelése.</p>
        </div>
        <div className="px-4 py-2 bg-indigo-900/30 border border-indigo-500/30 rounded-xl text-indigo-300 text-xs font-black uppercase tracking-widest">
          {total} fiók
        </div>
      </div>

      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] p-6 shadow-2xl flex flex-col md:flex-row gap-4 justify-between items-center">
        <form onSubmit={handleSearchSubmit} className="flex w-full md:w-1/2 gap-3">
          <input 
            type="text" 
            placeholder="Keresés név, e-mail vagy rang alapján..." 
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
                currentQuery.delete('page');
                router.push(`${pathname}?${currentQuery.toString()}`);
              }}
              className="px-4 py-3 bg-red-900/30 hover:bg-red-900/50 text-red-400 border border-red-500/30 text-xs font-black rounded-xl uppercase tracking-widest transition-colors"
            >
              Törlés
            </button>
          )}
        </form>
        
        {searchParams.get('storeId') && (
           <div className="text-[10px] text-emerald-400 uppercase tracking-widest font-black border border-emerald-500/30 bg-emerald-900/20 px-4 py-2 rounded-full">
             Boltra szűrve
           </div>
        )}
      </div>

      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Felhasználók táblázata">
          {loading ? (
            <div className="p-12 text-center text-indigo-400 font-bold animate-pulse text-lg">Adatok frissítése...</div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#000b1a] text-[10px] text-indigo-300 font-black uppercase tracking-[0.2em] border-b border-indigo-900/30">
                  <th className="p-6">Felhasználó & Email</th>
                  <th className="p-6">Szerepkörök (Platform & Boltok)</th>
                  <th className="p-6">Regisztráció</th>
                  <th className="p-6 text-right">Műveletek</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {users.map((user) => (
                  <tr key={user.id} className="border-b border-white/5 hover:bg-white/5 transition-colors group">
                    <td className="p-6">
                      <p className="font-bold text-white text-lg">{user.username || 'Nincs megadva név'}</p>
                      <p className="text-xs text-gray-400 mt-1 font-mono">{user.email}</p>
                    </td>
                    <td className="p-6 flex flex-col items-start gap-1">
                      {/* 1. Platform Rang (Mindig legfelül) */}
                      {getRoleBadge(user.role)}
                      
                      {/* 2. Bolt szintű rangok listázása */}
                      <div className="flex flex-wrap gap-1 mt-1">
                        {getStoreRoleBadges(user)}
                      </div>
                    </td>
                    <td className="p-6 text-gray-400 text-xs font-bold">
                      {user.createdAt ? new Date(user.createdAt).toLocaleDateString('hu-HU') : '-'}
                    </td>
                    <td className="p-6 text-right space-x-3">
                      <button 
                        onClick={() => openEditModal(user)}
                        className="px-4 py-2 bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-indigo-500/30 uppercase"
                      >
                        Szerkesztés
                      </button>
                      <button 
                        onClick={() => handleDeleteUser(user.id, user.email)}
                        className="px-4 py-2 bg-red-600/10 text-red-500 hover:bg-red-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-red-500/30 uppercase"
                      >
                        Törlés
                      </button>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-12 text-center text-gray-500 italic">Nincs regisztrált felhasználó a rendszerben a megadott szűrésekkel.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <ListPagination page={page} limit={limit} total={total} changePage={changePage} />

      <EditorDialog title="Felhasználó szerkesztése" open={Boolean(editingUser)} onClose={() => setEditingUser(null)}>
        {editingUser && (
          <>
            <div className="mb-6 pb-6 border-b border-indigo-900/30">
              <p className="text-xs text-gray-300 uppercase tracking-widest mb-1">Kiválasztott fiók:</p>
              <p className="text-lg font-mono text-gray-300 wrap-anywhere">{editingUser.email}</p>
            </div>
            
            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label htmlFor="admin-edit-username" className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Felhasználónév</label>
                <input 
                  id="admin-edit-username"
                  type="text"
                  value={editForm.username}
                  onChange={(e) => setEditForm({...editForm, username: e.target.value})}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  placeholder="Nincs megadva"
                />
              </div>
              
              <div>
                <label htmlFor="admin-edit-role" className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Szerepkör</label>
                <select
                  id="admin-edit-role"
                  value={editForm.role}
                  onChange={(e) => setEditForm({...editForm, role: e.target.value})}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
                  required
                >
                  <option value="USER">Vásárló (USER)</option>
                  <option value="STORE_OWNER">Tulajdonos (STORE_OWNER)</option>
                  <option value="ADMIN">Adminisztrátor (ADMIN)</option>
                </select>
              </div>

              <div className="flex justify-end space-x-4 mt-8">
                <button 
                  type="button" 
                  onClick={() => setEditingUser(null)}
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
          </>
        )}
      </EditorDialog>
    </div>
  );
}