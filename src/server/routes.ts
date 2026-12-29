import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import {
  EVIDENCE_DIR,
  LOGOS_DIR,
  addReportEvidence,
  createCatalogItem,
  createClient,
  createDatabaseBackupFile,
  createVehicle,
  deleteBudget,
  deleteCatalogItem,
  deleteClient,
  deleteEvidence,
  deleteReport,
  deleteVehicle,
  getBackupInfo,
  getBudgetById,
  getClientById,
  getEvidenceById,
  getNextBudgetNumber,
  getNextReportNumber,
  getReportById,
  getSettings,
  listBudgets,
  listCatalogItems,
  listClients,
  listReports,
  resolveSafePath,
  restoreDatabaseFromBuffer,
  safeFolderName,
  saveBudget,
  saveReport,
  setSettingsLogo,
  updateCatalogItem,
  updateClient,
  updateEvidenceCaption,
  updateSettings,
  updateVehicle,
} from './db.ts';
import { generateBudgetPdfBuffer, generateReportPdfBuffer } from './pdf.ts';
import { streamReportZip } from './zip.ts';

export const apiRouter = express.Router();

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 120 * 1024 * 1024 }, // 120 MB max for video evidence or DB restore
});

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
};

const ALLOWED_LOGO_MIME: Record<string, string> = {
  ...ALLOWED_IMAGE_MIME,
  'image/webp': '.webp',
};

const ALLOWED_VIDEO_MIME: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-msvideo': '.avi',
};

// ===== SETTINGS =====

const settingsSchema = z.object({
  workshopName: z.string().max(160).optional(),
  rut: z.string().max(40).optional(),
  address: z.string().max(240).optional(),
  phone: z.string().max(60).optional(),
  email: z.string().max(120).optional(),
  defaultIvaRate: z.number().min(0).max(100).optional(),
  budgetPrefix: z.string().min(1).max(12).optional(),
  reportPrefix: z.string().min(1).max(12).optional(),
  defaultSuppliesNet: z.number().min(0).max(10000000).optional(),
  defaultFooterText: z.string().max(400).optional(),
  defaultValidityDays: z.number().int().min(1).max(365).optional(),
});

apiRouter.get('/settings', (_req, res) => {
  res.json(getSettings());
});

apiRouter.put('/settings', (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de configuración inválidos.', details: parsed.error.flatten() });
    return;
  }
  res.json(updateSettings(parsed.data));
});

apiRouter.post('/settings/logo', uploadMemory.single('logo'), (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'No se seleccionó ninguna imagen.' });
    return;
  }
  const ext = ALLOWED_LOGO_MIME[file.mimetype];
  if (!ext) {
    res.status(400).json({ error: 'Formato no soportado. Usa PNG, JPG o WebP.' });
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'El logo no puede superar los 5 MB.' });
    return;
  }
  const filename = `logo_${crypto.randomUUID()}${ext}`;
  const dest = resolveSafePath(LOGOS_DIR, filename);
  fs.writeFileSync(dest, file.buffer);
  res.json(setSettingsLogo(filename));
});

apiRouter.delete('/settings/logo', (_req, res) => {
  res.json(setSettingsLogo(null));
});

apiRouter.get('/settings/logo/:filename', (req, res) => {
  try {
    const filename = path.basename(req.params.filename);
    const fullPath = resolveSafePath(LOGOS_DIR, filename);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Logo no encontrado.' });
      return;
    }
    res.sendFile(fullPath);
  } catch {
    res.status(400).json({ error: 'Nombre de archivo inválido.' });
  }
});

// ===== DATABASE BACKUP / RESTORE =====

apiRouter.get('/database/info', (_req, res) => {
  res.json(getBackupInfo());
});

