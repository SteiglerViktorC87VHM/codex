import type { WebhookRow } from './webhook-page';

const getStatusBadge = (status: string | undefined) => {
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

const getEventSource = (log: WebhookRow) => {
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

export function WebhookTable({ logs, loading, webhookError, webhookPage, hasNextWebhookPage, goToWebhookPage }: {
  logs: WebhookRow[];
  loading: boolean;
  webhookError: string;
  webhookPage: number;
  hasNextWebhookPage: boolean;
  goToWebhookPage(page: number): void;
}) {
  return (
    <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Webhook események táblázata">
        {loading ? (
          <div className="p-12 text-center text-indigo-400 font-bold animate-pulse text-lg">Naplók frissítése...</div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#000b1a] text-[10px] text-indigo-300 font-black uppercase tracking-[0.2em] border-b border-indigo-900/30">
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
                    {log.createdAt ? new Date(log.createdAt).toLocaleString('hu-HU') : '-'}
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
  );
}
