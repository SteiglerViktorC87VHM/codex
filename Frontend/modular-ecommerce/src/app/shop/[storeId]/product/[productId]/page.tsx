'use client';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export default function ProductDetailsPage() {
  const { storeId, productId } = useParams();
  const router = useRouter();

  const storeParam = Array.isArray(storeId) ? storeId[0] : storeId;
  const prodParam = Array.isArray(productId) ? productId[0] : productId;

  const [storeData, setStoreData] = useState<any>(null);
  const [product, setProduct] = useState<any>(null);
  const [activeImage, setActiveImage] = useState<string>('');
  const [notFound, setNotFound] = useState(false);

  const [cart, setCart] = useState<any[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);

  useEffect(() => {
    if (!storeParam || !prodParam) return;

    let cancelled = false;

    const loadData = async () => {
      try {
        // 1. Bolt adatainak betöltése slug alapján, fallbackként ID alapján
        let sData: any = null;
        const bySlugRes = await fetch(`${API_URL}/store/by-slug/${storeParam}`);
        if (bySlugRes.ok) {
          sData = await bySlugRes.json();
        } else {
          const byIdRes = await fetch(`${API_URL}/store/${storeParam}`);
          if (byIdRes.ok) {
            sData = await byIdRes.json();
          }
        }

        if (!cancelled && sData) {
          setStoreData(sData);
        }

        // 2. Termék betöltése közvetlenül /product/:id-ről, fallbackként a bolt termékei közül
        let foundProduct: any = null;
        const prodRes = await fetch(`${API_URL}/product/${prodParam}`);
        if (prodRes.ok) {
          foundProduct = await prodRes.json();
        } else if (sData?.products && Array.isArray(sData.products)) {
          foundProduct = sData.products.find((p: any) => p.id === prodParam) || null;
        }

        if (!cancelled) {
          if (foundProduct) {
            setProduct(foundProduct);
            setActiveImage(foundProduct.imageUrl || foundProduct.images?.[0] || '');
          } else {
            setNotFound(true);
          }
        }
      } catch (err) {
        console.error('Hiba a termék részleteinek betöltésekor:', err);
        if (!cancelled) setNotFound(true);
      }
    };

    loadData();

    const savedCart = localStorage.getItem(`cart_${storeParam}`);
    if (savedCart) {
      try {
        setCart(JSON.parse(savedCart));
      } catch {}
    }

    return () => {
      cancelled = true;
    };
  }, [storeParam, prodParam]);

  const addToCart = () => {
    if (!product || Number(product.stock) <= 0) return;
    setCart((prevCart) => {
      const existing = prevCart.find((item) => item.product.id === product.id);
      let newCart;
      if (existing) {
        newCart = prevCart.map((item) =>
          item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item,
        );
      } else {
        newCart = [...prevCart, { product, quantity: 1 }];
      }
      localStorage.setItem(`cart_${storeParam}`, JSON.stringify(newCart));
      return newCart;
    });
    setIsCartOpen(true);
  };

  const removeFromCart = (pId: string) => {
    setCart((prevCart) => {
      const newCart = prevCart.filter((item) => item.product.id !== pId);
      localStorage.setItem(`cart_${storeParam}`, JSON.stringify(newCart));
      return newCart;
    });
  };

  if (notFound) {
    return (
      <div className="min-h-screen bg-[#000b1a] flex flex-col gap-4 items-center justify-center text-white p-6">
        <p className="text-xl font-black uppercase">A termék nem található.</p>
        <button
          onClick={() => router.push(`/shop/${storeParam}`)}
          className="px-6 py-3 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-black uppercase tracking-widest"
        >
          Vissza a boltba
        </button>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen bg-[#000b1a] flex items-center justify-center text-blue-500 font-bold uppercase animate-pulse">
        Termék betöltése...
      </div>
    );
  }

  const config = storeData?.config || {};
  const cartItemsCount = cart.reduce((count, item) => count + item.quantity, 0);
  const cartTotal = cart.reduce((total, item) => total + Number(item.product.price) * item.quantity, 0);

  const allImages: string[] = Array.from(
    new Set([product.imageUrl, ...(Array.isArray(product.images) ? product.images : [])].filter(Boolean)),
  );

  const priceNum = Number(product.price);
  const compareNum =
    product.compareAtPrice !== null && product.compareAtPrice !== undefined && product.compareAtPrice !== ''
      ? Number(product.compareAtPrice)
      : null;
  const hasDiscount = compareNum !== null && compareNum > priceNum;
  const discountPercent = hasDiscount ? Math.round(((compareNum - priceNum) / compareNum) * 100) : 0;

  const categoryLabel =
    typeof product.category === 'object' ? product.category?.name : product.category;
  const specEntries = Object.entries(product.specifications || {}).filter(
    ([k, v]) => k.trim() !== '' && v !== undefined && v !== null && String(v).trim() !== '',
  );

  return (
    <div
      className="min-h-screen font-sans flex flex-col"
      style={{ backgroundColor: config.backgroundColor || '#000b1a' }}
    >
      {/* FEJLÉC KOSÁRRAL */}
      <div className="bg-black/60 text-white backdrop-blur-md border-b border-white/5 px-6 md:px-12 py-4 flex justify-between items-center sticky top-0 z-40 shadow-md">
        <div
          className="flex items-center gap-4 cursor-pointer hover:opacity-80 transition"
          onClick={() => router.push(`/shop/${storeParam}`)}
        >
          <span className="text-xl">←</span>
          <span className="text-sm font-bold tracking-widest uppercase">Vissza a boltba</span>
        </div>

        <button
          onClick={() => setIsCartOpen(true)}
          className="relative p-2 bg-white/10 hover:bg-white/20 rounded-full transition-all border border-white/10"
        >
          <span className="text-xl">🛒</span>
          {cartItemsCount > 0 && (
            <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[10px] font-black w-5 h-5 flex items-center justify-center rounded-full shadow-lg shadow-blue-500/50">
              {cartItemsCount}
            </span>
          )}
        </button>
      </div>

      {/* TERMÉK RÉSZLETEK */}
      <main className="flex-1 max-w-6xl mx-auto w-full p-6 md:p-12 space-y-10">
        <div className="bg-[#001529] rounded-[3rem] p-8 md:p-12 border border-blue-900/20 shadow-2xl flex flex-col md:flex-row gap-12">
          {/* Képgaléria oldala */}
          <div className="w-full md:w-1/2 space-y-4">
            <div className="relative aspect-square bg-black/40 rounded-[2rem] flex items-center justify-center border border-white/5 overflow-hidden">
              {hasDiscount && (
                <span className="absolute top-4 left-4 z-10 bg-red-600 text-white text-xs font-black px-3 py-1.5 rounded-full shadow-lg">
                  -{discountPercent}%
                </span>
              )}
              {activeImage ? (
                <img
                  src={activeImage}
                  alt={product.name}
                  className="w-full h-full object-cover hover:scale-105 transition-transform duration-700"
                />
              ) : (
                <span className="text-9xl opacity-20">📦</span>
              )}
            </div>

            {allImages.length > 1 && (
              <div className="flex gap-3 overflow-x-auto pb-1">
                {allImages.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveImage(imgUrl)}
                    className={`w-20 h-20 rounded-xl overflow-hidden border-2 shrink-0 transition ${
                      activeImage === imgUrl
                        ? 'border-blue-500 scale-105'
                        : 'border-white/10 opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Adatok oldala */}
          <div className="w-full md:w-1/2 flex flex-col justify-center">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <span className="text-[12px] text-blue-400 font-black tracking-[0.25em] uppercase">
                {categoryLabel || 'Általános'}
              </span>
              {product.brand && (
                <span className="text-xs text-gray-400 font-bold uppercase px-2.5 py-0.5 bg-white/5 rounded-full">
                  {product.brand}
                </span>
              )}
            </div>

            <h1 className="text-3xl md:text-5xl font-black text-white mb-4 leading-tight">{product.name}</h1>

            {product.shortDescription && (
              <p className="text-gray-300 text-base mb-5">{product.shortDescription}</p>
            )}

            {/* Ár & Készlet */}
            <div className="flex items-baseline gap-4 mb-4">
              <p className="text-3xl font-black text-white">{priceNum.toLocaleString('hu-HU')} Ft</p>
              {hasDiscount && (
                <p className="text-lg font-bold text-gray-500 line-through">
                  {compareNum!.toLocaleString('hu-HU')} Ft
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 mb-8 pb-6 border-b border-white/10 text-xs font-bold">
              {Number(product.stock) > 5 ? (
                <span className="text-green-400 bg-green-500/10 border border-green-500/20 px-3 py-1 rounded-full">
                  ● Raktáron ({Number(product.stock)} db)
                </span>
              ) : Number(product.stock) > 0 ? (
                <span className="text-amber-400 bg-amber-500/10 border border-amber-500/20 px-3 py-1 rounded-full">
                  ● Utolsó {Number(product.stock)} darab!
                </span>
              ) : (
                <span className="text-red-400 bg-red-500/10 border border-red-500/20 px-3 py-1 rounded-full">
                  ● Elfogyott
                </span>
              )}
              {product.sku && <span className="text-gray-500 font-mono">SKU: {product.sku}</span>}
              {product.weight !== null && product.weight !== undefined && product.weight !== '' && (
                <span className="text-gray-500">Súly: {product.weight} kg</span>
              )}
            </div>

            <div className="text-gray-400 text-base leading-relaxed mb-8 whitespace-pre-wrap">
              {product.description || 'Ennek a terméknek még nincs részletes leírása.'}
            </div>

            <button
              onClick={addToCart}
              disabled={Number(product.stock) <= 0}
              className="w-full py-5 text-white rounded-2xl font-black text-lg shadow-xl shadow-blue-600/20 hover:scale-[1.02] disabled:opacity-40 disabled:hover:scale-100 transition-transform flex justify-center items-center gap-4 uppercase tracking-widest"
              style={{ backgroundColor: config.primaryColor || '#3b82f6' }}
            >
              <span>{Number(product.stock) > 0 ? 'Kosárba rakom' : 'Jelenleg nem elérhető'}</span> 🛒
            </button>
          </div>
        </div>

        {/* SPECIFIKÁCIÓK TÁBLÁZAT */}
        {specEntries.length > 0 && (
          <div className="bg-[#001529] rounded-3xl p-8 border border-blue-900/20 shadow-xl">
            <h2 className="text-lg font-black uppercase tracking-widest text-blue-400 mb-6">
              Termék specifikációk
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {specEntries.map(([key, value]) => (
                <div
                  key={key}
                  className="flex justify-between p-4 bg-[#000b1a] rounded-xl border border-white/5 text-sm"
                >
                  <span className="text-gray-400 font-bold">{key}</span>
                  <span className="text-white font-semibold">{String(value)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* BEÚSZÓ KOSÁR OLDALSÁV */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setIsCartOpen(false)}
          ></div>
          <div className="relative w-full max-w-md bg-[#001529] h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-300 border-l border-blue-900/30">
            <div className="p-6 border-b border-white/10 flex justify-between items-center bg-[#000b1a]">
              <h2 className="text-2xl font-black text-white uppercase italic">🛒 Kosarad</h2>
              <button onClick={() => setIsCartOpen(false)} className="text-gray-500 hover:text-white text-xl">
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
              {cart.length === 0 ? (
                <div className="text-center text-gray-500 mt-20">
                  <span className="text-6xl mb-4 block opacity-30">🛍️</span>
                  <p className="font-bold uppercase tracking-widest text-[10px]">A kosarad jelenleg üres.</p>
                </div>
              ) : (
                cart.map((item, index) => (
                  <div
                    key={index}
                    className="flex gap-4 bg-white/5 p-4 rounded-2xl border border-white/5 relative group"
                  >
                    <div className="w-16 h-16 bg-black/40 rounded-xl overflow-hidden flex-shrink-0 flex items-center justify-center">
                      {item.product.imageUrl ? (
                        <img src={item.product.imageUrl} alt={item.product.name} className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-xl opacity-20">📦</span>
                      )}
                    </div>
                    <div className="flex-1">
                      <h4 className="text-white font-bold text-sm leading-tight pr-6">{item.product.name}</h4>
                      <p className="text-blue-400 font-black text-xs mt-1">
                        {Number(item.product.price).toLocaleString('hu-HU')} Ft
                      </p>
                      <p className="text-gray-500 text-[10px] uppercase font-bold mt-2">
                        Mennyiség: {item.quantity} db
                      </p>
                    </div>
                    <button
                      onClick={() => removeFromCart(item.product.id)}
                      className="absolute top-4 right-4 text-gray-600 hover:text-red-500 transition opacity-0 group-hover:opacity-100"
                    >
                      🗑️
                    </button>
                  </div>
                ))
              )}
            </div>
            {cart.length > 0 && (
              <div className="p-6 bg-[#000b1a] border-t border-white/10">
                <div className="flex justify-between items-center mb-6">
                  <span className="text-gray-400 font-bold text-sm uppercase">Összesen:</span>
                  <span className="text-2xl font-black text-white">{cartTotal.toLocaleString('hu-HU')} Ft</span>
                </div>
                <button
                  onClick={() => router.push(`/shop/${storeParam}/checkout`)}
                  className="w-full py-4 text-white rounded-xl font-black uppercase tracking-widest shadow-lg"
                  style={{ backgroundColor: config.primaryColor || '#3b82f6' }}
                >
                  Tovább a pénztárhoz →
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
