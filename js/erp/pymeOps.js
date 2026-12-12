// Ayudas compartidas por cheques, diferencia de cambio, IVA y caja chica: cuentas contables de una
// cuenta financiera o de un tercero, y operaciones de asiento automático (si la empresa los usa).
import { opsAsiento } from "./contabilidad.js";
import { cuentasExtra } from "./cheques.js";

export const cuentasDe = (ctx) => cuentasExtra(ctx.params || {});

export async function ctaFondosDe(ctx, cuentaFinancieraId) {
  const c = cuentasDe(ctx);
  if (!cuentaFinancieraId) return c.banco;
  const cf = await ctx.db.obtener(ctx.rutaEmpresa("cuentasFinancieras"), cuentaFinancieraId).catch(() => null);
  return cf?.cuentaContable || (cf?.tipo === "caja" ? c.caja : c.banco);
}

export async function ctaTerceroDe(ctx, terceroId, lado) {
  const c = cuentasDe(ctx);
  const t = terceroId ? await ctx.db.obtener(ctx.rutaEmpresa("terceros"), terceroId).catch(() => null) : null;
  return lado === "compra" ? t?.cuentaProveedor || c.proveedores : t?.cuentaCliente || c.clientes;
}

export const usaAsientos = (ctx) => ctx.params?.asientoAutomatico !== false && ctx.moduloActivo?.("contabilidad") !== false;

// Devuelve { id, ops } o { id: "", ops: [] } si la empresa no usa asientos automáticos o no hay líneas.
export async function opsAsientoAuto(ctx, { fecha, concepto, origen, lineas }) {
  const limpias = (lineas || []).filter((l) => l.cuenta && (Number(l.debe) || Number(l.haber)));
  if (!usaAsientos(ctx) || limpias.length < 2) return { id: "", ops: [] };
  return opsAsiento(ctx, { fecha, concepto, origen, lineas: limpias });
}
