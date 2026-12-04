'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { fetchWithAuth } from '../../../lib/api';

interface AdminReviewItem {
  id: string;
  storeId: string;
  store?: { id: string; name: string; slug?: string };
  product?: { id: string; name: string };
  authorName?: string;
  rating: number;
  title?: string | null;
  comment?: string | null;
  isVerifiedPurchase: boolean;
  storeReply?: string | null;
  isFlagged: boolean;
  flagReason?: string | null;
  deletedAt?: string | null;
  createdAt: string;
}

export default function AdminReviewsPage() {
  const searchParams = useSearchParams();
  const filteredStoreId = searchParams.get('storeId') || '';

  const [reviews, setReviews] = useState<AdminReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const scope = JSON.stringify([filteredStoreId, onlyFlagged, page, scope]);
  const [pagination, setPagination] = useState({ scope: '', page: 1 });
  const page = pagination.scope === scope ? pagination.page : 1;
  const [total, setTotal] = useState(0);
  const pendingRequest = useRef<AbortController | null>(null);

  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadReviews = useCallback(
    async (silent = false) => {
      pendingRequest.current?.abort();
      const controller = new AbortController();
      pendingRequest.current = controller;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const params = new URLSearchParams({ page: String(page), limit: '30' });
        if (filteredStoreId) params.set('storeId', filteredStoreId);
        if (onlyFlagged) params.set('onlyFlagged', 'true');
        const qs = params.toString() ? `?${params.toString()}` : '';

        const res = await fetchWithAuth(`/reviews/admin/all${qs}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const count = typeof res?.total === 'number' ? res.total : 0;
        const lastPage = Math.max(1, Math.ceil(count / 30));
        if (page > lastPage) setPagination({ scope, page: lastPage });
        setReviews(Array.isArray(res?.items) ? res.items : []);
        setTotal(count);
        setLastUpdated(new Date());
      } catch {
        if (!silent && !controller.signal.aborted) { setReviews([]); setTotal(0); }
      } finally {
        if (!controller.signal.aborted) { setLoading(false); setRefreshing(false); }
      }
    },
    [filteredStoreId, onlyFlagged, page, scope],
  );

  useEffect(() => {
    void loadReviews(false);
    return () => pendingRequest.current?.abort();
  }, [loadReviews]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      loadReviews(true);
    }, 15000);
    return () => clearInterval(interval);
  }, [autoRefresh, loadReviews]);

  const handleResolveFlag = async (reviewId: string, deleteReview: boolean) => {
    if (deleteReview && !confirm('Biztosan törlöd ezt az értékelést?')) return;
    setBusyId(reviewId);
    try {
      await fetchWithAuth(`/reviews/${reviewId}/resolve-flag`, {
        method: 'POST',
        body: JSON.stringify({ deleteReview }),
      });
      await loadReviews(true);
    } catch {
      alert('Hiba a jelentés elbírálásakor.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAdminDelete = async (reviewId: string) => {
    if (!confirm('Admin törlés: biztosan eltávolítod ezt az értékelést?')) return;
    setBusyId(reviewId);
    try {
      await fetchWithAuth(`/reviews/${reviewId}`, { method: 'DELETE' });
      await loadReviews(true);
    } catch {
      alert('Hiba az értékelés törlésekor.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="text-white space-y-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-indigo-900/30">
        <div>
          <h1 className="text-3xl font-black uppercase italic">Értékelések (Admin)</h1>
          <p className="text-gray-400 text-sm mt-1">
            {filteredStoreId
              ? 'Időrendi lista a bal oldalon kiválasztott bolthoz'
              : 'Összes bolt értékelései időrendi sorrendben (legfrissebb elöl)'}
            {lastUpdated && (
              <span className="ml-2 text-xs text-indigo-400 font-mono">
                • Frissítve: {lastUpdated.toLocaleTimeString('hu-HU')}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-bold text-gray-300 cursor-pointer bg-[#001529] px-3.5 py-2.5 rounded-xl border border-indigo-900/30">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="w-4 h-4 accent-indigo-600"
            />
            Élő frissítés (15 mp)
          </label>

          <label className="flex items-center gap-2 text-xs font-bold text-gray-300 cursor-pointer bg-[#001529] px-3.5 py-2.5 rounded-xl border border-indigo-900/30">
            <input
              type="checkbox"
              checked={onlyFlagged}
              onChange={(e) => setOnlyFlagged(e.target.checked)}
              className="w-4 h-4 accent-indigo-600"
            />
            Csak jelentettek
          </label>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadReviews(true)}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 rounded-xl text-xs font-black uppercase tracking-widest transition disabled:opacity-50"
          >
            {refreshing ? 'Frissítés...' : '↻ Frissítés most'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-10 text-center text-indigo-400 animate-pulse font-bold">
          Értékelések betöltése...
        </div>
      ) : reviews.length === 0 ? (
        <div className="p-10 text-center bg-[#001529]/70 rounded-3xl border border-indigo-900/30 text-gray-500 italic">
          Nincs megjeleníthető értékelés ehhez a szűréshez.
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <div
              key={rev.id}
              className={`bg-[#001529] p-6 rounded-3xl border shadow-xl space-y-3 ${
                rev.deletedAt
                  ? 'border-red-900/40 opacity-60'
                  : rev.isFlagged
                    ? 'border-amber-500/40'
                    : 'border-indigo-900/30'
              }`}
            >
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-black text-indigo-300">
                      {rev.store?.name || rev.storeId}
                    </span>
                    <span className="text-xs text-gray-400">
                      • {rev.product?.name || 'Termék'}
                    </span>
                    <span className="text-amber-400 font-black text-sm">
                      {'★'.repeat(rev.rating)}
                    </span>
                    <span className="text-xs font-bold text-white">
                      {rev.authorName || 'Vásárló'}
                    </span>

                    {rev.isVerifiedPurchase ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        ✓ Hitelesített
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-gray-700/40 text-gray-400 border border-gray-600/30">
                        Nem hitelesített
                      </span>
                    )}

                    {rev.isFlagged && !rev.deletedAt && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        🚩 Jelentve
                      </span>
                    )}

                    {rev.deletedAt && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-red-500/20 text-red-400 border border-red-500/30">
                        Törölve
                      </span>
                    )}
                  </div>

                  {rev.title && <h3 className="font-bold text-sm text-white">{rev.title}</h3>}
                  {rev.comment && (
                    <p className="text-sm text-gray-300 whitespace-pre-line">{rev.comment}</p>
                  )}
                  {rev.flagReason && (
                    <p className="text-xs text-amber-300">Jelentés oka: {rev.flagReason}</p>
                  )}
                  {rev.storeReply && (
                    <p className="text-xs text-blue-300">Bolt válasza: {rev.storeReply}</p>
                  )}
                </div>

                <span className="text-xs text-gray-400 font-mono">
                  {new Date(rev.createdAt).toLocaleString('hu-HU')}
                </span>
              </div>

              {!rev.deletedAt && (
                <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-white/5">
                  {rev.isFlagged ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === rev.id}
                        onClick={() => handleResolveFlag(rev.id, false)}
                        className="px-3.5 py-1.5 bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600 hover:text-white rounded-xl text-xs font-bold transition"
                      >
                        Jelentés elutasítása
                      </button>
                      <button
                        type="button"
                        disabled={busyId === rev.id}
                        onClick={() => handleResolveFlag(rev.id, true)}
                        className="px-3.5 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-bold transition"
                      >
                        Jelentés jóváhagyása (Törlés)
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === rev.id}
                      onClick={() => handleAdminDelete(rev.id)}
                      className="px-3.5 py-1.5 bg-red-600/20 text-red-400 hover:bg-red-600 hover:text-white rounded-xl text-xs font-bold transition"
                    >
                      Admin törlés
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {(total > 30 || page > 1) && (
        <nav aria-label="Értékelések lapozása" className="flex items-center justify-between py-4">
          <button type="button" disabled={loading || page === 1} onClick={() => setPagination({ scope, page: page - 1 })}>Előző</button>
          <span>{page}. oldal</span>
          <button type="button" disabled={loading || page * 30 >= total} onClick={() => setPagination({ scope, page: page + 1 })}>Következő</button>
        </nav>
      )}
    </div>
  );
}