import { memo, type DragEvent, type KeyboardEvent } from 'react';
import BuilderVideo from '@/src/components/BuilderVideo';
import { contrastingText } from '@/src/lib/contrast';
import { builderImageUrl, builderBlockLabel, type BuilderDevice, type PageBlock } from '@/src/lib/builder-blocks';
import type { BuilderStoreConfig } from '@/src/lib/builder-drafts';
import { builderImagePresentation, builderBlockSurface, builderBoxClass, builderBoxSurface, productGridLayout, resolveBlockDevice } from '@/src/lib/builder-layout';
import StoreReviews from './StoreReviews';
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
  select(id: string, focusSettings: boolean, extend?: boolean): void;
  resizeEnd(id: string): void;
  drop(event: DragEvent, parentId: string): void;
}

export const noBuilderSelection: readonly string[] = [];

interface Props {
  block: PageBlock;
  viewport?: BuilderDevice;
  storeId: string;
  storeSlug: string;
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
  config, accentText, canvasTextColor, storeId, storeSlug,
}: Props) {
  const block = resolveBlockDevice(source, viewport);
  const childSelection = selectedPath.length > 1 ? selectedPath.slice(1) : noBuilderSelection;
  const imageUrl = builderImageUrl(block.content.url);
  const grid = productGridLayout(block.styles.textAlign);
  const bgStyle = block.styles.backgroundColor === 'transparent' ? 'transparent' : block.styles.backgroundColor;
  const alignClass = block.styles.textAlign === 'left' ? 'justify-start items-start text-left' : block.styles.textAlign === 'right' ? 'justify-end items-end text-right' : 'justify-center items-center text-center';

  const automaticText = bgStyle && bgStyle !== 'transparent' ? contrastingText(bgStyle) : canvasTextColor;
  const textColorStyle = block.styles.design?.color || block.styles.textColor || automaticText;
  const fontFamilyStyle = block.styles.design?.fontFamily || block.styles.fontFamily || 'sans-serif';

  return (
    <div
      id={block.id}
      data-block-type={block.type}
      data-nested={isNested}
      data-builder-groupable={block.styles.layoutMode === 'free' && !block.styles.hidden && !block.styles.positionLocked ? true : undefined}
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
        actions.select(block.id, touch, event.shiftKey);
      }}
      data-builder-surface={block.styles.design ? true : undefined}
      data-builder-hover={block.styles.design?.hover}
      data-builder-animation={block.styles.design?.animation}
      className={`${isNested ? 'm-1 rounded-xl bg-white/5' : 'rounded-[2rem] w-full'} group cursor-pointer relative flex flex-col data-[builder-group-selected]:outline-2 data-[builder-group-selected]:outline-cyan-400 ${isSelected ? 'ring-4 ring-blue-500' : 'hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-white/20'}`}
      style={builderBlockSurface(block, isNested, automaticText)}
    >
      {block.type === 'HERO' && (
        <header className={`relative py-12 px-4 sm:px-8 rounded-[2rem] w-full flex flex-col h-full ${alignClass}`}>
          {block.styles.backgroundColor === 'transparent' && <div className="absolute inset-0" style={{ background: `linear-gradient(to bottom right, ${config.secondaryColor}, transparent)` }}></div>}
          <div className="absolute top-0 right-0 w-2/3 h-full blur-[120px] rounded-full opacity-20 pointer-events-none" style={{ backgroundColor: config.primaryColor, color: accentText }}></div>
          <div className="relative z-10 w-full h-full flex flex-col justify-inherit">
            <StorefrontTitle className="break-words text-3xl sm:text-5xl lg:text-7xl font-black mb-6 leading-[1.1] w-full" title={block.content.title} />
            <p className="text-xl whitespace-pre-wrap w-full" style={{ color: textColorStyle, fontFamily: fontFamilyStyle }}>{block.content.subtitle}</p>
          </div>
        </header>
      )}

      {block.type === 'TEXT' && (
        <div className={`p-8 w-full flex flex-col h-full ${alignClass}`}>
          <p className="text-lg whitespace-pre-wrap w-full" style={{ fontWeight: block.styles.design?.fontWeight ?? block.styles.fontWeight, fontStyle: block.styles.fontStyle, color: textColorStyle, fontFamily: fontFamilyStyle }}>{block.content.text}</p>
        </div>
      )}

      {block.type === 'LOGO' && (
        <div className={`p-4 w-full h-full flex ${alignClass}`}>
           {imageUrl ? (
             <img src={imageUrl} alt="Logo" style={builderImagePresentation(block)} className="h-full w-full object-contain pointer-events-none" />
           ) : (
             <h2 className="font-black text-4xl tracking-tighter">{block.content.text}</h2>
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
          <div data-builder-gap className={`flex flex-wrap gap-3 text-sm font-bold w-full ${alignClass}`}>
             {(block.content.links || []).map(link => (
               <span key={link.id} className="inline-flex min-h-11 items-center rounded-md px-2">{link.text}</span>
             ))}
          </div>
        </nav>
      )}

      {block.type === 'EMPTY_BOX' && (
        <div
          data-builder-dropbox
          style={builderBoxSurface(block, viewport)}
          className={`${builderBoxClass} outline outline-1 -outline-offset-1 outline-dashed outline-white/20 data-[drag-over]:bg-blue-500/20 data-[drag-over]:outline-2 data-[drag-over]:outline-blue-400`}
          onDrop={(e) => actions.drop(e, block.id)}
        >
          {(!block.children || block.children.length === 0) && (
            <p className="absolute inset-x-0 top-8 text-blue-500 font-mono text-sm opacity-50 text-center pointer-events-none">Húzz ide Képet, Szöveget vagy Gombot!</p>
          )}
          {block.children?.map(child => {
            const onSelectedPath = child.id === selectedPath[0];
            return <BuilderBlock key={child.id} block={child} viewport={viewport} isNested
              isSelected={onSelectedPath && selectedPath.length === 1}
              isTabStop={onSelectedPath && selectedPath.length === 1}
              selectedPath={onSelectedPath ? childSelection : noBuilderSelection}
              actions={actions} products={products} config={config} storeId={storeId} storeSlug={storeSlug}
              accentText={accentText} canvasTextColor={canvasTextColor} />;
          })}
        </div>
      )}

      {block.type === 'PRODUCT_GRID' && (
        <div className={grid.container} style={{ fontFamily: fontFamilyStyle }}>
          <h3 className={grid.title}>{block.content.title}</h3>
          <div className={grid.marker} style={{ backgroundColor: config.primaryColor, color: accentText }}></div>
          <div data-builder-gap className={grid.cards + ' pointer-events-none'}>
            {(() => {
              const selectedIds = new Set(block.content.productIds);
              if (selectedIds.size === 0) return <p className={grid.empty}>Nincs megjeleníthető termék.</p>;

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
                      <button type="button" tabIndex={-1} className="w-full py-2 text-sm border border-current rounded-lg font-bold">Részletek</button>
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
             <div className={`w-full ${block.styles?.height && block.styles.height !== 'auto' ? 'flex-1 min-h-0' : 'min-h-[150px]'} bg-white/5 border border-dashed border-slate-500 rounded-xl flex items-center justify-center pointer-events-none`} style={{ color: textColorStyle }}>Tölts fel egy képet!</div>
          )}
          {block.content?.caption && (
            <p className="text-sm w-full pointer-events-none shrink-0" style={{ color: textColorStyle }}>{block.content.caption}</p>
          )}
        </div>
      )}

      {block.type === 'VIDEO' && <BuilderVideo content={block.content} editing />}

      {block.type === 'REVIEWS' && <StoreReviews storeId={isSelected ? storeId : ''} slug={storeSlug} preview
        mode={block.content.reviewMode} products={block.content.productIds}
        selected={block.content.reviewIds} options={block.content.reviewOptions}
        columns={block.content.columns} heading={block.content.title} />}

      {isContentBlock(block.type) && <BuilderContent block={block} editing store={{ id: storeId, slug: storeSlug }} />}

      {!block.styles.sizeLocked && <BuilderResizeHandle blockId={block.id} horizontal={true} nested={isNested} selected={isSelected} lockAspectRatio={block.styles.lockAspectRatio} onCommit={actions.resizeEnd} />}
    </div>
  );
});
