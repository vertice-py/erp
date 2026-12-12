// Pagos a proveedores y cobros a clientes. Un movimiento aplica importes (parciales o totales) a
// una o varias facturas; en los pagos calcula las retenciones si la empresa es agente de retención.
// Flujo: borrador → (aprobación, si una regla lo pide) → aprobado → confirmado ("emitido").
// Al confirmar baja el saldo de las facturas, numera la retención y registra el asiento, en un lote.
import { TIPOS_MOVIMIENTO } from "../config.js";
import { redondear, uid } from "../utils.js";
import { decimalesMoneda, tomarNumero, formatearNumero } from "./documentos.js";
import { reglaPara, iniciarAprobacion } from "./aprobaciones.js";
import { asientoDeMovimiento, opsAsiento, opsAnularAsiento } from "./contabilidad.js";

export const tipoMov = (t) => TIPOS_MOVIMIENTO[t];

// Importes ya comprometidos en otros movimientos todavía no confirmados (para no pagar dos veces).
export async function comprometidos(ctx, tipo, excluirId = null) {
  const lista = await ctx.db.listar(ctx.rutaEmpresa(tipoMov(tipo).coleccion));
  const mapa = {};
  for (const m of lista) {
    if (m.id === excluirId || !["borrador", "pendiente", "aprobado"].includes(m.estado)) continue;
    for (const a of m.aplicaciones || []) mapa[a.docId] = (mapa[a.docId] || 0) + Number(a.importe || 0);
  }
  return mapa;
}

// Retención sugerida para aplicar `importe` sobre `factura` (proporcional a lo que se paga).
export function calcularRetencion(ctx, factura, importe, tercero) {
  const r = ctx.params.retenciones || {};
  const fuera = { retIva: 0, retRenta: 0 };
  if (!r.agenteRetencion || tercero?.exentoRetencion || !factura?.total) return fuera;
  if ((factura.tipo || "").startsWith("notaCredito")) return fuera;
  const proporcion = Math.min(1, Math.abs(importe) / Math.abs(factura.total));
  const dec = decimalesMoneda(factura.moneda);
  const totalGs = Number(factura.totalGs ?? factura.total) || 0;
  const iva = r.iva?.activo && totalGs >= (Number(r.iva.minimo) || 0) ? redondear((factura.totales?.iva || 0) * proporcion * (Number(r.iva.porcentaje) || 0) / 100, dec) : 0;
  const renta = r.renta?.activo && totalGs >= (Number(r.renta.minimo) || 0) ? redondear((factura.totales?.base || 0) * proporcion * (Number(r.renta.porcentaje) || 0) / 100, dec) : 0;
  return { retIva: iva, retRenta: renta };
}

export function calcularTotalesMov(mov) {
  const dec = decimalesMoneda(mov.moneda || "PYG");
  const aplicado = redondear((mov.aplicaciones || []).reduce((s, a) => s + (Number(a.importe) || 0), 0), dec);
  const retIva = redondear((mov.aplicaciones || []).reduce((s, a) => s + (Number(a.retIva) || 0), 0), dec);
  const retRenta = redondear((mov.aplicaciones || []).reduce((s, a) => s + (Number(a.retRenta) || 0), 0), dec);
  const anticipo = redondear(Number(mov.anticipo) || 0, dec);
  const retenciones = redondear(retIva + retRenta, dec);
  return { aplicado, retIva, retRenta, retenciones, anticipo, neto: redondear(aplicado - retenciones + anticipo, dec) };
}

function validar(tipo, mov) {
  const def = tipoMov(tipo);
  if (!mov.terceroId) throw new Error(`Elegí el ${def.tercero}.`);
  if (!mov.fecha) throw new Error("Falta la fecha.");
  if (!mov.cuentaFinancieraId) throw new Error("Elegí la cuenta bancaria o caja.");
  if (!(mov.aplicaciones || []).length && !(Number(mov.anticipo) > 0)) throw new Error("Aplicá el movimiento a al menos una factura o cargá un anticipo.");
  for (const a of mov.aplicaciones || []) {
    if (!(Number(a.importe) > 0)) throw new Error(`El importe aplicado a ${a.numero} debe ser mayor a cero.`);
    if (Number(a.importe) > Number(a.saldo) + 0.001) throw new Error(`El importe aplicado a ${a.numero} supera su saldo (${a.saldo}).`);
    if ((Number(a.retIva) || 0) + (Number(a.retRenta) || 0) > Number(a.importe)) throw new Error(`Las retenciones de ${a.numero} superan el importe aplicado.`);
  }
  if (mov.medio === "transferencia" && tipo === "pago" && !mov.cuentaDestino?.numero) throw new Error("Para pagar por transferencia elegí la cuenta bancaria del proveedor (se carga en su ficha).");
}

