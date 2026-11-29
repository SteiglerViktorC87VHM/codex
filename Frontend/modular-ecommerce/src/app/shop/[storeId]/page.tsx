'use client';
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

interface PageSettings {
  backgroundColor?: string;
  seoDescription?: string;
}

interface Page {
  id: string;
  name: string;
  slug: string;
  isHome: boolean;
  settings: PageSettings;
  blocks: any[];
  isLoaded: boolean;
}

export default function PublicShopPage() {
  const { storeId } = useParams();
  const router = useRouter();
  
  const [storeData, setStoreData] = useState<any>(null);
  const [isLogged, setIsLogged] = useState(false);
  
  const [pages, setPages] = useState<Page[]>([]);
  const [currentPageId, setCurrentPageId] = useState<string | null>(null);
  const [isLoadingPage, setIsLoadingPage] = useState(false);

  // --- KOSÁR ÁLLAPOTOK ---
  const [cart, setCart] = useState<any[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);

// --- 1. LÉPÉS: BOLT ÉS OLDALAK LISTÁJÁNAK BETÖLTÉSE ---
  useEffect(() => {
    const fetchStoreAndPages = async () => {
      try {
        // 1. Bolt lekérése SLUG alapján!
        // (A Next.js Router a mappaszerkezet miatt a slug-ot teszi a storeId változóba)
        const storeRes = await fetch(`${API_URL}/store/by-slug/${storeId}`);
        
        if (storeRes.ok) {
          const sData = await storeRes.json();
          setStoreData(sData);

          // 2. Csak most, hogy megvan a tényleges (UUID) store.id, kérjük le a hozzá tartozó oldalakat!
          const pagesRes = await fetch(`${API_URL}/page/store/${sData.id}`);
          
          if (pagesRes.ok) {
            const dbPages = await pagesRes.json();
            if (Array.isArray(dbPages) && dbPages.length > 0) {
              const mappedPages: Page[] = dbPages.map((p: any) => ({
                id: p.id,
                name: p.title || p.name || 'Oldal',
                slug: p.slug || 'home',
                isHome: !!p.isHome,
                settings: p.settings || p.content || {},
                blocks: [],
                isLoaded: false,
              }));
              
              setPages(mappedPages);
              const homePage = mappedPages.find(p => p.isHome) || mappedPages[0];
              setCurrentPageId(homePage.id);
            }
          }
        } else {
            console.error("Nem található ilyen bolt ezzel a linkkel (slug):", storeId);
        }
      } catch (err) {
        console.error("Hiba a bolt betöltésekor", err);
      }
    };

    fetchStoreAndPages();
    setIsLogged(!!localStorage.getItem('token'));

    // Kosár betöltésekor is érdemes megfontolni, hogy itt is a slug van
    const savedCart = localStorage.getItem(`cart_${storeId}`);
    if (savedCart) setCart(JSON.parse(savedCart));
  }, [storeId]);

  // --- 2. LÉPÉS: AKTÍV OLDAL KOMPONENSEINEK LUSTA BETÖLTÉSE ---
  useEffect(() => {
    if (!currentPageId) return;

    const activePage = pages.find(p => p.id === currentPageId);
    if (!activePage || activePage.isLoaded) return;

    const fetchComponents = async () => {
      try {
        setIsLoadingPage(true);
        const res = await fetch(`${API_URL}/component/page/${currentPageId}`);
        if (res.ok) {
          const dbComponents = await res.json();
          
          const mappedBlocks = dbComponents.map((comp: any) => ({
            id: comp.id,
            type: comp.type,
            content: comp.config?.content || {},
            styles: comp.config?.styles || {},
            children: comp.config?.children || (comp.type === 'EMPTY_BOX' ? [] : undefined),
          }));

          setPages(prevPages => prevPages.map(p => 
            p.id === currentPageId 
              ? { ...p, blocks: mappedBlocks, isLoaded: true } 
              : p
          ));
        }
      } catch (err) {
        console.error("Hiba a komponensek betöltésekor", err);
      } finally {
        setIsLoadingPage(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };

    fetchComponents();
  }, [currentPageId, pages]);

  // --- KOSÁR FUNKCIÓK ---
  const addToCart = (product: any) => {
    setCart(prevCart => {
      const existing = prevCart.find(item => item.product.id === product.id);
      let newCart;
      if (existing) {
        newCart = prevCart.map(item => item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      } else {
        newCart = [...prevCart, { product, quantity: 1 }];
      }
      localStorage.setItem(`cart_${storeId}`, JSON.stringify(newCart));
      return newCart;
    });
    setIsCartOpen(true);
  };

  const removeFromCart = (productId: string) => {
    setCart(prevCart => {
      const newCart = prevCart.filter(item => item.product.id !== productId);
      localStorage.setItem(`cart_${storeId}`, JSON.stringify(newCart));
      return newCart;
    });
  };

  const cartTotal = cart.reduce((total, item) => total + (Number(item.product.price) * item.quantity), 0);
  const cartItemsCount = cart.reduce((count, item) => count + item.quantity, 0);

  const handleNavClick = (targetPageId: string | null) => {
    if (targetPageId) {
      setCurrentPageId(targetPageId);
    }
  };

  if (!storeData || pages.length === 0) return (
    <div className="min-h-screen bg-[#000b1a] flex flex-col gap-4 items-center justify-center text-blue-500 font-bold italic uppercase animate-pulse">
      <span className="text-4xl">🛍️</span>
      Bolt betöltése...
    </div>
  );

  const config = storeData.config || {};
  const products = storeData.products || [];
  
  const currentPage = pages.find(p => p.id === currentPageId) || pages[0];
  const pageBlocks = currentPage.blocks || [];
  const activeBgColor = currentPage.settings?.backgroundColor || config.backgroundColor || '#000b1a';

  // --- LAPOZÓ LOGIKA (PAGINATION) ---
  const pagesPerPage = 5;
  const totalPages = pages.length;
  const currentIndex = pages.findIndex(p => p.id === currentPageId);
  const currentGroup = Math.floor(currentIndex / pagesPerPage);

  const renderBlock = (block: any, isNested = false) => {
    if (!block) return null;
    const bgStyle = block.styles?.backgroundColor === 'transparent' ? 'transparent' : block.styles?.backgroundColor;
    const alignClass = block.styles?.textAlign === 'left' ? 'justify-start items-start text-left' : block.styles?.textAlign === 'right' ? 'justify-end items-end text-right' : 'justify-center items-center text-center';
    const textColorStyle = block.styles?.textColor || '#d1d5db';
    const fontFamilyStyle = block.styles?.fontFamily || 'sans-serif';

    const blockStyle: React.CSSProperties = isNested ? {
      backgroundColor: bgStyle, overflow: 'hidden',
      width: block.styles?.width || 'auto', height: block.styles?.height || 'auto', 
      minHeight: '50px', position: block.styles?.position as any || 'relative', 
      left: block.styles?.left, top: block.styles?.top, margin: block.styles?.position === 'absolute' ? '0' : undefined
    } : {
      backgroundColor: bgStyle, overflow: 'hidden', width: '100%', maxWidth: '100%',
      height: block.styles?.height || 'auto', minHeight: '100px', position: 'relative', margin: '0'
    };

    return (
      <div key={block.id} style={blockStyle} className={`${isNested ? 'relative m-1 rounded-xl flex flex-col bg-white/5' : 'relative rounded-[2rem] flex flex-col w-full'}`}>
        {block.type === 'HERO' && (
          <header className={`relative py-24 px-12 rounded-[2rem] w-full flex flex-col h-full ${alignClass}`}>
            {block.styles?.backgroundColor === 'transparent' && <div className="absolute inset-0" style={{ background: `linear-gradient(to bottom right, ${config.secondaryColor || '#001529'}, transparent)` }}></div>}
            <div className="absolute top-0 right-0 w-2/3 h-full blur-[120px] rounded-full opacity-20 pointer-events-none" style={{ backgroundColor: config.primaryColor || '#3b82f6' }}></div>
            <div className="relative z-10 w-full h-full flex flex-col justify-inherit">
              <h1 className="text-5xl lg:text-7xl font-black mb-6 leading-[1.1] w-full text-white" dangerouslySetInnerHTML={{ __html: (block.content?.title || '').replace(/\n/g, '<br/>') }}></h1>
              <p className="text-xl whitespace-pre-wrap w-full" style={{ color: textColorStyle, fontFamily: fontFamilyStyle }}>{block.content?.subtitle}</p>
            </div>
          </header>
        )}

        {block.type === 'TEXT' && (
          <div className={`p-8 w-full flex flex-col h-full ${alignClass}`}>
            <p className="text-lg whitespace-pre-wrap w-full" style={{ fontWeight: block.styles?.fontWeight, fontStyle: block.styles?.fontStyle, color: textColorStyle, fontFamily: fontFamilyStyle }}>{block.content?.text}</p>
          </div>
        )}

        {block.type === 'LOGO' && (
          <div className={`p-4 w-full h-full flex cursor-pointer ${alignClass}`} onClick={() => setCurrentPageId(pages[0]?.id)}>
             {block.content?.url ? <img src={block.content.url} alt="Logo" className="h-full w-full object-contain" /> : <h2 className="font-black text-4xl tracking-tighter text-white">{block.content?.text}</h2>}
          </div>
        )}

        {block.type === 'BUTTON' && (
          <div className={`p-6 w-full h-full flex ${alignClass}`}>
            <button onClick={() => handleNavClick(block.content?.targetPageId)} className="px-8 py-4 text-white rounded-xl font-black shadow-lg hover:scale-105 transition w-auto" style={{ backgroundColor: config.primaryColor }}>
              {block.content?.text}
            </button>
          </div>
        )}

        {block.type === 'NAV' && (
          <nav className={`p-6 w-full flex flex-col md:flex-row gap-6 border-b border-white/5 flex-wrap h-full ${alignClass}`}>
            <div className={`flex gap-8 text-sm font-bold text-gray-400 w-full ${alignClass}`}>
               {(block.content?.links || []).map((link: any) => (
                 <button key={link.id} onClick={() => handleNavClick(link.targetPageId)} className="hover:text-white transition cursor-pointer">{link.text}</button>
               ))}
            </div>
          </nav>
        )}

        {/* KÉP (IMAGE) KOMPONENS STABIL MEGJELENÍTÉSE */}
        {block.type === 'IMAGE' && (
          <div className={`p-4 w-full h-full min-h-[200px] flex flex-col ${alignClass}`}>
            {block.content?.url ? (
              <img 
                src={block.content.url} 
                alt={block.content?.caption || 'Kép'} 
                className={`w-full flex-1 min-h-[150px] object-cover rounded-xl mb-3 ${block.styles?.textAlign === 'center' ? 'mx-auto' : block.styles?.textAlign === 'right' ? 'ml-auto' : ''}`} 
              />
            ) : (
              <div className="w-full min-h-[200px] h-full bg-white/5 border border-dashed border-white/20 rounded-xl flex items-center justify-center text-gray-500">
                Nincs kép feltöltve.
              </div>
            )}
            {block.content?.caption && (
              <p className="text-gray-500 text-sm w-full shrink-0">{block.content.caption}</p>
            )}
          </div>
        )}

        {block.type === 'PRODUCT_GRID' && (
          <div className={`p-8 w-full h-full ${alignClass}`}>
            <h3 className="text-4xl font-black mb-2 w-full text-white">{block.content?.title}</h3>
            <div className={`h-1.5 w-16 mb-8 rounded-full ${block.styles?.textAlign === 'center' ? 'mx-auto' : block.styles?.textAlign === 'right' ? 'ml-auto' : ''}`} style={{ backgroundColor: config.primaryColor }}></div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 w-full">
              {products.filter((p: any) => block.content?.productIds?.includes(p.id)).map((p: any) => {
                const priceNum = Number(p.price);
                const compareNum =
                  p.compareAtPrice !== null && p.compareAtPrice !== undefined && p.compareAtPrice !== ''
                    ? Number(p.compareAtPrice)
                    : null;
                const hasDiscount = compareNum !== null && compareNum > priceNum;
                const categoryLabel =
                  typeof p.category === 'object' ? p.category?.name : p.category;
                const thumb = p.imageUrl || p.images?.[0];

                return (
                  <div key={p.id} className="bg-white/5 border border-white/5 rounded-2xl p-5 flex flex-col h-full text-left group hover:bg-white/10 transition-all">
                    <div className="aspect-[4/5] bg-black/40 rounded-xl mb-4 flex items-center justify-center overflow-hidden relative">
                      {thumb ? (
                        <img src={thumb} alt={p.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                      ) : (
                        <span className="text-5xl opacity-20">📦</span>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-400 tracking-[0.2em] uppercase mb-1">{categoryLabel || 'ÁLTALÁNOS'}</p>
                    <h4 className="font-bold text-lg mb-2 text-white">{p.name}</h4>
                    <div className="flex items-baseline gap-2 mb-6">
                      <p className="text-white text-xl font-black">{priceNum.toLocaleString('hu-HU')} Ft</p>
                      {hasDiscount && (
                        <p className="text-gray-500 text-xs line-through">{compareNum!.toLocaleString('hu-HU')} Ft</p>
                      )}
                    </div>
                    
                    <div className="mt-auto space-y-2">
                      <button 
                        onClick={() => router.push(`/shop/${storeId}/product/${p.id}`)} 
                        className="w-full py-2 text-sm text-gray-300 bg-white/5 border border-white/10 rounded-lg hover:bg-white/10 transition font-bold"
                      >
                        Részletek
                      </button>
                      <button 
                        onClick={() => addToCart(p)} 
                        className="w-full py-2 text-sm text-white rounded-lg font-bold shadow-lg hover:scale-105 transition-transform" 
                        style={{ backgroundColor: config.primaryColor || '#3b82f6' }}
                      >
                        Kosárba
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        
        {block.type === 'EMPTY_BOX' && (
          <div className="w-full h-full p-6 rounded-[2rem] relative">
            {block.children?.map((child: any) => renderBlock(child, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen font-sans flex flex-col transition-colors duration-500" style={{ backgroundColor: activeBgColor }}>
      {/* Vásárlói Fejléc */}
      <div className="bg-black/60 text-white backdrop-blur-md border-b border-white/5 px-6 md:px-12 py-4 flex justify-between items-center sticky top-0 z-40 shadow-md">
        <div className="flex items-center gap-4">
           <div className="cursor-pointer" onClick={() => setCurrentPageId(pages[0]?.id)}>
             {config.logoUrl ? <img src={config.logoUrl} className="h-8 object-contain" /> : <span className="text-xl font-black tracking-tighter uppercase">{storeData.name}</span>}
           </div>
        </div>
        
        <div className="flex items-center gap-4">
          <button 
            onClick={() => isLogged ? router.push('/customer/dashboard') : router.push(`/login?returnTo=/shop/${storeId}`)} 
            className="text-[10px] font-bold text-white hover:text-blue-400 uppercase border border-white/20 bg-white/5 px-5 py-2 rounded-full transition-all"
          >
            {isLogged ? 'Saját Fiókom' : 'Bejelentkezés'}
          </button>

          <button 
            onClick={() => setIsCartOpen(true)}
            className="relative p-2 bg-white/10 hover:bg-white/20 rounded-full transition-all flex items-center justify-center border border-white/10"
          >
            <span className="text-xl">🛒</span>
            {cartItemsCount > 0 && (
              <span className="absolute -top-1 -right-1 bg-blue-500 text-white text-[10px] font-black w-5 h-5 flex items-center justify-center rounded-full shadow-lg shadow-blue-500/50">
                {cartItemsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <main className="flex-1 p-6 md:p-10 max-w-7xl mx-auto w-full flex flex-col gap-8 pb-10">
        {isLoadingPage ? (
          <div className="py-40 text-center text-blue-500 animate-pulse font-bold">
            <p className="text-xl">Oldal betöltése...</p>
          </div>
        ) : pageBlocks.length === 0 ? (
          <div className="py-40 text-center text-gray-500 border-2 border-dashed border-white/10 rounded-[3rem]">
            <p className="text-xl font-black text-white">Az oldal jelenleg üres.</p>
          </div>
        ) : (
          pageBlocks.map((block: any) => renderBlock(block, false))
        )}
      </main>

      {/* --- ALSÓ LAPOZÓ SÁV --- */}
      {totalPages > 1 && (
        <div className="w-full bg-[#001529]/80 backdrop-blur-md border-t border-white/10 py-6 mt-auto">
          <div className="max-w-7xl mx-auto px-6 flex justify-center items-center gap-2">
            
            <button 
              disabled={currentIndex === 0}
              onClick={() => setCurrentPageId(pages[currentIndex - 1]?.id)}
              className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white disabled:opacity-30 disabled:cursor-not-allowed hover:bg-white/10 transition"
            >
              ←
            </button>

            {pages
              .slice(currentGroup * pagesPerPage, (currentGroup * pagesPerPage) + pagesPerPage)
              .map((p: any, idx: number) => {
                const actualIndex = (currentGroup * pagesPerPage) + idx;
                const isActive = currentPageId === p.id;
                
                return (
                  <button 
                    key={p.id}
                    onClick={() => setCurrentPageId(p.id)}
                    className={`w-10 h-10 rounded-xl text-sm font-black transition-all ${
                      isActive 
                        ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30 scale-110' 
                        : 'bg-white/5 text-gray-400 hover:bg-white/10 border border-white/5'
                    }`}
                  >
                    {actualIndex + 1}
                  </button>
                );
              })
            }

            {totalPages > (currentGroup * pagesPerPage) + pagesPerPage && (
               <span className="text-gray-500 font-bold px-2">...</span>
            )}

            <button 
              disabled={currentIndex === totalPages - 1}
              onClick={() => setCurrentPageId(pages[currentIndex + 1]?.id)}
              className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white disabled:opacity-30 disabled:cursor-not-allowed hover:bg-white/10 transition"
            >
              →
            </button>
          </div>
        </div>
      )}

      {/* --- BEÚSZÓ KOSÁR OLDALSÁV (SIDEBAR) --- */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setIsCartOpen(false)}></div>
          
          <div className="relative w-full max-w-md bg-[#001529] h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-300 border-l border-blue-900/30">
            <div className="p-6 border-b border-white/10 flex justify-between items-center bg-[#000b1a]">
              <h2 className="text-2xl font-black text-white uppercase italic">🛒 Kosarad</h2>
              <button onClick={() => setIsCartOpen(false)} className="text-gray-500 hover:text-white text-xl">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
              {cart.length === 0 ? (
                <div className="text-center text-gray-500 mt-20">
                  <span className="text-6xl mb-4 block opacity-30">🛍️</span>
                  <p className="font-bold uppercase tracking-widest text-[10px]">A kosarad jelenleg üres.</p>
                </div>
              ) : (
                cart.map((item, index) => (
                  <div key={index} className="flex gap-4 bg-white/5 p-4 rounded-2xl border border-white/5 relative group">
                    <div className="w-16 h-16 bg-black/40 rounded-xl overflow-hidden flex-shrink-0 flex items-center justify-center">
                      {item.product.imageUrl ? (
                        <img src={item.product.imageUrl} alt={item.product.name} className="w-full h-full object-cover" />
                      ) : (
                        <span className="text-xl opacity-20">📦</span>
                      )}
                    </div>
                    <div className="flex-1">
                      <h4 className="text-white font-bold text-sm leading-tight pr-6">{item.product.name}</h4>
                      <p className="text-blue-400 font-black text-xs mt-1">{Number(item.product.price).toLocaleString('hu-HU')} Ft</p>
                      <p className="text-gray-500 text-[10px] uppercase font-bold mt-2">Mennyiség: {item.quantity} db</p>
                    </div>
                    <button 
                      onClick={() => removeFromCart(item.product.id)}
                      className="absolute top-4 right-4 text-gray-600 hover:text-red-500 transition opacity-0 group-hover:opacity-100"
                    >🗑️</button>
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
                  onClick={() => router.push(`/shop/${storeId}/checkout`)}
                  className="w-full py-4 text-white rounded-xl font-black uppercase tracking-widest shadow-lg shadow-blue-600/20 hover:scale-[1.02] transition-transform"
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