apiRouter.get('/database/backup', async (_req, res) => {
  let tempPath = '';
  try {
    tempPath = await createDatabaseBackupFile();
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.download(tempPath, `gestor_taller_backup_${dateStamp}.db`, () => {
      try {
        if (tempPath && fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // Ignore temp cleanup failure
      }
    });
  } catch (err) {
    if (tempPath && fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error al respaldar SQLite.' });
  }
});

apiRouter.post('/database/restore', uploadMemory.single('database'), (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Adjunta un archivo .db válido.' });
    return;
  }
  try {
    const info = restoreDatabaseFromBuffer(file.buffer);
    res.json({ ok: true, info });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Archivo SQLite inválido.' });
  }
});

// ===== CLIENTS & VEHICLES =====

const clientSchema = z.object({
  name: z.string().trim().min(1, 'El nombre del cliente es obligatorio.').max(160),
  rut: z.string().max(40).optional().default(''),
  address: z.string().max(240).optional().default(''),
  phone: z.string().max(60).optional().default(''),
  email: z.string().max(120).optional().default(''),
  notes: z.string().max(500).optional().default(''),
});

const vehicleSchema = z.object({
  brandModel: z.string().trim().min(1, 'Marca / modelo es obligatorio.').max(160),
  plate: z.string().max(40).optional().default(''),
  year: z.string().max(10).optional().default(''),
  vin: z.string().max(40).optional().default(''),
  mileage: z.number().int().min(0).max(9999999).nullable().optional().default(null),
});

apiRouter.get('/clients', (_req, res) => {
  res.json(listClients());
});

apiRouter.get('/clients/:id', (req, res) => {
  const c = getClientById(req.params.id);
  if (!c) {
    res.status(404).json({ error: 'Cliente no encontrado.' });
    return;
  }
  res.json(c);
});

apiRouter.post('/clients', (req, res) => {
  const parsed = clientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos.' });
    return;
  }
  res.status(201).json(createClient(parsed.data));
});

apiRouter.put('/clients/:id', (req, res) => {
  const parsed = clientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos.' });
    return;
  }
  const updated = updateClient(req.params.id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Cliente no encontrado.' });
    return;
  }
  res.json(updated);
});

apiRouter.delete('/clients/:id', (req, res) => {
  const ok = deleteClient(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Cliente no encontrado.' });
    return;
  }
  res.json({ ok: true });
});

apiRouter.post('/clients/:clientId/vehicles', (req, res) => {
  const parsed = vehicleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos del vehículo inválidos.' });
    return;
  }
  const vehicle = createVehicle(req.params.clientId, parsed.data);
  if (!vehicle) {
    res.status(404).json({ error: 'Cliente no encontrado.' });
    return;
  }
  res.status(201).json(vehicle);
});

apiRouter.put('/vehicles/:id', (req, res) => {
  const parsed = vehicleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos del vehículo inválidos.' });
    return;
  }
  const vehicle = updateVehicle(req.params.id, parsed.data);
  if (!vehicle) {
    res.status(404).json({ error: 'Vehículo no encontrado.' });
    return;
  }
  res.json(vehicle);
});

apiRouter.delete('/vehicles/:id', (req, res) => {
  const ok = deleteVehicle(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Vehículo no encontrado.' });
    return;
  }
  res.json({ ok: true });
});

// ===== CATALOG =====

const catalogSchema = z.object({
  type: z.enum(['part', 'labor']),
  sku: z.string().max(60).optional().default(''),
  description: z.string().trim().min(1, 'La descripción es obligatoria.').max(240),
  internalCost: z.number().min(0).max(100000000).nullable().optional().default(null),
  netPrice: z.number().min(0).max(100000000),
});

apiRouter.get('/catalog', (_req, res) => {
  res.json(listCatalogItems());
});

apiRouter.post('/catalog', (req, res) => {
  const parsed = catalogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos.' });
    return;
  }
  res.status(201).json(createCatalogItem(parsed.data));
});

apiRouter.put('/catalog/:id', (req, res) => {
  const parsed = catalogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos.' });
    return;
  }
  const updated = updateCatalogItem(req.params.id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Ítem no encontrado.' });
    return;
  }
  res.json(updated);
});

apiRouter.delete('/catalog/:id', (req, res) => {
  const ok = deleteCatalogItem(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Ítem no encontrado.' });
    return;
  }
  res.json({ ok: true });
});

// ===== BUDGETS =====

