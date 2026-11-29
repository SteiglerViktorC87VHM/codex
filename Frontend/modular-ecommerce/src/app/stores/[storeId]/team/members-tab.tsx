'use client';
import { useState, useEffect, useCallback } from 'react';
import { fetchWithAuth } from '../../../../lib/api';

export default function MembersTab({ storeId }: { storeId: string }) {
  const [members, setMembers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Meghívó űrlap
  const [inviteEmail, setInviteEmail] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');

  const loadData = useCallback(async () => {
    if (!storeId || storeId === 'undefined') return;

    try {
      const [membersData, rolesData] = await Promise.all([
        fetchWithAuth(`/store-team/store/${storeId}/members`),
        fetchWithAuth(`/store-team/store/${storeId}/roles`)
      ]);
      setMembers(membersData || []);
      setRoles(rolesData || []);
    } catch (e: any) {
      // Csak akkor logolunk konzolba, ha NEM 403-as jogosultság-hiba
      if (e?.status !== 403 && !e?.message?.includes('Forbidden') && !e?.message?.includes('jogosultságod')) {
        console.error(e);
      }
    } finally {
      setLoading(false);
    }
  }, [storeId]);
  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail) return;

    try {
      await fetchWithAuth(`/store-team/store/${storeId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, roleId: selectedRoleId || undefined }),
      });
      setInviteEmail('');
      setSelectedRoleId('');
      loadData();
      alert('Sikeres meghívás!');
    } catch (error: any) {
      alert(error.message || 'Hiba a meghíváskor!');
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!confirm('Biztosan eltávolítod a tagot a boltból?')) return;
    try {
      await fetchWithAuth(`/store-team/store/${storeId}/members/${memberId}`, { method: 'DELETE' });
      loadData();
    } catch (e: any) {
      alert(e.message);
    }
  };

  if (loading) return <div className="text-blue-400 font-bold animate-pulse text-lg">Csapat betöltése...</div>;

  return (
    <div className="space-y-8">
      {/* Meghívó Form */}
      <form onSubmit={handleInvite} className="bg-[#000b1a] p-6 rounded-xl border border-blue-900/50 flex flex-col md:flex-row gap-4 items-end">
        <div className="flex-1 w-full">
          <label htmlFor="invite-member-email" className="text-[10px] text-gray-400 font-black uppercase tracking-widest mb-2 block">Tag Email címe (már regisztrált)</label>
          <input id="invite-member-email"
            type="email" 
            placeholder="pelda@email.hu" 
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            className="w-full bg-[#001529] border border-blue-900/50 rounded-lg p-3 text-sm text-white focus:border-blue-500 focus:outline-none"
            required
          />
        </div>
        <div className="flex-1 w-full">
          <label htmlFor="invite-member-role" className="text-[10px] text-gray-400 font-black uppercase tracking-widest mb-2 block">Szerepkör (Opcionális)</label>
          <select id="invite-member-role"
            value={selectedRoleId}
            onChange={(e) => setSelectedRoleId(e.target.value)}
            className="w-full bg-[#001529] border border-blue-900/50 rounded-lg p-3 text-sm text-white focus:border-blue-500 focus:outline-none"
          >
            <option value="">Nincs speciális jog (csak olvasás)</option>
            {roles.map(r => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white text-xs font-black rounded-lg uppercase tracking-widest transition-colors w-full md:w-auto h-[46px]">
          + Meghívás
        </button>
      </form>

      {/* Tagok Listája */}
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Csapattagok táblázata">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#000b1a] text-[10px] text-blue-500 font-black uppercase tracking-[0.2em] border-b border-blue-900/30">
              <th className="p-4">Felhasználó</th>
              <th className="p-4">Szerepkör</th>
              <th className="p-4">Csatlakozott</th>
              <th className="p-4 text-right">Művelet</th>
            </tr>
          </thead>
          <tbody className="text-sm">
            {members.map((member) => (
              <tr key={member.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                <td className="p-4">
                  <div className="font-bold text-white">{member.user.firstName} {member.user.lastName}</div>
                  <div className="text-xs text-slate-300">{member.user.email}</div>
                </td>
                <td className="p-4">
                  {member.role ? (
                    <span className="px-3 py-1 bg-indigo-900/40 text-indigo-300 border border-indigo-500/30 rounded-full text-[10px] font-black uppercase tracking-widest">
                      {member.role.name}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-300 italic">Nincs kiosztva</span>
                  )}
                </td>
                <td className="p-4 text-gray-400 text-xs font-bold">
                  {new Date(member.joinedAt).toLocaleDateString('hu-HU')}
                </td>
                <td className="p-4 text-right">
                  <button 
                    onClick={() => handleRemoveMember(member.id)}
                    className="px-3 py-1 bg-red-900/30 hover:bg-red-900/50 text-red-400 border border-red-500/30 text-[10px] font-black rounded uppercase tracking-widest transition-colors"
                  >
                    Törlés
                  </button>
                </td>
              </tr>
            ))}
            {members.length === 0 && (
              <tr>
                <td colSpan={4} className="p-8 text-center text-slate-300 italic">Még nincsenek csapattagok meghívva.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}