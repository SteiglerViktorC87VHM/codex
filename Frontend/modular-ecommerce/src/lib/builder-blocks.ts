import type { CSSProperties } from 'react';
import { normalizeBuilderDesign, type BuilderDesign } from './builder-design.ts';

const paletteLabels = {
  HERO: 'Főcím',
  PRODUCT_GRID: 'Termékrács',
  TEXT: 'Szöveg',
  NAV: 'Menü',
  IMAGE: 'Kép',
  BUTTON: 'Gomb',
  LOGO: 'Logó',
  EMPTY_BOX: 'Doboz',
  REVIEWS: 'Értékelések',
  VIDEO: 'Videó',
  DIVIDER: 'Elválasztó',
  PROMOTION: 'Promóciós sáv',
  COUNTDOWN: 'Visszaszámláló',
  FAQ: 'Gyakori kérdések',
  GALLERY: 'Galéria',
  CAROUSEL: 'Lapozható képváltó',
  SOCIAL_LINKS: 'Közösségi hivatkozások',
  CATEGORY_GRID: 'Kategóriarács',
  NEWSLETTER: 'Hírlevél',
  CONTACT: 'Kapcsolat',
} as const;

export type BuilderBlockType = keyof typeof paletteLabels;

export function isBuilderBlockType(type: string): type is BuilderBlockType {
  return Object.hasOwn(paletteLabels, type);
}

export const contentBlockTypes = ['DIVIDER', 'PROMOTION', 'COUNTDOWN', 'FAQ', 'GALLERY', 'CAROUSEL', 'SOCIAL_LINKS', 'CATEGORY_GRID', 'NEWSLETTER', 'CONTACT'] as const;

export function isContentBlock(type: string): type is typeof contentBlockTypes[number] {
  return contentBlockTypes.some(item => item === type);
}

export function builderBlockLabel(type: string): string {
  if (isBuilderBlockType(type)) return paletteLabels[type];
  return type;
}

interface BuilderLink {
  id: string;
  text: string;
  targetPageId: string | null;
}

export type ReviewDisplayField = 'average' | 'distribution' | 'count' | 'author' | 'date' | 'product' | 'verified' | 'reply' | 'link';
export type BuilderReviewOptions = {
  layout?: 'grid' | 'vertical' | 'horizontal';
  limit?: number;
  cardWidth?: number;
  stars?: number[];
  sort?: 'newest' | 'oldest' | 'highest' | 'lowest';
  filters?: boolean;
  paginate?: boolean;
  fields?: Partial<Record<ReviewDisplayField, boolean>>;
};

interface BlockContent extends Record<string, unknown> {
  targetPageId?: string | null;
  title?: string;
  subtitle?: string;
  text?: string;
  url?: string;
  caption?: string;
  poster?: string;
  captions?: string;
  links?: BuilderLink[];
  link1?: string;
  link2?: string;
  link3?: string;
  productIds?: string[];
  reviewIds?: string[];
  reviewMode?: 'grid' | 'featured' | 'interactive';
  reviewOptions?: BuilderReviewOptions;
  columns?: number;
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  itemsText?: string;
  deadline?: string;
  promotionLink?: string;
}

export type BuilderDevice = 'desktop' | 'tablet' | 'mobile';
export type BuilderDeviceStyles = Pick<CSSProperties, 'left' | 'top' | 'width' | 'height' | 'textAlign'> & { hidden?: boolean };

interface BlockStyles extends CSSProperties {
  design?: BuilderDesign;
  textColor?: string;
  layoutMode?: 'flow' | 'free';
  flowSize?: { width: string | null; height: string | null };
  hidden?: boolean;
  positionLocked?: boolean;
  sizeLocked?: boolean;
  layerName?: string;
  imageFit?: 'contain' | 'cover' | 'fill';
  imagePosition?: 'center' | 'left' | 'right' | 'top' | 'bottom';
  lockAspectRatio?: boolean;
  responsive?: Partial<Record<Exclude<BuilderDevice, 'desktop'>, BuilderDeviceStyles>>;
}

