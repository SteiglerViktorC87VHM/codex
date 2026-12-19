import type { NextConfig } from 'next';

function apiOrigin(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL;
  if (!raw && process.env.VERCEL === '1') {
    throw new Error('NEXT_PUBLIC_API_URL must be configured on Vercel.');
  }
  let url: URL;
  try {
    url = new URL(raw || 'http://localhost:3000');
  } catch {
    throw new Error('NEXT_PUBLIC_API_URL must be an HTTP(S) origin.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || (process.env.VERCEL === '1' && url.protocol !== 'https:') ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('NEXT_PUBLIC_API_URL must be an HTTP(S) origin without credentials or a path.');
  }
  return url.origin;
}

const backend = apiOrigin();
const stripeKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
if (!stripeKey && process.env.VERCEL === '1') {
  throw new Error('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY must be configured on Vercel.');
}
if (stripeKey && !/^pk_(test|live)_\S+$/.test(stripeKey)) {
  throw new Error('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY must be a Stripe publishable key.');
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    const headers = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
    ];
    if (process.env.VERCEL === '1') {
      headers.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000' });
    }
    const enforce = process.env.CSP_ENFORCE === 'true';
    if (enforce || process.env.CSP_REPORT_ONLY === 'true') {
      headers.push({
        key: enforce ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only',
        value: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' https://js.stripe.com",
          "script-src-attr 'none'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' https: data: blob:",
          "media-src 'self' https:",
          "font-src 'self' data:",
          `connect-src 'self' ${backend} https://api.stripe.com https://m.stripe.network`,
          'frame-src https://js.stripe.com https://hooks.stripe.com',
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'self'",
        ].join('; '),
      });
    }
    return [
      { source: '/:path*', headers },
      { source: '/auth/external/callback/:provider', headers: [
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Cache-Control', value: 'no-store' },
      ] },
    ];
  },
  turbopack: { root: __dirname },
};

export default nextConfig;
