'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API_URL } from '@/src/lib/api-base';
import StoreReviews from '@/src/components/StoreReviews';

export default function StoreReviewsPage() {
  const { storeId: slug } = useParams<{ storeId: string }>();
  const [state, setState] = useState<{ slug: string; store?: { id: string; name: string } }>();
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/store/by-slug/${encodeURIComponent(slug)}?includeProducts=false`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Store not found');
        const store = await response.json();
        if (!controller.signal.aborted) setState({ slug, store });
      }).catch(() => { if (!controller.signal.aborted) setState({ slug }); });
    return () => controller.abort();
  }, [slug]);
  const current = state?.slug === slug ? state : undefined;
  return <main className="mx-auto min-h-screen max-w-5xl space-y-5 bg-[#000b1a] p-4 text-white sm:p-8">
    <Link className="inline-block py-2 underline" href={`/shop/${encodeURIComponent(slug)}`}>Vissza a boltba</Link>
    {!current ? <p role="status">Bolt betöltése…</p> : !current.store ? <p role="alert">A bolt nem érhető el.</p> :
      <><h1 className="text-2xl font-black">{current.store.name}</h1>
        <StoreReviews key={current.store.id} storeId={current.store.id} slug={slug} mode="interactive" allowWriting showSummary />
      </>}
  </main>;
}
