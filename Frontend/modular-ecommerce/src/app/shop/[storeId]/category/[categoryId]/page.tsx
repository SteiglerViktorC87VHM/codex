'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API_URL } from '@/src/lib/api-base';
import { builderImageUrl } from '@/src/lib/builder-blocks';

type Card = { id: string; name: string; price: string | number; imageUrl?: string };
type Result = { name: string; items: Card[]; total: number };

export default function CategoryPage() {
  const { storeId: slug, categoryId } = useParams<{ storeId: string; categoryId: string }>();
  return <Category key={`${slug}:${categoryId}`} slug={slug} categoryId={categoryId} />;
}

function Category({ slug, categoryId }: { slug: string; categoryId: string }) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState<{ page: number; result?: Result; missing?: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, cache: 'no-store' as const };
    async function load() {
      const shopReply = await fetch(`${API_URL}/store/by-slug/${encodeURIComponent(slug)}?includeProducts=false`, options);
      if (!shopReply.ok) throw new Error('Store unavailable');
      const shop = await shopReply.json() as { id: string };
      const categoriesReply = await fetch(`${API_URL}/categories/store/${encodeURIComponent(shop.id)}`, options);
      if (!categoriesReply.ok) throw new Error('Categories unavailable');
      const categories = await categoriesReply.json() as { id: string; name: string }[];
      const category = categories.find(item => item.id === categoryId);
      if (!category) {
        if (!controller.signal.aborted) setState({ page, missing: true });
        return;
      }
      const response = await fetch(`${API_URL}/store/${encodeURIComponent(shop.id)}/category/${encodeURIComponent(category.id)}/products?page=${page}&limit=24`, options);
      if (!response.ok) throw new Error('Products unavailable');
      const result = await response.json() as { items: Card[]; total: number };
      if (!controller.signal.aborted) setState({ page, result: { ...result, name: category.name } });
    }
    void load().catch(() => { if (!controller.signal.aborted) setState({ page, missing: true }); });
    return () => controller.abort();
  }, [slug, categoryId, page]);

  const result = state?.page === page ? state.result : undefined;
  return <main className="mx-auto min-h-screen max-w-6xl space-y-4 bg-[#000b1a] p-4 text-white">
    <Link className="inline-block py-2 underline" href={`/shop/${encodeURIComponent(slug)}`}>Vissza a boltba</Link>
    {state?.page === page && state.missing ? <p role="alert">A kategória nem érhető el.</p>
      : !result ? <p role="status">Kategória betöltése…</p>
      : <>
        <h1 className="text-2xl font-bold">{result.name}</h1>
        {result.items.length ? <ul className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          {result.items.map(product => <li key={product.id} className="rounded border border-white/30 p-3">
            <Link href={`/shop/${encodeURIComponent(slug)}/product/${encodeURIComponent(product.id)}`} className="space-y-2">
              {builderImageUrl(product.imageUrl) && <img alt="" src={builderImageUrl(product.imageUrl)} className="h-36 w-full object-contain" loading="lazy" />}
              <p className="font-semibold underline">{product.name}</p>
              <p>{Number(product.price).toLocaleString('hu-HU')} Ft</p>
            </Link>
          </li>)}
        </ul> : <p>A kategóriában még nincs termék.</p>}
        {(page > 1 || page * 24 < result.total) && <nav aria-label="Kategória lapozása" className="flex gap-3">
          <button type="button" className="min-h-11 underline disabled:opacity-50" onClick={() => setPage(current => current - 1)} disabled={page === 1}>Előző</button>
          <button type="button" className="min-h-11 underline disabled:opacity-50" onClick={() => setPage(current => current + 1)} disabled={page * 24 >= result.total}>Következő</button>
        </nav>}
      </>}
  </main>;
}
