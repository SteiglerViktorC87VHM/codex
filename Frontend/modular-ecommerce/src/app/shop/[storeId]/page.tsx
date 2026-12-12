'use client';
import { catalogCardIds } from '@/src/lib/catalog-card-ids';
import { builderImageUrl, builderVideoUrl, componentToBlock, type PageBlock, type StoredComponent } from '@/src/lib/builder-blocks';
import BuilderContent from '@/src/components/BuilderContent';
import { isContentBlock } from '@/src/lib/builder-blocks';
import { builderImagePresentation, managedBlockStyle, managedCanvasHeight, productGridLayout, resolveBlockDevice } from '@/src/lib/builder-layout';
import { contrastingText } from '@/src/lib/contrast';
import { addCartProduct, cartStorageKey, readCart, type CartItem, type CartProduct } from '@/src/lib/cart-storage';
import StoreReviews from '@/src/components/StoreReviews';
import Link from 'next/link';
import CartDrawer from '@/src/components/CartDrawer';
import { API_URL } from "../../../lib/api-base";
import { StorefrontTitle } from "../../../components/StorefrontTitle";
import { useState, useEffect, useSyncExternalStore } from 'react';
import { useParams, useRouter } from 'next/navigation';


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
  blocks: PageBlock[];
  cards?: CatalogCard[];
  isLoaded: boolean;
}

interface CatalogCard extends CartProduct {
  compareAtPrice?: number | string | null;
  createdAt: string;
}

