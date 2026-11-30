'use client';

import { API_URL } from '../lib/api-base';
import { useEffect, useId, useRef, useState } from 'react';

interface Notification {
  id: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

interface NotificationPage {
  items: Notification[];
  total: number;
  unreadCount: number;
  nextOffset: number | null;
}

const emptyPage: NotificationPage = { items: [], total: 0, unreadCount: 0, nextOffset: null };

async function notificationRequest(path: string, { method = 'GET', signal }: RequestInit = {}) {
  const token = localStorage.getItem('token');
  if (!token) throw new Error('Bejelentkezés szükséges.');
  const response = await fetch(`${API_URL}/notifications/${path}`, {
    method,
    signal,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Az értesítési művelet sikertelen.');
  return response;
}

async function getPage(offset: number, signal?: AbortSignal): Promise<NotificationPage> {
  const response = await notificationRequest(`my-notifications/page?offset=${offset}`, { signal });
  return response.json();
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<NotificationPage>(emptyPage);
  const [busy, setBusy] = useState(true);
  const [failedOffset, setFailedOffset] = useState<number | null>(null);
  const [mutationError, setMutationError] = useState('');
  const dropdownId = useId();
  const dropdown = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const markedOnOpen = useRef(false);
  const nextOffset = page.nextOffset;

  useEffect(() => {
    const controller = new AbortController();
    const initial = localStorage.getItem('token') ? getPage(0, controller.signal) : Promise.resolve(emptyPage);
    void initial
      .then(initial => { if (!controller.signal.aborted) setPage(initial); })
      .catch(() => { if (!controller.signal.aborted) setFailedOffset(0); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (event.target instanceof Node && !dropdown.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  async function loadPage(offset: number) {
    setBusy(true);
    setFailedOffset(null);
    try {
      const result = await getPage(offset);
      setPage(previous => {
        if (offset === 0) return result;
        const seen = new Set(previous.items.map(item => item.id));
        return { ...result, items: [...previous.items, ...result.items.filter(item => !seen.has(item.id))] };
      });
    } catch {
      setFailedOffset(offset);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!open) {
      markedOnOpen.current = false;
      return;
    }
    if (busy || page.unreadCount === 0 || markedOnOpen.current) return;
    markedOnOpen.current = true;
    setBusy(true);
    setMutationError('');
    void notificationRequest('read-all', { method: 'PATCH' })
      .then(() => setPage(previous => ({
        ...previous,
        unreadCount: 0,
        items: previous.items.map(item => ({ ...item, is_read: true })),
      })))
      .catch(() => setMutationError('Az értesítéseket nem sikerült olvasottnak jelölni.'))
      .finally(() => setBusy(false));
  }, [open, busy, page.unreadCount]);

  async function remove(item?: Notification) {
    if (!item && !confirm('Biztosan törlöd az összes értesítésedet?')) return;
    setBusy(true);
    setMutationError('');
    try {
      await notificationRequest(item?.id ?? 'delete-all', { method: 'DELETE' });
      if (!item) {
        setPage(emptyPage);
        setFailedOffset(null);
        setOpen(false);
        trigger.current?.focus();
        return;
      }

      setPage(previous => ({
        items: previous.items.filter(entry => entry.id !== item.id),
        unreadCount: Math.max(0, previous.unreadCount - Number(!item.is_read)),
        total: previous.total - 1,
        nextOffset: previous.nextOffset === null ? null : previous.nextOffset - 1,
      }));
      setFailedOffset(previous => previous === null ? null : Math.max(0, previous - 1));
      trigger.current?.focus();
    } catch {
      setMutationError('Az értesítést nem sikerült törölni.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={dropdown} className="relative z-50" onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return;
      setOpen(false);
      trigger.current?.focus();
    }}>
      <button ref={trigger} type="button" aria-label={page.unreadCount ? `Értesítések, ${page.unreadCount} olvasatlan` : 'Értesítések'} aria-expanded={open} aria-controls={dropdownId}
        onClick={() => setOpen(value => !value)}
        className="relative min-h-11 min-w-11 rounded-full border border-white/10 bg-slate-800/50 p-2.5 hover:bg-slate-700/50">
        <span className="text-xl" aria-hidden="true">🔔</span>
        {page.unreadCount > 0 && (
          <span aria-hidden="true"
            className="absolute -right-1 -top-1 rounded-full border-2 border-[#000b1a] bg-red-700 px-1.5 text-xs font-bold text-white">
            {page.unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section id={dropdownId} aria-label="Értesítések listája" aria-busy={busy}
          className="absolute right-0 top-14 flex max-h-[min(400px,70dvh)] w-80 max-w-[calc(100vw-5rem)] flex-col overflow-hidden rounded-2xl border border-blue-900/50 bg-[#001529] text-white shadow-xl">
          <header className="flex items-center justify-between border-b border-white/10 p-3">
            <h3 className="text-sm font-bold text-blue-200">Értesítések</h3>
            <span className="text-xs text-slate-300">{page.total} üzenet</span>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {page.items.length === 0 && !busy && failedOffset === null && (
              <p className="p-4 text-sm text-slate-300">Nincsenek értesítések.</p>
            )}
            <ul>
              {page.items.map(item => (
                <li key={item.id} className={`flex items-start gap-2 border-b border-white/10 p-3 ${item.is_read ? '' : 'bg-blue-900/25'}`}>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm">{item.message}</p>
                    <time dateTime={item.created_at} className="text-xs text-slate-300">
                      {new Date(item.created_at).toLocaleString('hu-HU')}
                    </time>
                  </div>
                  <button type="button" aria-label={`Értesítés törlése: ${item.message}`} disabled={busy}
                    onClick={() => void remove(item)} className="min-h-11 rounded-lg px-2 text-xs text-red-200 hover:bg-red-950">
                    Törlés
                  </button>
                </li>
              ))}
            </ul>
            {failedOffset !== null && (
              <div role="alert" className="p-3 text-sm text-red-200">
                Az értesítések nem érhetők el. <button type="button" className="underline"
                  disabled={busy} onClick={() => void loadPage(failedOffset)}>Újrapróbálás</button>
              </div>
            )}
            {failedOffset === null && nextOffset !== null && (
              <button type="button" disabled={busy} onClick={() => void loadPage(nextOffset)}
                className="min-h-11 w-full px-3 text-sm text-blue-200 underline">
                Régebbi értesítések
              </button>
            )}
          </div>
          {mutationError && <p role="alert" className="p-3 text-sm text-red-200">{mutationError}</p>}
          {page.total > 0 && (
            <button type="button" disabled={busy} onClick={() => void remove()}
              className="min-h-11 border-t border-white/10 px-4 text-sm font-semibold text-red-200 hover:bg-red-950">
              Összes törlése
            </button>
          )}
        </section>
      )}
    </div>
  );
}
