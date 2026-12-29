import type {
  BackupInfo,
  Budget,
  CatalogItem,
  Client,
  ReportEvidence,
  TechnicalReport,
  Vehicle,
  WorkshopSettings,
} from '../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `Error HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Keep default message
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {
  // Settings
  getSettings: () => requestJson<WorkshopSettings>('/api/settings'),
  updateSettings: (patch: Partial<WorkshopSettings>) =>
    requestJson<WorkshopSettings>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  uploadLogo: (file: File) => {
    const fd = new FormData();
    fd.append('logo', file);
    return requestJson<WorkshopSettings>('/api/settings/logo', {
      method: 'POST',
      body: fd,
    });
  },
  deleteLogo: () =>
    requestJson<WorkshopSettings>('/api/settings/logo', {
      method: 'DELETE',
    }),

  // Database backup / restore
  getDatabaseInfo: () => requestJson<BackupInfo>('/api/database/info'),
  downloadBackup: async () => {
    const res = await fetch('/api/database/backup');
    if (!res.ok) throw new Error('No se pudo generar el respaldo de la base de datos.');
    const blob = await res.blob();
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(blob, `gestor_taller_backup_${stamp}.db`);
  },
  restoreDatabase: (file: File) => {
    const fd = new FormData();
    fd.append('database', file);
    return requestJson<{ ok: boolean; info: BackupInfo }>('/api/database/restore', {
      method: 'POST',
      body: fd,
    });
  },

  // Clients & Vehicles
  listClients: () => requestJson<Client[]>('/api/clients'),
  createClient: (data: {
    name: string;
    rut?: string;
    address?: string;
    phone?: string;
    email?: string;
    notes?: string;
  }) =>
    requestJson<Client>('/api/clients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateClient: (
    id: string,
    data: { name: string; rut?: string; address?: string; phone?: string; email?: string; notes?: string }
  ) =>
    requestJson<Client>(`/api/clients/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteClient: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/clients/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  createVehicle: (
    clientId: string,
    data: { brandModel: string; plate?: string; year?: string; vin?: string; mileage?: number | null }
  ) =>
    requestJson<Vehicle>(`/api/clients/${encodeURIComponent(clientId)}/vehicles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateVehicle: (
    id: string,
    data: { brandModel: string; plate?: string; year?: string; vin?: string; mileage?: number | null }
  ) =>
    requestJson<Vehicle>(`/api/vehicles/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteVehicle: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/vehicles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Catalog
  listCatalog: () => requestJson<CatalogItem[]>('/api/catalog'),
  createCatalogItem: (data: {
    type: 'part' | 'labor';
    sku?: string;
    description: string;
    internalCost?: number | null;
    netPrice: number;
  }) =>
    requestJson<CatalogItem>('/api/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateCatalogItem: (
    id: string,
    data: {
      type: 'part' | 'labor';
      sku?: string;
      description: string;
      internalCost?: number | null;
      netPrice: number;
    }
  ) =>
    requestJson<CatalogItem>(`/api/catalog/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteCatalogItem: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/catalog/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Budgets
  getNextBudgetNumber: () => requestJson<{ number: string }>('/api/budgets/next-number'),
  listBudgets: () => requestJson<Budget[]>('/api/budgets'),
  createBudget: (payload: Partial<Budget>) =>
    requestJson<Budget>('/api/budgets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateBudget: (id: string, payload: Partial<Budget>) =>
    requestJson<Budget>(`/api/budgets/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteBudget: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/budgets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  exportBudgetPdfPreview: async (payload: Partial<Budget>, filename: string) => {
    const res = await fetch('/api/budgets/preview-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let msg = 'No se pudo exportar el PDF.';
      try {
        const d = (await res.json()) as { error?: string };
        if (d.error) msg = d.error;
      } catch {
        // Ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    triggerDownload(blob, filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
  },

  // Reports
  getNextReportNumber: () => requestJson<{ number: string }>('/api/reports/next-number'),
  listReports: () => requestJson<TechnicalReport[]>('/api/reports'),
  createReport: (payload: Partial<TechnicalReport>) =>
    requestJson<TechnicalReport>('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateReport: (id: string, payload: Partial<TechnicalReport>) =>
    requestJson<TechnicalReport>(`/api/reports/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deleteReport: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  uploadEvidence: (reportId: string, file: File, caption: string, thumbnail?: Blob | null) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('caption', caption);
    if (thumbnail) {
      fd.append('thumbnail', thumbnail, 'thumb.jpg');
    }
    return requestJson<ReportEvidence>(
      `/api/reports/${encodeURIComponent(reportId)}/evidence`,
      {
        method: 'POST',
        body: fd,
      }
    );
  },
  updateEvidenceCaption: (reportId: string, evidenceId: string, caption: string) =>
    requestJson<ReportEvidence>(
      `/api/reports/${encodeURIComponent(reportId)}/evidence/${encodeURIComponent(evidenceId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caption }),
      }
    ),
  deleteEvidence: (reportId: string, evidenceId: string) =>
    requestJson<{ ok: boolean }>(
      `/api/reports/${encodeURIComponent(reportId)}/evidence/${encodeURIComponent(evidenceId)}`,
      {
        method: 'DELETE',
      }
    ),
  exportReportPdf: async (reportId: string, reportNumber: string) => {
    const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}/pdf`);
    if (!res.ok) throw new Error('No se pudo exportar el PDF del informe.');
    const blob = await res.blob();
    triggerDownload(blob, `${reportNumber}.pdf`);
  },
  exportReportZip: async (reportId: string, reportNumber: string) => {
    const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}/zip`);
    if (!res.ok) throw new Error('No se pudo exportar el paquete ZIP.');
    const blob = await res.blob();
    triggerDownload(blob, `${reportNumber}_completo.zip`);
  },
};
