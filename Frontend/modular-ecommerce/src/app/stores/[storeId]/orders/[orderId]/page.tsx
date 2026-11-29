'use client';
import { API_URL } from "../../../../../lib/api-base";
import { useState, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';

export default function OrderDetailsPage() {
  const { storeId, orderId } = useParams();
  const [order, setOrder] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [collectionMethod, setCollectionMethod] = useState<'cash' | 'bankcard'>('cash');
  const [collectionConfirmed, setCollectionConfirmed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deliveryMessage, setDeliveryMessage] = useState('');
  const deliveryLock = useRef(false);

  const confirmDelivery = async () => {
    if (deliveryLock.current || !collectionConfirmed || !order) return;
    deliveryLock.current = true;
    setConfirming(true);
    setDeliveryMessage('');
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_URL}/order/${orderId}/confirm-delivery`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentCollected: true, paymentMethod: collectionMethod })
      });
      if (!res.ok) {
        setDeliveryMessage(res.status === 409 ? 'A rendelés állapota megváltozott. Frissítsd az oldalt.' : 'A kézbesítés mentése nem igazolható. Ellenőrizd a rendelést.');
        return;
      }
      setOrder((previous: any) => ({ ...previous, status: 'DELIVERED' }));
      setDeliveryMessage('A kézbesítés rögzítve. A számlázás külön állapotban követhető.');
      const refreshed = await fetch(`${API_URL}/order/${orderId}`, { headers: { 'Authorization': `Bearer ${token}` }, cache: 'no-store' });
      if (refreshed.ok) setOrder(await refreshed.json());
    } catch {
      setDeliveryMessage('A válasz nem érkezett meg. Ellenőrizd a rendelés állapotát újabb kérés előtt.');
    } finally { deliveryLock.current = false; setConfirming(false); }
  };

  useEffect(() => {
    const fetchOrderDetails = async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_URL}/order/${orderId}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (res.ok) {
          const data = await res.json();
          setOrder(data);
        } else {
          console.error("Hiba a rendelés lekérésekor.");
        }
      } catch (err) {
        console.error("Hálózati hiba:", err);
      } finally {
        setIsLoading(false);
      }
    };
    
    fetchOrderDetails();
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

  if (isLoading) return <div className="text-blue-500 font-black italic">Rendelés betöltése...</div>;
  if (!order) return <div className="text-red-500 font-black italic">A rendelés nem található!</div>;

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white pb-12">
      
      {/* FEJLÉC ÉS VISSZA GOMB */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <Link href={`/stores/${storeId}/orders`} className="text-[10px] font-black tracking-widest uppercase text-blue-500 hover:text-blue-400 flex items-center gap-2 mb-4">
            <span>←</span> Vissza a rendelésekhez
          </Link>
          <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Rendelés Részletei</h1>
          <p className="text-gray-500 text-sm font-mono">{order.id}</p>
        </div>
        <div>
          {getStatusBadge(order.status)}
        </div>
      </div>

      {['cash', 'cod'].includes(order.paymentMethod) && ['PROCESSING', 'SHIPPED'].includes(order.status) && !order.invoiceAttemptState && !order.invoiceNumber && !order.invoiceProviderDocumentId && !order.invoiceDownloadUrl && (
        <section className="bg-[#001529] border border-blue-900/20 rounded-[2rem] p-6 space-y-4">
          <h2 className="font-bold text-blue-400">Utánvétes kézbesítés igazolása</h2>
          <p className="text-sm text-gray-300">Csak akkor igazold, ha a rendelést kézbesítették, és a teljes utánvétet ténylegesen beszedték.</p>
          <label className="block text-sm">Fizetési mód
            <select className="block mt-2 bg-[#000b1a] text-white border border-blue-900/40 rounded-lg p-2" value={collectionMethod} disabled={confirming} onChange={e => setCollectionMethod(e.target.value === 'bankcard' ? 'bankcard' : 'cash')}>
              <option value="cash">Készpénz</option><option value="bankcard">Bankkártya a futárnál</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={collectionConfirmed} disabled={confirming} onChange={e => setCollectionConfirmed(e.target.checked)}/> Igazolom a kézbesítést és a teljes utánvét beszedését.</label>
          <button type="button" disabled={!collectionConfirmed || confirming} onClick={confirmDelivery} className="bg-blue-600 rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-50">{confirming ? 'Rögzítés...' : 'Kézbesítés igazolása'}</button>
        </section>
      )}
      {deliveryMessage && <p role="status" className="text-sm text-blue-300">{deliveryMessage}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* BAL OSZLOP (Adatok) */}
        <div className="lg:col-span-1 space-y-6">
          
          {/* Vásárló Adatai */}
          <div className="bg-[#001529] p-8 rounded-[2rem] border border-blue-900/20 shadow-xl">
            <h2 className="text-sm font-black text-blue-500 uppercase tracking-widest mb-6 border-b border-blue-900/30 pb-4">Vásárló Adatai</h2>
            <div className="space-y-4 text-sm">
              <div>
                <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Név</p>
                <p className="font-bold text-white">{order.customerName}</p>
              </div>
              <div>
                <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Email</p>
                <p className="font-bold text-white">{order.customerEmail}</p>
              </div>
              <div>
                <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest mb-1">Telefonszám</p>
                <p className="font-bold text-white">{order.phone || 'Nincs megadva'}</p>
              </div>
            </div>
          </div>

          {/* Szállítási Adatai */}
          <div className="bg-[#001529] p-8 rounded-[2rem] border border-blue-900/20 shadow-xl">
            <h2 className="text-sm font-black text-blue-500 uppercase tracking-widest mb-6 border-b border-blue-900/30 pb-4">Szállítási Adatok</h2>
            <div className="space-y-4 text-sm">
              <div>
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
          <div className="bg-[#001529] p-8 rounded-[2rem] border border-blue-900/20 shadow-xl h-full flex flex-col">
            <div className="flex items-center justify-between border-b border-blue-900/30 pb-4 mb-6">
              <h2 className="text-sm font-black text-blue-500 uppercase tracking-widest">Rendelt Termékek</h2>
              <span className="text-[10px] text-gray-500 font-black uppercase tracking-widest">Dátum: {new Date(order.created_at).toLocaleDateString('hu-HU')}</span>
            </div>
            
            {/* Termékek Listája */}
            <div className="space-y-4 flex-1">
              {order.items && order.items.length > 0 ? (
                order.items.map((item: any, index: number) => (
                  <div key={index} className="flex items-center justify-between p-4 bg-black/20 rounded-xl border border-white/5">
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 bg-black/40 rounded-lg flex items-center justify-center text-xl">📦</div>
                      <div>
                        <p className="text-sm font-bold text-white">Termék</p>
                        <p className="text-[10px] text-gray-500 font-mono mt-1">ID: {item.product_id}</p>
                      </div>
                    </div>
                    <div className="text-right">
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
                <span className="text-lg text-white font-black uppercase tracking-widest">Végösszeg:</span>
                <span className="text-4xl font-black text-blue-400">{order.total} Ft</span>
              </div>
            </div>
            
          </div>
        </div>

      </div>
    </div>
  );
}