const budgetSchema = z.object({
  id: z.string().optional(),
  number: z.string().max(40).optional().default(''),
  title: z.string().max(80).optional().default('PRESUPUESTO'),
  issueDate: z.string().max(20).optional().default(''),
  validityDays: z.number().int().min(1).max(365).optional().default(30),
  status: z.enum(['draft', 'sent', 'approved', 'rejected']).optional().default('draft'),
  clientId: z.string().nullable().optional().default(null),
  clientName: z.string().trim().min(1, 'Ingresa al menos el nombre del cliente.').max(160),
  clientRut: z.string().max(40).optional().default(''),
  clientAddress: z.string().max(240).optional().default(''),
  clientPhone: z.string().max(60).optional().default(''),
  clientEmail: z.string().max(120).optional().default(''),
  vehicleId: z.string().nullable().optional().default(null),
  vehicleLabel: z.string().max(160).optional().default(''),
  plate: z.string().max(40).optional().default(''),
  hasDriver: z.boolean().optional().default(false),
  driverName: z.string().max(120).optional().default(''),
  driverPhone: z.string().max(60).optional().default(''),
  suppliesEnabled: z.boolean().optional().default(true),
  suppliesFeeNet: z.number().min(0).max(10000000).optional().default(0),
  parts: z
    .array(
      z.object({
        id: z.string().optional(),
        catalogItemId: z.string().nullable().optional(),
        description: z.string().max(240),
        quantity: z.number().min(0).max(10000),
        unitPriceNet: z.number().min(0).max(100000000),
      })
    )
    .optional()
    .default([]),
  labor: z
    .array(
      z.object({
        id: z.string().optional(),
        catalogItemId: z.string().nullable().optional(),
        description: z.string().max(240),
        costNet: z.number().min(0).max(100000000),
      })
    )
    .optional()
    .default([]),
  laborDiscountPercent: z.number().min(0).max(100).optional().default(0),
  applyIva: z.boolean().optional().default(true),
  ivaRate: z.number().min(0).max(100).optional().default(19),
  comments: z.string().max(2000).optional().default(''),
  footerText: z.string().max(400).optional().default(''),
});

apiRouter.get('/budgets/next-number', (_req, res) => {
  res.json({ number: getNextBudgetNumber() });
});

apiRouter.get('/budgets', (_req, res) => {
  res.json(listBudgets());
});

apiRouter.get('/budgets/:id', (req, res) => {
  const b = getBudgetById(req.params.id);
  if (!b) {
    res.status(404).json({ error: 'Presupuesto no encontrado.' });
    return;
  }
  res.json(b);
});

apiRouter.post('/budgets', (req, res) => {
  const parsed = budgetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos del presupuesto inválidos.' });
    return;
  }
  const saved = saveBudget({
    ...parsed.data,
    parts: parsed.data.parts.map((p) => ({
      id: p.id || `p-${crypto.randomUUID()}`,
      catalogItemId: p.catalogItemId ?? null,
      description: p.description,
      quantity: p.quantity,
      unitPriceNet: p.unitPriceNet,
    })),
    labor: parsed.data.labor.map((l) => ({
      id: l.id || `l-${crypto.randomUUID()}`,
      catalogItemId: l.catalogItemId ?? null,
      description: l.description,
      costNet: l.costNet,
    })),
  });
  res.status(201).json(saved);
});

apiRouter.put('/budgets/:id', (req, res) => {
  const parsed = budgetSchema.safeParse({ ...req.body, id: req.params.id });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos del presupuesto inválidos.' });
    return;
  }
  const saved = saveBudget({
    ...parsed.data,
    id: req.params.id,
    parts: parsed.data.parts.map((p) => ({
      id: p.id || `p-${crypto.randomUUID()}`,
      catalogItemId: p.catalogItemId ?? null,
      description: p.description,
      quantity: p.quantity,
      unitPriceNet: p.unitPriceNet,
    })),
    labor: parsed.data.labor.map((l) => ({
      id: l.id || `l-${crypto.randomUUID()}`,
      catalogItemId: l.catalogItemId ?? null,
      description: l.description,
      costNet: l.costNet,
    })),
  });
  res.json(saved);
});

apiRouter.delete('/budgets/:id', (req, res) => {
  if (!deleteBudget(req.params.id)) {
    res.status(404).json({ error: 'Presupuesto no encontrado.' });
    return;
  }
  res.json({ ok: true });
});

