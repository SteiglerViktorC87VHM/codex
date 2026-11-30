'use client';
import { API_URL } from "../../../../lib/api-base";
import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import ForbiddenAccess from '../../../../components/ForbiddenAccess';
import StripeConnectButton from '../../../../components/StripeConnectButton';

interface PluginField {
  name: string;
  label: string;
  type: string;
  tooltip?: string;
}

interface UiManifest {
  authType: 'OAUTH' | 'API_KEY';
  actionUrl?: string;
  fields?: PluginField[];
}

interface Plugin {
  id: string;
  name: string;
  identifier: string;
  description: string;
  icon: string;
  category: string;
  enabled: boolean;
  installedId?: string;
  ui_manifest?: UiManifest;
  config?: Record<string, any>;
  configuredSecrets?: string[];
}

function StripeReturnNotice() {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get('stripe');
    if (value === 'success') setNotice('Visszatértél a Stripe oldaláról. A tényleges csatlakozási állapotot a plugin kártyáján ellenőrizheted.');
    if (value === 'incomplete' || value === 'retry') setNotice('A Stripe csatlakoztatás még nem teljes. A csatlakozás gombbal folytathatod.');
  }, []);
  return notice ? <p role="status" className="mb-4 rounded-lg border border-blue-900 bg-blue-950/30 p-3 text-sm text-blue-200">{notice}</p> : null;
}

