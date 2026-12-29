import type { BudgetLaborItem, BudgetPartItem } from './types.ts';

export interface BudgetTotalsInput {
  parts: Pick<BudgetPartItem, 'quantity' | 'unitPriceNet'>[];
  labor: Pick<BudgetLaborItem, 'costNet'>[];
  suppliesEnabled: boolean;
  suppliesFeeNet: number;
  laborDiscountPercent: number;
  applyIva: boolean;
  ivaRate: number;
}

export interface BudgetTotalsResult {
  subtotalPartsNet: number;
  suppliesNetApplied: number;
  subtotalLaborNet: number;
  laborDiscountPercent: number;
  laborDiscountAmount: number;
  laborNetAfterDiscount: number;
  netTotal: number;
  ivaRate: number;
  ivaAmount: number;
  total: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function nonNegative(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, value);
}

/**
 * Pure business calculation rules for Gestor de Taller:
 * - All items are stored in net price (sin IVA).
 * - Labor discount (%) applies EXCLUSIVELY to Mano de Obra.
 * - Base supplies charge (Insumos) NEVER receives labor discount and sums into net total when enabled.
 * - IVA applies over net total (parts + base supplies + discounted labor) only when toggled ON.
 * - CLP integer rounding is used for crisp financial presentation.
 */
export function calculateBudgetTotals(input: BudgetTotalsInput): BudgetTotalsResult {
  const subtotalPartsNet = Math.round(
    input.parts.reduce((acc, item) => {
      const qty = nonNegative(Number(item.quantity));
      const unit = nonNegative(Number(item.unitPriceNet));
      return acc + qty * unit;
    }, 0)
  );

  const suppliesNetApplied = input.suppliesEnabled
    ? Math.round(nonNegative(Number(input.suppliesFeeNet)))
    : 0;

  const subtotalLaborNet = Math.round(
    input.labor.reduce((acc, item) => {
      return acc + nonNegative(Number(item.costNet));
    }, 0)
  );

  const safeDiscountPct = clamp(Number(input.laborDiscountPercent), 0, 100);
  const laborDiscountAmount = Math.round((subtotalLaborNet * safeDiscountPct) / 100);
  const laborNetAfterDiscount = Math.max(0, subtotalLaborNet - laborDiscountAmount);

  const netTotal = subtotalPartsNet + suppliesNetApplied + laborNetAfterDiscount;
  const safeIvaRate = clamp(Number(input.ivaRate), 0, 100);
  const ivaAmount = input.applyIva ? Math.round((netTotal * safeIvaRate) / 100) : 0;
  const total = netTotal + ivaAmount;

  return {
    subtotalPartsNet,
    suppliesNetApplied,
    subtotalLaborNet,
    laborDiscountPercent: safeDiscountPct,
    laborDiscountAmount,
    laborNetAfterDiscount,
    netTotal,
    ivaRate: safeIvaRate,
    ivaAmount,
    total,
  };
}

/**
 * Formats a numeric value in Chilean peso style (e.g., $27.965).
 */
export function formatCLP(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  return `${sign}$${abs.toLocaleString('es-CL')}`;
}

/**
 * Formats a YYYY-MM-DD date string to Spanish long format without timezone drift.
 */
export function formatSpanishDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!match) return isoDate || '';
  const [, y, m, d] = match;
  const months = [
    'enero',
    'febrero',
    'marzo',
    'abril',
    'mayo',
    'junio',
    'julio',
    'agosto',
    'septiembre',
    'octubre',
    'noviembre',
    'diciembre',
  ];
  const monthIdx = Math.max(0, Math.min(11, parseInt(m, 10) - 1));
  return `${parseInt(d, 10)} de ${months[monthIdx]} de ${y}`;
}

/**
 * Formats a driver delivery line strictly per business rule:
 * "Entregado por: [Nombre] — [Teléfono]"
 */
export function formatDriverLine(hasDriver: boolean, name: string, phone: string): string | null {
  if (!hasDriver) return null;
  const cleanName = (name || '').trim();
  const cleanPhone = (phone || '').trim();
  if (!cleanName && !cleanPhone) return null;
  if (cleanName && cleanPhone) return `Entregado por: ${cleanName} — ${cleanPhone}`;
  if (cleanName) return `Entregado por: ${cleanName}`;
  return `Entregado por: ${cleanPhone}`;
}

/**
 * Builds the next correlative document code: e.g. PRE-2026-001 -> PRE-2026-002.
 */
export function buildNextCorrelative(
  prefix: string,
  year: number,
  existingNumbers: string[]
): string {
  const cleanPrefix = (prefix || 'PRE').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'PRE';
  const pattern = new RegExp(`^${cleanPrefix}-${year}-(\\d+)$`, 'i');
  let maxSeq = 0;
  for (const num of existingNumbers) {
    const m = pattern.exec((num || '').trim());
    if (m) {
      const seq = parseInt(m[1], 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  const next = String(maxSeq + 1).padStart(3, '0');
  return `${cleanPrefix}-${year}-${next}`;
}

/**
 * Returns today's date as YYYY-MM-DD in local time.
 */
export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Normalizes a free-text plate for search matching only (never rejects foreign/temp formats).
 */
export function normalizeSearchText(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}
