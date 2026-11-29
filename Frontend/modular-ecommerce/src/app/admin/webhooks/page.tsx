'use client';
import { useEffect, useMemo, useState, useCallback } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { fetchWithAuth } from '../../../lib/api';

interface StoreOption {
  id: string;
  name: string;
}

interface ActorOption {
  id: string;
  username: string;
  email: string | null;
  roleLabel: string;
}

interface StoreAuditLog {
  id: string;
  actorUserId: string | null;
  actorName?: string;
  actorEmail?: string | null;
  actorRole?: string | null;
  storeId: string | null;
  storeName?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, any>;
  createdAt: string;
}

interface LoginAuditEntry {
  id: string;
  userId: string | null;
  attemptedEmail: string | null;
  username: string | null;
  role: string | null;
  success: boolean;
  failureReason: string | null;
  ipAddress: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  deviceSummary: string | null;
  userAgent: string | null;
  createdAt: string;
}

const ACTION_LABELS: Record<string, { label: string; badge: string }> = {
  PRODUCT_CREATED: { label: 'Termék létrehozva', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  PRODUCT_UPDATED: { label: 'Termék módosítva', badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  PRODUCT_DELETED: { label: 'Termék törölve', badge: 'bg-red-500/15 text-red-300 border-red-500/30' },
  PLUGIN_INSTALLED: { label: 'Plugin telepítve', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  PLUGIN_UPDATED: { label: 'Plugin módosítva', badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  PLUGIN_UNINSTALLED: { label: 'Plugin eltávolítva', badge: 'bg-red-500/15 text-red-300 border-red-500/30' },
  ORDER_STATUS_CHANGED: { label: 'Rendelés státusz váltás', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  ORDER_UPDATED: { label: 'Rendelés módosítva', badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  ORDER_DELETED: { label: 'Rendelés törölve', badge: 'bg-red-500/15 text-red-300 border-red-500/30' },
  STORE_ROLE_CREATED: { label: 'Szerepkör létrehozva', badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
  STORE_ROLE_DELETED: { label: 'Szerepkör törölve', badge: 'bg-red-500/15 text-red-300 border-red-500/30' },
  STORE_MEMBER_INVITED: { label: 'Csapattag hozzáadva', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  STORE_MEMBER_REMOVED: { label: 'Csapattag eltávolítva', badge: 'bg-red-500/15 text-red-300 border-red-500/30' },
  STORE_MARKETING_SENT: { label: 'Marketing üzenet kiküldve', badge: 'bg-pink-500/15 text-pink-300 border-pink-500/30' },
  REVIEW_CREATED: { label: 'Értékelés létrehozva', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  REVIEW_UPDATED: { label: 'Értékelés módosítva', badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  REVIEW_DELETED: { label: 'Értékelés törölve', badge: 'bg-red-500/15 text-red-300 border-red-500/30' },
  REVIEW_STORE_REPLIED: { label: 'Bolti válasz értékelésre', badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  REVIEW_FLAGGED: { label: 'Értékelés jelentve', badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  REVIEW_FLAG_RESOLVED: { label: 'Jelentés elbírálva', badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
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

function summarizeStoreLog(log: StoreAuditLog): string {
  const m = log.metadata || {};
  switch (log.action) {
    case 'PRODUCT_CREATED':
      return `Új termék: "${m.productName || 'Ismeretlen'}" (${Number(m.price ?? 0).toLocaleString('hu-HU')} Ft, ${m.stock ?? 0} db)`;
    case 'PRODUCT_UPDATED':
      return `Termék: "${m.productName || log.entityId}" — módosítva: ${Object.keys(m.changes || {}).join(', ') || 'nincs eltérés'}`;
    case 'PRODUCT_DELETED':
      return `Törölt termék: "${m.productName || m.deletedSnapshot?.name || log.entityId}"`;
    case 'PLUGIN_INSTALLED':
      return `Telepített plugin: ${m.pluginName || m.pluginIdentifier || m.pluginId}`;
    case 'PLUGIN_UPDATED':
      return `Plugin: ${m.pluginName || m.pluginId} (${Object.keys(m.changes || {}).join(', ') || 'beállítás'})`;
    case 'PLUGIN_UNINSTALLED':
      return `Eltávolított plugin: ${m.pluginName || m.pluginId}`;
    case 'ORDER_STATUS_CHANGED':
      return `Rendelés #${(log.entityId || '').slice(0, 8)}: ${m.previousStatus} → ${m.newStatus}`;
    case 'ORDER_UPDATED':
      return `Rendelés #${(log.entityId || '').slice(0, 8)} módosítva (${(m.updatedFields || []).join(', ')})`;
    case 'ORDER_DELETED':
      return `Rendelés #${(log.entityId || '').slice(0, 8)} törölve`;
    case 'STORE_ROLE_CREATED':
      return `Új szerepkör: "${m.roleName}"`;
    case 'STORE_ROLE_DELETED':
      return `Törölt szerepkör: "${m.roleName}"`;
    case 'STORE_MEMBER_INVITED':
      return `Meghívott tag: ${m.invitedUsername || m.invitedEmail} (${m.roleName || 'Alapértelmezett'})`;
    case 'STORE_MEMBER_REMOVED':
      return `Eltávolított tag: ${m.removedUsername || m.removedEmail}`;
    case 'STORE_MARKETING_SENT':
      return `Promóciós üzenet (${m.recipientCount ?? 0} címzett): "${m.message}"`;
    case 'REVIEW_CREATED':
      return `${m.rating}★ értékelés írva${m.title ? `: "${m.title}"` : ''}`;
    case 'REVIEW_UPDATED':
      return `Értékelés szerkesztve`;
    case 'REVIEW_DELETED':
      return `Értékelés törölve`;
    case 'REVIEW_STORE_REPLIED':
      return `Bolti válasz: "${m.storeReply}"`;
    case 'REVIEW_FLAGGED':
      return `Értékelés jelentve — ok: "${m.reason}"`;
    case 'REVIEW_FLAG_RESOLVED':
      return `Jelentés elbírálva (${m.resolution === 'DELETED' ? 'törölve' : 'elutasítva'})`;
    default:
      return `${log.entityType} (${log.entityId || '-'})`;
  }
}

export default function AdminWebhooksPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState<'webhooks' | 'store-logs' | 'login-logs'>('webhooks');

  // --- 1. WEBHOOKS ÁLLAPOT ---
  const [logs, setLogs] = useState<any[]>([]);
  const [webhookPage, setWebhookPage] = useState(1);
  const [hasNextWebhookPage, setHasNextWebhookPage] = useState(false);
  const [webhookError, setWebhookError] = useState('');
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');

  // --- 2. BOLTOK LOGJAI ÁLLAPOT ---
  const [storeLogs, setStoreLogs] = useState<StoreAuditLog[]>([]);
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [actors, setActors] = useState<ActorOption[]>([]);
  const [storeLogsLoading, setStoreLogsLoading] = useState(false);

  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [selectedActorId, setSelectedActorId] = useState('');
  const [selectedEntityType, setSelectedEntityType] = useState('');
  const [storeSearch, setStoreSearch] = useState('');
  const [expandedStoreLogId, setExpandedStoreLogId] = useState<string | null>(null);

  // --- 3. FELHASZNÁLÓI BELÉPÉSI NAPLÓ ÁLLAPOT ---
  const [loginLogs, setLoginLogs] = useState<LoginAuditEntry[]>([]);
  const [loginLogsLoading, setLoginLogsLoading] = useState(false);
  const [loginSuccessFilter, setLoginSuccessFilter] = useState<string>('');
  const [loginCityFilter, setLoginCityFilter] = useState('');
  const [loginIpFilter, setLoginIpFilter] = useState('');
  const [loginSearch, setLoginSearch] = useState('');
  const [expandedLoginLogId, setExpandedLoginLogId] = useState<string | null>(null);

  const loadLogs = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setWebhookError('');
    try {
      const query = new URLSearchParams({ page: searchParams.get('page') || '1' });
      const search = searchParams.get('search');
      if (search) query.set('search', search);
      const data = await fetchWithAuth(`/webhook-events?${query}`, { signal });
      if (signal?.aborted || !data) return;
      setLogs(data.items);
      setWebhookPage(data.page);
      setHasNextWebhookPage(data.hasNext);
    } catch {
      if (!signal?.aborted) setWebhookError('A webhooknapló betöltése sikertelen.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [searchParams]);

  const goToWebhookPage = (page: number) => {
    const query = new URLSearchParams(searchParams.toString());
    query.set('page', String(page));
    router.push(`${pathname}?${query}`);
  };

  const loadStoreAuditLogs = useCallback(async () => {
    setStoreLogsLoading(true);
    try {
      const query = new URLSearchParams();
      if (selectedStoreId) query.set('storeId', selectedStoreId);
      if (selectedActorId) query.set('actorUserId', selectedActorId);
      if (selectedEntityType) query.set('entityType', selectedEntityType);
      query.set('limit', '250');

      const data = await fetchWithAuth(`/audit-logs/admin?${query.toString()}`);
      if (Array.isArray(data)) {
        setStoreLogs(data);
      } else {
        setStoreLogs(Array.isArray(data?.logs) ? data.logs : []);
        if (Array.isArray(data?.stores)) setStores(data.stores);
        if (Array.isArray(data?.actors)) setActors(data.actors);
      }
    } catch (error) {
      console.error('Hiba a boltok auditnaplóinak lekérésekor', error);
    } finally {
      setStoreLogsLoading(false);
    }
  }, [selectedStoreId, selectedActorId, selectedEntityType]);

  const loadLoginAuditLogs = useCallback(async () => {
    setLoginLogsLoading(true);
    try {
      const query = new URLSearchParams();
      if (loginSuccessFilter) query.set('success', loginSuccessFilter);
      if (loginCityFilter.trim()) query.set('city', loginCityFilter.trim());
      if (loginIpFilter.trim()) query.set('ip', loginIpFilter.trim());
      if (loginSearch.trim()) query.set('search', loginSearch.trim());
      query.set('limit', '200');

      const data = await fetchWithAuth(`/auth/login-logs?${query.toString()}`);
      setLoginLogs(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Hiba a belépési naplók lekérésekor', error);
    } finally {
      setLoginLogsLoading(false);
    }
  }, [loginSuccessFilter, loginCityFilter, loginIpFilter, loginSearch]);

  useEffect(() => {
    const controller = new AbortController();
    void loadLogs(controller.signal);
    return () => controller.abort();
  }, [loadLogs]);

  useEffect(() => {
    if (activeTab === 'store-logs') {
      loadStoreAuditLogs();
    } else if (activeTab === 'login-logs') {
      loadLoginAuditLogs();
    }
  }, [activeTab, loadStoreAuditLogs, loadLoginAuditLogs]);

  const handleStoreChange = (newStoreId: string) => {
    setSelectedStoreId(newStoreId);
    setSelectedActorId('');
  };

  const availableActors = useMemo(() => {
    const map = new Map<string, ActorOption>();
    for (const log of storeLogs) {
      if (selectedStoreId && log.storeId !== selectedStoreId) continue;
      if (!log.actorUserId) continue;
      if (!map.has(log.actorUserId)) {
        const fromBackend = actors.find((a) => a.id === log.actorUserId);
        map.set(
          log.actorUserId,
          fromBackend || {
            id: log.actorUserId,
            username:
              log.actorName ||
              log.actorEmail ||
              `User (${log.actorUserId.slice(0, 8)})`,
            email: log.actorEmail || null,
            roleLabel: log.actorRole || 'Felhasználó',
          },
        );
      }
    }
    return Array.from(map.values());
  }, [storeLogs, actors, selectedStoreId]);

  const filteredStoreLogs = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return storeLogs.filter((log) => {
      if (selectedStoreId && log.storeId !== selectedStoreId) return false;
      if (selectedActorId && log.actorUserId !== selectedActorId) return false;
      if (
        selectedEntityType &&
        (log.entityType || '').toLowerCase() !== selectedEntityType.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;

      const summary = summarizeStoreLog(log).toLowerCase();
      const actor = (log.actorName || '').toLowerCase();
      const email = (log.actorEmail || '').toLowerCase();
      const store = (log.storeName || log.storeId || '').toLowerCase();
      return (
        summary.includes(q) ||
        actor.includes(q) ||
        email.includes(q) ||
        store.includes(q)
      );
    });
  }, [storeLogs, selectedStoreId, selectedActorId, selectedEntityType, storeSearch]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const currentQuery = new URLSearchParams(Array.from(searchParams.entries()));

    currentQuery.delete('page');
    if (searchTerm.trim()) {
      currentQuery.set('search', searchTerm.trim());
    } else {
      currentQuery.delete('search');
    }

    router.push(`${pathname}?${currentQuery.toString()}`);
  };

  const handleRefreshActiveTab = () => {
    if (activeTab === 'webhooks') {
      loadLogs();
    } else if (activeTab === 'store-logs') {
      loadStoreAuditLogs();
    } else {
      loadLoginAuditLogs();
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status?.toUpperCase()) {
      case 'SUCCESS':
      case 'PROCESSED':
      case 'SUCCEEDED':
        return <span className="px-3 py-1 bg-emerald-900/40 text-emerald-400 border border-emerald-500/30 rounded-full text-[10px] font-black tracking-widest">SIKERES</span>;
      case 'FAILED':
      case 'ERROR':
      case 'CANCELLED':
        return <span className="px-3 py-1 bg-red-900/40 text-red-400 border border-red-500/30 rounded-full text-[10px] font-black tracking-widest">HIBA</span>;
      default:
        return <span className="px-3 py-1 bg-orange-900/40 text-orange-400 border border-orange-500/30 rounded-full text-[10px] font-black tracking-widest">FOLYAMATBAN</span>;
    }
  };

  const getEventSource = (log: any) => {
    if (log.order) {
      return (
        <div>
          <span className="text-xs text-indigo-300 font-mono bg-indigo-900/20 px-2 py-1 rounded">Rendelés: {log.order.id.substring(0, 8)}</span>
        </div>
      );
    }
    if (log.plugin) {
      return (
        <div>
          <span className="text-xs text-pink-300 font-mono bg-pink-900/20 px-2 py-1 rounded">Plugin: {log.plugin.name || log.plugin.id.substring(0, 8)}</span>
        </div>
      );
    }
    return <span className="text-xs text-slate-300 italic border border-gray-700/50 bg-gray-800/30 px-2 py-1 rounded-full">Rendszer szintű</span>;
  };

  const formatLocation = (entry: LoginAuditEntry) => {
    const parts = [entry.city, entry.region, entry.country].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : 'Ismeretlen hely';
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white relative">
      {/* FEJLÉC + FÜLEK */}
      <div className="flex flex-col lg:flex-row lg:justify-between lg:items-end gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold mb-2">Rendszernaplók</h1>
          <p className="text-slate-300 text-sm">
            {activeTab === 'webhooks'
              ? 'Stripe webhookok, háttérfolyamatok és platformszintű események monitorozása.'
              : activeTab === 'store-logs'
                ? 'Bolti műveletek írásvédett naplója — szűrhető boltra, felhasználóra és területre.'
                : 'Felhasználói belépési napló — IP-cím, város/ország, eszköz és sikeres/sikertelen próbálkozások (írásvédett).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* FÜL VÁLTÓ */}
          <div className="bg-[#000b1a] border border-indigo-900/40 p-1 rounded-xl flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('webhooks')}
              className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${
                activeTab === 'webhooks'
                  ? 'bg-indigo-600 text-white shadow-lg'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Webhooks
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('store-logs')}
              className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${
                activeTab === 'store-logs'
                  ? 'bg-indigo-600 text-white shadow-lg'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              🛡️ Boltok logjai
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('login-logs')}
              className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${
                activeTab === 'login-logs'
                  ? 'bg-indigo-600 text-white shadow-lg'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              🔑 Belépési napló
            </button>
          </div>

          <div className="px-4 py-2 bg-indigo-900/30 border border-indigo-500/30 rounded-xl text-indigo-300 text-xs font-black uppercase tracking-widest">
            {activeTab === 'webhooks'
              ? `${logs.length} bejegyzés`
              : activeTab === 'store-logs'
                ? `${filteredStoreLogs.length} bejegyzés (írásvédett)`
                : `${loginLogs.length} belépés (írásvédett)`}
          </div>

          <button
            type="button"
            onClick={handleRefreshActiveTab}
            className="px-4 py-2 bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600 hover:text-white rounded-xl text-xs font-black transition-all border border-indigo-500/30 uppercase tracking-widest flex items-center gap-2"
          >
            <span>↻ Frissítés</span>
          </button>
        </div>
      </div>

      {activeTab === 'webhooks' && (
        <>
          {/* --- KERESŐ SÁV --- */}
          <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-2xl p-3 sm:p-6 shadow-2xl flex flex-col md:flex-row gap-4 justify-between items-center">
            <form onSubmit={handleSearchSubmit} className="flex flex-wrap w-full md:w-2/3 gap-3">
              <input
                type="text"
                placeholder="Keresés esemény típusa, státusz, ID vagy Plugin neve alapján..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="min-w-0 flex-1 bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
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
          </div>

          <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Webhook események táblázata">
              {loading ? (
                <div className="p-12 text-center text-indigo-400 font-bold animate-pulse text-lg">Naplók frissítése...</div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#000b1a] text-[10px] text-indigo-500 font-black uppercase tracking-[0.2em] border-b border-indigo-900/30">
                      <th className="p-6">Esemény Típusa</th>
                      <th className="p-6">Státusz</th>
                      <th className="p-6">Forrás</th>
                      <th className="p-6">Dátum</th>
                      <th className="p-6 text-right">Részletek</th>
                    </tr>
                  </thead>
                  <tbody className="text-sm">
                    {logs.map((log) => (
                      <tr key={log.id} className="border-b border-white/5 hover:bg-white/5 transition-colors group">
                        <td className="p-6">
                          <p className="font-bold text-white text-md">{log.eventType || 'Ismeretlen Esemény'}</p>
                          <p className="text-[10px] text-slate-300 font-mono mt-1">ID: {log.id}</p>
                        </td>
                        <td className="p-6">
                          {getStatusBadge(log.status)}
                        </td>
                        <td className="p-6">
                          {getEventSource(log)}
                        </td>
                        <td className="p-6 text-gray-400 text-xs font-bold">
                          {log.created_at ? new Date(log.created_at).toLocaleString('hu-HU') : '-'}
                        </td>
                        <td className="p-6 text-right">
                          <button
                            onClick={() => alert(`Nyers Payload:\n\n${JSON.stringify(log.payload, null, 2)}`)}
                            className="px-4 py-2 bg-slate-800/50 text-gray-300 hover:bg-slate-700 hover:text-white rounded-lg text-xs font-bold transition-all border border-slate-600/50 uppercase"
                          >
                            JSON
                          </button>
                        </td>
                      </tr>
                    ))}
                    {logs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-12 text-center text-slate-300 italic">Nincsenek rögzített események a megadott szűrésekkel.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
            {webhookError && <p role="alert" className="p-4 text-red-300">{webhookError}</p>}
            <nav aria-label="Webhooknapló lapozása" className="flex items-center justify-between gap-4 border-t border-white/10 p-4">
              <button type="button" className="disabled:opacity-40" disabled={loading || webhookPage <= 1}
                onClick={() => goToWebhookPage(webhookPage - 1)}>Előző</button>
              <span aria-live="polite">{webhookPage}. oldal</span>
              <button type="button" className="disabled:opacity-40" disabled={loading || !hasNextWebhookPage}
                onClick={() => goToWebhookPage(webhookPage + 1)}>Következő</button>
            </nav>
          </div>
        </>
      )}

      {activeTab === 'store-logs' && (
        <>
          {/* --- BOLTOK LOGJAI SZŰRŐSÁV --- */}
          <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] p-6 shadow-2xl grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-2">
                Bolt szűrő
              </label>
              <select
                value={selectedStoreId}
                onChange={(e) => handleStoreChange(e.target.value)}
                className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">🏪 Összes bolt ({stores.length})</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-2">
                Felhasználó szűrő
              </label>
              <select
                value={selectedActorId}
                onChange={(e) => setSelectedActorId(e.target.value)}
                className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">👥 Összes user ({availableActors.length})</option>
                {availableActors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.username} {a.email ? `(${a.email})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-2">
                Terület
              </label>
              <select
                value={selectedEntityType}
                onChange={(e) => setSelectedEntityType(e.target.value)}
                className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              >
                {ENTITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-2">
                Keresés
              </label>
              <input
                type="text"
                value={storeSearch}
                onChange={(e) => setStoreSearch(e.target.value)}
                placeholder="Bolt, user, művelet, részlet..."
                className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* --- BOLTOK LOGJAI LISTA --- */}
          <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
            {storeLogsLoading ? (
              <div className="p-12 text-center text-indigo-400 font-bold animate-pulse text-lg">
                Bolti auditnaplók betöltése...
              </div>
            ) : filteredStoreLogs.length === 0 ? (
              <div className="p-12 text-center text-slate-300 italic">
                Nincs a szűrésnek megfelelő bolti tevékenységbejegyzés.
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {filteredStoreLogs.map((log) => {
                  const meta = ACTION_LABELS[log.action] || {
                    label: log.action,
                    badge: 'bg-slate-700/40 text-gray-300 border-slate-600/40',
                  };
                  const isExpanded = expandedStoreLogId === log.id;
                  const changes = log.metadata?.changes;
                  const hasChanges =
                    changes && typeof changes === 'object' && Object.keys(changes).length > 0;

                  return (
                    <div key={log.id} className="p-6 hover:bg-white/5 transition-colors">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-md border ${meta.badge}`}
                            >
                              {meta.label}
                            </span>
                            <span className="text-xs font-mono bg-indigo-950/80 text-indigo-300 border border-indigo-500/20 px-2.5 py-0.5 rounded">
                              🏪 {log.storeName || log.storeId || 'Ismeretlen bolt'}
                            </span>
                            <span className="text-xs text-gray-400">
                              {new Date(log.createdAt).toLocaleString('hu-HU')}
                            </span>
                          </div>

                          <p className="text-sm font-semibold text-white">
                            {summarizeStoreLog(log)}
                          </p>

                          <div className="text-xs text-gray-400 flex flex-wrap items-center gap-2">
                            <span>
                              Végrehajtó:{' '}
                              <strong className="text-indigo-300">
                                {log.actorName || 'Ismeretlen'}
                              </strong>
                              {log.actorEmail && log.actorEmail !== log.actorName
                                ? ` (${log.actorEmail})`
                                : ''}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedStoreLogId(isExpanded ? null : log.id)
                          }
                          className="self-start lg:self-center px-4 py-2 bg-slate-800/50 text-gray-300 hover:bg-slate-700 hover:text-white rounded-lg text-xs font-bold transition-all border border-slate-600/50 uppercase"
                        >
                          {isExpanded ? 'Bezárás ▲' : 'Részletek / Diff ▼'}
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="mt-4 bg-[#000b1a] border border-indigo-900/40 rounded-xl p-4 space-y-3 text-xs">
                          {hasChanges && (
                            <div>
                              <div className="text-[10px] font-black uppercase tracking-widest text-indigo-400 mb-2">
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
                            <div className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1">
                              Nyers metaadatok (írásvédett)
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
        </>
      )}

      {activeTab === 'login-logs' && (
        <>
          {/* --- BELÉPÉSI NAPLÓ SZŰRŐSÁV --- */}
          <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] p-6 shadow-2xl grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-2">
                Státusz
              </label>
              <select
                value={loginSuccessFilter}
                onChange={(e) => setLoginSuccessFilter(e.target.value)}
                className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">Minden belépési kísérlet</option>
                <option value="true">✅ Sikeres belépések</option>
                <option value="false">❌ Sikertelen próbálkozások</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-2">
                Város szűrő
              </label>
              <input
                type="text"
                value={loginCityFilter}
                onChange={(e) => setLoginCityFilter(e.target.value)}
                placeholder="Pl. Pécs, Szekszárd, Localhost..."
                className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-2">
                IP-cím szűrő
              </label>
              <input
                type="text"
                value={loginIpFilter}
                onChange={(e) => setLoginIpFilter(e.target.value)}
                placeholder="Pl. 127.0.0.1 vagy 192.168..."
                className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-indigo-400 mb-2">
                Felhasználó / E-mail / Eszköz
              </label>
              <input
                type="text"
                value={loginSearch}
                onChange={(e) => setLoginSearch(e.target.value)}
                placeholder="E-mail, név, Chrome, Windows..."
                className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* --- BELÉPÉSI NAPLÓ LISTA (CSAK OLVASHATÓ) --- */}
          <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
            {loginLogsLoading ? (
              <div className="p-12 text-center text-indigo-400 font-bold animate-pulse text-lg">
                Belépési naplók betöltése...
              </div>
            ) : loginLogs.length === 0 ? (
              <div className="p-12 text-center text-slate-300 italic">
                Nincs a szűrésnek megfelelő belépési bejegyzés.
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {loginLogs.map((entry) => {
                  const isExpanded = expandedLoginLogId === entry.id;
                  return (
                    <div key={entry.id} className="p-6 hover:bg-white/5 transition-colors">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {entry.success ? (
                              <span className="px-2.5 py-1 bg-emerald-900/40 text-emerald-400 border border-emerald-500/30 rounded-md text-[10px] font-black uppercase tracking-widest">
                                SIKERES BELÉPÉS
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 bg-red-900/40 text-red-400 border border-red-500/30 rounded-md text-[10px] font-black uppercase tracking-widest">
                                SIKERTELEN ({entry.failureReason || 'HIBÁS ADAT'})
                              </span>
                            )}

                            <span className="text-xs font-mono bg-indigo-950/80 text-indigo-300 border border-indigo-500/20 px-2.5 py-0.5 rounded">
                              🌐 {entry.ipAddress || 'Ismeretlen IP'}
                            </span>

                            <span className="text-xs bg-slate-800/70 text-gray-300 border border-slate-700/60 px-2.5 py-0.5 rounded">
                              📍 {formatLocation(entry)}
                            </span>

                            <span className="text-xs text-gray-400">
                              {new Date(entry.createdAt).toLocaleString('hu-HU')}
                            </span>
                          </div>

                          <p className="text-sm font-semibold text-white">
                            {entry.username ? `${entry.username} ` : ''}
                            <span className="text-indigo-300">
                              ({entry.attemptedEmail || 'Ismeretlen e-mail'})
                            </span>
                            {entry.role && (
                              <span className="ml-2 text-xs text-gray-400 font-normal">
                                · Szerepkör: {entry.role}
                              </span>
                            )}
                          </p>

                          <div className="text-xs text-gray-400">
                            Eszköz: <span className="text-gray-300">{entry.deviceSummary || 'Ismeretlen'}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLoginLogId(isExpanded ? null : entry.id)
                          }
                          className="self-start lg:self-center px-4 py-2 bg-slate-800/50 text-gray-300 hover:bg-slate-700 hover:text-white rounded-lg text-xs font-bold transition-all border border-slate-600/50 uppercase"
                        >
                          {isExpanded ? 'Bezárás ▲' : 'User-Agent ▼'}
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="mt-4 bg-[#000b1a] border border-indigo-900/40 rounded-xl p-4 text-xs space-y-2">
                          <div className="text-[10px] font-black uppercase tracking-widest text-indigo-400">
                            Teljes User-Agent és technikai adatok (írásvédett)
                          </div>
                          <div className="font-mono text-gray-300 break-all">
                            {entry.userAgent || 'Nincs rögzített User-Agent'}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}