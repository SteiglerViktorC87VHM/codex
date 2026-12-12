import { memo, type DragEvent, type KeyboardEvent } from 'react';
import { contrastingText } from '@/src/lib/contrast';
import { builderImageUrl, builderVideoUrl, builderBlockLabel, type BuilderDevice, type PageBlock } from '@/src/lib/builder-blocks';
import type { BuilderStoreConfig } from '@/src/lib/builder-drafts';
import { builderImagePresentation, managedBlockStyle, managedCanvasHeight, productGridLayout, resolveBlockDevice } from '@/src/lib/builder-layout';
import { StorefrontTitle } from './StorefrontTitle';
import BuilderContent from './BuilderContent';
import { isContentBlock } from '@/src/lib/builder-blocks';
import BuilderResizeHandle from './BuilderResizeHandle';

export interface BuilderPreviewProduct {
  id: string;
  name: string;
  price: number | string;
  compareAtPrice?: number | string | null;
  imageUrl?: string | null;
  images?: string[];
  brand?: string | null;
  sku?: string | null;
  category?: string | { name?: string };
}

export interface BuilderBlockActions {
  keyDown(event: KeyboardEvent<HTMLElement>, block: PageBlock): void;
  select(id: string, focusSettings: boolean): void;
  resizeEnd(id: string): void;
  drop(event: DragEvent, parentId: string): void;
}

export const noBuilderSelection: readonly string[] = [];

interface Props {
  block: PageBlock;
  viewport?: BuilderDevice;
  isNested?: boolean;
  isSelected: boolean;
  isTabStop: boolean;
  selectedPath: readonly string[];
  actions: BuilderBlockActions;
  products: BuilderPreviewProduct[];
  config: BuilderStoreConfig;
  accentText: string;
  canvasTextColor: string;
}

