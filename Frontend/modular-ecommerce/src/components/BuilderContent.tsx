'use client';

import { useEffect, useState } from 'react';
import { builderImageUrl } from '@/src/lib/builder-blocks';
import type { PageBlock } from '@/src/lib/builder-blocks';
import { StoreCategoryLinks, StoreContactForm, StoreNewsletter } from './StoreBuilderActions';

function entries(value: unknown) {
  if (typeof value !== 'string') return [];
  return value.split(/\r?\n/).slice(0, 20).flatMap(line => {
    const separator = line.indexOf('|');
    if (separator < 0) return [];
    const key = line.slice(0, separator).trim();
    const label = line.slice(separator + 1).trim();
    return key && label ? [{ key, label }] : [];
  });
}

function externalLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function Countdown({ input }: { input: unknown }) {
  const end = typeof input === 'string' ? Date.parse(input) : NaN;
  const [sample, setSample] = useState<{ end: number; seconds: number }>();
  useEffect(() => {
    if (!Number.isFinite(end)) return;
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setSample({ end, seconds });
      if (seconds > 0) timer = setTimeout(tick, 1000);
    }
    tick();
    return () => clearTimeout(timer);
  }, [end]);

  const seconds = sample?.end === end ? sample.seconds : null;
  if (!Number.isFinite(end)) return null;
  if (seconds === null) return <p>Visszaszámlálás betöltése…</p>;
  if (seconds === 0) return <p>Az ajánlat véget ért.</p>;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  return <p role="timer" className="font-mono tabular-nums">{days} nap · {hours} óra · {minutes} perc · {seconds % 60} mp</p>;
}

function Gallery({ rows, carousel }: { rows: ReturnType<typeof entries>; carousel: boolean }) {
  const [index, setIndex] = useState(0);
  const images = rows.flatMap(row => {
    const src = builderImageUrl(row.key);
    return src ? [{ src, alt: row.label }] : [];
  });
  if (!images.length) return null;
  if (!carousel) return <ul data-builder-gap className="grid gap-3 sm:grid-cols-2">
    {images.map((image, i) => <li key={i}><img {...image} loading="lazy"
      className="max-h-80 w-full rounded-lg object-contain" /></li>)}
  </ul>;
  const current = index % images.length;
  return <div aria-label="Képváltó" className="space-y-2">
    <img {...images[current]} className="max-h-80 w-full rounded-lg object-contain" />
    {images.length > 1 && <div data-builder-gap className="flex items-center justify-center gap-3">
      <button type="button" onClick={() => setIndex((current + images.length - 1) % images.length)}
        className="min-h-11 rounded border px-3">Előző kép</button>
      <span aria-live="polite">{current + 1} / {images.length}</span>
      <button type="button" onClick={() => setIndex((current + 1) % images.length)}
        className="min-h-11 rounded border px-3">Következő kép</button>
    </div>}
  </div>;
}

export default function BuilderContent({ block, editing = false, store }: { block: PageBlock; editing?: boolean; store?: { id: string; slug: string } }) {
  const { type, content, styles } = block;
  const rows = entries(content.itemsText);
  const promotionLink = typeof content.promotionLink === 'string' ? externalLink(content.promotionLink) : null;
  if (type === 'DIVIDER') return <div className="my-auto px-6 py-5"><hr className="border-current opacity-50" /></div>;
  return <div inert={editing} className="w-full min-w-0 space-y-3 break-words p-4" style={{ textAlign: styles.textAlign }}>
    {content.title && <h3 className="font-bold">{content.title}</h3>}
    {type === 'CATEGORY_GRID' && store && <StoreCategoryLinks storeId={store.id} slug={store.slug} />}
    {type === 'NEWSLETTER' && store && <StoreNewsletter storeId={store.id} slug={store.slug} />}
    {type === 'CONTACT' && content.text && <p className="whitespace-pre-wrap">{content.text}</p>}
    {type === 'CONTACT' && store && <StoreContactForm storeId={store.id} />}
    {type === 'PROMOTION' && content.text && <p className="whitespace-pre-wrap">{content.text}</p>}
    {type === 'PROMOTION' && promotionLink &&
      <a href={promotionLink} className="inline-block py-2 underline">Ajánlat megnyitása</a>}
    {type === 'COUNTDOWN' && <Countdown input={content.deadline} />}
    {type === 'FAQ' && rows.map(({ key, label }, i) => <details key={i} className="rounded border border-current p-2 text-left">
      <summary className="min-h-9 cursor-pointer font-semibold">{key}</summary><p className="whitespace-pre-wrap">{label}</p>
    </details>)}
    {(type === 'GALLERY' || type === 'CAROUSEL') && <Gallery rows={rows} carousel={type === 'CAROUSEL'} />}
    {type === 'SOCIAL_LINKS' && <ul className="flex flex-wrap justify-center gap-2">
      {rows.flatMap(({ key, label }, i) => {
        const href = externalLink(key);
        return href ? [<li key={i}><a href={href} className="inline-flex min-h-11 items-center rounded border px-3">{label}</a></li>] : [];
      })}
    </ul>}
  </div>;
}
