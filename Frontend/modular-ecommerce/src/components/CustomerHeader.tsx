'use client';
import { signOut } from '@/src/lib/api';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import NotificationBell from './NotificationBell';

export default function CustomerHeader() {
  const router = useRouter();
  const pathname = usePathname();
  
  const isCheckoutPage = pathname.includes('/checkout');

  return (
    <nav className="bg-[#001529]/80 backdrop-blur-md border-b border-blue-900/30 px-3 sm:px-8 py-3 flex justify-between items-center sticky top-0 z-50">
      
      {/* Bal oldal: Logó */}
      <Link href="/customer/dashboard" aria-label="Vásárlói fiók" className="flex items-center gap-2 group">
        <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center font-black text-white group-hover:bg-blue-500 transition-colors">M</div>
        {!isCheckoutPage && <span className="text-xl font-black tracking-tighter uppercase text-white hidden md:block">Webshop</span>}
      </Link>

      {/* Jobb oldal: Értesítések, Profil, Beállítások és Kijelentkezés */}
      <div className="flex items-center gap-2 sm:gap-6">
        
        {/* BEHÍVJUK A KÖZÖS KOMPONENST */}
        {!isCheckoutPage && (
          <NotificationBell /> 
        )}

        {/* PROFIL, BEÁLLÍTÁSOK ÉS KIJELENTKEZÉS EGYENLETES TÁVOLSÁGGAL */}
        <div className="flex items-center gap-2 sm:gap-5 border-l border-blue-900/50 pl-2 sm:pl-6">
          
          <Link 
            href="/customer/profile" 
            className="w-9 h-9 rounded-full bg-blue-900/40 hover:bg-blue-600/50 border border-blue-500/30 hover:border-blue-400 flex items-center justify-center text-sm transition-all shadow-lg cursor-pointer"
            aria-label="Profilom"
          >
            👤
          </Link>

          <Link 
            href="/settings"
            className="w-9 h-9 rounded-full bg-blue-900/40 hover:bg-blue-600/50 border border-blue-500/30 hover:border-blue-400 flex items-center justify-center text-sm transition-all shadow-lg cursor-pointer"
            aria-label="Beállítások"
          >
            ⚙️
          </Link>

          <button 
            onClick={async () => { await signOut(); router.push('/login'); }}
            className="min-h-11 text-[10px] font-black text-gray-400 hover:text-red-400 uppercase tracking-widest transition-all"
          >
            Kijelentkezés
          </button>
        </div>

      </div>
    </nav>
  );
}
