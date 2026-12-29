import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import type { Budget, FindingSeverity, TechnicalReport, WorkshopSettings } from '../shared/types.ts';
import {
  calculateBudgetTotals,
  formatCLP,
  formatDriverLine,
  formatSpanishDate,
} from '../shared/calculations.ts';
import { EVIDENCE_DIR, LOGOS_DIR, resolveSafePath, safeFolderName } from './db.ts';

const COLORS = {
  ink: '#0F172A',
  body: '#334155',
  muted: '#64748B',
  line: '#E2E8F0',
  surface: '#F8FAFC',
  accent: '#1D63DC',
  danger: '#DC2626',
  warning: '#B45309',
  info: '#1D4ED8',
};

const PAGE_MARGIN = 44;

function isPdfKitSupportedImage(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  if (ext !== '.png' && ext !== '.jpg' && ext !== '.jpeg') return false;
  return fs.existsSync(filePath);
}

function getLogoPath(settings: WorkshopSettings): string | null {
  if (!settings.logoFilename) return null;
  try {
    const resolved = resolveSafePath(LOGOS_DIR, settings.logoFilename);
    return isPdfKitSupportedImage(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

function drawDocumentHeader(
  doc: PDFKit.PDFDocument,
  settings: WorkshopSettings,
  title: string,
  metaLines: Array<[string, string]>
): number {
  const pageWidth = doc.page.width - PAGE_MARGIN * 2;
  const leftWidth = pageWidth * 0.54;
  const rightX = PAGE_MARGIN + leftWidth + 16;
  const rightWidth = pageWidth - leftWidth - 16;
  const topY = PAGE_MARGIN;

  let leftY = topY;
  const logoPath = getLogoPath(settings);
  if (logoPath) {
    try {
      doc.image(logoPath, PAGE_MARGIN, leftY, { fit: [150, 48] });
      leftY += 54;
    } catch {
      // Skip image cleanly if unreadable
    }
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(14)
    .fillColor(COLORS.ink)
    .text(settings.workshopName || 'Taller Mecánico', PAGE_MARGIN, leftY, { width: leftWidth });
  leftY = doc.y + 2;

  const contactDetails = [
    settings.rut,
    settings.address,
    [settings.phone, settings.email].filter(Boolean).join('  |  '),
  ].filter(Boolean);

  doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted);
  for (const line of contactDetails) {
    doc.text(line, PAGE_MARGIN, leftY, { width: leftWidth });
    leftY = doc.y + 1;
  }

  // Right side title + metadata
  let rightY = topY + 2;
  doc
    .font('Helvetica')
    .fontSize(20)
    .fillColor(COLORS.muted)
    .text((title || '').toUpperCase(), rightX, rightY, {
      width: rightWidth,
      align: 'right',
      characterSpacing: 1.5,
    });
  rightY = doc.y + 6;

  for (const [label, value] of metaLines) {
    const labelText = `${label}: `;
    const valueText = String(value ?? '');
    doc.fontSize(8.5);
    doc.font('Helvetica-Bold');
    const labelWidth = doc.widthOfString(labelText);
    doc.font('Helvetica');
    const valueWidth = doc.widthOfString(valueText);

    const rowRight = rightX + rightWidth;
    const totalWidth = labelWidth + valueWidth;

    if (totalWidth <= rightWidth) {
      const startX = rowRight - totalWidth;
      doc
        .font('Helvetica-Bold')
        .fillColor(COLORS.ink)
        .text(labelText, startX, rightY, { lineBreak: false });
      doc
        .font('Helvetica')
        .fillColor(COLORS.body)
        .text(valueText, rowRight - valueWidth, rightY, { lineBreak: false });
      rightY += 13;
    } else {
      doc
        .font('Helvetica-Bold')
        .fillColor(COLORS.ink)
        .text(labelText.trimEnd(), rightX, rightY, { width: rightWidth, align: 'right' });
      rightY = doc.y + 1;
      doc
        .font('Helvetica')
        .fillColor(COLORS.body)
        .text(valueText, rightX, rightY, { width: rightWidth, align: 'right' });
      rightY = doc.y + 3;
    }
  }

  const dividerY = Math.max(leftY, rightY) + 12;
  doc
    .moveTo(PAGE_MARGIN, dividerY)
    .lineTo(PAGE_MARGIN + pageWidth, dividerY)
    .lineWidth(0.8)
    .strokeColor(COLORS.line)
    .stroke();

  return dividerY + 14;
}

function ensureSpace(doc: PDFKit.PDFDocument, y: number, requiredHeight: number): number {
  const bottomLimit = doc.page.height - PAGE_MARGIN - 30;
  if (y + requiredHeight > bottomLimit) {
    doc.addPage();
    return PAGE_MARGIN;
  }
  return y;
}

function severityLabel(severity: FindingSeverity): { text: string; color: string } {
  switch (severity) {
    case 'critical':
      return { text: 'CRÍTICO', color: COLORS.danger };
    case 'warning':
      return { text: 'ATENCIÓN', color: COLORS.warning };
    default:
      return { text: 'INFO', color: COLORS.info };
  }
}

function addPageFooters(doc: PDFKit.PDFDocument, footerText: string): void {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const pageWidth = doc.page.width - PAGE_MARGIN * 2;
    const footerY = doc.page.height - PAGE_MARGIN - 16;

    doc
      .moveTo(PAGE_MARGIN, footerY - 8)
      .lineTo(PAGE_MARGIN + pageWidth, footerY - 8)
      .lineWidth(0.5)
      .strokeColor(COLORS.line)
      .stroke();

    if (footerText) {
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(footerText, PAGE_MARGIN, footerY, {
          width: pageWidth - 60,
          align: 'left',
          lineBreak: false,
        });
    }

    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(`Página ${i + 1} de ${range.count}`, PAGE_MARGIN + pageWidth - 60, footerY, {
        width: 60,
        align: 'right',
        lineBreak: false,
      });
  }
}

/**
 * Generates a real vector PDF buffer for a Budget (Presupuesto).
 */
export function generateBudgetPdfBuffer(budget: Budget, settings: WorkshopSettings): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margin: PAGE_MARGIN,
      bufferPages: true,
      info: {
        Title: `${budget.title || 'PRESUPUESTO'} ${budget.number}`,
        Author: settings.workshopName || 'Gestor de Taller',
        Subject: `Presupuesto para ${budget.clientName}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - PAGE_MARGIN * 2;
    const totals = calculateBudgetTotals({
      parts: budget.parts,
      labor: budget.labor,
      suppliesEnabled: budget.suppliesEnabled,
      suppliesFeeNet: budget.suppliesFeeNet,
      laborDiscountPercent: budget.laborDiscountPercent,
      applyIva: budget.applyIva,
      ivaRate: budget.ivaRate,
    });

    const metaLines: Array<[string, string]> = [
      ['Número', budget.number],
      ['Fecha', formatSpanishDate(budget.issueDate)],
      ['Validez', `${budget.validityDays} días`],
    ];

    let y = drawDocumentHeader(doc, settings, budget.title || 'PRESUPUESTO', metaLines);

    // Client & Vehicle block
    const colW = pageWidth * 0.56;
    const rightX = PAGE_MARGIN + colW + 12;
    const rightW = pageWidth - colW - 12;

    doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.muted).text('CLIENTE', PAGE_MARGIN, y);
    doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.muted).text('VEHÍCULO', rightX, y, {
      width: rightW,
      align: 'right',
    });
    y += 12;

    let leftBlockY = y;
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor(COLORS.ink)
      .text(budget.clientName || 'Sin nombre', PAGE_MARGIN, leftBlockY, { width: colW });
    leftBlockY = doc.y + 1;

    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.body);
    if (budget.clientRut) {
      doc.text(`RUT: ${budget.clientRut}`, PAGE_MARGIN, leftBlockY, { width: colW });
      leftBlockY = doc.y + 1;
    }
    if (budget.clientAddress) {
      doc.text(budget.clientAddress, PAGE_MARGIN, leftBlockY, { width: colW });
      leftBlockY = doc.y + 1;
    }
    const contactLine = [budget.clientPhone, budget.clientEmail].filter(Boolean).join('  |  ');
    if (contactLine) {
      doc.text(contactLine, PAGE_MARGIN, leftBlockY, { width: colW });
      leftBlockY = doc.y + 1;
    }

    const driverLine = formatDriverLine(budget.hasDriver, budget.driverName, budget.driverPhone);
    if (driverLine) {
      leftBlockY += 3;
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.accent)
        .text(driverLine, PAGE_MARGIN, leftBlockY, { width: colW });
      leftBlockY = doc.y + 1;
    }

    let rightBlockY = y;
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(COLORS.ink)
      .text(budget.vehicleLabel || 'No especificado', rightX, rightBlockY, {
        width: rightW,
        align: 'right',
      });
    rightBlockY = doc.y + 2;
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLORS.body)
      .text(`Patente: ${budget.plate || '—'}`, rightX, rightBlockY, {
        width: rightW,
        align: 'right',
      });
    rightBlockY = doc.y + 1;

    y = Math.max(leftBlockY, rightBlockY) + 18;

    // ===== REPUESTOS E INSUMOS =====
    const hasPartsOrSupplies = budget.parts.length > 0 || budget.suppliesEnabled;
    if (hasPartsOrSupplies) {
      y = ensureSpace(doc, y, 54);
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(COLORS.ink)
        .text('REPUESTOS E INSUMOS', PAGE_MARGIN, y);
      y += 14;

      // Table header
      const descW = pageWidth - 200;
      const qtyX = PAGE_MARGIN + descW;
      const qtyW = 50;
      const unitX = qtyX + qtyW;
      const unitW = 75;
      const subX = unitX + unitW;
      const subW = 75;

      doc.rect(PAGE_MARGIN, y, pageWidth, 20).fill(COLORS.surface);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLORS.muted);
      doc.text('DESCRIPCIÓN', PAGE_MARGIN + 6, y + 6, { width: descW - 10 });
      doc.text('CANT.', qtyX, y + 6, { width: qtyW, align: 'right' });
      doc.text('P. UNIT. NETO', unitX, y + 6, { width: unitW, align: 'right' });
      doc.text('SUBTOTAL', subX, y + 6, { width: subW - 6, align: 'right' });
      y += 20;

      doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + pageWidth, y).lineWidth(0.7).strokeColor(COLORS.line).stroke();

      for (const part of budget.parts) {
        doc.font('Helvetica').fontSize(9);
        const textHeight = doc.heightOfString(part.description || '—', { width: descW - 10 });
        const rowH = Math.max(22, textHeight + 10);
        y = ensureSpace(doc, y, rowH);

        const rowSub = Math.round(Math.max(0, part.quantity) * Math.max(0, part.unitPriceNet));
        doc.fillColor(COLORS.ink).text(part.description || '—', PAGE_MARGIN + 6, y + 5, { width: descW - 10 });
        doc.fillColor(COLORS.body).text(String(part.quantity), qtyX, y + 5, { width: qtyW, align: 'right' });
        doc.text(formatCLP(part.unitPriceNet), unitX, y + 5, { width: unitW, align: 'right' });
        doc.fillColor(COLORS.ink).text(formatCLP(rowSub), subX, y + 5, { width: subW - 6, align: 'right' });

        y += rowH;
        doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + pageWidth, y).lineWidth(0.4).strokeColor(COLORS.line).stroke();
      }

      if (budget.suppliesEnabled && totals.suppliesNetApplied > 0) {
        const rowH = 22;
        y = ensureSpace(doc, y, rowH);
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor(COLORS.ink)
          .text('Insumos generales de taller', PAGE_MARGIN + 6, y + 5, { width: descW - 10 });
        doc.fillColor(COLORS.body).text('1', qtyX, y + 5, { width: qtyW, align: 'right' });
        doc.text(formatCLP(totals.suppliesNetApplied), unitX, y + 5, { width: unitW, align: 'right' });
        doc
          .fillColor(COLORS.ink)
          .text(formatCLP(totals.suppliesNetApplied), subX, y + 5, { width: subW - 6, align: 'right' });
        y += rowH;
        doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + pageWidth, y).lineWidth(0.4).strokeColor(COLORS.line).stroke();
      }

      y += 16;
    }

    // ===== MANO DE OBRA =====
    if (budget.labor.length > 0) {
      y = ensureSpace(doc, y, 54);
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(COLORS.ink)
        .text('MANO DE OBRA', PAGE_MARGIN, y);
      y += 14;

      const descW = pageWidth - 95;
      const costX = PAGE_MARGIN + descW;
      const costW = 95;

      doc.rect(PAGE_MARGIN, y, pageWidth, 20).fill(COLORS.surface);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLORS.muted);
      doc.text('DESCRIPCIÓN TAREA', PAGE_MARGIN + 6, y + 6, { width: descW - 10 });
      doc.text('COSTO NETO', costX, y + 6, { width: costW - 6, align: 'right' });
      y += 20;

      doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + pageWidth, y).lineWidth(0.7).strokeColor(COLORS.line).stroke();

      for (const lab of budget.labor) {
        doc.font('Helvetica').fontSize(9);
        const textHeight = doc.heightOfString(lab.description || '—', { width: descW - 10 });
        const rowH = Math.max(22, textHeight + 10);
        y = ensureSpace(doc, y, rowH);

        doc.fillColor(COLORS.ink).text(lab.description || '—', PAGE_MARGIN + 6, y + 5, { width: descW - 10 });
        doc.text(formatCLP(lab.costNet), costX, y + 5, { width: costW - 6, align: 'right' });

        y += rowH;
        doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + pageWidth, y).lineWidth(0.4).strokeColor(COLORS.line).stroke();
      }

      y += 18;
    }

    // ===== COMMENTS & TOTALS SUMMARY =====
    const summaryRows: Array<{ label: string; value: string; color?: string; bold?: boolean; dividerBefore?: boolean }> = [];
    summaryRows.push({ label: 'Subtotal Repuestos:', value: formatCLP(totals.subtotalPartsNet) });
    if (budget.suppliesEnabled && totals.suppliesNetApplied > 0) {
      summaryRows.push({ label: 'Insumos (base):', value: formatCLP(totals.suppliesNetApplied) });
    }
    summaryRows.push({ label: 'Subtotal M. Obra:', value: formatCLP(totals.subtotalLaborNet) });
    if (totals.laborDiscountPercent > 0 && totals.laborDiscountAmount > 0) {
      summaryRows.push({
        label: `Descuento M. Obra (${totals.laborDiscountPercent}%):`,
        value: `-${formatCLP(totals.laborDiscountAmount)}`,
        color: COLORS.danger,
        bold: true,
      });
    }
    summaryRows.push({ label: 'Neto:', value: formatCLP(totals.netTotal), dividerBefore: true });
    if (budget.applyIva) {
      summaryRows.push({ label: `IVA (${totals.ivaRate}%):`, value: formatCLP(totals.ivaAmount) });
    } else {
      summaryRows.push({ label: 'IVA:', value: 'Exento / Sin IVA', color: COLORS.muted });
    }

    const boxHeight = summaryRows.length * 16 + 44;
    y = ensureSpace(doc, y, Math.max(boxHeight, 90));

    const commentsW = pageWidth * 0.52;
    if (budget.comments.trim()) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLORS.muted).text('COMENTARIOS', PAGE_MARGIN, y);
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor(COLORS.body)
        .text(budget.comments.trim(), PAGE_MARGIN, y + 13, { width: commentsW, lineGap: 2 });
    }

    const boxW = pageWidth * 0.43;
    const boxX = PAGE_MARGIN + pageWidth - boxW;
    doc.roundedRect(boxX, y, boxW, boxHeight, 6).fillAndStroke(COLORS.surface, COLORS.line);

    let sy = y + 12;
    for (const row of summaryRows) {
      if (row.dividerBefore) {
        doc
          .moveTo(boxX + 12, sy - 2)
          .lineTo(boxX + boxW - 12, sy - 2)
          .lineWidth(0.6)
          .strokeColor(COLORS.line)
          .stroke();
        sy += 4;
      }
      doc
        .font(row.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(8.5)
        .fillColor(row.color || COLORS.body)
        .text(row.label, boxX + 12, sy, { width: boxW * 0.58 });
      doc
        .font(row.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(8.5)
        .fillColor(row.color || COLORS.ink)
        .text(row.value, boxX + boxW * 0.58, sy, { width: boxW * 0.42 - 12, align: 'right' });
      sy += 16;
    }

    sy += 4;
    doc
      .moveTo(boxX + 12, sy - 3)
      .lineTo(boxX + boxW - 12, sy - 3)
      .lineWidth(0.9)
      .strokeColor(COLORS.line)
      .stroke();

    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor(COLORS.ink)
      .text(budget.applyIva ? 'Total:' : 'Total (Neto):', boxX + 12, sy + 2, { width: boxW * 0.48 });
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor(COLORS.ink)
      .text(formatCLP(totals.total), boxX + boxW * 0.48, sy + 1, {
        width: boxW * 0.52 - 12,
        align: 'right',
      });

    addPageFooters(doc, budget.footerText || settings.defaultFooterText);
    doc.end();
  });
}

/**
 * Generates a real vector PDF buffer for a Technical Report (Informe Técnico),
 * including embedded images and video thumbnail cards.
 */
export function generateReportPdfBuffer(
  report: TechnicalReport,
  settings: WorkshopSettings
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margin: PAGE_MARGIN,
      bufferPages: true,
      info: {
        Title: `${report.title || 'INFORME TÉCNICO'} ${report.number}`,
        Author: settings.workshopName || 'Gestor de Taller',
        Subject: `Informe técnico ${report.plate || report.vehicleLabel}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - PAGE_MARGIN * 2;
    const metaLines: Array<[string, string]> = [
      ['Informe N°', report.number],
      ['Fecha', formatSpanishDate(report.issueDate)],
    ];
    if (report.budgetNumber) {
      metaLines.push(['Presupuesto', report.budgetNumber]);
    }

    let y = drawDocumentHeader(doc, settings, report.title || 'INFORME TÉCNICO', metaLines);

    // Client / Vehicle info
    const colW = pageWidth * 0.55;
    const rightX = PAGE_MARGIN + colW + 12;
    const rightW = pageWidth - colW - 12;

    doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.muted).text('CLIENTE', PAGE_MARGIN, y);
    doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.muted).text('VEHÍCULO', rightX, y, {
      width: rightW,
      align: 'right',
    });
    y += 12;

    let leftY = y;
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor(COLORS.ink)
      .text(report.clientName || 'Sin nombre', PAGE_MARGIN, leftY, { width: colW });
    leftY = doc.y + 1;
    const cLine = [report.clientPhone, report.clientEmail].filter(Boolean).join('  |  ');
    if (cLine) {
      doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.body).text(cLine, PAGE_MARGIN, leftY, { width: colW });
      leftY = doc.y + 1;
    }

    const driverLine = formatDriverLine(report.hasDriver, report.driverName, report.driverPhone);
    if (driverLine) {
      leftY += 3;
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.accent)
        .text(driverLine, PAGE_MARGIN, leftY, { width: colW });
      leftY = doc.y + 1;
    }

    let rightY = y;
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(COLORS.ink)
      .text(report.vehicleLabel || 'No especificado', rightX, rightY, { width: rightW, align: 'right' });
    rightY = doc.y + 2;
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor(COLORS.body)
      .text(`Patente: ${report.plate || '—'}`, rightX, rightY, { width: rightW, align: 'right' });
    rightY = doc.y + 1;
    if (report.mileage !== null && report.mileage !== undefined) {
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor(COLORS.body)
        .text(`Kilometraje: ${report.mileage.toLocaleString('es-CL')} km`, rightX, rightY, {
          width: rightW,
          align: 'right',
        });
      rightY = doc.y + 1;
    }

    y = Math.max(leftY, rightY) + 18;

    // Summary
    if (report.summary.trim()) {
      y = ensureSpace(doc, y, 48);
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.ink).text('RESUMEN EJECUTIVO', PAGE_MARGIN, y);
      y += 13;
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLORS.body)
        .text(report.summary.trim(), PAGE_MARGIN, y, { width: pageWidth, lineGap: 2 });
      y = doc.y + 16;
    }

    // Works performed
    if (report.works.length > 0) {
      y = ensureSpace(doc, y, 44);
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.ink).text('TRABAJOS REALIZADOS', PAGE_MARGIN, y);
      y += 13;
      for (let i = 0; i < report.works.length; i++) {
        const desc = report.works[i].description || '';
        if (!desc.trim()) continue;
        doc.font('Helvetica').fontSize(9);
        const h = doc.heightOfString(`${i + 1}. ${desc}`, { width: pageWidth - 10 });
        y = ensureSpace(doc, y, h + 6);
        doc
          .fillColor(COLORS.ink)
          .text(`${i + 1}.`, PAGE_MARGIN + 2, y, { width: 18 })
          .fillColor(COLORS.body)
          .text(desc, PAGE_MARGIN + 18, y, { width: pageWidth - 22 });
        y = doc.y + 5;
      }
      y += 12;
    }

    // Findings
    if (report.findings.length > 0) {
      y = ensureSpace(doc, y, 54);
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(COLORS.ink)
        .text('HALLAZGOS Y DETALLES ENCONTRADOS', PAGE_MARGIN, y);
      y += 14;

      const sevW = 68;
      const locW = 115;
      const noteW = pageWidth - sevW - locW;

      doc.rect(PAGE_MARGIN, y, pageWidth, 20).fill(COLORS.surface);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLORS.muted);
      doc.text('SEVERIDAD', PAGE_MARGIN + 6, y + 6, { width: sevW - 8 });
      doc.text('UBICACIÓN', PAGE_MARGIN + sevW, y + 6, { width: locW - 8 });
      doc.text('OBSERVACIÓN', PAGE_MARGIN + sevW + locW, y + 6, { width: noteW - 6 });
      y += 20;
      doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + pageWidth, y).lineWidth(0.7).strokeColor(COLORS.line).stroke();

      for (const finding of report.findings) {
        const sev = severityLabel(finding.severity);
        doc.font('Helvetica').fontSize(8.5);
        const noteH = doc.heightOfString(finding.note || '—', { width: noteW - 8 });
        const locH = doc.heightOfString(finding.location || '—', { width: locW - 8 });
        const rowH = Math.max(22, Math.max(noteH, locH) + 10);
        y = ensureSpace(doc, y, rowH);

        doc
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .fillColor(sev.color)
          .text(sev.text, PAGE_MARGIN + 6, y + 6, { width: sevW - 8 });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(COLORS.ink)
          .text(finding.location || 'General', PAGE_MARGIN + sevW, y + 5, { width: locW - 8 });
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor(COLORS.body)
          .text(finding.note || '—', PAGE_MARGIN + sevW + locW, y + 5, { width: noteW - 8 });

        y += rowH;
        doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + pageWidth, y).lineWidth(0.4).strokeColor(COLORS.line).stroke();
      }
      y += 16;
    }

    // Recommendations
    if (report.recommendations.trim()) {
      y = ensureSpace(doc, y, 48);
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLORS.ink).text('RECOMENDACIONES', PAGE_MARGIN, y);
      y += 13;
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLORS.body)
        .text(report.recommendations.trim(), PAGE_MARGIN, y, { width: pageWidth, lineGap: 2 });
      y = doc.y + 18;
    }

    // Evidence Grid (Photos & Video Thumbnails)
    if (report.evidence.length > 0) {
      y = ensureSpace(doc, y, 170);
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(COLORS.ink)
        .text('EVIDENCIA FOTOGRÁFICA Y VIDEO', PAGE_MARGIN, y);
      y += 14;

      const folder = resolveSafePath(EVIDENCE_DIR, safeFolderName(report.number));
      const gap = 12;
      const cardW = (pageWidth - gap) / 2;
      const imgH = 124;
      const cardH = imgH + 42;

      for (let idx = 0; idx < report.evidence.length; idx += 2) {
        y = ensureSpace(doc, y, cardH + 10);

        for (let col = 0; col < 2; col++) {
          const ev = report.evidence[idx + col];
          if (!ev) break;
          const cardX = PAGE_MARGIN + col * (cardW + gap);
          doc.roundedRect(cardX, y, cardW, cardH, 4).fillAndStroke('#FFFFFF', COLORS.line);

          let renderedImg = false;
          const targetFilename = ev.mediaType === 'video' ? ev.thumbName : ev.storedName;
          if (targetFilename) {
            try {
              const filePath = resolveSafePath(folder, targetFilename);
              if (isPdfKitSupportedImage(filePath)) {
                doc.save();
                doc.rect(cardX + 4, y + 4, cardW - 8, imgH - 6).clip();
                doc.image(filePath, cardX + 4, y + 4, {
                  fit: [cardW - 8, imgH - 6],
                  align: 'center',
                  valign: 'center',
                });
                doc.restore();
                renderedImg = true;
              }
            } catch {
              renderedImg = false;
            }
          }

          if (!renderedImg) {
            doc.rect(cardX + 4, y + 4, cardW - 8, imgH - 6).fill('#F1F5F9');
            doc
              .font('Helvetica-Bold')
              .fontSize(9)
              .fillColor(COLORS.muted)
              .text(
                ev.mediaType === 'video' ? 'VIDEO ADJUNTO' : 'IMAGEN',
                cardX + 4,
                y + imgH / 2 - 6,
                { width: cardW - 8, align: 'center' }
              );
          }

          // Subtle vector play indicator for videos
          if (ev.mediaType === 'video') {
            const cx = cardX + cardW / 2;
            const cy = y + imgH / 2;
            doc.circle(cx, cy, 16).fillOpacity(0.72).fill('#0F172A').fillOpacity(1);
            doc
              .polygon([cx - 5, cy - 8], [cx - 5, cy + 8], [cx + 9, cy])
              .fill('#FFFFFF');
          }

          const captionText = ev.caption.trim() || ev.fileName;
          doc
            .font('Helvetica-Bold')
            .fontSize(8)
            .fillColor(COLORS.ink)
            .text(captionText, cardX + 8, y + imgH + 4, {
              width: cardW - 16,
              height: 18,
              ellipsis: true,
            });
          doc
            .font('Helvetica')
            .fontSize(7)
            .fillColor(COLORS.muted)
            .text(
              ev.mediaType === 'video'
                ? `Video original: ${ev.fileName} (incluido en exportación ZIP)`
                : `Foto: ${ev.fileName}`,
              cardX + 8,
              y + imgH + 22,
              { width: cardW - 16, ellipsis: true }
            );
        }

        y += cardH + 12;
      }
    }

    addPageFooters(doc, report.footerText || 'Documento técnico de respaldo emitido por el taller.');
    doc.end();
  });
}