async function loadCatalogCards(storeId: string, blocks: PageBlock[], signal: AbortSignal) {
  const selectedIds = catalogCardIds(blocks);
  const cards: CatalogCard[] = [];
  for (let offset = 0; offset < selectedIds.length; offset += 100) {
    const response = await fetch(`${API_URL}/store/${storeId}/catalog-cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: selectedIds.slice(offset, offset + 100) }),
      signal,
    });
    if (!response.ok) throw new Error('A termékrács nem érhető el.');
    cards.push(...await response.json() as CatalogCard[]);
  }
  return cards.sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)
  );
}

const shopMobile = '(max-width: 767px)';
const shopTablet = '(max-width: 1023px)';
const desktopViewport = () => 'desktop' as const;
function shopViewport() {
  if (window.matchMedia(shopMobile).matches) return 'mobile' as const;
  if (window.matchMedia(shopTablet).matches) return 'tablet' as const;
  return desktopViewport();
}
function watchShopViewport(update: () => void) {
  const queries = [window.matchMedia(shopMobile), window.matchMedia(shopTablet)];
  queries.forEach(query => query.addEventListener('change', update));
  return () => queries.forEach(query => query.removeEventListener('change', update));
}

export default function PublicShopPage() {
  const { storeId } = useParams<{ storeId: string }>();
  return <PublicShop key={storeId} storeId={storeId} />;
}

function PublicShop({ storeId }: { storeId: string }) {
  const viewport = useSyncExternalStore(watchShopViewport, shopViewport, desktopViewport);
  const router = useRouter();
  
  const [storeData, setStoreData] = useState<any>(null);
  const [isLogged, setIsLogged] = useState(false);
  
  const [pages, setPages] = useState<Page[]>([]);
  const [currentPageId, setCurrentPageId] = useState<string | null>(null);
  const [storeLoadError, setStoreLoadError] = useState(false);
  const [failedPageId, setFailedPageId] = useState<string | null>(null);
  const [pageRetry, setPageRetry] = useState(0);

  // --- KOSÁR ÁLLAPOTOK ---
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);

// --- 1. LÉPÉS: BOLT ÉS OLDALAK LISTÁJÁNAK BETÖLTÉSE ---
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setStoreData(null);
    setStoreLoadError(false);
    setPages([]);
    setCurrentPageId(null);

    async function fetchStoreAndPages() {
      try {
        const storeResponse = await fetch(`${API_URL}/store/by-slug/${storeId}?includeProducts=false`, { signal });
        if (!storeResponse.ok) throw new Error('A bolt nem érhető el.');
        const store = await storeResponse.json();
        const pagesResponse = await fetch(`${API_URL}/page/store/${store.id}`, { signal });
        if (!pagesResponse.ok) throw new Error('A bolt oldalai nem érhetők el.');
        const rows = await pagesResponse.json();
        if (signal.aborted) return;
        const mappedPages: Page[] = Array.isArray(rows) ? rows.map(page => ({
          id: page.id,
          name: page.title || page.name || 'Oldal',
          slug: page.slug || 'home',
          isHome: !!page.isHome,
          settings: page.settings || page.content || {},
          blocks: [],
          isLoaded: false,
        })) : [];
        setPages(mappedPages);
        setCurrentPageId((mappedPages.find(page => page.isHome) || mappedPages[0])?.id ?? null);
        setStoreData(store);
      } catch {
        if (!signal.aborted) setStoreLoadError(true);
      }
    }

    void fetchStoreAndPages();
    setIsLogged(!!localStorage.getItem('token'));
    setCart(readCart(localStorage, storeId));
    return () => controller.abort();
  }, [storeId]);

  const activePage = pages.find(page => page.id === currentPageId) ?? pages[0];
  const activePageId = activePage?.id;
  const activePageLoaded = activePage?.isLoaded;
  const catalogStoreId = storeData?.id;

  useEffect(() => {
    if (!catalogStoreId || !activePageId || activePageLoaded) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailedPageId(null);

    async function fetchComponents() {
      try {
        const response = await fetch(`${API_URL}/component/page/${activePageId}`, { signal });
        if (!response.ok) throw new Error('Az oldal tartalma nem érhető el.');
        const rows = await response.json();
        const blocks = (rows as StoredComponent[]).map(componentToBlock);
        const cards = await loadCatalogCards(catalogStoreId, blocks, signal);
        if (signal.aborted) return;
        setPages(previous => previous.map(page =>
          page.id === activePageId ? { ...page, blocks, cards, isLoaded: true } : page
        ));
      } catch {
        if (!signal.aborted) setFailedPageId(activePageId);
      }
    }

    void fetchComponents();
    return () => controller.abort();
  }, [catalogStoreId, activePageId, activePageLoaded, pageRetry]);

  // --- KOSÁR FUNKCIÓK ---
  const addToCart = (product: CartProduct) => {
    const next = addCartProduct(cart, product);
    localStorage.setItem(cartStorageKey(storeId), JSON.stringify(next));
    setCart(next);
    setIsCartOpen(true);
  };

  const removeFromCart = (productId: string) => {
    const next = cart.filter(item => item.product.id !== productId);
    localStorage.setItem(cartStorageKey(storeId), JSON.stringify(next));
    setCart(next);
  };

  const cartItemsCount = cart.reduce((count, item) => count + item.quantity, 0);

  const handleNavClick = (targetPageId?: string | null) => {
    if (targetPageId && pages.some(page => page.id === targetPageId)) {
      setCurrentPageId(targetPageId);
      window.scrollTo({ top: 0 });
    }
  };

  if (storeLoadError) return (
    <main className="grid min-h-screen place-content-center gap-3 bg-[#000b1a] p-4 text-center text-white">
      <p role="alert">A bolt jelenleg nem érhető el.</p>
      <button type="button" className="min-h-11 rounded-lg bg-blue-700 px-4" onClick={() => location.reload()}>Újrapróbálás</button>
    </main>
  );
  if (!storeData) return (
    <div className="min-h-screen bg-[#000b1a] flex flex-col gap-4 items-center justify-center text-blue-500 font-bold italic uppercase animate-pulse">
      <span className="text-4xl">🛍️</span>
      Bolt betöltése...
    </div>
  );

  const config = storeData.config || {};
  const products = activePage?.cards ?? [];
  const accent = config.primaryColor || '#2563eb';
  const accentText = contrastingText(accent);
  
  const secondaryColor = typeof config.secondaryColor === 'string' && globalThis.CSS?.supports('color', config.secondaryColor)
    ? config.secondaryColor : '#001529';
  const logoUrl = builderImageUrl(config.logoUrl);
  const pageBlocks = activePage?.blocks || [];
  const activeBgColor = activePage?.settings?.backgroundColor || config.backgroundColor || '#000b1a';

  // --- LAPOZÓ LOGIKA (PAGINATION) ---
  const pagesPerPage = 5;
  const totalPages = pages.length;
  const currentIndex = pages.findIndex(p => p.id === currentPageId);
  const currentGroup = Math.floor(currentIndex / pagesPerPage);

  const renderBlock = (source: PageBlock, isNested = false) => {
    const block = resolveBlockDevice(source, viewport);
    const imageUrl = builderImageUrl(block.content.url);
    const grid = productGridLayout(block.styles.textAlign);
    const leadingImage = !isNested && pageBlocks[0]?.id === block.id;
    const bgStyle = block.styles?.backgroundColor === 'transparent' ? 'transparent' : block.styles?.backgroundColor;
    const alignClass = block.styles?.textAlign === 'left' ? 'justify-start items-start text-left' : block.styles?.textAlign === 'right' ? 'justify-end items-end text-right' : 'justify-center items-center text-center';
    const automaticText = contrastingText(bgStyle && bgStyle !== 'transparent' ? bgStyle : activeBgColor);
    const textColorStyle = block.styles?.textColor || automaticText;
    const fontFamilyStyle = block.styles?.fontFamily || 'sans-serif';

    const blockStyle: React.CSSProperties = isNested ? {
      backgroundColor: bgStyle, overflow: 'hidden',
      width: block.styles?.width || 'auto', height: block.styles?.height || 'auto', 
      minHeight: '50px', position: block.styles?.position as any || 'relative', 
      left: block.styles?.left, top: block.styles?.top, margin: block.styles?.position === 'absolute' ? '0' : undefined
    } : {
      backgroundColor: bgStyle, overflow: 'hidden', width: block.styles?.width || '100%', maxWidth: '100%',
      height: block.styles?.height || 'auto', minHeight: '100px', position: 'relative', margin: '0'
    };

    return (
      <div key={block.id} data-storefront-block={block.type} style={{ ...blockStyle, ...managedBlockStyle(block), color: automaticText }} className={`${isNested ? 'relative m-1 rounded-xl flex flex-col bg-white/5' : 'relative rounded-[2rem] flex flex-col w-full'}`}>
        {isContentBlock(block.type) && <BuilderContent block={block} store={{ id: storeData.id, slug: storeId }} />}

        {block.type === 'HERO' && (
          <header className={`relative py-12 px-4 sm:px-8 rounded-[2rem] w-full flex flex-col h-full ${alignClass}`}>
            {block.styles?.backgroundColor === 'transparent' && <div className="absolute inset-0" style={{ background: `linear-gradient(to bottom right, ${secondaryColor}, transparent)` }}></div>}
            <div className="absolute top-0 right-0 w-2/3 h-full blur-[120px] rounded-full opacity-20 pointer-events-none" style={{ backgroundColor: accent, color: accentText }}></div>
            <div className="relative z-10 w-full h-full flex flex-col justify-inherit">
              <StorefrontTitle className="break-words text-3xl sm:text-5xl lg:text-7xl font-black mb-6 leading-[1.1] w-full" title={block.content?.title} />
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
          <button type="button" aria-label="Ugrás a bolt kezdőoldalára" className={`p-4 w-full h-full flex ${alignClass}`} onClick={() => setCurrentPageId(pages[0]?.id)}>
             {imageUrl ? <img src={imageUrl} alt="Logo" style={builderImagePresentation(block)} className="h-full w-full object-contain" /> : <h2 className="font-black text-4xl tracking-tighter">{block.content?.text}</h2>}
          </button>
        )}

        {block.type === 'BUTTON' && (
          <div className={`p-6 w-full h-full flex ${alignClass}`}>
            <button onClick={() => handleNavClick(block.content?.targetPageId)} className="px-8 py-4 text-white rounded-xl font-black shadow-lg hover:scale-105 transition w-auto" style={{ backgroundColor: accent, color: accentText }}>
              {block.content?.text}
            </button>
          </div>
        )}

        {block.type === 'NAV' && (
          <nav className={`p-6 w-full flex flex-col md:flex-row gap-6 border-b border-white/5 flex-wrap h-full ${alignClass}`}>
            <div className={`flex flex-wrap gap-3 text-sm font-bold w-full ${alignClass}`}>
               {(block.content?.links || []).map((link: any) => (
                 <button key={link.id} onClick={() => handleNavClick(link.targetPageId)} className="min-h-11 rounded-md px-2 hover:underline">{link.text}</button>
               ))}
            </div>
          </nav>
        )}

        {/* KÉP (IMAGE) KOMPONENS STABIL MEGJELENÍTÉSE */}
        {block.type === 'IMAGE' && (
          <div className={`p-4 w-full min-w-0 flex flex-col gap-3 ${block.styles?.height && block.styles.height !== 'auto' ? 'h-full min-h-0' : ''} ${alignClass}`}>
            {imageUrl ? (
              <img 
                src={imageUrl}
                alt={block.content?.caption || 'Kép'}
                loading={leadingImage ? 'eager' : 'lazy'}
                fetchPriority={leadingImage ? 'high' : undefined}
                decoding={leadingImage ? undefined : 'async'}
                style={builderImagePresentation(block)}
                className={`block max-w-full object-contain rounded-xl ${block.styles?.height && block.styles.height !== 'auto' ? 'w-full min-h-0 flex-1' : 'h-auto w-auto max-h-[60vh]'} ${block.styles?.textAlign === 'center' ? 'mx-auto' : block.styles?.textAlign === 'right' ? 'ml-auto' : ''}`}
              />
            ) : (
              <div className={`w-full ${block.styles?.height && block.styles.height !== 'auto' ? 'flex-1 min-h-0' : 'min-h-[150px]'} bg-white/5 border border-dashed border-white/20 rounded-xl flex items-center justify-center text-gray-500`}>
                Nincs kép feltöltve.
              </div>
            )}
            {block.content?.caption && (
              <p className="text-gray-500 text-sm w-full shrink-0">{block.content.caption}</p>
            )}
          </div>
        )}

        {block.type === 'PRODUCT_GRID' && (
          <div className={grid.container} style={{ fontFamily: fontFamilyStyle }}>
            <h3 className={grid.title}>{block.content?.title}</h3>
            <div className={grid.marker} style={{ backgroundColor: accent, color: accentText }}></div>
            <div className={grid.cards}>
              {!block.content.productIds?.length && <p className={grid.empty}>Nincs megjeleníthető termék.</p>}
              {products.filter(p => block.content?.productIds?.includes(p.id)).map(p => {
                const priceNum = Number(p.price);
                const compareNum =
                  p.compareAtPrice != null && p.compareAtPrice !== ''
                    ? Number(p.compareAtPrice)
                    : null;
                const hasDiscount = compareNum !== null && compareNum > priceNum;
                const thumb = p.imageUrl;

                return (
                  <div key={p.id} className="bg-white/5 border border-white/5 rounded-2xl p-5 flex flex-col h-full text-left group hover:bg-white/10 transition-all">
                    <div className="aspect-[4/5] bg-black/40 rounded-xl mb-4 flex items-center justify-center overflow-hidden relative">
                      {thumb ? (
                        <img src={thumb} alt={p.name} loading="lazy" decoding="async" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                      ) : (
                        <span className="text-5xl opacity-20">📦</span>
                      )}
                    </div>
                    <p className="text-[10px] tracking-[0.2em] uppercase mb-1">ÁLTALÁNOS</p>
                    <h4 className="font-bold text-lg mb-2">{p.name}</h4>
                    <div className="flex items-baseline gap-2 mb-6">
                      <p className="text-xl font-black">{priceNum.toLocaleString('hu-HU')} Ft</p>
                      {hasDiscount && (
                        <p className="text-gray-500 text-xs line-through">{compareNum!.toLocaleString('hu-HU')} Ft</p>
                      )}
                    </div>
                    
                    <div className="mt-auto space-y-2">
                      <button 
                        onClick={() => router.push(`/shop/${storeId}/product/${p.id}`)} 
                        className="w-full py-2 text-sm border border-current rounded-lg hover:bg-white/10 transition font-bold"
                      >
                        Részletek
                      </button>
                      <button 
                        onClick={() => addToCart(p)} 
                        className="w-full py-2 text-sm text-white rounded-lg font-bold shadow-lg hover:scale-105 transition-transform" 
                        style={{ backgroundColor: accent, color: accentText }}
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
        
        {block.type === 'REVIEWS' && <StoreReviews storeId={storeData.id} slug={storeId}
          mode={block.content.reviewMode} products={block.content.productIds}
          selected={block.content.reviewIds} options={block.content.reviewOptions} columns={block.content.columns} heading={block.content.title} />}
        {block.type === 'VIDEO' && <div className="p-4">
          {builderVideoUrl(block.content.url) && <video src={builderVideoUrl(block.content.url)}
            controls playsInline preload="none" className="mx-auto max-h-[60vh] max-w-full"
            aria-label={block.content.caption || 'Videó'} />}
          {block.content.caption && <p className="mt-2 text-center text-sm">{block.content.caption}</p>}
        </div>}

        {block.type === 'EMPTY_BOX' && (
          <div className="relative isolate h-full w-full rounded-[2rem] p-6" style={{ minHeight: managedCanvasHeight(block.children ?? [], viewport) }}>
            {block.children?.map((child: any) => renderBlock(child, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen font-sans flex flex-col transition-colors duration-500" style={{ backgroundColor: activeBgColor }}>
      {/* Vásárlói Fejléc */}
      <div className="bg-black/60 text-white backdrop-blur-md border-b border-white/5 px-3 md:px-12 py-3 flex flex-wrap gap-3 justify-between items-center sticky top-0 z-40 shadow-md">
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
           <button type="button" aria-label={`${storeData.name} kezdőlap`} className="min-h-11 min-w-0 wrap-anywhere text-left" onClick={() => setCurrentPageId(pages[0]?.id)}>
             {logoUrl ? <img src={logoUrl} alt="" className="h-8 object-contain" /> : <span className="text-xl font-black tracking-tighter uppercase">{storeData.name}</span>}
           </button>
        </div>
        
        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          <Link className="rounded-full border border-white/20 px-2.5 py-2 text-[10px] font-bold hover:text-blue-300 sm:px-5"
            href={`/shop/${encodeURIComponent(storeId)}/reviews`}>Értékelések</Link>
          <button 
            onClick={() => isLogged ? router.push('/customer/dashboard') : router.push(`/login?returnTo=/shop/${storeId}`)} 
            className="text-[10px] font-bold text-white hover:text-blue-400 uppercase border border-white/20 bg-white/5 px-2.5 sm:px-5 py-2 rounded-full transition-all"
          >
            {isLogged ? 'Saját Fiókom' : 'Bejelentkezés'}
          </button>

          <button 
            aria-label={`Kosár, ${cartItemsCount} termék`} aria-haspopup="dialog" onClick={() => setIsCartOpen(true)}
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
        {activePageId && failedPageId === activePageId ? (
          <div role="alert" className="rounded-xl bg-slate-900 p-4 text-white">
            Az oldal tartalma nem érhető el. <button type="button" className="min-h-11 underline" onClick={() => setPageRetry(value => value + 1)}>Újrapróbálás</button>
          </div>
        ) : activePageId && !activePageLoaded ? (
          <div role="status" className="py-40 text-center text-blue-500 animate-pulse font-bold">
            <p className="text-xl">Oldal betöltése...</p>
          </div>
        ) : pageBlocks.length === 0 ? (
          <div className="py-40 text-center text-gray-500 border-2 border-dashed border-white/10 rounded-[3rem]">
            <p className="text-xl font-black" style={{ color: contrastingText(activeBgColor) }}>Az oldal jelenleg üres.</p>
          </div>
        ) : (
          <div className="relative isolate flex flex-col gap-8" style={{ minHeight: managedCanvasHeight(pageBlocks, viewport) }}>
            {pageBlocks.map(block => renderBlock(block))}
          </div>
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

      <CartDrawer open={isCartOpen} onClose={() => setIsCartOpen(false)}
        cart={cart} onRemove={removeFromCart} checkoutHref={`/shop/${storeId}/checkout`}
        accent={accent} />
    </div>
  );
}
