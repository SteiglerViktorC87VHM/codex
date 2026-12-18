'use client';
import BuilderVideo from '@/src/components/BuilderVideo';
import BuilderDesignSettings from '@/src/components/BuilderDesignSettings';
import { contrastingText } from "@/src/lib/contrast";
import { API_URL } from "../../../../lib/api-base";
import { BuilderBlock, noBuilderSelection, type BuilderBlockActions, type BuilderPreviewProduct } from "@/src/components/BuilderBlock";
import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useParams } from 'next/navigation';
import ForbiddenAccess from '../../../../components/ForbiddenAccess';
import { blockToComponentPayload, builderBlockLabel, componentToBlock, contentBlockTypes, flowSizeValue, isBuilderBlockType, isContentBlock, syncBlockDimensions } from '@/src/lib/builder-blocks';
import { useStoreReviews } from '@/src/components/StoreReviews';
import { blockPlacement, builderGuide, builderPixels, layerOf, managedCanvasHeight, reorderLayers } from '@/src/lib/builder-layout';
import type { BuilderBlockType, BuilderDevice, BuilderDeviceStyles, BuilderReviewOptions, ReviewDisplayField, PageBlock, StoredComponent } from '@/src/lib/builder-blocks';

import { discardBuilderDraft, listBuilderDrafts, readBuilderDraft, type BuilderStoreConfig as StoreConfig, type BuilderPage as Page, type BuilderPageSettings as PageSettings, type DraftContent, type DraftInfo } from '@/src/lib/builder-drafts';
import { BuilderHistory } from '@/src/lib/builder-history';
import { useBuilderDraft } from '@/src/lib/use-builder-draft';
import { ProductPicker } from '@/src/components/ProductPicker';
import { catalogCardIds } from '@/src/lib/catalog-card-ids';



function readPreviewCards(value: unknown): (BuilderPreviewProduct & { createdAt: string })[] {
  if (!Array.isArray(value)) throw new Error('Érvénytelen termékkártya-adatok.');
  const cards: unknown[] = value;
  return cards.map(card => {
    if (typeof card !== 'object' || card === null || !('id' in card) || typeof card.id !== 'string' ||
        !('name' in card) || typeof card.name !== 'string' || !('price' in card) ||
        (typeof card.price !== 'number' && typeof card.price !== 'string') ||
        !('createdAt' in card) || typeof card.createdAt !== 'string') {
      throw new Error('Érvénytelen termékkártya.');
    }
    const compareAtPrice = 'compareAtPrice' in card && (typeof card.compareAtPrice === 'number' ||
      typeof card.compareAtPrice === 'string') ? card.compareAtPrice : null;
    return {
      id: card.id, name: card.name, price: card.price, compareAtPrice, createdAt: card.createdAt,
      imageUrl: 'imageUrl' in card && typeof card.imageUrl === 'string' ? card.imageUrl : null,
      category: 'categoryName' in card && typeof card.categoryName === 'string' ? card.categoryName : undefined,
    };
  });
}

function findSelectionPath(blocks: PageBlock[], id: string): string[] | undefined {
  for (const block of blocks) {
    if (block.id === id) return [id];
    const nested = block.children && findSelectionPath(block.children, id);
    if (nested) return [block.id, ...nested];
  }
}

