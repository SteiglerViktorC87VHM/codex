'use client';
import { useState, useEffect, useCallback } from 'react';
import { fetchWithAuth } from '../../../../lib/api';

const INITIAL_ROLE_FORM = {
  name: '',
  description: '',
  canManageOrders: false,
  canManageProducts: false,
  canEditBuilder: false,
  canManageTeam: false,
  canManagePlugins: false,
  canManageAnalytics: false,
  canManageStore: false,
  canManageCustomers: false,
  canManageReviews: false,
  canViewAuditLogs: false,
};

const PERMISSION_OPTIONS = [
  { key: 'canManageOrders', label: '🛒 Rendelés Kezelés' },
  { key: 'canManageProducts', label: '📦 Termék Kezelés' },
  { key: 'canEditBuilder', label: '🎨 Page Builder' },
  { key: 'canManageTeam', label: '👥 Csapat Kezelés' },
  { key: 'canManagePlugins', label: '🔌 Bővítmények & API' },
  { key: 'canManageAnalytics', label: '📈 Analitika' },
  { key: 'canManageStore', label: '⚙️ Bolt Alapadatok' },
  { key: 'canManageCustomers', label: '📢 Vásárlók & Hírlevél' },
  { key: 'canManageReviews', label: '⭐ Értékelések Kezelés' },
  { key: 'canViewAuditLogs', label: '🛡️ Tevékenységnapló megtekintése' },
] as const;

export default function RolesTab({ storeId }: { storeId: string }) {
  const [roles, setRoles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [newRole, setNewRole] = useState(INITIAL_ROLE_FORM);

  const loadRoles = useCallback(async () => {
    if (!storeId || storeId === 'undefined') return;

    try {
      const data = await fetchWithAuth(`/store-team/store/${storeId}/roles`);
      setRoles(data || []);
    } catch (e: any) {
      if (
        e?.status !== 403 &&
        !e?.message?.includes('Forbidden') &&
        !e?.message?.includes('jogosultságod')
      ) {
        console.error(e);
      }
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    loadRoles();
  }, [loadRoles]);

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRole.name.trim()) return alert('A rang neve kötelező!');

    try {
      await fetchWithAuth(`/store-team/store/${storeId}/roles`, {
        method: 'POST',
        body: JSON.stringify(newRole),
      });
      setNewRole(INITIAL_ROLE_FORM);
      loadRoles();
    } catch (error: any) {
      alert(error.message || 'Hiba a létrehozáskor!');
    }
  };

  const handleDeleteRole = async (roleId: string) => {
    if (!confirm('Biztosan törlöd ezt a szerepkört? A hozzárendelt tagok elveszítik a jogaikat!'))
      return;
    try {
      await fetchWithAuth(`/store-team/store/${storeId}/roles/${roleId}`, { method: 'DELETE' });
      loadRoles();
    } catch (e: any) {
      alert(e.message);
    }
  };

  if (loading)
    return (
      <div className="text-blue-400 font-bold animate-pulse text-lg">
        Szerepkörök betöltése...
      </div>
    );

  return (
    <div className="space-y-8">
      {/* Űrlap új ranghoz */}
      <form
        onSubmit={handleCreateRole}
        className="bg-[#000b1a] p-6 rounded-xl border border-blue-900/50 space-y-4"
      >
        <h3 className="text-sm font-black text-blue-400 uppercase tracking-widest">
          Új Szerepkör Létrehozása
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <input
            type="text"
            placeholder="Rang neve (pl. Raktáros)"
            value={newRole.name}
            onChange={(e) => setNewRole({ ...newRole, name: e.target.value })}
            className="bg-[#001529] border border-blue-900/50 rounded-lg p-3 text-sm text-white focus:border-blue-500 focus:outline-none"
            required
          />
          <input
            type="text"
            placeholder="Rövid leírás (opcionális)"
            value={newRole.description}
            onChange={(e) => setNewRole({ ...newRole, description: e.target.value })}
            className="bg-[#001529] border border-blue-900/50 rounded-lg p-3 text-sm text-white focus:border-blue-500 focus:outline-none"
          />
        </div>

        {/* JOGOSULTSÁGOK (PIPÁK) */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-4">
          {PERMISSION_OPTIONS.map((perm) => (
            <label
              key={perm.key}
              className="flex items-center gap-2 cursor-pointer p-2 bg-[#001529]/50 rounded-lg border border-blue-900/30 hover:border-blue-500/50 transition-colors"
            >
              <input
                type="checkbox"
                checked={newRole[perm.key]}
                onChange={(e) => setNewRole({ ...newRole, [perm.key]: e.target.checked })}
                className="w-4 h-4 text-blue-600 rounded bg-slate-800 border-slate-600 focus:ring-blue-600"
              />
              <span className="text-xs font-bold text-gray-300">{perm.label}</span>
            </label>
          ))}
        </div>

        <button
          type="submit"
          className="w-full mt-4 px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white text-xs font-black rounded-xl uppercase tracking-widest transition-colors"
        >
          + Rang Mentése
        </button>
      </form>

      {/* Létező rangok listája */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {roles.map((role) => {
          const activePerms = PERMISSION_OPTIONS.filter((perm) => Boolean(role[perm.key]));

          return (
            <div
              key={role.id}
              className="bg-[#000b1a] border border-blue-900/30 rounded-xl p-5 relative group"
            >
              <button
                onClick={() => handleDeleteRole(role.id)}
                className="absolute top-4 right-4 text-red-500 hover:bg-red-500/20 p-2 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                title="Törlés"
              >
                🗑️
              </button>
              <h4 className="text-lg font-black text-white">{role.name}</h4>
              {role.description && (
                <p className="text-xs text-gray-500 mt-1">{role.description}</p>
              )}

              <div className="flex flex-wrap gap-2 mt-4">
                {activePerms.length > 0 ? (
                  activePerms.map((perm) => (
                    <span
                      key={perm.key}
                      className="px-2 py-1 bg-emerald-900/30 text-emerald-400 border border-emerald-500/30 rounded text-[9px] font-black uppercase"
                    >
                      {perm.label}
                    </span>
                  ))
                ) : (
                  <span className="px-2 py-1 bg-gray-800 text-gray-500 border border-gray-600 rounded text-[9px] font-black uppercase">
                    Csak olvasási jog
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {roles.length === 0 && (
          <div className="col-span-2 text-center text-gray-500 p-8 border border-dashed border-blue-900/50 rounded-xl">
            Még nincsenek egyedi szerepkörök létrehozva.
          </div>
        )}
      </div>
    </div>
  );
}