apiRouter.post('/budgets/preview-pdf', async (req, res) => {
  const parsed = budgetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos para PDF.' });
    return;
  }
  try {
    const settings = getSettings();
    const d = parsed.data;
    const tempBudget = {
      id: d.id || 'preview',
      number: d.number || getNextBudgetNumber(),
      title: d.title || 'PRESUPUESTO',
      issueDate: d.issueDate || new Date().toISOString().slice(0, 10),
      validityDays: d.validityDays,
      status: d.status,
      clientId: d.clientId,
      clientName: d.clientName,
      clientRut: d.clientRut,
      clientAddress: d.clientAddress,
      clientPhone: d.clientPhone,
      clientEmail: d.clientEmail,
      vehicleId: d.vehicleId,
      vehicleLabel: d.vehicleLabel,
      plate: d.plate,
      hasDriver: d.hasDriver,
      driverName: d.driverName,
      driverPhone: d.driverPhone,
      suppliesEnabled: d.suppliesEnabled,
      suppliesFeeNet: d.suppliesFeeNet,
      parts: d.parts.map((p) => ({
        id: p.id || 'p',
        catalogItemId: p.catalogItemId ?? null,
        description: p.description,
        quantity: p.quantity,
        unitPriceNet: p.unitPriceNet,
      })),
      labor: d.labor.map((l) => ({
        id: l.id || 'l',
        catalogItemId: l.catalogItemId ?? null,
        description: l.description,
        costNet: l.costNet,
      })),
      laborDiscountPercent: d.laborDiscountPercent,
      applyIva: d.applyIva,
      ivaRate: d.ivaRate,
      comments: d.comments,
      footerText: d.footerText,
      subtotalPartsNet: 0,
      subtotalLaborNet: 0,
      laborDiscountAmount: 0,
      netTotal: 0,
      ivaAmount: 0,
      total: 0,
      createdAt: '',
      updatedAt: '',
    };
    const pdfBuf = await generateBudgetPdfBuffer(tempBudget, settings);
    const filename = `${safeFolderName(tempBudget.number)}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuf);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error generando PDF.' });
  }
});

apiRouter.get('/budgets/:id/pdf', async (req, res) => {
  const budget = getBudgetById(req.params.id);
  if (!budget) {
    res.status(404).json({ error: 'Presupuesto no encontrado.' });
    return;
  }
  try {
    const pdfBuf = await generateBudgetPdfBuffer(budget, getSettings());
    const filename = `${safeFolderName(budget.number)}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuf);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error generando PDF.' });
  }
});

// ===== TECHNICAL REPORTS & EVIDENCE =====

const reportSchema = z.object({
  id: z.string().optional(),
  number: z.string().max(40).optional().default(''),
  title: z.string().max(100).optional().default('INFORME TÉCNICO'),
  issueDate: z.string().max(20).optional().default(''),
  budgetId: z.string().nullable().optional().default(null),
  budgetNumber: z.string().nullable().optional().default(null),
  clientId: z.string().nullable().optional().default(null),
  clientName: z.string().trim().min(1, 'El nombre del cliente es obligatorio.').max(160),
  clientPhone: z.string().max(60).optional().default(''),
  clientEmail: z.string().max(120).optional().default(''),
  vehicleId: z.string().nullable().optional().default(null),
  vehicleLabel: z.string().max(160).optional().default(''),
  plate: z.string().max(40).optional().default(''),
  mileage: z.number().int().min(0).max(9999999).nullable().optional().default(null),
  hasDriver: z.boolean().optional().default(false),
  driverName: z.string().max(120).optional().default(''),
  driverPhone: z.string().max(60).optional().default(''),
  summary: z.string().max(2000).optional().default(''),
  works: z
    .array(z.object({ id: z.string(), description: z.string().max(400) }))
    .optional()
    .default([]),
  findings: z
    .array(
      z.object({
        id: z.string(),
        severity: z.enum(['info', 'warning', 'critical']),
        location: z.string().max(120),
        note: z.string().max(800),
      })
    )
    .optional()
    .default([]),
  recommendations: z.string().max(2000).optional().default(''),
  footerText: z.string().max(400).optional().default(''),
});

apiRouter.get('/reports/next-number', (_req, res) => {
  res.json({ number: getNextReportNumber() });
});

apiRouter.get('/reports', (_req, res) => {
  res.json(listReports());
});

apiRouter.get('/reports/:id', (req, res) => {
  const r = getReportById(req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Informe no encontrado.' });
    return;
  }
  res.json(r);
});

apiRouter.post('/reports', (req, res) => {
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos del informe inválidos.' });
    return;
  }
  res.status(201).json(saveReport(parsed.data));
});

apiRouter.put('/reports/:id', (req, res) => {
  const parsed = reportSchema.safeParse({ ...req.body, id: req.params.id });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos del informe inválidos.' });
    return;
  }
  res.json(saveReport({ ...parsed.data, id: req.params.id }));
});

apiRouter.delete('/reports/:id', (req, res) => {
  if (!deleteReport(req.params.id)) {
    res.status(404).json({ error: 'Informe no encontrado.' });
    return;
  }
  res.json({ ok: true });
});

