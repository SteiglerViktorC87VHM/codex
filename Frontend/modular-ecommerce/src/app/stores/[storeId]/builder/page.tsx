'use client';
import { contrastingText } from "@/src/lib/contrast";
import { API_URL } from "../../../../lib/api-base";
import { StorefrontTitle } from "../../../../components/StorefrontTitle";
import React, { useState, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import ForbiddenAccess from '../../../../components/ForbiddenAccess';


interface StoreConfig {
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  logoUrl: string;
}

interface PageSettings {
  backgroundColor?: string;
  seoDescription?: string;
}

const blockLabels = { HERO: 'Főcím', PRODUCT_GRID: 'Termékrács', TEXT: 'Szöveg', NAV: 'Menü', IMAGE: 'Kép', BUTTON: 'Gomb', VIDEO: 'Videó', REVIEWS: 'Értékelések', LOGO: 'Logó', EMPTY_BOX: 'Doboz' };

type BlockType = 'HERO' | 'PRODUCT_GRID' | 'TEXT' | 'NAV' | 'IMAGE' | 'BUTTON' | 'VIDEO' | 'REVIEWS' | 'LOGO' | 'EMPTY_BOX';

interface PageBlock {
  id: string;
  type: BlockType;
  content: Record<string, any>; 
  styles: Record<string, any>;
  children?: PageBlock[]; 
}

interface Page {
  id: string;
  name: string;
  slug: string;
  isHome: boolean;
  settings: PageSettings;
  blocks: PageBlock[];
  isLoaded?: boolean; // Jelzi, hogy letöltöttük-e már a laphoz tartozó komponenseket
}

interface Product {
  id: string;
  name: string;
  price: number;
  compareAtPrice?: number | null;
  imageUrl?: string | null;
  images?: string[];
  brand?: string | null;
  sku?: string | null;
  category?: string | { name?: string };
}

export default function StoreBuilderPage() {
  const params = useParams();
  const currentStoreId = params.storeId as string;
  return <StoreBuilderPageContent key={`${currentStoreId}`} currentStoreId={currentStoreId} />;
}

function StoreBuilderPageContent({ currentStoreId }: { currentStoreId: string }) {

  const [activeTab, setActiveTab] = useState<'blocks' | 'navigation' | 'settings'>('blocks');
  const [storeId, setStoreId] = useState<string | null>(currentStoreId);
  const [storeSlug, setStoreSlug] = useState<string | null>(null);

  const [config, setConfig] = useState<StoreConfig>({
    primaryColor: '#3b82f6',
    secondaryColor: '#001529',
    backgroundColor: '#000b1a',
    logoUrl: '',
  });
  
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const fetchBuilder = async (url: string, options: RequestInit = {}) => {
    const response = await fetch(url, { ...options, cache: 'no-store' });
    if (response.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
      throw new Error('Bejelentkezés szükséges.');
    }
    if (response.status === 403) {
      setIsForbidden(true);
      throw Object.assign(new Error('Nincs megfelelő jogosultságod.'), { status: 403 });
    }
    return response;
  };
  const [pageLoadError, setPageLoadError] = useState<string | null>(null);
  const [pageRetry, setPageRetry] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [containerTarget, setContainerTarget] = useState<string | null>(null);
  const blockSequence = useRef(0);
  const canvas = useRef<HTMLDivElement>(null);
  const settingsPanel = useRef<HTMLDivElement>(null);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [hoveredBoxId, setHoveredBoxId] = useState<string | null>(null);
  const saving = useRef(false);
  const focusBlockSettings = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [toastState, setToastState] = useState<{msg: string, type: 'success' | 'error'} | null>(null);

  const [pages, setPages] = useState<Page[]>([]);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  
  const currentPage = pages[currentPageIndex];
  const pageBlocks = currentPage?.blocks || [];
  const activePageId = currentPage?.id;
  const activePageLoaded = currentPage?.isLoaded;
  const isPageLoading = Boolean(activePageId && !activePageLoaded);

  const [isHoveringCanvas, setIsHoveringCanvas] = useState(false);
  const [navSourceId, setNavSourceId] = useState<string | null>(null);

  // --- LAPOZÓ LOGIKA (PAGINATION) ---
  const pagesPerPage = 5;
  const totalPages = pages.length;
  const currentGroup = Math.floor(currentPageIndex / pagesPerPage);

  // --- ÁTALAKÍTÓ FÜGGVÉNYEK (Frontend PageBlock <-> Backend Component) ---
  const componentToBlock = (comp: any): PageBlock => {
    const cfg = comp.config || {};
    const block: PageBlock = {
      id: comp.id,
      type: comp.type as BlockType,
      content: cfg.content || {},
      styles: cfg.styles || { backgroundColor: 'transparent', textAlign: 'center' },
      children: cfg.children || (comp.type === 'EMPTY_BOX' ? [] : undefined),
    };

    // Régi NAV linkek migrációja, ha szükséges
    if (block.type === 'NAV' && !block.content.links) {
      block.content.links = [];
      if (block.content.link1) block.content.links.push({ id: `link-${Date.now()}-1`, text: block.content.link1, targetPageId: null });
      if (block.content.link2) block.content.links.push({ id: `link-${Date.now()}-2`, text: block.content.link2, targetPageId: null });
      if (block.content.link3) block.content.links.push({ id: `link-${Date.now()}-3`, text: block.content.link3, targetPageId: null });
    }
    return block;
  };

  const blockToComponentPayload = (block: PageBlock, index: number, pageId: string) => ({
    id: block.id,
    type: block.type,
    order: index,
    pageId: pageId,
    config: {
      content: block.content,
      styles: block.styles,
      children: block.children,
    },
  });

  const slugify = (text: string) =>
    text
      .toString()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '') || `page-${Date.now()}`;

  // Okosított State Frissítő: Megakadályozza a méretvesztést
  const setPageBlocks = (updater: PageBlock[] | ((prev: PageBlock[]) => PageBlock[])) => {
    if (saving.current || !activePageLoaded) return;
    setDirty(true);
    setPages(prevPages => {
      const updatedPages = [...prevPages];
      if (!updatedPages[currentPageIndex]) return prevPages;
      const currentBlocks = updatedPages[currentPageIndex].blocks || [];
      updatedPages[currentPageIndex] = {
        ...updatedPages[currentPageIndex],
        blocks: typeof updater === 'function' ? updater(currentBlocks) : updater,
      };
      return updatedPages;
    });
  };

  // --- 1. LÉPÉS: BOLT ÉS OLDALAK LISTÁJÁNAK BETÖLTÉSE ---
  useEffect(() => {
    let active = true;
    const loadActiveStoreAndPages = async () => {
      try {
        setIsLoading(true);
        const token = localStorage.getItem('token');
        if (!token) { window.location.href = '/login'; return; }

        const headers = { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        };

        // A nyilvános oldal- és termék-API nem jogosultság-ellenőrzés.
        const access = await fetchBuilder(`${API_URL}/store-team/store/${currentStoreId}/access/builder`, { headers });
        if (access.status !== 204) throw new Error('A hozzáférés ellenőrzése sikertelen.');
        if (!active) return;

        const storeRes = await fetchBuilder(`${API_URL}/store/${currentStoreId}`, { headers });
        if (!storeRes.ok) throw new Error('A bolt betöltése sikertelen.');
        const activeStore = await storeRes.json();
        if (!active) return;

        setStoreId(activeStore.id);
        setStoreSlug(typeof activeStore.slug === 'string' && activeStore.slug.trim()
          ? activeStore.slug : null);

        let defaultBgColor = '#000b1a';
        if (activeStore.config) {
          let dbBgColor = activeStore.config.backgroundColor;
          if (!dbBgColor) dbBgColor = '#000b1a';
          defaultBgColor = dbBgColor;

          setConfig({
            primaryColor: activeStore.config.primaryColor || '#3b82f6',
            secondaryColor: activeStore.config.secondaryColor || '#001529',
            backgroundColor: dbBgColor,
            logoUrl: activeStore.config.logoUrl || '',
          });
        }

        if (activeStore.products && Array.isArray(activeStore.products)) {
          setProducts(activeStore.products);
        }

        // 1/B: Bolt oldalainak lekérése a külön Page végpontról
        const pagesRes = await fetchBuilder(`${API_URL}/page/store/${activeStore.id}`, { headers });
        if (!pagesRes.ok) throw new Error("Az oldalak betöltése sikertelen.");
        if (pagesRes.ok) {
          const dbPages = await pagesRes.json();

          if (Array.isArray(dbPages) && dbPages.length > 0) {
            // Vannak már oldalak az adatbázisban -> csak a keretüket állítjuk be, a komponenseket a 2. useEffect tölti be!
            const mappedPages: Page[] = dbPages.map((p: any) => ({
              id: p.id,
              name: p.title || p.name || 'Oldal',
              slug: p.slug || 'home',
              isHome: !!p.isHome,
              settings: p.settings || p.content || { backgroundColor: defaultBgColor },
              blocks: [],
              isLoaded: false,
            }));
            setPages(mappedPages);
            setCurrentPageIndex(0);
          } else {
            // Ha még nincs egyetlen oldal sem a `pages` táblában, létrehozzuk a Főoldalt
            const createPageRes = await fetchBuilder(`${API_URL}/page`, {
              method: 'POST',
              headers,
              body: JSON.stringify({
                title: 'Főoldal',
                slug: 'home',
                isHome: true,
                storeId: activeStore.id,
                settings: { backgroundColor: defaultBgColor }
              }),
            });

            if (!createPageRes.ok) throw new Error("A főoldal létrehozása sikertelen.");
            if (createPageRes.ok) {
              const createdHome = await createPageRes.json();
              const defaultHeroBlock: PageBlock = {
                id: `block-${Date.now()}`,
                type: 'HERO',
                content: { title: 'Építse fel álmai boltját.', subtitle: 'Moduláris rendszerünkkel.' },
                styles: { backgroundColor: 'transparent', textAlign: 'center' }
              };

              // Az alapértelmezett Hero komponenst is elmentjük a Főoldalhoz
              const syncRes = await fetchBuilder(`${API_URL}/component/page/${createdHome.id}/sync`, {
                method: 'PUT',
                headers,
                body: JSON.stringify([blockToComponentPayload(defaultHeroBlock, 0, createdHome.id)]),
              });

              if (!syncRes.ok) throw new Error("A főoldal mentése sikertelen.");
              const syncedComponents = await syncRes.json();

              setPages([
                {
                  id: createdHome.id,
                  name: createdHome.title || 'Főoldal',
                  slug: createdHome.slug || 'home',
                  isHome: true,
                  settings: createdHome.settings || { backgroundColor: defaultBgColor },
                  blocks: syncedComponents.length > 0 ? syncedComponents.map(componentToBlock) : [defaultHeroBlock],
                  isLoaded: true,
                }
              ]);
              setCurrentPageIndex(0);
            }
          }
        }
      } catch (error: any) {
        if (active && error?.status !== 403) setLoadError(true);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    loadActiveStoreAndPages();
    return () => { active = false; };
  }, [currentStoreId]);

  // --- 2. LÉPÉS: AKTÍV OLDAL KOMPONENSEINEK LUSTA BETÖLTÉSE (LAZY LOAD) ---
  useEffect(() => {
    if (isForbidden || loadError || !activePageId || activePageLoaded) return;
    const controller = new AbortController();

    const loadPageComponents = async () => {
      setPageLoadError(null);
      try {
        const token = localStorage.getItem('token');
        const response = await fetchBuilder(`${API_URL}/component/page/${activePageId}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('A komponensek betöltése sikertelen.');
        const components = await response.json();
        if (controller.signal.aborted) return;
        const blocks = Array.isArray(components) ? components.map(componentToBlock) : [];
        setPages(previous => previous.map(page =>
          page.id === activePageId ? { ...page, blocks, isLoaded: true } : page
        ));
      } catch (error: any) {
        if (!controller.signal.aborted && error?.status !== 403) setPageLoadError(activePageId);
      }
    };

    void loadPageComponents();
    return () => controller.abort();
  }, [activePageId, activePageLoaded, isForbidden, loadError, pageRetry]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const followLink = (event: MouseEvent) => {
      if (event.button !== 0 || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
      const url = new URL(link.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      if (!window.confirm('Mentetlen módosításaid vannak. Biztosan elhagyod a szerkesztőt?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', followLink, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', followLink, true);
    };
  }, [dirty]);

  // --- BOLT MEGOSZTÁSA ---
  const handleShareStore = async () => {
    if (!storeSlug || isLoading || isForbidden || loadError) return;
    const publicUrl = `${window.location.origin}/shop/${encodeURIComponent(storeSlug)}`;
    try {
      await navigator.clipboard.writeText(publicUrl);
      alert(`✅ A bolt linkje sikeresen másolva a vágólapra!\n\nEzt a linket küldheted a vásárlóknak:\n${publicUrl}`);
    } catch {
      alert(`A te publikus boltod linkje:\n${publicUrl}`);
    }
  };

  // --- 3. LÉPÉS: MENTÉS (STORE CONFIG + PAGE SETTINGS + COMPONENT SYNC) ---
  const handleSave = async () => {
    if (!storeId || !currentPage || !activePageLoaded || saving.current) return;
    saving.current = true;
    setIsSaving(true);

    // Végigszkenneli a HTML-t, és kiolvassa az összes aktuális képernyőméretet mentés előtt
    const forceSyncDOMToState = (): Page[] => {
      const syncBlocks = (blocks: PageBlock[]): PageBlock[] => blocks.map(b => {
        const el = document.getElementById(b.id);
        const newStyles = { ...b.styles };
        if (el) {
          if (el.style.width) newStyles.width = el.style.width;
          if (el.style.height) newStyles.height = el.style.height;
        }
        return { ...b, styles: newStyles, children: b.children ? syncBlocks(b.children) : undefined };
      });
      return pages.map((p, idx) => {
        if (idx === currentPageIndex) return { ...p, blocks: syncBlocks(p.blocks) };
        return p;
      });
    };

    const pagesToSave = forceSyncDOMToState();
    setPages(pagesToSave);

    const token = localStorage.getItem('token');
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    };

    try {
      const response = await fetchBuilder(`${API_URL}/component/store/${storeId}/builder`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          config,
          pages: pagesToSave.filter(page => page.isLoaded).map(page => ({
            id: page.id,
            title: page.name,
            slug: page.slug || slugify(page.name),
            settings: page.settings,
            components: page.blocks.map((block, index) => blockToComponentPayload(block, index, page.id)),
          })),
        }),
      });
      if (!response.ok) {
        throw new Error(response.status === 413
          ? 'A mentendő tartalom túl nagy. Csökkentsd a képek méretét.'
          : 'Nem sikerült menteni a boltot. A módosítások megtartásával újrapróbálhatod.');
      }

      const result = await response.json() as { pages: { id: string; components: any[] }[] };
      const savedPages = new Map(result.pages.map(page => [page.id, page.components]));
      const updatedPagesState = pagesToSave.map(page => {
        const components = savedPages.get(page.id);
        return components ? { ...page, blocks: components.map(componentToBlock) } : page;
      });
      setPages(current => current === pagesToSave ? updatedPagesState : current);
      setDirty(false);
      setContainerTarget(null);
      if (selectedBlockId && selectedBlockId.startsWith('block-')) {
        setSelectedBlockId(null);
      }
      setToastState({ msg: '🎉 Az oldal és a komponensek sikeresen mentve az adatbázisba!', type: 'success' });
      setTimeout(() => setToastState(null), 3000);
    } catch (error: any) {
      if (error?.status === 403) return;
      console.error(error);
      setToastState({ msg: error instanceof TypeError
        ? 'Megszakadt a kapcsolat. A mentés eredménye bizonytalan. A módosításokat újra mentheted.'
        : error.message || 'A mentés sikertelen.', type: 'error' });
      setTimeout(() => setToastState(null), 5000);
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  // --- ÚJ OLDAL LÉTREHOZÁSA AZ ADATBÁZISBAN ---
  const addNewPage = async () => {
    if (!storeId) return;
    try {
      const token = localStorage.getItem('token');
      const newPageTitle = `Új lap ${pages.length + 1}`;
      const res = await fetchBuilder(`${API_URL}/page`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          title: newPageTitle,
          slug: `${slugify(newPageTitle)}-${Date.now().toString().slice(-4)}`,
          isHome: false,
          storeId: storeId,
          settings: { backgroundColor: config.backgroundColor }
        })
      });

      if (res.ok) {
        const createdPage = await res.json();
        const newPageObj: Page = {
          id: createdPage.id,
          name: createdPage.title || newPageTitle,
          slug: createdPage.slug,
          isHome: false,
          settings: createdPage.settings || { backgroundColor: config.backgroundColor },
          blocks: [],
          isLoaded: true,
        };
        setPages(prev => [...prev, newPageObj]);
        setCurrentPageIndex(pages.length);
        setSelectedBlockId(null);
        setToastState({ msg: `📄 "${newPageObj.name}" oldal létrehozva!`, type: 'success' });
        setTimeout(() => setToastState(null), 2500);
      }
    } catch (err: any) {
      if (err?.status === 403) return;
      console.error("Hiba új oldal létrehozásakor:", err);
    }
  };

  // --- AKTÍV OLDAL TÖRLÉSE AZ ADATBÁZISBÓL ---
  const deleteCurrentPage = async () => {
    if (!currentPage || pages.length <= 1) {
      alert("Az utolsó oldalt nem törölheted ki!");
      return;
    }
    if (!confirm(`Biztosan törölni szeretnéd a(z) "${currentPage.name}" oldalt és minden rajta lévő komponenst?`)) {
      return;
    }

    try {
      const token = localStorage.getItem('token');
      const res = await fetchBuilder(`${API_URL}/page/${currentPage.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (res.ok) {
        const remainingPages = pages.filter((_, idx) => idx !== currentPageIndex);
        setPages(remainingPages);
        setCurrentPageIndex(Math.max(0, currentPageIndex - 1));
        setSelectedBlockId(null);
        setToastState({ msg: '🗑️ Oldal sikeresen törölve!', type: 'success' });
        setTimeout(() => setToastState(null), 2500);
      }
    } catch (err: any) {
      if (err?.status === 403) return;
      console.error("Hiba az oldal törlésekor:", err);
    }
  };

  const updatePageName = (newName: string) => {
    const updatedPages = [...pages];
    if (!updatedPages[currentPageIndex] || !activePageLoaded || saving.current) return;
    setDirty(true);
    updatedPages[currentPageIndex] = {
      ...updatedPages[currentPageIndex],
      name: newName,
      slug: updatedPages[currentPageIndex].isHome ? 'home' : slugify(newName),
    };
    setPages(updatedPages);
  };

  const updateCurrentPageSettings = (key: keyof PageSettings, value: any) => {
    if (!activePageLoaded || saving.current) return;
    setDirty(true);
    setPages(prev => prev.map((p, idx) =>
      idx === currentPageIndex
        ? { ...p, settings: { ...p.settings, [key]: value } }
        : p
    ));
  };

  const handleDragStart = (e: React.DragEvent, blockType: BlockType) => e.dataTransfer.setData('blockType', blockType);
  const handleDragOverCanvas = (e: React.DragEvent) => { e.preventDefault(); setIsHoveringCanvas(true); };
  const handleDragLeaveCanvas = () => setIsHoveringCanvas(false);

  function findBlockById(blocks: PageBlock[], id: string): PageBlock | undefined {
    for (const block of blocks) {
      if (block.id === id) return block;
      const found = block.children && findBlockById(block.children, id);
      if (found) return found;
    }
    return undefined;
  }

  const insertInContainer = (blocks: PageBlock[], parentId: string, child: PageBlock): PageBlock[] =>
    blocks.map(block => {
      if (block.id === parentId) return { ...block, children: [...(block.children ?? []), child] };
      return block.children ? { ...block, children: insertInContainer(block.children, parentId, child) } : block;
    });

  // --- DROP LOGIKA BEÉPÍTETT DOM SZKENNERREL ---
  const handleDrop = (e: React.DragEvent, parentId: string | null = null) => {
    e.preventDefault(); e.stopPropagation(); 
    setIsHoveringCanvas(false); setHoveredBoxId(null);
    const blockType = e.dataTransfer.getData('blockType') as BlockType;
    const existingBlockId = e.dataTransfer.getData('existingBlockId');

    const forceSyncBlocks = (blocks: PageBlock[]): PageBlock[] => blocks.map(b => {
      const domEl = document.getElementById(b.id);
      const newStyles = { ...b.styles };
      if (domEl) {
        if (domEl.style.width) newStyles.width = domEl.style.width;
        if (domEl.style.height) newStyles.height = domEl.style.height;
      }
      return { ...b, styles: newStyles, children: b.children ? forceSyncBlocks(b.children) : undefined };
    });
    
    let syncedBlocks = forceSyncBlocks(pageBlocks);
    let dropLeft = 0; let dropTop = 0;

    if (parentId) {
      const el = document.getElementById(parentId);
      if (el) {
        const rect = el.getBoundingClientRect();
        const offsetX = parseFloat(e.dataTransfer.getData('offsetX') || '0');
        const offsetY = parseFloat(e.dataTransfer.getData('offsetY') || '0');
        dropLeft = e.clientX - rect.left - offsetX; dropTop = e.clientY - rect.top - offsetY;
        if (dropLeft < 0) dropLeft = 0; if (dropTop < 0) dropTop = 0;
      }
    }

    if (existingBlockId) {
      let foundBlock: PageBlock | undefined = undefined;
      const removeRecursive = (blocks: PageBlock[]): PageBlock[] => blocks.filter(b => {
        if (b.id === existingBlockId) { foundBlock = b; return false; }
        if (b.children) b.children = removeRecursive(b.children);
        return true;
      });
      let newBlocks = removeRecursive(syncedBlocks);
      
      if (foundBlock) {
        const blockToMove = foundBlock as PageBlock;
        if (parentId) {
          if (findBlockById(newBlocks, parentId)?.type !== 'EMPTY_BOX') return;
          blockToMove.styles = { ...blockToMove.styles, position: 'absolute', left: `${dropLeft}px`, top: `${dropTop}px`, margin: '0' };
          newBlocks = insertInContainer(newBlocks, parentId, blockToMove);
        } else {
          blockToMove.styles = { ...blockToMove.styles, position: 'relative', left: undefined, top: undefined, margin: undefined };
          newBlocks = [...newBlocks, blockToMove];
        }
      }
      setPageBlocks(newBlocks);
      return;
    }
    
    if (blockType) addBlock(blockType, syncedBlocks, parentId, dropLeft, dropTop);
  };

  const newBlockId = () => `block-${Date.now()}-${blockSequence.current++}`;

  const addBlock = (blockType: BlockType, syncedBlocks = pageBlocks, parentId: string | null = null,
    dropLeft = 0, dropTop = 0) => {
    if (!activePageLoaded || saving.current) return;
    const newId = newBlockId();
    const newBlock: PageBlock = {
      id: newId, type: blockType, content: { targetPageId: null },
      styles: { backgroundColor: 'transparent', textAlign: 'center', fontWeight: 'normal', fontStyle: 'normal', fontFamily: 'sans-serif', ...(parentId ? { position: 'absolute', left: `${dropLeft}px`, top: `${dropTop}px`, margin: '0' } : {}) },
      children: blockType === 'EMPTY_BOX' ? [] : undefined
    };

    switch (blockType) {
      case 'HERO': newBlock.content = { title: 'Új Főcím', subtitle: 'Ide jön a leírás...' }; break;
      case 'TEXT': newBlock.content = { text: 'Szabadon formázható szöveg.' }; break;
      case 'PRODUCT_GRID': newBlock.content = { title: 'Kiemelt Termékek', productIds: [] }; break;
      case 'NAV': newBlock.content = { links: [{ id: `link-${Date.now()}-1`, text: 'Főoldal', targetPageId: null }, { id: `link-${Date.now()}-2`, text: 'Termékek', targetPageId: null }] }; break;
      case 'IMAGE':
        newBlock.content = { url: '', caption: 'Kép' };
        newBlock.styles.height = parentId ? '220px' : '350px';
        if (parentId) newBlock.styles.width = '250px';
        break;
      case 'LOGO': newBlock.content = { url: '', text: 'MYSTORE' }; break;
      case 'BUTTON': newBlock.content = { text: 'Kattints Rám' }; break;
      case 'VIDEO': newBlock.content = { title: 'Videó címe' }; break;
      case 'REVIEWS': newBlock.content = { title: 'Értékelések' }; break;
      case 'EMPTY_BOX':
        newBlock.content = { placeholder: '' };
        newBlock.styles.height = '300px';
        break;
    }

    if (parentId) {
      const target = findBlockById(syncedBlocks, parentId);
      if (target?.type !== 'EMPTY_BOX') return;
      setPageBlocks(insertInContainer(syncedBlocks, parentId, newBlock));
    } else {
      setPageBlocks([...syncedBlocks, newBlock]);
    }

    setSelectedBlockId(newId);
    setActiveTab('settings');
  };

  const addBlockFromPalette = (event: React.MouseEvent<HTMLButtonElement>, type: BlockType) => {
    focusBlockSettings.current = event.detail === 0;
    const parent = containerTarget && findBlockById(pageBlocks, containerTarget)?.type === 'EMPTY_BOX' ? containerTarget : null;
    addBlock(type, pageBlocks, parent, 12, 12);
    setContainerTarget(null);
  };

  const selectBlock = (id: string, focusSettings = false) => {
    setSelectedBlockId(id);
    setActiveTab('settings');
    if (focusSettings && settingsPanel.current) settingsPanel.current.focus();
    else focusBlockSettings.current = focusSettings;
  };

  const handleBlockKey = (event: React.KeyboardEvent<HTMLElement>, block: PageBlock) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      selectBlock(block.id, true);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      const blocks = Array.from(canvas.current?.querySelectorAll<HTMLElement>('[data-block-type]') ?? []);
      const index = blocks.indexOf(event.currentTarget);
      blocks[index + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
    }
  };
  const deselectAll = () => setSelectedBlockId(null);

  const editSiblings = (blocks: PageBlock[], id: string, edit: (items: PageBlock[], index: number) => PageBlock[]): PageBlock[] => {
    const index = blocks.findIndex(block => block.id === id);
    if (index !== -1) return edit(blocks, index);
    return blocks.map(block => block.children
      ? { ...block, children: editSiblings(block.children, id, edit) } : block);
  };

  const removeBlock = (id: string) => {
    setPageBlocks(editSiblings(pageBlocks, id, (items, index) => items.filter((_, itemIndex) => itemIndex !== index)));
    setSelectedBlockId(null);
    canvas.current?.focus();
  };

  const moveBlock = (id: string, step: number) => {
    setPageBlocks(editSiblings(pageBlocks, id, (items, index) => {
      const destination = index + step;
      if (destination < 0 || destination >= items.length) return items;
      const reordered = [...items];
      [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
      return reordered;
    }));
  };

  const nudgeBlock = (block: PageBlock, coordinate: 'left' | 'top', step: number) => {
    const current = Number.parseFloat(block.styles[coordinate]) || 0;
    updateSelectedBlock(coordinate, `${Math.max(0, current + step)}px`, true);
  };

  const duplicateBlock = (block: PageBlock) => {
    const clone = (item: PageBlock): PageBlock => {
      const id = newBlockId();
      const content = { ...item.content };
      if (item.type === 'NAV' && Array.isArray(content.links)) {
        content.links = content.links.map((link, index) => ({ ...link, id: `${id}-link-${index}` }));
      }
      return { ...item, id, content, styles: { ...item.styles }, children: item.children?.map(clone) };
    };
    const duplicate = clone(block);
    setPageBlocks(editSiblings(pageBlocks, block.id, (items, index) =>
      [...items.slice(0, index + 1), duplicate, ...items.slice(index + 1)]
    ));
    setSelectedBlockId(duplicate.id);
  };

  const updateSelectedBlock = (key: string, value: any, isStyle = false) => {
    setPageBlocks(prevBlocks => prevBlocks.map(b => {
      if (b.id === selectedBlockId) return isStyle ? { ...b, styles: { ...b.styles, [key]: value } } : { ...b, content: { ...b.content, [key]: value } };
      if (b.children) {
        const updateRecursive = (children: PageBlock[]): PageBlock[] => children.map(c => {
          if (c.id === selectedBlockId) return isStyle ? { ...c, styles: { ...c.styles, [key]: value } } : { ...c, content: { ...c.content, [key]: value } };
          if (c.children) return { ...c, children: updateRecursive(c.children) };
          return c;
        });
        return { ...b, children: updateRecursive(b.children) };
      }
      return b;
    }));
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>, key: string) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => { updateSelectedBlock(key, reader.result as string); };
      reader.readAsDataURL(file);
    }
  };

  const selectedBlock = selectedBlockId ? findBlockById(pageBlocks, selectedBlockId) : undefined;

  const handleResizeEnd = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const newWidth = el.style.width;
    const newHeight = el.style.height;

    const block = findBlockById(pageBlocks, id);
    if (!block || ((block.styles.width || (el.dataset.nested === 'true' ? 'auto' : '100%')) === newWidth
      && (block.styles.height || 'auto') === newHeight)) return;

    setPageBlocks(prevBlocks => {
      let changed = false;
      const updateRecursive = (blocks: PageBlock[]): PageBlock[] => blocks.map(b => {
        if (b.id === id) {
          if (b.styles.width !== newWidth || b.styles.height !== newHeight) {
            changed = true;
            return { ...b, styles: { ...b.styles, width: newWidth, height: newHeight } };
          }
        }
        if (b.children) return { ...b, children: updateRecursive(b.children) };
        return b;
      });
      const nextBlocks = updateRecursive(prevBlocks);
      return changed ? nextBlocks : prevBlocks;
    });
  };

  const getRouteableItems = () => {
    const items: { id: string, type: string, label: string, target: string | null }[] = [];
    pageBlocks.flatMap(b => [b, ...(b.children || [])]).forEach(b => {
      if (b.type === 'BUTTON') items.push({ id: b.id, type: 'BUTTON', label: b.content.text || 'Gomb', target: b.content.targetPageId });
      else if (b.type === 'IMAGE') items.push({ id: b.id, type: 'IMAGE', label: b.content.caption || 'Kép', target: b.content.targetPageId });
      else if (b.type === 'NAV' && b.content.links) {
        b.content.links.forEach((link: any) => {
          items.push({ id: link.id, type: 'NAV_LINK', label: link.text || 'Link', target: link.targetPageId });
        });
      }
    });
    return items;
  };
  const routeableItems = getRouteableItems();

  const renderBlock = (block: PageBlock, isNested = false) => {
    const isSelected = block.id === selectedBlockId;
    const isHoveringThisBox = hoveredBoxId === block.id;
    const bgStyle = block.styles.backgroundColor === 'transparent' ? 'transparent' : block.styles.backgroundColor;
    const alignClass = block.styles.textAlign === 'left' ? 'justify-start items-start text-left' : block.styles.textAlign === 'right' ? 'justify-end items-end text-right' : 'justify-center items-center text-center';
    
    const automaticText = bgStyle && bgStyle !== 'transparent' ? contrastingText(bgStyle) : canvasTextColor;
    const textColorStyle = block.styles.textColor || automaticText;
    const fontFamilyStyle = block.styles.fontFamily || 'sans-serif';

    return (
      <div 
        id={block.id}
        data-block-type={block.type}
        data-nested={isNested}
        role="group" aria-label={`Blokk: ${blockLabels[block.type] || block.type}`}
        tabIndex={block.id === (selectedBlockId || pageBlocks[0]?.id) ? 0 : -1}
        onKeyDown={event => handleBlockKey(event, block)}
        key={block.id} 
        draggable={isNested}
        onDragStart={(e) => {
          if (isNested) {
            e.stopPropagation(); e.dataTransfer.setData('existingBlockId', block.id);
            const rect = e.currentTarget.getBoundingClientRect();
            e.dataTransfer.setData('offsetX', (e.clientX - rect.left).toString());
            e.dataTransfer.setData('offsetY', (e.clientY - rect.top).toString());
          }
        }}
        onClick={event => { event.stopPropagation(); selectBlock(block.id, window.matchMedia('(pointer: coarse)').matches); }}
        onPointerUp={(e) => { e.stopPropagation(); handleResizeEnd(block.id); }}
        onPointerLeave={(e) => { e.stopPropagation(); handleResizeEnd(block.id); }}
        className={`${isNested ? 'relative m-1 group cursor-pointer transition-colors duration-300 rounded-xl border-2 flex flex-col bg-white/5' : 'relative group cursor-pointer transition-colors duration-300 rounded-[2rem] border-2 flex flex-col w-full'} ${isSelected ? 'ring-4 ring-blue-500 shadow-2xl z-20' : 'border-transparent hover:border-white/10'}`} 
        style={{ 
          backgroundColor: bgStyle, color: automaticText, resize: isNested ? 'both' : 'vertical', overflow: 'hidden',
          width: block.styles.width || (isNested ? 'auto' : '100%'), height: block.styles.height || 'auto', minHeight: isNested ? '50px' : '100px',
          position: block.styles.position as any || 'relative', left: block.styles.left, top: block.styles.top, margin: block.styles.position === 'absolute' ? '0' : undefined
        }}
      >
        {block.type === 'HERO' && (
          <header className={`relative py-12 px-4 sm:px-8 rounded-2xl w-full flex flex-col h-full ${alignClass}`}>
            {block.styles.backgroundColor === 'transparent' && <div className="absolute inset-0" style={{ background: `linear-gradient(to bottom right, ${config.secondaryColor}, transparent)` }}></div>}
            <div className="absolute top-0 right-0 w-2/3 h-full blur-[120px] rounded-full opacity-20 pointer-events-none" style={{ backgroundColor: config.primaryColor, color: accentText }}></div>
            <div className="relative z-10 w-full h-full flex flex-col justify-inherit">
              <StorefrontTitle className="break-words text-3xl md:text-5xl font-black mb-6 leading-[1.1] w-full" title={block.content.title} />
              <p className="text-xl whitespace-pre-wrap w-full" style={{ color: textColorStyle, fontFamily: fontFamilyStyle }}>{block.content.subtitle}</p>
            </div>
          </header>
        )}

        {block.type === 'TEXT' && (
          <div className={`p-8 w-full flex flex-col h-full ${alignClass}`}>
            <p className="text-lg whitespace-pre-wrap w-full" style={{ fontWeight: block.styles.fontWeight, fontStyle: block.styles.fontStyle, color: textColorStyle, fontFamily: fontFamilyStyle }}>{block.content.text}</p>
          </div>
        )}

        {block.type === 'LOGO' && (
          <div className={`p-4 w-full h-full flex ${alignClass}`}>
             {block.content.url ? (
               <img src={block.content.url} alt="Logo" className="h-full w-full object-contain pointer-events-none" />
             ) : (
               <h2 className="font-black text-4xl tracking-tighter text-white">{block.content.text}</h2>
             )}
          </div>
        )}

        {block.type === 'BUTTON' && (
          <div className={`p-6 w-full h-full flex ${alignClass}`}>
            <button type="button" tabIndex={-1} className="px-8 py-4 text-white rounded-xl font-black shadow-lg hover:scale-105 transition w-auto pointer-events-none" style={{ backgroundColor: config.primaryColor, color: accentText }}>{block.content.text}</button>
          </div>
        )}

        {block.type === 'NAV' && (
          <nav className={`p-6 w-full flex flex-col md:flex-row gap-6 border-b border-white/5 flex-wrap h-full ${alignClass}`}>
            <div className={`flex gap-8 text-sm font-bold text-gray-400 w-full ${alignClass}`}>
               {(block.content.links || []).map((link: any, index: number) => (
                 <span key={link.id} className={index === 0 ? "text-white transition" : "hover:text-white transition"}>{link.text}</span>
               ))}
            </div>
          </nav>
        )}

        {block.type === 'EMPTY_BOX' && (
          <div 
            className={`w-full h-full p-6 rounded-[2rem] transition-all relative ${isHoveringThisBox ? 'bg-blue-500/20 border-2 border-dashed border-blue-400' : 'border border-dashed border-white/20'}`}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setHoveredBoxId(block.id); }}
            onDragLeave={(e) => { e.stopPropagation(); setHoveredBoxId(null); }}
            onDrop={(e) => handleDrop(e, block.id)}
          >
            {(!block.children || block.children.length === 0) && (
              <p className="text-blue-500 font-mono text-sm opacity-50 w-full text-center mt-10 pointer-events-none">Húzz ide Képet, Szöveget vagy Gombot!</p>
            )}
            {block.children?.map(child => renderBlock(child, true))}
          </div>
        )}

        {block.type === 'PRODUCT_GRID' && (
          <div className={`p-4 sm:p-6 w-full h-full ${alignClass}`}>
            <h3 className="text-4xl font-black mb-2 w-full">{block.content.title}</h3>
            <div className={`h-1.5 w-16 mb-8 rounded-full ${block.styles.textAlign === 'center' ? 'mx-auto' : block.styles.textAlign === 'right' ? 'ml-auto' : ''}`} style={{ backgroundColor: config.primaryColor, color: accentText }}></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-6 pointer-events-none w-full">
              {(() => {
                const selectedIds = block.content.productIds || [];
                if (selectedIds.length === 0) return <p className="text-slate-300 col-span-full text-center py-10 border border-dashed border-white/10 rounded-2xl">Még nem adtál hozzá terméket ehhez a rácshoz. Válaszd ki őket a Beállításoknál!</p>;
                
                const displayProducts = products.filter(p => selectedIds.includes(p.id));
                return displayProducts.map((p) => {
                  const thumb = p.imageUrl || p.images?.[0];
                  const priceNum = Number(p.price);
                  const compareNum = p.compareAtPrice ? Number(p.compareAtPrice) : null;
                  const hasDiscount = compareNum !== null && compareNum > priceNum;
                  const categoryLabel = typeof p.category === 'object' ? p.category?.name : p.category;

                  return (
                    <div key={p.id} className="bg-white/5 border border-white/5 rounded-2xl p-5 flex flex-col h-full text-left">
                      <div className="aspect-[4/5] bg-black/40 rounded-xl mb-4 flex items-center justify-center text-5xl overflow-hidden">
                        {thumb ? <img src={thumb} alt={p.name} className="w-full h-full object-cover" /> : '📦'}
                      </div>
                      <p className="text-[10px] text-gray-400 tracking-[0.2em] uppercase mb-1">{categoryLabel || 'ÁLTALÁNOS'}</p>
                      <h4 className="font-bold text-lg mb-2">{p.name}</h4>
                      <div className="flex items-baseline gap-2 mb-6">
                        <p className="text-xl font-black">{priceNum.toLocaleString('hu-HU')} Ft</p>
                        {hasDiscount && (
                          <p className="text-slate-300 text-xs line-through">{compareNum!.toLocaleString('hu-HU')} Ft</p>
                        )}
                      </div>
                      <div className="mt-auto space-y-2">
                        <button type="button" tabIndex={-1} className="w-full py-2 text-sm border border-current rounded-lg">Részletek</button>
                        <button type="button" tabIndex={-1} className="w-full py-2 text-sm text-white rounded-lg font-bold" style={{ backgroundColor: config.primaryColor, color: accentText }}>Kosárba</button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}
        
        {block.type === 'IMAGE' && (
          <div className={`p-4 w-full h-full min-h-[200px] flex flex-col ${alignClass}`}>
            {block.content?.url ? (
              <img 
                src={block.content.url} 
                alt={block.content?.caption || 'User Upload'} 
                className={`w-full flex-1 min-h-[150px] object-cover rounded-xl mb-3 pointer-events-none ${block.styles?.textAlign === 'center' ? 'mx-auto' : block.styles?.textAlign === 'right' ? 'ml-auto' : ''}`} 
              />
            ) : (
               <div className="w-full min-h-[200px] h-full bg-white/5 border border-dashed border-white/20 rounded-xl flex items-center justify-center text-slate-300 pointer-events-none">Tölts fel egy képet!</div>
            )}
            {block.content?.caption && (
              <p className="text-slate-300 text-sm w-full pointer-events-none shrink-0">{block.content.caption}</p>
            )}
          </div>
        )}

      </div>
    );
  };

  if (isForbidden) return <ForbiddenAccess title="Boltszerkesztő zárolva" message="Nincs jogosultságod a bolt megjelenésének szerkesztéséhez." />;
  if (loadError) return <div role="alert" className="p-10 text-red-400">Nem sikerült betölteni a boltszerkesztőt. Frissítsd az oldalt!</div>;
  if (isLoading) return <div className="h-screen flex items-center justify-center text-white bg-[#000b1a]">Bolt és oldalak betöltése...</div>;

  const activeCanvasBgColor = currentPage?.settings?.backgroundColor || config.backgroundColor;
  const canvasTextColor = contrastingText(activeCanvasBgColor);
  const accentText = contrastingText(config.primaryColor);

  return (
    <div className="flex min-h-[65dvh] xl:h-[calc(100dvh-7.5rem)] flex-col xl:grid xl:grid-cols-[13rem_minmax(0,1fr)_15rem] 2xl:grid-cols-[15rem_minmax(0,1fr)_18rem] bg-[#000b1a] text-white xl:overflow-hidden rounded-xl border border-blue-900/30 relative">
      
      {toastState && (
        <div role={toastState.type === 'error' ? 'alert' : 'status'} className={`absolute top-6 left-1/2 -translate-x-1/2 z-[200] backdrop-blur-md text-white px-6 py-3 rounded-full shadow-2xl font-bold animate-in slide-in-from-top-4 flex items-center gap-2 border ${toastState.type === 'success' ? 'bg-green-600/90 shadow-green-500/20 border-green-400/30' : 'bg-red-600/90 shadow-red-500/20 border-red-400/30'}`}>
          {toastState.msg}
        </div>
      )}

      <aside aria-label="Komponenskatalógus és oldalkapcsolatok" className="order-1 w-full min-h-0 max-h-[65dvh] xl:max-h-none bg-[#001529] border-r border-blue-900/40 flex flex-col z-20 shadow-2xl shrink-0 relative">
        <div inert={isSaving} role="group" aria-label="Szerkesztőpanelek" className="flex border-b border-blue-900/30 bg-[#000b1a]/50 shrink-0">
          <button type="button" aria-pressed={activeTab === 'blocks'} onClick={() => setActiveTab('blocks')} className={`flex-1 py-3 text-[9px] font-bold uppercase transition ${activeTab === 'blocks' ? 'text-blue-400 border-b-2 border-blue-500 bg-blue-500/5' : 'text-slate-300'}`}>🧱 Blokkok</button>
          <button type="button" aria-pressed={activeTab === 'navigation'} onClick={() => setActiveTab('navigation')} className={`flex-1 py-3 text-[9px] font-bold uppercase transition ${activeTab === 'navigation' ? 'text-blue-400 border-b-2 border-blue-500 bg-blue-500/5' : 'text-slate-300'}`}>🧭 Navigáció</button>
          <button type="button" aria-pressed={activeTab === 'settings'} onClick={() => setActiveTab('settings')} className={`flex-1 py-3 text-[9px] font-bold uppercase transition ${activeTab === 'settings' ? 'text-blue-400 border-b-2 border-blue-500 bg-blue-500/5' : 'text-slate-300'}`}>⚙️ Beállítás</button>
        </div>

        <div inert={isSaving || isPageLoading} className={`flex-1 overflow-y-auto p-4 sm:p-5 custom-scrollbar ${activeTab === 'settings' ? 'hidden xl:block' : ''}`}>
          
          {activeTab !== 'navigation' && containerTarget && (
            <p role="status" className="mb-3 text-sm text-blue-200">A következő blokk a kijelölt dobozba kerül. <button type="button" className="underline" onClick={() => setContainerTarget(null)}>Mégse</button></p>
          )}
          {activeTab !== 'navigation' && (
             <div className={`space-y-6 ${activeTab === 'settings' ? 'hidden xl:block' : ''}`}>
               <div>
                 <p className="text-[10px] text-blue-300 font-black mb-3 tracking-[0.2em]">ALAP ELEMEK</p>
                 <div className="grid grid-cols-2 gap-2">
                   <button type="button" draggable onDragStart={(e) => handleDragStart(e, 'EMPTY_BOX')} onClick={event => addBlockFromPalette(event, 'EMPTY_BOX')} className="col-span-2 p-3 bg-blue-600/20 border border-dashed border-blue-500/50 rounded-lg text-[10px] font-bold text-center cursor-grab hover:bg-blue-600/40 transition">📦 Üres Doboz (Konténer)</button>
                   <button type="button" draggable onDragStart={(e) => handleDragStart(e, 'LOGO')} onClick={event => addBlockFromPalette(event, 'LOGO')} className="p-3 bg-slate-800/40 border border-white/5 rounded-lg text-[10px] text-center cursor-grab hover:border-blue-500/50 transition">👑 Logó</button>
                   <button type="button" draggable onDragStart={(e) => handleDragStart(e, 'NAV')} onClick={event => addBlockFromPalette(event, 'NAV')} className="p-3 bg-slate-800/40 border border-white/5 rounded-lg text-[10px] text-center cursor-grab hover:border-blue-500/50 transition">🧭 Menü Linkek</button>
                   <button type="button" draggable onDragStart={(e) => handleDragStart(e, 'HERO')} onClick={event => addBlockFromPalette(event, 'HERO')} className="p-3 bg-slate-800/40 border border-white/5 rounded-lg text-[10px] text-center cursor-grab hover:border-blue-500/50 transition">🚀 Főcím (Hero)</button>
                   <button type="button" draggable onDragStart={(e) => handleDragStart(e, 'TEXT')} onClick={event => addBlockFromPalette(event, 'TEXT')} className="p-3 bg-slate-800/40 border border-white/5 rounded-lg text-[10px] text-center cursor-grab hover:border-blue-500/50 transition">📝 Szöveg</button>
                   <button type="button" draggable onDragStart={(e) => handleDragStart(e, 'BUTTON')} onClick={event => addBlockFromPalette(event, 'BUTTON')} className="p-3 bg-slate-800/40 border border-white/5 rounded-lg text-[10px] text-center cursor-grab hover:border-blue-500/50 transition">🔘 Gomb</button>
                   <button type="button" draggable onDragStart={(e) => handleDragStart(e, 'IMAGE')} onClick={event => addBlockFromPalette(event, 'IMAGE')} className="p-3 bg-slate-800/40 border border-white/5 rounded-lg text-[10px] text-center cursor-grab hover:border-blue-500/50 transition">🖼️ Kép</button>
                 </div>
               </div>
               <div>
                 <p className="text-[10px] text-blue-300 font-black mb-3 tracking-[0.2em]">WEBÁRUHÁZ MODULOK</p>
                 <div className="space-y-2">
                   <button type="button" draggable onDragStart={(e) => handleDragStart(e, 'PRODUCT_GRID')} onClick={event => addBlockFromPalette(event, 'PRODUCT_GRID')} className="p-3 bg-blue-600/10 border border-blue-500/30 rounded-lg flex justify-between items-center cursor-grab hover:bg-blue-600/20 transition">
                     <span className="text-[11px] font-bold text-blue-400">🔥 Termék Rács</span>
                   </button>
                 </div>
               </div>
             </div>
          )}

          {activeTab === 'navigation' && (
            <div className="space-y-6">
              <div className="p-4 bg-blue-500/10 border border-blue-500/30 rounded-xl mb-6">
                <span className="text-xl block mb-2">🗺️</span>
                <p className="text-[10px] text-blue-200 uppercase leading-relaxed font-bold tracking-widest">Köss össze gombokat oldalakkal!</p>
              </div>

              <div>
                <p className="text-[10px] text-blue-300 font-black mb-3 tracking-[0.2em]">1. VÁLASSZ FORRÁST</p>
                <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar pr-2">
                  {routeableItems.length === 0 ? (
                    <p className="text-xs text-slate-300 italic">Nincs gomb vagy menü link az oldalon.</p>
                  ) : (
                    routeableItems.map(item => (
                      <button type="button" aria-pressed={navSourceId === item.id}
                        key={item.id} 
                        onClick={() => setNavSourceId(item.id)} 
                        className={`w-full p-3 border rounded-lg cursor-pointer flex justify-between items-center transition ${navSourceId === item.id ? 'border-blue-500 bg-blue-500/20' : 'border-white/10 bg-slate-800/50 hover:bg-white/5'}`}
                      >
                        <span className="text-xs font-bold truncate pr-2">
                          {item.type === 'BUTTON' ? '🔘' : item.type === 'IMAGE' ? '🖼️' : '🧭'} {item.label}
                        </span>
                        {item.target && <span className="text-[9px] bg-green-500/20 text-green-400 px-2 py-1 rounded-full border border-green-500/30">🔗 {pages.find(p => p.id === item.target)?.name || 'Csatolva'}</span>}
                      </button>
                    ))
                  )}
                </div>
              </div>

              {navSourceId && (
                <div className="animate-in fade-in slide-in-from-top-4 duration-300">
                  <div className="flex justify-center mb-2"><div className="w-px h-8 border-l-2 border-dashed border-white/40"></div></div>
                  <p className="text-[10px] text-blue-300 font-black mb-3 tracking-[0.2em]">2. VÁLASZD KI A CÉLOLDALT</p>
                  <div className="space-y-2">
                    {pages.map(p => (
                      <button type="button"
                        key={p.id} 
                        onClick={() => {
                          const updateTargetRecursive = (blocks: PageBlock[]): PageBlock[] => blocks.map(b => {
                            if (b.id === navSourceId) return { ...b, content: { ...b.content, targetPageId: p.id } };
                            if (b.type === 'NAV' && b.content.links) {
                              const hasLink = b.content.links.some((l: any) => l.id === navSourceId);
                              if (hasLink) return { ...b, content: { ...b.content, links: b.content.links.map((l: any) => l.id === navSourceId ? { ...l, targetPageId: p.id } : l) } };
                            }
                            if (b.children) return { ...b, children: updateTargetRecursive(b.children) };
                            return b;
                          });
                          setPageBlocks(updateTargetRecursive(pageBlocks));
                          setNavSourceId(null);
                        }} 
                        className="w-full p-3 bg-slate-900 rounded-lg cursor-pointer hover:bg-blue-600 transition-all font-bold text-xs flex justify-between group border border-white/10"
                      >
                        <span>📄 {p.name}</span>
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity">Összekötés 🔗</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}


        </div>

        <div className="w-full p-3 border-t border-blue-900/30 bg-[#000b1a] shrink-0">
          <p role="status" className="mb-2 text-xs text-slate-300">{dirty ? 'Mentetlen módosítások' : 'Nincs mentetlen módosítás'}</p>
          <button type="button" onClick={handleSave} disabled={isSaving || !activePageLoaded} aria-busy={isSaving} className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-black shadow-lg shadow-blue-500/20 active:scale-95 transition-transform">{isSaving ? 'MENTÉS…' : 'MENTÉS ADATBÁZISBA'}</button>
        </div>
      </aside>

      <section 
        aria-label="Szerkesztővászon" inert={isSaving}
        className="order-3 xl:order-2 flex-1 min-h-0 min-w-0 flex flex-col overflow-y-auto relative transition-colors duration-500"
        style={{ backgroundColor: activeCanvasBgColor }}
      >
        <div className="min-h-12 bg-[#001529]/95 border-b border-white/5 flex flex-wrap justify-between items-center gap-2 px-3 py-2 xl:sticky xl:top-0 z-30 shadow-md">
           <div className="flex items-center gap-2">
             <span className="text-[10px] text-slate-300 font-bold uppercase tracking-widest">Szerkesztés:</span>
             <input 
               aria-label="Oldal neve"
               disabled={isPageLoading}
               value={currentPage?.name || ''} 
               onChange={(e) => updatePageName(e.target.value)} 
               className="bg-transparent border-none text-[10px] text-blue-400 font-bold uppercase tracking-widest hover:bg-white/5 px-2 py-1 rounded w-32 sm:w-40"
             />
             {pages.length > 1 && (
               <button
                 onClick={(e) => { e.stopPropagation(); deleteCurrentPage(); }}
                 className="text-[10px] text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 px-2 py-1 rounded font-bold transition"
                 title="Aktuális oldal törlése"
               >
                 🗑️ Oldal törlése
               </button>
             )}
           </div>
           
           <button 
             onClick={handleShareStore}
             disabled={!storeSlug || isLoading || isForbidden || loadError}
             title={!storeSlug ? 'A bolt publikus azonosítója nem érhető el.' : 'Vásárlói link másolása'}
             className="flex items-center gap-2 px-3 py-1.5 bg-blue-600/20 text-blue-400 border border-blue-500/30 rounded-lg text-[10px] font-black uppercase hover:bg-blue-600/40 hover:scale-105 transition-all shadow-lg shadow-blue-900/20 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
           >
             <span className="text-sm">🔗</span> Link Másolása
           </button>
        </div>

        <div ref={canvas} tabIndex={-1} aria-label="Oldal tartalma" aria-describedby={pageBlocks.length > 0 ? "builder-canvas-help" : undefined}
          className={`flex-1 min-w-0 p-3 sm:p-6 max-w-7xl mx-auto w-full space-y-4 transition-all duration-300 pb-32 ${isHoveringCanvas && !hoveredBoxId ? 'bg-blue-500/10 border-4 border-dashed border-blue-500/50' : 'border-4 border-transparent'}`}
          onDragOver={handleDragOverCanvas}
          onDragLeave={handleDragLeaveCanvas}
          onDrop={(e) => handleDrop(e, null)}
          style={{ minHeight: '320px' }}
        >
          {pageBlocks.length > 0 && <p className="sr-only" id="builder-canvas-help">A nyilakkal választhatsz blokkot. Az Enter megnyitja a beállításait.</p>}
          {pageLoadError === activePageId && activePageId ? (
            <div role="alert" className="p-4 text-red-200">
              Nem sikerült betölteni az oldal komponenseit. <button type="button" onClick={() => setPageRetry(value => value + 1)} className="min-h-11 underline">Újrapróbálás</button>
            </div>
          ) : isPageLoading ? (
            <div role="status" className="h-full flex flex-col items-center justify-center text-blue-400 py-20">
              <p className="text-lg font-bold animate-pulse">Oldal komponenseinek betöltése...</p>
            </div>
          ) : pageBlocks.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-300 border-2 border-dashed border-white/10 rounded-2xl p-5 sm:p-12 mt-4 pointer-events-none">
              <span className="text-6xl mb-4 opacity-50">🏗️</span>
              <h2 className="text-2xl font-black text-white mb-2">A(z) {currentPage?.name} oldal üres.</h2>
              <p>Válassz blokkot a katalógusból, vagy húzd a vászonra.</p>
            </div>
          ) : (
            pageBlocks.map((block) => renderBlock(block, false))
          )}
        </div>
        
        {/* --- LAPOZÓ SÁV A BUILDERBEN --- */}
        <div role="group" aria-label="Szerkesztő oldalai" className="sticky bottom-0 flex flex-wrap items-center gap-2 bg-[#001529] p-2 border-t border-white/10 z-30">
           <span className="text-[9px] text-slate-300 font-bold px-3 border-r border-white/10 uppercase">OLDALAK:</span>

           <button 
             aria-label="Előző oldal" disabled={currentPageIndex === 0}
             onClick={(e) => { e.stopPropagation(); setCurrentPageIndex(currentPageIndex - 1); setSelectedBlockId(null); }}
             className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-white disabled:opacity-20 hover:bg-white/10 transition"
           >
             ←
           </button>

           {pages
             .slice(currentGroup * pagesPerPage, (currentGroup * pagesPerPage) + pagesPerPage)
             .map((p, idx) => {
                const actualIndex = (currentGroup * pagesPerPage) + idx;
                const isActive = currentPageIndex === actualIndex;
                
                return (
                  <button 
                    key={p.id} 
                    onClick={(e) => { e.stopPropagation(); setCurrentPageIndex(actualIndex); setSelectedBlockId(null); }} 
                    className={`w-10 h-10 rounded-xl font-black text-xs transition-all ${
                      isActive ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30 scale-110' : 'bg-slate-800 text-gray-400 hover:bg-slate-700'
                    }`}
                    aria-label={p.name} aria-current={isActive ? 'page' : undefined}
                  >
                    {actualIndex + 1}
                  </button>
                );
             })
           }

           {totalPages > (currentGroup * pagesPerPage) + pagesPerPage && (
             <span className="text-slate-300 font-bold px-1 text-xs">...</span>
           )}

           <button 
             aria-label="Következő oldal" disabled={currentPageIndex >= totalPages - 1}
             onClick={(e) => { e.stopPropagation(); setCurrentPageIndex(currentPageIndex + 1); setSelectedBlockId(null); }}
             className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-white disabled:opacity-20 hover:bg-white/10 transition"
           >
             →
           </button>

           <div className="w-px h-6 bg-white/10 mx-1"></div>

           <button 
             onClick={(e) => { e.stopPropagation(); addNewPage(); }} 
             className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-400 font-bold hover:bg-blue-600/40 transition flex items-center justify-center text-lg"
             aria-label="Új oldal hozzáadása"
           >
             +
           </button>
        </div>

      </section>

      <aside aria-label="Tulajdonságok" inert={isSaving || isPageLoading}
        className={`order-2 xl:order-3 min-h-0 min-w-0 max-h-[65dvh] overflow-y-auto border-l border-blue-900/40 bg-[#001529] p-4 xl:block xl:max-h-none ${activeTab === 'settings' ? '' : 'hidden'}`}>
        <div role="region" aria-label="Szerkesztési beállítások" tabIndex={-1}
          ref={panel => {
            settingsPanel.current = panel;
            if (panel && focusBlockSettings.current) {
              focusBlockSettings.current = false;
              panel.focus();
            }
          }}
          className="space-y-6">
          {!selectedBlockId ? (
            <div className="animate-in fade-in duration-300 space-y-6">
              {/* GLOBÁLIS BOLT BEÁLLÍTÁSOK */}
              <div>
                <div className="flex justify-between items-center mb-4 border-b border-white/10 pb-3">
                   <p className="text-xs font-black text-blue-400 uppercase tracking-widest">BOLT BEÁLLÍTÁSAI (STORE JSON)</p>
                </div>
                <div className="space-y-4 bg-white/5 p-5 rounded-xl border border-white/5">
                  <p className="text-[10px] text-gray-400 font-black tracking-[0.2em] mb-2">GLOBÁLIS SZÍNEK</p>
                  <div><label htmlFor="builder-primary" className="text-[10px] text-slate-300 block mb-2 font-bold uppercase">Főszín (Gombok)</label><input id="builder-primary" type="color" value={config.primaryColor} onChange={(e) => { setDirty(true); setConfig({...config, primaryColor: e.target.value}); }} className="w-full h-10 rounded cursor-pointer bg-transparent" /></div>
                  <div><label htmlFor="builder-secondary" className="text-[10px] text-slate-300 block mb-2 font-bold uppercase">Másodlagos Szín</label><input id="builder-secondary" type="color" value={config.secondaryColor} onChange={(e) => { setDirty(true); setConfig({...config, secondaryColor: e.target.value}); }} className="w-full h-10 rounded cursor-pointer bg-transparent" /></div>
                  <div><label htmlFor="builder-background" className="text-[10px] text-slate-300 block mb-2 font-bold uppercase">Alapértelmezett Háttérszín</label><input id="builder-background" type="color" value={config.backgroundColor} onChange={(e) => { setDirty(true); setConfig({...config, backgroundColor: e.target.value}); }} className="w-full h-10 rounded cursor-pointer bg-transparent" /></div>
                </div>
              </div>

              {/* AKTÍV OLDAL (PAGE JSON) BEÁLLÍTÁSOK */}
              {currentPage && (
                <div>
                  <div className="flex justify-between items-center mb-4 border-b border-white/10 pb-3">
                     <p className="text-xs font-black text-purple-400 uppercase tracking-widest">OLDAL BEÁLLÍTÁSAI (PAGE JSON)</p>
                  </div>
                  <div className="space-y-4 bg-white/5 p-5 rounded-xl border border-white/5">
                    <p className="text-[10px] text-gray-400 font-black tracking-[0.2em] mb-2">AKTÍV LAP: {currentPage.name}</p>
                    <div>
                      <label htmlFor="builder-page-background" className="text-[10px] text-slate-300 block mb-2 font-bold uppercase">Oldal Egyedi Háttérszíne</label>
                      <div className="flex gap-2">
                        <input id="builder-page-background"
                          type="color"
                          value={currentPage.settings?.backgroundColor || config.backgroundColor}
                          onChange={(e) => updateCurrentPageSettings('backgroundColor', e.target.value)}
                          className="w-12 h-10 rounded cursor-pointer bg-transparent"
                        />
                        <button
                          onClick={() => updateCurrentPageSettings('backgroundColor', undefined)}
                          className="flex-1 bg-slate-900 border border-white/10 rounded-lg text-[10px] text-gray-400 hover:text-white transition"
                        >
                          Globális használata
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="p-4 bg-blue-500/10 border border-blue-500/30 rounded-xl flex items-start gap-3">
                <span className="text-xl">ℹ️</span>
                <p className="text-xs text-blue-200">Kattints egy elemre a vásznon, hogy itt megjelenjenek a komponens saját beállításai!</p>
              </div>
            </div>
          ) : (
            <div className="animate-in fade-in duration-300">
              <div className="flex justify-between items-center mb-6 border-b border-white/10 pb-4">
                 <p className="text-xs font-semibold text-blue-200">{selectedBlock ? blockLabels[selectedBlock.type] : ''} komponens</p>
                 <button onClick={deselectAll} className="text-xs text-slate-300 hover:text-white">✕ Vissza</button>
              </div>

              <div className="mb-6 space-y-4 bg-white/5 p-4 rounded-xl border border-white/5">
                <div>
                  <label className="text-[10px] text-gray-400 block mb-2 font-bold uppercase">Pozíció / Igazítás</label>
                  <div className="flex gap-1 bg-slate-900 p-1 rounded-lg">
                    <button onClick={() => updateSelectedBlock('textAlign', 'left', true)} className={`flex-1 py-2 text-xs rounded ${selectedBlock?.styles.textAlign === 'left' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:bg-white/5'}`}>Bal</button>
                    <button onClick={() => updateSelectedBlock('textAlign', 'center', true)} className={`flex-1 py-2 text-xs rounded ${selectedBlock?.styles.textAlign === 'center' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:bg-white/5'}`}>Közép</button>
                    <button onClick={() => updateSelectedBlock('textAlign', 'right', true)} className={`flex-1 py-2 text-xs rounded ${selectedBlock?.styles.textAlign === 'right' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:bg-white/5'}`}>Jobb</button>
                  </div>
                </div>
                <div>
                  <label htmlFor="builder-block-background" className="text-[10px] text-gray-400 block mb-2 font-bold uppercase mt-4">Háttérszín</label>
                  <div className="flex gap-2">
                   <input id="builder-block-background" type="color" value={selectedBlock?.styles?.backgroundColor === 'transparent' ? '#000000' : (selectedBlock?.styles?.backgroundColor || '#000000')} onChange={(e) => updateSelectedBlock('backgroundColor', e.target.value, true)} className="w-10 h-10 rounded cursor-pointer bg-transparent" />
                    <button onClick={() => updateSelectedBlock('backgroundColor', 'transparent', true)} className="flex-1 bg-slate-900 border border-white/5 rounded-lg text-xs hover:bg-white/10 transition text-gray-400">Átlátszó</button>
                  </div>
                </div>
              </div>

              {selectedBlock && (
                <div aria-label="Komponensműveletek" role="group" className="grid grid-cols-2 gap-2 text-xs">
                  <button type="button" onClick={() => moveBlock(selectedBlock.id, -1)} className="min-h-10 rounded-lg bg-slate-800">Feljebb</button>
                  <button type="button" onClick={() => moveBlock(selectedBlock.id, 1)} className="min-h-10 rounded-lg bg-slate-800">Lejjebb</button>
                  <button type="button" onClick={() => duplicateBlock(selectedBlock)} className="min-h-10 rounded-lg bg-slate-800">Duplikálás</button>
                  <button type="button" onClick={() => removeBlock(selectedBlock.id)} className="min-h-10 rounded-lg bg-red-950 text-red-200">Törlés</button>
                  {selectedBlock.styles.position === 'absolute' && (
                    <div aria-label="Blokk helyzete a dobozban" role="group" className="col-span-2 grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => nudgeBlock(selectedBlock, 'left', -8)} className="min-h-10 rounded-lg bg-slate-800">Balra</button>
                      <button type="button" onClick={() => nudgeBlock(selectedBlock, 'left', 8)} className="min-h-10 rounded-lg bg-slate-800">Jobbra</button>
                      <button type="button" onClick={() => nudgeBlock(selectedBlock, 'top', -8)} className="min-h-10 rounded-lg bg-slate-800">Felfelé</button>
                      <button type="button" onClick={() => nudgeBlock(selectedBlock, 'top', 8)} className="min-h-10 rounded-lg bg-slate-800">Lefelé</button>
                    </div>
                  )}
                  {selectedBlock.type === 'EMPTY_BOX' && (
                    <button type="button" onClick={() => { setContainerTarget(selectedBlock.id); setActiveTab('blocks'); }}
                      className="col-span-2 min-h-10 rounded-lg bg-blue-900">Blokk hozzáadása a dobozhoz</button>
                  )}
                </div>
              )}
              {selectedBlock?.type === 'HERO' && (
                <div className="space-y-4">
                  <div><label htmlFor="builder-hero-title" className="text-[10px] text-slate-300 block mb-2 font-bold">FŐCÍM</label><textarea id="builder-hero-title" value={selectedBlock.content.title || ''} onChange={(e) => updateSelectedBlock('title', e.target.value)} className="w-full bg-slate-800/40 border-white/5 rounded-lg p-3 text-xs text-white h-20" /></div>
                  <div><label htmlFor="builder-hero-subtitle" className="text-[10px] text-slate-300 block mb-2 font-bold">ALCÍM</label><textarea id="builder-hero-subtitle" value={selectedBlock.content.subtitle || ''} onChange={(e) => updateSelectedBlock('subtitle', e.target.value)} className="w-full bg-slate-800/40 border-white/5 rounded-lg p-3 text-xs text-white h-16" /></div>
                </div>
              )}

              {selectedBlock?.type === 'TEXT' && (
                <div className="space-y-4">
                     <div>
                       <label htmlFor="builder-font" className="text-[10px] text-gray-400 block mb-2 font-bold uppercase">Betűtípus</label>
                       <select id="builder-font"
                         value={selectedBlock.styles.fontFamily || 'sans-serif'}
                         onChange={(e) => updateSelectedBlock('fontFamily', e.target.value, true)}
                         className="w-full bg-slate-900 border border-white/10 rounded p-2 text-xs text-white"
                       >
                         <option value="sans-serif">Sans-Serif (Modern)</option>
                         <option value="serif">Serif (Elegáns)</option>
                         <option value="monospace">Mono (Kód)</option>
                       </select>
                     </div>
                     <div className="flex gap-4">
                       <div className="flex-1">
                         <label htmlFor="builder-text-color" className="text-[10px] text-gray-400 block mb-2 font-bold uppercase">Szövegszín</label>
                         <input id="builder-text-color" type="color" value={selectedBlock.styles.textColor || contrastingText(selectedBlock.styles.backgroundColor === 'transparent' ? activeCanvasBgColor : selectedBlock.styles.backgroundColor || activeCanvasBgColor)} onChange={(e) => updateSelectedBlock('textColor', e.target.value, true)} className="w-full h-10 rounded cursor-pointer bg-transparent" />
                       </div>
                       <div>
                         <label className="text-[10px] text-gray-400 block mb-2 font-bold uppercase">Stílus</label>
                         <div className="flex gap-2">
                            <button onClick={() => updateSelectedBlock('fontWeight', selectedBlock.styles.fontWeight === 'bold' ? 'normal' : 'bold', true)} className={`w-10 h-10 flex items-center justify-center font-black border border-white/10 rounded hover:bg-white/10 ${selectedBlock.styles.fontWeight === 'bold' ? 'bg-blue-600 border-blue-500' : ''}`}>B</button>
                            <button onClick={() => updateSelectedBlock('fontStyle', selectedBlock.styles.fontStyle === 'italic' ? 'normal' : 'italic', true)} className={`w-10 h-10 flex items-center justify-center italic font-serif border border-white/10 rounded hover:bg-white/10 ${selectedBlock.styles.fontStyle === 'italic' ? 'bg-blue-600 border-blue-500' : ''}`}>I</button>
                         </div>
                       </div>
                     </div>
                  <div><label htmlFor="builder-text" className="text-[10px] text-slate-300 block mb-2 font-bold">SZÖVEG TARTALMA</label><textarea id="builder-text" value={selectedBlock.content.text || ''} onChange={(e) => updateSelectedBlock('text', e.target.value)} className="w-full bg-slate-800/40 border-white/5 rounded-lg p-3 text-xs text-white h-48" /></div>
                </div>
              )}

              {selectedBlock?.type === 'BUTTON' && (
                <div><label htmlFor="builder-button" className="text-[10px] text-slate-300 block mb-2 font-bold">GOMB SZÖVEG</label><input id="builder-button" type="text" value={selectedBlock.content.text || ''} onChange={(e) => updateSelectedBlock('text', e.target.value)} className="w-full bg-slate-800/40 border-white/5 rounded-lg p-3 text-xs text-white" /></div>
              )}

              {selectedBlock?.type === 'LOGO' && (
                <div className="space-y-4">
                  <div className="bg-blue-500/10 border border-blue-500/20 p-4 rounded-xl">
                    <label htmlFor="builder-logo" className="text-[10px] text-blue-400 block mb-2 font-bold uppercase">Logó feltöltése</label>
                    <input id="builder-logo" type="file" accept="image/*" onChange={(e) => handleImageUpload(e, 'url')} className="w-full min-w-0 text-xs text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-blue-600 file:text-white cursor-pointer" />
                  </div>
                  <div className="text-center text-xs text-gray-600 font-bold">VAGY</div>
                  <div><label htmlFor="builder-logo-text" className="text-[10px] text-slate-300 block mb-2 font-bold">LOGÓ SZÖVEG</label><input id="builder-logo-text" type="text" value={selectedBlock.content.text || ''} onChange={(e) => updateSelectedBlock('text', e.target.value)} className="w-full bg-slate-800/40 border-white/5 rounded-lg p-3 text-xs text-white" /></div>
                </div>
              )}

              {selectedBlock?.type === 'IMAGE' && (
                <div className="space-y-4">
                   <div className="bg-blue-500/10 border border-blue-500/20 p-4 rounded-xl">
                    <label htmlFor="builder-image-file" className="text-[10px] text-blue-400 block mb-2 font-bold uppercase">Kép feltöltése</label>
                    <input id="builder-image-file" type="file" accept="image/*" onChange={(e) => handleImageUpload(e, 'url')} className="w-full min-w-0 text-xs text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-blue-600 file:text-white cursor-pointer" />
                  </div>
                  <div><label htmlFor="builder-image-caption" className="text-[10px] text-slate-300 block mb-2 font-bold">KÉP ALÁÍRÁS</label><input id="builder-image-caption" type="text" value={selectedBlock.content.caption || ''} onChange={(e) => updateSelectedBlock('caption', e.target.value)} className="w-full bg-slate-800/40 border-white/5 rounded-lg p-3 text-xs text-white" /></div>
                </div>
              )}

              {selectedBlock?.type === 'PRODUCT_GRID' && (
                <div className="space-y-4">
                  <div><label htmlFor="builder-grid-title" className="text-[10px] text-slate-300 block mb-2 font-bold">SZEKCIÓ CÍME</label><input id="builder-grid-title" type="text" value={selectedBlock.content.title || ''} onChange={(e) => updateSelectedBlock('title', e.target.value)} className="w-full bg-slate-800/40 border-white/5 rounded-lg p-3 text-xs text-white" /></div>
                  <div>
                    <label className="text-[10px] text-slate-300 block mb-2 font-bold uppercase">Megjelenítendő termékek</label>
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                      {products.length === 0 ? (
                        <p className="text-xs text-slate-300 py-4 text-center border border-dashed border-white/10 rounded-lg">Még nincs termék a boltodban.</p>
                      ) : (
                        products.map(p => (
                          <label key={p.id} className="flex items-center gap-3 p-2 bg-white/5 border border-white/5 rounded-lg cursor-pointer hover:bg-white/10 transition">
                            <input type="checkbox" checked={(selectedBlock.content.productIds || []).includes(p.id)} onChange={(e) => {
                              const current = selectedBlock.content.productIds || [];
                              updateSelectedBlock('productIds', e.target.checked ? [...current, p.id] : current.filter((id: string) => id !== p.id));
                            }} className="rounded bg-slate-900 w-4 h-4 cursor-pointer" />
                            <span className="text-xs text-white truncate flex-1">{p.name}</span>
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {selectedBlock?.type === 'NAV' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-[10px] text-gray-400 font-bold uppercase">Menü Linkek</label>
                    <button
                      onClick={() => {
                        const newLinks = [...(selectedBlock.content.links || []), { id: `link-${Date.now()}`, text: 'Új Link', targetPageId: null }];
                        updateSelectedBlock('links', newLinks);
                      }}
                      className="bg-blue-600/20 text-blue-400 px-2 py-1 rounded text-[10px] font-bold hover:bg-blue-600 hover:text-white transition"
                    >+ HOZZÁAD</button>
                  </div>

                  <div className="space-y-2">
                    {(selectedBlock.content.links || []).map((link: any, index: number) => (
                      <div key={link.id} className="flex gap-2 items-center bg-slate-800/40 p-2 rounded-lg border border-white/5">
                        <span className="text-[10px] text-slate-300 w-4 text-center">{index + 1}.</span>
                        <input
                          type="text"
                          value={link.text || ''}
                          onChange={(e) => {
                            const newLinks = [...selectedBlock.content.links];
                            newLinks[index].text = e.target.value;
                            updateSelectedBlock('links', newLinks);
                          }}
                          className="flex-1 bg-transparent border-none focus:outline-none text-xs text-white"
                        />
                        <button
                          onClick={() => {
                            const newLinks = selectedBlock.content.links.filter((l: any) => l.id !== link.id);
                            updateSelectedBlock('links', newLinks);
                          }}
                          className="text-slate-300 hover:text-red-500 px-2 text-xs transition"
                          title="Törlés"
                        >✕</button>
                      </div>
                    ))}
                    {(selectedBlock.content.links || []).length === 0 && (
                      <p className="text-xs text-slate-300 italic text-center py-2">Nincsenek linkek a menüben.</p>
                    )}
                  </div>
                </div>
              )}

            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
