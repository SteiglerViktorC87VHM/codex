'use client';
import { signOut } from '@/src/lib/api';
import { useParams, useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { jwtDecode } from 'jwt-decode';
import ManagementNavigation from '@/src/components/ManagementNavigation';
import NotificationBell from '@/src/components/NotificationBell';

export default function StoresLayout({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const router = useRouter();
  const pathname = usePathname();
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);

  useEffect(() => {
    const refreshRole = () => {
      try {
        const token = localStorage.getItem('token');
        const claims = token ? jwtDecode<{ role?: string; exp?: number }>(token) : null;
        setIsPlatformAdmin(claims?.role?.toLowerCase() === 'admin' &&
          (claims.exp == null || claims.exp * 1000 > Date.now()));
      } catch {
        setIsPlatformAdmin(false);
      }
    };
    refreshRole();
    window.addEventListener('storage', refreshRole);
    return () => window.removeEventListener('storage', refreshRole);
  }, [pathname]);

  const storeId =
    typeof params.storeId === 'string'
      ? params.storeId
      : Array.isArray(params.storeId)
        ? params.storeId[0]
        : '';

  const handleLogout = async () => {
    if (!window.dispatchEvent(new Event('before-store-signout', { cancelable: true }))) return;
    await signOut();
    router.push('/login');
  };

  const isActive = (path: string) => pathname === path;

  return (
    <div className="min-h-screen bg-[#000b1a]">
      {/* SIDEBAR */}
      <ManagementNavigation label="Boltkezelés" headerActions={<>

        {storeId && <NotificationBell />}
        <Link href="/customer/dashboard" aria-label="Vásárlói fiókom"
          className="flex size-11 items-center justify-center rounded-full border border-blue-500/30 bg-blue-900/40 text-sm hover:bg-blue-600/50">👤</Link>
      </>}>
        <div>
          <div className="mb-10 font-black text-blue-400 text-2xl tracking-[0.3em] italic uppercase">
            MODULAR
          </div>

          <nav aria-label="Boltkezelés" className="space-y-1">
            <Link
              href="/stores" aria-current={isActive('/stores') ? 'page' : undefined}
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
                <p className="text-[10px] text-blue-300 font-black uppercase px-3 mb-4 tracking-[0.2em]">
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
                    href={item.path} aria-current={isActive(item.path) ? 'page' : undefined}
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

          {isPlatformAdmin && <Link href="/admin"
            className="flex min-h-11 w-full items-center gap-3 rounded-xl p-3 text-xs font-semibold text-blue-200 hover:bg-blue-900/40">
            Vissza az adminfelületre
          </Link>}
          <Link href="/customer/profile#external-connections"
            className="flex min-h-11 w-full items-center gap-3 rounded-xl p-3 text-xs font-semibold text-blue-200 hover:bg-blue-900/40">
            Kapcsolt bejelentkezések
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 p-3 text-red-300 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-all font-black text-[10px] uppercase tracking-widest"
          >
            🚪 Kijelentkezés
          </button>
        </div>
      </ManagementNavigation>

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 min-w-0 lg:ml-64 flex flex-col bg-gradient-to-br from-[#000b1a] to-[#001529]">
        {/* PAGE CONTENT */}
        <div className="p-3 md:p-8">{children}</div>
      </main>
    </div>
  );
}
