'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { fetchWithAuth } from '@/src/lib/api';

interface StoreOptOut {
  id: string;
  name: string;
  slug: string;
}

interface UserPreferences {
  marketing_opt_out?: boolean;
  email_order_updates?: boolean;
  store_new_order_alert?: boolean;
  store_low_stock_alert?: boolean;
  language?: string;
  currency?: string;
  timezone?: string;
  store_opt_outs?: Record<string, boolean>; // storeId -> true (ha leiratkozott)
}

interface SystemSettings {
  maintenance_mode: boolean;
  maintenance_message: string;
  allow_new_stores: boolean;
  cart_reservation_minutes: number;
  marketing_cooldown_days: number;
}

const ToggleRow = ({
  label,
  description,
  isChecked,
  onChange,
}: {
  label: string;
  description: string;
  isChecked: boolean;
  onChange: () => void;
}) => (
  <div className="flex items-center justify-between p-4 bg-[#000b1a] rounded-2xl border border-blue-900/30 hover:border-blue-500/50 transition-colors">
    <div className="pr-4">
      <h4 className="text-white font-bold text-sm mb-1">{label}</h4>
      <p className="text-slate-300 text-xs font-medium">{description}</p>
    </div>
    <button
      type="button" role="switch" aria-checked={isChecked} aria-label={label}
      onClick={onChange}
      className={`w-12 h-6 shrink-0 rounded-full relative transition-colors duration-300 ${
        isChecked ? 'bg-blue-500' : 'bg-gray-700'
      }`}
    >
      <div
        className={`w-4 h-4 bg-white rounded-full absolute top-1 transition-transform duration-300 ${
          isChecked ? 'left-7' : 'left-1'
        }`}
      ></div>
    </button>
  </div>
);