export default function PluginsAndApiPage() {
  const { storeId } = useParams();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'plugins' | 'api'>('plugins');
  const [isLoading, setIsLoading] = useState(true);

  const [hasAccess, setHasAccess] = useState<boolean | null>(null);

  const currentStoreId =
    typeof storeId === 'string' ? storeId : Array.isArray(storeId) ? storeId[0] : '';

  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [apiKeys] = useState([
    { id: '1', name: 'Mobil App Key', key: 'sk_live_51M...', createdAt: '2024-03-20' },
  ]);

  const [configForms, setConfigForms] = useState<Record<string, Record<string, string>>>({});

  const getCategoryName = (cat: string) => {
    switch (cat) {
      case 'payment':
        return 'Fizetés';
      case 'invoice':
        return 'Számlázás';
      case 'logistics':
        return 'Logisztika';
      case 'marketing':
        return 'Marketing';
      case 'marketplace':
        return 'Piactér';
      default:
        return 'Bővítmény';
    }
  };

  useEffect(() => {
    const fetchPlugins = async () => {
      const token = localStorage.getItem('token');
      if (!token) {
        router.push('/login');
        return;
      }
      if (!currentStoreId) return;

      try {
        const installedRes = await fetch(
          `${API_URL}/installed-plugins/store/${currentStoreId}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        );

        if (installedRes.status === 403) {
          setHasAccess(false);
          setIsLoading(false);
          return;
        }

        if (!installedRes.ok) throw new Error('Hiba a telepítések betöltésekor');

        setHasAccess(true);
        const installedPlugins = await installedRes.json();

        const pluginsRes = await fetch(`${API_URL}/plugins`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!pluginsRes.ok) throw new Error('Hiba a piactér betöltésekor');
        const marketplacePlugins = await pluginsRes.json();

        const mergedPlugins: Plugin[] = marketplacePlugins.map((mp: any) => {
          const installation = installedPlugins.find((ip: any) => ip.plugin.id === mp.id);
          return {
            id: mp.id,
            name: mp.name,
            identifier: mp.identifier,
            description: mp.description,
            ui_manifest: mp.ui_manifest,
            category: mp.category || 'other',
            icon:
              mp.category === 'payment'
                ? '💳'
                : mp.category === 'invoice'
                  ? '🧾'
                  : mp.category === 'marketplace'
                    ? '🛒'
                    : '📦',
            enabled: !!installation && installation.enabled,
            installedId: installation ? installation.id : undefined,
            config: installation ? installation.config : {},
            configuredSecrets: installation?.configuredSecrets ?? [],
          };
        });

        const initialFormStates: Record<string, Record<string, string>> = {};
        mergedPlugins.forEach((p) => {
          if (p.installedId && p.config) {
            initialFormStates[p.installedId] = p.config;
          }
        });
        setConfigForms(initialFormStates);
        setPlugins(mergedPlugins);
      } catch (error) {
        console.error('Hiba a pluginok betöltésekor:', error);
        setPlugins([]);
      } finally {
        setIsLoading(false);
      }
    };

    fetchPlugins();
  }, [currentStoreId, router]);

  const togglePlugin = async (plugin: Plugin) => {
    const token = localStorage.getItem('token');
    if (!token) return;

    try {
      if (plugin.installedId) {
        const response = await fetch(
          `${API_URL}/installed-plugins/${plugin.installedId}?storeId=${currentStoreId}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ enabled: !plugin.enabled }),
          },
        );

        if (response.status === 403)
          return alert('Nincs jogosultságod a bővítmény módosításához!');

        if (response.ok) {
          setPlugins((prev) =>
            prev.map((p) => (p.id === plugin.id ? { ...p, enabled: !p.enabled } : p)),
          );
        } else alert('Nem sikerült módosítani a bővítményt!');
      } else {
        const response = await fetch(`${API_URL}/installed-plugins`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            store_id: currentStoreId,
            plugin_id: plugin.id,
            config: {},
            enabled: true,
          }),
        });

        if (response.status === 403)
          return alert('Nincs jogosultságod új bővítményt telepíteni!');

        if (response.ok) {
          const newInstall = await response.json();
          setPlugins((prev) =>
            prev.map((p) =>
              p.id === plugin.id ? { ...p, enabled: true, installedId: newInstall.id } : p,
            ),
          );
        } else alert(`Nem sikerült telepíteni.`);
      }
    } catch (error) {
      console.error('Hiba', error);
    }
  };

  const savePluginConfig = async (plugin: Plugin) => {
    const token = localStorage.getItem('token');
    if (!token || !plugin.installedId) return;

    const currentConfig = configForms[plugin.installedId] || {};

    try {
      const response = await fetch(
        `${API_URL}/installed-plugins/${plugin.installedId}?storeId=${currentStoreId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ config: currentConfig }),
        },
      );

      if (response.status === 403)
        return alert('Nincs jogosultságod a beállítások mentéséhez!');

      if (response.ok) {
        const { config, configuredSecrets } = await response.json();
        setConfigForms(prev => ({ ...prev, [plugin.installedId!]: config ?? {} }));
        setPlugins(prev => prev.map(entry =>
          entry.id === plugin.id ? { ...entry, config, configuredSecrets } : entry,
        ));
        alert('A beállítások sikeresen mentve lettek!');
      } else {
        alert('Hiba történt a mentés során.');
      }
    } catch (error) {
      console.error('Mentési hiba', error);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    alert('Másolva a vágólapra!');
  };

  if (isLoading)
    return (
      <div className="min-h-screen bg-[#000b1a] flex items-center justify-center text-blue-500 font-black italic">
        BETÖLTÉS...
      </div>
    );

  if (hasAccess === false) {
    return (
      <div className="min-h-screen bg-[#000b1a] pt-10">
        <ForbiddenAccess
          title="Integrációk zárolva"
          message="Nincs jogosultságod telepíteni, módosítani vagy megtekinteni a bolt bővítményeit és API kulcsait."
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#000b1a] text-white">
      <nav className="bg-[#001529]/80 backdrop-blur-md border-b border-blue-900/30 px-3 sm:px-6 py-3 flex flex-wrap gap-3 justify-between items-center">
        <div className="flex items-center gap-4">
          <button
            aria-label="Vissza a boltokhoz" onClick={() => router.push('/stores')}
            className="text-slate-300 hover:text-white transition"
          >
            ←
          </button>
          <h1 className="text-xl font-black tracking-tighter uppercase italic">
            Integrációk & API
          </h1>
        </div>
        <div className="flex bg-slate-900 p-1 rounded-xl border border-white/5">
          <button
            aria-pressed={activeTab === 'plugins'} onClick={() => setActiveTab('plugins')}
            className={`min-h-11 px-2 sm:px-4 rounded-lg text-xs font-black uppercase transition-all ${
              activeTab === 'plugins'
                ? 'bg-blue-600 text-white shadow-lg'
                : 'text-slate-300 hover:text-gray-300'
            }`}
          >
            Pluginok
          </button>
          <button
            onClick={() => router.push(`/stores/${currentStoreId}/marketplaces`)}
            className="min-h-11 px-2 sm:px-4 rounded-lg text-xs font-black uppercase transition-all text-slate-300 hover:text-gray-300"
          >
            Piacterek
          </button>
          <button
            aria-pressed={activeTab === 'api'} onClick={() => setActiveTab('api')}
            className={`min-h-11 px-2 sm:px-4 rounded-lg text-xs font-black uppercase transition-all ${
              activeTab === 'api'
                ? 'bg-blue-600 text-white shadow-lg'
                : 'text-slate-300 hover:text-gray-300'
            }`}
          >
            API Access
          </button>
        </div>
      </nav>

      <section aria-label="Integrációk" className="p-2 sm:p-6">
        {/* Stripe returns only a display hint; configuration is loaded from the API. */}
        <StripeReturnNotice />
        {activeTab === 'plugins' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* ELŐSZÖR A MEGLÉVŐ PLUGINOK JÖNNEK */}
            {plugins.map((plugin) => (
              <article aria-labelledby={`plugin-title-${plugin.id}`}
                key={plugin.id}
                className={`bg-[#001529] border ${
                  plugin.enabled ? 'border-blue-500/50' : 'border-blue-900/20'
                } p-6 rounded-[2rem] hover:border-blue-500/80 transition-all flex flex-col`}
              >
                <div className="flex justify-between items-start mb-4">
                  <div className="w-12 h-12 bg-slate-800 rounded-2xl flex items-center justify-center text-2xl shadow-inner">
                    {plugin.icon}
                  </div>
                  <button type="button" role="switch" aria-checked={plugin.enabled} aria-label={`${plugin.name} engedélyezése`}
                    onClick={() => togglePlugin(plugin)}
                    className={`w-12 h-6 rounded-full relative cursor-pointer transition-colors duration-300 ${
                      plugin.enabled ? 'bg-blue-600' : 'bg-slate-800'
                    }`}
                  >
                    <div
                      className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform duration-300 ${
                        plugin.enabled ? 'translate-x-6' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[9px] font-black uppercase tracking-widest text-blue-400 bg-blue-950 px-2 py-0.5 rounded border border-blue-900/40">
                    {getCategoryName(plugin.category)}
                  </span>
                </div>

                <h3 id={`plugin-title-${plugin.id}`} className="font-black uppercase tracking-tight text-lg mb-1">
                  {plugin.name}
                </h3>
                <p className="text-slate-300 text-xs leading-relaxed mb-4 flex-grow">
                  {plugin.description}
                </p>

                {plugin.enabled && plugin.installedId && (plugin.identifier === 'stripe-payment' || plugin.ui_manifest) && (
                  <div className="w-full mt-auto pt-4 border-t border-white/5 space-y-4">
                    {plugin.identifier === 'stripe-payment' ? (
                      plugin.config?.destinationAccountId ? (
                        <p className="text-emerald-400 text-xs">Stripe fiók csatlakoztatva. A fiók cseréje külön egyeztetést igényel.</p>
                      ) : <StripeConnectButton storeId={currentStoreId} />
                    ) : plugin.ui_manifest?.authType === 'OAUTH' && (
                      <div className="bg-[#000b1a] border border-blue-900/50 p-4 rounded-xl space-y-3">
                        <h4 className="text-white font-bold text-xs uppercase tracking-wider">
                          {getCategoryName(plugin.category)} beállítása ({plugin.name})
                        </h4>
                        <p className="text-gray-400 text-[11px] leading-relaxed">
                          Csatlakoztassa fiókját a(z) {plugin.name} szolgáltatás használatához.
                        </p>

                        <a
                          href={`${plugin.ui_manifest.actionUrl}?storeId=${currentStoreId}`}
                          className="w-full block text-center py-3 bg-[#635BFF] text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-[#524be6] transition-colors shadow-lg shadow-[#635BFF]/20"
                        >
                          Csatlakozás a(z) {plugin.name}-hoz
                        </a>
                      </div>
                    )}

                    {plugin.identifier !== 'stripe-payment' && plugin.ui_manifest?.authType === 'API_KEY' &&
                      plugin.ui_manifest.fields && (
                        <div className="space-y-3 bg-[#000b1a] border border-blue-900/50 p-4 rounded-xl">
                          <h4 className="text-white font-bold text-xs uppercase tracking-wider mb-2">
                            {getCategoryName(plugin.category)} beállítása ({plugin.name})
                          </h4>
                          {plugin.ui_manifest.fields.map((field) => (
                            <div key={field.name}>
                              <label htmlFor={`plugin-${plugin.installedId}-${field.name}`} className="text-xs font-semibold text-blue-300 mb-1 block">
                                {field.label}{' '}
                                {field.tooltip && (
                                  <span
                                    className="text-slate-300 ml-1 cursor-help"
                                    title={field.tooltip}
                                  >
                                    ℹ️
                                  </span>
                                )}
                              </label>
                              <input
                                id={`plugin-${plugin.installedId}-${field.name}`}
                                type={plugin.configuredSecrets?.includes(field.name) ? 'password' : field.type}
                                placeholder={plugin.configuredSecrets?.includes(field.name) ? 'Mentve. Csere esetén adj meg új értéket.' : field.label}
                                autoComplete={field.type === 'password' || plugin.configuredSecrets?.includes(field.name) ? 'new-password' : undefined}
                                className="w-full bg-[#001529] border border-blue-900/50 rounded-lg p-2 text-xs text-white outline-none focus:border-blue-500"
                                value={configForms[plugin.installedId!]?.[field.name] || ''}
                                onChange={(e) =>
                                  setConfigForms((prev) => ({
                                    ...prev,
                                    [plugin.installedId!]: {
                                      ...(prev[plugin.installedId!] || {}),
                                      [field.name]: e.target.value,
                                    },
                                  }))
                                }
                              />
                            </div>
                          ))}
                          <button
                            onClick={() => savePluginConfig(plugin)}
                            className="w-full py-2.5 mt-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[10px] font-black uppercase tracking-widest transition-all shadow-lg shadow-blue-600/20"
                          >
                            Beállítások Mentése
                          </button>
                        </div>
                      )}
                  </div>
                )}

                {!plugin.enabled && (
                  <button
                    onClick={() => togglePlugin(plugin)}
                    className="w-full mt-auto py-3 bg-white/5 hover:bg-white/10 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border border-white/5"
                  >
                    Telepítés
                  </button>
                )}
              </article>
            ))}

            {/* A "TOVÁBBI BŐVÍTMÉNYEK" KÁRTYA A VÉGÉRE KERÜLT */}
            <div className="border-2 border-dashed border-blue-900/20 p-6 rounded-[2rem] flex flex-col items-center justify-center text-center opacity-50 hover:opacity-100 transition-opacity cursor-pointer min-h-[250px]">
              <span className="text-3xl mb-2">+</span>
              <p className="text-[10px] font-black uppercase tracking-widest">
                További bővítmények
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <section className="bg-[#001529] border border-blue-900/20 rounded-[2.5rem] overflow-hidden max-w-6xl mx-auto">
              <div className="p-8 border-b border-white/5 flex justify-between items-center">
                <div>
                  <h3 className="font-black uppercase italic text-xl">Saját API kulcsok</h3>
                  <p className="text-slate-300 text-[10px] uppercase font-bold mt-1">
                    Használd ezeket a külső alkalmazások összekötéséhez
                  </p>
                </div>
                <button className="px-6 py-3 bg-blue-600 rounded-xl text-[10px] font-black uppercase hover:bg-blue-500 transition-all shadow-lg shadow-blue-600/20">
                  + Új kulcs generálása
                </button>
              </div>
              <div className="p-8 space-y-4">
                {apiKeys.map((key) => (
                  <div
                    key={key.id}
                    className="flex items-center justify-between p-5 bg-[#000b1a] rounded-2xl border border-white/5"
                  >
                    <div>
                      <p className="text-xs font-black uppercase text-blue-400">{key.name}</p>
                      <p className="text-[10px] text-gray-600 font-bold mt-1">
                        Létrehozva: {key.createdAt}
                      </p>
                    </div>
                    <div className="flex gap-4 items-center">
                      <code className="bg-slate-900 px-4 py-2 rounded-lg text-xs text-gray-400 font-mono">
                        {key.key}
                      </code>
                      <button
                        onClick={() => copyToClipboard(key.key)}
                        className="p-2 hover:text-blue-400 transition"
                      >
                        📋
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </section>
    </div>
  );
}
