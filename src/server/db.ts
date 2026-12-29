import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BackupInfo,
  Budget,
  CatalogItem,
  Client,
  ReportEvidence,
  TechnicalReport,
  Vehicle,
  WorkshopSettings,
} from '../shared/types.ts';
import { buildNextCorrelative, calculateBudgetTotals, todayIsoDate } from '../shared/calculations.ts';

export const DATA_DIR = path.resolve(process.cwd(), process.env.GESTOR_DATA_DIR || 'data');
export const DB_PATH = path.join(DATA_DIR, 'gestor_taller.db');
export const LOGOS_DIR = path.join(DATA_DIR, 'logos');
export const EVIDENCE_DIR = path.join(DATA_DIR, 'evidencias');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(LOGOS_DIR, { recursive: true });
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

let dbInstance: Database.Database | null = null;

/** Ensures a resolved path strictly stays inside baseDir (prevents path traversal). */
export function resolveSafePath(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, ...segments);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    throw new Error('Ruta de archivo no permitida.');
  }
  return resolvedTarget;
}

/** Sanitizes a document number or folder name for safe filesystem usage. */
export function safeFolderName(raw: string): string {
  const cleaned = (raw || 'sin-numero').replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.slice(0, 64) || 'doc';
}

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema_portable_sqlite',
    sql: `
      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        workshop_name TEXT NOT NULL DEFAULT 'Taller Mecánico Central',
        rut TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        logo_filename TEXT,
        default_iva_rate REAL NOT NULL DEFAULT 19,
        budget_prefix TEXT NOT NULL DEFAULT 'PRE',
        report_prefix TEXT NOT NULL DEFAULT 'INF',
        default_supplies_net INTEGER NOT NULL DEFAULT 3500,
        default_footer_text TEXT NOT NULL DEFAULT 'Gracias por su confianza. Este presupuesto es válido por 30 días.',
        default_validity_days INTEGER NOT NULL DEFAULT 30,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS clients (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        rut TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_clients_name ON clients(name);

      CREATE TABLE IF NOT EXISTS vehicles (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        brand_model TEXT NOT NULL,
        plate TEXT NOT NULL DEFAULT '',
        year TEXT NOT NULL DEFAULT '',
        vin TEXT NOT NULL DEFAULT '',
        mileage INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_vehicles_client ON vehicles(client_id);
      CREATE INDEX IF NOT EXISTS idx_vehicles_plate ON vehicles(plate);

      CREATE TABLE IF NOT EXISTS catalog_items (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('part', 'labor')),
        sku TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL,
        internal_cost INTEGER,
        net_price INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_catalog_type ON catalog_items(type);

      CREATE TABLE IF NOT EXISTS budgets (
        id TEXT PRIMARY KEY,
        number TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL DEFAULT 'PRESUPUESTO',
        issue_date TEXT NOT NULL,
        validity_days INTEGER NOT NULL DEFAULT 30,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'approved', 'rejected')),

        client_id TEXT,
        client_name TEXT NOT NULL,
        client_rut TEXT NOT NULL DEFAULT '',
        client_address TEXT NOT NULL DEFAULT '',
        client_phone TEXT NOT NULL DEFAULT '',
        client_email TEXT NOT NULL DEFAULT '',

        vehicle_id TEXT,
        vehicle_label TEXT NOT NULL DEFAULT '',
        plate TEXT NOT NULL DEFAULT '',

        has_driver INTEGER NOT NULL DEFAULT 0,
        driver_name TEXT NOT NULL DEFAULT '',
        driver_phone TEXT NOT NULL DEFAULT '',

        supplies_enabled INTEGER NOT NULL DEFAULT 1,
        supplies_fee_net INTEGER NOT NULL DEFAULT 3500,

        labor_discount_percent REAL NOT NULL DEFAULT 0,
        apply_iva INTEGER NOT NULL DEFAULT 1,
        iva_rate REAL NOT NULL DEFAULT 19,

        comments TEXT NOT NULL DEFAULT '',
        footer_text TEXT NOT NULL DEFAULT '',

        subtotal_parts_net INTEGER NOT NULL DEFAULT 0,
        subtotal_labor_net INTEGER NOT NULL DEFAULT 0,
        labor_discount_amount INTEGER NOT NULL DEFAULT 0,
        net_total INTEGER NOT NULL DEFAULT 0,
        iva_amount INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL DEFAULT 0,

        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL,
        FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_budgets_date ON budgets(issue_date DESC);

      CREATE TABLE IF NOT EXISTS budget_items (
        id TEXT PRIMARY KEY,
        budget_id TEXT NOT NULL,
        item_type TEXT NOT NULL CHECK (item_type IN ('part', 'labor')),
        catalog_item_id TEXT,
        description TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 1,
        unit_price_net INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (budget_id) REFERENCES budgets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_budget_items_budget ON budget_items(budget_id);

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        number TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL DEFAULT 'INFORME TÉCNICO',
        issue_date TEXT NOT NULL,
        budget_id TEXT,
        budget_number TEXT,

        client_id TEXT,
        client_name TEXT NOT NULL,
        client_phone TEXT NOT NULL DEFAULT '',
        client_email TEXT NOT NULL DEFAULT '',

        vehicle_id TEXT,
        vehicle_label TEXT NOT NULL DEFAULT '',
        plate TEXT NOT NULL DEFAULT '',
        mileage INTEGER,

        has_driver INTEGER NOT NULL DEFAULT 0,
        driver_name TEXT NOT NULL DEFAULT '',
        driver_phone TEXT NOT NULL DEFAULT '',

        summary TEXT NOT NULL DEFAULT '',
        works_json TEXT NOT NULL DEFAULT '[]',
        findings_json TEXT NOT NULL DEFAULT '[]',
        recommendations TEXT NOT NULL DEFAULT '',
        footer_text TEXT NOT NULL DEFAULT 'Documento técnico de respaldo emitido por el taller.',

        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (budget_id) REFERENCES budgets(id) ON DELETE SET NULL,
        FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL,
        FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_reports_date ON reports(issue_date DESC);

      CREATE TABLE IF NOT EXISTS report_evidence (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        caption TEXT NOT NULL DEFAULT '',
        thumb_name TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_report_evidence_report ON report_evidence(report_id);
    `,
  },
];

function applyMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[];
  const appliedVersions = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (!appliedVersions.has(migration.version)) {
      const tx = db.transaction(() => {
        db.exec(migration.sql);
        db.prepare(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
        ).run(migration.version, migration.name, new Date().toISOString());
      });
      tx();
    }
  }
}

function seedMinimalData(db: Database.Database): void {
  const now = new Date().toISOString();

  // Ensure settings row always exists
  const settingsExists = db.prepare('SELECT id FROM settings WHERE id = 1').get();
  if (!settingsExists) {
    db.prepare(`
      INSERT INTO settings (
        id, workshop_name, rut, address, phone, email, logo_filename,
        default_iva_rate, budget_prefix, report_prefix, default_supplies_net,
        default_footer_text, default_validity_days, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, NULL, 19, 'PRE', 'INF', 3500, ?, 30, ?)
    `).run(
      'Taller Mecánico Central',
      '76.123.456-7',
      'Av. Los Talleres 1450, Providencia, Santiago',
      '+56 9 5555 0140',
      'contacto@tallercentral.cl',
      'Gracias por su confianza. Este presupuesto es válido por 30 días.',
      now
    );
  }

  // Seed minimal demo records ONLY if all core tables are empty
  const clientCount = (db.prepare('SELECT COUNT(*) as c FROM clients').get() as { c: number }).c;
  const catalogCount = (db.prepare('SELECT COUNT(*) as c FROM catalog_items').get() as { c: number }).c;
  const budgetCount = (db.prepare('SELECT COUNT(*) as c FROM budgets').get() as { c: number }).c;

  if (catalogCount === 0) {
    const insertCat = db.prepare(`
      INSERT INTO catalog_items (id, type, sku, description, internal_cost, net_price, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const sampleCatalog: Array<[string, 'part' | 'labor', string, string, number | null, number]> = [
      ['cat-part-1', 'part', 'FIL-AC-01', 'Filtro de aceite', 3200, 5500],
      ['cat-part-2', 'part', 'ACE-5W30', 'Aceite sintético 5W-30 (Litro)', 6500, 10500],
      ['cat-part-3', 'part', 'INS-LIM-01', 'Limpiafrenos en aerosol 500 ml', 2800, 4900],
      ['cat-part-4', 'part', 'FRE-PAS-DEL', 'Juego pastillas de freno delanteras', 24000, 38900],
      ['cat-lab-1', 'labor', 'MO-ACE-01', 'Cambio de aceite y filtro', null, 20000],
      ['cat-lab-2', 'labor', 'MO-FRE-01', 'Reemplazo pastillas y limpieza de mordazas', null, 35000],
      ['cat-lab-3', 'labor', 'MO-DIAG-01', 'Diagnóstico computarizado / escáner', null, 25000],
    ];
    for (const row of sampleCatalog) {
      insertCat.run(row[0], row[1], row[2], row[3], row[4], row[5], now, now);
    }
  }

  if (clientCount === 0) {
    const client1Id = 'cli-demo-1';
    const client2Id = 'cli-demo-2';
    db.prepare(`
      INSERT INTO clients (id, name, rut, address, phone, email, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      client1Id,
      'Julián Segovia',
      '18.456.789-2',
      'Av. Irarrázaval 3210, Ñuñoa',
      '+56 9 1234 5678',
      'julian.segovia@correo.cl',
      'Prefiere confirmación por WhatsApp.',
      now,
      now
    );
    db.prepare(`
      INSERT INTO clients (id, name, rut, address, phone, email, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      client2Id,
      'Camila Herrera',
      '',
      'Las Condes, Santiago',
      '+56 9 8765 4321',
      'camila.herrera@correo.cl',
      '',
      now,
      now
    );

    const insertVehicle = db.prepare(`
      INSERT INTO vehicles (id, client_id, brand_model, plate, year, vin, mileage, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertVehicle.run('veh-demo-1', client1Id, 'Subaru Forester 2.0', 'PXYZ-12', '2019', '', 84500, now);
    insertVehicle.run('veh-demo-2', client1Id, 'Suzuki Vitara 1.6', 'KZRT-34', '2021', '', 42100, now);
    insertVehicle.run('veh-demo-3', client2Id, 'Toyota Corolla Cross', 'AB 123 CD', '2023', '', 21400, now);
  }

  if (budgetCount === 0) {
    const year = new Date().getFullYear();
    const num = `PRE-${year}-001`;
    const budgetId = 'bud-demo-1';
    const totals = calculateBudgetTotals({
      parts: [{ quantity: 1, unitPriceNet: 5500 }],
      labor: [{ costNet: 20000 }],
      suppliesEnabled: true,
      suppliesFeeNet: 3500,
      laborDiscountPercent: 10,
      applyIva: true,
      ivaRate: 19,
    });

    db.prepare(`
      INSERT INTO budgets (
        id, number, title, issue_date, validity_days, status,
        client_id, client_name, client_rut, client_address, client_phone, client_email,
        vehicle_id, vehicle_label, plate,
        has_driver, driver_name, driver_phone,
        supplies_enabled, supplies_fee_net,
        labor_discount_percent, apply_iva, iva_rate,
        comments, footer_text,
        subtotal_parts_net, subtotal_labor_net, labor_discount_amount, net_total, iva_amount, total,
        created_at, updated_at
      ) VALUES (
        ?, ?, 'PRESUPUESTO', ?, 30, 'draft',
        'cli-demo-1', 'Julián Segovia', '18.456.789-2', 'Av. Irarrázaval 3210, Ñuñoa', '+56 9 1234 5678', 'julian.segovia@correo.cl',
        'veh-demo-1', 'Subaru Forester 2.0', 'PXYZ-12',
        0, '', '',
        1, 3500,
        10, 1, 19,
        'Se observó una leve transpiración de aceite en tapa de válvulas.', 'Gracias por su confianza. Este presupuesto es válido por 30 días.',
        ?, ?, ?, ?, ?, ?,
        ?, ?
      )
    `).run(
      budgetId,
      num,
      todayIsoDate(),
      totals.subtotalPartsNet,
      totals.subtotalLaborNet,
      totals.laborDiscountAmount,
      totals.netTotal,
      totals.ivaAmount,
      totals.total,
      now,
      now
    );

    const insertItem = db.prepare(`
      INSERT INTO budget_items (id, budget_id, item_type, catalog_item_id, description, quantity, unit_price_net, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertItem.run('bi-demo-1', budgetId, 'part', 'cat-part-1', 'Filtro de aceite', 1, 5500, 0);
    insertItem.run('bi-demo-2', budgetId, 'labor', 'cat-lab-1', 'Cambio de aceite y filtro', 1, 20000, 0);
  }
}

export function getDb(): Database.Database {
  if (!dbInstance) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    dbInstance = new Database(DB_PATH);
    dbInstance.pragma('journal_mode = WAL');
    dbInstance.pragma('foreign_keys = ON');
    applyMigrations(dbInstance);
    seedMinimalData(dbInstance);
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function getSchemaVersion(): number {
  const db = getDb();
  const row = db.prepare('SELECT MAX(version) as v FROM schema_migrations').get() as { v: number | null };
  return row?.v ?? 0;
}

// ==================== SETTINGS ====================

export function getSettings(): WorkshopSettings {
  const db = getDb();
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown>;
  const logoFilename = (row.logo_filename as string | null) || null;
  return {
    id: 1,
    workshopName: String(row.workshop_name ?? ''),
    rut: String(row.rut ?? ''),
    address: String(row.address ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    logoFilename,
    logoUrl: logoFilename ? `/api/settings/logo/${encodeURIComponent(logoFilename)}` : null,
    defaultIvaRate: Number(row.default_iva_rate ?? 19),
    budgetPrefix: String(row.budget_prefix ?? 'PRE'),
    reportPrefix: String(row.report_prefix ?? 'INF'),
    defaultSuppliesNet: Number(row.default_supplies_net ?? 3500),
    defaultFooterText: String(row.default_footer_text ?? ''),
    defaultValidityDays: Number(row.default_validity_days ?? 30),
    dbPath: DB_PATH,
    evidenceDir: EVIDENCE_DIR,
    schemaVersion: getSchemaVersion(),
    updatedAt: String(row.updated_at ?? ''),
  };
}

export function updateSettings(patch: Partial<WorkshopSettings>): WorkshopSettings {
  const db = getDb();
  const current = getSettings();
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE settings SET
      workshop_name = ?,
      rut = ?,
      address = ?,
      phone = ?,
      email = ?,
      default_iva_rate = ?,
      budget_prefix = ?,
      report_prefix = ?,
      default_supplies_net = ?,
      default_footer_text = ?,
      default_validity_days = ?,
      updated_at = ?
    WHERE id = 1
  `).run(
    patch.workshopName ?? current.workshopName,
    patch.rut ?? current.rut,
    patch.address ?? current.address,
    patch.phone ?? current.phone,
    patch.email ?? current.email,
    patch.defaultIvaRate ?? current.defaultIvaRate,
    (patch.budgetPrefix ?? current.budgetPrefix).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'PRE',
    (patch.reportPrefix ?? current.reportPrefix).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'INF',
    Math.max(0, Math.round(patch.defaultSuppliesNet ?? current.defaultSuppliesNet)),
    patch.defaultFooterText ?? current.defaultFooterText,
    Math.max(1, Math.round(patch.defaultValidityDays ?? current.defaultValidityDays)),
    now
  );

  return getSettings();
}

export function setSettingsLogo(filename: string | null): WorkshopSettings {
  const db = getDb();
  const prev = getSettings().logoFilename;
  if (prev && prev !== filename) {
    try {
      const oldPath = resolveSafePath(LOGOS_DIR, prev);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    } catch {
      // Ignore cleanup errors
    }
  }
  db.prepare('UPDATE settings SET logo_filename = ?, updated_at = ? WHERE id = 1').run(
    filename,
    new Date().toISOString()
  );
  return getSettings();
}

// ==================== CLIENTS & VEHICLES ====================

function mapVehicleRow(row: Record<string, unknown>): Vehicle {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    brandModel: String(row.brand_model),
    plate: String(row.plate ?? ''),
    year: String(row.year ?? ''),
    vin: String(row.vin ?? ''),
    mileage: row.mileage === null || row.mileage === undefined ? null : Number(row.mileage),
    createdAt: String(row.created_at),
  };
}

export function listClients(): Client[] {
  const db = getDb();
  const clientRows = db.prepare('SELECT * FROM clients ORDER BY name COLLATE NOCASE ASC').all() as Record<string, unknown>[];
  const vehicleRows = db.prepare('SELECT * FROM vehicles ORDER BY created_at ASC').all() as Record<string, unknown>[];
  const vehiclesByClient = new Map<string, Vehicle[]>();
  for (const vr of vehicleRows) {
    const v = mapVehicleRow(vr);
    const list = vehiclesByClient.get(v.clientId) ?? [];
    list.push(v);
    vehiclesByClient.set(v.clientId, list);
  }
  return clientRows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    rut: String(row.rut ?? ''),
    address: String(row.address ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    notes: String(row.notes ?? ''),
    vehicles: vehiclesByClient.get(String(row.id)) ?? [],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

export function getClientById(id: string): Client | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM clients WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const vRows = db.prepare('SELECT * FROM vehicles WHERE client_id = ? ORDER BY created_at ASC').all(id) as Record<string, unknown>[];
  return {
    id: String(row.id),
    name: String(row.name),
    rut: String(row.rut ?? ''),
    address: String(row.address ?? ''),
    phone: String(row.phone ?? ''),
    email: String(row.email ?? ''),
    notes: String(row.notes ?? ''),
    vehicles: vRows.map(mapVehicleRow),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function createClient(data: {
  name: string;
  rut?: string;
  address?: string;
  phone?: string;
  email?: string;
  notes?: string;
}): Client {
  const db = getDb();
  const id = `cli-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO clients (id, name, rut, address, phone, email, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    data.name.trim(),
    (data.rut ?? '').trim(),
    (data.address ?? '').trim(),
    (data.phone ?? '').trim(),
    (data.email ?? '').trim(),
    (data.notes ?? '').trim(),
    now,
    now
  );
  return getClientById(id)!;
}

export function updateClient(
  id: string,
  data: { name: string; rut?: string; address?: string; phone?: string; email?: string; notes?: string }
): Client | null {
  const db = getDb();
  const existing = getClientById(id);
  if (!existing) return null;
  db.prepare(`
    UPDATE clients SET name = ?, rut = ?, address = ?, phone = ?, email = ?, notes = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.name.trim(),
    (data.rut ?? '').trim(),
    (data.address ?? '').trim(),
    (data.phone ?? '').trim(),
    (data.email ?? '').trim(),
    (data.notes ?? '').trim(),
    new Date().toISOString(),
    id
  );
  return getClientById(id);
}

export function deleteClient(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM clients WHERE id = ?').run(id);
  return res.changes > 0;
}

export function createVehicle(
  clientId: string,
  data: { brandModel: string; plate?: string; year?: string; vin?: string; mileage?: number | null }
): Vehicle | null {
  const db = getDb();
  if (!getClientById(clientId)) return null;
  const id = `veh-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO vehicles (id, client_id, brand_model, plate, year, vin, mileage, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    clientId,
    data.brandModel.trim(),
    (data.plate ?? '').trim(),
    (data.year ?? '').trim(),
    (data.vin ?? '').trim(),
    data.mileage ?? null,
    now
  );
  const row = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown>;
  return mapVehicleRow(row);
}

export function updateVehicle(
  id: string,
  data: { brandModel: string; plate?: string; year?: string; vin?: string; mileage?: number | null }
): Vehicle | null {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) return null;
  db.prepare(`
    UPDATE vehicles SET brand_model = ?, plate = ?, year = ?, vin = ?, mileage = ?
    WHERE id = ?
  `).run(
    data.brandModel.trim(),
    (data.plate ?? '').trim(),
    (data.year ?? '').trim(),
    (data.vin ?? '').trim(),
    data.mileage ?? null,
    id
  );
  const row = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown>;
  return mapVehicleRow(row);
}

export function deleteVehicle(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM vehicles WHERE id = ?').run(id);
  return res.changes > 0;
}

// ==================== CATALOG ====================

function mapCatalogRow(row: Record<string, unknown>): CatalogItem {
  return {
    id: String(row.id),
    type: row.type === 'labor' ? 'labor' : 'part',
    sku: String(row.sku ?? ''),
    description: String(row.description),
    internalCost: row.internal_cost === null || row.internal_cost === undefined ? null : Number(row.internal_cost),
    netPrice: Number(row.net_price ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listCatalogItems(): CatalogItem[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM catalog_items ORDER BY description COLLATE NOCASE ASC').all() as Record<string, unknown>[];
  return rows.map(mapCatalogRow);
}

export function createCatalogItem(data: {
  type: 'part' | 'labor';
  sku?: string;
  description: string;
  internalCost?: number | null;
  netPrice: number;
}): CatalogItem {
  const db = getDb();
  const id = `cat-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO catalog_items (id, type, sku, description, internal_cost, net_price, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    data.type,
    (data.sku ?? '').trim(),
    data.description.trim(),
    data.internalCost === null || data.internalCost === undefined ? null : Math.max(0, Math.round(data.internalCost)),
    Math.max(0, Math.round(data.netPrice)),
    now,
    now
  );
  const row = db.prepare('SELECT * FROM catalog_items WHERE id = ?').get(id) as Record<string, unknown>;
  return mapCatalogRow(row);
}

export function updateCatalogItem(
  id: string,
  data: { type: 'part' | 'labor'; sku?: string; description: string; internalCost?: number | null; netPrice: number }
): CatalogItem | null {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM catalog_items WHERE id = ?').get(id);
  if (!existing) return null;
  db.prepare(`
    UPDATE catalog_items SET type = ?, sku = ?, description = ?, internal_cost = ?, net_price = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.type,
    (data.sku ?? '').trim(),
    data.description.trim(),
    data.internalCost === null || data.internalCost === undefined ? null : Math.max(0, Math.round(data.internalCost)),
    Math.max(0, Math.round(data.netPrice)),
    new Date().toISOString(),
    id
  );
  const row = db.prepare('SELECT * FROM catalog_items WHERE id = ?').get(id) as Record<string, unknown>;
  return mapCatalogRow(row);
}

export function deleteCatalogItem(id: string): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM catalog_items WHERE id = ?').run(id).changes > 0;
}

// ==================== BUDGETS ====================

export function getNextBudgetNumber(): string {
  const db = getDb();
  const settings = getSettings();
  const year = new Date().getFullYear();
  const rows = db.prepare('SELECT number FROM budgets').all() as { number: string }[];
  return buildNextCorrelative(settings.budgetPrefix, year, rows.map((r) => r.number));
}

function hydrateBudget(row: Record<string, unknown>): Budget {
  const db = getDb();
  const items = db
    .prepare('SELECT * FROM budget_items WHERE budget_id = ? ORDER BY sort_order ASC')
    .all(String(row.id)) as Record<string, unknown>[];

  const parts = items
    .filter((i) => i.item_type === 'part')
    .map((i) => ({
      id: String(i.id),
      catalogItemId: i.catalog_item_id ? String(i.catalog_item_id) : null,
      description: String(i.description),
      quantity: Number(i.quantity),
      unitPriceNet: Number(i.unit_price_net),
    }));

  const labor = items
    .filter((i) => i.item_type === 'labor')
    .map((i) => ({
      id: String(i.id),
      catalogItemId: i.catalog_item_id ? String(i.catalog_item_id) : null,
      description: String(i.description),
      costNet: Number(i.unit_price_net),
    }));

  return {
    id: String(row.id),
    number: String(row.number),
    title: String(row.title ?? 'PRESUPUESTO'),
    issueDate: String(row.issue_date),
    validityDays: Number(row.validity_days ?? 30),
    status: (row.status as Budget['status']) ?? 'draft',
    clientId: row.client_id ? String(row.client_id) : null,
    clientName: String(row.client_name),
    clientRut: String(row.client_rut ?? ''),
    clientAddress: String(row.client_address ?? ''),
    clientPhone: String(row.client_phone ?? ''),
    clientEmail: String(row.client_email ?? ''),
    vehicleId: row.vehicle_id ? String(row.vehicle_id) : null,
    vehicleLabel: String(row.vehicle_label ?? ''),
    plate: String(row.plate ?? ''),
    hasDriver: Boolean(row.has_driver),
    driverName: String(row.driver_name ?? ''),
    driverPhone: String(row.driver_phone ?? ''),
    suppliesEnabled: Boolean(row.supplies_enabled),
    suppliesFeeNet: Number(row.supplies_fee_net ?? 0),
    parts,
    labor,
    laborDiscountPercent: Number(row.labor_discount_percent ?? 0),
    applyIva: Boolean(row.apply_iva),
    ivaRate: Number(row.iva_rate ?? 19),
    comments: String(row.comments ?? ''),
    footerText: String(row.footer_text ?? ''),
    subtotalPartsNet: Number(row.subtotal_parts_net ?? 0),
    subtotalLaborNet: Number(row.subtotal_labor_net ?? 0),
    laborDiscountAmount: Number(row.labor_discount_amount ?? 0),
    netTotal: Number(row.net_total ?? 0),
    ivaAmount: Number(row.iva_amount ?? 0),
    total: Number(row.total ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listBudgets(): Budget[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM budgets ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];
  return rows.map(hydrateBudget);
}

export function getBudgetById(id: string): Budget | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM budgets WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? hydrateBudget(row) : null;
}

export function saveBudget(input: Omit<Budget, 'id' | 'subtotalPartsNet' | 'subtotalLaborNet' | 'laborDiscountAmount' | 'netTotal' | 'ivaAmount' | 'total' | 'createdAt' | 'updatedAt'> & { id?: string }): Budget {
  const db = getDb();
  const now = new Date().toISOString();
  const id = input.id && getBudgetById(input.id) ? input.id : `bud-${crypto.randomUUID()}`;
  const isUpdate = Boolean(input.id && getBudgetById(input.id));

  // Ensure correlative is unique on new inserts
  let docNumber = (input.number || '').trim();
  if (!docNumber) {
    docNumber = getNextBudgetNumber();
  }
  if (!isUpdate) {
    const clash = db.prepare('SELECT id FROM budgets WHERE number = ?').get(docNumber);
    if (clash) {
      docNumber = getNextBudgetNumber();
    }
  }

  const totals = calculateBudgetTotals({
    parts: input.parts,
    labor: input.labor,
    suppliesEnabled: input.suppliesEnabled,
    suppliesFeeNet: input.suppliesFeeNet,
    laborDiscountPercent: input.laborDiscountPercent,
    applyIva: input.applyIva,
    ivaRate: input.ivaRate,
  });

  // Verify foreign keys exist to keep SQLite FK integrity happy
  const validClientId =
    input.clientId && db.prepare('SELECT id FROM clients WHERE id = ?').get(input.clientId)
      ? input.clientId
      : null;
  const validVehicleId =
    input.vehicleId && db.prepare('SELECT id FROM vehicles WHERE id = ?').get(input.vehicleId)
      ? input.vehicleId
      : null;

  const tx = db.transaction(() => {
    if (isUpdate) {
      db.prepare(`
        UPDATE budgets SET
          number = ?, title = ?, issue_date = ?, validity_days = ?, status = ?,
          client_id = ?, client_name = ?, client_rut = ?, client_address = ?, client_phone = ?, client_email = ?,
          vehicle_id = ?, vehicle_label = ?, plate = ?,
          has_driver = ?, driver_name = ?, driver_phone = ?,
          supplies_enabled = ?, supplies_fee_net = ?,
          labor_discount_percent = ?, apply_iva = ?, iva_rate = ?,
          comments = ?, footer_text = ?,
          subtotal_parts_net = ?, subtotal_labor_net = ?, labor_discount_amount = ?, net_total = ?, iva_amount = ?, total = ?,
          updated_at = ?
        WHERE id = ?
      `).run(
        docNumber,
        input.title.trim() || 'PRESUPUESTO',
        input.issueDate || todayIsoDate(),
        Math.max(1, Math.round(input.validityDays || 30)),
        input.status || 'draft',
        validClientId,
        input.clientName.trim(),
        (input.clientRut || '').trim(),
        (input.clientAddress || '').trim(),
        (input.clientPhone || '').trim(),
        (input.clientEmail || '').trim(),
        validVehicleId,
        (input.vehicleLabel || '').trim(),
        (input.plate || '').trim(),
        input.hasDriver ? 1 : 0,
        (input.driverName || '').trim(),
        (input.driverPhone || '').trim(),
        input.suppliesEnabled ? 1 : 0,
        Math.max(0, Math.round(input.suppliesFeeNet || 0)),
        totals.laborDiscountPercent,
        input.applyIva ? 1 : 0,
        totals.ivaRate,
        input.comments || '',
        input.footerText || '',
        totals.subtotalPartsNet,
        totals.subtotalLaborNet,
        totals.laborDiscountAmount,
        totals.netTotal,
        totals.ivaAmount,
        totals.total,
        now,
        id
      );
      db.prepare('DELETE FROM budget_items WHERE budget_id = ?').run(id);
    } else {
      db.prepare(`
        INSERT INTO budgets (
          id, number, title, issue_date, validity_days, status,
          client_id, client_name, client_rut, client_address, client_phone, client_email,
          vehicle_id, vehicle_label, plate,
          has_driver, driver_name, driver_phone,
          supplies_enabled, supplies_fee_net,
          labor_discount_percent, apply_iva, iva_rate,
          comments, footer_text,
          subtotal_parts_net, subtotal_labor_net, labor_discount_amount, net_total, iva_amount, total,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        docNumber,
        input.title.trim() || 'PRESUPUESTO',
        input.issueDate || todayIsoDate(),
        Math.max(1, Math.round(input.validityDays || 30)),
        input.status || 'draft',
        validClientId,
        input.clientName.trim(),
        (input.clientRut || '').trim(),
        (input.clientAddress || '').trim(),
        (input.clientPhone || '').trim(),
        (input.clientEmail || '').trim(),
        validVehicleId,
        (input.vehicleLabel || '').trim(),
        (input.plate || '').trim(),
        input.hasDriver ? 1 : 0,
        (input.driverName || '').trim(),
        (input.driverPhone || '').trim(),
        input.suppliesEnabled ? 1 : 0,
        Math.max(0, Math.round(input.suppliesFeeNet || 0)),
        totals.laborDiscountPercent,
        input.applyIva ? 1 : 0,
        totals.ivaRate,
        input.comments || '',
        input.footerText || '',
        totals.subtotalPartsNet,
        totals.subtotalLaborNet,
        totals.laborDiscountAmount,
        totals.netTotal,
        totals.ivaAmount,
        totals.total,
        now,
        now
      );
    }

    const insertItem = db.prepare(`
      INSERT INTO budget_items (id, budget_id, item_type, catalog_item_id, description, quantity, unit_price_net, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    input.parts.forEach((part, idx) => {
      insertItem.run(
        `bi-${crypto.randomUUID()}`,
        id,
        'part',
        part.catalogItemId || null,
        part.description.trim(),
        Math.max(0, Number(part.quantity || 0)),
        Math.max(0, Math.round(Number(part.unitPriceNet || 0))),
        idx
      );
    });

    input.labor.forEach((lab, idx) => {
      insertItem.run(
        `bi-${crypto.randomUUID()}`,
        id,
        'labor',
        lab.catalogItemId || null,
        lab.description.trim(),
        1,
        Math.max(0, Math.round(Number(lab.costNet || 0))),
        idx
      );
    });
  });

  tx();
  return getBudgetById(id)!;
}

export function deleteBudget(id: string): boolean {
  const db = getDb();
  return db.prepare('DELETE FROM budgets WHERE id = ?').run(id).changes > 0;
}

// ==================== TECHNICAL REPORTS & EVIDENCE ====================

export function getNextReportNumber(): string {
  const db = getDb();
  const settings = getSettings();
  const year = new Date().getFullYear();
  const rows = db.prepare('SELECT number FROM reports').all() as { number: string }[];
  return buildNextCorrelative(settings.reportPrefix, year, rows.map((r) => r.number));
}

function mapEvidenceRow(row: Record<string, unknown>, reportId: string): ReportEvidence {
  const id = String(row.id);
  const thumbName = row.thumb_name ? String(row.thumb_name) : null;
  return {
    id,
    reportId,
    fileName: String(row.file_name),
    storedName: String(row.stored_name),
    mediaType: row.media_type === 'video' ? 'video' : 'image',
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    caption: String(row.caption ?? ''),
    thumbName,
    fileUrl: `/api/reports/${encodeURIComponent(reportId)}/evidence/${encodeURIComponent(id)}/file`,
    thumbUrl: thumbName
      ? `/api/reports/${encodeURIComponent(reportId)}/evidence/${encodeURIComponent(id)}/thumb`
      : null,
    createdAt: String(row.created_at),
  };
}

function hydrateReport(row: Record<string, unknown>): TechnicalReport {
  const db = getDb();
  const id = String(row.id);
  const evRows = db
    .prepare('SELECT * FROM report_evidence WHERE report_id = ? ORDER BY created_at ASC')
    .all(id) as Record<string, unknown>[];

  let works = [];
  let findings = [];
  try {
    works = JSON.parse(String(row.works_json || '[]'));
  } catch {
    works = [];
  }
  try {
    findings = JSON.parse(String(row.findings_json || '[]'));
  } catch {
    findings = [];
  }

  return {
    id,
    number: String(row.number),
    title: String(row.title ?? 'INFORME TÉCNICO'),
    issueDate: String(row.issue_date),
    budgetId: row.budget_id ? String(row.budget_id) : null,
    budgetNumber: row.budget_number ? String(row.budget_number) : null,
    clientId: row.client_id ? String(row.client_id) : null,
    clientName: String(row.client_name),
    clientPhone: String(row.client_phone ?? ''),
    clientEmail: String(row.client_email ?? ''),
    vehicleId: row.vehicle_id ? String(row.vehicle_id) : null,
    vehicleLabel: String(row.vehicle_label ?? ''),
    plate: String(row.plate ?? ''),
    mileage: row.mileage === null || row.mileage === undefined ? null : Number(row.mileage),
    hasDriver: Boolean(row.has_driver),
    driverName: String(row.driver_name ?? ''),
    driverPhone: String(row.driver_phone ?? ''),
    summary: String(row.summary ?? ''),
    works: Array.isArray(works) ? works : [],
    findings: Array.isArray(findings) ? findings : [],
    recommendations: String(row.recommendations ?? ''),
    footerText: String(row.footer_text ?? ''),
    evidence: evRows.map((er) => mapEvidenceRow(er, id)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listReports(): TechnicalReport[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM reports ORDER BY created_at DESC').all() as Record<string, unknown>[];
  return rows.map(hydrateReport);
}

export function getReportById(id: string): TechnicalReport | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? hydrateReport(row) : null;
}

export function saveReport(input: Omit<TechnicalReport, 'id' | 'evidence' | 'createdAt' | 'updatedAt'> & { id?: string }): TechnicalReport {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = input.id ? getReportById(input.id) : null;
  const id = existing ? existing.id : `inf-${crypto.randomUUID()}`;

  let docNumber = (input.number || '').trim() || getNextReportNumber();
  if (!existing) {
    const clash = db.prepare('SELECT id FROM reports WHERE number = ?').get(docNumber);
    if (clash) docNumber = getNextReportNumber();
  }

  const validBudgetId =
    input.budgetId && db.prepare('SELECT id FROM budgets WHERE id = ?').get(input.budgetId)
      ? input.budgetId
      : null;
  const validClientId =
    input.clientId && db.prepare('SELECT id FROM clients WHERE id = ?').get(input.clientId)
      ? input.clientId
      : null;
  const validVehicleId =
    input.vehicleId && db.prepare('SELECT id FROM vehicles WHERE id = ?').get(input.vehicleId)
      ? input.vehicleId
      : null;

  if (existing) {
    db.prepare(`
      UPDATE reports SET
        number = ?, title = ?, issue_date = ?, budget_id = ?, budget_number = ?,
        client_id = ?, client_name = ?, client_phone = ?, client_email = ?,
        vehicle_id = ?, vehicle_label = ?, plate = ?, mileage = ?,
        has_driver = ?, driver_name = ?, driver_phone = ?,
        summary = ?, works_json = ?, findings_json = ?, recommendations = ?, footer_text = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      docNumber,
      input.title.trim() || 'INFORME TÉCNICO',
      input.issueDate || todayIsoDate(),
      validBudgetId,
      input.budgetNumber || null,
      validClientId,
      input.clientName.trim(),
      (input.clientPhone || '').trim(),
      (input.clientEmail || '').trim(),
      validVehicleId,
      (input.vehicleLabel || '').trim(),
      (input.plate || '').trim(),
      input.mileage === null || input.mileage === undefined ? null : Math.max(0, Math.round(input.mileage)),
      input.hasDriver ? 1 : 0,
      (input.driverName || '').trim(),
      (input.driverPhone || '').trim(),
      input.summary || '',
      JSON.stringify(input.works || []),
      JSON.stringify(input.findings || []),
      input.recommendations || '',
      input.footerText || '',
      now,
      id
    );
  } else {
    db.prepare(`
      INSERT INTO reports (
        id, number, title, issue_date, budget_id, budget_number,
        client_id, client_name, client_phone, client_email,
        vehicle_id, vehicle_label, plate, mileage,
        has_driver, driver_name, driver_phone,
        summary, works_json, findings_json, recommendations, footer_text,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      docNumber,
      input.title.trim() || 'INFORME TÉCNICO',
      input.issueDate || todayIsoDate(),
      validBudgetId,
      input.budgetNumber || null,
      validClientId,
      input.clientName.trim(),
      (input.clientPhone || '').trim(),
      (input.clientEmail || '').trim(),
      validVehicleId,
      (input.vehicleLabel || '').trim(),
      (input.plate || '').trim(),
      input.mileage === null || input.mileage === undefined ? null : Math.max(0, Math.round(input.mileage)),
      input.hasDriver ? 1 : 0,
      (input.driverName || '').trim(),
      (input.driverPhone || '').trim(),
      input.summary || '',
      JSON.stringify(input.works || []),
      JSON.stringify(input.findings || []),
      input.recommendations || '',
      input.footerText || '',
      now,
      now
    );
  }

  // Ensure evidence folder exists for this report
  const reportDir = resolveSafePath(EVIDENCE_DIR, safeFolderName(docNumber));
  fs.mkdirSync(reportDir, { recursive: true });

  return getReportById(id)!;
}

export function deleteReport(id: string): boolean {
  const report = getReportById(id);
  if (!report) return false;
  const db = getDb();
  const res = db.prepare('DELETE FROM reports WHERE id = ?').run(id);
  if (res.changes > 0) {
    try {
      const folder = resolveSafePath(EVIDENCE_DIR, safeFolderName(report.number));
      if (fs.existsSync(folder)) fs.rmSync(folder, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
    return true;
  }
  return false;
}

export function addReportEvidence(data: {
  reportId: string;
  fileName: string;
  storedName: string;
  mediaType: 'image' | 'video';
  mimeType: string;
  sizeBytes: number;
  caption: string;
  thumbName: string | null;
}): ReportEvidence {
  const db = getDb();
  const id = `ev-${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO report_evidence (id, report_id, file_name, stored_name, media_type, mime_type, size_bytes, caption, thumb_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    data.reportId,
    data.fileName,
    data.storedName,
    data.mediaType,
    data.mimeType,
    data.sizeBytes,
    data.caption,
    data.thumbName,
    now
  );
  const row = db.prepare('SELECT * FROM report_evidence WHERE id = ?').get(id) as Record<string, unknown>;
  return mapEvidenceRow(row, data.reportId);
}

export function getEvidenceById(reportId: string, evidenceId: string): { evidence: ReportEvidence; report: TechnicalReport } | null {
  const db = getDb();
  const report = getReportById(reportId);
  if (!report) return null;
  const row = db
    .prepare('SELECT * FROM report_evidence WHERE id = ? AND report_id = ?')
    .get(evidenceId, reportId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return { evidence: mapEvidenceRow(row, reportId), report };
}

export function updateEvidenceCaption(reportId: string, evidenceId: string, caption: string): ReportEvidence | null {
  const db = getDb();
  const existing = getEvidenceById(reportId, evidenceId);
  if (!existing) return null;
  db.prepare('UPDATE report_evidence SET caption = ? WHERE id = ? AND report_id = ?').run(
    caption.trim(),
    evidenceId,
    reportId
  );
  return getEvidenceById(reportId, evidenceId)?.evidence ?? null;
}

export function deleteEvidence(reportId: string, evidenceId: string): boolean {
  const found = getEvidenceById(reportId, evidenceId);
  if (!found) return false;
  const db = getDb();
  db.prepare('DELETE FROM report_evidence WHERE id = ? AND report_id = ?').run(evidenceId, reportId);
  const folder = resolveSafePath(EVIDENCE_DIR, safeFolderName(found.report.number));
  try {
    const filePath = resolveSafePath(folder, found.evidence.storedName);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    if (found.evidence.thumbName) {
      const thumbPath = resolveSafePath(folder, found.evidence.thumbName);
      if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
    }
  } catch {
    // Ignore cleanup errors
  }
  return true;
}

// ==================== BACKUP & INFO ====================

export function getBackupInfo(): BackupInfo {
  const db = getDb();
  const sizeBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  return {
    dbPath: DB_PATH,
    evidenceDir: EVIDENCE_DIR,
    sizeBytes,
    schemaVersion: getSchemaVersion(),
    counts: {
      clients: (db.prepare('SELECT COUNT(*) as c FROM clients').get() as { c: number }).c,
      vehicles: (db.prepare('SELECT COUNT(*) as c FROM vehicles').get() as { c: number }).c,
      catalogItems: (db.prepare('SELECT COUNT(*) as c FROM catalog_items').get() as { c: number }).c,
      budgets: (db.prepare('SELECT COUNT(*) as c FROM budgets').get() as { c: number }).c,
      reports: (db.prepare('SELECT COUNT(*) as c FROM reports').get() as { c: number }).c,
      evidenceFiles: (db.prepare('SELECT COUNT(*) as c FROM report_evidence').get() as { c: number }).c,
    },
  };
}

export async function createDatabaseBackupFile(): Promise<string> {
  const db = getDb();
  const tempPath = resolveSafePath(DATA_DIR, `backup-${crypto.randomUUID()}.db`);
  await db.backup(tempPath);
  return tempPath;
}

export function restoreDatabaseFromBuffer(buffer: Buffer): BackupInfo {
  const header = buffer.subarray(0, 16).toString('utf8');
  if (header !== 'SQLite format 3\0') {
    throw new Error('El archivo no es una base de datos SQLite válida.');
  }

  // Test opening uploaded DB in a temp path before replacing
  const tempPath = resolveSafePath(DATA_DIR, `restore-check-${crypto.randomUUID()}.db`);
  fs.writeFileSync(tempPath, buffer);
  let testDb: Database.Database | null = null;
  try {
    testDb = new Database(tempPath, { readonly: true });
    testDb.pragma('integrity_check');
  } catch {
    if (testDb) testDb.close();
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw new Error('No se pudo verificar la integridad de la base de datos subida.');
  } finally {
    if (testDb) testDb.close();
  }

  closeDb();
  const prevBackup = resolveSafePath(DATA_DIR, 'gestor_taller.prev.db');
  if (fs.existsSync(DB_PATH)) {
    fs.copyFileSync(DB_PATH, prevBackup);
  }
  // Remove WAL/SHM sidecar files before swapping
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = DB_PATH + suffix;
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  }
  fs.renameSync(tempPath, DB_PATH);

  // Reopen & apply any forward migrations
  getDb();
  return getBackupInfo();
}