export default function GlobalSettingsPage() {
  const router = useRouter();
  const [role, setRole] = useState<string>('USER');
  const [userId, setUserId] = useState<string>('');
  const [preferences, setPreferences] = useState<UserPreferences>({
    language: 'hu',
    currency: 'HUF',
    timezone: 'Europe/Budapest',
    store_opt_outs: {},
  });

  // Globális rendszergazdai beállítások (SystemSettingsModule)
  const [systemSettings, setSystemSettings] = useState<SystemSettings>({
    maintenance_mode: false,
    maintenance_message: 'A rendszer jelenleg karbantartás alatt áll. Kérjük, próbálja újra később!',
    allow_new_stores: true,
    cart_reservation_minutes: 15,
    marketing_cooldown_days: 7,
  });

  // Vásárolt / kapcsolatban lévő boltok listája
  const [purchasedStores, setPurchasedStores] = useState<StoreOptOut[]>([]);

  // Lenyíló menü (accordion) állapota a bolti leiratkozásokhoz
  const [isStoresDropdownOpen, setIsStoresDropdownOpen] = useState(false);

  // Jelszócsere állapota
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });

  const [isSaving, setIsSaving] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string; dismiss?: boolean } | null>(null);

  useEffect(() => {
    if (!feedback?.dismiss) return;
    const timer = setTimeout(() => setFeedback(null), 3000);
    return () => clearTimeout(timer);
  }, [feedback]);

  const normalizedRole = role.toLowerCase();
  const isAdmin = normalizedRole === 'admin';
  const isStoreOwnerOrAdmin = normalizedRole === 'store_owner' || isAdmin;

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }

    let id = '';
    let userRole = 'USER';
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      userRole = payload.role || 'USER';
      setRole(userRole);
      id = payload.sub; // UUID a tokenből
      setUserId(id);
    } catch (e) {
      console.error('Token dekódolási hiba', e);
    }

    if (!id) return;
    const controller = new AbortController();
    const { signal } = controller;
    const requests = [
      fetchWithAuth(`/user/${id}`, { signal }).then(userData => {
        if (userData?.preferences) setPreferences(prev => ({ ...prev, ...userData.preferences }));
      }),
      fetchWithAuth('/user/purchased-stores', { signal }).then(storesData => {
        if (Array.isArray(storesData)) setPurchasedStores(storesData);
      }),
    ];
    if (userRole.toLowerCase() === 'admin') {
      requests.push(fetchWithAuth('/system-settings', { signal }).then(sysData => {
        if (sysData) {
          setSystemSettings(prev => ({
            ...prev,
            maintenance_mode: Boolean(sysData.maintenance_mode),
            maintenance_message: sysData.maintenance_message ?? prev.maintenance_message,
            allow_new_stores: sysData.allow_new_stores !== false,
            cart_reservation_minutes: Number(sysData.cart_reservation_minutes ?? 15),
            marketing_cooldown_days: Number(sysData.marketing_cooldown_days ?? 7),
          }));
        }
      }));
    }
    void Promise.allSettled(requests).then(results => {
      if (signal.aborted) return;
      for (const result of results) {
        if (result.status === 'rejected') console.error('Hiba az adatok lekérésekor', result.reason);
      }
    });
    return () => controller.abort();
  }, [router]);

  // Kezeli az alapértelmezetten bekapcsolt (undefined -> true) kapcsolókat is
  const handleToggle = (key: keyof UserPreferences, defaultValue = false) => {
    setPreferences(prev => {
      const current = prev[key] === undefined ? defaultValue : Boolean(prev[key]);
      return {
        ...prev,
        [key]: !current,
      };
    });
  };

  // Egyedi bolt leiratkozás toggle
  const handleStoreOptOutToggle = (storeId: string) => {
    setPreferences(prev => {
      const currentOptOuts = prev.store_opt_outs || {};
      return {
        ...prev,
        store_opt_outs: {
          ...currentOptOuts,
          [storeId]: !currentOptOuts[storeId],
        },
      };
    });
  };

  const handleSelectChange = (key: keyof UserPreferences, value: string) => {
    setPreferences(prev => ({
      ...prev,
      [key]: value,
    }));
  };

  // Beállítások mentése (Felhasználói preferenciák + Admin esetén globális rendszerbeállítások)
  const handleSavePreferences = async () => {
    setIsSaving(true);
    setFeedback(null);

    try {
      await fetchWithAuth('/user/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferences }),
      });

      if (isAdmin) {
        await fetchWithAuth('/system-settings', {
          method: 'PATCH',
          body: JSON.stringify({
            maintenance_mode: systemSettings.maintenance_mode,
            maintenance_message: systemSettings.maintenance_message,
            allow_new_stores: systemSettings.allow_new_stores,
            cart_reservation_minutes: Number(systemSettings.cart_reservation_minutes),
            marketing_cooldown_days: Number(systemSettings.marketing_cooldown_days),
          }),
        });
      }

      setFeedback({ type: 'success', text: 'Beállítások sikeresen mentve!', dismiss: true });
    } catch (error: any) {
      setFeedback({ type: 'error', text: error?.message || 'Hiba történt a mentés során.', dismiss: true });
    } finally {
      setIsSaving(false);
    }
  };

  // Rendszer gyorsítótár ürítése (Admin)
  const handleClearCache = async () => {
    setIsClearingCache(true);
    setFeedback(null);

    try {
      const res = await fetchWithAuth('/system-settings/cache/clear', {
        method: 'POST',
      });
      setFeedback({
        type: 'success',
        text: res?.message || 'A rendszer gyorsítótára sikeresen kiürítve!',
        dismiss: true,
      });
    } catch (error: any) {
      setFeedback({
        type: 'error',
        text: error?.message || 'Hiba történt a gyorsítótár ürítésekor.',
        dismiss: true,
      });
    } finally {
      setIsClearingCache(false);
    }
  };

  // Jelszó megváltoztatása
  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!passwords.currentPassword || !passwords.newPassword || !passwords.confirmPassword) {
      setFeedback({ type: 'error', text: 'Minden jelszó mező kitöltése kötelező!' });
      return;
    }

    if (passwords.newPassword !== passwords.confirmPassword) {
      setFeedback({ type: 'error', text: 'Az új jelszavak nem egyeznek!' });
      return;
    }

    try {
      await fetchWithAuth('/user/change-password', {
        method: 'PATCH',
        body: JSON.stringify({
          currentPassword: passwords.currentPassword,
          newPassword: passwords.newPassword,
        }),
      });

      setFeedback({ type: 'success', text: 'Jelszó sikeresen megváltoztatva!' });
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (error: any) {
      const errorMsg = error.message || 'Hiba a jelszó módosításakor.';
      setFeedback({ type: 'error', text: errorMsg });
    }
  };

  const optedOutCount = purchasedStores.filter(store => preferences.store_opt_outs?.[store.id]).length;
  const activeSubscribedCount = purchasedStores.length - optedOutCount;

  return (
    <div className="min-h-screen bg-[#000b1a] text-white p-3 sm:p-6 lg:p-12">
      <div className="max-w-3xl mx-auto">
        <header className="mb-10 border-b border-white/10 pb-6 flex flex-wrap gap-4 justify-between items-start">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-blue-400">Rendszer Beállítások ⚙️</h1>
            <p className="text-gray-400 text-sm mt-2 font-medium">
              Kezeld a fiókod preferenciáit, biztonságát és értesítéseit egy helyen.
            </p>
          </div>
          <button
            onClick={handleSavePreferences}
            disabled={isSaving}
            className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-black uppercase text-xs tracking-widest px-6 py-3 rounded-xl shadow-lg transition-all"
          >
            {isSaving ? 'Mentés...' : 'Változások Mentése'}
          </button>
        </header>

        {feedback && (
          <div
            className={`mb-6 p-4 rounded-xl font-bold text-sm flex items-center gap-2 animate-in fade-in slide-in-from-top-2 ${
              feedback.type === 'success'
                ? 'bg-green-500/10 text-green-400 border border-green-500/20'
                : 'bg-red-500/10 text-red-400 border border-red-500/20'
            }`}
          >
            {feedback.type === 'success' ? '✅' : '❌'} {feedback.text}
          </div>
        )}

        <div className="space-y-8">
          {/* 1. VÁSÁRLÓI ÉRTESÍTÉSEK & GLOBÁLIS/EGYEDI LEIRATKOZÁSOK */}
          <section className="bg-[#001529] p-6 rounded-3xl border border-blue-900/20 shadow-xl space-y-6">
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-blue-500 mb-2 flex items-center gap-2">
              <span>🛍️</span> Vásárlói Értesítések & Marketing Preferenciák
            </h3>

            <div className="space-y-3">
              <ToggleRow
                label="Globális Leiratkozás Összes Bolti Promócióról"
                description="Ha bekapcsolod, egyetlen bolttól sem fogsz marketing e-mailt kapni (az egyedi bolti beállításaid megmaradnak a háttérben)."
                isChecked={!!preferences.marketing_opt_out}
                onChange={() => handleToggle('marketing_opt_out')}
              />
              <ToggleRow
                label="Rendelés Státusz Frissítések"
                description="Értesítések fogadása a rendszerben, ha egy rendelésed állapota változik."
                isChecked={preferences.email_order_updates !== false}
                onChange={() => handleToggle('email_order_updates', true)}
              />
            </div>

            {/* --- LENYÍLÓ MENÜ A BOLTI LEIRATKOZÁSOKHOZ --- */}
            <div className="pt-4 border-t border-blue-900/30">
              <button
                type="button"
                onClick={() => setIsStoresDropdownOpen(!isStoresDropdownOpen)}
                className="w-full flex items-center justify-between p-4 bg-[#000b1a] rounded-2xl border border-blue-900/40 hover:border-blue-500/50 transition-all text-left"
              >
                <div>
                  <h4 className="text-white font-bold text-sm flex items-center gap-2">
                    <span>🏪</span> Boltonkénti Hírlevél Beállítások
                  </h4>
                  <p className="text-gray-400 text-xs mt-0.5">
                    {preferences.marketing_opt_out ? (
                      <span className="text-amber-400 font-bold">
                        Globális leiratkozás aktív (minden hírlevél szünetel)
                      </span>
                    ) : (
                      <>
                        Aktívan kaphatsz értesítést{' '}
                        <span className="text-blue-400 font-bold">{activeSubscribedCount}</span> bolttól (összesen{' '}
                        {purchasedStores.length} boltban vásároltál).
                      </>
                    )}
                  </p>
                </div>
                <span className={`text-xl transition-transform duration-300 ${isStoresDropdownOpen ? 'rotate-180' : ''}`}>
                  ▼
                </span>
              </button>

              {/* Lenyíló tartalom */}
              {isStoresDropdownOpen && (
                <div
                  className={`mt-3 p-4 bg-[#000b1a] rounded-2xl border border-blue-900/30 space-y-3 transition-opacity ${
                    preferences.marketing_opt_out ? 'opacity-50' : 'opacity-100'
                  }`}
                >
                  {preferences.marketing_opt_out && (
                    <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300 font-medium mb-3">
                      ⚠️ A globális leiratkozás be van kapcsolva, ezért jelenleg egyik bolttól sem kapsz hírlevelet. Az
                      alábbi egyedi beállításaid megmaradtak, és a globális kapcsoló kikapcsolása után ismét érvénybe
                      lépnek.
                    </div>
                  )}

                  <p className="text-gray-400 text-xs mb-3">
                    Itt láthatod azokat a boltokat, amelyeknél korábban vásároltál. Egyénileg is letilthatod az
                    értesítéseket.
                  </p>

                  {purchasedStores.length === 0 ? (
                    <div className="p-4 bg-black/40 rounded-xl text-xs text-slate-300 italic text-center">
                      Nincsenek külső bolti kapcsolataid (vásárlásaid), ahol hírlevelet kaphatnál.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {purchasedStores.map(store => {
                        const isOptedOut = !!preferences.store_opt_outs?.[store.id];
                        return (
                          <div
                            key={store.id}
                            className="flex items-center justify-between p-3 bg-[#001529]/60 rounded-xl border border-blue-900/20 hover:border-blue-500/30 transition-colors"
                          >
                            <div>
                              <span className="text-white font-bold text-sm">{store.name}</span>
                              <span className="text-slate-300 text-xs ml-2 font-mono">/{store.slug}</span>
                            </div>
                            <label className="flex items-center gap-2 cursor-pointer text-xs text-gray-300 select-none">
                              <input
                                type="checkbox"
                                checked={!isOptedOut}
                                disabled={preferences.marketing_opt_out === true}
                                aria-label={`Hírlevél engedélyezése – ${store.name}`}
                                onChange={() => handleStoreOptOutToggle(store.id)}
                                className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                              />
                              <span className={isOptedOut ? 'text-red-400 font-bold' : 'text-gray-400'}>
                                {isOptedOut ? 'Leiratkozva' : 'Feliratkozva'}
                              </span>
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 2. LOKALIZÁCIÓS BEÁLLÍTÁSOK */}
          <section className="bg-[#001529] p-6 rounded-3xl border border-blue-900/20 shadow-xl">
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-blue-500 mb-6 flex items-center gap-2">
              <span>🌍</span> Területi és Nyelvi Beállítások
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="settings-language" className="block text-xs font-bold text-gray-400 mb-2">Nyelv</label>
                <select id="settings-language"
                  value={preferences.language || 'hu'}
                  onChange={e => handleSelectChange('language', e.target.value)}
                  className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="hu">Magyar</option>
                  <option value="en">English</option>
                  <option value="de">Deutsch</option>
                </select>
              </div>

              <div>
                <label htmlFor="settings-currency" className="block text-xs font-bold text-gray-400 mb-2">Alapértelmezett Pénznem</label>
                <select id="settings-currency"
                  value={preferences.currency || 'HUF'}
                  onChange={e => handleSelectChange('currency', e.target.value)}
                  className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="HUF">HUF (Ft)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </div>

              <div>
                <label htmlFor="settings-timezone" className="block text-xs font-bold text-gray-400 mb-2">Időzóna</label>
                <select id="settings-timezone"
                  value={preferences.timezone || 'Europe/Budapest'}
                  onChange={e => handleSelectChange('timezone', e.target.value)}
                  className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="Europe/Budapest">Budapest (GMT+1)</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
            </div>
          </section>

          {/* 3. BIZTONSÁG & JELSZÓCSERE */}
          <section className="bg-[#001529] p-6 rounded-3xl border border-blue-900/20 shadow-xl">
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-blue-500 mb-6 flex items-center gap-2">
              <span>🔒</span> Biztonság & Jelszó Módosítás
            </h3>
            <form onSubmit={handlePasswordChange} className="space-y-4">
              <div>
                <label htmlFor="settings-current-password" className="block text-xs font-bold text-gray-400 mb-1">Jelenlegi Jelszó</label>
                <input id="settings-current-password"
                  type="password"
                  value={passwords.currentPassword}
                  onChange={e => setPasswords({ ...passwords, currentPassword: e.target.value })}
                  placeholder="••••••••"
                  className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="settings-new-password" className="block text-xs font-bold text-gray-400 mb-1">Új Jelszó</label>
                  <input id="settings-new-password"
                    type="password"
                    value={passwords.newPassword}
                    onChange={e => setPasswords({ ...passwords, newPassword: e.target.value })}
                    placeholder="••••••••"
                    className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label htmlFor="settings-repeat-password" className="block text-xs font-bold text-gray-400 mb-1">Új Jelszó Még egyszer</label>
                  <input id="settings-repeat-password"
                    type="password"
                    value={passwords.confirmPassword}
                    onChange={e => setPasswords({ ...passwords, confirmPassword: e.target.value })}
                    placeholder="••••••••"
                    className="w-full bg-[#000b1a] border border-blue-900/40 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="bg-slate-800 hover:bg-slate-700 text-blue-400 border border-blue-500/30 text-xs font-black uppercase tracking-widest px-5 py-2.5 rounded-xl transition"
                >
                  Jelszó Frissítése
                </button>
              </div>
            </form>
          </section>

          {/* 4. BOLTTULAJDONOS BEÁLLÍTÁSOK (Csak Owner és Admin) */}
          {isStoreOwnerOrAdmin && (
            <section className="bg-blue-900/10 p-6 rounded-3xl border border-blue-500/20 shadow-xl animate-in fade-in duration-500">
              <h3 className="text-xs font-black uppercase tracking-[0.2em] text-blue-400 mb-6 flex items-center gap-2">
                <span>🏪</span> Boltvezetői Értesítések
              </h3>
              <div className="space-y-3">
                <ToggleRow
                  label="Azonnali Értesítés Új Rendelésről"
                  description="Értesítés a csengőben, ha valaki sikeresen vásárolt a boltodban."
                  isChecked={preferences.store_new_order_alert !== false}
                  onChange={() => handleToggle('store_new_order_alert', true)}
                />
                <ToggleRow
                  label="Készlethiány Figyelmeztetés"
                  description="Jelzés, ha egy termék készlete kritikusan alacsony szintre csökken."
                  isChecked={preferences.store_low_stock_alert !== false}
                  onChange={() => handleToggle('store_low_stock_alert', true)}
                />
              </div>
            </section>
          )}

          {/* 5. ADMIN BEÁLLÍTÁSOK (Csak Admin) */}
          {isAdmin && (
            <section className="bg-purple-900/10 p-6 rounded-3xl border border-purple-500/20 shadow-xl animate-in fade-in duration-500 space-y-5">
              <h3 className="text-xs font-black uppercase tracking-[0.2em] text-purple-400 flex items-center gap-2">
                <span>🛡️</span> Rendszergazdai Felügyelet & Platform Konfiguráció
              </h3>

              {/* Globális kapcsolók */}
              <div className="space-y-3">
                <ToggleRow
                  label="Karbantartási Mód (Maintenance Mode)"
                  description="Bekapcsolva leállítja az új rendelések leadását és a fizetés indítását (HTTP 503), miközben a webhookok és az admin felület aktív marad."
                  isChecked={systemSettings.maintenance_mode}
                  onChange={() =>
                    setSystemSettings(prev => ({ ...prev, maintenance_mode: !prev.maintenance_mode }))
                  }
                />

                {systemSettings.maintenance_mode && (
                  <div className="p-4 bg-[#000b1a] rounded-2xl border border-amber-500/30 space-y-2">
                    <label htmlFor="settings-maintenance-message" className="block text-xs font-bold text-amber-400">
                      Karbantartási üzenet (vásárlóknak megjelenő hibaüzenet)
                    </label>
                    <input id="settings-maintenance-message"
                      type="text"
                      value={systemSettings.maintenance_message}
                      onChange={e =>
                        setSystemSettings(prev => ({ ...prev, maintenance_message: e.target.value }))
                      }
                      className="w-full bg-[#001529] border border-amber-500/30 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                )}

                <ToggleRow
                  label="Új Boltok Létrehozásának Engedélyezése"
                  description="Ha kikapcsolod, csak rendszergazdák hozhatnak létre új webáruházat a platformon."
                  isChecked={systemSettings.allow_new_stores}
                  onChange={() =>
                    setSystemSettings(prev => ({ ...prev, allow_new_stores: !prev.allow_new_stores }))
                  }
                />
              </div>

              {/* Dinamikus rendszerparaméterek */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="p-4 bg-[#000b1a] rounded-2xl border border-purple-900/40">
                  <label htmlFor="settings-reservation-minutes" className="block text-xs font-bold text-purple-300 mb-1">
                    Kosárfoglalás lejárata (perc)
                  </label>
                  <p className="text-[11px] text-slate-300 mb-2">
                    Ennyi percig tartja fenn a rendszer a készletet online fizetés közben (1–1440).
                  </p>
                  <input
                    id="settings-reservation-minutes"
                    type="number"
                    min={1}
                    max={1440}
                    value={systemSettings.cart_reservation_minutes}
                    onChange={e =>
                      setSystemSettings(prev => ({
                        ...prev,
                        cart_reservation_minutes: Number(e.target.value),
                      }))
                    }
                    className="w-full bg-[#001529] border border-purple-500/30 rounded-xl p-2.5 text-sm text-white focus:outline-none focus:border-purple-400"
                  />
                </div>

                <div className="p-4 bg-[#000b1a] rounded-2xl border border-purple-900/40">
                  <label htmlFor="settings-marketing-cooldown" className="block text-xs font-bold text-purple-300 mb-1">
                    Bolti marketing cooldown (nap)
                  </label>
                  <p className="text-[11px] text-slate-300 mb-2">
                    Ennyi naponta küldhet egy bolt hírlevelet a vásárlóinak (0 = nincs korlát).
                  </p>
                  <input
                    id="settings-marketing-cooldown"
                    type="number"
                    min={0}
                    max={365}
                    value={systemSettings.marketing_cooldown_days}
                    onChange={e =>
                      setSystemSettings(prev => ({
                        ...prev,
                        marketing_cooldown_days: Number(e.target.value),
                      }))
                    }
                    className="w-full bg-[#001529] border border-purple-500/30 rounded-xl p-2.5 text-sm text-white focus:outline-none focus:border-purple-400"
                  />
                </div>
              </div>

              {/* Műveleti gombok */}
              <div className="flex flex-wrap gap-3 pt-2 border-t border-purple-500/20">
                <button
                  type="button"
                  onClick={handleClearCache}
                  disabled={isClearingCache}
                  className="bg-amber-600/20 hover:bg-amber-600 disabled:opacity-50 text-amber-300 hover:text-white px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition"
                >
                  {isClearingCache ? 'Ürítés...' : '🧹 Rendszer Cache Ürítése'}
                </button>

                <Link
                  href="/admin/webhooks"
                  className="bg-purple-600/20 hover:bg-purple-600 text-purple-300 hover:text-white px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition"
                >
                  📋 Webhook & Rendszernaplók Megtekintése
                </Link>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
