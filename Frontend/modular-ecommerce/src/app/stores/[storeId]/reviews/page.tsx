'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import { fetchWithAuth } from '@/src/lib/api';
import ForbiddenAccess from '@/src/components/ForbiddenAccess';

interface StoreReviewItem {
  id: string;
  productId: string;
  product?: { id: string; name: string };
  authorName?: string;
  rating: number;
  title?: string | null;
  comment?: string | null;
  isVerifiedPurchase: boolean;
  storeReply?: string | null;
  isFlagged: boolean;
  flagReason?: string | null;
  createdAt: string;
}

function isForbiddenError(err: any): boolean {
  if (!err) return false;
  if (err.status === 403 || err.statusCode === 403) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('403') ||
    msg.includes('forbidden') ||
    msg.includes('jogosultság') ||
    msg.includes('nem vagy tagja')
  );
}

export default function StoreReviewsPage() {
  const params = useParams();
  const storeId = Array.isArray(params?.storeId) ? params.storeId[0] : params?.storeId;

  const [reviews, setReviews] = useState<StoreReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const scope = JSON.stringify([storeId, onlyFlagged]);
  const [pagination, setPagination] = useState({ scope: '', page: 1 });
  const page = pagination.scope === scope ? pagination.page : 1;
  const [total, setTotal] = useState(0);
  const pendingRequest = useRef<AbortController | null>(null);

  const [isForbidden, setIsForbidden] = useState(false);

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [flagReasons, setFlagReasons] = useState<Record<string, string>>({});
  const [activeFlagId, setActiveFlagId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    if (!storeId) return;
    pendingRequest.current?.abort();
    const controller = new AbortController();
    pendingRequest.current = controller;
    setLoading(true);
    setIsForbidden(false);
    try {
      const query = new URLSearchParams({ page: String(page), limit: '30', onlyFlagged: String(onlyFlagged) });
      const res = await fetchWithAuth(`/reviews/store/${storeId}?${query}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const count = typeof res?.total === 'number' ? res.total : 0;
      const lastPage = Math.max(1, Math.ceil(count / 30));
      if (page > lastPage) setPagination({ scope, page: lastPage });
      setTotal(count);
      const list: StoreReviewItem[] = Array.isArray(res?.items) ? res.items : [];
      setReviews(list);

      const initialReplies: Record<string, string> = {};
      for (const r of list) {
        initialReplies[r.id] = r.storeReply || '';
      }
      setReplyDrafts(initialReplies);
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setReviews([]);
      setTotal(0);
      if (isForbiddenError(err)) {
        setIsForbidden(true);
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [storeId, onlyFlagged, page, scope]);

  useEffect(() => {
    void loadReviews();
    return () => pendingRequest.current?.abort();
  }, [loadReviews]);

  const handleReply = async (reviewId: string) => {
    const reply = (replyDrafts[reviewId] || '').trim();
    if (!reply) {
      alert('Írd be a válasz szövegét!');
      return;
    }
    setBusyId(reviewId);
    try {
      await fetchWithAuth(`/reviews/${reviewId}/reply?storeId=${storeId}`, {
        method: 'POST',
        body: JSON.stringify({ reply }),
      });
      await loadReviews();
    } catch (err: any) {
      if (isForbiddenError(err)) {
        setIsForbidden(true);
      } else {
        alert('Nem sikerült elmenteni a bolti választ.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleFlag = async (reviewId: string) => {
    const reason = (flagReasons[reviewId] || '').trim();
    if (!reason) {
      alert('Add meg a jelentés indoklását!');
      return;
    }
    setBusyId(reviewId);
    try {
      await fetchWithAuth(`/reviews/${reviewId}/flag?storeId=${storeId}`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setActiveFlagId(null);
      await loadReviews();
    } catch (err: any) {
      if (isForbiddenError(err)) {
        setIsForbidden(true);
      } else {
        alert('Nem sikerült elküldeni a moderációs jelentést.');
      }
    } finally {
      setBusyId(null);
    }
  };

  if (!loading && isForbidden) {
    return (
      <ForbiddenAccess
        title="Értékelések kezelése korlátozva"
        message="Nincs jogosultságod a bolt értékeléseinek megtekintéséhez, megválaszolásához vagy moderálásra jelentéséhez. Kérd meg a bolt tulajdonosát, hogy engedélyezze az 'Értékelések kezelése' jogosultságot a szerepkörödnek."
      />
    );
  }

  return (
    <div className="text-white space-y-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-blue-900/30">
        <div>
          <h1 className="text-3xl font-black uppercase italic">Értékelések</h1>
          <p className="text-gray-400 text-sm mt-1">
            Hivatalos bolti válaszok és moderációs jelentések küldése az adminnak
          </p>
        </div>

        <label className="flex items-center gap-2 text-xs font-bold text-gray-300 cursor-pointer bg-[#001529] px-4 py-2.5 rounded-xl border border-blue-900/30">
          <input
            type="checkbox"
            checked={onlyFlagged}
            onChange={(e) => setOnlyFlagged(e.target.checked)}
            className="w-4 h-4 accent-blue-600"
          />
          Csak jelentett értékelések
        </label>
      </div>

      {loading ? (
        <div className="p-10 text-center text-blue-400 animate-pulse font-bold">
          Értékelések betöltése...
        </div>
      ) : reviews.length === 0 ? (
        <div className="p-10 text-center bg-[#001529]/70 rounded-3xl border border-blue-900/30 text-gray-500 italic">
          Nincs megjeleníthető értékelés ehhez a szűréshez.
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <div
              key={rev.id}
              className="bg-[#001529] p-6 rounded-3xl border border-blue-900/30 shadow-xl space-y-4"
            >
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-amber-400 font-black text-sm">
                      {'★'.repeat(rev.rating)}
                      <span className="text-gray-600">{'★'.repeat(5 - rev.rating)}</span>
                    </span>
                    <span className="font-bold text-sm text-white">
                      {rev.authorName || 'Vásárló'}
                    </span>
                    <span className="text-xs text-blue-300 font-semibold">
                      • {rev.product?.name || rev.productId}
                    </span>

                    {rev.isVerifiedPurchase ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        ✓ Hitelesített vásárlás
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-gray-700/40 text-gray-400 border border-gray-600/30">
                        Nem hitelesített vásárlás
                      </span>
                    )}

                    {rev.isFlagged && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        🚩 Moderációra jelentve
                      </span>
                    )}
                  </div>

                  {rev.title && <h3 className="font-bold text-sm text-white">{rev.title}</h3>}
                  {rev.comment && (
                    <p className="text-sm text-gray-300 whitespace-pre-line">{rev.comment}</p>
                  )}
                  {rev.isFlagged && rev.flagReason && (
                    <p className="text-xs text-amber-300/90 mt-1">
                      Jelentés oka: {rev.flagReason}
                    </p>
                  )}
                </div>

                <span className="text-xs text-gray-500">
                  {new Date(rev.createdAt).toLocaleDateString('hu-HU')}
                </span>
              </div>

              {/* Hivatalos bolti válasz */}
              <div className="pt-3 border-t border-white/5 space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-blue-400 block">
                  Hivatalos bolti válasz
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    placeholder="Válasz írása a vásárlónak..."
                    value={replyDrafts[rev.id] ?? ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                    }
                    className="flex-1 bg-[#000b1a] border border-blue-900/40 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={busyId === rev.id}
                    onClick={() => handleReply(rev.id)}
                    className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-black uppercase tracking-widest transition disabled:opacity-50"
                  >
                    Válasz mentése
                  </button>
                  <button
                    type="button"
                    disabled={busyId === rev.id}
                    onClick={() =>
                      setActiveFlagId((prev) => (prev === rev.id ? null : rev.id))
                    }
                    className="px-4 py-2.5 bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-bold transition"
                  >
                    🚩 Jelentés adminnak
                  </button>
                </div>

                {activeFlagId === rev.id && (
                  <div className="mt-3 p-4 rounded-2xl bg-[#000b1a] border border-amber-500/30 flex flex-col sm:flex-row gap-2.5">
                    <input
                      placeholder="Indoklás a moderációhoz (pl. spam, sértő tartalom)..."
                      value={flagReasons[rev.id] ?? ''}
                      onChange={(e) =>
                        setFlagReasons((prev) => ({ ...prev, [rev.id]: e.target.value }))
                      }
                      className="flex-1 bg-[#001529] border border-amber-500/30 rounded-xl px-3.5 py-2 text-sm outline-none"
                    />
                    <button
                      type="button"
                      disabled={busyId === rev.id}
                      onClick={() => handleFlag(rev.id)}
                      className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-black uppercase tracking-widest transition"
                    >
                      Jelentés elküldése
                    </button>
                  </div>
                )}
              </div>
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