import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileArchive,
  FilePlus2,
  Film,
  ImagePlus,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  Budget,
  Client,
  FindingSeverity,
  ReportEvidence,
  ReportFindingItem,
  ReportWorkItem,
  TechnicalReport,
  WorkshopSettings,
} from '../shared/types';
import { normalizeSearchText, todayIsoDate } from '../shared/calculations';
import { api } from '../lib/api';
import { extractVideoThumbnail } from '../lib/videoThumb';
import { ToggleSwitch } from './ui/ToggleSwitch';

interface InformesTabProps {
  settings: WorkshopSettings;
  clients: Client[];
  budgets: Budget[];
  reports: TechnicalReport[];
  onReportsChanged: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface ReportDraft {
  id: string | null;
  number: string;
  title: string;
  issueDate: string;
  budgetId: string | null;
  budgetNumber: string | null;
  clientId: string | null;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  vehicleId: string | null;
  vehicleLabel: string;
  plate: string;
  mileage: string;
  hasDriver: boolean;
  driverName: string;
  driverPhone: string;
  summary: string;
  works: ReportWorkItem[];
  findings: ReportFindingItem[];
  recommendations: string;
  footerText: string;
  evidence: ReportEvidence[];
}

function makeBlankReport(nextNumber: string): ReportDraft {
  return {
    id: null,
    number: nextNumber,
    title: 'INFORME TÉCNICO',
    issueDate: todayIsoDate(),
    budgetId: null,
    budgetNumber: null,
    clientId: null,
    clientName: '',
    clientPhone: '',
    clientEmail: '',
    vehicleId: null,
    vehicleLabel: '',
    plate: '',
    mileage: '',
    hasDriver: false,
    driverName: '',
    driverPhone: '',
    summary: '',
    works: [],
    findings: [],
    recommendations: '',
    footerText: 'Documento técnico de respaldo emitido por el taller.',
    evidence: [],
  };
}

function reportToDraft(r: TechnicalReport): ReportDraft {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    issueDate: r.issueDate,
    budgetId: r.budgetId,
    budgetNumber: r.budgetNumber,
    clientId: r.clientId,
    clientName: r.clientName,
    clientPhone: r.clientPhone,
    clientEmail: r.clientEmail,
    vehicleId: r.vehicleId,
    vehicleLabel: r.vehicleLabel,
    plate: r.plate,
    mileage: r.mileage !== null && r.mileage !== undefined ? String(r.mileage) : '',
    hasDriver: r.hasDriver,
    driverName: r.driverName,
    driverPhone: r.driverPhone,
    summary: r.summary,
    works: r.works.map((w) => ({ ...w })),
    findings: r.findings.map((f) => ({ ...f })),
    recommendations: r.recommendations,
    footerText: r.footerText,
    evidence: r.evidence.map((e) => ({ ...e })),
  };
}

