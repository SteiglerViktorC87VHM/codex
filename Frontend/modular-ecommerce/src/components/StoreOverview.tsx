'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { fetchWithAuth } from '../lib/api';
import ForbiddenAccess from './ForbiddenAccess'; // Ellenőrizd az elérési utat a komponens mappádhoz!
import { 
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer 
} from 'recharts';

export default function StoreOverview() {
  const { storeId } = useParams();
  const [loading, setLoading] = useState(true);
  const [hasAccess, setHasAccess] = useState<boolean | null>(null);
  
  // Állapotok a statisztikáknak és a grafikonoknak
  const [stats, setStats] = useState([
    { label: 'Havi bevétel', value: '0 Ft', change: '0%', color: 'text-gray-400' },
    { label: 'Aktív rendelések', value: '0 db', change: '0%', color: 'text-gray-400' },
    { label: 'Termékek száma', value: '0 db', change: '0%', color: 'text-gray-400' },
    { label: 'Látogatók', value: '0', change: '0%', color: 'text-gray-400' },
  ]);
  const [salesData, setSalesData] = useState<any[]>([]);
  const [categoryData, setCategoryData] = useState<any[]>([]);

  useEffect(() => {
    const fetchAnalytics = async () => {
      if (!storeId || storeId === 'undefined') return;

      try {
        const data = await fetchWithAuth(`/analytics/store/${storeId}`);
        setHasAccess(true);
        
        if (data && Object.keys(data).length > 0) {
          setStats(data.stats);
          setSalesData(data.salesData);
          setCategoryData(data.categoryData);
        } else {
          // Mock adatok, amíg a backend végpont el nem készül
          setStats([
            { label: 'Havi bevétel', value: '1.250.000 Ft', change: '+12%', color: 'text-green-400' },
            { label: 'Aktív rendelések', value: '42 db', change: '+5%', color: 'text-blue-400' },
            { label: 'Termékek száma', value: '18 db', change: '0%', color: 'text-purple-400' },
            { label: 'Látogatók', value: '1,204', change: '+18%', color: 'text-orange-400' },
          ]);
          setSalesData([
            { date: '09.01', sales: 120000 }, { date: '09.05', sales: 250000 },
            { date: '09.10', sales: 180000 }, { date: '09.15', sales: 340000 },
            { date: '09.20', sales: 410000 }, { date: '09.25', sales: 290000 },
          ]);
          setCategoryData([
            { name: 'Elektronika', count: 45 },
            { name: 'Ruházat', count: 30 },
            { name: 'Kiegészítők', count: 18 },
            { name: 'Otthon', count: 25 },
          ]);
        }
      } catch (error: any) {
        // Ha 403 Forbidden hiba érkezik, elkapjuk, és nem logoljuk pirossal a konzolba
        if (error?.status === 403 || error?.message?.includes('Forbidden') || error?.message?.includes('jogosultságod')) {
          setHasAccess(false);
        } else {
          console.error('Hiba az analitika betöltésekor', error);
        }
      } finally {
        setLoading(false);
      }
    };

    fetchAnalytics();
  }, [storeId]);

  if (loading) return <div className="p-8 text-blue-400 font-bold animate-pulse">Analitika betöltése...</div>;

  // Ha a csapattagnak nincs joga az analitikához, a tiltó képernyőt rendereljük
  if (hasAccess === false) {
    return (
      <ForbiddenAccess 
        title="Analitika zárolva" 
        message="Nincs jogosultságod megtekinteni ennek a boltnak az analitikai adatait." 
      />
    );
  }

  return (
    <div className="p-8 space-y-8 text-white">
      <h1 className="text-3xl font-bold">Bolt Analitika (ID: {storeId})</h1>

      {/* STATISZTIKAI KÁRTYÁK */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {stats.map((stat, index) => (
          <div key={index} className="bg-slate-800/40 border border-slate-700 p-6 rounded-2xl">
            <p className="text-gray-400 text-sm font-medium">{stat.label}</p>
            <div className="flex items-baseline justify-between mt-2">
              <h2 className="text-2xl font-bold">{stat.value}</h2>
              <span className={`text-xs font-bold ${stat.color}`}>{stat.change}</span>
            </div>
          </div>
        ))}
      </div>

      {/* GRAFIKONOK */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Eladási grafikon */}
        <div className="bg-slate-800/40 border border-slate-700 p-8 rounded-3xl h-96 flex flex-col">
          <h3 className="text-lg font-bold text-gray-300 mb-6 uppercase tracking-widest text-sm">Bevétel alakulása (Ft)</h3>
          <div className="flex-1 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={salesData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" vertical={false} />
                <XAxis dataKey="date" stroke="#9ca3af" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="#9ca3af" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(val) => `${val / 1000}k`} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: '0.5rem', color: '#fff' }}
                  itemStyle={{ color: '#3b82f6' }}
                />
                <Line type="monotone" dataKey="sales" stroke="#3b82f6" strokeWidth={3} dot={{ r: 4, fill: '#3b82f6', strokeWidth: 0 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Kategóriák eloszlása */}
        <div className="bg-slate-800/40 border border-slate-700 p-8 rounded-3xl h-96 flex flex-col">
          <h3 className="text-lg font-bold text-gray-300 mb-6 uppercase tracking-widest text-sm">Eladások kategóriánként</h3>
          <div className="flex-1 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryData} layout="vertical" margin={{ top: 0, right: 0, left: 30, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" horizontal={false} />
                <XAxis type="number" stroke="#9ca3af" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis dataKey="name" type="category" stroke="#9ca3af" fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: '0.5rem', color: '#fff' }}
                  cursor={{ fill: '#1e293b' }}
                />
                <Bar dataKey="count" fill="#8b5cf6" radius={[0, 4, 4, 0]} barSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}