'use client';
import { fetchWithAuth } from "../../../../lib/api";
import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';

export default function CustomerOrderDetailsPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const [detail, setDetail] = useState<{ orderId: string; order: any }>();
  const order = detail?.orderId === orderId ? detail.order : null;
  const isLoading = detail?.orderId !== orderId;

  useEffect(() => {
    const controller = new AbortController();
    const clearSession = (event: StorageEvent) => {
      if (event.key !== 'token' && event.key !== null) return;
      controller.abort();
      setDetail({ orderId, order: null });
    };
    void fetchWithAuth(`/order/${encodeURIComponent(orderId)}`, { signal: controller.signal }).then(
      result => { if (!controller.signal.aborted) setDetail({ orderId, order: result }); },
      () => { if (!controller.signal.aborted) setDetail({ orderId, order: null }); },
    );
    window.addEventListener('storage', clearSession);
    return () => {
      controller.abort();
      window.removeEventListener('storage', clearSession);
    };
  }, [orderId]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PENDING': return <span className="bg-yellow-500/20 text-yellow-500 border border-yellow-500/30 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest">Függőben (Új)</span>;
      case 'PROCESSING': return <span className="bg-blue-500/20 text-blue-400 border border-blue-500/30 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest">Feldolgozás alatt</span>;
      case 'SHIPPED': return <span className="bg-purple-500/20 text-purple-400 border border-purple-500/30 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest">Kiszállítva</span>;
      case 'DELIVERED': return <span className="bg-green-500/20 text-green-400 border border-green-500/30 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest">Kézbesítve</span>;
      case 'CANCELLED': return <span className="bg-red-500/20 text-red-400 border border-red-500/30 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest">Törölve</span>;
      default: return <span className="bg-gray-500/20 text-gray-400 border border-gray-500/30 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest">{status}</span>;
    }
  };

  if (isLoading) return <div className="min-h-screen bg-[#000b1a] flex items-center justify-center text-blue-500 font-black italic">Rendelés betöltése...</div>;
  if (!order) return <div className="min-h-screen bg-[#000b1a] flex items-center justify-center text-red-500 font-black italic">A rendelés nem található!</div>;

  return (
    <div className="min-h-screen bg-[#000b1a] text-white sm:p-6 md:p-12">
      <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in duration-500">
        
        {/* FEJLÉC ÉS VISSZA GOMB */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <Link href="/customer/dashboard" className="text-[10px] font-black tracking-widest uppercase text-blue-500 hover:text-blue-400 flex items-center gap-2 mb-4 transition-colors">
              <span>←</span> Vissza az Irányítópultra
            </Link>
            <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Rendelésem Részletei</h1>
            <p className="text-gray-500 text-sm font-mono wrap-anywhere">{order.id}</p>
            {typeof order.store?.name === 'string' && order.store.name.trim() ? (
              <p className="mt-2 wrap-anywhere text-sm text-slate-300">
                Webshop:{' '}
                {typeof order.store.slug === 'string' && order.store.slug
                  ? <Link className="font-semibold text-blue-300 underline" href={`/shop/${encodeURIComponent(order.store.slug)}`}>{order.store.name}</Link>
                  : <span className="font-semibold">{order.store.name}</span>}
              </p>
            ) : <p className="mt-2 text-sm text-slate-300">A bolt adatai már nem érhetők el.</p>}
          </div>
          <div>
            {getStatusBadge(order.status)}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          {/* BAL OSZLOP (Adatok) */}
          <div className="lg:col-span-1 space-y-6">
            
            {/* Szállítási Adatai */}
            <div className="bg-[#001529] p-8 rounded-[2rem] border border-blue-900/20 shadow-xl">
              <h2 className="text-sm font-black text-blue-500 uppercase tracking-widest mb-6 border-b border-blue-900/30 pb-4">Szállítási Adatok</h2>
              <div className="space-y-4 text-sm">
                <div>
                  <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Név</p>
                  <p className="font-bold text-white">{order.customerName}</p>
                </div>
                <div>
                  <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Telefonszám</p>
                  <p className="font-bold text-white">{order.phone || 'Nincs megadva'}</p>
                </div>
                <div className="pt-4 border-t border-white/5">
                  <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Város & Irányítószám</p>
                  <p className="font-bold text-white">{order.city || 'Nincs megadva'}</p>
                </div>
                <div>
                  <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Utca, Házszám</p>
                  <p className="font-bold text-white">{order.address || 'Nincs megadva'}</p>
                </div>
                <div className="pt-4 border-t border-white/5">
                  <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Fizetési Mód</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="bg-white/10 px-3 py-1 rounded-lg text-xs font-black uppercase text-blue-300">
                      {order.paymentMethod === 'card' ? '💳 Bankkártya' : '🚚 Utánvét'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
            
          </div>

          {/* JOBB OSZLOP (Termékek és Összegzés) */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-[#001529] p-4 sm:p-8 rounded-[2rem] border border-blue-900/20 shadow-xl h-full flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-900/30 pb-4 mb-6">
                <h2 className="text-sm font-black text-blue-500 uppercase tracking-widest">Rendelt Termékek</h2>
                <span className="text-[10px] text-gray-500 font-black uppercase tracking-widest">Dátum: {new Date(order.created_at).toLocaleDateString('hu-HU')}</span>
              </div>
              
              {/* Termékek Listája */}
              <div className="space-y-4 flex-1">
                {order.items && order.items.length > 0 ? (
                  order.items.map((item: any, index: number) => (
                    <div key={index} className="flex items-center justify-between gap-2 p-3 sm:p-4 bg-black/20 rounded-xl border border-white/5">
                      <div className="flex min-w-0 items-center gap-2 sm:gap-4">
                        <div className="hidden sm:flex w-10 h-10 shrink-0 bg-black/40 rounded-lg items-center justify-center text-xl">📦</div>
                        <div className="min-w-0 wrap-anywhere">
                          <p className="text-sm font-bold text-white">Termék ID</p>
                          <p className="text-[10px] text-gray-500 font-mono mt-1">{item.product_id}</p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-black text-white">{item.quantity} db</p>
                        <p className="text-xs text-gray-400 mt-1">{item.unit_price} Ft / db</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-gray-500 italic text-sm">Nem találhatóak termékek a rendelésben.</p>
                )}
              </div>

              {/* Pénzügyi Összegzés */}
              <div className="mt-8 pt-6 border-t border-white/10 space-y-3">
                <div className="flex justify-between text-sm text-gray-400 font-bold uppercase">
                  <span>Részösszeg:</span>
                  <span>{order.total} Ft</span>
                </div>
                <div className="flex justify-between text-sm text-gray-400 font-bold uppercase">
                  <span>Szállítás:</span>
                  <span className="text-green-400">Ingyenes</span>
                </div>
                <div className="flex justify-between items-center pt-4 border-t border-white/5 mt-4">
                  <span className="text-lg text-white font-black uppercase tracking-widest">Fizetve:</span>
                  <span className="text-4xl font-black text-blue-400">{order.total} Ft</span>
                </div>
              </div>
              
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}