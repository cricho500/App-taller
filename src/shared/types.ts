export type CatalogItemType = 'part' | 'labor';

export interface WorkshopSettings {
  id: number;
  workshopName: string;
  rut: string;
  address: string;
  phone: string;
  email: string;
  logoFilename: string | null;
  logoUrl: string | null;
  defaultIvaRate: number; // e.g., 19
  budgetPrefix: string; // e.g., PRE
  reportPrefix: string; // e.g., INF
  defaultSuppliesNet: number; // net CLP base charge for general supplies
  defaultFooterText: string;
  defaultValidityDays: number;
  dbPath?: string;
  evidenceDir?: string;
  schemaVersion?: number;
  updatedAt: string;
}

export interface Vehicle {
  id: string;
  clientId: string;
  brandModel: string;
  plate: string; // free text: Chilean, Argentine, foreign, temporary
  year: string;
  vin: string;
  mileage: number | null;
  createdAt: string;
}

export interface Client {
  id: string;
  name: string;
  rut: string;
  address: string;
  phone: string;
  email: string;
  notes: string;
  vehicles: Vehicle[];
  createdAt: string;
  updatedAt: string;
}

export interface CatalogItem {
  id: string;
  type: CatalogItemType;
  sku: string;
  description: string;
  internalCost: number | null;
  netPrice: number; // always stored net (sin IVA)
  createdAt: string;
  updatedAt: string;
}

export interface BudgetPartItem {
  id: string;
  catalogItemId?: string | null;
  description: string;
  quantity: number;
  unitPriceNet: number;
}

export interface BudgetLaborItem {
  id: string;
  catalogItemId?: string | null;
  description: string;
  costNet: number;
}

export interface Budget {
  id: string;
  number: string; // PRE-YYYY-NNN
  title: string;
  issueDate: string; // YYYY-MM-DD
  validityDays: number;
  status: 'draft' | 'sent' | 'approved' | 'rejected';

  clientId: string | null;
  clientName: string;
  clientRut: string;
  clientAddress: string;
  clientPhone: string;
  clientEmail: string;

  vehicleId: string | null;
  vehicleLabel: string; // Marca / Modelo
  plate: string; // free text

  hasDriver: boolean;
  driverName: string;
  driverPhone: string;

  suppliesEnabled: boolean; // ON by default
  suppliesFeeNet: number; // snapshot of base supplies net amount

  parts: BudgetPartItem[];
  labor: BudgetLaborItem[];

  laborDiscountPercent: number; // applies ONLY to labor
  applyIva: boolean;
  ivaRate: number; // snapshot e.g. 19

  comments: string;
  footerText: string;

  // Computed snapshots stored in DB for fast historical querying
  subtotalPartsNet: number;
  subtotalLaborNet: number;
  laborDiscountAmount: number;
  netTotal: number;
  ivaAmount: number;
  total: number;

  createdAt: string;
  updatedAt: string;
}

export type FindingSeverity = 'info' | 'warning' | 'critical';

export interface ReportWorkItem {
  id: string;
  description: string;
}

export interface ReportFindingItem {
  id: string;
  severity: FindingSeverity;
  location: string;
  note: string;
}

export interface ReportEvidence {
  id: string;
  reportId: string;
  fileName: string;
  storedName: string;
  mediaType: 'image' | 'video';
  mimeType: string;
  sizeBytes: number;
  caption: string;
  thumbName: string | null;
  fileUrl: string;
  thumbUrl: string | null;
  createdAt: string;
}

export interface TechnicalReport {
  id: string;
  number: string; // INF-YYYY-NNN
  title: string;
  issueDate: string; // YYYY-MM-DD
  budgetId: string | null;
  budgetNumber: string | null;

  clientId: string | null;
  clientName: string;
  clientPhone: string;
  clientEmail: string;

  vehicleId: string | null;
  vehicleLabel: string;
  plate: string;
  mileage: number | null;

  hasDriver: boolean;
  driverName: string;
  driverPhone: string;

  summary: string;
  works: ReportWorkItem[];
  findings: ReportFindingItem[];
  recommendations: string;
  footerText: string;

  evidence: ReportEvidence[];

  createdAt: string;
  updatedAt: string;
}

export interface BackupInfo {
  dbPath: string;
  evidenceDir: string;
  sizeBytes: number;
  schemaVersion: number;
  counts: {
    clients: number;
    vehicles: number;
    catalogItems: number;
    budgets: number;
    reports: number;
    evidenceFiles: number;
  };
}

export type ActiveTab = 'presupuesto' | 'informes' | 'clientes' | 'catalogo' | 'configuracion';
