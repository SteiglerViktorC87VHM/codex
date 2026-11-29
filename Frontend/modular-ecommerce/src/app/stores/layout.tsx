'use client';
import { useParams, useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useState } from 'react';
import NotificationBell from '@/src/components/NotificationBell';

export default function StoresLayout({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  const storeId =
    typeof params.storeId === 'string'
      ? params.storeId
      : Array.isArray(params.storeId)
        ? params.storeId[0]
        : '';

  const handleLogout = () => {
    localStorage.removeItem('token');
    router.push('/login');
  };

  const isActive = (path: string) => pathname === path;

  return (
    <div className="flex min-h-screen bg-[#000b1a]">
      {/* SIDEBAR */}
      <aside id="store-navigation" className={`${menuOpen ? "flex" : "hidden"} md:flex w-64 bg-[#001529] p-6 flex-col border-r border-blue-900/20 fixed h-full z-50 justify-between shadow-2xl overflow-y-auto`}>
        <div>
          <div className="mb-10 font-black text-blue-400 text-2xl tracking-[0.3em] italic uppercase">
            MODULAR
          </div>

          <button type="button" onClick={() => setMenuOpen(false)} className="mb-4 md:hidden p-2 text-blue-200">
            Menü bezárása
          </button>
          <nav className="space-y-1" onClick={() => setMenuOpen(false)}>
            <Link
              href="/stores"
              className={`group flex items-center gap-3 p-3 rounded-xl transition-all ${
                isActive('/stores')
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'text-gray-500 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span className="text-lg">🏠</span>
              <span className="text-[10px] font-black uppercase tracking-widest">Összes bolt</span>
            </Link>

            {storeId && (
              <div className="mt-8 pt-8 border-t border-blue-900/30 animate-in slide-in-from-left duration-500">
                <p className="text-[10px] text-blue-500/50 font-black uppercase px-3 mb-4 tracking-[0.2em]">
                  Bolt kezelése
                </p>

                {[
                  { name: 'Analitika', icon: '📊', path: `/stores/${storeId}` },
                  { name: 'Store Builder', icon: '🎨', path: `/stores/${storeId}/builder` },
                  { name: 'Termékek', icon: '📦', path: `/stores/${storeId}/products` },
                  { name: 'API & Pluginok', icon: '🔌', path: `/stores/${storeId}/plugins` },
                  { name: 'Rendelések', icon: '🛒', path: `/stores/${storeId}/orders` },
                  { name: 'Csapatkezelés', icon: '👥', path: `/stores/${storeId}/team` },
                  { name: 'Vásárlók Elérése', icon: '📢', path: `/stores/${storeId}/marketing` },
                  { name: 'Értékelések', icon: '⭐', path: `/stores/${storeId}/reviews` },
                  { name: 'Tevékenységnapló', icon: '🛡️', path: `/stores/${storeId}/audit-logs` },
                ].map((item) => (
                  <Link
                    key={item.path}
                    href={item.path}
                    className={`group flex items-center gap-3 p-3 rounded-xl transition-all mb-1 ${
                      isActive(item.path)
                        ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                        : 'text-gray-400 hover:bg-blue-600/10 hover:text-blue-400'
                    }`}
                  >
                    <span className="text-lg">{item.icon}</span>
                    <span className="text-[10px] font-black uppercase tracking-widest">
                      {item.name}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </nav>
        </div>

        {/* ALSÓ SZEKCIÓ (BEÁLLÍTÁSOK ÉS KIJELENTKEZÉS) */}
        <div className="pt-6 border-t border-blue-900/30 flex flex-col gap-1">
          <Link
            href="/settings"
            className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all font-black text-[10px] uppercase tracking-widest ${
              isActive('/settings')
                ? 'bg-blue-600 text-white shadow-lg'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <span>⚙️</span> Beállítások
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 p-3 text-red-500/60 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-all font-black text-[10px] uppercase tracking-widest"
          >
            🚪 Kijelentkezés
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 min-w-0 md:ml-64 flex flex-col bg-gradient-to-br from-[#000b1a] to-[#001529]">
        {/* TOP HEADER */}
        <header className="h-20 bg-[#001529]/80 backdrop-blur-md border-b border-blue-900/30 flex justify-between items-center px-4 md:px-8 sticky top-0 z-40">
          <div className="flex items-center gap-3">
            <button type="button" className="md:hidden rounded-lg p-2 text-blue-200"
              aria-expanded={menuOpen} aria-controls="store-navigation" onClick={() => setMenuOpen(true)}>Menü</button>
            <h2 className="text-gray-400 text-[10px] font-black uppercase tracking-[0.2em]">
              Központ
            </h2>
          </div>

          <div className="flex items-center gap-6">
            {storeId && <NotificationBell />}

            <Link
              href="/customer/dashboard"
              title="Profilom szerkesztése"
              className="w-10 h-10 rounded-full bg-blue-900/40 hover:bg-blue-600/50 border border-blue-500/30 hover:border-blue-400 flex items-center justify-center text-sm transition-all shadow-lg hover:shadow-blue-500/20 cursor-pointer"
            >
              👤
            </Link>
          </div>
        </header>

        {/* PAGE CONTENT */}
        <div className="p-3 md:p-8">{children}</div>
      </main>
    </div>
  );
}
