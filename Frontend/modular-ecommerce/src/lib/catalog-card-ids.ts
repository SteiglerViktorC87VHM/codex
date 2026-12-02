import type { PageBlock } from './builder-blocks';

const productIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function catalogCardIds(blocks: readonly PageBlock[]): string[] {
  const ids = new Set<string>();
  const visit = (items: readonly PageBlock[]) => {
    for (const block of items) {
      if (block.type === 'PRODUCT_GRID' && Array.isArray(block.content.productIds)) {
        for (const id of block.content.productIds) {
          if (typeof id === 'string' && productIdPattern.test(id)) ids.add(id.toLowerCase());
        }
      }
      if (block.children) visit(block.children);
    }
  };
  visit(blocks);
  return [...ids];
}
