'use client';
import { API_URL } from "../../../lib/api-base";
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

interface CustomerOrder {
  id: string;
  storeName: string;
  total: number;
  status: 'PENDING' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
  created_at: string; 
}

export default function CustomerDashboard() {
  const router = useRouter();
  const [user, setUser] = useState<{username: string, email: string} | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      setUser({ username: payload.username || 'Vásárló', email: payload.email });
      
      // Vásárló valós rendeléseinek lekérése a backendről
      fetch(`${API_URL}/order/my-orders`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      .then(res => {
        if (!res.ok) throw new Error('Hiba történt az adatok lekérésekor');
        return res.json();
      })
      .then(data => {
        setOrders(Array.isArray(data) ? data : []);
      })
      .catch(err => {
        console.error("Hiba a rendelések lekérésekor:", err);
        setOrders([]);
      })
      .finally(() => {
        setIsLoading(false);
      });

    } catch (e) {
      router.push('/login');
    }
  }, [router]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PENDING': return <span className="text-yellow-500 bg-yellow-500/10 px-3 py-1 rounded-full text-[10px] font-black uppercase border border-yellow-500/20">Függőben</span>;
      case 'PROCESSING': return <span className="text-blue-400 bg-blue-500/10 px-3 py-1 rounded-full text-[10px] font-black uppercase border border-blue-500/20">Feldolgozás alatt</span>;
      case 'SHIPPED': return <span className="text-purple-400 bg-purple-500/10 px-3 py-1 rounded-full text-[10px] font-black uppercase border border-purple-500/20">Kiszállítva</span>;
      case 'DELIVERED': return <span className="text-green-400 bg-green-500/10 px-3 py-1 rounded-full text-[10px] font-black uppercase border border-green-500/20">Kézbesítve</span>;
      case 'CANCELLED': return <span className="text-red-400 bg-red-500/10 px-3 py-1 rounded-full text-[10px] font-black uppercase border border-red-500/20">Törölve</span>;
      default: return <span className="text-gray-400 bg-gray-500/10 px-3 py-1 rounded-full text-[10px] font-black uppercase border border-gray-500/20">{status}</span>;
    }
  };

  if (isLoading) return <div className="flex items-center justify-center h-64 text-blue-400 font-bold italic">BETÖLTÉS...</div>;

  return (
    <>
      {/* KATTINTHATÓ PROFIL SZEKCIÓ */}
      <Link href="/customer/profile" className="block mb-12 group">
        <div className="flex items-center gap-4 p-4 rounded-3xl hover:bg-white/5 transition-all">
          <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-blue-800 rounded-2xl flex items-center justify-center text-3xl shadow-2xl group-hover:scale-110 transition-transform">
            👤
          </div>
          <div>
            <h2 className="text-4xl font-black uppercase italic leading-none group-hover:text-blue-400 transition-colors">Szia, {user?.username}!</h2>
            <p className="text-blue-500 font-bold uppercase text-[10px] tracking-[0.3em] mt-2 underline decoration-blue-500/30">Profil szerkesztése →</p>
          </div>
        </div>
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
        <div className="bg-[#001529] p-8 rounded-[2rem] border border-blue-900/20 shadow-xl">
          <p className="text-slate-300 text-[10px] font-black uppercase mb-2">Rendelések</p>
          <p className="text-4xl font-black">{orders.length}</p>
        </div>
        <div className="bg-[#001529] p-8 rounded-[2rem] border border-blue-900/20 shadow-xl">
          <p className="text-slate-300 text-[10px] font-black uppercase mb-2">Kedvencek</p>
          <p className="text-4xl font-black">0</p>
        </div>
        <div className="bg-gradient-to-br from-blue-600/10 to-transparent p-8 rounded-[2rem] border border-blue-500/20 shadow-xl">
          <p className="text-blue-400 text-[10px] font-black uppercase mb-2">Státusz</p>
          <p className="text-green-500 font-black text-lg">AKTÍV ✅</p>
        </div>
      </div>

      <section>
        <h3 className="text-xl font-black uppercase tracking-tight italic mb-6">Legutóbbi Vásárlások</h3>
        
        {orders.length === 0 ? (
          <div className="bg-[#001529]/50 rounded-[3rem] border border-blue-900/10 py-20 text-center">
            <span className="text-5xl mb-4 opacity-10 block">📦</span>
            <p className="text-slate-300 font-bold uppercase text-sm tracking-widest">Nincsenek rendelések.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {orders.map(order => (
              <div key={order.id} className="bg-[#001529] p-6 rounded-[2rem] border border-blue-900/20 shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#001529]/80 transition-all">
                <div className="flex flex-col md:flex-row md:items-center gap-4 md:gap-8">
                  <div className="w-12 h-12 bg-black/40 rounded-xl flex items-center justify-center text-xl">🛍️</div>
                  <div>
                    <p className="text-[10px] text-slate-300 font-black uppercase tracking-widest mb-1">{order.storeName || 'Webshop'}</p>
                    <p className="font-bold text-lg">{order.id}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-300 font-black uppercase tracking-widest mb-1">Összeg</p>
                    <p className="font-black text-blue-400">{order.total ? order.total.toLocaleString('hu-HU') : 0} Ft</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-300 font-black uppercase tracking-widest mb-1">Dátum</p>
                    <p className="text-sm text-gray-300">
                      {order.created_at ? new Date(order.created_at).toLocaleDateString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit' }) : 'Ismeretlen'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between md:justify-end gap-4 mt-4 md:mt-0">
                  {getStatusBadge(order.status)}
                  <Link 
                    href={`/customer/orders/${order.id}`}
                    className="text-[10px] text-gray-400 hover:text-white uppercase font-black border border-white/10 px-4 py-2 rounded-lg transition-all hover:bg-white/5"
                  >
                    Részletek
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}