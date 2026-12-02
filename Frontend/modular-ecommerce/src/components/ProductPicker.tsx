'use client';

import { useEffect, useState } from 'react';
import { fetchWithAuth } from '../lib/api';

type ProductOption = { id: string; name: string };
type Result = { items: ProductOption[]; total: number };

function readOptions(value: unknown): Result {
  if (typeof value !== 'object' || value === null || !('items' in value) || !Array.isArray(value.items) ||
      !('total' in value) || typeof value.total !== 'number' || !Number.isSafeInteger(value.total) || value.total < 0) {
    throw new Error('Érvénytelen terméklista.');
  }
  const items = (value.items as unknown[]).map(item => {
    if (typeof item !== 'object' || item === null || !('id' in item) || typeof item.id !== 'string' ||
        !('name' in item) || typeof item.name !== 'string') throw new Error('Érvénytelen termékadat.');
    return { id: item.id, name: item.name };
  });
  return { items, total: value.total };
}

export function ProductPicker({ storeId, selectedIds, onToggle, admin = false, builder = false }: {
  storeId: string;
  selectedIds: string[];
  onToggle: (id: string) => void;
  admin?: boolean;
  builder?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Result } | null>(null);
  const limit = 30;
  const scope = builder ? 'builder-options' : 'options';
  const key = JSON.stringify([storeId, scope, query, page, retry]);
  const active = result?.key === key ? result : null;
  const selection = new Set(selectedIds);

  useEffect(() => {
    if (!storeId) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit), search: query });
      try {
        const data = readOptions(await fetchWithAuth(`/product/store/${storeId}/${scope}?${params}`, { signal: controller.signal }));
        if (!controller.signal.aborted) setResult({ key, data });
      } catch {
        if (!controller.signal.aborted) setResult({ key });
      }
    }, query ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [storeId, key, page, query, scope]);

  const border = admin ? 'border-indigo-900/30' : 'border-blue-900/30';
  const selectedStyle = admin ? 'bg-indigo-600/20 border-indigo-500 text-white' : 'bg-blue-600/20 border-blue-500 text-white';

  return (
    <fieldset className="space-y-2">
      <legend className="text-[10px] text-gray-400 font-bold uppercase">
        {builder ? 'Megjelenítendő termékek' : 'Válassz termékeket'} ({selectedIds.length} kiválasztva)
      </legend>
      <input type="search" aria-label="Termék keresése" placeholder="Termék keresése" value={query} maxLength={120}
        onChange={event => { setQuery(event.target.value); setPage(1); }}
        className={`w-full rounded-xl border bg-[#000b1a] px-3 py-2 text-sm ${border}`} />
      {!storeId ? <p className="text-sm text-slate-300">Válassz boltot a kereséshez.</p>
        : !active ? <p role="status" className="text-sm text-slate-300">Termékek betöltése…</p>
        : !active.data ? (
          <div role="alert" className="flex items-center gap-2 text-sm text-red-200">
            A termékek betöltése sikertelen.
            <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>Újrapróbálás</button>
          </div>
        ) : !active.data.items.length ? <p role="status" className="text-sm text-slate-300">Nincs találat.</p>
        : (
          <div className={`grid max-h-48 grid-cols-1 gap-2 overflow-y-auto rounded-xl border bg-[#000b1a] p-3 sm:grid-cols-2 md:grid-cols-3 ${border}`}>
            {active.data.items.map(product => {
              const checked = selection.has(product.id);
              return (
                <label key={product.id}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-xs transition ${checked ? selectedStyle : 'border-white/5 bg-white/5 text-gray-300 hover:bg-white/10'}`}>
                  <input type="checkbox" checked={checked} onChange={() => onToggle(product.id)}
                    className={`h-4 w-4 ${admin ? 'accent-indigo-600' : 'accent-blue-600'}`} />
                  <span className="flex-1 truncate font-semibold">{product.name}</span>
                </label>
              );
            })}
          </div>
        )}
      {active?.data && (active.data.total > limit || page > 1) && (
        <div className="flex items-center gap-3 text-sm text-slate-200">
          <button type="button" disabled={page === 1} className="min-h-10 disabled:opacity-50"
            onClick={() => setPage(current => current - 1)}>Előző</button>
          <span aria-live="polite">{page}. oldal</span>
          <button type="button" disabled={page * limit >= active.data.total} className="min-h-10 disabled:opacity-50"
            onClick={() => setPage(current => current + 1)}>Következő</button>
        </div>
      )}
    </fieldset>
  );
}
