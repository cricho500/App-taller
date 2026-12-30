import type { BudgetLaborItem, BudgetPartItem, WorkshopSettings } from '../shared/types';
import {
  calculateBudgetTotals,
  formatCLP,
  formatDriverLine,
  formatSpanishDate,
} from '../shared/calculations';

interface PdfPreviewSheetProps {
  settings: WorkshopSettings;
  title: string;
  number: string;
  issueDate: string;
  validityDays: number;
  clientName: string;
  clientRut: string;
  clientAddress: string;
  clientPhone: string;
  clientEmail: string;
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

export function PdfPreviewSheet(props: PdfPreviewSheetProps) {
  const { settings } = props;
  const totals = calculateBudgetTotals({
    parts: props.parts,
    labor: props.labor,
    suppliesEnabled: props.suppliesEnabled,
    suppliesFeeNet: props.suppliesFeeNet,
    laborDiscountPercent: props.laborDiscountPercent,
    applyIva: props.applyIva,
    ivaRate: props.ivaRate,
  });

  const driverLine = formatDriverLine(props.hasDriver, props.driverName, props.driverPhone);
  const contactLine = [props.clientPhone, props.clientEmail].filter(Boolean).join(' · ');
  const workshopContact = [settings.phone, settings.email].filter(Boolean).join(' | ');

  return (
    <article
      aria-label="Vista previa del presupuesto"
      className="bg-white border border-slate-200 dark:border-slate-700 rounded-xl shadow-[0_6px_24px_-12px_rgba(15,23,42,0.12)] dark:shadow-[0_10px_30px_-10px_rgba(0,0,0,0.65)] p-7 sm:p-9 text-slate-900"
    >
      {/* Document Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="space-y-1.5 max-w-[60%]">
          {settings.logoUrl ? (
            <img
              src={settings.logoUrl}
              alt={`Logo ${settings.workshopName}`}
              referrerPolicy="no-referrer"
              className="max-h-12 max-w-[180px] object-contain mb-3"
            />
          ) : null}
          <h3 className="text-lg font-bold tracking-tight text-slate-900">
            {settings.workshopName || 'Taller Mecánico'}
          </h3>
          {settings.rut ? (
            <p className="text-xs text-slate-500 tabular-nums">{settings.rut}</p>
          ) : null}
          {settings.address ? (
            <p className="text-xs text-slate-500">{settings.address}</p>
          ) : null}
          {workshopContact ? (
            <p className="text-xs text-slate-500">{workshopContact}</p>
          ) : null}
        </div>

        <div className="sm:text-right shrink-0 space-y-1">
          <div className="text-2xl font-normal tracking-[0.14em] text-slate-400">
            {(props.title || 'PRESUPUESTO').toUpperCase()}
          </div>
          <p className="text-xs text-slate-600 tabular-nums">
            <span className="font-semibold text-slate-800">Número:</span>{' '}
            <span className="font-mono">{props.number || '—'}</span>
          </p>
          <p className="text-xs text-slate-600 tabular-nums">
            <span className="font-semibold text-slate-800">Fecha:</span>{' '}
            {formatSpanishDate(props.issueDate)}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            Validez: {props.validityDays || 30} días
          </p>
        </div>
      </div>

      {/* Client & Vehicle */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-6">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold tracking-wider text-slate-400">
            CLIENTE
          </div>
          <p className="text-sm font-bold text-slate-900">
            {props.clientName.trim() || <span className="text-slate-300 font-normal">Nombre del cliente</span>}
          </p>
          {props.clientRut ? (
            <p className="text-xs text-slate-600 tabular-nums">RUT: {props.clientRut}</p>
          ) : null}
          {props.clientAddress ? (
            <p className="text-xs text-slate-600">{props.clientAddress}</p>
          ) : null}
          {contactLine ? <p className="text-xs text-slate-600">{contactLine}</p> : null}
          {driverLine ? (
            <p className="text-xs font-semibold text-[#1D63DC] pt-1.5">{driverLine}</p>
          ) : null}
        </div>

        <div className="sm:text-right space-y-1">
          <div className="text-[11px] font-semibold tracking-wider text-slate-400">
            VEHÍCULO
          </div>
          <p className="text-sm font-bold text-slate-900">
            {props.vehicleLabel.trim() || <span className="text-slate-300 font-normal">Marca / Modelo</span>}
          </p>
          <p className="text-xs text-slate-600">
            Patente:{' '}
            <span className="font-mono font-medium text-slate-800">
              {props.plate.trim() || '—'}
            </span>
          </p>
        </div>
      </div>

      {/* Parts & Supplies Table */}
      {(props.parts.length > 0 || props.suppliesEnabled) ? (
        <section className="mt-2">
          <h4 className="text-xs font-bold tracking-wider text-slate-700 mb-2">
            REPUESTOS E INSUMOS
          </h4>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-200 text-slate-500">
                <th className="py-2 px-2.5 text-left font-semibold">Descripción</th>
                <th className="py-2 px-2 text-right font-semibold w-14">Cant.</th>
                <th className="py-2 px-2 text-right font-semibold w-24">P. unit.</th>
                <th className="py-2 px-2.5 text-right font-semibold w-24">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {props.parts.map((part) => {
                const sub = Math.round(Math.max(0, part.quantity) * Math.max(0, part.unitPriceNet));
                return (
                  <tr key={part.id}>
                    <td className="py-2.5 px-2.5 text-slate-800">{part.description || '—'}</td>
                    <td className="py-2.5 px-2 text-right text-slate-600 tabular-nums font-mono">
                      {part.quantity}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-600 tabular-nums font-mono">
                      {formatCLP(part.unitPriceNet)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-slate-900 font-medium tabular-nums font-mono">
                      {formatCLP(sub)}
                    </td>
                  </tr>
                );
              })}
              {props.suppliesEnabled && totals.suppliesNetApplied > 0 ? (
                <tr className="bg-slate-50/50">
                  <td className="py-2.5 px-2.5 text-slate-800">
                    Insumos generales de taller
                  </td>
                  <td className="py-2.5 px-2 text-right text-slate-600 tabular-nums font-mono">1</td>
                  <td className="py-2.5 px-2 text-right text-slate-600 tabular-nums font-mono">
                    {formatCLP(totals.suppliesNetApplied)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right text-slate-900 font-medium tabular-nums font-mono">
                    {formatCLP(totals.suppliesNetApplied)}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </section>
      ) : null}

      {/* Labor Table */}
      {props.labor.length > 0 ? (
        <section className="mt-6">
          <h4 className="text-xs font-bold tracking-wider text-slate-700 mb-2">
            MANO DE OBRA
          </h4>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-200 text-slate-500">
                <th className="py-2 px-2.5 text-left font-semibold">Descripción tarea</th>
                <th className="py-2 px-2.5 text-right font-semibold w-28">Costo neto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {props.labor.map((lab) => (
                <tr key={lab.id}>
                  <td className="py-2.5 px-2.5 text-slate-800">{lab.description || '—'}</td>
                  <td className="py-2.5 px-2.5 text-right text-slate-900 font-medium tabular-nums font-mono">
                    {formatCLP(lab.costNet)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {/* Comments & Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 mt-8 items-start">
        <div className="sm:col-span-6 space-y-1.5">
          {props.comments.trim() ? (
            <>
              <div className="text-[11px] font-bold tracking-wider text-slate-500">
                COMENTARIOS
              </div>
              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                {props.comments.trim()}
              </p>
            </>
          ) : null}
        </div>

        <div className="sm:col-span-6 bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
          <div className="flex justify-between gap-4">
            <span className="text-slate-600">Subtotal Repuestos:</span>
            <span className="font-mono tabular-nums text-slate-900">
              {formatCLP(totals.subtotalPartsNet)}
            </span>
          </div>
          {props.suppliesEnabled && totals.suppliesNetApplied > 0 ? (
            <div className="flex justify-between gap-4">
              <span className="text-slate-600">Insumos (base):</span>
              <span className="font-mono tabular-nums text-slate-900">
                {formatCLP(totals.suppliesNetApplied)}
              </span>
            </div>
          ) : null}
          <div className="flex justify-between gap-4">
            <span className="text-slate-600">Subtotal M. Obra:</span>
            <span className="font-mono tabular-nums text-slate-900">
              {formatCLP(totals.subtotalLaborNet)}
            </span>
          </div>
          {totals.laborDiscountPercent > 0 && totals.laborDiscountAmount > 0 ? (
            <div className="flex justify-between gap-4 text-red-600 font-semibold">
              <span>Descuento M. Obra ({totals.laborDiscountPercent}%):</span>
              <span className="font-mono tabular-nums">
                -{formatCLP(totals.laborDiscountAmount)}
              </span>
            </div>
          ) : null}

          <div className="border-t border-slate-200 pt-2 flex justify-between gap-4">
            <span className="text-slate-700 font-medium">Neto:</span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {formatCLP(totals.netTotal)}
            </span>
          </div>

          <div className="flex justify-between gap-4">
            <span className="text-slate-600">
              {props.applyIva ? `IVA (${totals.ivaRate}%):` : 'IVA:'}
            </span>
            <span className="font-mono tabular-nums text-slate-700">
              {props.applyIva ? formatCLP(totals.ivaAmount) : 'Sin IVA'}
            </span>
          </div>

          <div className="border-t border-slate-300 pt-2.5 flex items-baseline justify-between gap-4">
            <span className="text-sm font-bold text-slate-900">
              {props.applyIva ? 'Total:' : 'Total (Neto):'}
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {formatCLP(totals.total)}
            </span>
          </div>
        </div>
      </div>

      {/* Footer */}
      {props.footerText.trim() ? (
        <div className="mt-8 pt-4 border-t border-slate-200 text-center text-[11px] text-slate-500">
          {props.footerText.trim()}
        </div>
      ) : null}
    </article>
  );
}
