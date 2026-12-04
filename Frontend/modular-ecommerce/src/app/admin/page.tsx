'use client';
import { useEffect, useState } from 'react';
import { fetchWithAuth } from '../../lib/api';
import dynamic from 'next/dynamic';

const PlatformGrowthChart = dynamic(() => import('@/src/components/AnalyticsCharts').then(module => module.PlatformGrowthChart));

export default function PlatformDashboard() {
  const [loading, setLoading] = useState(true);
  const [globalStats, setGlobalStats] = useState<any[]>([]);
  const [platformGrowth, setPlatformGrowth] = useState<any[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const loadPlatformData = async () => {
      try {
        // ÉLŐ ADAT: Meghívjuk az új Szuperadmin végpontot
        const data = await fetchWithAuth('/analytics/platform?calendar=iso', { signal });
        if (signal.aborted) return;
        
        if (data && data.globalStats) {
          setGlobalStats(data.globalStats);
          setPlatformGrowth(data.platformGrowth);
        } else {
          // Ha még üres az adatbázis
          setGlobalStats([
            { label: 'Összes Bolt', value: '0 db', change: '-', color: 'text-indigo-400' },
            { label: 'Regisztrált Felhasználók', value: '0 fő', change: '-', color: 'text-blue-400' },
            { label: 'Platform Teljes Bevétel', value: '0 Ft', change: '-', color: 'text-green-400' },
            { label: 'Webhook Események', value: '0', change: '-', color: 'text-emerald-400' },
          ]);
          setPlatformGrowth([{ date: 'Nincs adat', users: 0, stores: 0 }]);
        }
      } catch (error) {
        if (!signal.aborted) console.error("Hiba az adatok lekérésekor:", error);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };
    void loadPlatformData();
    return () => controller.abort();
  }, []);

  if (loading) return <div className="p-8 text-indigo-400 font-bold animate-pulse text-xl">Platform adatok betöltése...</div>;

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white">
      <div>
        <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Platform Áttekintés</h1>
        <p className="text-slate-300 text-sm">A teljes rendszer globális metrikái és növekedése.</p>
      </div>

      {/* GLOBÁLIS STATISZTIKAI KÁRTYÁK */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
        {globalStats.map((stat, index) => (
          <div key={index} className="bg-[#001529]/60 border border-indigo-900/30 p-6 rounded-2xl shadow-xl hover:border-indigo-500/30 transition-all">
            <p className="text-gray-400 text-[10px] font-black uppercase tracking-widest">{stat.label}</p>
            <div className="flex items-baseline justify-between mt-3">
              <h2 className="text-3xl font-black">{stat.value}</h2>
            </div>
          </div>
        ))}
      </div>

      {/* NÖVEKEDÉSI GRAFIKON */}
      <div className="bg-[#001529]/60 border border-indigo-900/30 p-8 rounded-[2rem] h-[400px] flex flex-col shadow-2xl">
        <div className="flex justify-between items-center mb-8">
          <h3 className="text-sm font-black text-indigo-500 uppercase tracking-widest border-b border-indigo-900/30 pb-2">Platform Növekedés</h3>
        </div>
        <div className="flex-1 w-full">
          <PlatformGrowthChart platformGrowth={platformGrowth} />
        </div>
      </div>
    </div>
  );
}