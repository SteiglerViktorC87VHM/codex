'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { fetchWithAuth } from '@/src/lib/api';
import ForbiddenAccess from '@/src/components/ForbiddenAccess';

interface AuditActor {
  id: string;
  username: string;
  email: string | null;
  roleLabel: string;
}

interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorName?: string;
  actorEmail?: string | null;
  actorRole?: string | null;
  storeId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, any>;
  createdAt: string;
}

const ACTION_LABELS: Record<string, { label: string; badge: string }> = {
  PRODUCT_CREATED: {
    label: 'Termék létrehozva',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  PRODUCT_UPDATED: {
    label: 'Termék módosítva',
    badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  },
  PRODUCT_DELETED: {
    label: 'Termék törölve',
    badge: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
  PLUGIN_INSTALLED: {
    label: 'Plugin telepítve',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  PLUGIN_UPDATED: {
    label: 'Plugin módosítva',
    badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  },
  PLUGIN_UNINSTALLED: {
    label: 'Plugin eltávolítva',
    badge: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
  ORDER_STATUS_CHANGED: {
    label: 'Rendelés státusz váltás',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  ORDER_UPDATED: {
    label: 'Rendelés módosítva',
    badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  },
  ORDER_DELETED: {
    label: 'Rendelés törölve',
    badge: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
  STORE_ROLE_CREATED: {
    label: 'Szerepkör létrehozva',
    badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  },
  STORE_ROLE_DELETED: {
    label: 'Szerepkör törölve',
    badge: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
  STORE_MEMBER_INVITED: {
    label: 'Csapattag hozzáadva',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  STORE_MEMBER_REMOVED: {
    label: 'Csapattag eltávolítva',
    badge: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
  STORE_MARKETING_SENT: {
    label: 'Marketing üzenet kiküldve',
    badge: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
  },
  REVIEW_CREATED: {
    label: 'Értékelés létrehozva',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  REVIEW_UPDATED: {
    label: 'Értékelés módosítva',
    badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  },
  REVIEW_DELETED: {
    label: 'Értékelés törölve',
    badge: 'bg-red-500/15 text-red-300 border-red-500/30',
  },
  REVIEW_STORE_REPLIED: {
    label: 'Bolti válasz értékelésre',
    badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  },
  REVIEW_FLAGGED: {
    label: 'Értékelés jelentve',
    badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  },
  REVIEW_FLAG_RESOLVED: {
    label: 'Jelentés elbírálva',
    badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  },
};

const ENTITY_OPTIONS = [
  { value: '', label: 'Minden terület' },
  { value: 'PRODUCT', label: 'Termékek' },
  { value: 'order', label: 'Rendelések' },
  { value: 'INSTALLED_PLUGIN', label: 'Pluginok' },
  { value: 'STORE_ROLE', label: 'Szerepkörök' },
  { value: 'STORE_MEMBER', label: 'Csapattagok' },
  { value: 'STORE_MARKETING', label: 'Marketing értesítések' },
  { value: 'REVIEW', label: 'Értékelések' },
];

function getActorDisplayName(log: AuditLogEntry): string {
  return (
    log.actorName ||
    log.actorEmail ||
    log.metadata?.actorEmail ||
    (log.actorUserId ? `User (${log.actorUserId.slice(0, 8)})` : 'Rendszer / Ismeretlen')
  );
}

function summarizeLog(log: AuditLogEntry): string {
  const m = log.metadata || {};
  switch (log.action) {
    case 'PRODUCT_CREATED':
      return `Új termék: "${m.productName || 'Ismeretlen'}" (${Number(m.price ?? 0).toLocaleString('hu-HU')} Ft, ${m.stock ?? 0} db)`;
    case 'PRODUCT_UPDATED': {
      const changedKeys = Object.keys(m.changes || {});
      return `Termék: "${m.productName || log.entityId}" — módosított mezők: ${changedKeys.length > 0 ? changedKeys.join(', ') : 'nincs eltérés'}`;
    }
    case 'PRODUCT_DELETED':
      return `Törölt termék: "${m.productName || m.deletedSnapshot?.name || log.entityId}"`;
    case 'PLUGIN_INSTALLED':
      return `Telepített plugin: ${m.pluginName || m.pluginIdentifier || m.pluginId}`;
    case 'PLUGIN_UPDATED': {
      const changedKeys = Object.keys(m.changes || {});
      return `Plugin: ${m.pluginName || m.pluginId} (${changedKeys.join(', ') || 'beállítás'})`;
    }
    case 'PLUGIN_UNINSTALLED':
      return `Eltávolított plugin: ${m.pluginName || m.pluginId}`;
    case 'ORDER_STATUS_CHANGED':
      return `Rendelés #${(log.entityId || '').slice(0, 8)}: ${m.previousStatus} → ${m.newStatus}`;
    case 'ORDER_UPDATED':
      return `Rendelés #${(log.entityId || '').slice(0, 8)} módosítva (${(m.updatedFields || []).join(', ')})`;
    case 'ORDER_DELETED':
      return `Rendelés #${(log.entityId || '').slice(0, 8)} törölve (${Number(m.deletedSnapshot?.total ?? 0).toLocaleString('hu-HU')} Ft)`;
    case 'STORE_ROLE_CREATED':
      return `Új szerepkör: "${m.roleName}"`;
    case 'STORE_ROLE_DELETED':
      return `Törölt szerepkör: "${m.roleName}"`;
    case 'STORE_MEMBER_INVITED':
      return `Meghívott tag: ${m.invitedUsername || m.invitedEmail} (${m.roleName || 'Alapértelmezett rang'})`;
    case 'STORE_MEMBER_REMOVED':
      return `Eltávolított tag: ${m.removedUsername || m.removedEmail}`;
    case 'STORE_MARKETING_SENT':
      return `Promóciós üzenet (${m.recipientCount ?? 0} címzett): "${m.message}"`;
    case 'REVIEW_CREATED':
      return `${m.rating}★ értékelés írva${m.title ? `: "${m.title}"` : ''}`;
    case 'REVIEW_UPDATED':
      return `Értékelés szerkesztve (termék: ${(m.productId || '').slice(0, 8)})`;
    case 'REVIEW_DELETED':
      return `Értékelés törölve (termék: ${(m.productId || '').slice(0, 8)})`;
    case 'REVIEW_STORE_REPLIED':
      return `Bolti válasz: "${m.storeReply}"`;
    case 'REVIEW_FLAGGED':
      return `Értékelés jelentve moderációra — ok: "${m.reason}"`;
    case 'REVIEW_FLAG_RESOLVED':
      return `Jelentés elbírálva (${m.resolution === 'DELETED' ? 'értékelés törölve' : 'jelentés elutasítva'})`;
    default:
      return `${log.entityType} (${log.entityId || '-'})`;
  }
}

export default function StoreAuditLogsPage() {
  const params = useParams();
  const storeId =
    typeof params.storeId === 'string'
      ? params.storeId
      : Array.isArray(params.storeId)
        ? params.storeId[0]
        : '';
  return <StoreAuditLogsPageContent key={`${storeId}`} storeId={storeId} />;
}

function StoreAuditLogsPageContent({ storeId }: { storeId: string }) {

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [actors, setActors] = useState<AuditActor[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [selectedEntityType, setSelectedEntityType] = useState<string>('');
  const [searchText, setSearchText] = useState<string>('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!storeId) return;

    let active = true;
    const loadAuditLogs = async () => {
      setLoading(true);
      setIsForbidden(false);
      setLogs([]);
      setActors([]);

      try {
        const data = await fetchWithAuth(`/audit-logs/store/${storeId}?limit=250`, { cache: "no-store" });
        if (!active) return;
        if (!data) throw new Error("A napló betöltése sikertelen.");

        if (Array.isArray(data)) {
          setLogs(data);
        } else {
          setLogs(Array.isArray(data?.logs) ? data.logs : []);
          if (Array.isArray(data?.actors)) {
            setActors(data.actors);
          }
        }
      } catch (err: any) {
        if (!active) return;
        if (
          err?.status === 403 ||
          err?.statusCode === 403 ||
          err?.message?.includes('Forbidden') ||
          err?.message?.includes('jogosultságod')
        ) {
          setIsForbidden(true);
        } else {
          setLoadError(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadAuditLogs();
    return () => { active = false; };
  }, [storeId]);

  const actorOptions = useMemo(() => {
    if (actors.length > 0) return actors;

    const map = new Map<string, AuditActor>();
    for (const log of logs) {
      if (!log.actorUserId) continue;
      if (!map.has(log.actorUserId)) {
        map.set(log.actorUserId, {
          id: log.actorUserId,
          username: getActorDisplayName(log),
          email: log.actorEmail || log.metadata?.actorEmail || null,
          roleLabel: log.actorRole || 'Felhasználó',
        });
      }
    }
    return Array.from(map.values());
  }, [actors, logs]);

  const filteredLogs = useMemo(() => {
    const q = searchText.trim().toLowerCase();

    return logs.filter((log) => {
      if (selectedUserId && log.actorUserId !== selectedUserId) {
        return false;
      }

      if (
        selectedEntityType &&
        (log.entityType || '').toLowerCase() !== selectedEntityType.toLowerCase()
      ) {
        return false;
      }

      if (!q) return true;

      const actorName = getActorDisplayName(log).toLowerCase();
      const actorEmail = (log.actorEmail || log.metadata?.actorEmail || '').toLowerCase();
      const summary = summarizeLog(log).toLowerCase();
      const action = (log.action || '').toLowerCase();

      return (
        actorName.includes(q) ||
        actorEmail.includes(q) ||
        summary.includes(q) ||
        action.includes(q)
      );
    });
  }, [logs, selectedUserId, selectedEntityType, searchText]);

  if (loading) return <div className="p-10 text-blue-400 font-bold">Tevékenységnapló betöltése...</div>;

  if (loadError) return <div role="alert" className="p-10 text-red-400">Nem sikerült betölteni a tevékenységnaplót. Frissítsd az oldalt!</div>;

  if (isForbidden) {
    return (
      <ForbiddenAccess
        title="Auditnapló zárolva"
        message="Nincs jogosultságod a bolt tevékenységnaplójának megtekintéséhez."
      />
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 text-white">
      {/* FEJLÉC */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl break-words font-bold flex items-center gap-3">
            <span>🛡️</span> Bolt Tevékenységnapló
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            Minden bolti módosítás visszakövetése — szűrhető felhasználóra, területre és keresőszóra.
          </p>
        </div>

        <div className="bg-[#001529] border border-blue-900/40 px-4 py-2.5 rounded-xl text-xs font-bold text-blue-300">
          Találatok: <span className="text-white text-sm">{filteredLogs.length}</span> bejegyzés
        </div>
      </div>

      {/* SZŰRŐSÁV */}
      <div className="bg-[#001529] border border-blue-900/30 p-4 rounded-2xl grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Felhasználó szűrő */}
        <div>
          <label htmlFor="audit-filter-felhaszn-l-ki-v-gezte" className="block text-[11px] font-black uppercase tracking-wider text-gray-400 mb-1.5">
            Felhasználó (ki végezte)
          </label>
          <select id="audit-filter-felhaszn-l-ki-v-gezte"
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-blue-500"
          >
            <option value="">👥 Összes felhasználó ({actorOptions.length})</option>
            {actorOptions.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.username} {actor.email ? `(${actor.email})` : ''} — {actor.roleLabel}
              </option>
            ))}
          </select>
        </div>

        {/* Terület szűrő */}
        <div>
          <label htmlFor="audit-filter-ter-let" className="block text-[11px] font-black uppercase tracking-wider text-gray-400 mb-1.5">
            Terület
          </label>
          <select id="audit-filter-ter-let"
            value={selectedEntityType}
            onChange={(e) => setSelectedEntityType(e.target.value)}
            className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-blue-500"
          >
            {ENTITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Keresés userre / műveletre / részletekre */}
        <div>
          <label htmlFor="audit-filter-keres-s-felhaszn-l-ra-vagy-m-veletre" className="block text-[11px] font-black uppercase tracking-wider text-gray-400 mb-1.5">
            Keresés felhasználóra vagy műveletre
          </label>
          <input id="audit-filter-keres-s-felhaszn-l-ra-vagy-m-veletre"
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Pl. felhasználónév, e-mail, termék, státusz..."
            className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* NAPLÓ LISTA */}
      <div className="bg-[#001529] border border-blue-900/30 rounded-2xl overflow-hidden shadow-2xl">
        {loading ? (
          <div className="p-10 text-center text-blue-400 font-bold animate-pulse">
            Tevékenységnapló betöltése...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-gray-400 text-sm">
            Nincs a szűrésnek megfelelő tevékenységbejegyzés.
          </div>
        ) : (
          <div className="divide-y divide-blue-900/20">
            {filteredLogs.map((log) => {
              const meta = ACTION_LABELS[log.action] || {
                label: log.action,
                badge: 'bg-slate-700/40 text-gray-300 border-slate-600/40',
              };
              const isExpanded = expandedId === log.id;
              const changes = log.metadata?.changes;
              const hasChanges =
                changes && typeof changes === 'object' && Object.keys(changes).length > 0;
              const actorName = getActorDisplayName(log);
              const actorEmail = log.actorEmail || log.metadata?.actorEmail || null;

              return (
                <div key={log.id} className="p-4 hover:bg-blue-950/20 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-[11px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md border ${meta.badge}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-xs text-gray-400">
                          {new Date(log.createdAt).toLocaleString('hu-HU')}
                        </span>
                      </div>

                      <p className="text-sm font-semibold text-gray-100">
                        {summarizeLog(log)}
                      </p>

                      <div className="text-xs text-gray-400 flex flex-wrap items-center gap-2">
                        <span>
                          Végrehajtó:{' '}
                          <strong className="text-blue-300">{actorName}</strong>
                          {actorEmail && actorEmail !== actorName ? ` (${actorEmail})` : ''}
                        </span>
                        {log.actorRole && (
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-bold uppercase text-gray-300">
                            {log.actorRole}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : log.id)}
                      className="self-start lg:self-center text-xs font-bold text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 px-3 py-1.5 rounded-lg transition"
                    >
                      {isExpanded ? 'Részletek elrejtése ▲' : 'Részletek / Diff ▼'}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="mt-4 bg-[#000b1a] border border-blue-900/30 rounded-xl p-4 space-y-3 text-xs">
                      {hasChanges && (
                        <div>
                          <div className="text-[11px] font-black uppercase tracking-wider text-blue-400 mb-2">
                            Módosított mezők (Előtte → Utána)
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {Object.entries(changes).map(([field, val]: [string, any]) => (
                              <div
                                key={field}
                                className="bg-slate-900/80 border border-slate-800 rounded-lg p-2.5"
                              >
                                <div className="font-bold text-gray-300 mb-1">{field}</div>
                                <div className="text-red-400 line-through break-all">
                                  {JSON.stringify(val?.before)}
                                </div>
                                <div className="text-emerald-400 break-all">
                                  {JSON.stringify(val?.after)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div>
                        <div className="text-[11px] font-black uppercase tracking-wider text-gray-400 mb-1">
                          Nyers metaadatok
                        </div>
                        <pre className="text-gray-300 overflow-x-auto whitespace-pre-wrap break-all">
                          {JSON.stringify(log.metadata ?? {}, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}