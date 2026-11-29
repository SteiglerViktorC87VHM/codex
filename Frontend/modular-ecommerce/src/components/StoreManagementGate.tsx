'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useParams, usePathname, useRouter } from 'next/navigation';
import ForbiddenAccess from './ForbiddenAccess';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
type Section = 'builder' | 'products' | 'audit-logs';
type Props = { section: Section; title: string; message: string; children: ReactNode };
type Access = 'loading' | 'allowed' | 'forbidden' | 'error';

export default function StoreManagementGate(props: Props) {
  const params = useParams();
  const pathname = usePathname();
  const storeId = typeof params?.storeId === 'string' ? params.storeId : '';
  return <AccessCheck key={`${storeId}:${pathname}:${props.section}`} storeId={storeId} {...props} />;
}

function AccessCheck({ storeId, section, title, message, children }: Props & { storeId: string }) {
  const router = useRouter();
  const [access, setAccess] = useState<Access>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setAccess('loading');
    async function check() {
      try {
        const token = localStorage.getItem('token');
        if (!token) { if (active) router.replace('/login'); return; }
        if (!storeId) { if (active) setAccess('error'); return; }
        const response = await fetch(`${API_URL}/store-team/store/${encodeURIComponent(storeId)}/access/${section}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store', signal: controller.signal,
        });
        if (!active) return;
        if (response.status === 401) {
          localStorage.removeItem('token');
          router.replace('/login');
          return;
        }
        setAccess(response.status === 204 ? 'allowed' : response.status === 403 ? 'forbidden' : 'error');
      } catch {
        if (active) setAccess('error');
      }
    }
    void check();
    return () => { active = false; controller.abort(); };
  }, [storeId, section, router, attempt]);

  if (access === 'forbidden') return <ForbiddenAccess title={title} message={message} />;
  if (access === 'error') return (
    <div className="p-10 text-center text-gray-300" role="alert">
      <p>Nem sikerült ellenőrizni a hozzáférést. Próbáld újra!</p>
      <button className="mt-4 px-4 py-2 rounded-lg bg-blue-600 text-white" onClick={() => { setAccess('loading'); setAttempt(n => n + 1); }}>Újrapróbálkozás</button>
    </div>
  );
  if (access !== 'allowed') return <div className="p-10 text-blue-400 font-bold animate-pulse">Jogosultság ellenőrzése...</div>;
  return <>{children}</>;
}
