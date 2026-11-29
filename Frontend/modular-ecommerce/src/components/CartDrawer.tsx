'use client';

import { contrastingText } from '@/src/lib/contrast';
import Link from 'next/link';
import { useEffect, useId, useRef } from 'react';

type CartItem = {
  product: { id: string; name: string; price: number | string; imageUrl?: string | null };
  quantity: number;
};

export default function CartDrawer({
  open, onClose, cart, onRemove, checkoutHref, accent,
}: {
  open: boolean;
  onClose: () => void;
  cart: CartItem[];
  onRemove: (productId: string) => void;
  checkoutHref: string;
  accent: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (open && !panel.open) {
      panel.showModal();
      closeButton.current?.focus();
    }
    if (!open && panel.open) panel.close();
  }, [open]);

  const total = cart.reduce((sum, item) => sum + Number(item.product.price) * item.quantity, 0);

  return (
    <dialog ref={dialog} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-md border-l border-blue-900/40 bg-[#001529] text-white shadow-2xl backdrop:bg-black/65 open:flex open:flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#000b1a] p-4 sm:p-6">
        <h2 id={titleId} className="text-xl font-bold">Kosarad</h2>
        <button ref={closeButton} type="button" aria-label="Kosár bezárása" onClick={onClose}
          className="min-h-11 min-w-11 rounded-lg border border-white/20 text-slate-200 hover:bg-white/10">✕</button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {cart.length === 0 ? (
          <p role="status" className="py-12 text-center text-slate-300">A kosarad jelenleg üres.</p>
        ) : (
          <ul className="space-y-3">
            {cart.map(({ product, quantity }) => (
              <li key={product.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
                {product.imageUrl && <img src={product.imageUrl} alt="" className="size-14 shrink-0 rounded-lg object-cover" />}
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold">{product.name}</p>
                  <p className="text-sm text-blue-200">{Number(product.price).toLocaleString('hu-HU')} Ft · {quantity} db</p>
                </div>
                <button type="button" aria-label={`Eltávolítás: ${product.name}`} onClick={() => {
                  onRemove(product.id);
                  closeButton.current?.focus();
                }} className="min-h-11 rounded-lg px-2 text-sm text-red-200 hover:bg-red-950">Törlés</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {cart.length > 0 && (
        <footer className="border-t border-white/10 bg-[#000b1a] p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-slate-300">Összesen</span>
            <strong className="text-xl" aria-live="polite">{total.toLocaleString('hu-HU')} Ft</strong>
          </div>
          <Link href={checkoutHref} onClick={onClose}
            className="block rounded-xl px-4 py-3 text-center font-bold text-white"
            style={{ backgroundColor: accent, color: contrastingText(accent) }}>
            Tovább a pénztárhoz →
          </Link>
        </footer>
      )}
    </dialog>
  );
}
