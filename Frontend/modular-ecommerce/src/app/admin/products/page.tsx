'use client';
import { useEffect, useState } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import ListPagination from '../../../components/ListPagination';
import { fetchWithAuth } from '../../../lib/api';

export default function AdminProductsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [products, setProducts] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [revision, setRevision] = useState(0);
  const requestedPage = Number(searchParams.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const limit = 30;

  const changePage = (next: number) => {
    const query = new URLSearchParams(searchParams.toString());
    query.set('page', String(next));
    router.push(`${pathname}?${query.toString()}`);
  };
  const [loading, setLoading] = useState(true);

  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');

  const [editingProduct, setEditingProduct] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    price: 0 as any,
    compareAtPrice: '' as any,
    stock: 0 as any,
    categoryName: '',
    sku: '',
    brand: '',
    imageUrl: '',
    shortDescription: '',
    description: '',
  });

  const [storeCategories, setStoreCategories] = useState<any[]>([]);
  const [isNewCategory, setIsNewCategory] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    const query = new URLSearchParams(searchParams.toString());
    query.set('page', String(page));
    query.set('limit', String(limit));
    fetchWithAuth(`/product?${query}`, { signal: abort.signal })
      .then(data => {
        if (abort.signal.aborted) return;
        if (!Array.isArray(data.items)) throw new Error('Érvénytelen oldal.');
        setProducts(data.items);
        setTotal(data.total);
      })
      .catch(error => {
        if (abort.signal.aborted) return;
        setProducts([]);
        setTotal(0);
        console.error('Hiba a termékek lekérésekor', error);
      })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [searchParams, page, revision]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const currentQuery = new URLSearchParams(Array.from(searchParams.entries()));

    if (searchTerm.trim()) {
      currentQuery.set('search', searchTerm.trim());
    } else {
      currentQuery.delete('search');
    }

    currentQuery.delete('page');
    router.push(`${pathname}?${currentQuery.toString()}`);
  };

  const handleDelete = async (id: string, storeId?: string, name?: string) => {
    if (
      !confirm(
        `Biztosan törlöd a(z) "${name || 'termék'}" nevű terméket?\n\n💡 Rendszer infó: Ha ez az utolsó termék a kategóriájában, a platform a kategóriát is automatikusan eltakarítja.`,
      )
    ) {
      return;
    }
    try {
      const queryParam = storeId ? `?storeId=${storeId}` : '';
      const res = await fetchWithAuth(`/product/${id}${queryParam}`, { method: 'DELETE' });

      if (res && res.error) {
        alert(`Hiba a törlés során: ${res.message}`);
      } else {
        if (products.length === 1 && page > 1) changePage(page - 1);
        else setRevision(value => value + 1);
      }
    } catch (err) {
      alert('Kritikus hiba a törlés során.');
    }
  };

  const openEditModal = async (product: any) => {
    setEditingProduct(product);
    setEditForm({
      name: product.name || '',
      price: product.price ?? 0,
      compareAtPrice: product.compareAtPrice ?? '',
      stock: product.stock ?? 0,
      categoryName: product.category?.name || '',
      sku: product.sku || '',
      brand: product.brand || '',
      imageUrl: product.imageUrl || '',
      shortDescription: product.shortDescription || '',
      description: product.description || '',
    });
    setIsNewCategory(false);

    if (product.store?.id) {
      try {
        const cats = await fetchWithAuth(`/categories/store/${product.store.id}`);
        setStoreCategories(Array.isArray(cats) ? cats : []);
      } catch (err) {
        console.error('Nem sikerült betölteni a bolt kategóriáit.');
      }
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const queryParam = editingProduct.store?.id ? `?storeId=${editingProduct.store.id}` : '';
      const payload = {
        name: editForm.name,
        price: Number(editForm.price),
        compareAtPrice: editForm.compareAtPrice === '' ? null : Number(editForm.compareAtPrice),
        ...(Number(editForm.stock) !== Number(editingProduct.stock) ? {
          stock: Number(editForm.stock), expectedStock: Number(editingProduct.stock),
        } : {}),
        categoryName: editForm.categoryName,
        sku: editForm.sku,
        brand: editForm.brand,
        imageUrl: editForm.imageUrl,
        shortDescription: editForm.shortDescription,
        description: editForm.description,
      };

      const updatedProduct = await fetchWithAuth(`/product/${editingProduct.id}${queryParam}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });

      if (updatedProduct?.error) {
        alert(`Hiba: ${updatedProduct.message}`);
        return;
      }

      setRevision(value => value + 1);
      setEditingProduct(null);
    } catch (error: any) {
      alert(error?.message || 'Hiba történt a módosítás során.');
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white relative">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Összes Termék</h1>
          <p className="text-gray-500 text-sm">A platformon árult termékek áttekintése és kezelése.</p>
        </div>
        <div className="px-4 py-2 bg-indigo-900/30 border border-indigo-500/30 rounded-xl text-indigo-300 text-xs font-black uppercase tracking-widest">
          {total} termék
        </div>
      </div>

      {/* KERESŐ SÁV ÉS SZŰRŐK */}
      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] p-6 shadow-2xl flex flex-col md:flex-row gap-4 justify-between items-center">
        <form onSubmit={handleSearchSubmit} className="flex w-full md:w-1/2 gap-3">
          <input
            type="text"
            placeholder="Keresés termék neve alapján..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="flex-1 bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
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

        <div className="flex gap-2">
          {searchParams.get('storeId') && (
            <div className="text-[10px] text-emerald-400 uppercase tracking-widest font-black border border-emerald-500/30 bg-emerald-900/20 px-4 py-2 rounded-full">
              Boltra szűrve
            </div>
          )}
        </div>
      </div>

      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-12 text-center text-indigo-400 font-bold animate-pulse text-lg">
              Adatok frissítése...
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#000b1a] text-[10px] text-indigo-500 font-black uppercase tracking-[0.2em] border-b border-indigo-900/30">
                  <th className="p-6">Termék Neve & Ára</th>
                  <th className="p-6">Készlet</th>
                  <th className="p-6">Kategória</th>
                  <th className="p-6">Bolt (Tulajdonos)</th>
                  <th className="p-6 text-right">Műveletek</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {products.map((product) => {
                  const thumb = product.imageUrl || product.images?.[0];
                  const priceNum = Number(product.price);
                  const compareNum = product.compareAtPrice ? Number(product.compareAtPrice) : null;
                  const hasDiscount = compareNum !== null && compareNum > priceNum;

                  return (
                    <tr
                      key={product.id}
                      className="border-b border-white/5 hover:bg-white/5 transition-colors group"
                    >
                      <td className="p-6">
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 rounded-xl bg-[#000b1a] border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                            {thumb ? (
                              <img src={thumb} alt={product.name} className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-lg opacity-30">📦</span>
                            )}
                          </div>
                          <div>
                            <p className="font-bold text-white text-base">{product.name}</p>
                            <div className="flex items-baseline gap-2 mt-1">
                              <span className="text-xs text-emerald-400 font-black">
                                {priceNum.toLocaleString('hu-HU')} Ft
                              </span>
                              {hasDiscount && (
                                <span className="text-[11px] text-gray-500 line-through">
                                  {compareNum!.toLocaleString('hu-HU')} Ft
                                </span>
                              )}
                              {product.sku && (
                                <span className="text-[10px] text-gray-500 font-mono">
                                  SKU: {product.sku}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-6">
                        <span
                          className={`text-xs font-bold px-2 py-1 rounded ${
                            product.stock > 0
                              ? 'bg-emerald-900/30 text-emerald-400'
                              : 'bg-red-900/30 text-red-400'
                          }`}
                        >
                          {product.stock} db
                        </span>
                      </td>
                      <td className="p-6">
                        {product.category ? (
                          <span className="text-xs text-indigo-300 font-mono bg-indigo-900/20 px-2 py-1 rounded">
                            {product.category.name}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-500 italic">-</span>
                        )}
                      </td>
                      <td className="p-6">
                        {product.store ? (
                          <div>
                            <p className="text-sm font-bold text-gray-300">{product.store.name}</p>
                            <p className="text-[10px] text-gray-500 font-mono mt-1">
                              ID: {product.store.id.substring(0, 8)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-xs text-red-400 italic">Árva termék</span>
                        )}
                      </td>
                      <td className="p-6 text-right space-x-3">
                        <button
                          onClick={() => openEditModal(product)}
                          className="px-4 py-2 bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-indigo-500/30 uppercase"
                        >
                          Szerkesztés
                        </button>
                        <button
                          onClick={() => handleDelete(product.id, product.store?.id, product.name)}
                          className="px-4 py-2 bg-red-600/10 text-red-500 hover:bg-red-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-red-500/30 uppercase"
                        >
                          Törlés
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {products.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-12 text-center text-gray-500 italic">
                      Nincs termék a megadott szűrésekkel.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* SZERKESZTŐ MODÁL */}
      <ListPagination page={page} limit={limit} total={total} changePage={changePage} />

      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-[#000b1a] border border-indigo-500/30 p-8 rounded-2xl shadow-2xl w-full max-w-lg animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <h2 className="text-2xl font-black uppercase italic mb-6 text-indigo-400">
              Termék Szerkesztése
            </h2>
            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                  Termék Neve
                </label>
                <input
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  required
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                    Ár (Ft)
                  </label>
                  <input
                    type="number"
                    value={editForm.price}
                    onChange={(e) => setEditForm({ ...editForm, price: e.target.value })}
                    className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                    Akció előtti
                  </label>
                  <input
                    type="number"
                    value={editForm.compareAtPrice}
                    onChange={(e) => setEditForm({ ...editForm, compareAtPrice: e.target.value })}
                    className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                    Készlet (db)
                  </label>
                  <input
                    type="number"
                    value={editForm.stock}
                    onChange={(e) => setEditForm({ ...editForm, stock: e.target.value })}
                    className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                    Cikkszám (SKU)
                  </label>
                  <input
                    type="text"
                    value={editForm.sku}
                    onChange={(e) => setEditForm({ ...editForm, sku: e.target.value })}
                    className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                    Márka
                  </label>
                  <input
                    type="text"
                    value={editForm.brand}
                    onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })}
                    className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                  Főkép URL
                </label>
                <input
                  type="url"
                  value={editForm.imageUrl}
                  onChange={(e) => setEditForm({ ...editForm, imageUrl: e.target.value })}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                  Rövid leírás
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={editForm.shortDescription}
                  onChange={(e) => setEditForm({ ...editForm, shortDescription: e.target.value })}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
                  Részletes leírás
                </label>
                <textarea
                  rows={3}
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>

              {/* KATEGÓRIA VÁLASZTÓ / LÉTREHOZÓ BLOCK */}
              <div className="bg-[#001529]/50 p-4 rounded-xl border border-indigo-900/30">
                <div className="flex justify-between items-center mb-3">
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest">
                    Kategória
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsNewCategory(!isNewCategory)}
                    className="text-[10px] uppercase font-bold text-indigo-400 hover:text-indigo-300 transition-colors"
                  >
                    {isNewCategory ? '← Vissza a meglévőkhöz' : '+ Új létrehozása'}
                  </button>
                </div>

                {!isNewCategory ? (
                  <select
                    value={editForm.categoryName}
                    onChange={(e) => setEditForm({ ...editForm, categoryName: e.target.value })}
                    className="w-full bg-[#000b1a] border border-indigo-900/50 rounded-lg p-3 text-white focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
                  >
                    <option value="">-- Válassz egyet a bolt kategóriái közül --</option>
                    {storeCategories.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={editForm.categoryName}
                    onChange={(e) => setEditForm({ ...editForm, categoryName: e.target.value })}
                    placeholder="Írd be az új kategória nevét..."
                    className="w-full bg-[#000b1a] border border-emerald-900/50 rounded-lg p-3 text-emerald-400 focus:outline-none focus:border-emerald-500 transition-colors placeholder:text-emerald-900/50"
                  />
                )}
              </div>

              <div className="flex justify-end space-x-4 mt-8">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="px-6 py-3 text-sm font-bold text-gray-400 hover:text-white uppercase tracking-widest transition-colors"
                >
                  Mégse
                </button>
                <button
                  type="submit"
                  className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-black rounded-xl uppercase tracking-widest transition-colors shadow-[0_0_20px_rgba(79,70,229,0.4)]"
                >
                  Mentés
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
