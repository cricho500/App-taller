import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FilePlus2,
  History,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Budget,
  BudgetLaborItem,
  BudgetPartItem,
  CatalogItem,
  Client,
  WorkshopSettings,
} from '../shared/types';
import {
  formatCLP,
  normalizeSearchText,
  todayIsoDate,
} from '../shared/calculations';
import { api } from '../lib/api';
import { PdfPreviewSheet } from './PdfPreviewSheet';
import { ToggleSwitch } from './ui/ToggleSwitch';

interface PresupuestoTabProps {
  settings: WorkshopSettings;
  clients: Client[];
  catalog: CatalogItem[];
  budgets: Budget[];
  onBudgetsChanged: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface BudgetDraft {
  id: string | null;
  number: string;
  title: string;
  issueDate: string;
  validityDays: number;
  status: Budget['status'];
  clientId: string | null;
  clientName: string;
  clientRut: string;
  clientAddress: string;
  clientPhone: string;
  clientEmail: string;
  vehicleId: string | null;
  vehicleLabel: string;
  plate: string;
  hasDriver: boolean;
  driverName: string;
  driverPhone: string;
  suppliesEnabled: boolean;
  suppliesFeeNet: number;
  parts: BudgetPartItem[];
  labor: BudgetLaborItem[];
  laborDiscountPercent: number;
  applyIva: boolean;
  ivaRate: number;
  comments: string;
  footerText: string;
}

function makeBlankDraft(settings: WorkshopSettings, nextNumber: string): BudgetDraft {
  return {
    id: null,
    number: nextNumber,
    title: 'PRESUPUESTO',
    issueDate: todayIsoDate(),
    validityDays: settings.defaultValidityDays || 30,
    status: 'draft',
    clientId: null,
    clientName: '',
    clientRut: '',
    clientAddress: '',
    clientPhone: '',
    clientEmail: '',
    vehicleId: null,
    vehicleLabel: '',
    plate: '',
    hasDriver: false,
    driverName: '',
    driverPhone: '',
    suppliesEnabled: true, // ON by default per business rule
    suppliesFeeNet: settings.defaultSuppliesNet,
    parts: [],
    labor: [],
    laborDiscountPercent: 0,
    applyIva: true,
    ivaRate: settings.defaultIvaRate,
    comments: '',
    footerText: settings.defaultFooterText,
  };
}

function budgetToDraft(b: Budget): BudgetDraft {
  return {
    id: b.id,
    number: b.number,
    title: b.title,
    issueDate: b.issueDate,
    validityDays: b.validityDays,
    status: b.status,
    clientId: b.clientId,
    clientName: b.clientName,
    clientRut: b.clientRut,
    clientAddress: b.clientAddress,
    clientPhone: b.clientPhone,
    clientEmail: b.clientEmail,
    vehicleId: b.vehicleId,
    vehicleLabel: b.vehicleLabel,
    plate: b.plate,
    hasDriver: b.hasDriver,
    driverName: b.driverName,
    driverPhone: b.driverPhone,
    suppliesEnabled: b.suppliesEnabled,
    suppliesFeeNet: b.suppliesFeeNet,
    parts: b.parts.map((p) => ({ ...p })),
    labor: b.labor.map((l) => ({ ...l })),
    laborDiscountPercent: b.laborDiscountPercent,
    applyIva: b.applyIva,
    ivaRate: b.ivaRate,
    comments: b.comments,
    footerText: b.footerText,
  };
}

export function PresupuestoTab({
  settings,
  clients,
  catalog,
  budgets,
  onBudgetsChanged,
  onNotify,
}: PresupuestoTabProps) {
  const [draft, setDraft] = useState<BudgetDraft>(() =>
    makeBlankDraft(settings, '')
  );
  const [clientQuery, setClientQuery] = useState('');
  const [clientMenuOpen, setClientMenuOpen] = useState(false);
  const [partSearch, setPartSearch] = useState('');
  const [partMenuOpen, setPartMenuOpen] = useState(false);
  const [laborSearch, setLaborSearch] = useState('');
  const [laborMenuOpen, setLaborMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const initializedRef = useRef(false);

  // Initialize with next correlative number once mounted
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    api
      .getNextBudgetNumber()
      .then(({ number }) => {
        setDraft((prev) => ({
          ...prev,
          number: prev.number || number,
          suppliesFeeNet: settings.defaultSuppliesNet,
          ivaRate: settings.defaultIvaRate,
          footerText: settings.defaultFooterText,
          validityDays: settings.defaultValidityDays,
        }));
      })
      .catch(() => {
        // Fallback silently if offline
      });
  }, [settings]);

