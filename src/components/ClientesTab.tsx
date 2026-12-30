import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { Client, Vehicle } from '../shared/types';
import { normalizeSearchText } from '../shared/calculations';
import { api } from '../lib/api';

interface ClientesTabProps {
  clients: Client[];
  onClientsChanged: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function ClientesTab({ clients, onClientsChanged, onNotify }: ClientesTabProps) {
  const [search, setSearch] = useState('');
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    rut: '',
    address: '',
    phone: '',
    email: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  // Nested vehicle editor state
  const [vehicleFormClientId, setVehicleFormClientId] = useState<string | null>(null);
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [vForm, setVForm] = useState({
    brandModel: '',
    plate: '',
    year: '',
    vin: '',
    mileage: '',
  });

  const filteredClients = useMemo(() => {
    const q = normalizeSearchText(search);
    if (!q) return clients;
    return clients.filter((c) => {
      if (normalizeSearchText(c.name).includes(q)) return true;
      if (normalizeSearchText(c.rut).includes(q)) return true;
      if (normalizeSearchText(c.phone).includes(q)) return true;
      if (normalizeSearchText(c.email).includes(q)) return true;
      return c.vehicles.some(
        (v) =>
          normalizeSearchText(v.brandModel).includes(q) ||
          normalizeSearchText(v.plate).includes(q)
      );
    });
  }, [clients, search]);

  const resetClientForm = () => {
    setEditingClientId(null);
    setForm({ name: '', rut: '', address: '', phone: '', email: '', notes: '' });
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      onNotify('El nombre del cliente es obligatorio.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editingClientId) {
        await api.updateClient(editingClientId, form);
        onNotify('Cliente actualizado.');
      } else {
        await api.createClient(form);
        onNotify('Cliente guardado.');
      }
      resetClientForm();
      await onClientsChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error guardando cliente.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleEditClient = (c: Client) => {
    setEditingClientId(c.id);
    setForm({
      name: c.name,
      rut: c.rut,
      address: c.address,
      phone: c.phone,
      email: c.email,
      notes: c.notes,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteClient = async (c: Client) => {
    try {
      await api.deleteClient(c.id);
      if (editingClientId === c.id) resetClientForm();
      await onClientsChanged();
      onNotify(`Cliente "${c.name}" eliminado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al eliminar cliente.', 'error');
    }
  };

  const openAddVehicle = (clientId: string) => {
    setVehicleFormClientId(clientId);
    setEditingVehicleId(null);
    setVForm({ brandModel: '', plate: '', year: '', vin: '', mileage: '' });
  };

  const openEditVehicle = (clientId: string, v: Vehicle) => {
    setVehicleFormClientId(clientId);
    setEditingVehicleId(v.id);
    setVForm({
      brandModel: v.brandModel,
      plate: v.plate,
      year: v.year,
      vin: v.vin,
      mileage: v.mileage !== null ? String(v.mileage) : '',
    });
  };

  const handleSaveVehicle = async (clientId: string) => {
    if (!vForm.brandModel.trim()) {
      onNotify('Ingresa marca / modelo del vehículo.', 'error');
      return;
    }
    const mileageNum = vForm.mileage.trim() === '' ? null : Math.max(0, parseInt(vForm.mileage, 10));
    try {
      if (editingVehicleId) {
        await api.updateVehicle(editingVehicleId, {
          brandModel: vForm.brandModel,
          plate: vForm.plate,
          year: vForm.year,
          vin: vForm.vin,
          mileage: Number.isFinite(mileageNum as number) ? mileageNum : null,
        });
        onNotify('Vehículo actualizado.');
      } else {
        await api.createVehicle(clientId, {
          brandModel: vForm.brandModel,
          plate: vForm.plate,
          year: vForm.year,
          vin: vForm.vin,
          mileage: Number.isFinite(mileageNum as number) ? mileageNum : null,
        });
        onNotify('Vehículo agregado.');
      }
      setVehicleFormClientId(null);
      setEditingVehicleId(null);
      await onClientsChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error guardando vehículo.', 'error');
    }
  };

  const handleDeleteVehicle = async (v: Vehicle) => {
    try {
      await api.deleteVehicle(v.id);
      await onClientsChanged();
      onNotify(`Vehículo "${v.brandModel}" eliminado.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al eliminar vehículo.', 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Add / Edit Client Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {editingClientId ? 'Editar Cliente' : 'Añadir Nuevo Cliente'}
          </h2>
          {editingClientId ? (
            <button
              type="button"
              onClick={resetClientForm}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Cancelar edición
            </button>
          ) : null}
        </div>

        <form onSubmit={handleSaveClient} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cli-name" className="field-label">
                Nombre *
              </label>
              <input
                id="cli-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej: Julián Segovia"
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor="cli-address" className="field-label">
                Dirección
              </label>
              <input
                id="cli-address"
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Comuna / Calle"
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor="cli-phone" className="field-label">
                Teléfono
              </label>
              <input
                id="cli-phone"
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+56 9 1234 5678"
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor="cli-email" className="field-label">
                Email
              </label>
              <input
                id="cli-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="cliente@correo.cl"
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor="cli-rut" className="field-label">
                RUT (opcional)
              </label>
              <input
                id="cli-rut"
                type="text"
                value={form.rut}
                onChange={(e) => setForm({ ...form, rut: e.target.value })}
                placeholder="Ej: 18.456.789-2"
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor="cli-notes" className="field-label">
                Notas
              </label>
              <input
                id="cli-notes"
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Preferencias de contacto..."
                className="field-input"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D63DC] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1854BE] transition-colors cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Guardando...' : editingClientId ? 'Actualizar Cliente' : 'Guardar Cliente'}
          </button>
        </form>
      </section>

      {/* Clients List Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Listado de Clientes</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {clients.length} cliente{clients.length === 1 ? '' : 's'} registrado
              {clients.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Buscar cliente o vehículo"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cliente, patente o vehículo..."
              className="field-input pl-9"
            />
          </div>
        </div>

        {filteredClients.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No se encontraron clientes que coincidan con la búsqueda.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredClients.map((client) => {
              const contactParts = [client.rut, client.address, client.email, client.phone].filter(Boolean);
              return (
                <div
                  key={client.id}
                  className="border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{client.name}</h3>
                      {contactParts.length > 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {contactParts.join(' · ')}
                        </p>
                      ) : null}
                      {client.notes ? (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{client.notes}</p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Editar cliente ${client.name}`}
                        onClick={() => handleEditClient(client)}
                        className="p-2 rounded-lg text-[#1D63DC] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors cursor-pointer"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Eliminar cliente ${client.name}`}
                        onClick={() => handleDeleteClient(client)}
                        className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Nested Vehicles */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Vehículos:</div>
                    {client.vehicles.length === 0 ? (
                      <p className="text-xs text-slate-400 dark:text-slate-500">Sin vehículos asignados.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {client.vehicles.map((v) => (
                          <div
                            key={v.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2"
                          >
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                              <span className="font-medium text-slate-900 dark:text-slate-100">{v.brandModel}</span>
                              {v.plate ? (
                                <>
                                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                                    ·
                                  </span>
                                  <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                                    {v.plate}
                                  </span>
                                </>
                              ) : null}
                              {v.year ? (
                                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  Año {v.year}
                                </span>
                              ) : null}
                              {v.mileage !== null ? (
                                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  · {v.mileage.toLocaleString('es-CL')} km
                                </span>
                              ) : null}
                              {v.vin ? (
                                <span className="text-xs font-mono text-slate-400 dark:text-slate-500">
                                  · VIN {v.vin}
                                </span>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Editar vehículo ${v.brandModel}`}
                                onClick={() => openEditVehicle(client.id, v)}
                                className="p-1.5 rounded-md text-[#1D63DC] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Eliminar vehículo ${v.brandModel}`}
                                onClick={() => handleDeleteVehicle(v)}
                                className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Inline add/edit vehicle form */}
                    {vehicleFormClientId === client.id ? (
                      <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 mt-2 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                          <div className="sm:col-span-2">
                            <label className="field-label">Marca / Modelo *</label>
                            <input
                              type="text"
                              value={vForm.brandModel}
                              onChange={(e) => setVForm({ ...vForm, brandModel: e.target.value })}
                              placeholder="Ej: Mazda CX-5"
                              className="field-input"
                            />
                          </div>
                          <div>
                            <label className="field-label">Patente (libre)</label>
                            <input
                              type="text"
                              value={vForm.plate}
                              onChange={(e) => setVForm({ ...vForm, plate: e.target.value })}
                              placeholder="ABCD-12"
                              className="field-input font-mono"
                            />
                          </div>
                          <div>
                            <label className="field-label">Año</label>
                            <input
                              type="text"
                              value={vForm.year}
                              onChange={(e) => setVForm({ ...vForm, year: e.target.value })}
                              placeholder="2020"
                              className="field-input tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="field-label">KM</label>
                            <input
                              type="number"
                              min={0}
                              value={vForm.mileage}
                              onChange={(e) => setVForm({ ...vForm, mileage: e.target.value })}
                              placeholder="85000"
                              className="field-input tabular-nums font-mono"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                          <div className="sm:col-span-2">
                            <label className="field-label">VIN (opcional)</label>
                            <input
                              type="text"
                              value={vForm.vin}
                              onChange={(e) => setVForm({ ...vForm, vin: e.target.value })}
                              placeholder="Número de chasis opcional"
                              className="field-input font-mono"
                            />
                          </div>
                          <div className="flex items-center gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setVehicleFormClientId(null);
                                setEditingVehicleId(null);
                              }}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveVehicle(client.id)}
                              className="rounded-lg bg-[#1D63DC] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1854BE] cursor-pointer"
                            >
                              {editingVehicleId ? 'Guardar' : 'Añadir'}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openAddVehicle(client.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D63DC] dark:text-blue-400 hover:underline pt-1 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Añadir Vehículo
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
