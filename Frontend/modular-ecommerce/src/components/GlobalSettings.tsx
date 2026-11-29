'use client';
import { API_URL } from "../lib/api-base";
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';

interface UserPreferences {
  marketing_opt_out?: boolean;
  email_order_updates?: boolean;
  store_new_order_alert?: boolean;
  store_low_stock_alert?: boolean;
  admin_system_alerts?: boolean;
}

export default function GlobalSettingsPage() {
  const router = useRouter();
  const [role, setRole] = useState<string>('USER');
  const [preferences, setPreferences] = useState<UserPreferences>({});
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error', text: string } | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }
    
    // Szerepkör kinyerése a tokenből
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      setRole(payload.role || 'USER');
    } catch (e) {
      console.error(e);
    }

    // Valós beállítások lekérése a backendről
    const fetchUser = async () => {
      try {
        const res = await fetch(`${API_URL}/user/me`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
          const userData = await res.json();
          setPreferences(userData.preferences || {});
        }
      } catch (err) {
        console.error("Hiba a profil lekérésekor", err);
      }
    };
    fetchUser();
  }, [router]);

  const handleToggle = (key: keyof UserPreferences) => {
    setPreferences(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFeedback(null);
    const token = localStorage.getItem('token');

    try {
      // Itt hívjuk a backend végpontot, ami frissíti a user preferences mezőjét
      const res = await fetch(`${API_URL}/user/preferences`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ preferences })
      });

      if (res.ok) {
        setFeedback({ type: 'success', text: 'Beállítások sikeresen mentve!' });
      } else {
        setFeedback({ type: 'error', text: 'Hiba történt a mentés során.' });
      }
    } catch (error) {
      setFeedback({ type: 'error', text: 'Hálózati hiba!' });
    } finally {
      setIsSaving(false);
      setTimeout(() => setFeedback(null), 3000);
    }
  };

  // Segédkomponens egy Switch (Toggle) gombhoz
  const ToggleRow = ({ label, description, isChecked, onChange }: { label: string, description: string, isChecked: boolean, onChange: () => void }) => (
    <div className="flex items-center justify-between p-4 bg-[#000b1a] rounded-2xl border border-blue-900/30 hover:border-blue-500/50 transition-colors">
      <div>
        <h4 className="text-white font-bold text-sm mb-1">{label}</h4>
        <p className="text-gray-500 text-xs font-medium">{description}</p>
      </div>
      <button 
        onClick={onChange}
        className={`w-12 h-6 rounded-full relative transition-colors duration-300 focus:outline-none ${isChecked ? 'bg-blue-500' : 'bg-gray-700'}`}
      >
        <div className={`w-4 h-4 bg-white rounded-full absolute top-1 transition-transform duration-300 ${isChecked ? 'left-7' : 'left-1'}`}></div>
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#000b1a] text-white p-6 md:p-12">
      <div className="max-w-3xl mx-auto">
        
        <header className="mb-10 border-b border-white/10 pb-6 flex justify-between items-end">
          <div>
            <h1 className="text-3xl font-black uppercase tracking-widest text-blue-400">Beállítások ⚙️</h1>
            <p className="text-gray-400 text-sm mt-2 font-medium">Kezeld a profilodat és az értesítési preferenciáidat.</p>
          </div>
          <button 
            onClick={handleSave} 
            disabled={isSaving}
            className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-black uppercase text-xs tracking-widest px-6 py-3 rounded-xl shadow-lg transition-all"
          >
            {isSaving ? 'Mentés...' : 'Mentés'}
          </button>
        </header>

        {feedback && (
          <div className={`mb-6 p-4 rounded-xl font-bold text-sm flex items-center gap-2 animate-in fade-in slide-in-from-top-2 ${feedback.type === 'success' ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}`}>
            {feedback.type === 'success' ? '✅' : '❌'} {feedback.text}
          </div>
        )}

        <div className="space-y-8">

          {/* 1. VÁSÁRLÓI BEÁLLÍTÁSOK (Mindenki látja) */}
          <section className="bg-[#001529] p-6 rounded-3xl border border-blue-900/20 shadow-xl">
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-blue-500 mb-6 flex items-center gap-2">
              <span>🛍️</span> Vásárlói Értesítések
            </h3>
            <div className="space-y-3">
              {/* FIGYELEM: Itt a logika fordított! A false jelenti azt, hogy KAP (ez a default). Ha true, akkor OPT-OUT. */}
              <ToggleRow 
                label="Bolti Promóciók és Akciók (Leiratkozás)" 
                description="Kapcsold be, ha NEM szeretnél marketing üzeneteket kapni a boltoktól, ahonnan vásároltál." 
                isChecked={!!preferences.marketing_opt_out} 
                onChange={() => handleToggle('marketing_opt_out')} 
              />
              <ToggleRow 
                label="Rendelés Státusz Frissítések" 
                description="Értesítések fogadása a rendszer csengőjében, ha egy rendelésed státusza megváltozik." 
                isChecked={preferences.email_order_updates !== false} // Alapból bekapcsolva
                onChange={() => handleToggle('email_order_updates')} 
              />
            </div>
          </section>

          {/* 2. BOLTTULAJDONOS BEÁLLÍTÁSOK (Csak Owner és Admin látja) */}
          {(role === 'STORE_OWNER' || role === 'ADMIN') && (
            <section className="bg-blue-900/10 p-6 rounded-3xl border border-blue-500/20 shadow-xl">
              <h3 className="text-xs font-black uppercase tracking-[0.2em] text-blue-400 mb-6 flex items-center gap-2">
                <span>🏪</span> Boltvezetői Értesítések
              </h3>
              <div className="space-y-3">
                <ToggleRow 
                  label="Azonnali Értesítés Új Rendelésről" 
                  description="Azonnali jelzést kapsz a csengőben, ha valaki sikeresen vásárolt a boltodban." 
                  isChecked={preferences.store_new_order_alert !== false} 
                  onChange={() => handleToggle('store_new_order_alert')} 
                />
                <ToggleRow 
                  label="Készlethiány Figyelmeztetés" 
                  description="Értesítünk, ha egy terméked készlete kritikusan alacsony szintre csökken." 
                  isChecked={preferences.store_low_stock_alert !== false} 
                  onChange={() => handleToggle('store_low_stock_alert')} 
                />
              </div>
            </section>
          )}

          {/* 3. ADMIN BEÁLLÍTÁSOK (Csak Admin látja) */}
          {role === 'ADMIN' && (
            <section className="bg-purple-900/10 p-6 rounded-3xl border border-purple-500/20 shadow-xl">
              <h3 className="text-xs font-black uppercase tracking-[0.2em] text-purple-400 mb-6 flex items-center gap-2">
                <span>🛡️</span> Rendszergazdai Értesítések
              </h3>
              <div className="space-y-3">
                <ToggleRow 
                  label="Rendszerhiba Jelentések" 
                  description="Azonnali riasztások webhook hibákról vagy sikertelen fizetési kísérletekről." 
                  isChecked={!!preferences.admin_system_alerts} 
                  onChange={() => handleToggle('admin_system_alerts')} 
                />
              </div>
            </section>
          )}

        </div>
      </div>
    </div>
  );
}