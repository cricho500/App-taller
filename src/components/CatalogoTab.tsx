import { useMemo, useState } from 'react';
import { Pencil, Search, Trash2 } from 'lucide-react';
import type { CatalogItem, CatalogItemType } from '../shared/types';
import { formatCLP, normalizeSearchText } from '../shared/calculations';
import { api } from '../lib/api';

interface CatalogoTabProps {
  catalog: CatalogItem[];
  onCatalogChanged: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function CatalogoTab({ catalog, onCatalogChanged, onNotify }: CatalogoTabProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [sku, setSku] = useState('');
  const [internalCost, setInternalCost] = useState('');
  const [netPrice, setNetPrice] = useState('0');
  const [type, setType] = useState<CatalogItemType>('part');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = normalizeSearchText(search);
    if (!q) return catalog;
    return catalog.filter(
      (i) =>
        normalizeSearchText(i.description).includes(q) ||
        normalizeSearchText(i.sku).includes(q)
    );
  }, [catalog, search]);

  const parts = useMemo(() => filtered.filter((i) => i.type === 'part'), [filtered]);
  const labor = useMemo(() => filtered.filter((i) => i.type === 'labor'), [filtered]);

  const resetForm = () => {
    setEditingId(null);
    setDescription('');
    setSku('');
    setInternalCost('');
    setNetPrice('0');
    setType('part');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      onNotify('La descripción del ítem es obligatoria.', 'error');
      return;
    }
    const priceNum = Math.max(0, Math.round(Number(netPrice) || 0));
    const costNum = internalCost.trim() === '' ? null : Math.max(0, Math.round(Number(internalCost) || 0));

    setSaving(true);
    try {
      const payload = {
        type,
        sku,
        description,
        internalCost: costNum,
        netPrice: priceNum,
      };
      if (editingId) {
        await api.updateCatalogItem(editingId, payload);
        onNotify('Ítem actualizado en el catálogo.');
      } else {
        await api.createCatalogItem(payload);
        onNotify('Ítem agregado al catálogo (precio neto).');
      }
      resetForm();
      await onCatalogChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error guardando ítem.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (item: CatalogItem) => {
    setEditingId(item.id);
    setDescription(item.description);
    setSku(item.sku);
    setInternalCost(item.internalCost !== null ? String(item.internalCost) : '');
    setNetPrice(String(item.netPrice));
    setType(item.type);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = async (item: CatalogItem) => {
    try {
      await api.deleteCatalogItem(item.id);
      if (editingId === item.id) resetForm();
      await onCatalogChanged();
      onNotify(`Ítem "${item.description}" eliminado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al eliminar ítem.', 'error');
    }
  };

  const renderColumn = (title: string, items: CatalogItem[]) => (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h3>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{items.length} ítems</span>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 py-4">No hay ítems en esta categoría.</p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-4 py-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {item.description}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  <span className="font-mono font-semibold text-[#1D63DC] dark:text-blue-400">
                    {formatCLP(item.netPrice)} neto
                  </span>
                  {item.sku ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-400 dark:text-slate-500">SKU {item.sku}</span>
                    </>
                  ) : null}
                  {item.internalCost !== null ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-400 dark:text-slate-500">
                        Costo int.: {formatCLP(item.internalCost)}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`Editar ${item.description}`}
                  onClick={() => handleEdit(item)}
                  className="p-2 rounded-lg text-[#1D63DC] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Eliminar ${item.description}`}
                  onClick={() => handleDelete(item)}
                  className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Add / Edit Item */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {editingId ? 'Editar Ítem del Catálogo' : 'Añadir Ítem al Catálogo'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Todos los precios de venta se almacenan en valor neto (sin IVA).
            </p>
          </div>
          {editingId ? (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Cancelar edición
            </button>
          ) : null}
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-3">
            <label htmlFor="cat-desc" className="field-label">
              Descripción *
            </label>
            <input
              id="cat-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej: Limpiafrenos en aerosol"
              className="field-input"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="cat-sku" className="field-label">
              SKU (opcional)
            </label>
            <input
              id="cat-sku"
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="FIL-01"
              className="field-input font-mono"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="cat-cost" className="field-label">
              Costo interno
            </label>
            <input
              id="cat-cost"
              type="number"
              min={0}
              value={internalCost}
              onChange={(e) => setInternalCost(e.target.value)}
              placeholder="Opcional"
              className="field-input font-mono tabular-nums"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="cat-price" className="field-label">
              Precio neto venta *
            </label>
            <input
              id="cat-price"
              type="number"
              min={0}
              value={netPrice}
              onChange={(e) => setNetPrice(e.target.value)}
              className="field-input font-mono tabular-nums"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="cat-type" className="field-label">
              Tipo
            </label>
            <select
              id="cat-type"
              value={type}
              onChange={(e) => setType(e.target.value as CatalogItemType)}
              className="field-input"
            >
              <option value="part">Repuesto / Insumo</option>
              <option value="labor">Mano de Obra</option>
            </select>
          </div>

          <div className="md:col-span-12 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center rounded-lg bg-[#1D63DC] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1854BE] transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Guardando...' : editingId ? 'Actualizar Ítem' : 'Guardar Ítem'}
            </button>
          </div>
        </form>
      </section>

      {/* Search bar */}
      <div className="flex justify-end">
        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Buscar en catálogo"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por descripción o SKU..."
            className="field-input pl-9 bg-white dark:bg-slate-900"
          />
        </div>
      </div>

      {/* 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {renderColumn('Repuestos e Insumos', parts)}
        {renderColumn('Mano de Obra', labor)}
      </div>
    </div>
  );
}
