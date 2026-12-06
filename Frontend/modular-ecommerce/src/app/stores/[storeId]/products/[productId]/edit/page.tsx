'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { fetchWithAuth } from '../../../../../../lib/api';
import ForbiddenAccess from '../../../../../../components/ForbiddenAccess';

interface SpecRow {
  key: string;
  value: string;
}

export default function EditProductPage() {
  const params = useParams();
  const storeId = params.storeId as string;
  const productId = params.productId as string;
  return <EditProductPageContent key={`${storeId}:${productId}`} storeId={storeId} productId={productId} />;
}

function EditProductPageContent({ storeId, productId }: { storeId: string; productId: string }) {
  const router = useRouter();

  const [formData, setFormData] = useState({
    name: '',
    price: '' as any,
    compareAtPrice: '' as any,
    stock: '' as any,
    categoryName: '',
    sku: '',
    brand: '',
    weight: '' as any,
    shortDescription: '',
    description: '',
    imageUrl: '',
  });

  const [originalStock, setOriginalStock] = useState<number | null>(null);
  const [galleryInput, setGalleryInput] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [specs, setSpecs] = useState<SpecRow[]>([{ key: '', value: '' }]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isForbidden, setIsForbidden] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    fetchWithAuth(`/product/manage/store/${storeId}/${productId}`, { cache: 'no-store' })
      .then((product) => {
        if (!active) return;
        if (product?.id !== productId) throw new Error('A termék betöltése sikertelen.');
        setOriginalStock(Number(product.stock ?? 0));
        setFormData({
          name: product.name || '',
          price: product.price ?? '',
          compareAtPrice: product.compareAtPrice ?? '',
          stock: product.stock ?? 0,
          categoryName: product.category?.name || '',
          sku: product.sku || '',
          brand: product.brand || '',
          weight: product.weight ?? '',
          shortDescription: product.shortDescription || '',
          description: product.description || '',
          imageUrl: product.imageUrl || '',
        });
        setImages(Array.isArray(product.images) ? product.images : []);

        const specEntries = Object.entries(product.specifications || {});
        setSpecs(
          specEntries.length > 0
            ? specEntries.map(([key, value]) => ({ key, value: String(value) }))
            : [{ key: '', value: '' }],
        );
      })
      .catch((err: any) => {
        if (!active) return;
        if (err?.statusCode === 403 || err?.status === 403) setIsForbidden(true);
        else setLoadError(true);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [storeId, productId]);

  const addGalleryImage = () => {
    const trimmed = galleryInput.trim();
    if (!trimmed) return;
    setImages((prev) => [...prev, trimmed]);
    setGalleryInput('');
  };

  const removeGalleryImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  const updateSpec = (index: number, field: 'key' | 'value', val: string) => {
    setSpecs((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: val } : row)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isForbidden || loadError || loading || saving) return;
    setSaving(true);

    try {
      if (originalStock === null) throw new Error('A termék adatai nem töltődtek be!');
      const specifications: Record<string, string> = {};
      specs.forEach((row) => {
        if (row.key.trim() && row.value.trim()) {
          specifications[row.key.trim()] = row.value.trim();
        }
      });

      await fetchWithAuth(`/product/${productId}?storeId=${storeId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: formData.name.trim(),
          price: Number(formData.price),
          compareAtPrice: formData.compareAtPrice === '' ? null : Number(formData.compareAtPrice),
          ...(Number(formData.stock) !== originalStock ? {
            stock: Number(formData.stock), expectedStock: originalStock,
          } : {}),
          categoryName: formData.categoryName.trim(),
          sku: formData.sku.trim(),
          brand: formData.brand.trim(),
          weight: formData.weight === '' ? null : Number(formData.weight),
          shortDescription: formData.shortDescription.trim(),
          description: formData.description.trim(),
          imageUrl: formData.imageUrl.trim(),
          images,
          specifications,
        }),
      });
      alert('Sikeres mentés!');
      router.push(`/stores/${storeId}/products`);
    } catch (err: any) {
      if (err?.statusCode === 403 || err?.status === 403) { setIsForbidden(true); return; }
      alert(err?.message || 'Hiba! A backend nem fogadta el az adatokat.');
    } finally {
      setSaving(false);
    }
  };

  if (isForbidden) return <ForbiddenAccess title="Termékkezelés zárolva" message="Nincs jogosultságod a termék kezeléséhez ebben a boltban." />;
  if (loadError) return <div role="alert" className="p-10 text-red-400">Nem sikerült betölteni a terméket. Frissítsd az oldalt!</div>;
  if (loading) return <div className="p-10 text-white font-bold">Betöltés...</div>;

  return (
    <div className="max-w-2xl mx-auto my-3 p-4 sm:my-8 sm:p-8 bg-slate-900 rounded-3xl border border-blue-900/30 text-white">
      <h1 className="text-2xl font-bold mb-6">Termék módosítása</h1>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="product-name" className="text-gray-400 text-xs font-bold uppercase">Termék neve</label>
            <input id="product-name"
            type="text"
            pattern={String.raw`.*\S.*`}
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            className="w-full bg-slate-800 p-3.5 rounded-xl outline-none border border-blue-900/20 mt-1"
            required
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="product-price" className="text-gray-400 text-xs font-bold uppercase">Ár (Ft)</label>
            <input id="product-price"
              type="number"
              min="0"
              max="99999999.99"
              step="0.01"
              value={formData.price}
              onChange={(e) => setFormData({ ...formData, price: e.target.value })}
              className="w-full bg-slate-800 p-3.5 rounded-xl outline-none mt-1"
              required
            />
          </div>
          <div>
            <label htmlFor="product-compareAtPrice" className="text-gray-400 text-xs font-bold uppercase">Akció előtti ár</label>
            <input id="product-compareAtPrice"
              type="number"
              min="0"
              max="99999999.99"
              step="0.01"
              value={formData.compareAtPrice}
              onChange={(e) => setFormData({ ...formData, compareAtPrice: e.target.value })}
              className="w-full bg-slate-800 p-3.5 rounded-xl outline-none mt-1"
            />
          </div>
          <div>
            <label htmlFor="product-stock" className="text-gray-400 text-xs font-bold uppercase">Készlet (db)</label>
            <input id="product-stock"
              type="number"
              min="0"
              max="2147483647"
              value={formData.stock}
              onChange={(e) => setFormData({ ...formData, stock: e.target.value })}
              className="w-full bg-slate-800 p-3.5 rounded-xl outline-none mt-1"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="product-categoryName" className="text-gray-400 text-xs font-bold uppercase">Kategória</label>
            <input id="product-categoryName"
              type="text"
              value={formData.categoryName}
              onChange={(e) => setFormData({ ...formData, categoryName: e.target.value })}
              className="w-full bg-slate-800 p-3.5 rounded-xl outline-none mt-1"
            />
          </div>
          <div>
            <label htmlFor="product-brand" className="text-gray-400 text-xs font-bold uppercase">Márka</label>
            <input id="product-brand"
              type="text"
              maxLength={100}
              value={formData.brand}
              onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
              className="w-full bg-slate-800 p-3.5 rounded-xl outline-none mt-1"
            />
          </div>
          <div>
            <label htmlFor="product-sku" className="text-gray-400 text-xs font-bold uppercase">Cikkszám (SKU)</label>
            <input id="product-sku"
              type="text"
              maxLength={100}
              value={formData.sku}
              onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
              className="w-full bg-slate-800 p-3.5 rounded-xl outline-none mt-1"
            />
          </div>
        </div>

        <div>
          <label htmlFor="product-weight" className="text-gray-400 text-xs font-bold uppercase">Súly (kg)</label>
            <input id="product-weight"
            type="number"
            step="0.001"
            min="0"
            max="99999.999"
            value={formData.weight}
            onChange={(e) => setFormData({ ...formData, weight: e.target.value })}
            className="w-full bg-slate-800 p-3.5 rounded-xl outline-none mt-1"
          />
        </div>

        <div className="space-y-3 pt-4 border-t border-white/10">
          <label htmlFor="product-imageUrl" className="text-gray-400 text-xs font-bold uppercase">Főkép URL</label>
            <input id="product-imageUrl"
            type="url"
            value={formData.imageUrl}
            onChange={(e) => setFormData({ ...formData, imageUrl: e.target.value })}
            className="w-full bg-slate-800 p-3.5 rounded-xl outline-none text-sm"
            aria-label="https://..."
            placeholder="https://..."
          />
          {formData.imageUrl && (
            <img src={formData.imageUrl} alt="Előnézet" className="w-24 h-24 object-cover rounded-xl" />
          )}

          <div className="flex gap-2">
            <input
              type="url"
              value={galleryInput}
              onChange={(e) => setGalleryInput(e.target.value)}
              className="min-w-0 flex-1 bg-slate-800 p-3 rounded-xl outline-none text-sm"
              aria-label="Galéria kép URL hozzáadása..."
              placeholder="Galéria kép URL hozzáadása..."
            />
            <button
              type="button"
              onClick={addGalleryImage}
              className="px-4 bg-blue-600/20 hover:bg-blue-600 rounded-xl text-xs font-bold"
            >
              + Hozzáad
            </button>
          </div>
          {images.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {images.map((url, idx) => (
                <div key={idx} className="relative">
                  <img src={url} alt="" className="w-16 h-16 object-cover rounded-lg" />
                  <button
                    type="button"
                    onClick={() => removeGalleryImage(idx)}
                    className="absolute -top-2 -right-2 bg-red-600 text-white w-5 h-5 rounded-full text-xs"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 pt-4 border-t border-white/10">
          <div>
            <label htmlFor="product-shortDescription" className="text-gray-400 text-xs font-bold uppercase">Rövid leírás</label>
            <input id="product-shortDescription"
              maxLength={300}
              value={formData.shortDescription}
              onChange={(e) => setFormData({ ...formData, shortDescription: e.target.value })}
              className="w-full bg-slate-800 p-3.5 rounded-xl outline-none text-sm mt-1"
            />
          </div>
          <div>
            <label htmlFor="product-description" className="text-gray-400 text-xs font-bold uppercase">Részletes leírás</label>
            <textarea id="product-description"
              rows={5}
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full bg-slate-800 p-3.5 rounded-xl outline-none text-sm mt-1 resize-y"
            />
          </div>
        </div>

        <div className="space-y-2 pt-4 border-t border-white/10">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <label className="text-gray-400 text-xs font-bold uppercase">Specifikációk</label>
            <button
              type="button"
              onClick={() => setSpecs((prev) => [...prev, { key: '', value: '' }])}
              className="text-xs text-blue-400 font-bold"
            >
              + Sor hozzáadása
            </button>
          </div>
          {specs.map((row, idx) => (
            <div key={idx} className="flex gap-2">
              <input
                value={row.key}
                onChange={(e) => updateSpec(idx, 'key', e.target.value)}
                aria-label="Tulajdonság"
                placeholder="Tulajdonság"
                className="min-w-0 flex-1 bg-slate-800 p-3 rounded-xl text-sm outline-none"
              />
              <input
                value={row.value}
                onChange={(e) => updateSpec(idx, 'value', e.target.value)}
                aria-label="Érték"
                placeholder="Érték"
                className="min-w-0 flex-1 bg-slate-800 p-3 rounded-xl text-sm outline-none"
              />
              {specs.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSpecs((prev) => prev.filter((_, i) => i !== idx))}
                  className="px-3 text-red-400"
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full bg-blue-600 py-4 rounded-xl font-bold hover:bg-blue-500 transition disabled:opacity-50 mt-4"
        >
          {saving ? 'Mentés...' : 'Módosítások mentése'}
        </button>
      </form>
    </div>
  );
}