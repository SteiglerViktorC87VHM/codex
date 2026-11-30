'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { fetchWithAuth } from '../lib/api';
import ListPagination from './ListPagination';
import ForbiddenAccess from './ForbiddenAccess';

export default function ProductList() {
  const params = useParams();
  const storeId = Array.isArray(params?.storeId) ? params.storeId[0] : params?.storeId;

  return <ProductListContent key={storeId || ""} storeId={storeId} />;
}

function ProductListContent({ storeId }: { storeId?: string }) {
  const router = useRouter();
  const [products, setProducts] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [revision, setRevision] = useState(0);
  const limit = 30;
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!storeId || storeId === 'undefined') {
      setLoadError(true);
      setLoading(false);
      return;
    }

    const abort = new AbortController();
    setLoading(true);
    setLoadError(false);
    const loadProducts = async () => {
      try {
        const data = await fetchWithAuth(`/product/manage/store/${storeId}?page=${page}&limit=${limit}`, { cache: "no-store", signal: abort.signal });
        if (!Array.isArray(data.items)) throw new Error("Érvénytelen terméklista.");
        if (abort.signal.aborted) return;
        setProducts(data.items);
        setTotal(data.total);
      } catch (error: any) {
        if (abort.signal.aborted) return;
        if (error?.statusCode === 403 || error?.status === 403) setForbidden(true);
        else setLoadError(true);
        setProducts([]);
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    };

    loadProducts();
    return () => abort.abort();
  }, [storeId, page, revision]);

  const handleDelete = async (e: React.MouseEvent, productId: string, productName: string) => {
    e.stopPropagation();
    if (!confirm(`Biztosan törölni szeretnéd a(z) "${productName}" terméket?`)) return;

    try {
      await fetchWithAuth(`/product/${productId}?storeId=${storeId}`, {
        method: 'DELETE',
      });
      if (products.length === 1 && page > 1) setPage(page - 1);
      else setRevision(value => value + 1);
      alert('Termék törölve!');
    } catch (err: any) {
      if (err?.statusCode === 403 || err?.status === 403) { setProducts([]); setForbidden(true); return; }
      alert('Hiba történt a törlés során.');
    }
  };

  if (forbidden) return <ForbiddenAccess title="Termékkezelés zárolva" message="Nincs jogosultságod a bolt termékeinek kezeléséhez." />;

  if (loadError) return <div role="alert" className="p-10 text-red-400">Nem sikerült betölteni a termékeket. Frissítsd az oldalt!</div>;

  if (loading) {
    return <div className="p-10 text-blue-400 font-bold animate-pulse">Termékek betöltése...</div>;
  }

  return (
    <div className="min-w-0 p-2 sm:p-5 xl:p-8">
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6 pb-4 border-b border-blue-900/20">
        <div>
          <h1 className="text-3xl font-bold text-white">Termékek</h1>
          <p className="text-gray-400 text-sm mt-1">A boltod kínálatának kezelése</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => router.push(`/stores/${storeId}/coupons`)}
            className="bg-slate-800 hover:bg-slate-700 text-blue-300 border border-blue-500/30 px-5 py-3 rounded-xl font-bold transition-all flex items-center gap-2"
          >
            <span>🎟️</span> Kuponok
          </button>
          <button
            onClick={() => router.push(`/stores/${storeId}/products/new`)}
            className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg active:scale-95 flex items-center gap-2"
          >
            <span className="text-xl">+</span> Új termék hozzáadása
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 text-white">
        {products.length > 0 ? (
          products.map((p) => {
            const coverImage = p.imageUrl || (Array.isArray(p.images) ? p.images[0] : null);
            const priceNum = Number(p.price);
            const compareNum = p.compareAtPrice ? Number(p.compareAtPrice) : null;
            const hasDiscount = compareNum !== null && compareNum > priceNum;
            const discountPercent = hasDiscount
              ? Math.round(((compareNum - priceNum) / compareNum) * 100)
              : 0;
            const categoryLabel =
              p.category?.name || (Array.isArray(p.categories) ? p.categories[0]?.name : null);

            return (
              <div
                key={p.id}
                className="group bg-slate-800/50 p-6 rounded-2xl border border-blue-900/20 flex flex-col justify-between hover:border-blue-500/30 transition-all relative"
              >
                <div className="absolute top-4 right-4 flex gap-2 z-20">
                  <button
                    onClick={() => router.push(`/stores/${storeId}/products/${p.id}/edit`)}
                    className="min-w-11 min-h-11 flex items-center justify-center rounded-xl bg-blue-600/20 text-blue-400 hover:bg-blue-600 hover:text-white transition-all shadow-lg"
                    title="Termék szerkesztése"
                  >
                    ✎
                  </button>
                  <button
                    onClick={(e) => handleDelete(e, p.id, p.name)}
                    className="min-w-11 min-h-11 flex items-center justify-center rounded-xl bg-red-600/20 text-red-500 hover:bg-red-600 hover:text-white transition-all shadow-lg"
                    title="Termék törlése"
                  >
                    ✕
                  </button>
                </div>

                <div>
                  {/* Főkép / Galéria előnézet */}
                  <div className="relative h-40 w-full bg-slate-900/70 rounded-xl overflow-hidden mb-4 border border-white/5 flex items-center justify-center">
                    {hasDiscount && (
                      <span className="absolute top-2.5 left-2.5 z-10 bg-red-600 text-white text-[10px] font-black px-2.5 py-1 rounded-full">
                        -{discountPercent}%
                      </span>
                    )}
                    {coverImage ? (
                      <img
                        src={coverImage}
                        alt={p.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <span className="text-4xl opacity-25">📦</span>
                    )}
                  </div>

                  {/* Kategória és márka */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {categoryLabel ? (
                      <span className="text-xs text-blue-500 uppercase tracking-widest font-black">
                        {categoryLabel}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-300 italic">Nincs kategória</span>
                    )}
                    {p.brand && (
                      <span className="text-[10px] text-gray-400 uppercase font-bold px-2 py-0.5 bg-white/5 rounded-full">
                        {p.brand}
                      </span>
                    )}
                  </div>

                  <h3 className="text-xl font-bold mt-1 group-hover:text-blue-400 transition-colors">
                    {p.name}
                  </h3>

                  {(p.shortDescription || p.description) && (
                    <p className="text-xs text-gray-400 mt-1.5 line-clamp-2">
                      {p.shortDescription || p.description}
                    </p>
                  )}

                  {/* Ár és készlet */}
                  <div className="mt-4 flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span className="text-blue-400 font-mono text-lg font-bold">
                        {priceNum.toLocaleString('hu-HU')} Ft
                      </span>
                      {hasDiscount && (
                        <span className="text-slate-300 line-through font-mono text-xs">
                          {compareNum!.toLocaleString('hu-HU')} Ft
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        Number(p.stock) > 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {Number(p.stock)} db
                    </span>
                  </div>

                  {p.sku && (
                    <p className="text-[11px] text-slate-300 font-mono mt-2">SKU: {p.sku}</p>
                  )}
                </div>

                <div className="mt-5 pt-4 border-t border-slate-700/30 flex justify-between items-center">
                  <span className="text-[10px] text-slate-400 font-mono">#{p.id.substring(0, 8)}</span>
                  <button
                    onClick={() => router.push(`/stores/${storeId}/products/${p.id}/edit`)}
                    className="text-[10px] text-gray-400 hover:text-white transition-colors uppercase tracking-widest font-bold"
                  >
                    Részletek / Szerkesztés
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <div className="col-span-full text-center py-20 border-2 border-dashed border-slate-800 rounded-3xl bg-slate-900/20">
            <p className="text-slate-300 italic">Még nincsenek termékek ebben a boltban.</p>
            <button
              onClick={() => router.push(`/stores/${storeId}/products/new`)}
              className="mt-4 text-blue-500 hover:underline font-bold"
            >
              Hozd létre az elsőt!
            </button>
          </div>
        )}
      </div>
      <ListPagination page={page} limit={limit} total={total} changePage={setPage} />
    </div>
  );
}
