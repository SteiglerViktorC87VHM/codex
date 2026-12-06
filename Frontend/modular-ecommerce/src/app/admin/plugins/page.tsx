'use client';
import EditorDialog from '@/src/components/EditorDialog';
import { API_URL } from "../../../lib/api-base";
import { fetchWithAuth } from "../../../lib/api";
import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';

interface PluginField {
  name: string;
  label: string;
  type: string;
  tooltip?: string;
}

interface UiManifest {
  authType: 'OAUTH' | 'API_KEY';
  actionUrl?: string; // Csak OAuth esetén
  fields?: PluginField[]; // Csak API_KEY esetén
}

interface Plugin {
  id: string;
  name: string;
  description: string;
  version: string;
  identifier: string;
  category: string; 
  is_active: boolean; 
  is_archived: boolean; 
  ui_manifest?: UiManifest; 
}

export default function AdminPluginsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [loading, setLoading] = useState(true);
  
  // Keresési állapot
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  
  // Fülek kezelése
  const [viewTab, setViewTab] = useState<'main' | 'archived'>('main');
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPlugin, setEditingPlugin] = useState<Plugin | null>(null);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  
  const [form, setForm] = useState({ name: '', description: '', version: '', identifier: '', category: 'payment' });
  const [authType, setAuthType] = useState<'OAUTH' | 'API_KEY'>('API_KEY');
  const [actionUrl, setActionUrl] = useState('');
  const [dynamicFields, setDynamicFields] = useState<PluginField[]>([]);

  // OKOS BETÖLTÉS: Figyeli a keresőt ÉS a fület is!
  const loadPlugins = useCallback(async () => {
    setLoading(true);
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/login');
      return;
    }

    try {
      const search = searchParams.get('search');
      const isArchived = viewTab === 'archived'; // Szinkronizáljuk a backendet a frontend füllel
      
      const queryParts = [];
      if (search) queryParts.push(`search=${encodeURIComponent(search)}`);
      queryParts.push(`isArchived=${isArchived}`);
      
      const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

      const res = await fetch(`${API_URL}/plugins/all${queryString}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Hiba a lekérés során');
      
      const data = await res.json();
      setPlugins(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Hiba a pluginok lekérésekor", error);
    } finally {
      setLoading(false);
    }
  }, [searchParams, viewTab, router]);

  useEffect(() => {
    loadPlugins();
  }, [loadPlugins]);

  // Keresés végrehajtása
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const currentQuery = new URLSearchParams(Array.from(searchParams.entries()));
    
    if (searchTerm.trim()) {
      currentQuery.set('search', searchTerm.trim());
    } else {
      currentQuery.delete('search');
    }
    
    router.push(`${pathname}?${currentQuery.toString()}`);
  };

  const handleToggleActive = async (plugin: Plugin) => {
    const token = localStorage.getItem('token');
    if (!token) return;

    const actionText = plugin.is_active 
      ? `Biztosan DEAKTIVÁLOD a(z) "${plugin.name}" plugint? A boltok elől azonnal rejtve lesz, és kapnak értesítést.`
      : `Biztosan ÚJRAAKTIVÁLOD a(z) "${plugin.name}" plugint?`;

    if (!confirm(actionText)) return;
    
    try {
      const res = await fetch(`${API_URL}/plugins/${plugin.id}/toggle-active`, {
        method: 'PATCH',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ is_active: !plugin.is_active })
      });
      
      if (res.ok) {
        setPlugins(plugins.map(p => p.id === plugin.id ? { ...p, is_active: !p.is_active } : p));
      } else {
        alert('Hiba történt az állapotváltoztatás során.');
      }
    } catch (err) {
      alert('Hálózati hiba.');
    }
  };

  const handleToggleArchive = async (plugin: Plugin) => {
    const token = localStorage.getItem('token');
    if (!token) return;
    
    try {
      const res = await fetch(`${API_URL}/plugins/${plugin.id}/toggle-archive`, {
        method: 'PATCH',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ is_archived: !plugin.is_archived })
      });
      
      if (res.ok) {
        setPlugins(plugins.map(p => p.id === plugin.id ? { ...p, is_archived: !p.is_archived } : p));
      } else {
        alert('Hiba történt az archiválás során.');
      }
    } catch (err) {
      alert('Hálózati hiba.');
    }
  };

  const openModal = (plugin: Plugin | null = null) => {
    setSaveError("");
    if (plugin) {
      setEditingPlugin(plugin);
      setForm({ 
        name: plugin.name, 
        description: plugin.description || '', 
        version: plugin.version || '1.0.0', 
        identifier: plugin.identifier || '',
        category: plugin.category || 'payment' 
      });
      
      if (plugin.ui_manifest) {
        setAuthType(plugin.ui_manifest.authType || 'API_KEY');
        setActionUrl(plugin.ui_manifest.actionUrl || '');
        setDynamicFields(plugin.ui_manifest.fields || []);
      } else {
        setAuthType('API_KEY');
        setActionUrl('');
        setDynamicFields([]);
      }
    } else {
      setEditingPlugin(null);
      setForm({ name: '', description: '', version: '1.0.0', identifier: '', category: 'payment' });
      setAuthType('API_KEY');
      setActionUrl('');
      setDynamicFields([]);
    }
    setIsModalOpen(true);
  };

  const addField = () => {
    setDynamicFields([...dynamicFields, { name: '', label: '', type: 'text', tooltip: '' }]);
  };

  const updateField = (index: number, key: keyof PluginField, value: string) => {
    const newFields = [...dynamicFields];
    newFields[index] = { ...newFields[index], [key]: value };
    setDynamicFields(newFields);
  };

  const removeField = (index: number) => {
    setDynamicFields(dynamicFields.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError('');

    const generatedManifest: UiManifest = {
      authType,
      ...(authType === 'OAUTH' ? { actionUrl } : { fields: dynamicFields }),
    };

    try {
      const saved: Plugin = await fetchWithAuth(editingPlugin ? `/plugins/${editingPlugin.id}` : '/plugins', {
        method: editingPlugin ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...form, sdk_version: form.version || '1.0.0', ui_manifest: generatedManifest }),
      });
      setPlugins(current => editingPlugin
        ? current.map(plugin => plugin.id === saved.id ? saved : plugin)
        : [...current, saved]);
      setIsModalOpen(false);
    } catch (error: unknown) {
      const message = error && typeof error === 'object' && 'message' in error ? error.message : undefined;
      const details = Array.isArray(message) ? message.filter(entry => typeof entry === 'string').join(' ') : message;
      setSaveError(typeof details === 'string' && details ? details : 'A plugin mentése sikertelen.');
    } finally {
      setSaving(false);
    }
  };

  // Helyi szűrés: gombnyomásra (Aktiválás/Archiválás) azonnal eltűnik az adott fülről, mielőtt a backend frissülne
  const displayedPlugins = plugins.filter(p => viewTab === 'archived' ? p.is_archived : !p.is_archived);

  const getCategoryName = (cat: string) => {
    switch(cat) {
      case 'payment': return 'Fizetés';
      case 'invoice': return 'Számlázás';
      case 'logistics': return 'Logisztika';
      case 'marketing': return 'Marketing';
      default: return 'Bővítmény';
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 text-white relative">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold mb-2">Plugin Katalógus</h1>
          <p className="text-slate-300 text-sm">Az összes elérhető bővítmény és modul központi nyilvántartása.</p>
        </div>
        <button 
          onClick={() => openModal()}
          className="px-6 py-3 bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white rounded-xl text-xs font-black uppercase tracking-widest transition-all shadow-[0_0_15px_rgba(16,185,129,0.2)]"
        >
          + Új Plugin Rögzítése
        </button>
      </div>

      {/* --- KERESŐ SÁV ÉS FÜLEK --- */}
      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-2xl p-3 sm:p-6 shadow-2xl flex flex-col md:flex-row gap-4 justify-between items-center">
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap w-full md:w-1/2 gap-3">
          <input 
            type="text" 
            placeholder="Keresés név, kategória, verzió vagy leírás alapján..." 
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="min-w-0 flex-1 bg-[#000b1a] border border-indigo-900/50 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
          />
          <button 
            type="submit"
            className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black rounded-xl uppercase tracking-widest transition-colors"
          >
            Keresés
          </button>
          {searchParams.get('search') && (
            <button 
              type="button"
              onClick={() => {
                setSearchTerm('');
                const currentQuery = new URLSearchParams(Array.from(searchParams.entries()));
                currentQuery.delete('search');
                router.push(`${pathname}?${currentQuery.toString()}`);
              }}
              className="px-4 py-3 bg-red-900/30 hover:bg-red-900/50 text-red-400 border border-red-500/30 text-xs font-black rounded-xl uppercase tracking-widest transition-colors"
            >
              Törlés
            </button>
          )}
        </form>

        {/* Fülek (Tabs) */}
        <div className="flex gap-4">
          <button 
            onClick={() => setViewTab('main')} 
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${viewTab === 'main' ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-300 hover:text-white border border-white/5'}`}
          >
            Aktív & Deaktivált
          </button>
          <button 
            onClick={() => setViewTab('archived')} 
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${viewTab === 'archived' ? 'bg-gray-700 text-white shadow-lg' : 'text-slate-300 hover:text-white border border-white/5'}`}
          >
            Archivált
          </button>
        </div>
      </div>

      <div className="bg-[#001529]/60 border border-indigo-900/30 rounded-[2rem] overflow-hidden shadow-2xl">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Pluginok táblázata">
          {loading ? (
             <div className="p-12 text-center text-indigo-400 font-bold animate-pulse text-lg">Adatok frissítése...</div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#000b1a] text-[10px] text-indigo-300 font-black uppercase tracking-[0.2em] border-b border-indigo-900/30">
                  <th className="p-6">Plugin Neve & Státusz</th>
                  <th className="p-6">Kategória & Verzió</th>
                  <th className="p-6 text-right">Műveletek</th>
                </tr>
              </thead>
              <tbody className="text-sm">
                {displayedPlugins.map((plugin) => (
                  <tr key={plugin.id} className={`border-b border-white/5 transition-colors ${plugin.is_active ? 'hover:bg-white/5' : 'bg-red-950/20 opacity-80'}`}>
                    <td className="p-6">
                      <div className="flex items-center gap-3">
                        <p className="font-bold text-white text-lg">{plugin.name}</p>
                        {!plugin.is_active && (
                          <span className="bg-red-600/20 text-red-500 border border-red-500/30 text-[10px] px-2 py-1 rounded uppercase font-black tracking-widest">
                            Deaktiválva
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-300 font-mono mt-1">ID: {plugin.identifier}</p>
                      {plugin.description && <p className="text-xs text-gray-400 mt-2">{plugin.description}</p>}
                    </td>
                    <td className="p-6">
                      <div className="flex flex-col gap-2 items-start">
                         <span className="text-xs text-blue-300 font-black bg-blue-900/20 px-2 py-1 rounded border border-blue-900/50 uppercase tracking-widest">
                           {getCategoryName(plugin.category)}
                         </span>
                         <span className="text-xs text-emerald-300 font-black bg-emerald-900/20 px-2 py-1 rounded border border-emerald-900/50">
                           v{plugin.version}
                         </span>
                      </div>
                    </td>
                    <td className="p-6 text-right space-x-3 flex justify-end items-center h-full">
                      {!plugin.is_archived && (
                        <button 
                          onClick={() => handleToggleActive(plugin)}
                          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all border uppercase ${
                            plugin.is_active 
                            ? 'bg-orange-600/10 text-orange-400 hover:bg-orange-600 hover:text-white border-orange-500/30' 
                            : 'bg-emerald-600/10 text-emerald-400 hover:bg-emerald-600 hover:text-white border-emerald-500/30'
                          }`}
                        >
                          {plugin.is_active ? 'Deaktiválás' : 'Aktiválás'}
                        </button>
                      )}
                      
                      <button 
                        onClick={() => openModal(plugin)}
                        className="px-4 py-2 bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-indigo-500/30 uppercase"
                      >
                        Szerk
                      </button>

                      <button 
                        onClick={() => handleToggleArchive(plugin)}
                        className="px-4 py-2 bg-gray-600/10 text-gray-400 hover:bg-gray-600 hover:text-white rounded-lg text-xs font-bold transition-all border border-gray-500/30 uppercase"
                      >
                        {plugin.is_archived ? 'Visszaállítás' : 'Archiválás'}
                      </button>
                    </td>
                  </tr>
                ))}
                {displayedPlugins.length === 0 && (
                  <tr>
                    <td colSpan={3} className="p-12 text-center text-slate-300 italic">Nincsenek megjeleníthető pluginok a megadott szűrésekkel.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <EditorDialog title="Plugin rögzítése" open={isModalOpen} onClose={() => { if (!saving) setIsModalOpen(false); }}>
        <form onSubmit={handleSubmit} className="space-y-6">
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input value={form.name} onChange={e => setForm({...form, name: e.target.value})} aria-label="Plugin neve (pl. Billingo)" placeholder="Plugin neve (pl. Billingo)" required className="bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:border-indigo-500 outline-none" />
                  <input value={form.identifier} onChange={e => setForm({...form, identifier: e.target.value})} aria-label="Identifier (pl. billingo-invoice)" placeholder="Identifier (pl. billingo-invoice)" required className="bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:border-indigo-500 outline-none" />
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input value={form.version} onChange={e => setForm({...form, version: e.target.value})} aria-label="Verzió (pl. 1.0.0)" placeholder="Verzió (pl. 1.0.0)" required className="bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:border-indigo-500 outline-none" />
                  
                  <select aria-label="Plugin kategóriája"
                    value={form.category} 
                    onChange={e => setForm({...form, category: e.target.value})} 
                    className="bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:border-indigo-500 outline-none"
                  >
                    <option value="payment">Fizetés</option>
                    <option value="invoice">Számlázás</option>
                    <option value="logistics">Logisztika</option>
                    <option value="marketing">Marketing</option>
                    <option value="other">Egyéb</option>
                  </select>
                </div>

                <input value={form.description} onChange={e => setForm({...form, description: e.target.value})} aria-label="Rövid leírás" placeholder="Rövid leírás" className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white focus:border-indigo-500 outline-none" />

                <div className="p-4 border border-indigo-500/30 rounded-xl bg-indigo-950/20">
                  <h3 className="text-sm font-bold text-indigo-300 uppercase tracking-wider mb-4">Telepítési Felület (UI Manifest)</h3>
                  
                  <div className="flex flex-wrap gap-4 mb-4">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name="plugin-auth-type" checked={authType === 'API_KEY'} onChange={() => setAuthType('API_KEY')} className="text-indigo-600 bg-[#001529]" />
                      <span className="text-sm">API Kulcs (Űrlap)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name="plugin-auth-type" checked={authType === 'OAUTH'} onChange={() => setAuthType('OAUTH')} className="text-indigo-600 bg-[#001529]" />
                      <span className="text-sm">OAuth (Átirányítás)</span>
                    </label>
                  </div>

                  {authType === 'OAUTH' && (
                    <div className="space-y-2">
                      <label className="text-xs text-gray-400">OAuth Végpont (A te backend útvonalad)</label>
                      <input 
                        value={actionUrl} 
                        onChange={e => setActionUrl(e.target.value)} 
                        aria-label="pl. /stripe/connect" placeholder="pl. /stripe/connect"
                        className="w-full bg-[#001529] border border-indigo-900/50 rounded-xl p-3 text-white text-sm" 
                      />
                    </div>
                  )}

                  {authType === 'API_KEY' && (
                    <div className="space-y-4">
                      {dynamicFields.map((field, index) => (
                        <div key={index} className="flex gap-2 items-start bg-[#001529] p-3 rounded-xl border border-white/5 relative group">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0 flex-grow">
                            <input value={field.name} onChange={e => updateField(index, 'name', e.target.value)} aria-label="Mező belső neve (pl. apiKey)" placeholder="Mező belső neve (pl. apiKey)" className="bg-transparent border-b border-indigo-900/50 p-1 text-sm outline-none" />
                            <input value={field.label} onChange={e => updateField(index, 'label', e.target.value)} aria-label="Megjelenő címke (pl. API Kulcs)" placeholder="Megjelenő címke (pl. API Kulcs)" className="bg-transparent border-b border-indigo-900/50 p-1 text-sm outline-none" />
                            <input value={field.tooltip || ''} onChange={e => updateField(index, 'tooltip', e.target.value)} aria-label="Súgó szöveg (Tooltip) - Opcionális" placeholder="Súgó szöveg (Tooltip) - Opcionális" className="bg-transparent border-b border-indigo-900/50 p-1 text-xs text-gray-400 outline-none sm:col-span-2" />
                          </div>
                          <button type="button" aria-label={`Mező törlése: ${field.label || index + 1}`} onClick={() => removeField(index)} className="text-red-500 hover:text-red-400 p-2 text-xl">&times;</button>
                        </div>
                      ))}
                      <button type="button" onClick={addField} className="text-xs text-indigo-400 border border-indigo-500/30 px-3 py-1 rounded hover:bg-indigo-600 hover:text-white transition-all">
                        + Új beviteli mező
                      </button>
                    </div>
                  )}
                </div>

                {saveError && <p role="alert" className="text-sm text-red-300">{saveError}</p>}
                <div className="flex justify-end space-x-4 mt-8 pt-4 border-t border-white/5">
                  <button type="button" disabled={saving} onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white">Mégse</button>
                  <button type="submit" disabled={saving} className="bg-indigo-600 text-white px-6 py-2 disabled:opacity-50 rounded-xl font-bold hover:bg-indigo-500 transition-all shadow-[0_0_10px_rgba(79,70,229,0.4)]">{saving ? 'Mentés…' : 'Mentés'}</button>
                </div>
             </form>
      </EditorDialog>
    </div>
  );
}
