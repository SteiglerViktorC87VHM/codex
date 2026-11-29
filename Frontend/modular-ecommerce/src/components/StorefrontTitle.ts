import { createElement } from 'react';

export function StorefrontTitle({ title, className }: { title: unknown; className: string }) {
  return createElement('h1', {
    className,
    style: { whiteSpace: 'pre-line' },
  }, typeof title === 'string' ? title : '');
}
