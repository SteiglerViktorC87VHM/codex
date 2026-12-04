'use client';
import { useEffect, useState } from 'react';
import { fetchWithAuth } from '../lib/api'; 
import { useRouter } from 'next/navigation';
import { jwtDecode } from 'jwt-decode';

export default function GlobalDashboard() {
  const [stores, setStores] = useState([]);
  const [userName, setUserName] = useState('');
  const [loading, setLoading] = useState(true);
  
  // TOAST STATE
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const router = useRouter();

  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  };

  const loadStores = () => {
    setLoading(true);
    fetchWithAuth('/store/my-stores')
      .then((data) => {
        setStores(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      try {
        const decoded: any = jwtDecode(token);
        setUserName(decoded.username || decoded.email?.split('@')[0] || 'Tulajdonos');
      } catch (e) {
        console.error("Token hiba");
      }
    }
    loadStores();
  }, []);

  // --- TÖRLÉS LOGIKA (Ezt hiányolta a React) ---
  const handleDeleteStore = async (e: React.MouseEvent, storeId: string, storeName: string) => {
    e.stopPropagation();
    if (confirm(`Biztosan törölni szeretnéd a(z) "${storeName}" nevű boltot?`)) {
      try {
        await fetchWithAuth(`/store/${storeId}`, { method: 'DELETE' });
        loadStores();
      } catch (err: any) {
        const errorText = err?.message?.toLowerCase() || '';
        const stringifiedErr = JSON.stringify(err).toLowerCase();
        
        if (err?.status === 403 || errorText.includes('forbidden') || errorText.includes('jogosultság') || stringifiedErr.includes('403') || stringifiedErr.includes('forbidden')) {
          showToast('🚫 Nincs jogosultságod a bolt törléséhez!');
        } else {
          showToast('❌ Hiba történt a törlés során.');
        }
      }
    }
  };

  // --- SZERKESZTÉS ELŐZETES ELLENŐRZÉSE (OKOS MEGOLDÁS / Üres PATCH) ---
  const handleEditStore = async (e: React.MouseEvent, storeId: string) => {
    e.stopPropagation(); // Ne nyissa meg a bolt kezelését (a kártya kattintást)
    
    try {
      // Üres PATCH kérést küldünk a jogosultság tesztelésére
      await fetchWithAuth(`/store/${storeId}`, { 
        method: 'PATCH',
        body: JSON.stringify({}) // Teljesen üres adat
      });
      
      // Ha a Guard átengedte, navigálunk a szerkesztőre
      router.push(`/stores/${storeId}/edit`);

    } catch (err: any) {
      const errorText = err?.message?.toLowerCase() || '';
      const stringifiedErr = JSON.stringify(err).toLowerCase();
      
      // Ha 403-at dobott a backend, nem navigálunk, csak Toast hiba!
      if (err?.status === 403 || errorText.includes('forbidden') || errorText.includes('jogosultság') || stringifiedErr.includes('403') || stringifiedErr.includes('forbidden')) {
        showToast('🚫 Nincs jogosultságod a bolt adatainak módosításához!');
      } else {
        showToast('❌ Hiba történt az ellenőrzés során.');
      }
    }
  };

  return (
    <div className="relative p-10 min-h-screen bg-gray-900 text-white">
      
      {/* --- FELUGRÓ FORBIDDEN TOAST --- */}
      {toastMessage && (
        <div className="fixed top-8 left-1/2 transform -translate-x-1/2 z-[100] bg-red-600 text-white px-6 py-3 rounded-full shadow-2xl font-bold border border-red-400 flex items-center gap-3 animate-fade-in-down">
          {toastMessage}
        </div>
      )}

      <header className="mb-12 flex justify-between items-center">
        <div>
          <h1 className="text-4xl font-extrabold">Üdv, <span className="text-blue-400">{userName}</span>!</h1>
          <p className="text-gray-400 mt-2">Kezeld a boltjaidat.</p>
        </div>
        <button onClick={() => router.push('/stores/new')} className="bg-blue-600 px-6 py-3 rounded-xl font-bold hover:bg-blue-500 transition">
          + Új bolt
        </button>
      </header>

      {loading ? (
        <div className="text-center py-20 animate-pulse font-bold text-xl">Betöltés...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {stores.map((store: any) => (
            <article key={store.id} aria-labelledby={`dashboard-store-${store.id}`} className="group bg-slate-800/40 border border-blue-900/30 rounded-3xl p-8 hover:border-blue-500/50 transition relative cursor-pointer" onClick={() => router.push(`/stores/${store.id}`)}>
              
              {/* TÖRLÉS ÉS SZERKESZTÉS GOMBOK A SAROKBAN */}
              <div className="absolute top-3 right-3 flex gap-2">
                
                {/* SZERKESZTÉS GOMB (Ide bekötve a handleEditStore) */}
                <button 
                  onClick={(e) => handleEditStore(e, store.id)}
                  className="size-11 flex items-center justify-center rounded-full bg-blue-600/20 text-blue-400 hover:bg-blue-600 hover:text-white transition"
                  title="Bolt szerkesztése"
                >
                  ✎
                </button>
                
                {/* TÖRLÉS GOMB (Ide bekötve a handleDeleteStore) */}
                <button 
                  onClick={(e) => handleDeleteStore(e, store.id, store.name)}
                  aria-label="Bolt törlése"
                  className="size-11 flex items-center justify-center rounded-full bg-red-600/20 text-red-200 hover:bg-red-600 hover:text-white transition"
                  title="Törlés"
                >
                  ✕
                </button>
              </div>

              <div className="mb-6">
                <div className="w-12 h-12 bg-blue-600/20 rounded-xl flex items-center justify-center text-xl mb-4 text-blue-400">🏬</div>
                <h2 id={`dashboard-store-${store.id}`} className="break-words text-xl font-bold mb-1">{store.name}</h2>
                <p className="break-all text-slate-300 text-xs font-mono">slug: /{store.slug}</p>
              </div>

              <button type="button" onClick={event => {
                event.stopPropagation();
                router.push(`/stores/${store.id}`);
              }} className="w-full bg-blue-600 text-white py-3 rounded-xl font-bold hover:bg-blue-500 transition shadow-lg shadow-blue-900/20"
              >
                Kezelés
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