export const BuilderBlock = memo(function BuilderBlockView({
  block: source, viewport = 'desktop', isNested = false, isSelected, isTabStop, selectedPath, actions, products,
  config, accentText, canvasTextColor,
}: Props) {
  const block = resolveBlockDevice(source, viewport);
  const childSelection = selectedPath.length > 1 ? selectedPath.slice(1) : noBuilderSelection;
  const imageUrl = builderImageUrl(block.content.url);
  const grid = productGridLayout(block.styles.textAlign);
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
      role="group" aria-label={`Blokk: ${builderBlockLabel(block.type)}`}
      tabIndex={isTabStop ? 0 : -1}
      onKeyDown={event => actions.keyDown(event, block)}
      draggable={!block.styles.positionLocked}
      onDragStart={event => {
        if (event.target !== event.currentTarget || block.styles.positionLocked) return;
        event.stopPropagation();
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('existingBlockId', block.id);
        const rect = event.currentTarget.getBoundingClientRect();
        event.dataTransfer.setData('offsetX', String(event.clientX - rect.left));
        event.dataTransfer.setData('offsetY', String(event.clientY - rect.top));
      }}
      onClick={event => {
        event.stopPropagation();
        const touch = window.matchMedia('(pointer: coarse)').matches;
        if (!touch) event.currentTarget.focus({ preventScroll: true });
        actions.select(block.id, touch);
      }}
      className={`${isNested ? 'relative m-1 group cursor-pointer transition-colors duration-300 rounded-xl border-2 flex flex-col bg-white/5' : 'relative group cursor-pointer transition-colors duration-300 rounded-[2rem] border-2 flex flex-col w-full'} ${isSelected ? 'ring-4 ring-blue-500 shadow-2xl z-20' : 'border-transparent hover:border-white/10'}`}
      style={{
        backgroundColor: bgStyle, color: automaticText, overflow: 'hidden',
        width: block.styles.width || (isNested ? 'auto' : '100%'), maxWidth: isNested ? undefined : '100%', height: block.styles.height || 'auto', minHeight: isNested ? '50px' : '100px',
        position: block.styles.position || 'relative', left: block.styles.left, top: block.styles.top, margin: block.styles.position === 'absolute' ? '0' : undefined,
        ...managedBlockStyle(block),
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
           {imageUrl ? (
             <img src={imageUrl} alt="Logo" style={builderImagePresentation(block)} className="h-full w-full object-contain pointer-events-none" />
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
          data-builder-dropbox
          style={{ minHeight: managedCanvasHeight(block.children ?? [], viewport) }}
          className="w-full h-full p-6 rounded-[2rem] transition-colors relative border border-dashed border-white/20 data-[drag-over]:bg-blue-500/20 data-[drag-over]:border-transparent data-[drag-over]:outline-2 data-[drag-over]:outline-offset-[-2px] data-[drag-over]:outline-dashed data-[drag-over]:outline-blue-400"
          onDrop={(e) => actions.drop(e, block.id)}
        >
          {(!block.children || block.children.length === 0) && (
            <p className="text-blue-500 font-mono text-sm opacity-50 w-full text-center mt-10 pointer-events-none">Húzz ide Képet, Szöveget vagy Gombot!</p>
          )}
          {block.children?.map(child => {
            const onSelectedPath = child.id === selectedPath[0];
            return <BuilderBlock key={child.id} block={child} viewport={viewport} isNested
              isSelected={onSelectedPath && selectedPath.length === 1}
              isTabStop={onSelectedPath && selectedPath.length === 1}
              selectedPath={onSelectedPath ? childSelection : noBuilderSelection}
              actions={actions} products={products} config={config}
              accentText={accentText} canvasTextColor={canvasTextColor} />;
          })}
        </div>
      )}

      {block.type === 'PRODUCT_GRID' && (
        <div className={grid.container}>
          <h3 className={grid.title}>{block.content.title}</h3>
          <div className={grid.marker} style={{ backgroundColor: config.primaryColor, color: accentText }}></div>
          <div className={grid.cards + ' pointer-events-none'}>
            {(() => {
              const selectedIds = new Set(block.content.productIds);
              if (selectedIds.size === 0) return <p className="text-slate-300 col-span-full text-center py-10 border border-dashed border-white/10 rounded-2xl">Még nem adtál hozzá terméket ehhez a rácshoz. Válaszd ki őket a Beállításoknál!</p>;

              const displayProducts = products.filter(p => selectedIds.has(p.id));
              return displayProducts.map((p) => {
                const thumb = p.imageUrl || p.images?.[0];
                const priceNum = Number(p.price);
                const compareNum = p.compareAtPrice ? Number(p.compareAtPrice) : null;
                const hasDiscount = compareNum !== null && compareNum > priceNum;
                const categoryLabel = typeof p.category === 'object' ? p.category?.name : p.category;

                return (
                  <div key={p.id} className="bg-white/5 border border-white/5 rounded-2xl p-5 flex flex-col h-full text-left">
                    <div className="aspect-[4/5] bg-black/40 rounded-xl mb-4 flex items-center justify-center text-5xl overflow-hidden">
                      {thumb ? <img src={thumb} alt={p.name} loading="lazy" decoding="async" className="w-full h-full object-cover" /> : '📦'}
                    </div>
                    <p className="text-[10px] tracking-[0.2em] uppercase mb-1">{categoryLabel || 'ÁLTALÁNOS'}</p>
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
        <div className={`p-4 w-full min-w-0 flex flex-col gap-3 ${block.styles?.height && block.styles.height !== 'auto' ? 'h-full min-h-0' : ''} ${alignClass}`}>
          {imageUrl ? (
            <img
              src={imageUrl}
              draggable={false}
              alt={block.content?.caption || 'User Upload'}
              style={builderImagePresentation(block)}
              className={`block max-w-full object-contain rounded-xl ${block.styles?.height && block.styles.height !== 'auto' ? 'w-full min-h-0 flex-1' : 'h-auto w-auto max-h-[60vh]'} pointer-events-none ${block.styles?.textAlign === 'center' ? 'mx-auto' : block.styles?.textAlign === 'right' ? 'ml-auto' : ''}`}
            />
          ) : (
             <div className={`w-full ${block.styles?.height && block.styles.height !== 'auto' ? 'flex-1 min-h-0' : 'min-h-[150px]'} bg-white/5 border border-dashed border-slate-500 rounded-xl flex items-center justify-center pointer-events-none`}>Tölts fel egy képet!</div>
          )}
          {block.content?.caption && (
            <p className="text-sm w-full pointer-events-none shrink-0">{block.content.caption}</p>
          )}
        </div>
      )}

      {block.type === 'VIDEO' && <div className="p-4">
        {builderVideoUrl(block.content.url) ? (
          <video className="mx-auto max-h-80 max-w-full pointer-events-none" preload="none" aria-label={block.content.caption || 'Videó'} />
        ) : <p className="text-sm">Adj meg egy közvetlen videó URL-t.</p>}
        {block.content.caption && <p className="mt-2 text-sm">{block.content.caption}</p>}
      </div>}
      {block.type === 'REVIEWS' && <div className="p-4">
        <p className="font-bold">{block.content.title || 'Vásárlói értékelések'}</p>
        <p className="text-sm">A publikált oldalon a bolt értékelései jelennek meg.</p>
      </div>}

      {isContentBlock(block.type) && <BuilderContent block={block} editing />}

      {!block.styles.sizeLocked && <BuilderResizeHandle blockId={block.id} horizontal={true} nested={isNested} selected={isSelected} lockAspectRatio={block.styles.lockAspectRatio} onCommit={actions.resizeEnd} />}
    </div>
  );
});
