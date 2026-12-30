import { useCallback, useEffect, useState } from 'react';
import type {
  ActiveTab,
  Budget,
  CatalogItem,
  Client,
  TechnicalReport,
  WorkshopSettings,
} from './shared/types';
import { api } from './lib/api';
import {
  applyTheme,
  getSavedThemePreference,
  saveThemePreference,
  type ThemePreference,
} from './lib/theme';
import { PresupuestoTab } from './components/PresupuestoTab';
import { InformesTab } from './components/InformesTab';
import { ClientesTab } from './components/ClientesTab';
import { CatalogoTab } from './components/CatalogoTab';
import { ConfiguracionTab } from './components/ConfiguracionTab';

const TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'presupuesto', label: 'Presupuesto' },
  { id: 'informes', label: 'Informes' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'catalogo', label: 'Catálogo' },
  { id: 'configuracion', label: 'Configuración' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('presupuesto');
  const [settings, setSettings] = useState<WorkshopSettings | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [reports, setReports] = useState<TechnicalReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [themePref, setThemePref] = useState<ThemePreference>(() => getSavedThemePreference());

  useEffect(() => {
    applyTheme(themePref);
    if (themePref !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyTheme('system');
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [themePref]);

  const handleThemeChange = useCallback((next: ThemePreference) => {
    setThemePref(next);
    saveThemePreference(next);
  }, []);

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3400);
  }, []);

  const refreshClients = useCallback(async () => {
    const data = await api.listClients();
    setClients(data);
  }, []);

  const refreshCatalog = useCallback(async () => {
    const data = await api.listCatalog();
    setCatalog(data);
  }, []);

  const refreshBudgets = useCallback(async () => {
    const data = await api.listBudgets();
    setBudgets(data);
  }, []);

  const refreshReports = useCallback(async () => {
    const data = await api.listReports();
    setReports(data);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [s, cl, cat, bud, rep] = await Promise.all([
        api.getSettings(),
        api.listClients(),
        api.listCatalog(),
        api.listBudgets(),
        api.listReports(),
      ]);
      setSettings(s);
      setClients(cl);
      setCatalog(cat);
      setBudgets(bud);
      setReports(rep);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'No se pudo conectar con la base SQLite local.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] dark:bg-[#090E1A] text-slate-900 dark:text-slate-100 transition-colors">
      {/* Clean Top Navigation Bar (NO fake window bar / NO File/Edit/View chrome) */}
      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('presupuesto')}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Gestor de Taller
          </button>

          <nav
            role="tablist"
            aria-label="Secciones principales"
            className="flex items-center gap-1 overflow-x-auto"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#EBF2FD] dark:bg-blue-500/15 text-[#1D63DC] dark:text-blue-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {loading ? (
          <div className="py-20 text-center text-sm text-slate-500 dark:text-slate-400">
            Cargando base de datos local SQLite...
          </div>
        ) : loadError || !settings ? (
          <div className="max-w-lg mx-auto mt-16 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 rounded-xl p-6 text-center space-y-3">
            <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Error de conexión local
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {loadError || 'Datos no disponibles.'}
            </p>
            <button
              type="button"
              onClick={loadAll}
              className="rounded-lg bg-[#1D63DC] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1854BE] cursor-pointer"
            >
              Reintentar
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'presupuesto' ? (
              <PresupuestoTab
                settings={settings}
                clients={clients}
                catalog={catalog}
                budgets={budgets}
                onBudgetsChanged={refreshBudgets}
                onNotify={notify}
              />
            ) : null}

            {activeTab === 'informes' ? (
              <InformesTab
                settings={settings}
                clients={clients}
                budgets={budgets}
                reports={reports}
                onReportsChanged={refreshReports}
                onNotify={notify}
              />
            ) : null}

            {activeTab === 'clientes' ? (
              <ClientesTab
                clients={clients}
                onClientsChanged={refreshClients}
                onNotify={notify}
              />
            ) : null}

            {activeTab === 'catalogo' ? (
              <CatalogoTab
                catalog={catalog}
                onCatalogChanged={refreshCatalog}
                onNotify={notify}
              />
            ) : null}

            {activeTab === 'configuracion' ? (
              <ConfiguracionTab
                settings={settings}
                themePreference={themePref}
                onThemeChange={handleThemeChange}
                onSettingsChanged={setSettings}
                onDatabaseRestored={loadAll}
                onNotify={notify}
              />
            ) : null}
          </>
        )}
      </main>

      {/* Subtle Toast Notification */}
      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 rounded-lg px-4 py-3 text-sm font-medium shadow-lg border ${
            toast.type === 'error'
              ? 'bg-red-50 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800'
              : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-300'
          }`}
        >
          {toast.msg}
        </div>
      ) : null}
    </div>
  );
}
