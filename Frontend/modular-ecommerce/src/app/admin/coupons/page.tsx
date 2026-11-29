'use client';
import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { fetchWithAuth } from '../../../lib/api';

type CouponScope = 'ALL_PRODUCTS' | 'CATEGORY' | 'SPECIFIC_PRODUCTS';

interface CouponItem {
  id: string;
  storeId: string;
  store?: { id: string; name: string; slug?: string };
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  scope?: CouponScope;
  categoryId?: string | null;
  productIds?: string[] | null;
  everyNthItem?: number | null;
  minOrderAmount?: number | null;
  maxDiscountAmount?: number | null;
  maxUses?: number | null;
  usedCount: number;
  expiresAt?: string | null;
  isActive: boolean;
}

interface StoreOption {
  id: string;
  name: string;
}

interface CategoryOption {
  id: string;
  name: string;
  storeId?: string;
}

interface ProductOption {
  id: string;
  name: string;
  price: number;
  storeId?: string;
}

const emptyForm = {
  targetStoreId: '',
  code: '',
  discountType: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED',
  discountValue: '',
  scope: 'ALL_PRODUCTS' as CouponScope,
  categoryId: '',
  productIds: [] as string[],
  everyNthItem: '',
  minOrderAmount: '',
  maxDiscountAmount: '',
  maxUses: '',
  expiresAt: '',
  isActive: true,
};

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminCouponsPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const filteredStoreId = searchParams.get('storeId') || '';

  const [stores, setStores] = useState<StoreOption[]>([]);
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [editingCouponId, setEditingCouponId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);

  const activeStoreIdForForm = editingCouponId
    ? form.targetStoreId
    : filteredStoreId || form.targetStoreId;

  useEffect(() => {
    fetchWithAuth('/store')
      .then((res) => setStores(Array.isArray(res) ? res : []))
      .catch(() => setStores([]));
  }, []);

  useEffect(() => {
    if (!editingCouponId) {
      setForm((prev) => ({
        ...prev,
        targetStoreId: filteredStoreId || prev.targetStoreId,
        categoryId: '',
        productIds: [],
      }));
    }
  }, [filteredStoreId, editingCouponId]);

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    try {
      const query = filteredStoreId ? `?storeId=${encodeURIComponent(filteredStoreId)}` : '';
      const data = await fetchWithAuth(`/coupon/admin/all${query}`);
      setCoupons(Array.isArray(data) ? data : []);
    } catch {
      setCoupons([]);
    } finally {
      setLoading(false);
    }
  }, [filteredStoreId]);

  useEffect(() => {
    loadCoupons();
  }, [loadCoupons]);

  useEffect(() => {
    if (!activeStoreIdForForm) {
      setCategories([]);
      setProducts([]);
      return;
    }
    Promise.all([
      fetchWithAuth(`/categories/store/${activeStoreIdForForm}`).catch(() => []),
      fetchWithAuth(`/product/store/${activeStoreIdForForm}`).catch(() => []),
    ]).then(([catRes, prodRes]) => {
      setCategories(Array.isArray(catRes) ? catRes : []);
      setProducts(Array.isArray(prodRes) ? prodRes : []);
    });
  }, [activeStoreIdForForm]);

  const toggleProductSelection = (productId: string) => {
    setForm((prev) => {
      const exists = prev.productIds.includes(productId);
      return {
        ...prev,
        productIds: exists
          ? prev.productIds.filter((id) => id !== productId)
          : [...prev.productIds, productId],
      };
    });
  };

  const startEdit = (coupon: CouponItem) => {
    setEditingCouponId(coupon.id);
    setForm({
      targetStoreId: coupon.storeId,
      code: coupon.code || '',
      discountType: coupon.discountType || 'PERCENTAGE',
      discountValue: coupon.discountValue !== undefined ? String(coupon.discountValue) : '',
      scope: coupon.scope || 'ALL_PRODUCTS',
      categoryId: coupon.categoryId || '',
      productIds: Array.isArray(coupon.productIds) ? coupon.productIds : [],
      everyNthItem:
        coupon.everyNthItem && coupon.everyNthItem > 1 ? String(coupon.everyNthItem) : '',
      minOrderAmount:
        coupon.minOrderAmount !== null && coupon.minOrderAmount !== undefined
          ? String(coupon.minOrderAmount)
          : '',
      maxDiscountAmount:
        coupon.maxDiscountAmount !== null && coupon.maxDiscountAmount !== undefined
          ? String(coupon.maxDiscountAmount)
          : '',
      maxUses:
        coupon.maxUses !== null && coupon.maxUses !== undefined ? String(coupon.maxUses) : '',
      expiresAt: toDatetimeLocalValue(coupon.expiresAt),
      isActive: Boolean(coupon.isActive),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cancelEdit = () => {
    setEditingCouponId(null);
    setForm({ ...emptyForm, targetStoreId: filteredStoreId || '' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const storeTarget = form.targetStoreId || filteredStoreId;
    if (!storeTarget) {
      alert('Válassz ki egy boltot a kuponhoz!');
      return;
    }

    if (form.scope === 'CATEGORY' && !form.categoryId) {
      alert('Kategóriához kötött kuponnál válassz ki egy kategóriát!');
      return;
    }
    if (form.scope === 'SPECIFIC_PRODUCTS' && form.productIds.length === 0) {
      alert('Termékhez kötött kuponnál válassz ki legalább egy terméket!');
      return;
    }

    setSubmitting(true);
    try {
      const nthNum = form.everyNthItem === '' ? null : Number(form.everyNthItem);

      const payload = {
        code: form.code.trim().toUpperCase(),
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        scope: form.scope,
        categoryId: form.scope === 'CATEGORY' ? form.categoryId : null,
        productIds: form.scope === 'SPECIFIC_PRODUCTS' ? form.productIds : null,
        everyNthItem: nthNum && nthNum > 1 ? nthNum : null,
        minOrderAmount: form.minOrderAmount === '' ? null : Number(form.minOrderAmount),
        maxDiscountAmount: form.maxDiscountAmount === '' ? null : Number(form.maxDiscountAmount),
        maxUses: form.maxUses === '' ? null : Number(form.maxUses),
        expiresAt: form.expiresAt === '' ? null : new Date(form.expiresAt).toISOString(),
        isActive: form.isActive,
      };

      const url = editingCouponId
        ? `/coupon/${editingCouponId}?storeId=${storeTarget}`
        : `/coupon/store/${storeTarget}`;
      const method = editingCouponId ? 'PATCH' : 'POST';

      const res = await fetchWithAuth(url, {
        method,
        body: JSON.stringify(payload),
      });

      if (res?.error) {
        alert(res.message || 'Hiba a kupon mentésekor');
        return;
      }

      cancelEdit();
      await loadCoupons();
    } catch (err: any) {
      alert(err?.message || 'Hiba történt a mentés során');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActive = async (coupon: CouponItem) => {
    try {
      await fetchWithAuth(`/coupon/${coupon.id}?storeId=${coupon.storeId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !coupon.isActive }),
      });
      setCoupons((prev) =>
        prev.map((c) => (c.id === coupon.id ? { ...c, isActive: !c.isActive } : c)),
      );
    } catch {
      alert('Nem sikerült módosítani a kupon állapotát.');
    }
  };

  const handleDelete = async (coupon: CouponItem) => {
    if (!confirm(`Biztosan törlöd a(z) "${coupon.code}" kupont?`)) return;
    try {
      await fetchWithAuth(`/coupon/${coupon.id}?storeId=${coupon.storeId}`, {
        method: 'DELETE',
      });
      if (editingCouponId === coupon.id) {
        cancelEdit();
      }
      setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
    } catch {
      alert('Hiba a kupon törlésekor.');
    }
  };

  const getStoreLabel = (c: CouponItem) =>
    c.store?.name || stores.find((s) => s.id === c.storeId)?.name || c.storeId.slice(0, 8);

  const formatScopeLabel = (c: CouponItem) => {
    const scope = c.scope || 'ALL_PRODUCTS';
    const nthText = c.everyNthItem && c.everyNthItem > 1 ? ` • Minden ${c.everyNthItem}. db` : '';

    if (scope === 'CATEGORY') {
      const catName = categories.find((cat) => cat.id === c.categoryId)?.name || 'Kategória';
      return `Kategória: ${catName}${nthText}`;
    }
    if (scope === 'SPECIFIC_PRODUCTS') {
      const count = Array.isArray(c.productIds) ? c.productIds.length : 0;
      return `Kiválasztott termékek (${count} db)${nthText}`;
    }
    return `Minden termék${nthText}`;
  };

  return (
    <div className="text-white space-y-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-indigo-900/30">
        <div>
          <h1 className="text-3xl font-black uppercase italic">Kuponok (Admin)</h1>
          <p className="text-gray-400 text-sm mt-1">
            {filteredStoreId
              ? `Szűrt nézet: ${stores.find((s) => s.id === filteredStoreId)?.name || 'Kiválasztott bolt'}`
              : 'Összes bolt kedvezménykódjainak kezelése'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => router.push('/admin/stores')}
          className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl text-xs font-bold border border-white/10 transition"
        >
          ← Vissza a boltokhoz
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-[#001529] p-6 md:p-8 rounded-3xl border border-indigo-900/30 shadow-2xl space-y-5"
      >
        <div className="flex justify-between items-center">
          <h2 className="text-sm font-black uppercase tracking-widest text-indigo-400">
            {editingCouponId ? `Kupon szerkesztése (${form.code})` : 'Új kupon létrehozása'}
          </h2>
          {editingCouponId && (
            <button
              type="button"
              onClick={cancelEdit}
              className="text-xs font-bold text-gray-400 hover:text-white underline"
            >
              Szerkesztés megszakítása
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <select
            required
            disabled={Boolean(editingCouponId) || Boolean(filteredStoreId)}
            value={activeStoreIdForForm}
            onChange={(e) =>
              setForm({
                ...form,
                targetStoreId: e.target.value,
                categoryId: '',
                productIds: [],
              })
            }
            className="bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500 disabled:opacity-60"
          >
            <option value="">-- Bolt kiválasztása --</option>
            {stores.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </select>

          <input
            required
            placeholder="Kuponkód (pl. VIP20)"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            className="bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm font-mono uppercase outline-none focus:border-indigo-500"
          />

          <select
            value={form.discountType}
            onChange={(e) =>
              setForm({ ...form, discountType: e.target.value as 'PERCENTAGE' | 'FIXED' })
            }
            className="bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
          >
            <option value="PERCENTAGE">Százalékos (%)</option>
            <option value="FIXED">Fix összeg (Ft)</option>
          </select>

          <input
            required
            type="number"
            min="1"
            max={form.discountType === 'PERCENTAGE' ? 100 : undefined}
            placeholder={form.discountType === 'PERCENTAGE' ? 'Kedvezmény (%)' : 'Kedvezmény (Ft)'}
            value={form.discountValue}
            onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
            className="bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/5">
          <div>
            <label className="text-[10px] text-gray-400 font-bold uppercase block mb-1.5">
              Érvényesség (mely termékekre)
            </label>
            <select
              value={form.scope}
              onChange={(e) =>
                setForm({
                  ...form,
                  scope: e.target.value as CouponScope,
                  categoryId: '',
                  productIds: [],
                })
              }
              className="w-full bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
            >
              <option value="ALL_PRODUCTS">Minden termékre</option>
              <option value="CATEGORY">Adott kategóriára</option>
              <option value="SPECIFIC_PRODUCTS">Kiválasztott termékekre</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] text-gray-400 font-bold uppercase block mb-1.5">
              Minden N-edik termékre (üres = minden darabra)
            </label>
            <input
              type="number"
              min="1"
              placeholder="Pl. 2 (minden 2. db) vagy 3 (minden 3. db)"
              value={form.everyNthItem}
              onChange={(e) => setForm({ ...form, everyNthItem: e.target.value })}
              className="w-full bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {form.scope === 'CATEGORY' && (
          <div>
            <label className="text-[10px] text-gray-400 font-bold uppercase block mb-1.5">
              Válassz kategóriát
            </label>
            <select
              required
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              className="w-full bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
            >
              <option value="">-- Válassz kategóriát --</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {form.scope === 'SPECIFIC_PRODUCTS' && (
          <div>
            <label className="text-[10px] text-gray-400 font-bold uppercase block mb-2">
              Válassz termékeket ({form.productIds.length} kiválasztva)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-3 bg-[#000b1a] rounded-xl border border-indigo-900/30">
              {products.map((prod) => {
                const checked = form.productIds.includes(prod.id);
                return (
                  <label
                    key={prod.id}
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer text-xs transition ${
                      checked
                        ? 'bg-indigo-600/20 border-indigo-500 text-white'
                        : 'bg-white/5 border-white/5 text-gray-300 hover:bg-white/10'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleProductSelection(prod.id)}
                      className="w-4 h-4 accent-indigo-600"
                    />
                    <span className="truncate flex-1 font-semibold">{prod.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <input
            type="number"
            min="0"
            placeholder="Min. kosárérték (Ft)"
            value={form.minOrderAmount}
            onChange={(e) => setForm({ ...form, minOrderAmount: e.target.value })}
            className="bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
          />
          <input
            type="number"
            min="0"
            placeholder="Max. kedvezmény (Ft)"
            value={form.maxDiscountAmount}
            onChange={(e) => setForm({ ...form, maxDiscountAmount: e.target.value })}
            className="bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
          />
          <input
            type="number"
            min="1"
            placeholder="Max. felhasználás (db)"
            value={form.maxUses}
            onChange={(e) => setForm({ ...form, maxUses: e.target.value })}
            className="bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
          />
          <input
            type="datetime-local"
            value={form.expiresAt}
            onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
            className="bg-[#000b1a] border border-indigo-900/40 rounded-xl p-3.5 text-sm outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex justify-between items-center pt-2">
          <label className="flex items-center gap-2 text-xs font-bold text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="w-4 h-4 accent-indigo-600"
            />
            Aktív kupon
          </label>
          <div className="flex items-center gap-3">
            {editingCouponId && (
              <button
                type="button"
                onClick={cancelEdit}
                className="px-4 py-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-xs font-bold text-gray-300 transition"
              >
                Mégse
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 rounded-xl text-xs font-black uppercase tracking-widest transition disabled:opacity-50"
            >
              {submitting
                ? 'Mentés...'
                : editingCouponId
                  ? 'Módosítások mentése'
                  : '+ Kupon létrehozása'}
            </button>
          </div>
        </div>
      </form>

      <div className="bg-[#001529]/70 border border-indigo-900/30 rounded-3xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-indigo-400 animate-pulse font-bold">
            Kuponok betöltése...
          </div>
        ) : coupons.length === 0 ? (
          <div className="p-10 text-center text-gray-500 italic">
            Nincs megjeleníthető kupon ehhez a szűréshez.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#000b1a] text-[10px] text-indigo-400 font-black uppercase tracking-widest border-b border-indigo-900/30">
                <th className="p-4">Bolt</th>
                <th className="p-4">Kód</th>
                <th className="p-4">Kedvezmény</th>
                <th className="p-4">Érvényesség</th>
                <th className="p-4">Felhasználás</th>
                <th className="p-4">Lejárat</th>
                <th className="p-4">Állapot</th>
                <th className="p-4 text-right">Műveletek</th>
              </tr>
            </thead>
            <tbody>
              {coupons.map((c) => (
                <tr key={c.id} className="border-b border-white/5 hover:bg-white/5">
                  <td className="p-4 text-indigo-300 font-bold text-xs">{getStoreLabel(c)}</td>
                  <td className="p-4 font-mono font-black text-white">{c.code}</td>
                  <td className="p-4 text-emerald-400 font-bold">
                    {c.discountType === 'PERCENTAGE'
                      ? `${Number(c.discountValue)}%`
                      : `${Number(c.discountValue).toLocaleString('hu-HU')} Ft`}
                  </td>
                  <td className="p-4 text-gray-300 text-xs">{formatScopeLabel(c)}</td>
                  <td className="p-4 text-gray-300 font-mono">
                    {c.usedCount} / {c.maxUses ?? '∞'}
                  </td>
                  <td className="p-4 text-gray-400 text-xs">
                    {c.expiresAt ? new Date(c.expiresAt).toLocaleString('hu-HU') : 'Nincs'}
                  </td>
                  <td className="p-4">
                    <button
                      type="button"
                      onClick={() => toggleActive(c)}
                      className={`px-3 py-1 rounded-full text-[10px] font-black uppercase ${
                        c.isActive
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          : 'bg-gray-700/40 text-gray-400 border border-gray-600/30'
                      }`}
                    >
                      {c.isActive ? 'Aktív' : 'Inaktív'}
                    </button>
                  </td>
                  <td className="p-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => startEdit(c)}
                      className="px-3 py-1.5 bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600 hover:text-white rounded-lg text-xs font-bold transition"
                    >
                      Szerkesztés
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(c)}
                      className="px-3 py-1.5 bg-red-600/20 text-red-400 hover:bg-red-600 hover:text-white rounded-lg text-xs font-bold transition"
                    >
                      Törlés
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