apiRouter.post(
  '/reports/:id/evidence',
  uploadMemory.fields([
    { name: 'file', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
  ]),
  (req, res) => {
    const report = getReportById(req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Guarda el informe antes de adjuntar evidencia.' });
      return;
    }

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const file = files?.file?.[0];
    if (!file) {
      res.status(400).json({ error: 'No se recibió ningún archivo.' });
      return;
    }

    let mediaType: 'image' | 'video';
    let ext: string;
    if (ALLOWED_IMAGE_MIME[file.mimetype]) {
      mediaType = 'image';
      ext = ALLOWED_IMAGE_MIME[file.mimetype];
    } else if (ALLOWED_VIDEO_MIME[file.mimetype]) {
      mediaType = 'video';
      ext = ALLOWED_VIDEO_MIME[file.mimetype];
    } else {
      res.status(400).json({
        error: 'Formato no soportado. Usa fotos (PNG/JPG) o videos (MP4/MOV/WebM).',
      });
      return;
    }

    const folder = resolveSafePath(EVIDENCE_DIR, safeFolderName(report.number));
    fs.mkdirSync(folder, { recursive: true });

    const storedName = `${mediaType}_${crypto.randomUUID()}${ext}`;
    fs.writeFileSync(resolveSafePath(folder, storedName), file.buffer);

    let thumbName: string | null = null;
    const thumbFile = files?.thumbnail?.[0];
    if (mediaType === 'video' && thumbFile && ALLOWED_IMAGE_MIME[thumbFile.mimetype]) {
      thumbName = `thumb_${crypto.randomUUID()}.jpg`;
      fs.writeFileSync(resolveSafePath(folder, thumbName), thumbFile.buffer);
    }

    const caption = typeof req.body?.caption === 'string' ? req.body.caption.slice(0, 240) : '';
    const saved = addReportEvidence({
      reportId: report.id,
      fileName: path.basename(file.originalname || storedName).slice(0, 140),
      storedName,
      mediaType,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      caption,
      thumbName,
    });

    res.status(201).json(saved);
  }
);

apiRouter.patch('/reports/:id/evidence/:evidenceId', (req, res) => {
  const caption = typeof req.body?.caption === 'string' ? req.body.caption.slice(0, 240) : '';
  const updated = updateEvidenceCaption(req.params.id, req.params.evidenceId, caption);
  if (!updated) {
    res.status(404).json({ error: 'Evidencia no encontrada.' });
    return;
  }
  res.json(updated);
});

apiRouter.delete('/reports/:id/evidence/:evidenceId', (req, res) => {
  if (!deleteEvidence(req.params.id, req.params.evidenceId)) {
    res.status(404).json({ error: 'Evidencia no encontrada.' });
    return;
  }
  res.json({ ok: true });
});

apiRouter.get('/reports/:id/evidence/:evidenceId/file', (req, res) => {
  const found = getEvidenceById(req.params.id, req.params.evidenceId);
  if (!found) {
    res.status(404).json({ error: 'Archivo no encontrado.' });
    return;
  }
  try {
    const folder = resolveSafePath(EVIDENCE_DIR, safeFolderName(found.report.number));
    const fullPath = resolveSafePath(folder, found.evidence.storedName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Archivo físico no encontrado en disco.' });
      return;
    }
    res.setHeader('Content-Type', found.evidence.mimeType);
    res.sendFile(fullPath);
  } catch {
    res.status(400).json({ error: 'Ruta inválida.' });
  }
});

apiRouter.get('/reports/:id/evidence/:evidenceId/thumb', (req, res) => {
  const found = getEvidenceById(req.params.id, req.params.evidenceId);
  if (!found || !found.evidence.thumbName) {
    res.status(404).json({ error: 'Miniatura no disponible.' });
    return;
  }
  try {
    const folder = resolveSafePath(EVIDENCE_DIR, safeFolderName(found.report.number));
    const fullPath = resolveSafePath(folder, found.evidence.thumbName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Miniatura no encontrada.' });
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.sendFile(fullPath);
  } catch {
    res.status(400).json({ error: 'Ruta inválida.' });
  }
});

apiRouter.get('/reports/:id/pdf', async (req, res) => {
  const report = getReportById(req.params.id);
  if (!report) {
    res.status(404).json({ error: 'Informe no encontrado.' });
    return;
  }
  try {
    const pdfBuf = await generateReportPdfBuffer(report, getSettings());
    const filename = `${safeFolderName(report.number)}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuf);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error generando PDF.' });
  }
});

apiRouter.get('/reports/:id/zip', async (req, res) => {
  const report = getReportById(req.params.id);
  if (!report) {
    res.status(404).json({ error: 'Informe no encontrado.' });
    return;
  }
  try {
    await streamReportZip(res, report, getSettings());
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error generando ZIP.' });
    }
  }
});

// Error handler for multer size limits
apiRouter.use(
  (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'El archivo excede el tamaño máximo permitido (120 MB).' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  }
);