  // Keep suppliesFeeNet in sync ONLY on brand-new unsaved budgets when user updates Config
  useEffect(() => {
    if (!draft.id) {
      setDraft((prev) => ({
        ...prev,
        suppliesFeeNet: settings.defaultSuppliesNet,
        ivaRate: settings.defaultIvaRate,
      }));
    }
  }, [settings.defaultSuppliesNet, settings.defaultIvaRate, draft.id]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === draft.clientId) ?? null,
    [clients, draft.clientId]
  );

  const filteredClients = useMemo(() => {
    const q = normalizeSearchText(clientQuery);
    if (!q) return clients.slice(0, 8);
    return clients.filter((c) => {
      if (normalizeSearchText(c.name).includes(q)) return true;
      if (normalizeSearchText(c.rut).includes(q)) return true;
      return c.vehicles.some(
        (v) =>
          normalizeSearchText(v.brandModel).includes(q) ||
          normalizeSearchText(v.plate).includes(q)
      );
    });
  }, [clients, clientQuery]);

  const catalogParts = useMemo(
    () => catalog.filter((item) => item.type === 'part'),
    [catalog]
  );
  const catalogLabor = useMemo(
    () => catalog.filter((item) => item.type === 'labor'),
    [catalog]
  );

  const filteredCatalogParts = useMemo(() => {
    const q = normalizeSearchText(partSearch);
    if (!q) return catalogParts;
    return catalogParts.filter(
      (i) =>
        normalizeSearchText(i.description).includes(q) ||
        normalizeSearchText(i.sku).includes(q)
    );
  }, [catalogParts, partSearch]);

  const filteredCatalogLabor = useMemo(() => {
    const q = normalizeSearchText(laborSearch);
    if (!q) return catalogLabor;
    return catalogLabor.filter(
      (i) =>
        normalizeSearchText(i.description).includes(q) ||
        normalizeSearchText(i.sku).includes(q)
    );
  }, [catalogLabor, laborSearch]);

  const filteredHistory = useMemo(() => {
    const q = normalizeSearchText(historySearch);
    if (!q) return budgets;
    return budgets.filter(
      (b) =>
        normalizeSearchText(b.number).includes(q) ||
        normalizeSearchText(b.clientName).includes(q) ||
        normalizeSearchText(b.plate).includes(q) ||
        normalizeSearchText(b.vehicleLabel).includes(q)
    );
  }, [budgets, historySearch]);

  const handleSelectClient = (client: Client) => {
    const firstVehicle = client.vehicles[0] ?? null;
    setDraft((prev) => ({
      ...prev,
      clientId: client.id,
      clientName: client.name,
      clientRut: client.rut,
      clientAddress: client.address,
      clientPhone: client.phone,
      clientEmail: client.email,
      vehicleId: firstVehicle ? firstVehicle.id : null,
      vehicleLabel: firstVehicle ? firstVehicle.brandModel : '',
      plate: firstVehicle ? firstVehicle.plate : '',
    }));
    setClientQuery(client.name);
    setClientMenuOpen(false);
  };

  const handleSelectVehicle = (vehicleId: string) => {
    if (!selectedClient) return;
    const v = selectedClient.vehicles.find((item) => item.id === vehicleId);
    if (!v) return;
    setDraft((prev) => ({
      ...prev,
      vehicleId: v.id,
      vehicleLabel: v.brandModel,
      plate: v.plate,
    }));
  };

  const handleAddPartFromCatalog = (item: CatalogItem) => {
    setDraft((prev) => ({
      ...prev,
      parts: [
        ...prev.parts,
        {
          id: `p-${crypto.randomUUID()}`,
          catalogItemId: item.id,
          description: item.description,
          quantity: 1,
          unitPriceNet: item.netPrice,
        },
      ],
    }));
    setPartSearch('');
    setPartMenuOpen(false);
  };

  const handleAddManualPart = () => {
    setDraft((prev) => ({
      ...prev,
      parts: [
        ...prev.parts,
        {
          id: `p-${crypto.randomUUID()}`,
          catalogItemId: null,
          description: '',
          quantity: 1,
          unitPriceNet: 0,
        },
      ],
    }));
  };

  const handleAddLaborFromCatalog = (item: CatalogItem) => {
    setDraft((prev) => ({
      ...prev,
      labor: [
        ...prev.labor,
        {
          id: `l-${crypto.randomUUID()}`,
          catalogItemId: item.id,
          description: item.description,
          costNet: item.netPrice,
        },
      ],
    }));
    setLaborSearch('');
    setLaborMenuOpen(false);
  };

  const handleAddManualLabor = () => {
    setDraft((prev) => ({
      ...prev,
      labor: [
        ...prev.labor,
        {
          id: `l-${crypto.randomUUID()}`,
          catalogItemId: null,
          description: '',
          costNet: 0,
        },
      ],
    }));
  };

  const handleNewBudget = async () => {
    try {
      const { number } = await api.getNextBudgetNumber();
      setDraft(makeBlankDraft(settings, number));
      setClientQuery('');
      onNotify(`Nuevo presupuesto ${number} listo.`);
    } catch {
      setDraft(makeBlankDraft(settings, ''));
      setClientQuery('');
    }
  };

  const handleDuplicateCurrent = async () => {
    try {
      const { number } = await api.getNextBudgetNumber();
      setDraft((prev) => ({
        ...prev,
        id: null,
        number,
        issueDate: todayIsoDate(),
        status: 'draft',
        suppliesFeeNet: prev.suppliesFeeNet,
        parts: prev.parts.map((p) => ({ ...p, id: `p-${crypto.randomUUID()}` })),
        labor: prev.labor.map((l) => ({ ...l, id: `l-${crypto.randomUUID()}` })),
      }));
      onNotify(`Copia creada con correlativo ${number}. Recuerda guardar.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo duplicar.', 'error');
    }
  };

  const handleSave = async () => {
    if (!draft.clientName.trim()) {
      onNotify('Ingresa al menos el nombre del cliente para guardar.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...draft,
        id: draft.id ?? undefined,
        parts: draft.parts.filter((p) => p.description.trim() || p.unitPriceNet > 0),
        labor: draft.labor.filter((l) => l.description.trim() || l.costNet > 0),
      };
      const saved = draft.id
        ? await api.updateBudget(draft.id, payload)
        : await api.createBudget(payload);
      setDraft(budgetToDraft(saved));
      await onBudgetsChanged();
      onNotify(`Presupuesto ${saved.number} guardado en SQLite.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al guardar.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportPdf = async () => {
    if (!draft.clientName.trim()) {
      onNotify('Ingresa al menos el nombre del cliente para exportar PDF.', 'error');
      return;
    }
    setExporting(true);
    try {
      await api.exportBudgetPdfPreview(
        {
          ...draft,
          id: draft.id ?? undefined,
          parts: draft.parts.filter((p) => p.description.trim() || p.unitPriceNet > 0),
          labor: draft.labor.filter((l) => l.description.trim() || l.costNet > 0),
        },
        `${draft.number || 'presupuesto'}.pdf`
      );
      onNotify(`PDF vectorial ${draft.number || ''} descargado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al exportar PDF.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleOpenBudget = (b: Budget) => {
    setDraft(budgetToDraft(b));
    setClientQuery(b.clientName);
    setHistoryOpen(false);
    onNotify(`Abierto ${b.number}.`);
  };

  const handleDuplicateFromHistory = async (b: Budget) => {
    try {
      const { number } = await api.getNextBudgetNumber();
      setDraft({
        ...budgetToDraft(b),
        id: null,
        number,
        issueDate: todayIsoDate(),
        status: 'draft',
        parts: b.parts.map((p) => ({ ...p, id: `p-${crypto.randomUUID()}` })),
        labor: b.labor.map((l) => ({ ...l, id: `l-${crypto.randomUUID()}` })),
      });
      setClientQuery(b.clientName);
      setHistoryOpen(false);
      onNotify(`Duplicado desde ${b.number} hacia ${number}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al duplicar.', 'error');
    }
  };

  const handleDeleteFromHistory = async (b: Budget) => {
    try {
      await api.deleteBudget(b.id);
      if (draft.id === b.id) {
        const { number } = await api.getNextBudgetNumber();
        setDraft(makeBlankDraft(settings, number));
        setClientQuery('');
      }
      await onBudgetsChanged();
      onNotify(`Presupuesto ${b.number} eliminado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo eliminar.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Workspace Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleNewBudget}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FilePlus2 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            Nuevo Presupuesto
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Save className="h-4 w-4 text-[#1D63DC] dark:text-blue-400" />
            {saving ? 'Guardando...' : draft.id ? 'Actualizar' : 'Guardar'}
          </button>
          {draft.id ? (
            <button
              type="button"
              onClick={handleDuplicateCurrent}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Copy className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              Duplicar
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <History className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            Historial ({budgets.length})
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span className="font-mono font-medium text-slate-700 dark:text-slate-200">{draft.number || '—'}</span>
          <span aria-hidden="true">·</span>
          <span>{draft.id ? 'Guardado en SQLite' : 'Borrador nuevo'}</span>
        </div>
      </div>

      {/* 2-Column Main Split: Form Left / Live Preview Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: FORM */}
        <div className="xl:col-span-6 space-y-5">
          {/* Card 1: Datos del Cliente */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
              Datos del Cliente
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Autocomplete Client Search */}
              <div className="relative">
                <label htmlFor="budget-client-search" className="field-label">
                  Buscar Cliente Existente
                </label>
                <div className="relative">
                  <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="budget-client-search"
                    type="text"
                    value={clientQuery}
                    onFocus={() => setClientMenuOpen(true)}
                    onBlur={() => setTimeout(() => setClientMenuOpen(false), 160)}
                    onChange={(e) => {
                      setClientQuery(e.target.value);
                      setClientMenuOpen(true);
                    }}
                    placeholder="Nombre, patente o vehículo..."
                    className="field-input pl-9"
                  />
                </div>
                {clientMenuOpen && filteredClients.length > 0 ? (
                  <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-56 overflow-y-auto">
                    {filteredClients.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectClient(c);
                        }}
                        className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 last:border-b-0 cursor-pointer"
                      >
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {c.vehicles.length > 0
                            ? c.vehicles
                                .map((v) => `${v.brandModel}${v.plate ? ` (${v.plate})` : ''}`)
                                .join(' · ')
                            : c.phone || c.email || 'Sin vehículos registrados'}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Vehicle selector if selected client has vehicles */}
              {selectedClient && selectedClient.vehicles.length > 0 ? (
                <div>
                  <label htmlFor="budget-vehicle-select" className="field-label">
                    Seleccionar Vehículo
                  </label>
                  <select
                    id="budget-vehicle-select"
                    value={draft.vehicleId ?? ''}
                    onChange={(e) => handleSelectVehicle(e.target.value)}
                    className="field-input"
                  >
                    <option value="">-- Elegir vehículo --</option>
                    {selectedClient.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.brandModel} {v.plate ? `(${v.plate})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label htmlFor="budget-client-rut" className="field-label">
                    RUT (opcional)
                  </label>
                  <input
                    id="budget-client-rut"
                    type="text"
                    value={draft.clientRut}
                    onChange={(e) => setDraft({ ...draft, clientRut: e.target.value })}
                    placeholder="Ej: 18.456.789-2"
                    className="field-input"
                  />
                </div>
              )}

              <div>
                <label htmlFor="budget-client-name" className="field-label">
                  Nombre del Cliente *
                </label>
                <input
                  id="budget-client-name"
                  type="text"
                  value={draft.clientName}
                  onChange={(e) => setDraft({ ...draft, clientName: e.target.value })}
                  placeholder="Ej: María González"
                  className="field-input"
                />
              </div>

              {selectedClient && selectedClient.vehicles.length > 0 ? (
                <div>
                  <label htmlFor="budget-client-rut-alt" className="field-label">
                    RUT (opcional)
                  </label>
                  <input
                    id="budget-client-rut-alt"
                    type="text"
                    value={draft.clientRut}
                    onChange={(e) => setDraft({ ...draft, clientRut: e.target.value })}
                    placeholder="Opcional"
                    className="field-input"
                  />
                </div>
              ) : null}

              <div>
                <label htmlFor="budget-vehicle-label" className="field-label">
                  Vehículo (Marca / Modelo)
                </label>
                <input
                  id="budget-vehicle-label"
                  type="text"
                  value={draft.vehicleLabel}
                  onChange={(e) => setDraft({ ...draft, vehicleLabel: e.target.value })}
                  placeholder="Ej: Subaru Forester 2.0"
                  className="field-input"
                />
              </div>

              <div>
                <label htmlFor="budget-plate" className="field-label">
                  Patente (formato libre)
                </label>
                <input
                  id="budget-plate"
                  type="text"
                  value={draft.plate}
                  onChange={(e) => setDraft({ ...draft, plate: e.target.value })}
                  placeholder="Ej: ABCD-12 / AB 123 CD"
                  className="field-input font-mono"
                />
              </div>

              <div>
                <label htmlFor="budget-client-address" className="field-label">
                  Dirección
                </label>
                <input
                  id="budget-client-address"
                  type="text"
                  value={draft.clientAddress}
                  onChange={(e) => setDraft({ ...draft, clientAddress: e.target.value })}
                  placeholder="Dirección opcional"
                  className="field-input"
                />
              </div>

              <div>
                <label htmlFor="budget-client-phone" className="field-label">
                  Teléfono
                </label>
                <input
                  id="budget-client-phone"
                  type="text"
                  value={draft.clientPhone}
                  onChange={(e) => setDraft({ ...draft, clientPhone: e.target.value })}
                  placeholder="+56 9..."
                  className="field-input"
                />
              </div>

              <div>
                <label htmlFor="budget-client-email" className="field-label">
                  Email
                </label>
                <input
                  id="budget-client-email"
                  type="email"
                  value={draft.clientEmail}
                  onChange={(e) => setDraft({ ...draft, clientEmail: e.target.value })}
                  placeholder="cliente@correo.cl"
                  className="field-input"
                />
              </div>
            </div>

            {/* Conductor / Quien entrega switch */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <ToggleSwitch
                id="budget-driver-toggle"
                checked={draft.hasDriver}
                onChange={(checked) => setDraft({ ...draft, hasDriver: checked })}
                label="Conductor / Quien entrega"
                description={
                  draft.hasDriver
                    ? 'Se incluirá en el PDF: Entregado por: [Nombre] — [Teléfono].'
                    : 'Apagado por defecto: se asume que entrega el mismo dueño.'
                }
              />
              {draft.hasDriver ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label htmlFor="budget-driver-name" className="field-label">
                      Nombre
                    </label>
                    <input
                      id="budget-driver-name"
                      type="text"
                      value={draft.driverName}
                      onChange={(e) => setDraft({ ...draft, driverName: e.target.value })}
                      placeholder="Nombre de quien entrega"
                      className="field-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="budget-driver-phone" className="field-label">
                      Teléfono
                    </label>
                    <input
                      id="budget-driver-phone"
                      type="text"
                      value={draft.driverPhone}
                      onChange={(e) => setDraft({ ...draft, driverPhone: e.target.value })}
                      placeholder="+56 9..."
                      className="field-input"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          {/* Card 2: Detalles del Presupuesto */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
              Detalles del Presupuesto
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="budget-title" className="field-label">
                  Título del Documento
                </label>
                <input
                  id="budget-title"
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="field-input"
                />
              </div>
              <div>
                <label htmlFor="budget-number" className="field-label">
                  Número de Presupuesto
                </label>
                <input
                  id="budget-number"
                  type="text"
                  value={draft.number}
                  onChange={(e) => setDraft({ ...draft, number: e.target.value })}
                  className="field-input font-mono"
                />
              </div>
              <div>
                <label htmlFor="budget-date" className="field-label">
                  Fecha
                </label>
                <input
                  id="budget-date"
                  type="date"
                  value={draft.issueDate}
                  onChange={(e) => setDraft({ ...draft, issueDate: e.target.value })}
                  className="field-input tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="budget-validity" className="field-label">
                  Validez (días)
                </label>
                <input
                  id="budget-validity"
                  type="number"
                  min={1}
                  max={365}
                  value={draft.validityDays}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      validityDays: Math.max(1, parseInt(e.target.value || '30', 10)),
                    })
                  }
                  className="field-input tabular-nums font-mono"
                />
              </div>
              <div>
                <label htmlFor="budget-status" className="field-label">
                  Estado
                </label>
                <select
                  id="budget-status"
                  value={draft.status}
                  onChange={(e) =>
                    setDraft({ ...draft, status: e.target.value as Budget['status'] })
                  }
                  className="field-input"
                >
                  <option value="draft">Borrador</option>
                  <option value="sent">Enviado</option>
                  <option value="approved">Aprobado</option>
                  <option value="rejected">Rechazado</option>
                </select>
              </div>
            </div>
          </section>

          {/* Card 3: Repuestos e Insumos */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
              Repuestos e Insumos
            </h2>

            {/* Base Supplies Toggle (ON by default) */}
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg p-3.5">
              <ToggleSwitch
                id="budget-supplies-toggle"
                checked={draft.suppliesEnabled}
                onChange={(checked) => setDraft({ ...draft, suppliesEnabled: checked })}
                label={`Insumos generales (${formatCLP(draft.suppliesFeeNet)} neto)`}
                description="Activado por defecto. Se suma al neto antes del IVA y no recibe descuento de mano de obra."
              />
            </div>

            {/* Part items list */}
            {draft.parts.length > 0 ? (
              <div className="space-y-2.5">
                {draft.parts.map((part, idx) => (
                  <div
                    key={part.id}
                    className="grid grid-cols-12 gap-2.5 items-end bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/80 rounded-lg p-3"
                  >
                    <div className="col-span-12 sm:col-span-6">
                      <label htmlFor={`part-desc-${part.id}`} className="field-label">
                        Descripción
                      </label>
                      <input
                        id={`part-desc-${part.id}`}
                        type="text"
                        value={part.description}
                        onChange={(e) => {
                          const next = [...draft.parts];
                          next[idx] = { ...part, description: e.target.value };
                          setDraft({ ...draft, parts: next });
                        }}
                        placeholder="Ej: Filtro de aceite"
                        className="field-input"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label htmlFor={`part-qty-${part.id}`} className="field-label">
                        Cant.
                      </label>
                      <input
                        id={`part-qty-${part.id}`}
                        type="number"
                        min={0}
                        step="0.5"
                        value={part.quantity}
                        onChange={(e) => {
                          const next = [...draft.parts];
                          next[idx] = {
                            ...part,
                            quantity: Math.max(0, Number(e.target.value)),
                          };
                          setDraft({ ...draft, parts: next });
                        }}
                        className="field-input font-mono tabular-nums"
                      />
                    </div>
                    <div className="col-span-6 sm:col-span-3">
                      <label htmlFor={`part-unit-${part.id}`} className="field-label">
                        P. unit. neto
                      </label>
                      <input
                        id={`part-unit-${part.id}`}
                        type="number"
                        min={0}
                        step="100"
                        value={part.unitPriceNet}
                        onChange={(e) => {
                          const next = [...draft.parts];
                          next[idx] = {
                            ...part,
                            unitPriceNet: Math.max(0, Number(e.target.value)),
                          };
                          setDraft({ ...draft, parts: next });
                        }}
                        className="field-input font-mono tabular-nums"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        aria-label={`Eliminar repuesto ${part.description || idx + 1}`}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            parts: draft.parts.filter((item) => item.id !== part.id),
                          })
                        }
                        className="h-[38px] w-[38px] inline-flex items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sin repuestos agregados aún. Agrega consumibles puntuales (limpiafrenos, WD-40, filtros) desde el catálogo o manualmente.
              </p>
            )}

            {/* Catalog autocomplete for parts */}
            <div className="relative">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Buscar repuesto en catálogo"
                  value={partSearch}
                  onFocus={() => setPartMenuOpen(true)}
                  onBlur={() => setTimeout(() => setPartMenuOpen(false), 160)}
                  onChange={(e) => {
                    setPartSearch(e.target.value);
                    setPartMenuOpen(true);
                  }}
                  placeholder="-- Añadir repuesto desde Catálogo --"
                  className="field-input pl-9"
                />
              </div>
              {partMenuOpen && filteredCatalogParts.length > 0 ? (
                <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-52 overflow-y-auto">
                  {filteredCatalogParts.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleAddPartFromCatalog(item);
                      }}
                      className="w-full flex items-center justify-between gap-4 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 last:border-b-0 cursor-pointer"
                    >
                      <span className="truncate text-slate-900 dark:text-slate-100">
                        {item.description}
                        {item.sku ? (
                          <span className="ml-2 text-xs font-mono text-slate-400 dark:text-slate-500">{item.sku}</span>
                        ) : null}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#1D63DC] dark:text-blue-400 tabular-nums shrink-0">
                        {formatCLP(item.netPrice)} neto
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={handleAddManualPart}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-[#1D63DC] dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Añadir Ítem Manual
            </button>
          </section>

          {/* Card 4: Mano de Obra */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
              Mano de Obra
            </h2>

            {draft.labor.length > 0 ? (
              <div className="space-y-2.5">
                {draft.labor.map((lab, idx) => (
                  <div
                    key={lab.id}
                    className="grid grid-cols-12 gap-2.5 items-end bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/80 rounded-lg p-3"
                  >
                    <div className="col-span-12 sm:col-span-8">
                      <label htmlFor={`lab-desc-${lab.id}`} className="field-label">
                        Descripción de Tarea
                      </label>
                      <input
                        id={`lab-desc-${lab.id}`}
                        type="text"
                        value={lab.description}
                        onChange={(e) => {
                          const next = [...draft.labor];
                          next[idx] = { ...lab, description: e.target.value };
                          setDraft({ ...draft, labor: next });
                        }}
                        placeholder="Ej: Cambio de aceite"
                        className="field-input"
                      />
                    </div>
                    <div className="col-span-10 sm:col-span-3">
                      <label htmlFor={`lab-cost-${lab.id}`} className="field-label">
                        Costo neto
                      </label>
                      <input
                        id={`lab-cost-${lab.id}`}
                        type="number"
                        min={0}
                        step="500"
                        value={lab.costNet}
                        onChange={(e) => {
                          const next = [...draft.labor];
                          next[idx] = {
                            ...lab,
                            costNet: Math.max(0, Number(e.target.value)),
                          };
                          setDraft({ ...draft, labor: next });
                        }}
                        className="field-input font-mono tabular-nums"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        aria-label={`Eliminar tarea ${lab.description || idx + 1}`}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            labor: draft.labor.filter((item) => item.id !== lab.id),
                          })
                        }
                        className="h-[38px] w-[38px] inline-flex items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sin tareas de mano de obra aún. Agrega desde el catálogo o manualmente.
              </p>
            )}

            <div className="relative">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Buscar mano de obra en catálogo"
                  value={laborSearch}
                  onFocus={() => setLaborMenuOpen(true)}
                  onBlur={() => setTimeout(() => setLaborMenuOpen(false), 160)}
                  onChange={(e) => {
                    setLaborSearch(e.target.value);
                    setLaborMenuOpen(true);
                  }}
                  placeholder="-- Añadir tarea desde Catálogo --"
                  className="field-input pl-9"
                />
              </div>
              {laborMenuOpen && filteredCatalogLabor.length > 0 ? (
                <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-52 overflow-y-auto">
                  {filteredCatalogLabor.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleAddLaborFromCatalog(item);
                      }}
                      className="w-full flex items-center justify-between gap-4 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 last:border-b-0 cursor-pointer"
                    >
                      <span className="truncate text-slate-900 dark:text-slate-100">{item.description}</span>
                      <span className="font-mono text-xs font-semibold text-[#1D63DC] dark:text-blue-400 tabular-nums shrink-0">
                        {formatCLP(item.netPrice)} neto
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={handleAddManualLabor}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-[#1D63DC] dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Añadir Ítem Manual
            </button>
          </section>

          {/* Card 5: Totales y Comentarios */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
              Totales y Comentarios
            </h2>

            <div className="max-w-xs">
              <label htmlFor="budget-labor-discount" className="field-label">
                Descuento a Mano de Obra (%)
              </label>
              <input
                id="budget-labor-discount"
                type="number"
                min={0}
                max={100}
                step="1"
                value={draft.laborDiscountPercent}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    laborDiscountPercent: Math.min(100, Math.max(0, Number(e.target.value))),
                  })
                }
                className="field-input font-mono tabular-nums"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Aplica exclusivamente a Mano de Obra (no afecta repuestos ni insumos).
              </p>
            </div>

            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={draft.applyIva}
                onChange={(e) => setDraft({ ...draft, applyIva: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-[#1D63DC] accent-[#1D63DC]"
              />
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Aplicar IVA ({draft.ivaRate}%)
              </span>
            </label>

            <div>
              <label htmlFor="budget-comments" className="field-label">
                Comentarios y Observaciones
              </label>
              <textarea
                id="budget-comments"
                rows={3}
                value={draft.comments}
                onChange={(e) => setDraft({ ...draft, comments: e.target.value })}
                placeholder="Hallazgos preliminares, plazos o condiciones..."
                className="field-input resize-y"
              />
            </div>

            <div>
              <label htmlFor="budget-footer" className="field-label">
                Texto de Pie de Página
              </label>
              <textarea
                id="budget-footer"
                rows={2}
                value={draft.footerText}
                onChange={(e) => setDraft({ ...draft, footerText: e.target.value })}
                className="field-input resize-y"
              />
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: LIVE PREVIEW */}
        <div className="xl:col-span-6 xl:sticky xl:top-20 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">Vista Previa</h2>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exporting}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D63DC] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1854BE] transition-colors shadow-sm whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Generando PDF...' : 'Exportar a PDF'}
            </button>
          </div>

          <PdfPreviewSheet
            settings={settings}
            title={draft.title}
            number={draft.number}
            issueDate={draft.issueDate}
            validityDays={draft.validityDays}
            clientName={draft.clientName}
            clientRut={draft.clientRut}
            clientAddress={draft.clientAddress}
            clientPhone={draft.clientPhone}
            clientEmail={draft.clientEmail}
            vehicleLabel={draft.vehicleLabel}
            plate={draft.plate}
            hasDriver={draft.hasDriver}
            driverName={draft.driverName}
            driverPhone={draft.driverPhone}
            suppliesEnabled={draft.suppliesEnabled}
            suppliesFeeNet={draft.suppliesFeeNet}
            parts={draft.parts}
            labor={draft.labor}
            laborDiscountPercent={draft.laborDiscountPercent}
            applyIva={draft.applyIva}
            ivaRate={draft.ivaRate}
            comments={draft.comments}
            footerText={draft.footerText}
          />
        </div>
      </div>

      {/* History Slide-Over Drawer */}
      {historyOpen ? (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-slate-900/30 dark:bg-black/60"
          role="dialog"
          aria-modal="true"
          aria-label="Historial de presupuestos"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Historial de Presupuestos</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {budgets.length} registros almacenados localmente en SQLite
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar historial"
                onClick={() => setHistoryOpen(false)}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="px-6 py-3 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Buscar por número, cliente o patente..."
                  className="field-input pl-9"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredHistory.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  No se encontraron presupuestos.
                </div>
              ) : (
                filteredHistory.map((b) => (
                  <div key={b.id} className="px-6 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{b.number}</span>
                          <span aria-hidden="true">·</span>
                          <span>{b.issueDate}</span>
                          <span aria-hidden="true">·</span>
                          <span>{b.applyIva ? 'Con IVA' : 'Sin IVA'}</span>
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 truncate">
                          {b.clientName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {b.vehicleLabel || 'Sin vehículo'}
                          {b.plate ? ` · ${b.plate}` : ''}
                        </div>
                      </div>
                      <div className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                        {formatCLP(b.total)}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 mt-3">
                      <button
                        type="button"
                        onClick={() => handleOpenBudget(b)}
                        className="text-xs font-semibold text-[#1D63DC] dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateFromHistory(b)}
                        className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        Duplicar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFromHistory(b)}
                        className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline ml-auto cursor-pointer"
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
