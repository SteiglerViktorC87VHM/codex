'use client';
import { API_URL } from "../../../../lib/api-base";
import { useState, use, useEffect } from 'react';
import RolesTab from './roles-tab';
import MembersTab from './members-tab';
import ForbiddenAccess from '../../../../components/ForbiddenAccess';
// Ne felejtsd el a pontos import utat a ForbiddenAccess-hez, ahogy a múltkor megbeszéltük!
import { fetchWithAuth } from '../../../../lib/api';

export default function TeamManagementPage({ params }: { params: Promise<{ storeId: string }> | { storeId: string } }) {
  const resolvedParams = params instanceof Promise ? use(params) : params;
  const storeId = resolvedParams.storeId;
  
  const [activeTab, setActiveTab] = useState<'members' | 'roles'>('members');
  const [hasAccess, setHasAccess] = useState<boolean | null>(null);

  // Jogosultság ellenőrzése betöltéskor
  useEffect(() => {
    if (!storeId || storeId === 'undefined') return;

    const checkAccess = async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_URL}/store-team/store/${storeId}/members`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        
        // HA NINCS JOGOSULTSÁGA (403 Forbidden)
        if (res.status === 403) {
          setHasAccess(false);
          return;
        }

        // HA VAN JOGOSULTSÁGA (200 OK)
        if (res.ok) {
          setHasAccess(true);
        } else {
          setHasAccess(false); // Bármilyen más szerverhiba esetén is biztonságosan zárunk
        }
      } catch (err) {
        console.error("Hiba a csapatkezelés lekérésekor:", err);
        setHasAccess(false);
      }
    };

    checkAccess();
  }, [storeId]);

  if (!storeId || storeId === 'undefined') {
    return <div className="text-white p-8 animate-pulse text-lg">Bolt azonosítása folyamatban...</div>;
  }

  // JOGOSULTSÁG MEGVONÁSA KÉPERNYŐ
  if (hasAccess === false) {
    return (
      <ForbiddenAccess 
        title="Csapatkezelés tiltva" 
        message="Nincs jogosultságod megtekinteni vagy szerkeszteni ennek a boltnak a csapattagjait és szerepköreit." 
      />
    );
  }

  // HA MÉG TÖLT (null az állapot)
  if (hasAccess === null) {
     return <div className="text-blue-500 p-8 animate-pulse text-lg font-black">Jogosultságok ellenőrzése...</div>;
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white">
      <div>
        <h1 className="text-3xl font-black uppercase tracking-widest italic mb-2">Csapatkezelés</h1>
        <p className="text-slate-300 text-sm">Meghívások, csapattagok és jogosultságok (szerepkörök) kezelése a boltban.</p>
      </div>

      <div className="flex gap-4 border-b border-blue-900/30 pb-4">
        <button
          onClick={() => setActiveTab('members')}
          className={`px-6 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${
            activeTab === 'members' 
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30' 
              : 'bg-[#001529] text-slate-300 hover:text-white border border-blue-900/50'
          }`}
        >
          Csapattagok
        </button>
        <button
          onClick={() => setActiveTab('roles')}
          className={`px-6 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${
            activeTab === 'roles' 
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30' 
              : 'bg-[#001529] text-slate-300 hover:text-white border border-blue-900/50'
          }`}
        >
          Szerepkörök (Rangok)
        </button>
      </div>

      <div className="bg-[#001529]/60 border border-blue-900/30 rounded-[2rem] p-8 shadow-2xl">
        {activeTab === 'members' ? <MembersTab storeId={storeId} /> : <RolesTab storeId={storeId} />}
      </div>
    </div>
  );
}