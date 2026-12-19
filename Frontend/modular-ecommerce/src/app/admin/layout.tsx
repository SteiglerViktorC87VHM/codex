'use client';
import { fetchWithAuth, signOut } from '@/src/lib/api';
import { readStoreOptions, type StoreOption } from './store-options';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Suspense, useEffect, useState, useRef } from 'react';
import { jwtDecode } from 'jwt-decode';
import ManagementNavigation from '@/src/components/ManagementNavigation';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<p role="status">Betöltés…</p>}>
      <AdminLayoutContent>{children}</AdminLayoutContent>
    </Suspense>
  );
}

function AdminLayoutContent({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isAdmin, setIsAdmin] = useState(false);

  const [stores, setStores] = useState<StoreOption[]>([]);
  const selectedStoreId = searchParams.get('storeId') ?? '';

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [storeSearchText, setStoreSearchText] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }
    try {
      const { role } = jwtDecode<{ role?: unknown }>(token);
      if (typeof role !== 'string' || role.toLowerCase() !== 'admin') {
        router.push('/stores');
        return;
      }
    } catch {
      router.push('/login');
      return;
    }
    const controller = new AbortController();
    setIsAdmin(true);
    void fetchWithAuth('/store', { signal: controller.signal }).then(
      (data: unknown) => {
        if (!controller.signal.aborted) setStores(readStoreOptions(data));
      },
      error => {
        if (!controller.signal.aborted && !(error instanceof DOMException && error.name === 'AbortError')) {
          console.error('Nem sikerült betölteni a boltokat:', error);
        }
      },
    );
    return () => controller.abort();
  }, [router]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectStore = (newStoreId: string) => {
    setIsDropdownOpen(false);
    setStoreSearchText('');

    const currentQuery = new URLSearchParams(Array.from(searchParams.entries()));
    if (newStoreId) {
      currentQuery.set('storeId', newStoreId);
    } else {
      currentQuery.delete('storeId');
    }

    const queryString = currentQuery.toString();
    router.push(queryString ? `${pathname}?${queryString}` : pathname);
  };

  const handleLogout = async () => {
    await signOut();
    router.push('/login');
  };

  const getMenuLink = (path: string) => {
    if (selectedStoreId) {
      return `${path}?storeId=${selectedStoreId}`;
    }
    return path;
  };

  const isActive = (path: string) => pathname === path;

  const showOnPages = [
    '/admin/users',
    '/admin/products',
    '/admin/coupons',
    '/admin/reviews',
    '/admin/categories',
    '/admin/pages',
  ];
  const showStoreSelector = showOnPages.includes(pathname);

  const filteredStores = stores.filter(
    (store) =>
      store.name.toLowerCase().includes(storeSearchText.toLowerCase()) ||
      (store.slug && store.slug.toLowerCase().includes(storeSearchText.toLowerCase())),
  );

  const selectedStoreName = selectedStoreId
    ? stores.find((s) => s.id === selectedStoreId)?.name || 'Ismeretlen bolt'
    : '-- Összes Bolt --';

  if (!isAdmin) return <div className="min-h-screen bg-[#000b1a]"></div>;

  return (
    <div className="min-h-screen bg-[#000b1a]">
      <ManagementNavigation label="Platformadminisztráció">
        <div>
          <div className="mb-2 font-black text-white text-2xl tracking-[0.3em] italic uppercase">
            MODULAR
          </div>
          <div className="mb-6 inline-block px-3 py-1 border border-indigo-500/50 bg-indigo-500/20 text-indigo-400 text-[10px] font-black uppercase tracking-widest rounded-full">
            Platform Admin
          </div>

          {showStoreSelector && (
            <div className="mb-8 animate-in fade-in duration-300 relative" ref={dropdownRef}>
              <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mb-2 block">
                Aktív Szűrő (Bolt)
              </p>

              <button
                type="button"
                aria-expanded={isDropdownOpen}
                onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                className="w-full text-left bg-[#001529] border border-indigo-900/50 text-indigo-300 text-xs font-bold rounded-lg p-3 hover:border-indigo-500 transition-colors flex justify-between items-center"
              >
                <span className="truncate">{selectedStoreName}</span>
                <span className="text-[8px]">▼</span>
              </button>

              {isDropdownOpen && (
                <div className="absolute z-50 mt-2 w-full bg-[#000b1a] border border-indigo-500/30 rounded-xl shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-2">
                  <div className="p-2 border-b border-indigo-900/30 bg-[#001529]">
                    <input
                      type="text"
                      aria-label="Bolt keresése"
                      placeholder="Keresés (név vagy slug)..."
                      value={storeSearchText}
                      onChange={(e) => setStoreSearchText(e.target.value)}
                      className="w-full bg-[#000b1a] border border-indigo-900/50 text-white text-xs p-2 rounded focus:outline-none focus:border-indigo-500"
                      autoFocus
                    />
                  </div>

                  <div className="max-h-48 overflow-y-auto custom-scrollbar">
                    <button
                      type="button"
                      onClick={() => selectStore('')}
                      className={`w-full text-left p-3 text-xs font-bold transition-colors ${
                        !selectedStoreId
                          ? 'bg-indigo-600 text-white'
                          : 'text-gray-400 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      -- Összes Bolt --
                    </button>

                    {filteredStores.map((store) => (
                      <button
                        key={store.id}
                        type="button"
                        onClick={() => selectStore(store.id)}
                        className={`w-full text-left p-3 text-xs font-bold transition-colors border-t border-white/5 ${
                          selectedStoreId === store.id
                            ? 'bg-indigo-600 text-white'
                            : 'text-gray-400 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        <p className="truncate">{store.name}</p>
                        {store.slug && (
                          <p className="text-[9px] text-gray-500 font-mono mt-0.5 truncate">
                            /{store.slug}
                          </p>
                        )}
                      </button>
                    ))}

                    {filteredStores.length === 0 && (
                      <div className="p-3 text-xs text-center text-gray-500 italic">
                        Nincs találat.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <nav aria-label="Platformadminisztráció" className="space-y-1">
            <p className="text-[10px] text-indigo-300 font-black uppercase px-3 mb-4 tracking-[0.2em]">
              Platform Kezelése
            </p>

            {[
              { name: 'Áttekintés', icon: '🌍', path: `/admin` },
              { name: 'Felhasználók', icon: '👥', path: `/admin/users` },
              { name: 'Összes Bolt', icon: '🏪', path: `/admin/stores` },
              { name: 'Termékek', icon: '📦', path: `/admin/products` },
              { name: 'Kategóriák', icon: '🏷️', path: `/admin/categories` },
              { name: 'Kuponok', icon: '🎟️', path: `/admin/coupons` },
              { name: 'Értékelések', icon: '⭐', path: `/admin/reviews` },
              { name: 'Oldalak', icon: '📄', path: `/admin/pages` },
              { name: 'Plugin Katalógus', icon: '🧩', path: `/admin/plugins` },
              { name: 'Értesítések Küldése', icon: '📢', path: `/admin/notifications` },
              { name: 'Rendszer Webhookok', icon: '⚡', path: `/admin/webhooks` },
            ].map((item) => (
              <Link
                key={item.path}
                href={getMenuLink(item.path)} aria-current={isActive(item.path) ? 'page' : undefined}
                className={`group flex items-center gap-3 p-3 rounded-xl transition-all mb-1 ${
                  isActive(item.path)
                    ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30'
                    : 'text-gray-400 hover:bg-indigo-600/10 hover:text-indigo-400'
                }`}
              >
                <span className="text-lg">{item.icon}</span>
                <span className="text-[10px] font-black uppercase tracking-widest">{item.name}</span>
              </Link>
            ))}
          </nav>
        </div>

        <div className="pt-6 border-t border-indigo-900/30 space-y-2">
          <button
            type="button"
            onClick={() => router.push('/stores')}
            className="w-full flex items-center gap-3 p-3 text-gray-500 hover:text-white hover:bg-white/5 rounded-xl transition-all font-black text-[10px] uppercase tracking-widest"
          >
            🚪 Boltjaim nézet
          </button>
          <Link href="/customer/profile#external-connections"
            className="flex min-h-11 w-full items-center gap-3 rounded-xl p-3 text-xs font-semibold text-blue-200 hover:bg-blue-900/40">
            Kapcsolt bejelentkezések
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 p-3 text-red-300 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-all font-black text-[10px] uppercase tracking-widest"
          >
            🛑 Kijelentkezés
          </button>
        </div>
      </ManagementNavigation>

      <main className="min-w-0 lg:ml-64 p-3 sm:p-6 xl:p-8 bg-gradient-to-br from-[#000b1a] to-[#001020]">
        {children}
      </main>
    </div>
  );
}
