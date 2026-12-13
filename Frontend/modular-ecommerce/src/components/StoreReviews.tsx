'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { API_URL } from '@/src/lib/api-base';
import { fetchWithAuth } from '@/src/lib/api';
import type { BuilderReviewOptions, ReviewDisplayField } from '@/src/lib/builder-blocks';

type Review = {
  id: string; productId: string; productName?: string; title?: string; comment?: string;
  rating: number; isVerifiedPurchase: boolean; storeReply?: string; authorName: string;
  createdAt?: string;
};

type OwnProduct = { id: string; name: string; reviewId: string | null; rating: number | null;
  title: string | null; comment: string | null };
const emptyEntry = { rating: 5, title: '', comment: '' };

type ReviewSummary = { count: number; average: number | null; distribution: number[] };

const style = 'min-h-10 rounded-lg border border-slate-400/40 bg-slate-950 px-3 text-white';

export function useStoreReviews(storeId: string, query: string) {
  const request = storeId ? `${API_URL}/reviews/public/store/${encodeURIComponent(storeId)}?${query}` : '';
  const [result, setResult] = useState<{ request: string; items: Review[]; total: number; error: boolean }>();
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    fetch(request, { signal: controller.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Review request failed');
      const data = await response.json() as { items: Review[]; total: number };
      if (!controller.signal.aborted) setResult({ request, ...data, error: false });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ request, items: [], total: 0, error: true });
    });
    return () => controller.abort();
  }, [request]);
  return result?.request === request ? result : undefined;
}

