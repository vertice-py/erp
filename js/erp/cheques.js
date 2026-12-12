// Cartera de cheques recibidos y emitidos (al día y diferidos).
// Un cheque puede venir de un cobro/pago confirmado con medio "cheque" o cargarse a mano. Si está
// contabilizado, cada cambio de estado genera un asiento automático:
//   Recibido (desde cobro)  alta:      D Valores en cartera / H Fondos del cobro (reclasifica)
//   Recibido (manual)       alta:      D Valores en cartera / H Clientes
//   Recibido                cobrado:   D Fondos (cuenta de depósito) / H Valores en cartera
//   Recibido                rechazado / anulado: D Clientes / H Valores en cartera (la deuda revive)
//   Recibido                endosado:  D Proveedores (endosatario) / H Valores en cartera
//   Emitido (desde pago)    alta:      D Fondos del pago / H Cheques diferidos a pagar (reclasifica)
//   Emitido (manual)        alta:      D Proveedores / H Cheques diferidos a pagar
//   Emitido                 cobrado:   D Cheques diferidos a pagar / H Fondos
//   Emitido                 rechazado / anulado: D Cheques diferidos a pagar / H Proveedores
import { CUENTAS_DEFECTO, CUENTAS_EXTRA_DEFECTO, TRANSICIONES_CHEQUE } from "../config.js";
import { redondear } from "../utils.js";

export const cuentasExtra = (params = {}) => ({ ...CUENTAS_DEFECTO, ...CUENTAS_EXTRA_DEFECTO, ...(params.cuentas || {}) });

export function transicionPermitida(tipo, de, a) {
  return (TRANSICIONES_CHEQUE[tipo]?.[de] || []).includes(a);
}

export function validarCheque(c) {
  if (!["recibido", "emitido"].includes(c.tipo)) throw new Error("Elegí si el cheque es recibido o emitido.");
  if (!c.banco) throw new Error("Falta el banco.");
  if (!String(c.numero || "").trim()) throw new Error("Falta el número de cheque.");
  if (!(Number(c.monto) > 0)) throw new Error("El monto debe ser mayor a cero.");
  if (!c.fechaEmision) throw new Error("Falta la fecha de emisión.");
  if (!c.fechaPago) throw new Error("Falta la fecha de pago (la del cheque o la de cobro si es diferido).");
  if (c.fechaPago < c.fechaEmision) throw new Error("La fecha de pago no puede ser anterior a la de emisión.");
  return true;
}

// Días hasta el vencimiento (negativo = vencido) respecto de hoy (ISO).
export function diasParaVencer(cheque, hoy) {
  const a = new Date(`${hoy}T00:00:00`);
  const b = new Date(`${cheque.fechaPago}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

// Cheques en cartera/pendientes que vencen dentro de "dias" (incluye vencidos).
export function porVencer(cheques, hoy, dias = 7) {
  return cheques.filter((c) => c.estado === "cartera" && diasParaVencer(c, hoy) <= dias);
}

const gs = (c) => redondear((Number(c.monto) || 0) * (c.moneda && c.moneda !== "PYG" ? Number(c.cotizacion) || 1 : 1), 0);

// Líneas del asiento para un evento del cheque. ctaFondos y ctaTercero los resuelve quien llama
// (cuenta contable de la cuenta financiera y del cliente/proveedor).
export function lineasCheque(evento, cheque, cuentas, { ctaFondos = "", ctaTercero = "", ctaEndosatario = "" } = {}) {
  const m = gs(cheque);
  const L = (cuenta, debe, haber, descripcion) => ({ cuenta, debe, haber, descripcion });
  const desc = `Cheque ${cheque.banco} N° ${cheque.numero}`;
  const desdeMov = Boolean(cheque.origen?.id && cheque.origen?.tipo !== "manual");
  if (cheque.tipo === "recibido") {
    const cartera = cuentas.chequesCartera;
    const clientes = ctaTercero || cuentas.clientes;
    switch (evento) {
      case "alta": return [L(cartera, m, 0, desc), L(desdeMov ? ctaFondos || cuentas.banco : clientes, 0, m, desdeMov ? "Reclasificación del cobro" : cheque.terceroNombre || "Clientes")];
      case "cobrado": return [L(ctaFondos || cuentas.banco, m, 0, "Acreditación del cheque"), L(cartera, 0, m, desc)];
      case "rechazado":
      case "anulado": return [L(clientes, m, 0, evento === "rechazado" ? "Cheque rechazado" : "Cheque devuelto"), L(cartera, 0, m, desc)];
      case "endosado": return [L(ctaEndosatario || cuentas.proveedores, m, 0, `Endoso a ${cheque.endosadoA || "proveedor"}`), L(cartera, 0, m, desc)];
      default: return [];
    }
  }
  const diferidos = cuentas.chequesDiferidosEmitidos;
  const proveedores = ctaTercero || cuentas.proveedores;
  switch (evento) {
    case "alta": return [L(desdeMov ? ctaFondos || cuentas.banco : proveedores, m, 0, desdeMov ? "Reclasificación del pago" : cheque.terceroNombre || "Proveedores"), L(diferidos, 0, m, desc)];
    case "cobrado": return [L(diferidos, m, 0, desc), L(ctaFondos || cuentas.banco, 0, m, "Débito del cheque")];
    case "rechazado":
    case "anulado": return [L(diferidos, m, 0, desc), L(proveedores, 0, m, evento === "rechazado" ? "Cheque rechazado: la deuda vuelve" : "Cheque anulado: la deuda vuelve")];
    default: return [];
  }
}

// Agrega un paso al historial (sin mutar).
export function conHistorial(cheque, a, usuario, nota = "") {
  return [...(cheque.historial || []), { fecha: new Date().toISOString(), de: cheque.estado || "", a, usuario: usuario || "", nota }];
}

// Totales de cartera por estado (en Gs).
export function resumenCartera(cheques) {
  const r = { recibidosCartera: 0, recibidosDepositados: 0, emitidosPendientes: 0, rechazados: 0 };
  for (const c of cheques) {
    const m = gs(c);
    if (c.tipo === "recibido" && c.estado === "cartera") r.recibidosCartera += m;
    if (c.tipo === "recibido" && c.estado === "depositado") r.recibidosDepositados += m;
    if (c.tipo === "emitido" && c.estado === "cartera") r.emitidosPendientes += m;
    if (c.estado === "rechazado") r.rechazados += m;
  }
  return r;
}

export const montoGs = gs;
