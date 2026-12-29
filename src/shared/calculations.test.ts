import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNextCorrelative,
  calculateBudgetTotals,
  formatCLP,
  formatDriverLine,
  formatSpanishDate,
} from './calculations';

test('discount applies exclusively to labor, never to parts or base supplies', () => {
  const totals = calculateBudgetTotals({
    parts: [{ quantity: 2, unitPriceNet: 10000 }], // 20000
    labor: [{ costNet: 50000 }], // 50000
    suppliesEnabled: true,
    suppliesFeeNet: 3500, // base supplies MUST NOT receive labor discount
    laborDiscountPercent: 10, // -5000 ONLY on labor
    applyIva: true,
    ivaRate: 19,
  });

  assert.equal(totals.subtotalPartsNet, 20000);
  assert.equal(totals.suppliesNetApplied, 3500);
  assert.equal(totals.subtotalLaborNet, 50000);
  assert.equal(totals.laborDiscountAmount, 5000);
  assert.equal(totals.laborNetAfterDiscount, 45000);
  assert.equal(totals.netTotal, 20000 + 3500 + 45000); // 68500
  assert.equal(totals.ivaAmount, Math.round(68500 * 0.19)); // 13015
  assert.equal(totals.total, 68500 + 13015); // 81515
});

test('disabling supplies removes base supplies from net total and IVA', () => {
  const totals = calculateBudgetTotals({
    parts: [{ quantity: 1, unitPriceNet: 5500 }],
    labor: [{ costNet: 20000 }],
    suppliesEnabled: false,
    suppliesFeeNet: 4000,
    laborDiscountPercent: 10,
    applyIva: true,
    ivaRate: 19,
  });

  assert.equal(totals.suppliesNetApplied, 0);
  assert.equal(totals.laborDiscountAmount, 2000);
  assert.equal(totals.netTotal, 23500);
  assert.equal(totals.ivaAmount, 4465);
  assert.equal(totals.total, 27965);
});

test('turning IVA off returns net total unchanged', () => {
  const totals = calculateBudgetTotals({
    parts: [{ quantity: 1, unitPriceNet: 15000 }],
    labor: [{ costNet: 30000 }],
    suppliesEnabled: true,
    suppliesFeeNet: 3000,
    laborDiscountPercent: 0,
    applyIva: false,
    ivaRate: 19,
  });

  assert.equal(totals.netTotal, 48000);
  assert.equal(totals.ivaAmount, 0);
  assert.equal(totals.total, 48000);
});

test('clamps invalid or out-of-range discounts and negative amounts safely', () => {
  const totals = calculateBudgetTotals({
    parts: [{ quantity: -2, unitPriceNet: 5000 }],
    labor: [{ costNet: 10000 }],
    suppliesEnabled: true,
    suppliesFeeNet: -500,
    laborDiscountPercent: 150,
    applyIva: true,
    ivaRate: 19,
  });

  assert.equal(totals.subtotalPartsNet, 0);
  assert.equal(totals.suppliesNetApplied, 0);
  assert.equal(totals.laborDiscountPercent, 100);
  assert.equal(totals.laborDiscountAmount, 10000);
  assert.equal(totals.netTotal, 0);
  assert.equal(totals.total, 0);
});

test('buildNextCorrelative increments per prefix and year without overwriting', () => {
  assert.equal(buildNextCorrelative('PRE', 2026, []), 'PRE-2026-001');
  assert.equal(
    buildNextCorrelative('PRE', 2026, ['PRE-2026-001', 'PRE-2026-004', 'PRE-2025-099']),
    'PRE-2026-005'
  );
  assert.equal(
    buildNextCorrelative('INF', 2026, ['PRE-2026-012', 'INF-2026-002']),
    'INF-2026-003'
  );
});

test('formatDriverLine formats cleanly only when active', () => {
  assert.equal(formatDriverLine(false, 'Carlos Perez', '+56 9 1111 2222'), null);
  assert.equal(formatDriverLine(true, '', ''), null);
  assert.equal(
    formatDriverLine(true, 'Carlos Perez', '+56 9 1111 2222'),
    'Entregado por: Carlos Perez — +56 9 1111 2222'
  );
  assert.equal(formatDriverLine(true, 'Carlos Perez', ''), 'Entregado por: Carlos Perez');
});

test('formatCLP and formatSpanishDate produce deterministic output', () => {
  assert.equal(formatCLP(27965), '$27.965');
  assert.equal(formatCLP(-2000), '-$2.000');
  assert.equal(formatSpanishDate('2026-12-29'), '29 de diciembre de 2026');
});