export default function StoreReviews({ storeId, slug, mode = 'grid', products = [], selected = [], columns = 2,
  heading = 'Vásárlói értékelések', allowWriting = false, showSummary = false, preview = false, options: display }: {
  storeId: string; slug: string; mode?: 'grid' | 'featured' | 'interactive';
  products?: string[]; selected?: string[]; columns?: number; heading?: string; allowWriting?: boolean; showSummary?: boolean; preview?: boolean; options?: BuilderReviewOptions;
}) {
  const interactive = display?.filters ?? mode === 'interactive';
  const cardWidth = display?.cardWidth && `min(100%, ${display.cardWidth}px)`;
  const pager = display?.paginate ?? mode === 'interactive';
  const field = (name: ReviewDisplayField, fallback = true) => display?.fields?.[name] ?? fallback;
  const summaryEnabled = showSummary || field('average', false) || field('distribution', false) || field('count', false);
  const [search, setSearch] = useState('');
  const [product, setProduct] = useState('');
  const [rating, setRating] = useState('');
  const [verified, setVerified] = useState(false);
  const [sort, setSort] = useState<string>(display?.sort ?? 'newest');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [summary, setSummary] = useState<{ storeId: string; values: ReviewSummary }>();
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);
  const [entry, setEntry] = useState(emptyEntry);
  const [signedInToken, setSignedInToken] = useState<string | null>(null);
  const [writingSearch, setWritingSearch] = useState('');
  const [writingProduct, setWritingProduct] = useState('');
  const [eligible, setEligible] = useState<{ token: string; items: OwnProduct[]; error: boolean }>();
  const ownState = signedInToken && eligible?.token === signedInToken ? eligible : undefined;
  const ownEntry = ownState?.items.find(option => option.id === writingProduct);
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const limit = display?.limit ?? (mode === 'interactive' ? 12 : mode === 'featured' ? Math.max(1, Math.min(40, selected.length)) : 6);
  const query = new URLSearchParams({ page: String(page), limit: String(limit), refresh: String(refresh) });
  const scope = product ? [product] : products;
  if (scope.length) query.set('products', scope.slice(0, 40).join(','));
  if (mode === 'featured' && selected.length) query.set('reviews', selected.slice(0, 40).join(','));
  if (display?.stars?.length) query.set('ratings', display.stars.join(','));
  if (rating) query.set('rating', rating);
  if (verified) query.set('verified', 'true');
  if (sort !== 'newest') query.set('sort', sort);
  const results = useStoreReviews(mode === 'featured' && !selected.length ? '' : storeId, query.toString());

  useEffect(() => {
    if (!summaryEnabled || !storeId) return;
    const controller = new AbortController();
    fetch(`${API_URL}/reviews/public/store/${encodeURIComponent(storeId)}/summary`, {
      signal: controller.signal, cache: 'no-store',
    }).then(async response => {
      if (!response.ok) return;
      const values: unknown = await response.json();
      if (!values || typeof values !== 'object' ||
          !('count' in values) || typeof values.count !== 'number' ||
          !('average' in values) || (typeof values.average !== 'number' && values.average !== null) ||
          !('distribution' in values) || !Array.isArray(values.distribution) ||
          values.distribution.length !== 5 || !values.distribution.every(value => Number.isSafeInteger(value))) return;
      if (!controller.signal.aborted) setSummary({ storeId, values: { count: values.count, average: values.average, distribution: values.distribution } });
    }).catch(() => undefined);
    return () => controller.abort();
  }, [storeId, summaryEnabled, refresh]);

  useEffect(() => {
    if (!interactive || !storeId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`${API_URL}/reviews/public/store/${encodeURIComponent(storeId)}/products?search=${encodeURIComponent(search)}`,
        { signal: controller.signal }).then(async response => {
          if (!response.ok) throw new Error('No products');
          const items = await response.json() as typeof options;
          if (!controller.signal.aborted) setOptions(items);
        }).catch(() => { if (!controller.signal.aborted) setOptions([]); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [interactive, search, storeId]);

  useEffect(() => {
    if (!allowWriting) return;
    const sync = () => {
      setSignedInToken(localStorage.getItem('token'));
      setWritingProduct('');
      setEntry(emptyEntry);
      setFeedback('');
    };
    sync();
    const storage = (event: StorageEvent) => { if (event.key === 'token' || event.key === null) sync(); };
    window.addEventListener('storage', storage);
    return () => window.removeEventListener('storage', storage);
  }, [allowWriting]);

  useEffect(() => {
    if (!allowWriting || !storeId || !signedInToken) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const endpoint = `/reviews/store/${encodeURIComponent(storeId)}/eligible-products?search=${encodeURIComponent(writingSearch)}`;
      void fetchWithAuth(endpoint, { signal: controller.signal, cache: 'no-store' }).then(
        items => { if (!controller.signal.aborted) setEligible({ token: signedInToken, items: Array.isArray(items) ? items : [], error: false }); },
        () => { if (!controller.signal.aborted) setEligible({ token: signedInToken, items: [], error: true }); },
      );
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [allowWriting, storeId, signedInToken, writingSearch, refresh]);

  async function mutate(remove = false) {
    if (!ownEntry || !signedInToken || saving || localStorage.getItem('token') !== signedInToken ||
        (remove && (!ownEntry.reviewId || !window.confirm('Törlöd az értékelésedet?')))) return;
    setSaving(true);
    setFeedback('');
    try {
      const endpoint = ownEntry.reviewId ? `/reviews/${encodeURIComponent(ownEntry.reviewId)}`
        : `/reviews/store/${encodeURIComponent(storeId)}/product/${encodeURIComponent(ownEntry.id)}`;
      await fetchWithAuth(endpoint, {
        method: remove ? 'DELETE' : ownEntry.reviewId ? 'PATCH' : 'POST',
        body: remove ? undefined : JSON.stringify({ ...entry, title: entry.title.trim(), comment: entry.comment.trim() }),
      });
      if (localStorage.getItem('token') !== signedInToken) return;
      setWritingProduct('');
      setEntry(emptyEntry);
      setFeedback(remove ? 'Az értékelésedet töröltük.' : 'Az értékelésedet elmentettük.');
      setPage(1);
      setRefresh(value => value + 1);
    } catch (error) {
      if (localStorage.getItem('token') !== signedInToken) return;
      const message = error && typeof error === 'object' && 'message' in error ? error.message : null;
      setFeedback(typeof message === 'string' ? message : 'Az értékelési művelet nem sikerült.');
    } finally { setSaving(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void mutate();
  }

  const productOptions = products.length ? options.filter(option => products.includes(option.id)) : options;
  return (
    <section inert={preview} className="@container w-full min-w-0 space-y-4 rounded-xl p-3 sm:p-5" aria-label="Vásárlói értékelések">
      <h2 className="text-xl font-black">{heading}</h2>
      {summaryEnabled && summary?.storeId === storeId && <div className="rounded-lg border border-slate-400/30 p-3" aria-label="A bolt nyilvános értékeléseinek összesítése">
        {field('average', showSummary) && <p className="font-semibold">{summary.values.average === null ? 'Még nincs értékelés' : `Átlag: ${summary.values.average.toLocaleString('hu-HU')} / 5`}{field('count', showSummary) && ` · ${summary.values.count} értékelés`}</p>}
        {!field('average', showSummary) && field('count', showSummary) && <p>{summary.values.count} értékelés</p>}
        {field('distribution', showSummary) && <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          {[5, 4, 3, 2, 1].map(score => <div key={score}><dt>{score} csillag</dt><dd>{summary.values.distribution[score - 1]}</dd></div>)}
        </dl>}
      </div>}
      {interactive && <div className="flex flex-wrap gap-3">
        <label className="flex min-w-0 flex-col gap-1 text-sm">Termék keresése
          <input className={style} maxLength={100} value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <label className="flex min-w-0 max-w-full flex-col gap-1 text-sm">Termék
          <select aria-label="Termék" className={style} value={product} onChange={event => { setProduct(event.target.value); setPage(1); }}>
            <option value="">Minden termék</option>
            {product && !productOptions.some(option => option.id === product) && <option value={product}>Kiválasztott termék</option>}
            {productOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Csillagok
          <select aria-label="Csillagok" className={style} value={rating} onChange={event => { setRating(event.target.value); setPage(1); }}>
            <option value="">Mind</option>
            {[5, 4, 3, 2, 1].map(score => <option key={score} value={score}>{score}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Rendezés
          <select aria-label="Rendezés" className={style} value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
            <option value="newest">Legújabb</option><option value="oldest">Legrégebbi</option>
            <option value="highest">Legjobb értékelés</option><option value="lowest">Legalacsonyabb értékelés</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={verified}
          onChange={event => { setVerified(event.target.checked); setPage(1); }} /> Csak ellenőrzött vásárlások</label>
      </div>}
      {mode === 'featured' && !selected.length ? <p>Nincs kiválasztott kiemelt értékelés.</p>
        : !results ? <p role="status" className="min-h-12">{preview && !storeId ? "Az előnézethez jelöld ki a blokkot." : "Értékelések betöltése…"}</p>
        : results.error ? <p role="alert">Az értékelések nem érhetők el. <button className="underline" type="button" onClick={() => setRefresh(value => value + 1)}>Újrapróbálás</button></p>
        : !results.items.length ? <p className="min-h-18">Nincs a szűrőknek megfelelő értékelés.</p>
        : <ul data-builder-gap className={display?.layout === 'horizontal' ? 'flex snap-x gap-3 overflow-x-auto [&>li]:w-64 [&>li]:shrink-0 [&>li]:snap-start'
          : `grid gap-3 ${display?.layout === 'vertical' ? '' : columns === 3 ? '@min-[24rem]:grid-cols-2 @min-[40rem]:grid-cols-3' : columns === 2 ? '@min-[24rem]:grid-cols-2' : ''}`}>
          {results.items.map(review => (
            <li key={review.id} style={cardWidth ? { width: cardWidth } : undefined} className="min-w-0 wrap-anywhere rounded-xl border border-slate-400/30 bg-slate-950 p-4 text-slate-100">
              <p aria-label={`${review.rating} az 5 csillagból`} className="text-yellow-300">{'★'.repeat(Math.max(0, Math.min(5, review.rating)))}</p>
              <p className="text-xs text-slate-300">{[
                field('author') && review.authorName, field('product') && review.productName,
                field('verified') && review.isVerifiedPurchase && 'Ellenőrzött vásárló',
                field('date', false) && review.createdAt && Number.isFinite(Date.parse(review.createdAt))
                  && new Date(review.createdAt).toLocaleDateString('hu-HU'),
              ].filter(Boolean).join(' · ')}</p>
              {review.title && <p className="mt-1 font-semibold">{review.title}</p>}
              {review.comment && <p className="whitespace-pre-wrap">{review.comment}</p>}
              {field('reply') && review.storeReply && <p className="mt-2 border-l-2 border-slate-400 pl-2 text-sm">A bolt válasza: {review.storeReply}</p>}
            </li>
          ))}
        </ul>}
      {pager && results && !results.error && (page > 1 || page * limit < results.total) &&
        <nav className="flex gap-2" aria-label="Értékelések lapozása">
          <button type="button" className={style} disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Előző</button>
          <button type="button" className={style} disabled={page * limit >= results.total} onClick={() => setPage(value => value + 1)}>Következő</button>
        </nav>}
      {!allowWriting && field('link') && <Link prefetch={false} className="block w-fit max-w-full underline" href={`/shop/${encodeURIComponent(slug)}/reviews`}>Összes értékelés</Link>}
      {allowWriting && <form onSubmit={submit} className="grid gap-2 border-t border-slate-400/30 pt-4">
        <h3 className="font-bold">Saját értékelés</h3>
        {!signedInToken ? <Link className="text-sm underline" href={`/login?returnTo=${encodeURIComponent(`/shop/${slug}/reviews`)}`}>
          Jelentkezz be értékelés írásához
        </Link> : <>
          <label className="grid gap-1">Értékelhető termék keresése
            <input maxLength={100} className={style} value={writingSearch}
              onChange={event => setWritingSearch(event.target.value)} />
          </label>
          {!ownState ? <p role="status">Vásárlások betöltése…</p>
            : ownState.error ? <p role="alert">Az értékelhető termékek nem tölthetők be.</p>
            : !ownState.items.length ? <p>Nincs a keresésnek megfelelő, kézbesített termék.</p> : null}
          <label className="grid gap-1">Értékelhető termék
            <select aria-label="Értékelhető termék" className={style} value={writingProduct} onChange={event => {
              const chosen = ownState?.items.find(item => item.id === event.target.value);
              setWritingProduct(event.target.value);
              setEntry(chosen?.reviewId ? { rating: chosen.rating ?? 5, title: chosen.title ?? '', comment: chosen.comment ?? '' } : emptyEntry);
              setFeedback('');
            }}>
              <option value="">Válassz terméket</option>
              {ownState?.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {ownEntry && <>
            <label className="flex flex-col gap-1">Értékelés
              <select aria-label="Értékelés" className={style} value={entry.rating} onChange={event => setEntry({ ...entry, rating: Number(event.target.value) })}>
                {[5, 4, 3, 2, 1].map(score => <option key={score} value={score}>{score} csillag</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">Cím<input className={style} value={entry.title} maxLength={150} onChange={event => setEntry({ ...entry, title: event.target.value })} /></label>
            <label className="flex flex-col gap-1">Vélemény<textarea className={style} value={entry.comment} maxLength={3000} onChange={event => setEntry({ ...entry, comment: event.target.value })} /></label>
            <button type="submit" className="min-h-11 rounded-lg bg-blue-700 px-4 font-bold text-white disabled:opacity-40" disabled={saving}>
              {ownEntry.reviewId ? 'Módosítás mentése' : 'Értékelés elküldése'}
            </button>
            {ownEntry.reviewId && <button type="button" className="min-h-11 underline" onClick={() => void mutate(true)} disabled={saving}>Saját értékelés törlése</button>}
          </>}
          {feedback && <p role="status">{feedback}</p>}
        </>}
      </form>}

    </section>
  );
}