const SEVERITY_META: Record<FindingSeverity, { label: string; colorClass: string }> = {
  info: { label: 'Informativo', colorClass: 'text-blue-700 dark:text-blue-400' },
  warning: { label: 'Atención', colorClass: 'text-amber-700 dark:text-amber-400' },
  critical: { label: 'Crítico', colorClass: 'text-red-700 dark:text-red-400' },
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function InformesTab({
  settings,
  clients,
  budgets,
  reports,
  onReportsChanged,
  onNotify,
}: InformesTabProps) {
  const [draft, setDraft] = useState<ReportDraft>(() => makeBlankReport(''));
  const [listSearch, setListSearch] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [clientMenuOpen, setClientMenuOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'zip' | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initRef = useRef(false);

  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    if (reports.length > 0) {
      setDraft(reportToDraft(reports[0]));
      setClientQuery(reports[0].clientName);
    } else {
      api
        .getNextReportNumber()
        .then(({ number }) => {
          setDraft((prev) => ({ ...prev, number: prev.number || number }));
        })
        .catch(() => {});
    }
  }, [reports]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === draft.clientId) ?? null,
    [clients, draft.clientId]
  );

  const filteredClients = useMemo(() => {
    const q = normalizeSearchText(clientQuery);
    if (!q) return clients.slice(0, 8);
    return clients.filter(
      (c) =>
        normalizeSearchText(c.name).includes(q) ||
        c.vehicles.some(
          (v) =>
            normalizeSearchText(v.plate).includes(q) ||
            normalizeSearchText(v.brandModel).includes(q)
        )
    );
  }, [clients, clientQuery]);

  const filteredReports = useMemo(() => {
    const q = normalizeSearchText(listSearch);
    if (!q) return reports;
    return reports.filter(
      (r) =>
        normalizeSearchText(r.number).includes(q) ||
        normalizeSearchText(r.clientName).includes(q) ||
        normalizeSearchText(r.plate).includes(q) ||
        normalizeSearchText(r.vehicleLabel).includes(q)
    );
  }, [reports, listSearch]);

  const hasVideos = draft.evidence.some((e) => e.mediaType === 'video');

  const handleNewReport = async () => {
    try {
      const { number } = await api.getNextReportNumber();
      setDraft(makeBlankReport(number));
      setClientQuery('');
      onNotify(`Nuevo informe ${number} listo.`);
    } catch {
      setDraft(makeBlankReport(''));
      setClientQuery('');
    }
  };

  const handleSelectClient = (client: Client) => {
    const firstVehicle = client.vehicles[0] ?? null;
    setDraft((prev) => ({
      ...prev,
      clientId: client.id,
      clientName: client.name,
      clientPhone: client.phone,
      clientEmail: client.email,
      vehicleId: firstVehicle ? firstVehicle.id : null,
      vehicleLabel: firstVehicle ? firstVehicle.brandModel : '',
      plate: firstVehicle ? firstVehicle.plate : '',
      mileage:
        firstVehicle && firstVehicle.mileage !== null ? String(firstVehicle.mileage) : prev.mileage,
    }));
    setClientQuery(client.name);
    setClientMenuOpen(false);
  };

  const handleLinkBudget = (budgetId: string) => {
    if (!budgetId) {
      setDraft((prev) => ({ ...prev, budgetId: null, budgetNumber: null }));
      return;
    }
    const b = budgets.find((item) => item.id === budgetId);
    if (!b) return;
    setDraft((prev) => ({
      ...prev,
      budgetId: b.id,
      budgetNumber: b.number,
      clientId: prev.clientId || b.clientId,
      clientName: prev.clientName || b.clientName,
      clientPhone: prev.clientPhone || b.clientPhone,
      clientEmail: prev.clientEmail || b.clientEmail,
      vehicleId: prev.vehicleId || b.vehicleId,
      vehicleLabel: prev.vehicleLabel || b.vehicleLabel,
      plate: prev.plate || b.plate,
      hasDriver: prev.hasDriver || b.hasDriver,
      driverName: prev.driverName || b.driverName,
      driverPhone: prev.driverPhone || b.driverPhone,
    }));
    if (!clientQuery && b.clientName) setClientQuery(b.clientName);
  };

  const persistDraft = async (): Promise<TechnicalReport | null> => {
    if (!draft.clientName.trim()) {
      onNotify('Ingresa al menos el nombre del cliente para guardar el informe.', 'error');
      return null;
    }
    setSaving(true);
    try {
      const mileageNum =
        draft.mileage.trim() === '' ? null : Math.max(0, parseInt(draft.mileage, 10));
      const payload = {
        ...draft,
        id: draft.id ?? undefined,
        mileage: Number.isFinite(mileageNum as number) ? mileageNum : null,
        works: draft.works.filter((w) => w.description.trim()),
        findings: draft.findings.filter((f) => f.note.trim() || f.location.trim()),
      };
      const saved = draft.id
        ? await api.updateReport(draft.id, payload)
        : await api.createReport(payload);
      setDraft(reportToDraft(saved));
      await onReportsChanged();
      return saved;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error guardando informe.', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    const saved = await persistDraft();
    if (saved) onNotify(`Informe ${saved.number} guardado en SQLite.`);
  };

  const handleDeleteReport = async (r: TechnicalReport) => {
    try {
      await api.deleteReport(r.id);
      await onReportsChanged();
      if (draft.id === r.id) {
        const { number } = await api.getNextReportNumber();
        setDraft(makeBlankReport(number));
        setClientQuery('');
      }
      onNotify(`Informe ${r.number} eliminado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error eliminando informe.', 'error');
    }
  };

  const handleEvidenceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    let reportId = draft.id;
    let reportNumber = draft.number;
    if (!reportId) {
      const saved = await persistDraft();
      if (!saved) return;
      reportId = saved.id;
      reportNumber = saved.number;
    }

    setUploading(true);
    try {
      const uploadedItems: ReportEvidence[] = [];
      for (const file of files) {
        const thumb = file.type.startsWith('video/')
          ? await extractVideoThumbnail(file)
          : null;
        const item = await api.uploadEvidence(reportId, file, '', thumb);
        uploadedItems.push(item);
      }
      setDraft((prev) => ({
        ...prev,
        evidence: [...prev.evidence, ...uploadedItems],
      }));
      await onReportsChanged();
      onNotify(
        `${uploadedItems.length} archivo${uploadedItems.length === 1 ? '' : 's'} guardado${
          uploadedItems.length === 1 ? '' : 's'
        } en carpeta evidencias/${reportNumber}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error subiendo evidencia.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveCaption = async (ev: ReportEvidence, caption: string) => {
    if (!draft.id) return;
    try {
      const updated = await api.updateEvidenceCaption(draft.id, ev.id, caption);
      setDraft((prev) => ({
        ...prev,
        evidence: prev.evidence.map((item) => (item.id === ev.id ? updated : item)),
      }));
    } catch {
      // Keep UI responsive
    }
  };

  const handleDeleteEvidence = async (ev: ReportEvidence) => {
    if (!draft.id) return;
    try {
      await api.deleteEvidence(draft.id, ev.id);
      setDraft((prev) => ({
        ...prev,
        evidence: prev.evidence.filter((item) => item.id !== ev.id),
      }));
      await onReportsChanged();
      onNotify('Archivo eliminado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error eliminando archivo.', 'error');
    }
  };

  const handleExportPdf = async () => {
    const saved = await persistDraft();
    if (!saved) return;
    setExporting('pdf');
    try {
      await api.exportReportPdf(saved.id, saved.number);
      onNotify(`PDF vectorial ${saved.number} descargado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error exportando PDF.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleExportZip = async () => {
    const saved = await persistDraft();
    if (!saved) return;
    setExporting('zip');
    try {
      await api.exportReportZip(saved.id, saved.number);
      onNotify(`Paquete ZIP ${saved.number}_completo.zip descargado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error exportando ZIP.', 'error');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* LEFT SIDEBAR: Report List */}
      <aside className="lg:col-span-4 xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Informes ({reports.length})</h2>
          <button
            type="button"
            onClick={handleNewReport}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63DC] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1854BE] cursor-pointer whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            Nuevo
          </button>
        </div>

        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Buscar informe"
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
            placeholder="Buscar número o patente..."
            className="field-input pl-9 text-xs"
          />
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
          {filteredReports.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              Sin informes guardados aún. Crea el primero con el botón Nuevo.
            </p>
          ) : (
            filteredReports.map((r) => {
              const active = draft.id === r.id;
              return (
                <div
                  key={r.id}
                  className={`py-3 px-2.5 rounded-lg transition-colors ${
                    active ? 'bg-blue-50/80 dark:bg-blue-500/15' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(reportToDraft(r));
                      setClientQuery(r.clientName);
                    }}
                    className="w-full text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{r.number}</span>
                      <span>{r.issueDate}</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                      {r.clientName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {r.vehicleLabel || 'Sin vehículo'}
                      {r.plate ? ` · ${r.plate}` : ''}
                      {r.evidence.length > 0 ? ` · ${r.evidence.length} adj.` : ''}
                    </div>
                  </button>
                  <div className="flex justify-end mt-1">
                    <button
                      type="button"
                      aria-label={`Eliminar informe ${r.number}`}
                      onClick={() => handleDeleteReport(r)}
                      className="text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* MAIN EDITOR */}
      <div className="lg:col-span-8 xl:col-span-9 space-y-5">
        {/* Actions Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3.5">
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 mr-2">
              {draft.number || '—'}
            </span>
            <span>
              Evidencia local en{' '}
              <span className="font-mono text-slate-700 dark:text-slate-300">
                evidencias/{draft.number || 'nuevo'}
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Save className="h-4 w-4 text-[#1D63DC] dark:text-blue-400" />
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exporting !== null}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63DC] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1854BE] cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              {exporting === 'pdf' ? 'Generando...' : 'Exportar PDF'}
            </button>
            {hasVideos ? (
              <button
                type="button"
                onClick={handleExportZip}
                disabled={exporting !== null}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-sm font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <FileArchive className="h-4 w-4" />
                {exporting === 'zip' ? 'Empaquetando...' : 'Exportar ZIP (PDF + Videos)'}
              </button>
            ) : null}
          </div>
        </div>

        {/* Section 1: Metadata, Client & Vehicle */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
            Datos del Informe
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="rep-title" className="field-label">
                Título del Informe
              </label>
              <input
                id="rep-title"
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor="rep-date" className="field-label">
                Fecha
              </label>
              <input
                id="rep-date"
                type="date"
                value={draft.issueDate}
                onChange={(e) => setDraft({ ...draft, issueDate: e.target.value })}
                className="field-input tabular-nums"
              />
            </div>

            {/* Client search */}
            <div className="relative">
              <label htmlFor="rep-client-search" className="field-label">
                Buscar Cliente Existente
              </label>
              <input
                id="rep-client-search"
                type="text"
                value={clientQuery}
                onFocus={() => setClientMenuOpen(true)}
                onBlur={() => setTimeout(() => setClientMenuOpen(false), 160)}
                onChange={(e) => {
                  setClientQuery(e.target.value);
                  setClientMenuOpen(true);
                }}
                placeholder="Nombre o patente..."
                className="field-input"
              />
              {clientMenuOpen && filteredClients.length > 0 ? (
                <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-48 overflow-y-auto">
                  {filteredClients.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectClient(c);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 last:border-b-0 cursor-pointer"
                    >
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {c.vehicles.map((v) => `${v.brandModel} (${v.plate})`).join(' · ')}
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div>
              <label htmlFor="rep-client-name" className="field-label">
                Nombre del Cliente *
              </label>
              <input
                id="rep-client-name"
                type="text"
                value={draft.clientName}
                onChange={(e) => setDraft({ ...draft, clientName: e.target.value })}
                className="field-input"
              />
            </div>

            <div>
              <label htmlFor="rep-budget-link" className="field-label">
                Vincular a Presupuesto (opcional)
              </label>
              <select
                id="rep-budget-link"
                value={draft.budgetId ?? ''}
                onChange={(e) => handleLinkBudget(e.target.value)}
                className="field-input"
              >
                <option value="">-- Ninguno --</option>
                {budgets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.number} — {b.clientName}
                  </option>
                ))}
              </select>
            </div>

            {selectedClient && selectedClient.vehicles.length > 0 ? (
              <div>
                <label htmlFor="rep-vehicle-sel" className="field-label">
                  Vehículo del Cliente
                </label>
                <select
                  id="rep-vehicle-sel"
                  value={draft.vehicleId ?? ''}
                  onChange={(e) => {
                    const v = selectedClient.vehicles.find((x) => x.id === e.target.value);
                    if (v) {
                      setDraft((prev) => ({
                        ...prev,
                        vehicleId: v.id,
                        vehicleLabel: v.brandModel,
                        plate: v.plate,
                        mileage: v.mileage !== null ? String(v.mileage) : prev.mileage,
                      }));
                    }
                  }}
                  className="field-input"
                >
                  <option value="">-- Elegir vehículo --</option>
                  {selectedClient.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.brandModel} ({v.plate})
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div>
              <label htmlFor="rep-vehicle-label" className="field-label">
                Vehículo (Marca / Modelo)
              </label>
              <input
                id="rep-vehicle-label"
                type="text"
                value={draft.vehicleLabel}
                onChange={(e) => setDraft({ ...draft, vehicleLabel: e.target.value })}
                className="field-input"
              />
            </div>

            <div>
              <label htmlFor="rep-plate" className="field-label">
                Patente (libre)
              </label>
              <input
                id="rep-plate"
                type="text"
                value={draft.plate}
                onChange={(e) => setDraft({ ...draft, plate: e.target.value })}
                className="field-input font-mono"
              />
            </div>

            <div>
              <label htmlFor="rep-mileage" className="field-label">
                Kilometraje
              </label>
              <input
                id="rep-mileage"
                type="number"
                min={0}
                value={draft.mileage}
                onChange={(e) => setDraft({ ...draft, mileage: e.target.value })}
                placeholder="Ej: 84500"
                className="field-input font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <ToggleSwitch
              id="rep-driver-toggle"
              checked={draft.hasDriver}
              onChange={(checked) => setDraft({ ...draft, hasDriver: checked })}
              label="Conductor / Quien entrega"
              description={
                draft.hasDriver
                  ? 'Se incluirá en el PDF: Entregado por: [Nombre] — [Teléfono].'
                  : 'Apagado por defecto: es el mismo dueño.'
              }
            />
            {draft.hasDriver ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="rep-driver-name" className="field-label">
                    Nombre
                  </label>
                  <input
                    id="rep-driver-name"
                    type="text"
                    value={draft.driverName}
                    onChange={(e) => setDraft({ ...draft, driverName: e.target.value })}
                    className="field-input"
                  />
                </div>
                <div>
                  <label htmlFor="rep-driver-phone" className="field-label">
                    Teléfono
                  </label>
                  <input
                    id="rep-driver-phone"
                    type="text"
                    value={draft.driverPhone}
                    onChange={(e) => setDraft({ ...draft, driverPhone: e.target.value })}
                    className="field-input"
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="pt-2">
            <label htmlFor="rep-summary" className="field-label">
              Resumen / Diagnóstico Inicial
            </label>
            <textarea
              id="rep-summary"
              rows={2}
              value={draft.summary}
              onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
              placeholder="Síntomas reportados por el cliente o contexto de la inspección..."
              className="field-input resize-y"
            />
          </div>
        </section>

        {/* Section 2: Trabajos realizados */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Trabajos realizados</h3>
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  works: [...draft.works, { id: `w-${crypto.randomUUID()}`, description: '' }],
                })
              }
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D63DC] dark:text-blue-400 hover:underline cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Añadir trabajo
            </button>
          </div>

          {draft.works.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">Agrega los trabajos o mantenciones efectuadas.</p>
          ) : (
            <div className="space-y-2.5">
              {draft.works.map((w, idx) => (
                <div key={w.id} className="flex items-center gap-2.5">
                  <span className="text-xs font-mono text-slate-400 dark:text-slate-500 w-5 text-right shrink-0">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    aria-label={`Trabajo realizado ${idx + 1}`}
                    value={w.description}
                    onChange={(e) => {
                      const next = [...draft.works];
                      next[idx] = { ...w, description: e.target.value };
                      setDraft({ ...draft, works: next });
                    }}
                    placeholder="Descripción del trabajo ejecutado..."
                    className="field-input"
                  />
                  <button
                    type="button"
                    aria-label={`Eliminar trabajo ${idx + 1}`}
                    onClick={() =>
                      setDraft({ ...draft, works: draft.works.filter((x) => x.id !== w.id) })
                    }
                    className="p-2.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 3: Hallazgos */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Hallazgos / Detalles encontrados
            </h3>
            <button
              type="button"
              onClick={() =>
                setDraft({
                  ...draft,
                  findings: [
                    ...draft.findings,
                    {
                      id: `f-${crypto.randomUUID()}`,
                      severity: 'warning',
                      location: '',
                      note: '',
                    },
                  ],
                })
              }
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D63DC] dark:text-blue-400 hover:underline cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Añadir hallazgo
            </button>
          </div>

          {draft.findings.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Registra fugas, desgastes u observaciones por severidad y ubicación.
            </p>
          ) : (
            <div className="space-y-3">
              {draft.findings.map((f, idx) => (
                <div
                  key={f.id}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/80 rounded-lg p-3"
                >
                  <div className="sm:col-span-3">
                    <label className="field-label">Severidad</label>
                    <select
                      value={f.severity}
                      onChange={(e) => {
                        const next = [...draft.findings];
                        next[idx] = { ...f, severity: e.target.value as FindingSeverity };
                        setDraft({ ...draft, findings: next });
                      }}
                      className={`field-input font-semibold ${SEVERITY_META[f.severity].colorClass}`}
                    >
                      <option value="info">Informativo</option>
                      <option value="warning">Atención</option>
                      <option value="critical">Crítico</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="field-label">Ubicación</label>
                    <input
                      type="text"
                      value={f.location}
                      onChange={(e) => {
                        const next = [...draft.findings];
                        next[idx] = { ...f, location: e.target.value };
                        setDraft({ ...draft, findings: next });
                      }}
                      placeholder="Ej: Freno delantero izq."
                      className="field-input"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="field-label">Nota</label>
                    <input
                      type="text"
                      value={f.note}
                      onChange={(e) => {
                        const next = [...draft.findings];
                        next[idx] = { ...f, note: e.target.value };
                        setDraft({ ...draft, findings: next });
                      }}
                      placeholder="Detalle observado..."
                      className="field-input"
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      aria-label={`Eliminar hallazgo ${idx + 1}`}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          findings: draft.findings.filter((x) => x.id !== f.id),
                        })
                      }
                      className="h-[38px] w-[38px] inline-flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2">
            <label htmlFor="rep-recommendations" className="field-label">
              Recomendaciones
            </label>
            <textarea
              id="rep-recommendations"
              rows={2}
              value={draft.recommendations}
              onChange={(e) => setDraft({ ...draft, recommendations: e.target.value })}
              placeholder="Próximo servicio recomendado, repuestos sugeridos..."
              className="field-input resize-y"
            />
          </div>
        </section>

        {/* Section 4: Evidencia (fotos y videos) */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Evidencia (fotos y videos)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Los archivos se guardan en disco local ({settings.evidenceDir ? 'data/evidencias/' : 'carpeta del informe'}) para mantener liviano el .db.
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,video/mp4,video/quicktime,video/webm"
                className="hidden"
                onChange={handleEvidenceUpload}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <ImagePlus className="h-4 w-4 text-[#1D63DC] dark:text-blue-400" />
                {uploading ? 'Subiendo...' : 'Adjuntar Fotos / Videos'}
              </button>
            </div>
          </div>

          {draft.evidence.length === 0 ? (
            <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl py-10 px-6 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Aún no hay fotos ni videos en este informe.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Las fotos se incrustan en el PDF vectorial; los videos generan una miniatura automática en el PDF y se incluyen originales en el ZIP.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {draft.evidence.map((ev) => (
                <div
                  key={ev.id}
                  className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50/60 dark:bg-slate-800/60 flex flex-col"
                >
                  <div className="relative h-40 bg-slate-900/5 dark:bg-slate-950/70 flex items-center justify-center overflow-hidden">
                    {ev.mediaType === 'image' ? (
                      <img
                        src={ev.fileUrl}
                        alt={ev.caption || ev.fileName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : ev.thumbUrl ? (
                      <>
                        <img
                          src={ev.thumbUrl}
                          alt={`Miniatura ${ev.fileName}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-slate-900/25 flex items-center justify-center">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900/80 px-3 py-1 text-xs font-semibold text-white">
                            <Film className="h-3.5 w-3.5" />
                            Video
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-slate-500 dark:text-slate-400">
                        <Film className="h-7 w-7" />
                        <span className="text-xs font-medium">Video adjunto</span>
                      </div>
                    )}
                  </div>

                  <div className="p-3 space-y-2 flex-1 flex flex-col">
                    <input
                      type="text"
                      defaultValue={ev.caption}
                      onBlur={(e) => handleSaveCaption(ev, e.target.value)}
                      placeholder="Pie de foto o descripción..."
                      aria-label={`Descripción de ${ev.fileName}`}
                      className="field-input text-xs py-1.5"
                    />
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-auto">
                      <span className="truncate">
                        {ev.fileName} · {formatFileSize(ev.sizeBytes)}
                      </span>
                      <button
                        type="button"
                        aria-label={`Eliminar evidencia ${ev.fileName}`}
                        onClick={() => handleDeleteEvidence(ev)}
                        className="text-red-600 dark:text-red-400 hover:underline shrink-0 cursor-pointer"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
