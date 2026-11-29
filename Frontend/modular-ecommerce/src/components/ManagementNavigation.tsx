'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export default function ManagementNavigation({
  label,
  children,
  headerActions,
}: {
  label: string;
  children: ReactNode;
  headerActions?: ReactNode;
}) {
  const id = useId();
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    const wideScreen = window.matchMedia('(min-width: 64rem)');
    function resize() {
      if (wideScreen.matches) {
        drawer.current?.close();
        setExpanded(false);
      }
      setDesktop(wideScreen.matches);
    }
    resize();
    wideScreen.addEventListener('change', resize);
    return () => wideScreen.removeEventListener('change', resize);
  }, []);

  function close() {
    if (!drawer.current?.matches(':modal')) return;
    drawer.current.close();
    setExpanded(false);
    trigger.current?.focus();
  }

  return (
    <>
      <header className={`sticky top-0 z-40 flex items-center gap-3 border-b border-blue-900/40 bg-[#001529] px-3 py-2 text-white ${headerActions ? 'lg:ml-64 lg:px-8' : 'lg:hidden'}`}>
        <button ref={trigger} type="button" aria-expanded={expanded} aria-controls={id}
          onClick={() => {
            drawer.current?.showModal();
            setExpanded(true);
            closeButton.current?.focus();
          }}
          className="min-h-11 rounded-lg border border-blue-400/40 px-4 text-sm font-semibold lg:hidden">Menü</button>
        <span className="text-sm font-semibold">{label}</span>
        {headerActions && <div className="ml-auto flex items-center gap-2 sm:gap-4">{headerActions}</div>}
      </header>
      {desktop ? (
        <aside aria-label={label}
          className="fixed inset-y-0 left-0 hidden w-64 flex-col overflow-y-auto border-r border-blue-900/40 bg-[#001529] p-5 text-white shadow-xl lg:flex">
          {children}
        </aside>
      ) : (
        <dialog ref={drawer} id={id} aria-label={label} onCancel={event => { event.preventDefault(); close(); }}
          onClick={event => {
            if (event.target === event.currentTarget ||
                (event.target instanceof Element && event.target.closest('a[href]'))) close();
          }}
          className="lg:hidden fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-64 max-w-[calc(100%-2rem)] overflow-y-auto border-r border-blue-900/40 bg-[#001529] p-5 text-white shadow-xl backdrop:bg-black/65 open:flex open:flex-col">
          <button ref={closeButton} type="button" onClick={close}
            className="mb-4 min-h-11 self-start rounded-lg border border-blue-400/40 px-3 text-sm lg:hidden">Menü bezárása</button>
          {children}
        </dialog>
      )}
    </>
  );
}