export default function StoreBuilderPage() {
  const params = useParams();
  const currentStoreId = String(params.storeId).toLowerCase();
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
  
  const [products, setProducts] = useState<BuilderPreviewProduct[]>([]);
  const [previewError, setPreviewError] = useState('');
  const [previewRetry, setPreviewRetry] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const fetchBuilder = async (url: string, options: RequestInit = {}) => {
    if (admittedToken.current && localStorage.getItem('token') !== admittedToken.current) {
      window.location.reload();
      throw new DOMException('Session changed', 'AbortError');
    }
    const response = await fetch(url, { ...options, cache: 'no-store' });
    options.signal?.throwIfAborted();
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
  const [session, setSession] = useState<{ actorId: string; revision: string } | null>(null);
  const [drafts, setDrafts] = useState<DraftInfo[]>([]);
  const [draftError, setDraftError] = useState('');
  const [editedPages, setEditedPages] = useState<Set<string>>(new Set());
  const [configEdited, setConfigEdited] = useState(false);
  const [baseRevision, setBaseRevision] = useState('');
  const [publishConflict, setPublishConflict] = useState(false);
  const [lastPublished, setLastPublished] = useState<number | null>(null);
  const [online, setOnline] = useState(true);
  const [readingImage, setReadingImage] = useState(false);
  const history = useRef(new BuilderHistory());
  const clipboard = useRef<{ scope: string; block: PageBlock } | null>(null);
  const admittedToken = useRef<string | null>(null);
  const imageReaders = useRef(new Set<FileReader>());
  const dirty = configEdited || editedPages.size > 0;
  const draftScope = session && !isForbidden ? `${session.actorId}:${currentStoreId}` : null;
  const revisionUrl = `${API_URL}/component/store/${currentStoreId}/builder-revision`;

  const [containerTarget, setContainerTarget] = useState<string | null>(null);
  const blockSequence = useRef(0);
  const canvas = useRef<HTMLDivElement>(null);
  const settingsPanel = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<BuilderDevice>('desktop');
  const [snap, setSnap] = useState(false);
  const [guides, setGuides] = useState(false);
  const [alignmentGuides, setAlignmentGuides] = useState(false);
  const [showLayers, setShowLayers] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [groupSelection, setGroupSelection] = useState<{ pageId: string; anchor: string; ids: string[] } | null>(null);
  const dragTarget = useRef<HTMLElement | null>(null);
  const alignmentSource = useRef<{ element: HTMLElement; x: number; y: number; width: number; height: number } | null>(null);
  const alignmentTarget = useRef<{ area: HTMLElement; xs: number[]; ys: number[] } | null>(null);
  const saving = useRef(false);
  const focusBlockSettings = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [toastState, setToastState] = useState<{msg: string, type: 'success' | 'error', durationMs: number} | null>(null);

  useEffect(() => {
    if (!toastState) return;
    const timer = setTimeout(() => setToastState(current => current === toastState ? null : current), toastState.durationMs);
    return () => clearTimeout(timer);
  }, [toastState]);

  const [pages, setPages] = useState<Page[]>([]);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  
  const currentPage = pages[currentPageIndex];
  const pageBlocks = currentPage?.blocks || [];
  const activePageId = currentPage?.id;
  const activePageLoaded = currentPage?.isLoaded;
  const groupIds = viewport === 'desktop' && groupSelection?.pageId === activePageId &&
    groupSelection?.anchor === selectedBlockId ? groupSelection.ids : noBuilderSelection;

  useLayoutEffect(() => {
    if (groupIds.length < 2) return;
    const elements = groupIds.map(id => document.getElementById(id))
      .filter(element => element && canvas.current?.contains(element));
    for (const element of elements) element?.setAttribute('data-builder-group-selected', '');
    return () => {
      for (const element of elements) element?.removeAttribute('data-builder-group-selected');
    };
  }, [groupIds, pageBlocks]);
  const previewKey = useMemo(() => catalogCardIds(currentPage?.blocks ?? []).sort().join(','), [currentPage?.blocks]);

  useEffect(() => {
    if (!activePageLoaded || !previewKey || !storeId || isForbidden) return;
    const controller = new AbortController();
    const ids = previewKey.split(',');
    const load = async () => {
      try {
        const cards: ReturnType<typeof readPreviewCards> = [];
        for (let offset = 0; offset < ids.length; offset += 100) {
          const response = await fetch(`${API_URL}/store/${storeId}/catalog-cards?includeCategory=true`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ids.slice(offset, offset + 100) }), signal: controller.signal,
          });
          if (!response.ok) throw new Error('A termékelőnézet nem elérhető.');
          cards.push(...readPreviewCards(await response.json()));
        }
        if (controller.signal.aborted) return;
        cards.sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
        setProducts(cards);
        setPreviewError('');
      } catch {
        if (!controller.signal.aborted) setPreviewError(previewKey);
      }
    };
    void load();
    return () => controller.abort();
  }, [activePageLoaded, previewKey, storeId, previewRetry, isForbidden]);

  const isPageLoading = Boolean(activePageId && !activePageLoaded);
  const draftSnapshot = useMemo<DraftContent | null>(() => dirty ? {
    revision: baseRevision,
    config: configEdited ? config : undefined,
    pages: pages.filter(page => editedPages.has(page.id)),
    activePageId,
  } : null, [dirty, baseRevision, configEdited, config, pages, editedPages, activePageId]);
  const draft = useBuilderDraft(draftScope, draftSnapshot);
  const unsafeNavigation = draft.hasPending || readingImage;
  const restoreStale = Boolean(session && baseRevision && baseRevision !== session.revision);
  const markPageEdited = (id: string) => setEditedPages(previous =>
    previous.has(id) ? previous : new Set([...previous, id]));

  useEffect(() => {
    const syncNetwork = () => setOnline(navigator.onLine);
    const observeIdentity = () => {
      if (admittedToken.current && localStorage.getItem('token') !== admittedToken.current) {
        window.location.reload();
      }
    };
    syncNetwork();
    window.addEventListener('online', syncNetwork);
    window.addEventListener('offline', syncNetwork);
    window.addEventListener('storage', observeIdentity);
    const readers = imageReaders.current;
    return () => {
      window.removeEventListener('online', syncNetwork);
      window.removeEventListener('offline', syncNetwork);
      window.removeEventListener('storage', observeIdentity);
      for (const reader of readers) {
        reader.onloadend = null;
        reader.abort();
      }
      readers.clear();
    };
  }, []);


  const [navSourceId, setNavSourceId] = useState<string | null>(null);

  // --- LAPOZÓ LOGIKA (PAGINATION) ---
  const pagesPerPage = 5;
  const totalPages = pages.length;
  const currentGroup = Math.floor(currentPageIndex / pagesPerPage);

  const readBlockDimensions = (id: string) => viewport === 'desktop' ? document.getElementById(id)?.style : undefined;

  const slugify = (text: string) =>
    text
      .toString()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '') || `page-${Date.now()}`;

  // Okosított State Frissítő: Megakadályozza a méretvesztést
  const setPageBlocks = (updater: PageBlock[] | ((prev: PageBlock[]) => PageBlock[]), group?: string, track = true) => {
    if (saving.current || !activePageLoaded || !activePageId) return;
    if (track) history.current.record(activePageId, pageBlocks, group);
    markPageEdited(activePageId);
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

  const moveHistory = (direction: 'undo' | 'redo') => {
    if (!currentPage?.isLoaded || saving.current || imageReaders.current.size) return;
    const restored = history.current[direction](currentPage.id, currentPage.blocks);
    if (!restored) return;
    setPageBlocks(restored, undefined, false);
    if (selectedBlockId && !findBlockById(restored, selectedBlockId)) setSelectedBlockId(null);
    setContainerTarget(null);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.isComposing || event.repeat ||
          (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="textbox"], dialog[open]'))) return;
      if (!currentPage?.isLoaded || !draftScope || saving.current || imageReaders.current.size) return;
      const key = event.key.toLowerCase();
      if (key === 'escape' && selectedBlockId) {
        event.preventDefault();
        setSelectedBlockId(null);
        setGroupSelection(null);
        setContainerTarget(null);
        canvas.current?.focus();
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        moveHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo');
        return;
      }
      if (key === 's') {
        event.preventDefault();
        void handleSave();
        return;
      }
      const block = selectedBlockId ? findBlockById(pageBlocks, selectedBlockId) : undefined;
      if (key === 'd' && block) {
        event.preventDefault();
        duplicateBlock(block);
      }
      if (key === 'v' && clipboard.current?.scope === draftScope) {
        event.preventDefault();
        insertCopy(clipboard.current.block, block?.id);
      }
      if ((key === 'c' || key === 'x') && block && window.getSelection()?.isCollapsed !== false) {
        event.preventDefault();
        if (key === 'x' && !removeBlock(block.id)) return;
        clipboard.current = { scope: draftScope, block };
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // --- 1. LÉPÉS: BOLT ÉS OLDALAK LISTÁJÁNAK BETÖLTÉSE ---
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const { signal } = controller;
    const loadActiveStoreAndPages = async () => {
      try {
        setIsLoading(true);
        const token = localStorage.getItem('token');
        if (!token) { window.location.href = '/login'; return; }

        const headers = { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        };

        // The revision endpoint authorizes the editor before public data is loaded.
        const revisionResponse = await fetchBuilder(revisionUrl, { headers, signal });
        if (!revisionResponse.ok) throw new Error('A Builder-verzió nem érhető el.');
        const admitted = await revisionResponse.json() as { actorId: string; revision: string };
        if (!active) return;
        let revision = admitted.revision;
        admittedToken.current = token;

        const [storeRes, pagesRes] = await Promise.all([
          fetchBuilder(`${API_URL}/store/${currentStoreId}?includeProducts=false`, { headers, signal }),
          fetchBuilder(`${API_URL}/page/store/${currentStoreId}`, { headers, signal }),
        ]);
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

        // 1/B: Bolt oldalainak lekérése a külön Page végpontról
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
              headers: { ...headers, 'X-Builder-Revision': revision },
              signal,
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
              const syncRes = await fetchBuilder(`${API_URL}/component/store/${activeStore.id}/builder`, {
                method: 'PUT',
                headers: { ...headers, 'X-Builder-Revision': createdHome.revision },
                signal,
                body: JSON.stringify({ config: {}, pages: [{
                  id: createdHome.id, title: createdHome.title, slug: createdHome.slug,
                  components: [blockToComponentPayload(defaultHeroBlock, 0, createdHome.id)],
                }] }),
              });

              if (!syncRes.ok) throw new Error("A főoldal mentése sikertelen.");
              const synced = await syncRes.json();
              if (!active) return;
              revision = synced.revision;
              const syncedComponents = synced.pages[0].components;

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
        try {
          const existing = await listBuilderDrafts(`${admitted.actorId}:${currentStoreId}`);
          if (active) setDrafts(existing);
        } catch {
          if (active) setDraftError('A böngésző helyi vázlattárolója nem érhető el.');
        }
        if (active) {
          setSession({ actorId: admitted.actorId, revision });
          setBaseRevision(revision);
        }
      } catch (error: any) {
        if (active && error?.status !== 403) setLoadError(true);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    loadActiveStoreAndPages();
    return () => { active = false; controller.abort(); };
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
    if (!unsafeNavigation) return;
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
    const beforeSignOut = (event: Event) => {
      if (!window.confirm('Van még helyben sem mentett Builder-módosításod. Biztosan kijelentkezel?')) {
        event.preventDefault();
      } else {
        void draft.flush(false);
      }
    };
    window.addEventListener('before-store-signout', beforeSignOut);
    document.addEventListener('click', followLink, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('before-store-signout', beforeSignOut);
      document.removeEventListener('click', followLink, true);
    };
  }, [unsafeNavigation, draft.flush]);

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

  const setRevision = (revision: string) => {
    setSession(previous => previous ? { ...previous, revision } : null);
    setBaseRevision(revision);
  };

  const reportConflict = (response: Response) => {
    if (response.status !== 409) return false;
    setPublishConflict(true);
    return true;
  };

  const restoreDraft = async (info: DraftInfo) => {
    if (!draftScope || !session || dirty || saving.current) return;
    saving.current = true;
    setIsSaving(true);
    try {
      const currentToken = localStorage.getItem('token');
      if (currentToken !== admittedToken.current) {
        window.location.reload();
        return;
      }
      const access = await fetchBuilder(revisionUrl, { headers: { Authorization: `Bearer ${currentToken}` } });
      if (!access.ok) throw new Error('A hozzáférés ellenőrzése sikertelen.');
      const current = await access.json();
      if (current.actorId !== session.actorId || current.revision !== session.revision) {
        setDraftError('A szerverállapot megváltozott. A vázlat megnyitása előtt frissítsd az oldalt.');
        return;
      }
      const content = await readBuilderDraft(draftScope, info);
      if (admittedToken.current !== localStorage.getItem('token')) {
        window.location.reload();
        return;
      }
      if (!content) {
        setDrafts(await listBuilderDrafts(draftScope));
        throw new Error('A vázlat időközben megváltozott vagy lejárt.');
      }
      if (content.pages.some(page => !pages.some(serverPage => serverPage.id === page.id))) {
        setDraftError('A vázlat egyik oldala már nem érhető el. A vázlat letölthető az adatok megőrzéséhez.');
        return;
      }
      const byId = new Map(content.pages.map(page => [page.id, page]));
      setPages(previous => previous.map(page => byId.get(page.id) ?? page));
      const restoredIndex = pages.findIndex(page => page.id === content.activePageId);
      if (restoredIndex >= 0) setCurrentPageIndex(restoredIndex);
      if (content.config) setConfig(content.config);
      setConfigEdited(Boolean(content.config));
      setEditedPages(new Set(byId.keys()));
      setBaseRevision(content.revision);
      setSelectedBlockId(null);
      setContainerTarget(null);
      history.current.reset();
      draft.source.current = info;
      setDrafts([]);
      setDraftError('');
    } catch (error) {
      setDraftError(error instanceof TypeError ? 'A vázlat megnyitásához ellenőrizni kell a hozzáférést. Próbáld újra online.'
        : error instanceof Error && !(error instanceof DOMException) ? error.message : 'A vázlat nem nyitható meg.');
    } finally { saving.current = false; setIsSaving(false); }
  };

  const discardDraft = async (info: DraftInfo) => {
    if (!draftScope || !window.confirm('Végleg elveted ezt a böngészőben tárolt vázlatot?')) return;
    try {
      const deleted = await discardBuilderDraft(draftScope, info);
      setDrafts(await listBuilderDrafts(draftScope));
      setDraftError(deleted ? '' : 'A vázlat időközben megváltozott.');
    } catch { setDraftError('A helyi vázlatot nem sikerült törölni.'); }
  };

  const downloadDraft = async (info?: DraftInfo) => {
    try {
      if (info) {
        const access = await fetchBuilder(revisionUrl, {
          headers: { Authorization: `Bearer ${admittedToken.current}` },
        });
        if (!access.ok) throw new Error('A hozzáférés ellenőrzése sikertelen.');
      }
      const content = info && draftScope ? await readBuilderDraft(draftScope, info) : draftSnapshot;
      if (!content) return;
      const link = document.createElement('a');
      const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(content)], { type: 'application/json' }));
      try {
        link.href = objectUrl;
        link.download = 'builder-vazlat.json';
        link.click();
      } finally { URL.revokeObjectURL(objectUrl); }
    } catch { setDraftError('A vázlat nem tölthető le.'); }
  };

  // --- 3. LÉPÉS: MENTÉS (STORE CONFIG + PAGE SETTINGS + COMPONENT SYNC) ---
  const handleSave = async () => {
    if (!storeId || !baseRevision || !currentPage || !activePageLoaded || saving.current ||
        imageReaders.current.size || publishConflict || restoreStale || !online) return;
    saving.current = true;
    setIsSaving(true);

    void draft.flush();
    const pagesToSave = pages.map((page, index) => index === currentPageIndex
      ? { ...page, blocks: syncBlockDimensions(page.blocks, readBlockDimensions) }
      : page);
    setPages(pagesToSave);

    const token = localStorage.getItem('token');
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      'X-Builder-Revision': baseRevision,
    };

    try {
      const response = await fetchBuilder(`${API_URL}/component/store/${storeId}/builder`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          config: configEdited ? config : {},
          pages: pagesToSave.filter(page => page.isLoaded && editedPages.has(page.id)).map(page => ({
            id: page.id,
            title: page.name,
            slug: page.slug || slugify(page.name),
            settings: page.settings,
            components: page.blocks.map((block, index) => blockToComponentPayload(block, index, page.id)),
          })),
        }),
      });
      if (reportConflict(response)) return;
      if (!response.ok) {
        throw new Error(response.status === 413
          ? 'A mentendő tartalom túl nagy. Csökkentsd a képek méretét.'
          : 'Nem sikerült menteni a boltot. A módosítások megtartásával újrapróbálhatod.');
      }

      const result = await response.json() as { revision: string; pages: { id: string; components: StoredComponent[] }[] };
      const savedPages = new Map(result.pages.map(page => [page.id, page.components]));
      const updatedPagesState = pagesToSave.map(page => {
        const components = savedPages.get(page.id);
        return components ? { ...page, blocks: components.map(componentToBlock) } : page;
      });
      setPages(current => current === pagesToSave ? updatedPagesState : current);
      setRevision(result.revision);
      setEditedPages(new Set());
      setConfigEdited(false);
      setLastPublished(Date.now());
      history.current.reset();
      void draft.clearPublished();
      setContainerTarget(null);
      if (selectedBlockId && selectedBlockId.startsWith('block-')) {
        setSelectedBlockId(null);
      }
      setToastState({ msg: '🎉 Az oldal és a komponensek sikeresen mentve az adatbázisba!', type: 'success', durationMs: 3000 });
    } catch (error: any) {
      if (error?.status === 403) return;
      console.error(error);
      setToastState({ msg: error instanceof TypeError
        ? 'Megszakadt a kapcsolat. A mentés eredménye bizonytalan. A módosításokat újra mentheted.'
        : error.message || 'A mentés sikertelen.', type: 'error', durationMs: 5000 });
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  // --- ÚJ OLDAL LÉTREHOZÁSA AZ ADATBÁZISBAN ---
  const addNewPage = async () => {
    if (!storeId || !baseRevision || saving.current || imageReaders.current.size ||
        publishConflict || restoreStale || !online) return;
    saving.current = true;
    setIsSaving(true);
    try {
      const token = localStorage.getItem('token');
      const newPageTitle = `Új lap ${pages.length + 1}`;
      const res = await fetchBuilder(`${API_URL}/page`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'X-Builder-Revision': baseRevision,
        },
        body: JSON.stringify({
          title: newPageTitle,
          slug: `${slugify(newPageTitle)}-${Date.now().toString().slice(-4)}`,
          isHome: false,
          storeId: storeId,
          settings: { backgroundColor: config.backgroundColor }
        })
      });

      if (reportConflict(res)) return;
      if (!res.ok) throw new Error('Az oldal létrehozása sikertelen.');
      {
        const createdPage = await res.json();
        setRevision(createdPage.revision);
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
        setToastState({ msg: `📄 "${newPageObj.name}" oldal létrehozva!`, type: 'success', durationMs: 2500 });
      }
    } catch (err: any) {
      if (err?.status === 403) return;
      setToastState({ msg: 'Az oldal létrehozása sikertelen.', type: 'error', durationMs: 5000 });
    } finally { saving.current = false; setIsSaving(false); }
  };

  // --- AKTÍV OLDAL TÖRLÉSE AZ ADATBÁZISBÓL ---
  const deleteCurrentPage = async () => {
    if (!baseRevision || saving.current || imageReaders.current.size || publishConflict || restoreStale || !online) return;
    if (!currentPage || pages.length <= 1) {
      alert("Az utolsó oldalt nem törölheted ki!");
      return;
    }
    if (!confirm(`Biztosan törölni szeretnéd a(z) "${currentPage.name}" oldalt és minden rajta lévő komponenst?`)) {
      return;
    }

    saving.current = true;
    setIsSaving(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetchBuilder(`${API_URL}/page/${currentPage.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, 'X-Builder-Revision': baseRevision },
      });

      if (reportConflict(res)) return;
      if (!res.ok) throw new Error('Az oldal törlése sikertelen.');
      {
        const result = await res.json();
        setRevision(result.revision);
        const remainingEdited = new Set(editedPages);
        remainingEdited.delete(currentPage.id);
        setEditedPages(remainingEdited);
        if (!remainingEdited.size && !configEdited) void draft.clearPublished();
        const remainingPages = pages.filter((_, idx) => idx !== currentPageIndex);
        setPages(remainingPages);
        setCurrentPageIndex(Math.max(0, currentPageIndex - 1));
        setSelectedBlockId(null);
        setToastState({ msg: '🗑️ Oldal sikeresen törölve!', type: 'success', durationMs: 2500 });
      }
    } catch (err: any) {
      if (err?.status === 403) return;
      setToastState({ msg: 'Az oldal törlése sikertelen.', type: 'error', durationMs: 5000 });
    } finally { saving.current = false; setIsSaving(false); }
  };

  const updatePageName = (newName: string) => {
    const updatedPages = [...pages];
    if (!updatedPages[currentPageIndex] || !activePageLoaded || saving.current) return;
    markPageEdited(updatedPages[currentPageIndex].id);
    updatedPages[currentPageIndex] = {
      ...updatedPages[currentPageIndex],
      name: newName,
      slug: updatedPages[currentPageIndex].isHome ? 'home' : slugify(newName),
    };
    setPages(updatedPages);
  };

  const updateCurrentPageSettings = (key: keyof PageSettings, value: any) => {
    if (!activePageId || !activePageLoaded || saving.current) return;
    markPageEdited(activePageId);
    setPages(prev => prev.map((p, idx) =>
      idx === currentPageIndex
        ? { ...p, settings: { ...p.settings, [key]: value } }
        : p
    ));
  };

  const handleDragStart = (e: React.DragEvent, blockType: BuilderBlockType) => e.dataTransfer.setData('blockType', blockType);
  const setDragTarget = (target: HTMLElement | null) => {
    if (dragTarget.current === target) return;
    dragTarget.current?.removeAttribute('data-drag-over');
    target?.setAttribute('data-drag-over', '');
    dragTarget.current = target;
  };

  const clearAlignment = () => {
    const area = alignmentTarget.current?.area;
    area?.removeAttribute('data-builder-alignment');
    area?.style.removeProperty('--builder-guide-x');
    area?.style.removeProperty('--builder-guide-y');
    alignmentTarget.current = null;
  };

  const startAlignment = (event: React.DragEvent<HTMLDivElement>) => {
    const element = event.target;
    if (!alignmentGuides || !(element instanceof HTMLElement) || !element.hasAttribute('data-builder-groupable') ||
        (groupIds.length > 1 && groupIds.includes(element.id))) return;
    const rect = element.getBoundingClientRect();
    alignmentSource.current = { element, x: event.clientX - rect.left, y: event.clientY - rect.top,
      width: rect.width, height: rect.height,
    };
  };

  const alignment = (area: HTMLElement | null, clientX: number, clientY: number) => {
    const source = alignmentSource.current;
    if (!area || !source || source.element.contains(area)) {
      clearAlignment();
      return;
    }
    if (alignmentTarget.current?.area !== area) {
      clearAlignment();
      const xs = [0, area.clientWidth / 2, area.clientWidth];
      const ys = [0];
      for (const sibling of area.children) {
        if (!(sibling instanceof HTMLElement) || sibling === source.element ||
            !sibling.hasAttribute('data-block-type') || !sibling.offsetWidth) continue;
        const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = sibling;
        xs.push(left, left + width / 2, left + width);
        ys.push(top, top + height / 2, top + height);
      }
      alignmentTarget.current = { area, xs, ys };
    }
    const bounds = area.getBoundingClientRect();
    const x = builderGuide(clientX - bounds.left - source.x, source.width, alignmentTarget.current.xs);
    const y = builderGuide(clientY - bounds.top - source.y, source.height, alignmentTarget.current.ys);
    return { x, y };
  };

  const finishDrag = () => {
    setDragTarget(null);
    clearAlignment();
    alignmentSource.current = null;
  };

  const handleDragOverCanvas = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const box = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-builder-dropbox]') : null;
    setDragTarget(box ?? event.currentTarget);
    if (!alignmentSource.current) return;
    const area = box ?? event.currentTarget.querySelector<HTMLElement>('[data-builder-root]');
    const match = alignment(area, event.clientX, event.clientY);
    area?.toggleAttribute('data-builder-alignment', Boolean(!snap && (match?.x || match?.y)));
    for (const axis of ['x', 'y'] as const) {
      const guide = match?.[axis];
      if (guide && !snap) area?.style.setProperty(`--builder-guide-${axis}`, `${guide.line}px`);
      else area?.style.removeProperty(`--builder-guide-${axis}`);
    }
  };

  const handleDragLeaveCanvas = (event: React.DragEvent<HTMLDivElement>) => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
      setDragTarget(null);
      clearAlignment();
    }
  };

  function findBlockById(blocks: PageBlock[], id: string): PageBlock | undefined {
    for (const block of blocks) {
      if (block.id === id) return block;
      const found = block.children && findBlockById(block.children, id);
      if (found) return found;
    }
    return undefined;
  }

  const insertInContainer = (blocks: PageBlock[], parentId: string, child: PageBlock, before?: string): PageBlock[] =>
    editSiblings(blocks, parentId, (items, index) => {
      const parent = items[index];
      const children = parent.children ?? [];
      const position = children.findIndex(item => item.id === before);
      return items.with(index, { ...parent, children: children.toSpliced(position < 0 ? children.length : position, 0, child) });
    });

  const snapped = (position: number) => Math.round(position / (snap ? 8 : 1)) * (snap ? 8 : 1);

  const moveGroup = (event: React.DragEvent, id: string, area: Element | null) => {
    if (!(area instanceof HTMLElement)) return;
    const positions = new Map<string, { left: number; top: number }>();
    let minX = -Infinity;
    let maxX = Infinity;
    let minY = -Infinity;
    for (const memberId of groupIds) {
      const element = document.getElementById(memberId);
      if (!element || element.parentElement !== area || !element.hasAttribute('data-builder-groupable')) return;
      const { offsetLeft: left, offsetTop: top, offsetWidth: width } = element;
      minX = Math.max(minX, -left);
      maxX = Math.min(maxX, area.clientWidth - left - width);
      minY = Math.max(minY, -top);
      positions.set(memberId, { left, top });
    }
    const source = positions.get(id);
    if (!source) return;
    const { left, top } = area.getBoundingClientRect();
    const x = snapped(event.clientX - left - (Number(event.dataTransfer.getData('offsetX')) || 0)) - source.left;
    const y = snapped(event.clientY - top - (Number(event.dataTransfer.getData('offsetY')) || 0)) - source.top;
    const dx = Math.max(minX, Math.min(Math.max(0, maxX), x));
    const dy = Math.max(minY, y);
    if (!dx && !dy) return;
    setPageBlocks(previous => editSiblings(previous, id, siblings => siblings.map(block => {
      const position = positions.get(block.id);
      if (!position) return block;
      return { ...block, styles: { ...block.styles, left: `${position.left + dx}px`, top: `${position.top + dy}px` } };
    })));
  };

  const handleDrop = (e: React.DragEvent, parentId: string | null = null) => {
    e.preventDefault(); e.stopPropagation();
    const destination = parentId && e.currentTarget instanceof HTMLElement ? e.currentTarget
      : canvas.current?.querySelector<HTMLElement>('[data-builder-root]') ?? null;
    const aligned = alignmentSource.current && !snap ? alignment(destination, e.clientX, e.clientY) : undefined;
    finishDrag();
    if (!activePageLoaded || saving.current) return;
    const blockType = e.dataTransfer.getData('blockType');
    const existingBlockId = e.dataTransfer.getData('existingBlockId');

    if (groupIds.length > 1 && groupIds.includes(existingBlockId)) {
      moveGroup(e, existingBlockId, destination);
      return;
    }
    const syncedBlocks = syncBlockDimensions(pageBlocks, readBlockDimensions);

    if (existingBlockId) {
      const block = findBlockById(syncedBlocks, existingBlockId);
      if (!block || block.styles.positionLocked) return;
      const atRoot = syncedBlocks.some(item => item.id === existingBlockId);
      const free = blockPlacement(block, !atRoot) === 'free';
      const remaining = editSiblings(syncedBlocks, existingBlockId, (items, index) =>
        items.filter((_, position) => position !== index));
      if (parentId) {
        const target = findBlockById(remaining, parentId);
        if (!target || target.type !== 'EMPTY_BOX') return;
        const sameParent = findBlockById(syncedBlocks, parentId)?.children?.some(item => item.id === existingBlockId);
        const area = e.currentTarget.getBoundingClientRect();
        const offset = (axis: string) => Number(e.dataTransfer.getData(axis)) || 0;
        const left = `${Math.max(0, aligned?.x?.position ?? snapped(e.clientX - area.left - offset('offsetX')))}px`;
        const top = `${Math.max(0, aligned?.y?.position ?? snapped(e.clientY - area.top - offset('offsetY')))}px`;
        if (free && viewport !== 'desktop') {
          if (!sameParent) return;
          const responsive = block.styles.responsive ?? {};
          const styles = { ...block.styles,
            responsive: { ...responsive, [viewport]: { ...responsive[viewport], left, top } },
          };
          setPageBlocks(editSiblings(syncedBlocks, existingBlockId, (items, index) => items.with(index, { ...block, styles })));
          return;
        }
        if (free && sameParent) {
          const styles = { ...block.styles, left, top };
          setPageBlocks(editSiblings(syncedBlocks, existingBlockId, (items, index) => items.with(index, { ...block, styles })));
          return;
        }
        const styles = free
          ? { ...block.styles, layoutMode: 'free' as const, position: 'absolute' as const, left, top, margin: '0' }
          : { ...block.styles, layoutMode: 'flow' as const, position: 'relative' as const, left: undefined, top: undefined, margin: undefined };
        const targetBlock = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-block-type]') : null;
        const sibling = targetBlock?.parentElement === e.currentTarget ? targetBlock : null;
        const siblings = target.children ?? [];
        const targetIndex = siblings.findIndex(item => item.id === sibling?.id);
        const bounds = sibling?.getBoundingClientRect();
        const before = !free && bounds && targetIndex >= 0
          ? siblings[targetIndex + Number(e.clientY >= bounds.top + bounds.height / 2)]?.id
          : undefined;
        setPageBlocks(insertInContainer(remaining, parentId, { ...block, styles }, before));
      } else {
        if (free) {
          if (!atRoot && viewport !== 'desktop') return;
          const root = destination?.getBoundingClientRect();
          if (!root) return;
          const offset = (axis: string) => Number(e.dataTransfer.getData(axis)) || 0;
          const left = Math.max(0, aligned?.x?.position ?? snapped(e.clientX - root.left - offset('offsetX')));
          const top = Math.max(0, aligned?.y?.position ?? snapped(e.clientY - root.top - offset('offsetY')));
          const styles = { ...block.styles, position: 'absolute' as const, left: `${left}px`, top: `${top}px`, margin: '0' };
          if (atRoot) {
            const responsive = block.styles.responsive ?? {};
            const placement = viewport === 'desktop' ? styles : { ...block.styles,
              responsive: { ...responsive, [viewport]: { ...responsive[viewport], left: styles.left, top: styles.top } },
            };
            setPageBlocks(editSiblings(syncedBlocks, existingBlockId, (items, index) => items.with(index, { ...block, styles: placement })));
          } else {
            setPageBlocks([...remaining, { ...block, styles: { ...styles, layoutMode: 'free' } }]);
          }
          return;
        }
        const styles = { ...block.styles, position: 'relative' as const, left: undefined, top: undefined, margin: undefined };
        const hit = e.target instanceof Element
          ? e.target.closest<HTMLElement>('[data-block-type][data-nested="false"]') : null;
        if (hit?.id === existingBlockId) return;
        const index = hit ? remaining.findIndex(item => item.id === hit.id) : -1;
        const bounds = hit?.getBoundingClientRect();
        const insertion = index < 0 || !bounds ? remaining.length
          : index + Number(e.clientY >= bounds.top + bounds.height / 2);
        setPageBlocks(remaining.toSpliced(insertion, 0, { ...block, styles }));
      }
      return;
    }
    
    if (isBuilderBlockType(blockType)) addBlock(blockType, syncedBlocks, parentId);
  };

  const newBlockId = () => `block-${Date.now()}-${blockSequence.current++}`;

  const addBlock = (blockType: BuilderBlockType, syncedBlocks = pageBlocks, parentId: string | null = null) => {
    if (!activePageLoaded || saving.current) return;
    const newId = newBlockId();
    const newBlock: PageBlock = {
      id: newId, type: blockType, content: { targetPageId: null },
      styles: { backgroundColor: 'transparent', textAlign: 'center', fontWeight: 'normal', fontStyle: 'normal', fontFamily: 'sans-serif', layoutMode: 'flow' },
      children: blockType === 'EMPTY_BOX' ? [] : undefined
    };

    switch (blockType) {
      case 'HERO': newBlock.content = { title: 'Új Főcím', subtitle: 'Ide jön a leírás...' }; break;
      case 'TEXT': newBlock.content = { text: 'Szabadon formázható szöveg.' }; break;
      case 'PRODUCT_GRID': newBlock.content = { title: 'Kiemelt Termékek', productIds: [] }; break;
      case 'NAV': newBlock.content = { links: [{ id: `link-${Date.now()}-1`, text: 'Főoldal', targetPageId: null }, { id: `link-${Date.now()}-2`, text: 'Termékek', targetPageId: null }] }; break;
      case 'REVIEWS': newBlock.content = { title: 'Vásárlói értékelések', reviewMode: 'grid', columns: 2 }; break;
      case 'VIDEO': newBlock.content = { url: '', caption: '' }; break;
      case 'PROMOTION': newBlock.content = { title: 'Ajánlat', text: '' }; break;
      case 'COUNTDOWN': newBlock.content = { title: 'Az ajánlat vége' }; break;
      case 'CATEGORY_GRID': case 'NEWSLETTER': case 'CONTACT':
        newBlock.content = { title: builderBlockLabel(blockType), text: '' };
        break;
      case 'FAQ': case 'GALLERY': case 'CAROUSEL': case 'SOCIAL_LINKS':
        newBlock.content = { title: builderBlockLabel(blockType), itemsText: '' };
        break;
      case 'IMAGE':
        newBlock.content = { url: '', caption: 'Kép' };
        if (parentId) newBlock.styles.width = '250px';
        break;
      case 'LOGO': newBlock.content = { url: '', text: 'MYSTORE' }; break;
      case 'BUTTON': newBlock.content = { text: 'Kattints Rám' }; break;
      case 'EMPTY_BOX':
        newBlock.content = { placeholder: '' };
        newBlock.styles.design = { minHeight: 300 };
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

  const addBlockFromPalette = (event: React.MouseEvent<HTMLButtonElement>, type: BuilderBlockType) => {
    focusBlockSettings.current = event.detail === 0;
    const parent = containerTarget && findBlockById(pageBlocks, containerTarget)?.type === 'EMPTY_BOX' ? containerTarget : null;
    addBlock(type, pageBlocks, parent);
    setContainerTarget(null);
  };

  const selectBlock = (id: string, focusSettings = false, extend = false) => {
    if (extend && selectedBlockId && activePageId && viewport === 'desktop') {
      const anchor = document.getElementById(selectedBlockId);
      const member = document.getElementById(id);
      if (anchor && member && canvas.current?.contains(anchor) && member.parentElement === anchor.parentElement &&
        anchor.hasAttribute('data-builder-groupable') && member.hasAttribute('data-builder-groupable')) {
        if (id === selectedBlockId) return;
        const ids = groupIds.length ? groupIds : [selectedBlockId];
        setGroupSelection({ pageId: activePageId, anchor: selectedBlockId,
          ids: ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id],
        });
      }
      return;
    }
    setGroupSelection(null);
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
      selectBlock(block.id, !event.shiftKey, event.shiftKey);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      const blocks = Array.from(canvas.current?.querySelectorAll<HTMLElement>('[data-block-type]') ?? []);
      const index = blocks.indexOf(event.currentTarget);
      blocks[index + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
    }
  };
  const deselectAll = () => {
    setSelectedBlockId(null);
    setGroupSelection(null);
  };

  const editSiblings = (blocks: PageBlock[], id: string, edit: (items: PageBlock[], index: number) => PageBlock[]): PageBlock[] => {
    const index = blocks.findIndex(block => block.id === id);
    if (index !== -1) return edit(blocks, index);
    for (const [position, block] of blocks.entries()) {
      if (!block.children?.length) continue;
      const children = editSiblings(block.children, id, edit);
      if (children !== block.children) return blocks.with(position, { ...block, children });
    }
    return blocks;
  };

  const handleCanvasDelete = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Delete' || event.repeat || event.nativeEvent.isComposing || event.altKey ||
        event.ctrlKey || event.metaKey || event.shiftKey || !selectedBlockId ||
        !activePageLoaded || saving.current || imageReaders.current.size) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) ||
        (target !== event.currentTarget && !target.matches('[data-block-type]')) ||
        target.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return;
    event.preventDefault();
    removeBlock(selectedBlockId);
  };

  const setPlacement = (block: PageBlock, mode: 'flow' | 'free') => {
    if (block.styles.positionLocked || viewport !== 'desktop') return;
    const element = document.getElementById(block.id);
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const rect = element.getBoundingClientRect();
    const area = parent.getBoundingClientRect();
    const styles = mode === 'free' ? {
      ...block.styles, layoutMode: mode, position: 'absolute' as const, margin: '0',
      flowSize: { width: flowSizeValue(block.styles.width), height: flowSizeValue(block.styles.height) },
      left: `${Math.max(0, Math.round(rect.left - area.left))}px`,
      top: `${Math.max(0, Math.round(rect.top - area.top))}px`,
      width: `${element.offsetWidth}px`, height: `${element.offsetHeight}px`,
      zIndex: Math.max(1, layerOf(block)),
    } : { ...block.styles, layoutMode: mode, position: 'relative' as const,
      margin: undefined, left: undefined, top: undefined, zIndex: undefined, flowSize: undefined,
      width: block.styles.flowSize ? block.styles.flowSize.width ?? undefined : block.styles.width,
      height: block.styles.flowSize ? block.styles.flowSize.height ?? undefined : block.styles.height,
    };
    setPageBlocks(previous => editSiblings(previous, block.id, (items, index) => items.with(index, { ...items[index], styles })));
  };

  const moveLayer = (block: PageBlock, move: 'front' | 'back' | 'up' | 'down') => {
    setPageBlocks(previous => editSiblings(previous, block.id, items => reorderLayers(items, block.id, move)));
  };

  const layerTree = (blocks: PageBlock[]) => (
    <ul className="space-y-1">
      {blocks.map(block => <li key={block.id}>
        <button type="button" aria-pressed={selectedBlockId === block.id || groupIds.includes(block.id)}
          className="min-h-8 w-full truncate rounded px-2 text-left text-xs hover:bg-blue-900/40 aria-pressed:bg-blue-900"
          onClick={event => selectBlock(block.id, false, event.shiftKey)}>
          {block.styles.layerName || builderBlockLabel(block.type)}
          {block.styles.hidden && ' · rejtett'}
          {block.styles.positionLocked && ' · rögzített'}
        </button>
        {!!block.children?.length && <div className="ml-3 border-l border-blue-900 pl-1">{layerTree(block.children)}</div>}
      </li>)}
    </ul>
  );

  const removeBlock = (id: string) => {
    if (!activePageLoaded || saving.current || imageReaders.current.size) return false;
    const remaining = editSiblings(pageBlocks, id, (items, index) => items.filter((_, itemIndex) => itemIndex !== index));
    if (remaining === pageBlocks) return false;
    if (!history.current.canRecord(pageBlocks) &&
        !window.confirm('Az oldal túl nagy ehhez a visszavonáshoz. Végleg törlöd a kijelölt blokkot?')) return false;
    setPageBlocks(remaining);
    setSelectedBlockId(null);
    canvas.current?.focus();
    return true;
  };

  const moveBlock = (id: string, step: number) => {
    if (findBlockById(pageBlocks, id)?.styles.positionLocked) return;
    setPageBlocks(editSiblings(pageBlocks, id, (items, index) => {
      const destination = index + step;
      if (destination < 0 || destination >= items.length) return items;
      const reordered = [...items];
      [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
      return reordered;
    }));
  };

  const nudgeBlock = (block: PageBlock, coordinate: 'left' | 'top', step: number) => {
    if (block.styles.positionLocked) return;
    const current = Number.parseFloat(String(block.styles[coordinate] ?? 0)) || 0;
    updateSelectedBlock(coordinate, `${Math.max(0, current + step)}px`, true);
  };

  const insertCopy = (block: PageBlock, afterId?: string) => {
    const clone = (item: PageBlock): PageBlock => {
      const id = newBlockId();
      const content = { ...item.content };
      if (item.type === 'NAV' && Array.isArray(content.links)) {
        content.links = content.links.map((link, index) => ({ ...link, id: `${id}-link-${index}` }));
      }
      return { ...item, id, content, styles: { ...item.styles }, children: item.children?.map(clone) };
    };
    const copy = clone(block);
    const siblings = afterId ? editSiblings(pageBlocks, afterId, (items, index) =>
      [...items.slice(0, index + 1), copy, ...items.slice(index + 1)]) : pageBlocks;
    setPageBlocks(siblings === pageBlocks ? [...pageBlocks, copy] : siblings);
    setSelectedBlockId(copy.id);
  };

  const duplicateBlock = (block: PageBlock) => insertCopy(block, block.id);

  const updateSelectedBlock = (key: string, value: unknown, isStyle = false, historyKey = key) => {
    if (!selectedBlockId) return;
    const field = isStyle ? 'styles' : 'content';
    setPageBlocks(prevBlocks => editSiblings(prevBlocks, selectedBlockId, (items, index) => {
      const block = items[index];
      return items.with(index, { ...block, [field]: { ...block[field], [key]: value } });
    }), `${selectedBlockId}:${field}:${historyKey}`);
  };

  const updateDeviceStyle = <K extends keyof BuilderDeviceStyles>(
    block: PageBlock, device: Exclude<BuilderDevice, 'desktop'>, key: K, value: BuilderDeviceStyles[K],
  ) => {
    const responsive = block.styles.responsive ?? {};
    updateSelectedBlock('responsive', { ...responsive, [device]: { ...responsive[device], [key]: value } }, true);
  };

  const handleImageUpload = (event: React.ChangeEvent<HTMLInputElement>, key: string) => {
    const file = event.target.files?.[0];
    const blockId = selectedBlockId;
    if (!file || !blockId || saving.current) return;
    const reader = new FileReader();
    imageReaders.current.add(reader);
    setReadingImage(true);
    reader.onloadend = async () => {
      try {
        if (typeof reader.result !== 'string') return;
        const data = reader.result;
        const image = new Image();
        image.src = data;
        await image.decode();
        if (!imageReaders.current.has(reader)) return;
        if (image.naturalWidth > 50000 || image.naturalHeight > 50000) {
          setToastState({ msg: 'A kép mérete túl nagy.', type: 'error', durationMs: 5000 });
          return;
        }
        setPageBlocks(blocks => editSiblings(blocks, blockId, (items, index) => {
          const block = items[index];
          return items.with(index, { ...block, content: {
            ...block.content, [key]: data, intrinsicWidth: image.naturalWidth, intrinsicHeight: image.naturalHeight,
          } });
        }));
      } catch {
        if (imageReaders.current.has(reader)) setToastState({ msg: 'A képfájl nem olvasható.', type: 'error', durationMs: 5000 });
      } finally {
        if (imageReaders.current.delete(reader)) setReadingImage(imageReaders.current.size > 0);
      }
    };
    reader.readAsDataURL(file);
  };

  const localDateTime = (iso: string) => {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };

  const setImageSize = (block: PageBlock, original: boolean) => {
    if (block.styles.sizeLocked) return;
    const { intrinsicWidth: width, intrinsicHeight: height } = block.content;
    if (typeof width !== 'number' || typeof height !== 'number' || width <= 0 || height <= 0) return;
    const element = document.getElementById(block.id);
    const available = element?.parentElement?.clientWidth || 640;
    const fittedWidth = Math.max(1, Math.min(available, width));
    const styles = { ...block.styles,
      width: original || block.styles.layoutMode === 'free' ? `${fittedWidth}px` : undefined,
      height: original ? `${Math.max(1, Math.round(height * fittedWidth / width))}px` : 'auto',
    };
    setPageBlocks(blocks => editSiblings(blocks, block.id, (items, index) => items.with(index, { ...items[index], styles })));
  };

  const selectedBlock = selectedBlockId ? findBlockById(pageBlocks, selectedBlockId) : undefined;

  const handleResizeEnd = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const newWidth = el.style.width;
    const newHeight = el.style.height;

    const block = findBlockById(pageBlocks, id);
    if (!block || block.styles.sizeLocked || (viewport === 'desktop' && ((block.styles.width || (el.dataset.nested === 'true' ? 'auto' : '100%')) === newWidth
      && (block.styles.height || 'auto') === newHeight))) return;

    setPageBlocks(prevBlocks => editSiblings(prevBlocks, id, (items, index) => {
      const current = items[index];
      const styles = current.styles;
      if (viewport === 'desktop') return items.with(index, { ...current, styles: { ...styles, width: newWidth, height: newHeight } });
      const responsive = styles.responsive ?? {};
      const currentDevice = responsive[viewport] ?? {};
      const pixel = (value: string) => /^\d+(?:\.\d+)?px$/.test(value) ? `${Math.min(20000, Math.round(builderPixels(value)))}px` : undefined;
      const dimensions = { ...currentDevice, width: pixel(newWidth) ?? currentDevice.width, height: pixel(newHeight) ?? currentDevice.height };
      return items.with(index, { ...current, styles: { ...styles, responsive: { ...responsive, [viewport]: dimensions } } });
    }));
  };

  const getRouteableItems = () => {
    const items: { id: string, type: string, label: string, target: string | null }[] = [];
    pageBlocks.flatMap(b => [b, ...(b.children || [])]).forEach(b => {
      if (b.type === 'BUTTON') items.push({ id: b.id, type: 'BUTTON', label: b.content.text || 'Gomb', target: b.content.targetPageId ?? null });
      else if (b.type === 'IMAGE') items.push({ id: b.id, type: 'IMAGE', label: b.content.caption || 'Kép', target: b.content.targetPageId ?? null });
      else if (b.type === 'NAV' && b.content.links) {
        b.content.links.forEach((link: any) => {
          items.push({ id: link.id, type: 'NAV_LINK', label: link.text || 'Link', target: link.targetPageId });
        });
      }
    });
    return items;
  };
  const routeableItems = useMemo(() => activeTab === 'navigation' ? getRouteableItems() : [], [activeTab, pageBlocks]);

  const blockActionsRef = useRef<BuilderBlockActions>({
    keyDown: handleBlockKey, select: selectBlock, resizeEnd: handleResizeEnd, drop: handleDrop,
  });
  // Memoized blocks dispatch against the latest committed editor state.
  useLayoutEffect(() => {
    blockActionsRef.current = {
      keyDown: handleBlockKey, select: selectBlock, resizeEnd: handleResizeEnd, drop: handleDrop,
    };
  });
  const blockActions = useMemo<BuilderBlockActions>(() => ({
    keyDown: (event, block) => blockActionsRef.current.keyDown(event, block),
    select: (id, focus, extend) => blockActionsRef.current.select(id, focus, extend),
    resizeEnd: id => blockActionsRef.current.resizeEnd(id),
    drop: (event, parentId) => blockActionsRef.current.drop(event, parentId),
  }), []);
  const selectedPath = useMemo(() => selectedBlockId
    ? findSelectionPath(pageBlocks, selectedBlockId) ?? noBuilderSelection
    : noBuilderSelection, [pageBlocks, selectedBlockId]);
  const childSelection = useMemo(() => selectedPath.length > 1
    ? selectedPath.slice(1) : noBuilderSelection, [selectedPath]);

  if (isForbidden) return <ForbiddenAccess title="Boltszerkesztő zárolva" message="Nincs jogosultságod a bolt megjelenésének szerkesztéséhez." />;
  if (loadError) return <div role="alert" className="p-10 text-red-400">Nem sikerült betölteni a boltszerkesztőt. Frissítsd az oldalt!</div>;
  if (isLoading) return <div className="h-screen flex items-center justify-center text-white bg-[#000b1a]">Bolt és oldalak betöltése...</div>;

  const activeCanvasBgColor = currentPage?.settings?.backgroundColor || config.backgroundColor;
  const canvasTextColor = contrastingText(activeCanvasBgColor);
  const accentText = contrastingText(config.primaryColor);

  return (
    <div onDragEnd={finishDrag} className="flex min-h-[65dvh] xl:h-[calc(100dvh-7.5rem)] flex-col xl:grid xl:grid-cols-[13rem_minmax(0,1fr)_15rem] 2xl:grid-cols-[15rem_minmax(0,1fr)_18rem] bg-[#000b1a] text-white xl:overflow-hidden rounded-xl border border-blue-900/30 relative">
      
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
                   {(['REVIEWS', 'VIDEO', ...contentBlockTypes] as const).map(type => (
                     <button key={type} type="button" draggable onDragStart={event => handleDragStart(event, type)}
                       onClick={event => addBlockFromPalette(event, type)} className="block rounded-lg border border-blue-500/30 p-3 text-xs hover:bg-blue-900/40">
                       {builderBlockLabel(type)}
                     </button>
                   ))}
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

        <div className="w-full p-3 border-t border-blue-900/30 bg-[#000b1a] max-h-[45dvh] overflow-y-auto shrink-0">
          <button type="button" aria-expanded={showLayers} className="mb-2 min-h-9 text-xs underline"
            onClick={() => setShowLayers(value => !value)}>Rétegek</button>
          {showLayers && <section aria-label="Rétegek" className="mb-3 max-h-40 overflow-auto rounded border border-blue-900/40 p-1">
            {pageBlocks.length ? layerTree(pageBlocks) : <p className="p-2 text-xs">Nincsenek rétegek.</p>}
          </section>}
          {drafts.length > 0 && (
            <section aria-label="Vázlat helyreállítása" className="mb-3 space-y-2 text-xs">
              <h2 className="font-bold">Helyi vázlatok</h2>
              {drafts.map(info => (
                <div key={info.id} className="rounded border border-white/15 p-2">
                  <p>{new Date(info.savedAt).toLocaleString('hu-HU')}{info.revision !== session?.revision && ' · Korábbi szerververzió'}</p>
                  <button type="button" disabled={dirty || isSaving} className="min-h-10 pr-2 underline disabled:opacity-50" onClick={() => void restoreDraft(info)}>Folytatás a vázlatból</button>
                  <button type="button" disabled={isSaving} className="min-h-10 pr-2 underline" onClick={() => void discardDraft(info)}>Vázlat elvetése</button>
                  <button type="button" disabled={isSaving} className="min-h-10 underline" onClick={() => void downloadDraft(info)}>Letöltés</button>
                </div>
              ))}
              <button type="button" className="min-h-10 underline" onClick={() => setDrafts([])}>Szerverállapot használata</button>
            </section>
          )}
          {draftError && <p role="alert" className="mb-2 text-xs text-red-200">{draftError}</p>}
          {publishConflict && (
            <div role="alert" className="mb-2 text-xs text-amber-100">
              A szerveren újabb Builder-verzió van. A módosításaid megmaradtak.
              <button type="button" className="block min-h-10 underline" onClick={async () => {
                await draft.flush();
                if (draft.isCurrentStored()) window.location.reload();
                else setDraftError('A helyi mentés sikertelen. Újratöltés előtt töltsd le a vázlatot.');
              }}>Vázlat megőrzése és újratöltés</button>
            </div>
          )}
          {restoreStale && !publishConflict && (
            <div className="mb-2 text-xs text-amber-100">
              Ez a vázlat korábbi szerververzión alapul.
              <button type="button" className="block min-h-10 underline" disabled={isSaving} onClick={() => {
                if (session && window.confirm('A vázlatban módosított oldalakat és beállításokat a jelenlegi szerververzióra alkalmazod. A következő kézi mentés felülírhatja ezek frissebb tartalmát. Folytatod?')) {
                  setBaseRevision(session.revision);
                }
              }}>Vázlat alkalmazása a megnyitott szerververzióra</button>
            </div>
          )}
          <p role="status" className="mb-2 text-xs text-slate-300">
            {!online && 'Nincs hálózati kapcsolat. '}
            {isSaving ? 'Mentés folyamatban.' : readingImage ? 'Kép beolvasása.' : dirty
              ? !draft.hasPending ? 'Helyi vázlat elmentve.' :
                draft.status === 'writing' ? 'Helyi vázlat mentése.' :
                draft.status === 'error' ? 'A helyi vázlat mentése sikertelen.' : 'Mentetlen módosítások.'
              : lastPublished ? `Szerverre mentve ${new Date(lastPublished).toLocaleTimeString('hu-HU')}` : 'Nincs mentetlen módosítás.'}
          </p>
          {dirty && !isSaving && !draft.hasPending && <p className="mb-2 text-xs text-amber-100">Szerverre mentésre vár.</p>}
          {dirty && draft.status === 'error' && (
            <div className="mb-2 flex flex-wrap gap-2 text-xs">
              <button type="button" className="min-h-10 underline" onClick={() => void draft.flush()}>Vázlatmentés újra</button>
              <button type="button" className="min-h-10 underline" onClick={() => void downloadDraft()}>Vázlat letöltése</button>
            </div>
          )}
          <details className="mb-3 text-xs text-slate-200">
            <summary className="cursor-pointer">Gyorsbillentyűk</summary>
            <p className="mt-2">Delete törlés, Escape kijelölés megszüntetése. Nyilak és Enter a blokkok kiválasztásához.</p>
            <p>Ctrl/Cmd+Z visszavonás, Ctrl+Y vagy Ctrl/Cmd+Shift+Z újra, Ctrl/Cmd+D duplikálás.</p>
            <p>Ctrl/Cmd+C másolás, V beillesztés, X kivágás, S mentés.</p>
            <p>Asztali nézetben Shift+kattintás vagy Shift+Enter adhat szabad, feloldott szomszédos blokkot a kijelöléshez.</p>
          </details>
          <div className="mb-2 flex gap-2 text-xs">
            <button type="button" className="min-h-10 rounded px-2 bg-slate-800 disabled:opacity-50" onClick={() => moveHistory('undo')} disabled={isSaving || readingImage || !history.current.canUndo(activePageId)}>Visszavonás</button>
            <button type="button" className="min-h-10 rounded px-2 bg-slate-800 disabled:opacity-50" onClick={() => moveHistory('redo')} disabled={isSaving || readingImage || !history.current.canRedo(activePageId)}>Újraalkalmazás</button>
          </div>
          <button type="button" onClick={handleSave} disabled={isSaving || !activePageLoaded || !baseRevision || !online || readingImage || publishConflict || restoreStale} aria-busy={isSaving} className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-black shadow-lg shadow-blue-500/20 active:scale-95 transition-transform disabled:opacity-50">{isSaving ? 'MENTÉS…' : 'MENTÉS ADATBÁZISBA'}</button>
        </div>
      </aside>

      <section 
        aria-label="Szerkesztővászon" inert={isSaving}
        className="order-3 flex h-[76dvh] min-h-0 min-w-0 flex-col overflow-hidden transition-colors duration-500 xl:order-2 xl:h-full"
        style={{ backgroundColor: activeCanvasBgColor }}
      >
        <div className="z-30 flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/5 bg-[#001529]/95 px-3 py-2 shadow-md">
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

        <div className="flex shrink-0 flex-wrap items-center gap-2 bg-[#001529] px-3 py-1 text-xs">
          <label>Eszköz előnézete
            <select aria-label="Eszköz előnézete" className="ml-1 rounded bg-slate-950 p-1" value={viewport}
              onChange={event => {
                const value = event.target.value;
                if (value === 'desktop' || value === 'tablet' || value === 'mobile') setViewport(value);
              }}>
              <option value="desktop">Asztali</option><option value="tablet">Tablet</option><option value="mobile">Mobil</option>
            </select>
          </label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)} /> Rácshoz igazítás</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={guides} onChange={event => setGuides(event.target.checked)} /> Segédrács</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={alignmentGuides}
            onChange={event => setAlignmentGuides(event.target.checked)} /> Igazítási segédvonalak</label>
          {groupIds.length > 1 && <span role="status">{groupIds.length} blokk kijelölve</span>}
        </div>
        <div data-builder-scroll className="min-h-0 flex-1 overflow-y-auto">
        <div ref={canvas} tabIndex={-1} aria-label="Oldal tartalma" aria-describedby={pageBlocks.length > 0 ? "builder-canvas-help" : undefined}
          className="flex-1 min-w-0 p-3 sm:p-6 max-w-7xl mx-auto w-full transition-all duration-300 pb-8 border-4 border-transparent data-[drag-over]:bg-blue-500/10 data-[drag-over]:border-dashed data-[drag-over]:border-blue-500/50"
          onKeyDown={handleCanvasDelete}
          onDragStartCapture={startAlignment}
          onDragOver={handleDragOverCanvas}
          onDragLeave={handleDragLeaveCanvas}
          onDrop={(e) => handleDrop(e, null)}
          style={{ minHeight: '320px' }}
        >
          {pageBlocks.length > 0 && <p className="sr-only" id="builder-canvas-help">A nyilakkal választhatsz blokkot. Az Enter megnyitja a beállításait. A Delete törli a kijelölt blokkot.</p>}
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
            <div data-builder-root className="relative isolate mx-auto flex flex-col gap-8 font-sans"
              style={{ minHeight: managedCanvasHeight(pageBlocks, viewport),
                width: viewport === 'mobile' ? 'min(100%, 390px)' : viewport === 'tablet' ? 'min(100%, 768px)' : '100%',
                ...(guides ? {
                  backgroundImage: 'linear-gradient(90deg, #64748b50 1px, transparent 1px), linear-gradient(#64748b50 1px, transparent 1px)',
                  backgroundSize: '8px 8px',
                } : {}),
              }}>
            {pageBlocks.map((block, index) => {
              const onSelectedPath = block.id === selectedPath[0];
              return <BuilderBlock key={block.id} block={block} viewport={viewport}
                isSelected={onSelectedPath && selectedPath.length === 1}
                isTabStop={selectedPath.length ? onSelectedPath && selectedPath.length === 1 : index === 0}
                selectedPath={onSelectedPath ? childSelection : noBuilderSelection}
                actions={blockActions} products={products} config={config} storeId={currentStoreId} storeSlug={storeSlug ?? currentStoreId}
                accentText={accentText} canvasTextColor={canvasTextColor} />;
            })}
            </div>
          )}
        </div>
        </div>

        {/* --- LAPOZÓ SÁV A BUILDERBEN --- */}
        <div role="group" aria-label="Szerkesztő oldalai" className="z-30 flex min-w-0 shrink-0 items-center gap-1 overflow-x-auto border-t border-white/10 bg-[#001529] p-2 sm:gap-2 [&>button]:shrink-0">
           <span className="hidden shrink-0 border-r border-white/10 px-2 text-[9px] font-bold uppercase text-slate-300 sm:block">OLDALAK:</span>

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
                      isActive ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30' : 'bg-slate-800 text-gray-400 hover:bg-slate-700'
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
        <div role="region" aria-label="Szerkesztési beállítások" tabIndex={-1} onKeyDown={handleCanvasDelete}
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
                  <div><label htmlFor="builder-primary" className="text-[10px] text-slate-300 block mb-2 font-bold uppercase">Főszín (Gombok)</label><input id="builder-primary" type="color" value={config.primaryColor} onChange={(e) => { if (!saving.current) { setConfigEdited(true); setConfig(previous => ({...previous, primaryColor: e.target.value})); } }} className="w-full h-10 rounded cursor-pointer bg-transparent" /></div>
                  <div><label htmlFor="builder-secondary" className="text-[10px] text-slate-300 block mb-2 font-bold uppercase">Másodlagos Szín</label><input id="builder-secondary" type="color" value={config.secondaryColor} onChange={(e) => { if (!saving.current) { setConfigEdited(true); setConfig(previous => ({...previous, secondaryColor: e.target.value})); } }} className="w-full h-10 rounded cursor-pointer bg-transparent" /></div>
                  <div><label htmlFor="builder-background" className="text-[10px] text-slate-300 block mb-2 font-bold uppercase">Alapértelmezett Háttérszín</label><input id="builder-background" type="color" value={config.backgroundColor} onChange={(e) => { if (!saving.current) { setConfigEdited(true); setConfig(previous => ({...previous, backgroundColor: e.target.value})); } }} className="w-full h-10 rounded cursor-pointer bg-transparent" /></div>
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
                 <p className="text-xs font-semibold text-blue-200">{selectedBlock ? builderBlockLabel(selectedBlock.type) : ''} komponens</p>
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
                  <label className="col-span-2 flex items-center gap-2 rounded-lg bg-slate-800 p-2">
                    <input type="checkbox" checked={blockPlacement(selectedBlock, !pageBlocks.some(item => item.id === selectedBlock.id)) === 'flow'}
                      disabled={selectedBlock.styles.positionLocked || viewport !== 'desktop'} onChange={event => setPlacement(selectedBlock, event.target.checked ? 'flow' : 'free')} />
                    Strukturált elrendezés
                  </label>
                  <label className="col-span-2">Réteg neve
                    <input className="mt-1 w-full rounded border border-white/15 bg-slate-900 p-2" maxLength={80}
                      value={selectedBlock.styles.layerName ?? ''} onChange={event => updateSelectedBlock('layerName', event.target.value, true)} />
                  </label>
                  {([
                    ['hidden', 'Réteg elrejtése'], ['positionLocked', 'Pozíció zárolása'], ['sizeLocked', 'Méret zárolása'],
                  ] as const).map(([field, label]) => <label key={field} className="col-span-2 flex gap-2">
                    <input type="checkbox" checked={selectedBlock.styles[field] === true}
                      onChange={event => updateSelectedBlock(field, event.target.checked, true)} />{label}
                  </label>)}
                  {selectedBlock.styles.layoutMode === 'free' && <>
                    {([
                      ['left', 'X (px)', 0], ['top', 'Y (px)', 0],
                      ['width', 'Szélesség (px)', 1], ['height', 'Magasság (px)', 50],
                    ] as const).map(([field, label, min]) => (
                      <label key={field} className="min-w-0 text-slate-200">
                        {label}
                        <input type="number" step={1} min={min} max={20000} className="mt-1 w-full rounded border border-white/15 bg-slate-900 p-2"
                          value={builderPixels(selectedBlock.styles[field])}
                          disabled={field === 'width' || field === 'height' ? selectedBlock.styles.sizeLocked : selectedBlock.styles.positionLocked}
                          onChange={event => {
                            const value = event.target.valueAsNumber;
                            updateSelectedBlock(field, `${Number.isFinite(value) ? Math.min(20000, Math.max(min, Math.round(value))) : min}px`, true);
                          }} />
                      </label>
                    ))}
                    <button type="button" onClick={() => moveLayer(selectedBlock, 'front')} className="min-h-10 rounded-lg bg-slate-800">Előtérbe</button>
                    <button type="button" onClick={() => moveLayer(selectedBlock, 'back')} className="min-h-10 rounded-lg bg-slate-800">Háttérbe</button>
                    <button type="button" onClick={() => moveLayer(selectedBlock, 'up')} className="min-h-10 rounded-lg bg-slate-800">Egy réteggel előrébb</button>
                    <button type="button" onClick={() => moveLayer(selectedBlock, 'down')} className="min-h-10 rounded-lg bg-slate-800">Egy réteggel hátrébb</button>
                  </>}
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
              {selectedBlock && <BuilderDesignSettings key={selectedBlock.id} block={selectedBlock} update={updateSelectedBlock} />}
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

              {selectedBlock && viewport !== 'desktop' && <fieldset className="mt-4 grid gap-2 rounded border border-blue-900 p-2 text-xs">
                <legend>{viewport === 'mobile' ? 'Mobil' : 'Tablet'} felülbírálások</legend>
                {([
                  ['left', 'Eszköz X koordinátája'], ['top', 'Eszköz Y koordinátája'],
                  ['width', 'Eszköz szélessége'], ['height', 'Eszköz magassága'],
                ] as const).map(([field, label]) => {
                  const value = selectedBlock.styles.responsive?.[viewport]?.[field];
                  return <label key={field}>{label}
                    <input type="number" min={0} max={20000} placeholder="Örökölt"
                      className="mt-1 w-full rounded bg-slate-950 p-2" value={value === undefined ? '' : builderPixels(value)}
                      disabled={field === 'width' || field === 'height' ? selectedBlock.styles.sizeLocked : selectedBlock.styles.positionLocked}
                      onChange={event => updateDeviceStyle(selectedBlock, viewport, field,
                        event.target.value ? `${Math.min(20000, Math.max(0, Math.round(event.target.valueAsNumber || 0)))}px` : undefined)} />
                  </label>;
                })}
                <label>Eszköz igazítása
                  <select aria-label="Eszköz igazítása" className="mt-1 w-full rounded bg-slate-950 p-2"
                    value={selectedBlock.styles.responsive?.[viewport]?.textAlign ?? ''}
                    onChange={event => {
                      const value = event.target.value;
                      updateDeviceStyle(selectedBlock, viewport, 'textAlign', value === 'left' || value === 'center' || value === 'right' ? value : undefined);
                    }}>
                    <option value="">Örökölt</option><option value="left">Balra</option><option value="center">Középre</option><option value="right">Jobbra</option>
                  </select>
                </label>
                <label>Eszköz láthatósága
                  <select aria-label="Eszköz láthatósága" className="mt-1 w-full rounded bg-slate-950 p-2"
                    value={String(selectedBlock.styles.responsive?.[viewport]?.hidden ?? '')}
                    onChange={event => updateDeviceStyle(selectedBlock, viewport, 'hidden', event.target.value ? event.target.value === 'true' : undefined)}>
                    <option value="">Örökölt</option><option value="false">Látható</option><option value="true">Rejtett</option>
                  </select>
                </label>
              </fieldset>}

              {selectedBlock && (selectedBlock.type === 'IMAGE' || selectedBlock.type === 'LOGO') && selectedBlock.content.url &&
                <div className="mt-4 grid gap-2 text-xs">
                  <label>Képillesztés
                    <select aria-label="Képillesztés" className="ml-2 rounded bg-slate-900 p-2" value={selectedBlock.styles.imageFit ?? 'contain'}
                      onChange={event => updateSelectedBlock('imageFit', event.target.value, true)}>
                      <option value="contain">Teljes kép</option><option value="cover">Kitöltés kivágással</option><option value="fill">Nyújtás</option>
                    </select>
                  </label>
                  <label>Kivágás pozíciója
                    <select aria-label="Kivágás pozíciója" className="ml-2 rounded bg-slate-900 p-2" value={selectedBlock.styles.imagePosition ?? 'center'}
                      onChange={event => updateSelectedBlock('imagePosition', event.target.value, true)}>
                      <option value="center">Közép</option><option value="left">Balra</option><option value="right">Jobbra</option>
                      <option value="top">Felül</option><option value="bottom">Alul</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={selectedBlock.styles.lockAspectRatio ?? false}
                      onChange={event => updateSelectedBlock('lockAspectRatio', event.target.checked, true)} /> Képarány zárolása átméretezésnél
                  </label>
                  {!!selectedBlock.content.intrinsicWidth && <div className="flex flex-wrap gap-2">
                    <button type="button" className="min-h-10 underline" disabled={selectedBlock.styles.sizeLocked}
                      onClick={() => setImageSize(selectedBlock, false)}>Automatikus méret</button>
                    <button type="button" className="min-h-10 underline" disabled={selectedBlock.styles.sizeLocked}
                      onClick={() => setImageSize(selectedBlock, true)}>Eredeti képarány</button>
                  </div>}
                </div>}

              {selectedBlock && isContentBlock(selectedBlock.type) && selectedBlock.type !== 'DIVIDER' &&
                <div className="mt-4 grid gap-2 text-xs">
                  <label className="grid gap-1">Blokk címe
                    <input className="w-full rounded bg-slate-950 p-2" maxLength={150} value={selectedBlock.content.title ?? ''}
                      onChange={event => updateSelectedBlock('title', event.target.value)} />
                  </label>
                  {selectedBlock.type === 'PROMOTION' && <>
                    <label className="grid gap-1">Promóció szövege
                      <textarea className="w-full rounded bg-slate-950 p-2" maxLength={3000} value={selectedBlock.content.text ?? ''}
                        onChange={event => updateSelectedBlock('text', event.target.value)} />
                    </label>
                    <label className="grid gap-1">Ajánlat HTTPS-linkje
                      <input className="w-full rounded bg-slate-950 p-2" type="url" maxLength={2048} value={selectedBlock.content.promotionLink ?? ''}
                        onChange={event => updateSelectedBlock('promotionLink', event.target.value)} />
                    </label>
                  </>}
                  {selectedBlock.type === 'CONTACT' && <label className="grid gap-1">Kapcsolati információ
                    <textarea className="w-full rounded bg-slate-950 p-2" maxLength={3000} value={selectedBlock.content.text ?? ''}
                      onChange={event => updateSelectedBlock('text', event.target.value)} />
                  </label>}
                  {selectedBlock.type === 'COUNTDOWN' && <label className="grid gap-1">Határidő (helyi idő)
                    <input className="w-full rounded bg-slate-950 p-2" type="datetime-local"
                      defaultValue={selectedBlock.content.deadline ? localDateTime(selectedBlock.content.deadline) : ''}
                      key={selectedBlock.id}
                      onChange={event => {
                        const value = new Date(event.target.value);
                        updateSelectedBlock('deadline', Number.isFinite(value.getTime()) ? value.toISOString() : '');
                      }} />
                  </label>}
                  {(['GALLERY', 'CAROUSEL', 'FAQ', 'SOCIAL_LINKS'].includes(selectedBlock.type)) &&
                    <label className="grid gap-1">Listaelemek soronként
                      <span className="text-slate-300">{selectedBlock.type === 'FAQ' ? 'Kérdés | válasz' : 'HTTPS-URL | felirat'}</span>
                      <textarea className="min-h-28 w-full rounded bg-slate-950 p-2" maxLength={12000}
                        value={selectedBlock.content.itemsText ?? ''} onChange={event => updateSelectedBlock('itemsText', event.target.value)} />
                    </label>}
                </div>}

              {selectedBlock?.type === 'VIDEO' && <div className="mt-4 grid gap-2">
                <label className="grid gap-1 text-xs">Közvetlen HTTPS-videó URL (MP4, WebM vagy Ogg)
                  <input type="url" maxLength={2048} className="w-full rounded border border-white/20 bg-slate-950 p-2" value={selectedBlock.content.url || ''}
                    onChange={event => updateSelectedBlock('url', event.target.value)} />
                </label>
                <label className="grid gap-1 text-xs">Videó felirata
                  <input maxLength={200} className="w-full rounded border border-white/20 bg-slate-950 p-2" value={selectedBlock.content.caption || ''}
                    onChange={event => updateSelectedBlock('caption', event.target.value)} />
                </label>
                <label className="grid gap-1 text-xs">Videó borítóképének HTTPS-címe
                  <input type="url" maxLength={2048} className="w-full rounded bg-slate-950 p-2" value={selectedBlock.content.poster ?? ''}
                    onChange={event => updateSelectedBlock('poster', event.target.value)} />
                </label>
                <label className="grid gap-1 text-xs">Magyar WebVTT-felirat HTTPS-címe
                  <input type="url" maxLength={2048} className="w-full rounded bg-slate-950 p-2" value={selectedBlock.content.captions ?? ''}
                    onChange={event => updateSelectedBlock('captions', event.target.value)} />
                </label>
                <details key={selectedBlock.id} className="rounded border border-white/10">
                  <summary className="cursor-pointer p-2">Videó előnézete</summary>
                  <BuilderVideo content={selectedBlock.content} />
                </details>
              </div>}
              {selectedBlock?.type === 'REVIEWS' && <ReviewBlockSettings key={selectedBlock.id}
                storeId={currentStoreId} block={selectedBlock} update={updateSelectedBlock} />}

              {selectedBlock?.type === 'PRODUCT_GRID' && (
                <div className="space-y-4">
                  <div><label htmlFor="builder-grid-title" className="text-[10px] text-slate-300 block mb-2 font-bold">SZEKCIÓ CÍME</label><input id="builder-grid-title" type="text" value={selectedBlock.content.title || ''} onChange={(e) => updateSelectedBlock('title', e.target.value)} className="w-full bg-slate-800/40 border-white/5 rounded-lg p-3 text-xs text-white" /></div>
                  <div>
                    <ProductPicker builder key={selectedBlock.id} storeId={currentStoreId}
                      selectedIds={selectedBlock.content.productIds ?? []} onToggle={id => {
                        const current = selectedBlock.content.productIds ?? [];
                        updateSelectedBlock('productIds', current.includes(id)
                          ? current.filter(selected => selected !== id) : [...current, id]);
                      }} />
                    {previewKey && previewError === previewKey && (
                      <p role="alert" className="text-xs text-red-200">
                        A termékelőnézet nem elérhető.
                        <button type="button" className="ml-2 underline" onClick={() => setPreviewRetry(value => value + 1)}>
                          Előnézet újratöltése
                        </button>
                      </p>
                    )}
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
                    {(selectedBlock.content.links ?? []).map((link, index) => (
                      <div key={link.id} className="flex gap-2 items-center bg-slate-800/40 p-2 rounded-lg border border-white/5">
                        <span className="text-[10px] text-slate-300 w-4 text-center">{index + 1}.</span>
                        <input
                          type="text"
                          value={link.text || ''}
                          onChange={(e) => {
                            const newLinks = (selectedBlock.content.links ?? []).map(item =>
                              item.id === link.id ? { ...item, text: e.target.value } : item
                            );
                            updateSelectedBlock('links', newLinks);
                          }}
                          className="flex-1 bg-transparent border-none focus:outline-none text-xs text-white"
                        />
                        <button
                          onClick={() => {
                            const newLinks = (selectedBlock.content.links ?? []).filter(item => item.id !== link.id);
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

function ReviewBlockSettings({ storeId, block, update }: {
  storeId: string; block: PageBlock; update(key: string, value: unknown): void;
}) {
  const featured = block.content.reviewMode === 'featured';
  const [page, setPage] = useState(1);
  const scope = block.content.productIds || [];
  const selected = block.content.reviewIds || [];
  const options = block.content.reviewOptions ?? {};
  function setOption<K extends keyof BuilderReviewOptions>(key: K, value: BuilderReviewOptions[K]) {
    update('reviewOptions', { ...options, [key]: value });
  }

  const query = new URLSearchParams({ page: String(page), limit: '8' });
  if (scope.length) query.set('products', scope.slice(0, 40).join(','));
  const choices = useStoreReviews(featured ? storeId : '', query.toString());
  const toggle = (field: 'productIds' | 'reviewIds', list: string[], id: string) => {
    if (list.includes(id)) update(field, list.filter(value => value !== id));
    else if (list.length < 40) update(field, [...list, id]);
  };
  return <div className="mt-4 grid gap-3 text-xs">
    <label className="grid gap-1">Értékelésblokk címe
      <input className="rounded border border-white/20 bg-slate-950 p-2" value={block.content.title || ''}
        onChange={event => update('title', event.target.value)} />
    </label>
    <label className="grid gap-1">Megjelenítés
      <select className="rounded border border-white/20 bg-slate-950 p-2" value={block.content.reviewMode || 'grid'}
        onChange={event => update('reviewMode', event.target.value)}>
        <option value="grid">Rács</option><option value="featured">Kézzel kiemelt</option><option value="interactive">Szűrhető lista</option>
      </select>
    </label>
    <label className="grid gap-1">Oszlopok
      <select className="rounded border border-white/20 bg-slate-950 p-2" value={block.content.columns || 2}
        onChange={event => update('columns', Number(event.target.value))}>
        {[1,2,3].map(count => <option key={count} value={count}>{count}</option>)}
      </select>
    </label>
    <details className="space-y-2 rounded border border-white/20 p-2">
      <summary className="cursor-pointer">Értékelések megjelenítése</summary>
      <label className="grid gap-1">Elrendezés
        <select aria-label="Értékelések elrendezése" className="rounded bg-slate-950 p-2" value={options.layout ?? 'grid'} onChange={event => {
          const value = event.target.value;
          if (value === 'grid' || value === 'vertical' || value === 'horizontal') setOption('layout', value);
        }}>
          <option value="grid">Rács</option><option value="vertical">Függőleges lista</option><option value="horizontal">Görgethető vízszintes lista</option>
        </select>
      </label>
      <label className="grid gap-1">Értékelések száma oldalanként
        <input min={1} max={40} type="number" placeholder="Alapérték" className="rounded bg-slate-950 p-2"
          value={options.limit ?? ''} onChange={event => setOption('limit', event.target.value
            ? Math.max(1, Math.min(40, Math.round(event.target.valueAsNumber || 1))) : undefined)} />
      </label>
      <label className="grid gap-1">Értékeléskártya szélessége (px)
        <input min={120} max={800} type="number" placeholder="Automatikus" className="rounded bg-slate-950 p-2"
          value={options.cardWidth ?? ''} onChange={event => setOption('cardWidth', event.target.value
            ? Math.max(120, Math.min(800, Math.round(event.target.valueAsNumber || 120))) : undefined)} />
      </label>
      <label className="grid gap-1">Alapértelmezett rendezés
        <select aria-label="Értékelések alapértelmezett rendezése" className="rounded bg-slate-950 p-2" value={options.sort ?? 'newest'} onChange={event => {
          const value = event.target.value;
          if (value === 'newest' || value === 'oldest' || value === 'highest' || value === 'lowest') setOption('sort', value);
        }}>
          <option value="newest">Legújabb</option><option value="oldest">Legrégebbi</option>
          <option value="highest">Legjobb értékelés</option><option value="lowest">Legalacsonyabb értékelés</option>
        </select>
      </label>
      <fieldset className="flex flex-wrap gap-2"><legend>Csillagszűrés (üresen: mind)</legend>
        {[1, 2, 3, 4, 5].map(score => <label key={score} className="flex items-center gap-1">
          <input type="checkbox" checked={options.stars?.includes(score) ?? false} onChange={() => {
            const stars = options.stars ?? [];
            setOption('stars', stars.includes(score) ? stars.filter(value => value !== score) : [...stars, score]);
          }} />{score} csillag
        </label>)}
      </fieldset>
      <label className="flex gap-2">
        <input type="checkbox" checked={options.filters ?? block.content.reviewMode === 'interactive'}
          onChange={event => setOption('filters', event.target.checked)} /> Vásárlói szűrés és rendezés
      </label>
      <label className="flex gap-2">
        <input type="checkbox" checked={options.paginate ?? block.content.reviewMode === 'interactive'}
          onChange={event => setOption('paginate', event.target.checked)} /> Lapozás
      </label>
      <fieldset className="space-y-1"><legend>Látható mezők</legend>
        {([
          ['average', 'Átlag', false], ['distribution', 'Csillagok eloszlása', false], ['count', 'Értékelések száma', false],
          ['author', 'Nyilvános név', true], ['date', 'Dátum', false], ['product', 'Terméknév', true],
          ['verified', 'Ellenőrzött vásárló', true], ['reply', 'Bolt válasza', true], ['link', 'Összes értékelés hivatkozása', true],
        ] satisfies [ReviewDisplayField, string, boolean][]).map(([field, label, initial]) => <label key={field} className="flex gap-2">
          <input type="checkbox" checked={options.fields?.[field] ?? initial}
            onChange={event => setOption('fields', { ...options.fields, [field]: event.target.checked })} /> {label}
        </label>)}
      </fieldset>
    </details>
    <p className="text-slate-300">Termékkiválasztás nélkül az egész bolt értékelései látszanak.</p>
    <ProductPicker builder storeId={storeId} selectedIds={scope} onToggle={id => {
      toggle('productIds', scope, id);
      setPage(1);
    }} />
    {featured && <fieldset className="space-y-2 rounded border border-white/20 p-2">
      <legend>Kiemelt értékelések</legend>
      <p>{selected.length} kiválasztva</p>
      {selected.length > 0 && <button className="underline" type="button" onClick={() => update('reviewIds', [])}>Kijelölés törlése</button>}
      {choices?.error && <p role="alert">Az értékelések nem érhetők el.</p>}
      {choices?.items.map(review => <label key={review.id} className="flex items-start gap-2">
        <input type="checkbox" checked={selected.includes(review.id)} onChange={() => toggle('reviewIds', selected, review.id)} />
        {review.title || review.comment || review.authorName} ({review.rating}★)
      </label>)}
      <div className="flex justify-between">
        <button type="button" className="underline disabled:opacity-50" onClick={() => setPage(current => current - 1)} disabled={page <= 1}>Előző</button>
        <button type="button" className="underline disabled:opacity-50" onClick={() => setPage(current => current + 1)}
          disabled={!choices || page * 8 >= choices.total}>Következő</button>
      </div>
    </fieldset>}
  </div>;
}
