'use client';
import { API_URL } from "../../../../lib/api-base";
import Link from 'next/link';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import ForbiddenAccess from '../../../../components/ForbiddenAccess';

interface MarketplaceChannel {
  key: string;
  name: string;
  description: string;
  contentType: string;
}

export default function StoreMarketplacesPage() {
  const { storeId } = useParams();
  const router = useRouter();
  const currentStoreId =
    typeof storeId === 'string' ? storeId : Array.isArray(storeId) ? storeId[0] : '';

  const [isLoading, setIsLoading] = useState(true);
  const [hasAccess, setHasAccess] = useState<boolean | null>(null);
  const [channels, setChannels] = useState<MarketplaceChannel[]>([]);
  const [failure, setFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setIsLoading(true);
    setFailure(false);
    const loadData = async () => {
      const token = localStorage.getItem('token');
      if (!token) { router.replace('/login'); return; }
      if (!currentStoreId) { setFailure(true); setIsLoading(false); return; }
      const headers = { Authorization: `Bearer ${token}` };

      try {
        const access = await fetch(`${API_URL}/installed-plugins/store/${currentStoreId}`, { headers, signal });
        if (access.status === 401) { router.replace('/login'); return; }
        if (access.status === 403) { setHasAccess(false); return; }
        if (!access.ok) throw new Error('A hozzáférés ellenőrzése sikertelen.');
        const response = await fetch(`${API_URL}/marketplace/channels`, { headers, signal });
        if (!response.ok) throw new Error('A piacterek átmenetileg nem érhetők el.');
        const channels = await response.json();
        if (!signal.aborted) {
          setHasAccess(true);
          setChannels(Array.isArray(channels) ? channels : []);
        }
      } catch {
        if (!signal.aborted) setFailure(true);
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    };

    void loadData();
    return () => controller.abort();
  }, [currentStoreId, router, attempt]);

  const copyFeedUrl = (key: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  if (failure) return <div role="alert" className="rounded-xl bg-slate-900 p-5 text-white">
    A piacterek átmenetileg nem érhetők el. <button type="button" className="min-h-11 underline"
      onClick={() => setAttempt(value => value + 1)}>Újrapróbálás</button>
  </div>;
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#000b1a] flex items-center justify-center text-blue-500 font-black italic">
        BETÖLTÉS...
      </div>
    );
  }

  if (hasAccess === false) {
    return (
      <div className="min-h-screen bg-[#000b1a] pt-10">
        <ForbiddenAccess
          title="Piacterek zárolva"
          message="Nincs jogosultságod megtekinteni vagy kezelni a bolt piactéri csatornáit."
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#000b1a] text-white">
      <nav className="bg-[#001529]/80 backdrop-blur-md border-b border-blue-900/30 px-3 sm:px-6 py-3 flex flex-wrap gap-3 justify-between items-center">
        <div className="flex items-center gap-4">
          <button
            aria-label="Vissza a boltokhoz" onClick={() => router.push('/stores')}
            className="text-slate-300 hover:text-white transition"
          >
            ←
          </button>
          <h1 className="text-xl font-black tracking-tighter uppercase italic">
            Integrációk & API
          </h1>
        </div>

        <div className="flex bg-slate-900 p-1 rounded-xl border border-white/5">
          <Link href={`/stores/${currentStoreId}/plugins`}
            className="flex min-h-11 items-center rounded-lg px-3 text-xs font-semibold text-slate-300 hover:text-white">
            Pluginok
          </Link>
          <span aria-current="page" className="flex min-h-11 items-center rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white">Piacterek</span>
        </div>
      </nav>

      <section aria-label="Piactéri csatornák" className="p-2 sm:p-6 max-w-6xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="bg-[#001529] border border-blue-900/20 rounded-2xl p-4 sm:p-6">
          <span className="text-[9px] font-black uppercase tracking-widest text-blue-400 bg-blue-950 px-2.5 py-1 rounded border border-blue-900/40">
            Külső csatornák & Árukereső XML
          </span>
          <h2 className="text-2xl font-black uppercase italic mt-3">
            Piactéri értékesítési csatornák
          </h2>
          <p className="text-gray-400 text-xs mt-1 max-w-2xl leading-relaxed">
            Oszd meg a boltod aktív termékkatalógusát külső piacterekkel és árösszehasonlítókkal (pl. Árukereső) szabványos XML feeden keresztül. A vásárlók a külső felületről közvetlenül a webshopod termékoldalára és checkout folyamatába érkeznek.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {channels.map((channel) => {
            const feedUrl = `${API_URL}/marketplace/feeds/${currentStoreId}/${channel.key}`;

            return (
              <div
                key={channel.key}
                className="bg-[#001529] border border-blue-500/40 hover:border-blue-500/80 p-6 rounded-[2rem] transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex justify-between items-start mb-4">
                    <div className="w-12 h-12 bg-slate-800 rounded-2xl flex items-center justify-center text-2xl">
                      🏷️
                    </div>
                    <span className="text-[9px] font-black uppercase tracking-widest text-emerald-400 bg-emerald-950/60 px-2.5 py-1 rounded border border-emerald-800/40">
                      XML Feed • Aktív
                    </span>
                  </div>

                  <h3 className="font-black uppercase tracking-tight text-lg mb-2">
                    {channel.name}
                  </h3>
                  <p className="text-slate-300 text-xs leading-relaxed mb-4">
                    {channel.description}
                  </p>

                  <div className="bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 mb-5">
                    <label className="text-[9px] uppercase font-black text-blue-400 block mb-1">
                      Publikus XML Feed URL (beilleszthető piacterekbe)
                    </label>
                    <code className="text-[11px] text-gray-300 font-mono break-all block">
                      {feedUrl}
                    </code>
                  </div>
                </div>

                <div className="flex gap-3 pt-2 border-t border-white/5">
                  <button
                    onClick={() => copyFeedUrl(channel.key, feedUrl)}
                    className="flex-1 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shadow-lg shadow-blue-600/20"
                  >
                    {copiedKey === channel.key ? '✓ URL Másolva' : 'Feed URL Másolása'}
                  </button>
                  <a
                    href={feedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-5 py-3 bg-white/5 hover:bg-white/10 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border border-white/10 text-center"
                  >
                    XML Megnyitása ↗
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}