export interface PageBlock {
  id: string;
  type: string;
  content: BlockContent;
  styles: BlockStyles;
  children?: PageBlock[];
}

export interface StoredComponent {
  id: string;
  type: string;
  config?: Partial<Pick<PageBlock, 'content' | 'styles' | 'children'>> | null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function flowSizeValue(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 20000) return `${value}px`;
  return typeof value === 'string' &&
    /^(auto|min-content|max-content|fit-content|\d{1,5}(?:\.\d{1,3})?(?:px|%|vw|vh|em|rem))$/.test(value) ? value : null;
}

function normalizeBlock(id: string, type: string, config: unknown, depth: number): PageBlock {
  const original = record(config);
  const content: BlockContent = { ...record(original.content) };
  const styles: BlockStyles = { ...record(original.styles) };
  for (const field of ['title', 'subtitle', 'text', 'url', 'caption', 'poster', 'captions', 'targetPageId', 'itemsText', 'deadline', 'promotionLink'] as const) {
    if (content[field] != null && typeof content[field] !== 'string') delete content[field];
  }
  for (const field of ['backgroundColor', 'textColor', 'fontFamily', 'fontStyle', 'fontWeight', 'width', 'height', 'left', 'top', 'position', 'textAlign'] as const) {
    if (styles[field] != null && !['string', 'number'].includes(typeof styles[field])) delete styles[field];
  }
  if (styles.design !== undefined) styles.design = normalizeBuilderDesign(styles.design);
  if (styles.flowSize) {
    const size = record(styles.flowSize);
    styles.flowSize = { width: flowSizeValue(size.width), height: flowSizeValue(size.height) };
  }
  if (styles.layoutMode !== 'flow' && styles.layoutMode !== 'free') delete styles.layoutMode;
  if (styles.zIndex != null && !Number.isSafeInteger(styles.zIndex)) delete styles.zIndex;
  for (const field of ['hidden', 'positionLocked', 'sizeLocked', 'lockAspectRatio'] as const) {
    if (typeof styles[field] !== 'boolean') delete styles[field];
  }
  if (typeof styles.layerName !== 'string' || styles.layerName.length > 80) delete styles.layerName;
  if (styles.responsive) {
    const source = record(styles.responsive);
    const responsive: NonNullable<BlockStyles['responsive']> = {};
    for (const device of ['tablet', 'mobile'] as const) {
      const candidate = record(source[device]);
      const override: BuilderDeviceStyles = {};
      for (const key of ['left', 'top', 'width', 'height'] as const) {
        const value = candidate[key];
        if (typeof value === 'string' && /^\d{1,5}px$/.test(value) && Number.parseInt(value, 10) <= 20000) override[key] = value;
      }
      if (candidate.textAlign === 'left' || candidate.textAlign === 'center' || candidate.textAlign === 'right') override.textAlign = candidate.textAlign;
      if (typeof candidate.hidden === 'boolean') override.hidden = candidate.hidden;
      if (Object.keys(override).length) responsive[device] = override;
    }
    styles.responsive = responsive;
  }
  if (type === 'PRODUCT_GRID' && !Array.isArray(content.productIds)) delete content.productIds;
  if (type === 'REVIEWS') {
    for (const field of ['productIds', 'reviewIds'] as const) {
      if (Array.isArray(content[field])) content[field] = content[field].filter(id => typeof id === 'string').slice(0, 40);
      else delete content[field];
    }
    if (!['grid', 'featured', 'interactive'].includes(String(content.reviewMode))) delete content.reviewMode;
    if (![1, 2, 3].includes(Number(content.columns))) delete content.columns;
    if (content.reviewOptions) {
      const candidate = record(content.reviewOptions);
      const opts: BuilderReviewOptions = {};
      if (candidate.layout === 'grid' || candidate.layout === 'vertical' || candidate.layout === 'horizontal') opts.layout = candidate.layout;
      if (candidate.sort === 'newest' || candidate.sort === 'oldest' || candidate.sort === 'highest' || candidate.sort === 'lowest') opts.sort = candidate.sort;
      if (typeof candidate.limit === 'number' && Number.isInteger(candidate.limit) && candidate.limit >= 1 && candidate.limit <= 40) opts.limit = candidate.limit;
      if (typeof candidate.cardWidth === 'number' && Number.isInteger(candidate.cardWidth) &&
          candidate.cardWidth >= 120 && candidate.cardWidth <= 800) opts.cardWidth = candidate.cardWidth;
      if (Array.isArray(candidate.stars)) opts.stars = (candidate.stars as unknown[]).filter((value): value is number =>
        typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5).slice(0, 5);
      if (typeof candidate.filters === 'boolean') opts.filters = candidate.filters;
      if (typeof candidate.paginate === 'boolean') opts.paginate = candidate.paginate;
      const fields = record(candidate.fields);
      opts.fields = {};
      for (const key of ['average', 'distribution', 'count', 'author', 'date', 'product', 'verified', 'reply', 'link'] as const) {
        if (typeof fields[key] === 'boolean') opts.fields[key] = fields[key];
      }
      content.reviewOptions = opts;
    }
  }
  if (type === 'NAV') {
    if (Array.isArray(content.links)) {
      content.links = content.links.flatMap((raw, index) => {
        const link = record(raw);
        return typeof link.text === 'string' ? [{
          id: typeof link.id === 'string' ? link.id : `${id}-link-${index}`,
          text: link.text,
          targetPageId: typeof link.targetPageId === 'string' ? link.targetPageId : null,
        }] : [];
      });
    } else {
      const oldLinks = ['link1', 'link2', 'link3'] as const;
      content.links = oldLinks.flatMap(field => {
        const text = content[field];
        return typeof text === 'string' && text ? [{ id: `${id}-legacy-${field}`, text, targetPageId: null }] : [];
      });
    }
  }
  const children = depth < 32 && Array.isArray(original.children)
    ? original.children.flatMap(raw => {
      const child = record(raw);
      return typeof child.id === 'string' && typeof child.type === 'string'
        ? [normalizeBlock(child.id, child.type, child, depth + 1)]
        : [];
    })
    : type === 'EMPTY_BOX' ? [] : undefined;
  return {
    id, type, content, children,
    styles: original.styles == null && depth === 0 ? { backgroundColor: 'transparent', textAlign: 'center' } : styles,
  };
}

