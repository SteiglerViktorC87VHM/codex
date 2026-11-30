import type { CSSProperties } from 'react';

const paletteLabels = {
  HERO: 'Főcím',
  PRODUCT_GRID: 'Termékrács',
  TEXT: 'Szöveg',
  NAV: 'Menü',
  IMAGE: 'Kép',
  BUTTON: 'Gomb',
  LOGO: 'Logó',
  EMPTY_BOX: 'Doboz',
} as const;

export type BuilderBlockType = keyof typeof paletteLabels;

export function isBuilderBlockType(type: string): type is BuilderBlockType {
  return Object.hasOwn(paletteLabels, type);
}

export function builderBlockLabel(type: string): string {
  if (isBuilderBlockType(type)) return paletteLabels[type];
  if (type === 'VIDEO') return 'Videó';
  if (type === 'REVIEWS') return 'Értékelések';
  return type;
}

interface BuilderLink {
  id: string;
  text: string;
  targetPageId: string | null;
}

interface BlockContent extends Record<string, unknown> {
  targetPageId?: string | null;
  title?: string;
  subtitle?: string;
  text?: string;
  url?: string;
  caption?: string;
  links?: BuilderLink[];
  link1?: string;
  link2?: string;
  link3?: string;
  productIds?: string[];
}

interface BlockStyles extends CSSProperties {
  textColor?: string;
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

export function componentToBlock(component: StoredComponent): PageBlock {
  const { id, type, config } = component;
  const content = { ...config?.content };
  if (type === 'NAV' && !content.links) {
    // The component ID keeps legacy links distinct even when loaded together.
    const oldLinks = ['link1', 'link2', 'link3'] as const;
    content.links = oldLinks.flatMap(field => {
      const text = content[field];
      return text ? [{ id: `${id}-legacy-${field}`, text, targetPageId: null }] : [];
    });
  }
  return {
    id,
    type,
    content,
    styles: config?.styles || { backgroundColor: 'transparent', textAlign: 'center' },
    children: config?.children || (type === 'EMPTY_BOX' ? [] : undefined),
  };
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
  return blocks.map(block => {
    const dimensions = readStyle(block.id);
    const styles = {
      ...block.styles,
      ...(dimensions?.width ? { width: dimensions.width } : {}),
      ...(dimensions?.height ? { height: dimensions.height } : {}),
    };
    return { ...block, styles, children: block.children ? syncBlockDimensions(block.children, readStyle) : undefined };
  });
}