export function prepararMovimiento(tipo, datos) {
  const totales = calcularTotalesMov(datos);
  return { ...datos, tipo, totales, total: totales.neto, totalGs: redondear(totales.neto * (datos.moneda && datos.moneda !== "PYG" ? Number(datos.cotizacion) || 1 : 1), 0), periodo: String(datos.fecha || "").slice(0, 7) };
}

export async function guardarMovimiento(ctx, tipo, datos, id = null) {
  const def = tipoMov(tipo);
  const mov = prepararMovimiento(tipo, datos);
  if (id) {
    const actual = await ctx.db.obtener(ctx.rutaEmpresa(def.coleccion), id);
    if (actual && !["borrador", "rechazado"].includes(actual.estado)) throw new Error("Sólo se modifican movimientos en borrador o rechazados.");
  }
  validar(tipo, mov);
  // Controla saldo disponible considerando otros movimientos en curso.
  const comp = await comprometidos(ctx, tipo, id);
  for (const a of mov.aplicaciones || []) {
    const f = await ctx.db.obtener(ctx.rutaEmpresa(def.docs), a.docId);
    const libre = redondear((Number(f?.saldo) || 0) - (comp[a.docId] || 0), decimalesMoneda(f?.moneda));
    if (Number(a.importe) > libre + 0.001) throw new Error(`${a.numero}: el saldo libre es ${libre} (hay otros movimientos en curso sobre esa factura).`);
  }
  if (!id) Object.assign(mov, await tomarNumero(ctx, tipo));
  mov.estado = "borrador";
  return ctx.db.guardar(ctx.rutaEmpresa(def.coleccion), mov, id);
}

export async function enviarMovimiento(ctx, tipo, mov) {
  const def = tipoMov(tipo);
  if (!["borrador", "rechazado"].includes(mov.estado)) throw new Error("Sólo se envían movimientos en borrador.");
  const regla = tipo === "pago" ? await reglaPara(ctx, "pago", mov) : null;
  if (regla) {
    await ctx.db.guardar(ctx.rutaEmpresa(def.coleccion), { estado: "pendiente", aprobacion: iniciarAprobacion(ctx, regla) }, mov.id);
    return "pendiente";
  }
  await ctx.db.guardar(ctx.rutaEmpresa(def.coleccion), { estado: "aprobado", aprobacion: null }, mov.id);
  return "aprobado";
}

// Registra el pago o cobro: baja saldos, emite la retención y el asiento.
export async function confirmarMovimiento(ctx, tipo, mov, { loteId = "" } = {}) {
  const def = tipoMov(tipo);
  if (mov.estado !== "aprobado") throw new Error(`${mov.numero}: sólo se confirman movimientos aprobados.`);
  const ops = [];
  const cambios = { estado: "emitido", confirmadoEn: new Date().toISOString(), confirmadoPor: ctx.usuario?.email || "", loteId: loteId || mov.loteId || "" };
  const facturas = [];
  for (const a of mov.aplicaciones || []) {
    const f = await ctx.db.obtener(ctx.rutaEmpresa(def.docs), a.docId);
    if (!f || f.estado === "anulado") throw new Error(`La factura ${a.numero} ya no está disponible.`);
    const saldo = redondear((Number(f.saldo) || 0) - Number(a.importe), decimalesMoneda(f.moneda));
    if (saldo < -0.001) throw new Error(`${a.numero}: el importe supera el saldo actual (${f.saldo}).`);
    ops.push({ ruta: ctx.rutaEmpresa(def.docs), id: f.id, doc: { saldo: Math.max(0, saldo), estado: saldo <= 0 ? "pagado" : "pagadoParcial" } });
    facturas.push({ f, a });
  }
  // Comprobante de retención (sólo pagos: somos el agente).
  if (tipo === "pago" && mov.totales.retenciones > 0) {
    const serie = ctx.params.retenciones?.numeracion || {};
    const n = await ctx.db.siguienteNumero(ctx.rutaEmpresa("contadores"), "retencion", serie.proximo || 1);
    const id = uid();
    ops.push({
      ruta: ctx.rutaEmpresa("retenciones"), id, nuevo: true,
      doc: {
        numero: formatearNumero({ prefijo: serie.prefijo || "", digitos: 7 }, n), timbrado: serie.timbrado || "", fecha: mov.fecha, periodo: mov.periodo,
        terceroId: mov.terceroId, terceroNombre: mov.terceroNombre, terceroRuc: mov.terceroRuc || "", moneda: mov.moneda || "PYG", cotizacion: mov.cotizacion || 1,
        pagoId: mov.id, pagoNumero: mov.numero, estado: "emitido",
        detalle: facturas.map(({ f, a }) => ({ docId: f.id, numero: f.numero, timbrado: f.timbrado || "", fecha: f.fecha, total: f.total, iva: f.totales?.iva || 0, base: f.totales?.base || 0, importe: a.importe, retIva: Number(a.retIva) || 0, retRenta: Number(a.retRenta) || 0 })).filter((d) => d.retIva || d.retRenta),
        retIva: mov.totales.retIva, retRenta: mov.totales.retRenta, total: mov.totales.retenciones,
      },
    });
    cambios.retencionId = id;
  }
  if (ctx.params.asientoAutomatico && ctx.moduloActivo("contabilidad")) {
    const { ops: opsA, id } = await opsAsiento(ctx, await asientoDeMovimiento(ctx, tipo, mov));
    ops.push(...opsA);
    cambios.asientoId = id;
  }
  ops.unshift({ ruta: ctx.rutaEmpresa(def.coleccion), id: mov.id, doc: cambios });
  await ctx.db.escribirVarios(ops);
  // Integraciones (webhooks): en segundo plano, nunca frena el pago o el cobro.
  import("../plataforma/integraciones.js").then((m) => m.emitirEvento(ctx, `${tipo}.confirmado`, { ...mov, ...cambios, tipo })).catch(() => {});
  return cambios;
}