export function componentToBlock(component: StoredComponent): PageBlock {
  return normalizeBlock(component.id, component.type, component.config, 0);
}

export function builderImageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u001f\u007f]/.test(value.trim())) return undefined;
  const source = value.trim();
  if (/^data:image\/[a-z0-9+.-]+(?:;[^,]*)?,/i.test(source)) return source;
  try {
    const url = new URL(source, 'https://example.invalid');
    if ((['https:', 'http:', 'blob:'].includes(url.protocol)) && !url.username && !url.password) return source;
  } catch {
    return undefined;
  }
}

export function blockToComponentPayload(block: PageBlock, order: number, pageId: string) {
  return {
    id: block.id,
    type: block.type,
    order,
    pageId,
    config: { content: block.content, styles: block.styles, children: block.children },
  };
}

export function syncBlockDimensions(
  blocks: PageBlock[],
  readStyle: (id: string) => { width: string; height: string } | undefined,
): PageBlock[] {
  let changed = false;
  const updated = blocks.map(block => {
    const dimensions = readStyle(block.id);
    const children = block.children && syncBlockDimensions(block.children, readStyle);
    const width = dimensions?.width || block.styles.width;
    const height = dimensions?.height || block.styles.height;
    if (width === block.styles.width && height === block.styles.height && children === block.children) return block;
    changed = true;
    const styles = {
      ...block.styles,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
    };
    return { ...block, styles, children };
  });
  return changed ? updated : blocks;
}

export function builderVideoAssetUrl(value: unknown, extension: RegExp): string | undefined {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u001f\u007f]/.test(value.trim())) return undefined;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && !url.username && !url.password && extension.test(url.pathname)) return url.href;
  } catch { /* Invalid older data remains inert. */ }
}

export function builderVideoUrl(value: unknown): string | undefined {
  return builderVideoAssetUrl(value, /\.(mp4|webm|ogv|ogg)$/i);
}
