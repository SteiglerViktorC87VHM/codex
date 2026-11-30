'use client';
import { useState } from 'react';
import { fetchWithAuth } from '../../../lib/api';

export default function CreateStorePage() {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: '', slug: '' });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const payload: any = { name: formData.name };
      
      if (formData.slug.trim() !== '') {
        payload.slug = formData.slug.trim();
      }

      await fetchWithAuth('/store', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setSuccess(true);

      setTimeout(() => {
        window.location.href = '/stores';
      }, 1500);

    } catch (err: any) {
      // --- SZIGORÚBB ÉS OKOSABB HIBAKEZELÉS ---
      const errorText = err?.message?.toLowerCase() || '';
      const stringifiedErr = JSON.stringify(err).toLowerCase();
      
      // Megnézzük a message-et, a státuszkódot, és magát az error objektumot is "forbidden", "403" vagy "jogosultság" szavakra vadászva
      if (
        err?.status === 403 || 
        errorText.includes('forbidden') || 
        errorText.includes('jogosultság') ||
        errorText.includes('403') ||
        stringifiedErr.includes('403') ||
        stringifiedErr.includes('forbidden')
      ) {
        setError('Nincs jogosultságod a művelet végrehajtásához!');
      } else {
        setError(err.message || 'Hiba történt a mentés során. Lehet, hogy ez a név vagy URL már foglalt.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#000b1a] flex items-center justify-center p-8 text-white">
      <div className="w-full max-w-md">
        <h1 className="text-3xl font-bold mb-8 text-center">Új áruház indítása</h1>
        
        {success ? (
          <div className="bg-green-500/20 border border-green-500 text-green-400 p-8 rounded-2xl text-center shadow-lg">
            <p className="text-2xl font-bold">✅ SIKERES LÉTREHOZÁS!</p>
            <p className="text-sm mt-2 opacity-80">Visszairányítunk a boltjaidhoz...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6 bg-[#001529] p-8 rounded-2xl border border-blue-900/20 shadow-2xl">
            
            {/* Hibajelölő doboz */}
            {error && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-400 p-4 rounded-xl text-xs font-bold text-center">
                ⚠️ {error}
              </div>
            )}

            <div>
              <label htmlFor="new-store-name" className="block text-blue-300 text-xs font-bold mb-2 uppercase tracking-widest">Áruház neve *</label>
              <input
                id="new-store-name"
                required
                placeholder="Pl. Kedvenc Boltom"
                className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 transition-all"
                onChange={(e) => setFormData({...formData, name: e.target.value})}
              />
            </div>

            <div>
              <label htmlFor="new-store-slug" className="block text-blue-300 text-xs font-bold mb-2 uppercase tracking-widest">Egyedi URL (Opcionális)</label>
              <input
                id="new-store-slug" aria-describedby="new-store-slug-help"
                placeholder="Hagyd üresen az automata generáláshoz"
                className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-4 outline-none focus:border-blue-500 transition-all text-gray-400"
                onChange={(e) => setFormData({...formData, slug: e.target.value})}
              />
              <p id="new-store-slug-help" className="text-xs text-slate-300 mt-2 px-1">
                Példa: ha a név "Teszt Bolt", a URL "teszt-bolt" lesz.
              </p>
            </div>

            <div className="flex gap-4 pt-4">
              <button
                type="button"
                onClick={() => window.location.href = '/stores'}
                className="flex-1 py-4 text-slate-300 border border-gray-800 rounded-xl font-bold hover:bg-gray-800 transition-all uppercase text-xs"
              >
                Mégse
              </button> 
              <button
                type="submit"
                disabled={loading}
                className="flex-[2] bg-blue-600 hover:bg-blue-500 py-4 rounded-xl font-bold shadow-lg shadow-blue-900/20 transition-all uppercase text-xs"
              >
                {loading ? 'Mentés...' : 'Bolt létrehozása'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}