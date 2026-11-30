'use client';
import { API_URL } from "../../../../lib/api-base";
import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import ListPagination from '../../../../components/ListPagination';
import ForbiddenAccess from '../../../../components/ForbiddenAccess'; // Állítsd be a helyes import útvonalat, ha máshol van!

interface Order {
  id: string;
  customerName: string;
  customerEmail: string;
  total: number;
  status: 'PENDING' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
  created_at: string; 
}

export default function StoreOrdersPage() {
  const { storeId } = useParams();
  return <StoreOrderList key={String(storeId)} storeId={String(storeId)} />;
}

function StoreOrderList({ storeId }: { storeId: string }) {
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 30;
  const [loadError, setLoadError] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // ÚJ: Jogosultság állapot
  const [hasAccess, setHasAccess] = useState<boolean | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    setIsLoading(true);
    setLoadError(false);
    const fetchOrders = async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_URL}/order/store/${storeId}?page=${page}&limit=${limit}`, {
          signal: abort.signal,
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        // ÚJ: Ha 403-at kapunk, nincs joga megtekinteni!
        if (res.status === 403) {
          setHasAccess(false);
          setIsLoading(false);
          return;
        }

        if (res.ok) {
          const data = await res.json();
          if (abort.signal.aborted) return;
          setOrders(data.items);
          setTotal(data.total);
          setHasAccess(true); // Sikeres lekérés esetén van joga
        } else {
          console.error("Hiba a rendelések lekérésekor a szerverről.");
          setLoadError(true);
        }
      } catch (err) {
        if (abort.signal.aborted) return;
        console.error("Hálózati hiba a rendelések lekérésekor:", err);
        setLoadError(true);
      } finally {
        if (!abort.signal.aborted) setIsLoading(false);
      }
    };
    
    fetchOrders();
    return () => abort.abort();
  }, [storeId, page]);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'PENDING': return 'bg-yellow-500/20 text-yellow-500 border-yellow-500/30';
      case 'PROCESSING': return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'SHIPPED': return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      case 'DELIVERED': return 'bg-green-500/20 text-green-400 border-green-500/30';
      case 'CANCELLED': return 'bg-red-500/20 text-red-400 border-red-500/30';
      default: return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'PENDING': return 'Függőben (Új)';
      case 'PROCESSING': return 'Feldolgozás alatt';
      case 'SHIPPED': return 'Kiszállítva';
      case 'DELIVERED': return 'Kézbesítve';
      case 'CANCELLED': return 'Törölve';
      default: return status;
    }
  };

  if (isLoading) return <div className="text-blue-500 font-black italic">Rendelések betöltése...</div>;

  if (loadError) return <div role="alert">A rendelések betöltése sikertelen.</div>;

  // ÚJ: Ha kiderült, hogy nincs joga, a ForbiddenAccess képernyőt mutatjuk a táblázat helyett!
  if (hasAccess === false) {
    return (
      <ForbiddenAccess 
        title="Rendelések zárolva" 
        message="Nincs jogosultságod megtekinteni és kezelni ennek a boltnak a rendeléseit." 
      />
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white">
      <div>
        <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Rendelések</h1>
        <p className="text-slate-300 text-sm">Kövesd nyomon és kezeld a vásárlóid megrendeléseit.</p>
      </div>

      <div className="bg-[#001529] border border-blue-900/20 rounded-[2rem] overflow-hidden shadow-2xl">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Rendelések táblázata">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#000b1a] text-[10px] text-blue-500 font-black uppercase tracking-[0.2em] border-b border-blue-900/30">
                <th className="p-6">Rendelés ID</th>
                <th className="p-6">Dátum</th>
                <th className="p-6">Vásárló</th>
                <th className="p-6">Összeg</th>
                <th className="p-6">Státusz</th>
                <th className="p-6 text-right">Műveletek</th>
              </tr>
            </thead>
            <tbody className="text-sm">
              {orders.map((order) => (
                <tr key={order.id} className="border-b border-white/5 hover:bg-white/5 transition-colors group">
                  <td className="p-6 font-mono text-gray-400 group-hover:text-white transition-colors">{order.id}</td>
                  <td className="p-6 text-gray-400">
                    {order.created_at ? new Date(order.created_at).toLocaleDateString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit' }) : 'Ismeretlen'}
                  </td>
                  <td className="p-6">
                    <p className="font-bold text-white">{order.customerName}</p>
                    <p className="text-[10px] text-slate-300 mt-1">{order.customerEmail}</p>
                  </td>
                  <td className="p-6 font-black text-white">{order.total ? order.total.toLocaleString('hu-HU') : 0} Ft</td>
                  <td className="p-6">
                    <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase border ${getStatusColor(order.status)}`}>
                      {getStatusText(order.status)}
                    </span>
                  </td>
                  <td className="p-6 text-right">
                    <Link 
                      href={`/stores/${storeId}/orders/${order.id}`}
                      className="inline-block px-4 py-2 bg-blue-600/10 text-blue-400 hover:bg-blue-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-blue-500/30"
                    >
                      Részletek
                    </Link>
                  </td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-12 text-center text-slate-300 italic">Még nincsenek rendelések ebben a boltban.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <ListPagination page={page} limit={limit} total={total} changePage={setPage} />
    </div>
  );
}