/**
 * Cheque rechazado (signo 1): la deuda revive, así que el saldo de las facturas que canceló el pago o
 * cobro de origen vuelve a subir en proporción al monto del cheque. Re-presentado (signo -1): se revierte
 * exactamente lo que se reabrió (cheque.saldoReabierto). Devuelve { ops, detalle } para el mismo lote.
 */
export async function opsSaldoPorCheque(ctx, cheque, signo = 1) {
  const tipo = cheque.origen?.tipo;
  if (!["pago", "cobro"].includes(tipo) || !cheque.origen?.id) return { ops: [], detalle: [] };
  const def = tipoMov(tipo);
  let detalle;
  if (signo > 0) {
    const mov = await ctx.db.obtener(ctx.rutaEmpresa(def.coleccion), cheque.origen.id);
    if (!mov || mov.estado !== "emitido") return { ops: [], detalle: [] };
    const apl = (mov.aplicaciones || []).filter((a) => Number(a.importe) > 0);
    const bruto = apl.reduce((s, a) => s + Number(a.importe), 0);
    const ret = apl.reduce((s, a) => s + (Number(a.retIva) || 0) + (Number(a.retRenta) || 0), 0);
    const neto = bruto - ret > 0 ? bruto - ret : bruto;
    if (!(neto > 0)) return { ops: [], detalle: [] };
    const ratio = Math.min(1, (Number(cheque.monto) || 0) / neto);
    const dec = decimalesMoneda(mov.moneda);
    detalle = apl.map((a) => ({ docId: a.docId, numero: a.numero, importe: redondear(Number(a.importe) * ratio, dec) })).filter((d) => d.importe > 0);
  } else detalle = cheque.saldoReabierto || [];
  const ops = [];
  for (const d of detalle) {
    const f = await ctx.db.obtener(ctx.rutaEmpresa(def.docs), d.docId);
    if (!f || f.estado === "anulado") continue;
    const saldo = Math.min(Number(f.total) || 0, Math.max(0, redondear((Number(f.saldo) || 0) + signo * d.importe, decimalesMoneda(f.moneda))));
    ops.push({ ruta: ctx.rutaEmpresa(def.docs), id: f.id, doc: { saldo, estado: saldo <= 0 ? "pagado" : saldo >= Number(f.total) ? "emitido" : "pagadoParcial" } });
  }
  return { ops, detalle: signo > 0 ? detalle : [] };
}

export async function anularMovimiento(ctx, tipo, mov, motivo = "") {
  const def = tipoMov(tipo);
  if (mov.estado === "anulado") throw new Error("Ya está anulado.");
  const ops = [{ ruta: ctx.rutaEmpresa(def.coleccion), id: mov.id, doc: { estado: "anulado", anuladoEn: new Date().toISOString(), anuladoPor: ctx.usuario?.email || "", motivoAnulacion: motivo } }];
  if (mov.estado === "emitido") {
    for (const a of mov.aplicaciones || []) {
      const f = await ctx.db.obtener(ctx.rutaEmpresa(def.docs), a.docId);
      if (!f) continue;
      const saldo = redondear((Number(f.saldo) || 0) + Number(a.importe), decimalesMoneda(f.moneda));
      ops.push({ ruta: ctx.rutaEmpresa(def.docs), id: f.id, doc: { saldo, estado: saldo >= f.total ? "emitido" : "pagadoParcial" } });
    }
    if (mov.retencionId) ops.push({ ruta: ctx.rutaEmpresa("retenciones"), id: mov.retencionId, doc: { estado: "anulado", motivoAnulacion: motivo } });
    if (mov.asientoId) ops.push(...opsAnularAsiento(ctx, mov.asientoId, motivo));
  }
  await ctx.db.escribirVarios(ops);
}
