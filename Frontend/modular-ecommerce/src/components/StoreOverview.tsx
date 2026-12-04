'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { fetchWithAuth } from '../lib/api';
import ForbiddenAccess from './ForbiddenAccess'; // Ellenőrizd az elérési utat a komponens mappádhoz!
import dynamic from 'next/dynamic';

const StoreSalesChart = dynamic(() => import('./AnalyticsCharts').then(module => module.StoreSalesChart));
const StoreCategoryChart = dynamic(() => import('./AnalyticsCharts').then(module => module.StoreCategoryChart));

export default function StoreOverview() {
  const { storeId } = useParams<{ storeId: string }>();
  return <StoreOverviewContent key={storeId} storeId={storeId} />;
}

interface AnalyticsStat {
  label: string;
  value: string;
  change: string;
  color: string;
}

interface StoreAnalytics {
  stats: AnalyticsStat[];
  salesData: { date: string; sales: number }[];
  categoryData: { name: string; count: number }[];
}

type AnalyticsState =
  | { status: 'loading' | 'forbidden' | 'error' }
  | { status: 'ready'; data: StoreAnalytics };

function hasAnalyticsData(value: unknown): value is StoreAnalytics {
  if (typeof value !== 'object' || value === null) return false;
  return 'stats' in value && Array.isArray(value.stats) &&
    'salesData' in value && Array.isArray(value.salesData) &&
    'categoryData' in value && Array.isArray(value.categoryData);
}

function StoreOverviewContent({ storeId }: { storeId: string }) {
  const [state, setState] = useState<AnalyticsState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function fetchAnalytics() {
      try {
        const data: unknown = await fetchWithAuth(`/analytics/store/${storeId}?calendar=iso`, { signal });
        if (signal.aborted) return;
        setState(hasAnalyticsData(data) ? { status: 'ready', data } : { status: 'error' });
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        const forbidden = typeof error === 'object' && error !== null && (
          ('statusCode' in error && error.statusCode === 403) ||
          ('status' in error && error.status === 403) ||
          ('message' in error && typeof error.message === 'string' &&
            /Forbidden|jogosultságod|\(403\)/i.test(error.message))
        );
        setState({ status: forbidden ? 'forbidden' : 'error' });
      }
    }

    void fetchAnalytics();
    return () => controller.abort();
  }, [storeId, attempt]);

  if (state.status === 'forbidden') {
    return (
      <ForbiddenAccess
        title="Analitika zárolva"
        message="Nincs jogosultságod megtekinteni ennek a boltnak az analitikai adatait."
      />
    );
  }
  if (state.status !== 'ready') {
    return state.status === 'loading' ? (
      <p role="status" className="p-8 text-blue-400 font-bold">Analitika betöltése…</p>
    ) : (
      <div className="p-8 text-white">
        <p role="alert">Az analitika betöltése sikertelen.</p>
        <button type="button" className="min-h-11 underline" onClick={() => {
          setState({ status: 'loading' });
          setAttempt(previous => previous + 1);
        }}>
          Újrapróbálás
        </button>
      </div>
    );
  }

  const { stats, salesData, categoryData } = state.data;

  return (
    <div className="p-8 space-y-8 text-white">
      <h1 className="text-3xl font-bold">Bolt Analitika (ID: {storeId})</h1>

      {/* STATISZTIKAI KÁRTYÁK */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {stats.map((stat, index) => (
          <div key={index} className="bg-slate-800/40 border border-slate-700 p-6 rounded-2xl">
            <p className="text-gray-400 text-sm font-medium">{stat.label}</p>
            <div className="flex items-baseline justify-between mt-2">
              <h2 className="text-2xl font-bold">{stat.value}</h2>
              <span className={`text-xs font-bold ${stat.color}`}>{stat.change}</span>
            </div>
          </div>
        ))}
      </div>

      {/* GRAFIKONOK */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Eladási grafikon */}
        <div className="bg-slate-800/40 border border-slate-700 p-8 rounded-3xl h-96 flex flex-col">
          <h3 className="text-lg font-bold text-gray-300 mb-6 uppercase tracking-widest text-sm">Bevétel alakulása (Ft)</h3>
          <div className="flex-1 w-full">
            <StoreSalesChart salesData={salesData} />
          </div>
        </div>

        {/* Kategóriák eloszlása */}
        <div className="bg-slate-800/40 border border-slate-700 p-8 rounded-3xl h-96 flex flex-col">
          <h3 className="text-lg font-bold text-gray-300 mb-6 uppercase tracking-widest text-sm">Eladások kategóriánként</h3>
          <div className="flex-1 w-full">
            <StoreCategoryChart categoryData={categoryData} />
          </div>
        </div>
      </div>
    </div>
  );
}