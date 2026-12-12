// Caja chica / fondo fijo con rendiciones.
// Constitución: D Fondo fijo / H Banco. Rendición y reposición: D gastos (por cuenta) + D IVA crédito
// / H Banco (se repone lo gastado, el fondo vuelve a su monto). Cierre del fondo: D Banco / H Fondo fijo.
import { redondear, calcularIVA } from "../utils.js";

export function calcularComprobante(c) {
  const monto = redondear(Number(c.monto) || 0, 0);
  const tasa = Number(c.tasa) || 0;
  const iva = tasa ? Number(calcularIVA(monto, tasa).iva) || 0 : 0;
  return { ...c, monto, tasa, iva: redondear(iva, 0), base: monto - redondear(iva, 0) };
}

export function totalesRendicion(comprobantes) {
  const lista = (comprobantes || []).map(calcularComprobante);
  const total = lista.reduce((s, c) => s + c.monto, 0);
  const iva10 = lista.filter((c) => c.tasa === 10).reduce((s, c) => s + c.iva, 0);
  const iva5 = lista.filter((c) => c.tasa === 5).reduce((s, c) => s + c.iva, 0);
  return { comprobantes: lista, total, iva10, iva5, base: total - iva10 - iva5, cantidad: lista.length };
}

// Disponible del fondo = monto del fondo − gastos rendidos aún no repuestos − gastos en borrador.
export function disponible(caja, rendiciones) {
  const usado = rendiciones.filter((r) => r.cajaId === caja.id && ["borrador", "rendida"].includes(r.estado)).reduce((s, r) => s + (Number(r.total) || 0), 0);
  return redondear((Number(caja.montoFondo) || 0) - usado, 0);
}

export function validarRendicion(caja, rendicion, otras) {
  if (!rendicion.fecha) throw new Error("Falta la fecha.");
  const t = totalesRendicion(rendicion.comprobantes);
  if (!t.cantidad) throw new Error("La rendición no tiene comprobantes.");
  for (const c of t.comprobantes) {
    if (!c.concepto) throw new Error("Cada comprobante necesita concepto.");
    if (!(c.monto > 0)) throw new Error(`El comprobante "${c.concepto}" debe tener monto mayor a cero.`);
  }
  const libre = disponible(caja, otras.filter((r) => r.id !== rendicion.id));
  if (t.total > libre) throw new Error(`Los gastos (${t.total}) superan el disponible del fondo (${libre}).`);
  return t;
}

// Asiento de reposición: gastos por cuenta + IVA crédito contra banco.
export function lineasReposicion(rendicion, cuentas, ctaBanco) {
  const t = totalesRendicion(rendicion.comprobantes);
  const porCuenta = new Map();
  for (const c of t.comprobantes) {
    const cta = c.cuentaGasto || cuentas.gastosCajaChica;
    porCuenta.set(cta, (porCuenta.get(cta) || 0) + c.base);
  }
  const lineas = [...porCuenta].map(([cuenta, m]) => ({ cuenta, debe: m, haber: 0, descripcion: "Gastos de caja chica" }));
  if (t.iva10) lineas.push({ cuenta: cuentas.ivaCredito10, debe: t.iva10, haber: 0, descripcion: "IVA crédito 10% (caja chica)" });
  if (t.iva5) lineas.push({ cuenta: cuentas.ivaCredito5, debe: t.iva5, haber: 0, descripcion: "IVA crédito 5% (caja chica)" });
  lineas.push({ cuenta: ctaBanco || cuentas.banco, debe: 0, haber: t.total, descripcion: "Reposición del fondo" });
  return lineas;
}
