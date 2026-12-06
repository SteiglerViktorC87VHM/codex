'use client';
import { API_URL } from "../../../../../lib/api-base";
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { fetchWithAuth } from '../../../../../lib/api';
import ForbiddenAccess from '../../../../../components/ForbiddenAccess';


interface SpecRow {
  key: string;
  value: string;
}

export default function CreateProductPage() {
  const params = useParams();
  const storeId = params.storeId as string;
  return <CreateProductPageContent key={`${storeId}`} storeId={storeId} />;
}

function CreateProductPageContent({ storeId }: { storeId: string }) {

  const [loading, setLoading] = useState(false);
  const [access, setAccess] = useState<'loading' | 'allowed' | 'forbidden' | 'error'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const check = async () => {
      try {
        const token = localStorage.getItem('token');
        if (!token) { window.location.href = '/login'; return; }
        const response = await fetch(`${API_URL}/store-team/store/${encodeURIComponent(storeId)}/access/products`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal,
        });
        if (!active) return;
        if (response.status === 401) { localStorage.removeItem('token'); window.location.href = '/login'; return; }
        setAccess(response.status === 204 ? 'allowed' : response.status === 403 ? 'forbidden' : 'error');
      } catch { if (active) setAccess('error'); }
    };
    void check();
    return () => { active = false; controller.abort(); };
  }, [storeId]);
  const [formData, setFormData] = useState({
    name: '',
    price: '',
    compareAtPrice: '',
    stock: '1',
    categoryName: '',
    sku: '',
    brand: '',
    weight: '',
    shortDescription: '',
    description: '',
    imageUrl: '',
  });

  const [galleryInput, setGalleryInput] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [specs, setSpecs] = useState<SpecRow[]>([{ key: '', value: '' }]);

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

  const addSpecRow = () => setSpecs((prev) => [...prev, { key: '', value: '' }]);
  const removeSpecRow = (index: number) => setSpecs((prev) => prev.filter((_, i) => i !== index));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (access !== 'allowed' || loading) return;
    setLoading(true);

    try {
      const specifications: Record<string, string> = {};
      specs.forEach((row) => {
        if (row.key.trim() && row.value.trim()) {
          specifications[row.key.trim()] = row.value.trim();
        }
      });

      const payload: any = {
        name: formData.name.trim(),
        price: Number(formData.price),
        stock: Number(formData.stock),
        categoryName: formData.categoryName.trim(),
        shortDescription: formData.shortDescription.trim() || undefined,
        description: formData.description.trim() || undefined,
        imageUrl: formData.imageUrl.trim() || undefined,
        images,
        sku: formData.sku.trim() || undefined,
        brand: formData.brand.trim() || undefined,
        specifications,
      };

      if (formData.compareAtPrice !== '') {
        payload.compareAtPrice = Number(formData.compareAtPrice);
      }
      if (formData.weight !== '') {
        payload.weight = Number(formData.weight);
      }

      await fetchWithAuth(`/product/store/${storeId}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      alert('Sikeres mentés!');
      window.location.href = `/stores/${storeId}`;
    } catch (err: any) {
      if (err?.statusCode === 403 || err?.status === 403) { setAccess('forbidden'); return; }
      alert(err?.message || 'Hiba a mentés során! Ellenőrizd a konzolt.');
    } finally {
      setLoading(false);
    }
  };

  if (access === 'forbidden') return <ForbiddenAccess title="Termékkezelés zárolva" message="Nincs jogosultságod a bolt termékeinek kezeléséhez." />;
  if (access === 'error') return <div role="alert" className="p-10 text-red-400">A hozzáférés ellenőrzése sikertelen. Frissítsd az oldalt!</div>;
  if (access !== 'allowed') return <div className="p-10 text-blue-400 font-bold">Jogosultság ellenőrzése...</div>;

  return (
    <div className="min-h-screen bg-[#000b1a] flex items-center justify-center p-2 sm:p-5 text-white">
      <form
        onSubmit={handleSubmit}
        className="bg-[#001529] min-w-0 p-4 md:p-8 rounded-2xl border border-blue-900/30 w-full max-w-2xl shadow-2xl space-y-6"
      >
        <h1 className="text-2xl font-black italic text-blue-400 uppercase text-center tracking-tighter">
          ÚJ TERMÉK LÉTREHOZÁSA
        </h1>

        <div className="space-y-4">
          <h2 className="text-xs font-black uppercase tracking-widest text-blue-500">Alapadatok</h2>
          <input
            required
            className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 font-semibold"
            pattern={String.raw`.*\S.*`}
            aria-label="Termék neve"
            placeholder="Termék neve *"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <input
              required
              type="number"
              min="0"
              className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 font-semibold"
              max="99999999.99"
              step="0.01"
              aria-label="Ár (Ft)"
              placeholder="Ár (Ft) *"
              value={formData.price}
              onChange={(e) => setFormData({ ...formData, price: e.target.value })}
            />
            <input
              type="number"
              min="0"
              className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 font-semibold"
              max="99999999.99"
              step="0.01"
              aria-label="Akció előtti ár (Ft)"
              placeholder="Akció előtti ár (Ft)"
              value={formData.compareAtPrice}
              onChange={(e) => setFormData({ ...formData, compareAtPrice: e.target.value })}
            />
            <input
              required
              type="number"
              min="0"
              className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 font-semibold"
              max="2147483647"
              aria-label="Készlet (db)"
              placeholder="Készlet (db) *"
              value={formData.stock}
              onChange={(e) => setFormData({ ...formData, stock: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <input
              required
              className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 font-semibold"
              pattern={String.raw`.*\S.*`}
              aria-label="Kategória"
              placeholder="Kategória *"
              value={formData.categoryName}
              onChange={(e) => setFormData({ ...formData, categoryName: e.target.value })}
            />
            <input
              className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 font-semibold"
              maxLength={100}
              aria-label="Márka (pl. Nike)"
              placeholder="Márka (pl. Nike)"
              value={formData.brand}
              onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
            />
            <input
              className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 font-semibold"
              maxLength={100}
              aria-label="Cikkszám / SKU"
              placeholder="Cikkszám / SKU"
              value={formData.sku}
              onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
            />
          </div>

          <div>
            <input
              type="number"
              step="0.001"
              min="0"
              className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 font-semibold"
              max="99999.999"
              aria-label="Súly (kg, pl. 0.45)"
              placeholder="Súly (kg, pl. 0.45)"
              value={formData.weight}
              onChange={(e) => setFormData({ ...formData, weight: e.target.value })}
            />
          </div>
        </div>

        <div className="space-y-3 pt-4 border-t border-blue-900/30">
          <h2 className="text-xs font-black uppercase tracking-widest text-blue-500">Képek</h2>
          <input
            type="url"
            className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 text-sm"
            aria-label="Főkép URL (https://...)"
            placeholder="Főkép URL (https://...)"
            value={formData.imageUrl}
            onChange={(e) => setFormData({ ...formData, imageUrl: e.target.value })}
          />
          {formData.imageUrl && (
            <img
              src={formData.imageUrl}
              alt="Főkép előnézet"
              className="w-28 h-28 object-cover rounded-xl border border-blue-500/30"
            />
          )}

          <div className="flex gap-2">
            <input
              type="url"
              className="min-w-0 flex-1 bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 outline-none focus:border-blue-500 text-sm"
              aria-label="További galéria kép URL..."
              placeholder="További galéria kép URL..."
              value={galleryInput}
              onChange={(e) => setGalleryInput(e.target.value)}
            />
            <button
              type="button"
              onClick={addGalleryImage}
              className="px-4 bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white rounded-xl text-xs font-black uppercase transition"
            >
              + Hozzáad
            </button>
          </div>

          {images.length > 0 && (
            <div className="flex flex-wrap gap-3 pt-1">
              {images.map((url, idx) => (
                <div key={idx} className="relative group">
                  <img
                    src={url}
                    alt={`Galéria ${idx + 1}`}
                    className="w-20 h-20 object-cover rounded-xl border border-white/10"
                  />
                  <button
                    type="button"
                    onClick={() => removeGalleryImage(idx)}
                    className="absolute -top-2 -right-2 bg-red-600 text-white w-5 h-5 rounded-full text-xs font-bold"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 pt-4 border-t border-blue-900/30">
          <h2 className="text-xs font-black uppercase tracking-widest text-blue-500">Leírások</h2>
          <input
            maxLength={300}
            className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 text-sm"
            aria-label="Rövid leírás (max 300 karakter)"
            placeholder="Rövid leírás (max 300 karakter)"
            value={formData.shortDescription}
            onChange={(e) => setFormData({ ...formData, shortDescription: e.target.value })}
          />
          <textarea
            rows={5}
            className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 text-sm resize-y"
            aria-label="Részletes termékleírás..."
            placeholder="Részletes termékleírás..."
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          />
        </div>

        <div className="space-y-3 pt-4 border-t border-blue-900/30">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h2 className="text-xs font-black uppercase tracking-widest text-blue-500">
              Specifikációk / Tulajdonságok
            </h2>
            <button
              type="button"
              onClick={addSpecRow}
              className="text-xs font-bold text-blue-400 hover:text-blue-300"
            >
              + Új tulajdonság
            </button>
          </div>
          {specs.map((row, idx) => (
            <div key={idx} className="flex gap-2">
              <input
                className="min-w-0 flex-1 bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 text-sm outline-none focus:border-blue-500"
                aria-label="Pl. Szín"
                placeholder="Pl. Szín"
                value={row.key}
                onChange={(e) => updateSpec(idx, 'key', e.target.value)}
              />
              <input
                className="min-w-0 flex-1 bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 text-sm outline-none focus:border-blue-500"
                aria-label="Pl. Fekete"
                placeholder="Pl. Fekete"
                value={row.value}
                onChange={(e) => updateSpec(idx, 'value', e.target.value)}
              />
              {specs.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeSpecRow(idx)}
                  className="px-3 text-red-400 hover:bg-red-500/10 rounded-xl"
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex gap-4 pt-4">
          <button
            type="button"
            onClick={() => (window.location.href = `/stores/${storeId}`)}
            className="flex-1 py-4 text-slate-300 border border-gray-700 rounded-xl font-bold uppercase text-[10px] tracking-widest hover:bg-gray-800 transition-all"
          >
            Mégse
          </button>
          <button
            disabled={loading}
            className="flex-[2] bg-blue-600 hover:bg-blue-500 text-white py-4 rounded-xl font-black uppercase text-[10px] tracking-widest shadow-lg shadow-blue-900/40 transition-all active:scale-95 disabled:opacity-50"
          >
            {loading ? 'KÜLDÉS...' : 'MENTÉS'}
          </button>
        </div>
      </form>
    </div>
  );
}