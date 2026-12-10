'use client';
import { API_URL } from "../../../../lib/api-base";
import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import ForbiddenAccess from '@/src/components/ForbiddenAccess';

export default function StoreMarketingPage() {
  const params = useParams();
  const storeId = typeof params.storeId === 'string' ? params.storeId : '';

  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [cooldownDays, setCooldownDays] = useState<number>(7);
  const [daysLeft, setDaysLeft] = useState<number>(0);
  const [audience, setAudience] = useState<{ total: number; eligible: number } | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [retryStatus, setRetryStatus] = useState(0);

  // 1. Marketing státusz és jogosultság ellenőrzése betöltéskor
  useEffect(() => {
    if (!storeId) return;
    const request = new AbortController();
    const fetchMarketingStatus = async () => {
      setIsFetching(true);
      setIsForbidden(false);
      setStatusError(false);
      setAudience(null);
      const token = localStorage.getItem('token');
      try {
        const res = await fetch(
          `${API_URL}/notifications/store/${storeId}/marketing-status`,
          {
            headers: { Authorization: `Bearer ${token}` }, signal: request.signal, cache: 'no-store',
          },
        );
        if (request.signal.aborted) return;
        if (res.status === 403) {
          setIsForbidden(true);
          return;
        }
        if (res.ok) {
          const status = await res.json();
          if (request.signal.aborted || localStorage.getItem('token') !== token) return;
          if (Number.isInteger(status.totalCustomersCount) && Number.isInteger(status.eligibleCustomersCount)) {
            setAudience({ total: status.totalCustomersCount, eligible: status.eligibleCustomersCount });
          } else setStatusError(true);
          if (typeof status.cooldownDays === 'number') {
            setCooldownDays(status.cooldownDays);
          }
          setDaysLeft(typeof status.remainingDays === 'number' ? status.remainingDays : 0);
        } else setStatusError(true);
      } catch {
        if (!request.signal.aborted) setStatusError(true);
      } finally {
        if (!request.signal.aborted) setIsFetching(false);
      }
    };

    void fetchMarketingStatus();
    return () => request.abort();
  }, [storeId, retryStatus]);

  // 2. Üzenet beküldése
  const handleSend = async () => {
    if (loading || !audience?.eligible || daysLeft > 0) return;
    if (message.trim().length < 10) {
      setFeedback({ type: 'error', text: 'Az üzenet túl rövid! (Min. 10 karakter)' });
      return;
    }

    setLoading(true);
    setFeedback(null);
    const token = localStorage.getItem('token');

    try {
      const res = await fetch(`${API_URL}/notifications/store/${storeId}/marketing`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: message.trim() }),
      });

      if (res.status === 403) {
        setIsForbidden(true);
        return;
      }

      const data = await res.json();

      if (res.ok) {
        setFeedback({
          type: 'success',
          text: `Sikeres küldés! ${data.count} vásárlód kapta meg az akciót.`,
        });
        setMessage('');
        setDaysLeft(cooldownDays);
      } else {
        setFeedback({ type: 'error', text: typeof data.message === 'string' ? data.message : 'Hiba történt a küldés során.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Hálózati hiba történt!' });
    } finally {
      setLoading(false);
    }
  };

  if (isFetching) {
    return <div className="text-blue-400 font-bold italic animate-pulse">Adatok betöltése...</div>;
  }

  if (isForbidden) {
    return (
      <ForbiddenAccess
        title="Vásárlók elérése korlátozva"
        message="Nincs jogosultságod a vásárlók eléréséhez vagy marketing üzenetek kiküldéséhez. Kérd meg a bolt tulajdonosát, hogy engedélyezze a 'Vásárlók kezelése' jogosultságot a szerepkörödnek."
      />
    );
  }

  return (
    <div className="max-w-3xl mx-auto">
      {/* FEJLÉC SZEKCIÓ */}
      <div className="mb-8">
        <h1 className="text-3xl font-black uppercase text-white tracking-widest flex items-center gap-3">
          <span>📢</span> Vásárlók Elérése
        </h1>
        <p className="text-gray-400 text-sm mt-3 font-medium leading-relaxed">
          Küldj exkluzív kuponokat, leárazásokat vagy fontos híreket azoknak a felhasználóknak, akik már rendeltek a boltodból. A platform védelme érdekében{' '}
          <strong className="text-blue-400">{cooldownDays} naponta csak egyszer</strong> küldhetsz tömeges marketing üzenetet.
        </p>
      </div>

      {statusError && <p role="alert" className="mb-4 text-red-200">
        A címzettek nem ellenőrizhetők. <button type="button" className="underline" onClick={() => setRetryStatus(value => value + 1)}>Újrapróbálás</button>
      </p>}
      {audience && <p className="mb-4 text-sm text-slate-200">
        Jogosult címzettek: <strong>{audience.eligible}</strong> / {audience.total}.
        {audience.total === 0 ? ' A boltban még nincs fiókhoz kapcsolt rendelés.'
          : audience.eligible === 0 ? ' A globális vagy bolti marketingbeállítások kizárják az összes címzettet.' : ''}
      </p>}
      <div className="bg-[#001529] p-8 rounded-[2rem] border border-blue-900/30 shadow-2xl relative overflow-hidden">
        {/* HÁTTÉR DEKORÁCIÓ */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-blue-600/5 rounded-full blur-3xl -mr-20 -mt-20 pointer-events-none"></div>

            {feedback && (
              <div
                role={feedback.type === 'error' ? 'alert' : 'status'}
                className={`mb-4 p-4 rounded-xl font-bold text-sm flex items-center gap-3 animate-in fade-in slide-in-from-bottom-2 ${
                  feedback.type === 'success'
                    ? 'bg-green-500/10 text-green-400 border border-green-500/20'
                    : 'bg-red-500/10 text-red-400 border border-red-500/20'
                }`}
              >
                <span className="text-lg">{feedback.type === 'success' ? '✅' : '❌'}</span>
                {feedback.text}
              </div>
            )}

        {daysLeft > 0 ? (
          /* COOLDOWN (BÜNTETŐIDŐ) NÉZET */
          <div className="bg-orange-500/10 border border-orange-500/20 p-8 rounded-3xl text-center relative z-10">
            <span className="text-5xl block mb-4 animate-bounce">⏳</span>
            <h3 className="text-orange-400 font-black uppercase tracking-[0.2em] text-sm mb-2">
              Anti-Spam Védelem Aktív
            </h3>
            <p className="text-gray-300 font-medium">
              Legutóbb a közelmúltban küldtél marketing üzenetet. Még{' '}
              <span className="text-white font-black text-xl bg-orange-500/20 px-3 py-1 rounded-lg mx-1">
                {daysLeft} napot
              </span>{' '}
              kell várnod a következő akció meghirdetéséig.
            </p>
          </div>
        ) : (
          /* AKTÍV KÜLDÉSI NÉZET */
          <div className="space-y-6 relative z-10">
            <div className="bg-[#000b1a] p-1 rounded-2xl border border-blue-900/40 focus-within:border-blue-500 transition-all shadow-inner">
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value.substring(0, 200))}
                placeholder="Írd ide a rövid, max 200 karakteres akciódat (pl. 20% kedvezmény mindenre a hetvege20 kóddal!)..."
                className="w-full bg-transparent p-5 min-h-[140px] resize-none outline-none text-gray-200 text-sm leading-relaxed"
              ></textarea>

              {/* KARAKTERKORLÁT JELZŐ */}
              <div className="flex justify-end p-2 px-4">
                <span
                  className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded-md ${
                    message.length >= 200
                      ? 'bg-red-500/20 text-red-400'
                      : message.length > 150
                        ? 'bg-yellow-500/20 text-yellow-400'
                        : 'text-gray-600'
                  }`}
                >
                  {message.length} / 200 karakter
                </span>
              </div>
            </div>

            {/* KÜLDÉS GOMB */}
            <button
              onClick={handleSend}
              disabled={loading || !audience?.eligible || message.trim().length < 10}
              className="w-full bg-gradient-to-r from-blue-700 to-blue-500 hover:from-blue-600 hover:to-blue-400 disabled:opacity-50 disabled:grayscale text-white font-black uppercase tracking-[0.2em] py-4 rounded-xl shadow-xl shadow-blue-900/20 transition-all flex justify-center items-center gap-3"
            >
              {loading ? (
                <span className="animate-pulse">Küldés folyamatban...</span>
              ) : (
                <>🚀 Értesítés Kiküldése a Vásárlóknak</>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}