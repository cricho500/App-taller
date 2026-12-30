import { useEffect, useRef, useState } from 'react';
import {
  Database,
  Download,
  HardDrive,
  Monitor,
  Moon,
  Save,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BackupInfo, WorkshopSettings } from '../shared/types';
import { formatCLP } from '../shared/calculations';
import { api } from '../lib/api';
import type { ThemePreference } from '../lib/theme';

interface ConfiguracionTabProps {
  settings: WorkshopSettings;
  themePreference: ThemePreference;
  onThemeChange: (pref: ThemePreference) => void;
  onSettingsChanged: (next: WorkshopSettings) => void;
  onDatabaseRestored: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ConfiguracionTab({
  settings,
  themePreference,
  onThemeChange,
  onSettingsChanged,
  onDatabaseRestored,
  onNotify,
}: ConfiguracionTabProps) {
  const [form, setForm] = useState({
    workshopName: settings.workshopName,
    rut: settings.rut,
    address: settings.address,
    phone: settings.phone,
    email: settings.email,
    defaultIvaRate: String(settings.defaultIvaRate),
    budgetPrefix: settings.budgetPrefix,
    reportPrefix: settings.reportPrefix,
    defaultSuppliesNet: String(settings.defaultSuppliesNet),
    defaultValidityDays: String(settings.defaultValidityDays),
    defaultFooterText: settings.defaultFooterText,
  });
  const [backupInfo, setBackupInfo] = useState<BackupInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setForm({
      workshopName: settings.workshopName,
      rut: settings.rut,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      defaultIvaRate: String(settings.defaultIvaRate),
      budgetPrefix: settings.budgetPrefix,
      reportPrefix: settings.reportPrefix,
      defaultSuppliesNet: String(settings.defaultSuppliesNet),
      defaultValidityDays: String(settings.defaultValidityDays),
      defaultFooterText: settings.defaultFooterText,
    });
  }, [settings]);

  const loadBackupInfo = async () => {
    try {
      const info = await api.getDatabaseInfo();
      setBackupInfo(info);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    loadBackupInfo();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateSettings({
        workshopName: form.workshopName,
        rut: form.rut,
        address: form.address,
        phone: form.phone,
        email: form.email,
        defaultIvaRate: Math.min(100, Math.max(0, Number(form.defaultIvaRate) || 0)),
        budgetPrefix: form.budgetPrefix.trim() || 'PRE',
        reportPrefix: form.reportPrefix.trim() || 'INF',
        defaultSuppliesNet: Math.max(0, Math.round(Number(form.defaultSuppliesNet) || 0)),
        defaultValidityDays: Math.max(1, Math.round(Number(form.defaultValidityDays) || 30)),
        defaultFooterText: form.defaultFooterText,
      });
      onSettingsChanged(updated);
      onNotify('Configuración guardada en SQLite.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error guardando configuración.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    try {
      const updated = await api.uploadLogo(file);
      onSettingsChanged(updated);
      onNotify('Logo actualizado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error subiendo logo.', 'error');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    try {
      const updated = await api.deleteLogo();
      onSettingsChanged(updated);
      onNotify('Logo eliminado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error quitando logo.', 'error');
    }
  };

  const handleExportBackup = async () => {
    try {
      await api.downloadBackup();
      onNotify('Respaldo SQLite (.db) descargado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error generando respaldo.', 'error');
    }
  };

  const handleRestoreDb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoring(true);
    try {
      const { info } = await api.restoreDatabase(file);
      setBackupInfo(info);
      await onDatabaseRestored();
      onNotify('Base de datos SQLite restaurada y migrada correctamente.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Archivo .db inválido.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Workshop Data & Defaults */}
      <form onSubmit={handleSave} className="lg:col-span-7 space-y-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
            Datos del Taller
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="cfg-name" className="field-label">
                Nombre del Taller
              </label>
              <input
                id="cfg-name"
                type="text"
                value={form.workshopName}
                onChange={(e) => setForm({ ...form, workshopName: e.target.value })}
                className="field-input"
              />
            </div>

            <div>
              <label htmlFor="cfg-rut" className="field-label">
                RUT
              </label>
              <input
                id="cfg-rut"
                type="text"
                value={form.rut}
                onChange={(e) => setForm({ ...form, rut: e.target.value })}
                className="field-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="cfg-phone" className="field-label">
                Teléfono
              </label>
              <input
                id="cfg-phone"
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="field-input"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="cfg-address" className="field-label">
                Dirección
              </label>
              <input
                id="cfg-address"
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="field-input"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="cfg-email" className="field-label">
                Email
              </label>
              <input
                id="cfg-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="field-input"
              />
            </div>
          </div>

          {/* Clean Logo Upload & Preview (NO Base64 string exposed!) */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <span className="field-label">Logo del Taller</span>
            <div className="flex flex-wrap items-center gap-4">
              <div className="h-20 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center p-2 overflow-hidden">
                {settings.logoUrl ? (
                  <img
                    src={settings.logoUrl}
                    alt={`Logo de ${settings.workshopName}`}
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-slate-400 dark:text-slate-500">Sin logo cargado</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleLogoUpload}
                />
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-60"
                >
                  <Upload className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  {uploadingLogo ? 'Subiendo...' : 'Subir Archivo'}
                </button>
                {settings.logoUrl ? (
                  <button
                    type="button"
                    onClick={handleRemoveLogo}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                    Quitar
                  </button>
                ) : null}
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recomendado: PNG o JPG de buena resolución. Se guarda en disco y se incrusta nítido en el PDF vectorial.
            </p>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
            Impuestos, Correlativos e Insumos Base
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-supplies" className="field-label">
                Cargo base de Insumos (neto)
              </label>
              <input
                id="cfg-supplies"
                type="number"
                min={0}
                step="100"
                value={form.defaultSuppliesNet}
                onChange={(e) => setForm({ ...form, defaultSuppliesNet: e.target.value })}
                className="field-input font-mono tabular-nums"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Valor actual: {formatCLP(Number(form.defaultSuppliesNet) || 0)} neto. Cada presupuesto guarda su snapshot para no alterar historiales.
              </p>
            </div>

            <div>
              <label htmlFor="cfg-iva" className="field-label">
                IVA por defecto (%)
              </label>
              <input
                id="cfg-iva"
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={form.defaultIvaRate}
                onChange={(e) => setForm({ ...form, defaultIvaRate: e.target.value })}
                className="field-input font-mono tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="cfg-pre-prefix" className="field-label">
                Prefijo Presupuestos
              </label>
              <input
                id="cfg-pre-prefix"
                type="text"
                maxLength={10}
                value={form.budgetPrefix}
                onChange={(e) => setForm({ ...form, budgetPrefix: e.target.value.toUpperCase() })}
                className="field-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="cfg-inf-prefix" className="field-label">
                Prefijo Informes
              </label>
              <input
                id="cfg-inf-prefix"
                type="text"
                maxLength={10}
                value={form.reportPrefix}
                onChange={(e) => setForm({ ...form, reportPrefix: e.target.value.toUpperCase() })}
                className="field-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="cfg-validity" className="field-label">
                Validez por defecto (días)
              </label>
              <input
                id="cfg-validity"
                type="number"
                min={1}
                max={365}
                value={form.defaultValidityDays}
                onChange={(e) => setForm({ ...form, defaultValidityDays: e.target.value })}
                className="field-input font-mono tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="cfg-footer" className="field-label">
                Pie de página por defecto (Presupuestos)
              </label>
              <textarea
                id="cfg-footer"
                rows={2}
                value={form.defaultFooterText}
                onChange={(e) => setForm({ ...form, defaultFooterText: e.target.value })}
                className="field-input resize-y"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D63DC] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1854BE] transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Guardando...' : 'Guardar Configuración'}
            </button>
          </div>
        </section>
      </form>

      {/* Right: Appearance + SQLite Portable Database & Backups */}
      <aside className="lg:col-span-5 space-y-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Apariencia</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Por defecto sigue la configuración del sistema de tu dispositivo.
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label="Tema de la interfaz"
            className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
          >
            {(
              [
                { id: 'system', label: 'Sistema', icon: Monitor },
                { id: 'light', label: 'Claro', icon: Sun },
                { id: 'dark', label: 'Oscuro', icon: Moon },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = themePreference === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onThemeChange(id)}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-950 text-[#1D63DC] dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            La vista previa del presupuesto permanece en papel blanco para reflejar el PDF final.
          </p>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Database className="h-5 w-5 text-[#1D63DC] dark:text-blue-400" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Base de Datos SQLite
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Archivo portable listo para respaldo o migración a Android
              </p>
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Archivo SQLite (.db)
              </div>
              <div className="font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-700 dark:text-slate-300 break-all">
                {backupInfo?.dbPath || settings.dbPath || 'data/gestor_taller.db'}
              </div>
            </div>

            <div>
              <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Carpeta de evidencias
              </div>
              <div className="font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-700 dark:text-slate-300 break-all">
                {backupInfo?.evidenceDir || settings.evidenceDir || 'data/evidencias'}
              </div>
            </div>

            {backupInfo ? (
              <div className="grid grid-cols-2 gap-2 pt-2">
                <div className="bg-slate-50 dark:bg-slate-950 rounded-lg p-3 border border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Tamaño DB</div>
                  <div className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                    {formatBytes(backupInfo.sizeBytes)}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-950 rounded-lg p-3 border border-slate-100 dark:border-slate-800">
                  <div className="text-slate-500 dark:text-slate-400">Migración</div>
                  <div className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                    v{backupInfo.schemaVersion}
                  </div>
                </div>
                <div className="col-span-2 bg-slate-50 dark:bg-slate-950 rounded-lg p-3 border border-slate-100 dark:border-slate-800 flex flex-wrap gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300 tabular-nums">
                  <span>{backupInfo.counts.clients} clientes</span>
                  <span>·</span>
                  <span>{backupInfo.counts.vehicles} vehículos</span>
                  <span>·</span>
                  <span>{backupInfo.counts.catalogItems} catálogo</span>
                  <span>·</span>
                  <span>{backupInfo.counts.budgets} presupuestos</span>
                  <span>·</span>
                  <span>{backupInfo.counts.reports} informes</span>
                  <span>·</span>
                  <span>{backupInfo.counts.evidenceFiles} adjuntos</span>
                </div>
              </div>
            ) : null}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <button
              type="button"
              onClick={handleExportBackup}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1854BE] transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Exportar Respaldo (.db)
            </button>

            <input
              ref={restoreInputRef}
              type="file"
              accept=".db,.sqlite,.sqlite3"
              className="hidden"
              onChange={handleRestoreDb}
            />
            <button
              type="button"
              disabled={restoring}
              onClick={() => restoreInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-60"
            >
              <HardDrive className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              {restoring ? 'Restaurando...' : 'Importar / Restaurar (.db)'}
            </button>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Al restaurar se verifica la integridad del archivo SQLite, se crea copia preventiva automática (<span className="font-mono">gestor_taller.prev.db</span>) y se aplican migraciones pendientes.
            </p>
          </div>
        </section>
      </aside>
    </div>
  );
}
