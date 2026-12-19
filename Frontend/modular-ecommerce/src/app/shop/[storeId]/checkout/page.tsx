'use client';
import { ExternalAuth } from '@/src/components/ExternalAuth';
import { API_URL } from "../../../../lib/api-base";
import { cartStorageKey, readCart, type CartItem } from '@/src/lib/cart-storage';
import { jwtDecode } from 'jwt-decode';
import { useState, useEffect, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, CardElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { getCheckoutKey, finishCheckout, hasCheckoutKey, parseCheckoutOrder, parseCheckoutStore, checkoutPriceUpdates, responseFields, type CheckoutStore, type PriceUpdate } from './checkout-attempt';
import { couponCartKey, couponQuoteKey, currentCouponQuote, parseCouponQuote, canAcceptCouponResponse, type AppliedCoupon } from './coupon-preview';

import { checkoutProfileFields, emptyCheckoutShipping, fillUntouchedShipping } from './checkout-profile';

const stripeKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = stripeKey ? loadStripe(stripeKey).catch(() => null) : Promise.resolve(null);

function CheckoutForm({ storeData, cart, cartTotal, userId, updatePrices }: {
  storeData: CheckoutStore;
  cart: CartItem[];
  cartTotal: number;
  userId: string | null;
  updatePrices: (prices: PriceUpdate[]) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [stripeUnavailable, setStripeUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    void stripePromise.then(client => {
      if (active && !client) setStripeUnavailable(true);
    });
    return () => { active = false; };
  }, []);
  const router = useRouter();
  const { storeId } = useParams<{ storeId: string }>();

  const resolvedStoreId = storeData.id || storeId;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const [shipping, setShipping] = useState(emptyCheckoutShipping);
  const touched = useRef(new Set<keyof typeof emptyCheckoutShipping>());
  const { customerName, customerEmail, phone, city, shippingZip, address } = shipping;
  const changeShipping = (field: keyof typeof emptyCheckoutShipping, value: string) => {
    touched.current.add(field);
    setShipping(previous => ({ ...previous, [field]: value }));
  };

  useEffect(() => {
    if (!userId) return;
    const token = localStorage.getItem('token');
    if (!token) return;
    try {
      const session = jwtDecode<{ sub?: string; id?: string }>(token);
      if ((session.sub || session.id) !== userId) return;
    } catch { return; }
    const request = new AbortController();
    fetch(`${API_URL}/user/${encodeURIComponent(userId)}`, {
      cache: 'no-store', signal: request.signal, headers: { Authorization: `Bearer ${token}` },
    }).then(async response => {
      if (!response.ok) return;
      const defaults = checkoutProfileFields(await response.json());
      if (request.signal.aborted || localStorage.getItem('token') !== token) return;
      setShipping(previous => fillUntouchedShipping(previous, defaults, touched.current));
    }).catch(() => { /* Guests and unavailable profiles can still fill the form manually. */ });
    return () => request.abort();
  }, [userId]);

  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card'>('cash');

  // --- KUPON ÁLLAPOTOK ---
  const [couponInput, setCouponInput] = useState('');
  const [selectedCode, setSelectedCode] = useState('');
  const [revision, setRevision] = useState(0);
  const [quote, setQuote] = useState<{ key: string; data: AppliedCoupon | null; error: string | null } | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [resumeAvailable, setResumeAvailable] = useState(false);
  const [resumeOnly, setResumeOnly] = useState(false);
  const requestVersion = useRef(0);

  // --- HÍRLEVÉL / BOLTI PROMÓCIÓ FELIRATKOZÁS CHECKBOX ---
  const [subscribeToNewsletter, setSubscribeToNewsletter] = useState(false);
  const externalDraftKey = `checkout:external:${resolvedStoreId}`;
  const externalDraftRestored = useRef<string | null>(null);
  useEffect(() => {
    if (externalDraftRestored.current === externalDraftKey) return;
    externalDraftRestored.current = externalDraftKey;
    try {
      const raw = sessionStorage.getItem(externalDraftKey);
      sessionStorage.removeItem(externalDraftKey);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (typeof draft.expires !== 'number' || draft.expires < Date.now()) return;
      const fields: Partial<typeof emptyCheckoutShipping> = {};
      for (const field of Object.keys(emptyCheckoutShipping) as (keyof typeof emptyCheckoutShipping)[]) {
        const value = draft.shipping?.[field];
        if (typeof value !== 'string' || value.length > 500) continue;
        touched.current.add(field);
        fields[field] = value;
      }
      setShipping(previous => ({ ...previous, ...fields }));
      if (draft.paymentMethod === 'card') setPaymentMethod('card');
      if (typeof draft.couponInput === 'string') setCouponInput(draft.couponInput.slice(0, 100));
      if (typeof draft.selectedCode === 'string') setSelectedCode(draft.selectedCode.slice(0, 100));
      if (draft.subscribeToNewsletter === true) setSubscribeToNewsletter(true);
    } catch { /* The cart and checkout identifier already use their own storage. */ }
  }, [externalDraftKey]);

  const preserveExternalDraft = () => {
    const entered = Object.fromEntries([...touched.current].map(field => [field, shipping[field]]));
    sessionStorage.setItem(externalDraftKey, JSON.stringify({
      shipping: entered, paymentMethod, couponInput, selectedCode, subscribeToNewsletter, expires: Date.now() + 1_800_000,
    }));
  };


  const cartItems = cart.map(item => ({
    productId: item.product.id,
    quantity: Number(item.quantity),
  }));
  const cartKey = couponCartKey(resolvedStoreId, cartItems.map((item, index) => ({ ...item, priceSnapshot: Number(cart[index]?.product?.price) })));
  const quoteKey = couponQuoteKey(cartKey, selectedCode, revision);
  const appliedCoupon = resumeOnly ? null : currentCouponQuote(quote, quoteKey);
  const isValidatingCoupon = !resumeOnly && !!selectedCode && quote?.key !== quoteKey;
  const couponError = (quote?.key === quoteKey ? quote.error : null) ?? inputError;
  const subtotal = appliedCoupon?.subtotal ?? (Number(cartTotal) || 0);
  const discountAmount = appliedCoupon?.discountAmount ?? 0;
  const payableTotal = appliedCoupon?.finalTotal ?? Math.max(0, Math.round(subtotal));
  const couponBlocksCheckout = !resumeOnly && !!selectedCode && !appliedCoupon;

  useEffect(() => {
    try { setResumeAvailable(hasCheckoutKey(sessionStorage, resolvedStoreId)); }
    catch { setResumeAvailable(false); }
  }, [resolvedStoreId]);

  // The ordered item identity/quantity, store, code and generation bind each response.
  // Even before the effect runs, a response for a different cart is not displayed.
  useEffect(() => {
    if (!selectedCode || resumeOnly) return;
    setQuote(null);
    const version = ++requestVersion.current;
    const controller = new AbortController();
    const accept = () => canAcceptCouponResponse(controller.signal, version, requestVersion.current);
    if (!resolvedStoreId || !cartItems.length) {
      setQuote({ key: quoteKey, data: null, error: 'A kosár üres vagy a bolt nem elérhető.' });
      return;
    }
    fetch(`${API_URL}/coupon/validate`, {
      method: 'POST', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ storeId: resolvedStoreId, code: selectedCode, items: cartItems }),
    }).then(async res => {
      const data = responseFields(await res.json());
      if (!accept()) return;
      if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : 'A kupon nem érvényes a kosárra.');
      setQuote({ key: quoteKey, data: parseCouponQuote(data, selectedCode), error: null });
    }).catch(err => {
      if (accept()) setQuote({ key: quoteKey, data: null, error: err instanceof Error ? err.message : 'A kupon ellenőrzése sikertelen.' });
    });
    return () => { controller.abort(); };
    // cartKey captures the exact ordered payload, not merely its subtotal.
  }, [quoteKey, resumeOnly]);

  const handleApplyCoupon = () => {
    if (submittingRef.current || resumeOnly) return;
    const code = couponInput.trim().toUpperCase();
    if (!code) { setInputError('Add meg a kuponkódot!'); return; }
    ++requestVersion.current;
    setInputError(null);
    setSelectedCode(code);
    setRevision(v => v + 1);
  };

  const handleRemoveCoupon = () => {
    if (submittingRef.current) return;
    ++requestVersion.current;
    setSelectedCode(''); setQuote(null); setCouponInput(''); setInputError(null);
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || couponBlocksCheckout || !cartItems.length) return;
    // A typed code must be explicitly applied (or cleared), never silently ignored.
    if (!resumeOnly && couponInput.trim() && !appliedCoupon) {
      setInputError('Előbb váltsd be vagy töröld a kuponkódot!'); return;
    }

    if (paymentMethod === 'card' && (!stripe || !elements)) {
      setCheckoutError(stripeUnavailable
        ? 'A kártyás fizetés jelenleg nem érhető el. Próbáld újra később, vagy válassz utánvétet.'
        : 'A fizetési szolgáltató még töltődik. Kérlek várj egy pillanatot!');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setRetryMessage(null);
    setCheckoutError(null);
    let completed = false;
    try {
      const token = localStorage.getItem('token');
      const checkoutHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) checkoutHeaders.Authorization = `Bearer ${token}`;
      // A kulcs már az első hálózati kérés előtt tartós a böngészőfülben.
      if (resumeOnly && !hasCheckoutKey(sessionStorage, resolvedStoreId)) throw new Error('Nincs folytatható vásárlási azonosító.');
      const checkoutKey = getCheckoutKey(sessionStorage, resolvedStoreId, () => crypto.randomUUID());
      setResumeAvailable(true);

      const orderPayload = {
        store_id: resolvedStoreId,
        customerName,
        customerEmail,
        phone,
        city,
        shippingZip,
        address,
        paymentMethod,
        total: Number(payableTotal),
        ...(resumeOnly ? { resumeOnly: true, ...(couponInput.trim() ? { couponCode: couponInput.trim().toUpperCase() } : {}) }
          : { expectedTotal: payableTotal, ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}) }),
        status: paymentMethod === 'cash' ? 'FELDOLGOZAS_ALATT' : 'PENDING',
        subscribeToNewsletter,
        items: cart.map(item => ({
          product_id: item.product.id,
          product_name: item.product.name,
          unit_price: Number(item.product.price),
          quantity: Number(item.quantity),
          categoryId: item.product?.category?.id ?? item.product?.categoryId ?? null,
        })),
      };

      const response = await fetch(`${API_URL}/order`, {
        method: 'POST',
        headers: { ...checkoutHeaders, 'Idempotency-Key': checkoutKey },
        body: JSON.stringify(orderPayload),
      });

      if (!response.ok) {
        const errData = responseFields(await response.json().catch(() => null));
        if (errData?.code === 'CHECKOUT_TOTAL_CHANGED') {
          const prices = checkoutPriceUpdates(errData.prices);
          if (prices.length) updatePrices(prices);
          ++requestVersion.current;
          setRevision(v => v + 1);
          setInputError('Az összeg megváltozott. Ellenőrizd az új végösszeget, majd erősítsd meg ismét.');
          return;
        }
        if (errData?.code === 'CHECKOUT_NOT_FOUND') {
          setResumeOnly(false);
          setInputError('Nincs mentett rendelés. Ellenőrizd a kosarat és a kupont, majd indítsd a vásárlást.');
          return;
        }
        if (response.status === 400 && appliedCoupon) {
          ++requestVersion.current;
          setRevision(v => v + 1);
          setInputError(typeof errData?.message === 'string' ? errData.message : 'A rendelés nem hozható létre. Ellenőrizd a kupont.');
        }
        throw new Error(response.status === 409 ? 'A korábbi vásárlási kísérlet adatai eltérnek. Állítsd vissza az eredeti adatokat, vagy egyeztess a bolttal.' : (typeof errData.message === 'string' && errData.message) || 'Hiba történt a rendelés létrehozásakor.');
      }

      const orderPayloadFromServer: unknown = await response.json().catch(() => {
        throw new Error('A rendelés válasza nem olvasható. A mentés eredménye bizonytalan.');
      });
      const createdOrder = parseCheckoutOrder(orderPayloadFromServer);
      const serverFinalTotal = createdOrder.total;
      if (createdOrder.action === 'pay') {
        // Recovery always uses the saved order amount, not the new preview.
        if ((resumeOnly || serverFinalTotal !== payableTotal) &&
            !window.confirm(`A mentett rendelés fizetendő összege ${serverFinalTotal.toLocaleString('hu-HU')} Ft. Folytatod a fizetést?`)) {
          throw new Error('A fizetés nem indult el; a mentett rendelés folytatható.');
        }
        if (!stripe || !elements) throw new Error('A fizetési szolgáltató még töltődik.');
        if (!token && !createdOrder.guestCheckoutToken) throw new Error('A vendégfizetési jogosultság nem elérhető; egyeztetés szükséges.');
        const sessionId = createdOrder.id;

        const cartItemsPayload = cart.map(item => ({
          productId: item.product.id,
          quantity: Number(item.quantity),
        }));

        const payRes = await fetch(`${API_URL}/order/create-payment-intent`, {
          method: 'POST',
          headers: checkoutHeaders,
          body: JSON.stringify({
            guestCheckoutToken: createdOrder.guestCheckoutToken,
            amount: Math.round(serverFinalTotal),
            orderId: createdOrder.id,
            storeId: resolvedStoreId,
            cartItems: cartItemsPayload,
            sessionId,
          }),
        });

        if (!payRes.ok) {
          const errorData = responseFields(await payRes.json().catch(() => null));
          if ([400, 401, 403, 409].includes(payRes.status) && typeof errorData.message === 'string' && errorData.message) {
            throw new Error(errorData.message);
          }
          throw new Error('Nem sikerült kapcsolódni a fizetési szerverhez.');
        }

        const { clientSecret } = responseFields(await payRes.json());

        if (typeof clientSecret !== 'string' || !clientSecret) throw new Error('Hiányzó fizetési azonosító.');
        // Elveszett válasz után az előző PaymentIntent már sikeres is lehet.
        const current = await stripe.retrievePaymentIntent(clientSecret);
        if (current.error) throw new Error(current.error.message || 'A fizetés állapota nem ellenőrizhető.');
        if (current.paymentIntent?.status === 'processing') {
          throw new Error('A fizetés feldolgozás alatt áll. Ne indíts új rendelést.');
        }
        if (current.paymentIntent?.status !== 'succeeded') {
          const card = elements.getElement(CardElement);
          if (!card) throw new Error('A kártyamező még nem elérhető.');
          const result = await stripe.confirmCardPayment(clientSecret, {
            payment_method: { card, billing_details: { name: customerName, email: customerEmail } },
          });
          if (result.error) throw new Error(result.error.message || 'A fizetés nem sikerült.');
          if (result.paymentIntent?.status !== 'succeeded') {
            throw new Error('A fizetés még nem zárult le. Ne indíts új rendelést.');
          }
        }
      }

      localStorage.removeItem(cartStorageKey(storeId));
      if (resolvedStoreId && resolvedStoreId !== storeId) {
        localStorage.removeItem(cartStorageKey(resolvedStoreId));
      }
      localStorage.removeItem('checkout_session_id');
      finishCheckout(sessionStorage, resolvedStoreId, checkoutKey);
      completed = true;

      router.push(userId ? '/customer/dashboard' : `/shop/${storeId}`);
    } catch (err: unknown) {
      setRetryMessage('A vásárlási azonosító megmarad. Ugyanezekkel az adatokkal próbáld újra. Bizonytalan fizetésnél ne indíts új rendelést.');
      setCheckoutError(err instanceof TypeError
        ? 'Megszakadt a kapcsolat. Próbáld újra ugyanazokkal az adatokkal.'
        : err instanceof Error ? err.message : 'Nem sikerült befejezni a rendelést.');
    } finally {
      if (!completed) {
        submittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-3 py-6 sm:p-8 text-white">
      <form onSubmit={handleCheckout} className="space-y-8">
        <h1 className="text-3xl sm:text-4xl font-black">Pénztár</h1>
        {!userId && !isSubmitting && !resumeOnly && !resumeAvailable && <ExternalAuth
          returnTo={`/shop/${encodeURIComponent(storeId)}/checkout`} beforeRedirect={preserveExternalDraft} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#001529] p-4 sm:p-6 rounded-2xl border border-blue-900/20">
          <label className="block min-w-0">
            <span className="mb-1.5 block text-sm font-medium text-slate-200">Név</span>
            <input name="name"
              autoComplete="name"
              required
              pattern=".*\S.*"
              className="w-full bg-black/40 p-4 rounded-2xl border border-white/25"
              value={customerName}
              onChange={(e) => changeShipping('customerName', e.target.value)}
            />
          </label>
          <label className="block min-w-0">
            <span className="mb-1.5 block text-sm font-medium text-slate-200">Email</span>
            <input name="email"
              autoComplete="email"
              type="email"
              required
              className="w-full bg-black/40 p-4 rounded-2xl border border-white/25"
              value={customerEmail}
              onChange={(e) => changeShipping('customerEmail', e.target.value)}
            />
          </label>
          <label className="block min-w-0">
            <span className="mb-1.5 block text-sm font-medium text-slate-200">Telefon</span>
            <input name="phone"
              autoComplete="tel" type="tel"
              required
              pattern=".*\S.*"
              className="w-full bg-black/40 p-4 rounded-2xl border border-white/25"
              value={phone}
              onChange={(e) => changeShipping('phone', e.target.value)}
            />
          </label>
          <label className="block min-w-0">
            <span className="mb-1.5 block text-sm font-medium text-slate-200">Irányítószám</span>
            <input name="zip"
              autoComplete="postal-code"
              required
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              className="w-full bg-black/40 p-4 rounded-2xl border border-white/25"
              value={shippingZip}
              onChange={(e) => changeShipping('shippingZip', e.target.value)}
            />
          </label>
          <label className="block min-w-0">
            <span className="mb-1.5 block text-sm font-medium text-slate-200">Város</span>
            <input name="city"
              autoComplete="address-level2"
              required
              pattern=".*\S.*"
              className="w-full bg-black/40 p-4 rounded-2xl border border-white/25"
              value={city}
              onChange={(e) => changeShipping('city', e.target.value)}
            />
          </label>
          <label className="block min-w-0 sm:col-span-2">
            <span className="mb-1.5 block text-sm font-medium text-slate-200">Cím</span>
            <input name="address"
              autoComplete="street-address"
              required
              pattern=".*\S.*"
              className="w-full bg-black/40 p-4 rounded-2xl border border-white/25"
              value={address}
              onChange={(e) => changeShipping('address', e.target.value)}
            />
          </label>
        </div>

        {/* --- KUPONKÓD --- */}
        <div className="bg-[#001529] p-6 md:p-8 rounded-[2rem] border border-blue-900/20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="checkout-coupon" className="text-sm font-bold text-blue-300">Kuponkód</label>
            {appliedCoupon && (
              <span className="text-xs font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 rounded-full">
                ✓ {appliedCoupon.code} ellenőrizve
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              id="checkout-coupon"
              placeholder="Írd be a kuponkódot (pl. VIP20)"
              value={couponInput}
              disabled={isSubmitting || (!resumeOnly && (!!selectedCode || isValidatingCoupon))}
              onChange={(e) => {
                setCouponInput(e.target.value.toUpperCase());
                if (couponError) setInputError(null);
              }}
              className="min-w-0 flex-1 bg-black/40 p-4 rounded-2xl border border-white/10 outline-none focus:border-blue-500 font-mono uppercase text-sm disabled:opacity-60"
            />
            {!resumeOnly && !selectedCode ? (
              <button
                type="button"
                onClick={handleApplyCoupon}
                disabled={isSubmitting || isValidatingCoupon || !cartItems.length}
                className="px-6 py-4 bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 rounded-2xl text-xs font-black uppercase tracking-widest transition disabled:opacity-40"
              >
                {isValidatingCoupon ? 'Ellenőrzés...' : 'Beváltás'}
              </button>
            ) : !resumeOnly ? (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleRemoveCoupon}
                className="px-6 py-4 bg-red-600/20 hover:bg-red-600 text-red-400 hover:text-white border border-red-500/30 rounded-2xl text-xs font-black uppercase tracking-widest transition"
              >
                Eltávolítás
              </button>
            ) : null}
          </div>

          {isValidatingCoupon && <p role="status" className="text-sm text-blue-300">Kupon ellenőrzése...</p>}
          {couponError && <p role="alert" className="text-xs text-red-400 font-bold">{couponError}</p>}
          {!resumeOnly && selectedCode && quote?.key === quoteKey && quote.error && <button type="button" disabled={isSubmitting}
            onClick={() => { ++requestVersion.current; setInputError(null); setRevision(v => v + 1); }}
            className="text-sm text-blue-300 underline disabled:opacity-50">Kupon újbóli ellenőrzése</button>}

          {appliedCoupon && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm font-bold">
              A(z) <span className="font-mono text-white">{appliedCoupon.code}</span> kupon érvényes — a
              rendelésed a jelenlegi árak szerint így{' '}
              <span className="text-white font-black">
                {discountAmount.toLocaleString('hu-HU')} Ft-tal olcsóbb!
              </span>
            </div>
          )}

          {appliedCoupon && <p className="text-xs text-gray-400">Az ellenőrzés nem foglal kupont. Az ár és az elérhetőség a rendelés rögzítésekor ismét ellenőrzésre kerül.</p>}

          {!resumeOnly && <div className="pt-3 border-t border-white/10 space-y-2 text-sm">
            <div className="flex justify-between text-gray-400">
              <span>Részösszeg:</span>
              <span className="font-mono">{subtotal.toLocaleString('hu-HU')} Ft</span>
            </div>
            {appliedCoupon && (
              <div className="flex justify-between text-emerald-400 font-bold">
                <span>Kedvezmény ({appliedCoupon.code}):</span>
                <span className="font-mono">-{discountAmount.toLocaleString('hu-HU')} Ft</span>
              </div>
            )}
            <div className="flex justify-between text-white font-black text-base pt-1">
              <span>Fizetendő végösszeg:</span>
              <span className="font-mono">{payableTotal.toLocaleString('hu-HU')} Ft</span>
            </div>
          </div>}
        </div>

        {/* --- HÍRLEVÉL / MARKETING FELIRATKOZÁS CHECKBOX --- */}
        <div className="bg-[#001529] p-6 rounded-[2rem] border border-blue-900/20 flex items-center gap-4">
          <input
            type="checkbox"
            id="newsletter-sub"
            checked={subscribeToNewsletter}
            onChange={(e) => setSubscribeToNewsletter(e.target.checked)}
            className="w-5 h-5 accent-blue-600 rounded cursor-pointer"
          />
          <label
            htmlFor="newsletter-sub"
            className="text-sm text-gray-300 cursor-pointer font-medium select-none"
          >
            Szeretnék értesülni a(z){' '}
            <span className="text-blue-400 font-bold">{storeData?.name || 'bolt'}</span> akcióiról,
            újdonságairól és hírleveleiről.
          </label>
        </div>

        <section aria-labelledby="checkout-payment-title" className="bg-[#001529] p-4 sm:p-6 rounded-2xl border border-blue-900/20 space-y-4">
          <h2 id="checkout-payment-title" className="text-sm font-bold text-blue-300">Fizetési mód</h2>
          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              aria-pressed={paymentMethod === 'cash'}
              onClick={() => setPaymentMethod('cash')}
              className={`py-4 rounded-2xl border-2 transition-all ${
                paymentMethod === 'cash' ? 'border-blue-500 bg-blue-500/10' : 'border-white/5'
              }`}
            >
              Utánvét
            </button>
            <button
              type="button"
              aria-pressed={paymentMethod === 'card'}
              onClick={() => setPaymentMethod('card')}
              className={`py-4 rounded-2xl border-2 transition-all ${
                paymentMethod === 'card' ? 'border-blue-500 bg-blue-500/10' : 'border-white/5'
              }`}
            >
              Kártya
            </button>
          </div>

          {paymentMethod === 'card' && (
            <div className="p-3 sm:p-6 bg-black/40 rounded-2xl border border-white/10">
              <CardElement options={{ style: { base: { color: '#fff', fontSize: '16px' } } }} />
            </div>
          )}
        </section>

        {resumeAvailable && <div className="text-sm text-amber-300 space-y-2">
          <label className="flex gap-2 items-center">
            <input type="checkbox" checked={resumeOnly} disabled={isSubmitting} onChange={e => {
              ++requestVersion.current;
              setResumeOnly(e.target.checked); setSelectedCode(''); setQuote(null); setInputError(null); setRevision(v => v + 1);
            }}/>
            Korábbi vásárlási kísérlet folytatása
          </label>
          {resumeOnly && <p>Add meg a korábbi rendelés eredeti adatait és kuponkódját (ha volt). Ez a mód nem hoz létre új rendelést; a meglévő rendelés mentett összege érvényes.</p>}
        </div>}
        {checkoutError && <p role="alert" className="text-sm text-red-300">{checkoutError}</p>}
        {retryMessage && <p role="status" className="text-sm text-amber-300">{retryMessage}</p>}
        <button
          type="submit"
          disabled={isSubmitting || couponBlocksCheckout || !cartItems.length}
          className="w-full py-6 bg-blue-600 rounded-[2rem] font-black text-xl uppercase tracking-widest hover:bg-blue-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-2xl shadow-blue-600/20"
        >
          {isSubmitting ? 'Feldolgozás...' : resumeOnly ? 'Korábbi rendelés folytatása' : `Fizetés • ${payableTotal.toLocaleString('hu-HU')} Ft`}
        </button>
      </form>
    </div>
  );
}

export default function CheckoutPage() {
  const { storeId } = useParams<{ storeId: string }>();
  const storeParam = storeId;

  const [cart, setCart] = useState<CartItem[]>([]);
  const [storeData, setStoreData] = useState<CheckoutStore | null>(null);
  const [storeError, setStoreError] = useState(false);
  const cartTotal = cart.reduce((sum, item) => sum + Number(item.product.price) * Number(item.quantity), 0);
  const updatePrices = (prices: PriceUpdate[]) => {
    const live = new Map(prices.map(row => [row.productId, row.unitPrice]));
    setCart(current => current.map(item => {
      const price = live.get(item.product.id);
      return price === undefined ? item : { ...item, product: { ...item.product, price } };
    }));
  };
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!storeParam) return;
    const controller = new AbortController();
    const { signal } = controller;
    setStoreData(null);
    setStoreError(false);
    setUserId(null);

    const loadStore = async () => {
      try {
        const bySlugRes = await fetch(`${API_URL}/store/by-slug/${storeParam}?includeProducts=false`, { signal });
        if (bySlugRes.ok) {
          const data = parseCheckoutStore(await bySlugRes.json());
          if (!signal.aborted) setStoreData(data);
          return;
        }
        const byIdRes = await fetch(`${API_URL}/store/${storeParam}?includeProducts=false`, { signal });
        if (byIdRes.ok) {
          const data = parseCheckoutStore(await byIdRes.json());
          if (!signal.aborted) setStoreData(data);
        } else if (!signal.aborted) setStoreError(true);
      } catch {
        if (!signal.aborted) setStoreError(true);
      }
    };

    loadStore();

    const loadCart = () => setCart(readCart(localStorage, storeParam));
    loadCart();
    const syncIdentity = () => {
      const token = localStorage.getItem('token');
      try {
        const payload = token ? jwtDecode<{ sub?: unknown; id?: unknown }>(token) : null;
        const id = payload?.sub || payload?.id;
        setUserId(typeof id === 'string' && id ? id : null);
      } catch { setUserId(null); }
    };
    syncIdentity();
    const onStorage = (event: StorageEvent) => {
      if (event.key === cartStorageKey(storeParam) || event.key === null) loadCart();
      if (event.key === 'token' || event.key === null) syncIdentity();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      controller.abort();
      window.removeEventListener('storage', onStorage);
    };
  }, [storeParam]);

  if (storeError) {
    return (
      <div className="min-h-screen bg-[#000b1a] flex flex-col gap-4 items-center justify-center text-blue-300">
        <p role="alert">A bolt nem érhető el. A kosarad megmaradt.</p>
        <button type="button" className="underline" onClick={() => window.location.reload()}>Újrapróbálás</button>
      </div>
    );
  }

  if (!storeData) {
    return (
      <div className="min-h-screen bg-[#000b1a] flex items-center justify-center text-blue-500 font-bold italic">
        Töltés...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#000b1a]">
      <Elements stripe={stripePromise}>
        <CheckoutForm key={`${storeData.id}:${userId ?? 'guest'}`} storeData={storeData} cart={cart} cartTotal={cartTotal} userId={userId} updatePrices={updatePrices} />
      </Elements>
    </div>
  );
}
