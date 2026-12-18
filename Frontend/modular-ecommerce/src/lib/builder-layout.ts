import { builderDesignStyle } from './builder-design.ts';
import type { BuilderDevice, PageBlock } from './builder-blocks';
import type { CSSProperties } from 'react';

export function blockPlacement(block: PageBlock, nested = false): 'flow' | 'free' {
  return block.styles.layoutMode ?? (nested && block.styles.position === 'absolute' ? 'free' : 'flow');
}

export function builderPixels(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, value);
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?px$/.test(value)) return 0;
  return Math.max(0, Number.parseFloat(value));
}

export function builderGuide(position: number, size: number, lines: readonly number[]) {
  let nearest: { line: number; position: number } | undefined;
  let distance = 6;
  for (const edge of [0, size / 2, size]) {
    for (const line of lines) {
      const delta = Math.abs(line - position - edge);
      if (delta > distance || (nearest && delta === distance)) continue;
      distance = delta;
      nearest = { line, position: Math.round(line - edge) };
    }
  }
  return nearest;
}

export function layerOf(block: PageBlock): number {
  return Number.isSafeInteger(block.styles.zIndex) ? Number(block.styles.zIndex) : 0;
}

export function managedBlockStyle(block: PageBlock) {
  if (block.styles.hidden) return { display: 'none' as const };
  if (block.styles.layoutMode === 'flow') return { position: 'relative' as const };
  if (block.styles.layoutMode !== 'free') return {};
  const { minWidth, maxWidth } = block.styles.design ?? {};
  const width = Math.max(minWidth ?? 0, Math.min(maxWidth ?? Infinity, Math.max(24, builderPixels(block.styles.width))));
  const horizontal = `min(${builderPixels(block.styles.left)}px, max(0px, calc(100% - ${width}px)))`;
  return {
    position: 'absolute' as const, left: horizontal, top: builderPixels(block.styles.top),
    margin: 0, zIndex: layerOf(block),
    maxWidth: maxWidth === undefined ? `calc(100% - ${horizontal})` : `min(${maxWidth}px, 100% - ${horizontal})`,
  };
}

export function builderBlockSurface(block: PageBlock, nested: boolean, color: string): CSSProperties {
  const { styles } = block;
  return {
    backgroundColor: styles.backgroundColor, color, textAlign: styles.textAlign, overflow: 'hidden',
    width: styles.width || (nested ? 'auto' : '100%'), maxWidth: nested ? undefined : '100%',
    height: styles.height || 'auto', minHeight: nested ? 50 : 100,
    position: nested ? styles.position || 'relative' : 'relative',
    left: nested ? styles.left : undefined, top: nested ? styles.top : undefined,
    margin: !nested || styles.position === 'absolute' ? 0 : undefined,
    ...builderDesignStyle(styles.design, styles.backgroundColor),
    ...managedBlockStyle(block),
  };
}

export const builderBoxClass = 'relative isolate h-full w-full rounded-[2rem] p-6';

export function builderBoxSurface(block: PageBlock, device: BuilderDevice): CSSProperties {
  const { columnWidth, gap } = block.styles.design ?? {};
  return {
    minHeight: managedCanvasHeight(block.children ?? [], device, true),
    ...(columnWidth !== undefined ? {
      display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${columnWidth}px), 1fr))`, gap,
    } : gap !== undefined ? { display: 'flex', flexDirection: 'column', gap } : {}),
  };
}

export function resolveBlockDevice(block: PageBlock, device: BuilderDevice): PageBlock {
  const override = device === 'desktop' ? undefined : block.styles.responsive?.[device];
  return override ? { ...block, styles: { ...block.styles, ...override } } : block;
}

export function managedCanvasHeight(blocks: readonly PageBlock[], device: BuilderDevice = 'desktop', nested = false): number | undefined {
  let height: number | undefined;
  for (const source of blocks) {
    const block = resolveBlockDevice(source, device);
    if (block.styles.layoutMode !== 'free' || block.styles.hidden) continue;
    const minimum = block.styles.design?.minHeight ?? (nested ? 50 : 100);
    const maximum = block.styles.design?.maxHeight ?? Infinity;
    const bottom = builderPixels(block.styles.top) + Math.max(minimum, Math.min(maximum, builderPixels(block.styles.height)));
    height = Math.max(height ?? 0, bottom);
  }
  return height;
}

export function reorderLayers(blocks: PageBlock[], id: string, move: 'front' | 'back' | 'up' | 'down') {
  const layers = blocks.filter(block => block.styles.layoutMode === 'free').sort((a, b) => layerOf(a) - layerOf(b));
  const index = layers.findIndex(block => block.id === id);
  if (index < 0) return blocks;
  if (move === 'front' || move === 'back') {
    const ranks = layers.filter(block => block.id !== id).map(layerOf);
    const zIndex = move === 'front' ? Math.max(0, ...ranks) + 1 : Math.min(0, ...ranks) - 1;
    return blocks.map(block => block.id === id ? { ...block, styles: { ...block.styles, zIndex } } : block);
  }
  const destination = Math.max(0, Math.min(layers.length - 1, index + (move === 'up' ? 1 : -1)));
  if (index === destination) return blocks;
  const [picked] = layers.splice(index, 1);
  layers.splice(destination, 0, picked);
  const ranks = new Map(layers.map((block, zIndex) => [block.id, zIndex + 1]));
  return blocks.map(block => {
    const zIndex = ranks.get(block.id);
    return zIndex === undefined || zIndex === layerOf(block) ? block : { ...block, styles: { ...block.styles, zIndex } };
  });
}

export function builderImagePresentation(block: PageBlock): CSSProperties {
  const fit = block.styles.imageFit === 'cover' || block.styles.imageFit === 'fill' ? block.styles.imageFit : 'contain';
  const position = block.styles.imagePosition;
  const objectPosition = position === 'left' || position === 'right' || position === 'top' || position === 'bottom'
    ? position : 'center';
  const size = block.content.intrinsicWidth;
  return { objectFit: fit, objectPosition,
    maxWidth: fit === 'contain' && typeof size === 'number' && Number.isSafeInteger(size) && size > 0 && size <= 50000
      ? `min(100%, ${size}px)` : '100%' };
}

export function productGridLayout(alignment: unknown) {
  const horizontal = alignment === 'left' ? 'left' : alignment === 'right' ? 'right' : 'center';
  return {
    container: `@container h-full w-full p-4 sm:p-6 ${horizontal === 'left' ? 'text-left' : horizontal === 'right' ? 'text-right' : 'text-center'}`,
    title: 'mb-2 w-full break-words text-4xl font-black',
    marker: `mb-8 h-1.5 w-16 rounded-full ${horizontal === 'left' ? '' : horizontal === 'right' ? 'ml-auto' : 'mx-auto'}`,
    cards: 'grid w-full grid-cols-1 gap-6 @min-[30rem]:grid-cols-2 @min-[55rem]:grid-cols-4',
    empty: 'col-span-full rounded-2xl border border-dashed border-current py-10 text-center',
  };
}
