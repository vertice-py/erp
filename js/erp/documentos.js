// Motor de documentos comerciales (pedidos, facturas y notas de crédito de compra y venta).
// Calcula totales, numera, valida, aplica el flujo de estados y arma, en un solo lote atómico,
// todo lo que una confirmación toca: el pedido de origen, el asiento y los movimientos de stock.
import { TIPOS_DOC, ESTADOS, MONEDAS } from "../config.js";
import { redondear, hoyISO, uid } from "../utils.js";
import { reglaPara, iniciarAprobacion } from "./aprobaciones.js";
import { asientoDeFactura, opsAsiento, opsAnularAsiento } from "./contabilidad.js";

// Estados en los que el documento todavía se puede editar y enviar ("recibida" y "solicitado" son
// facturas de proveedores y pedidos de clientes que llegaron por el portal y esperan revisión).
export const EDITABLES = ["borrador", "rechazado", "recibida", "solicitado"];

export const tipoDoc = (t) => {
  const d = TIPOS_DOC[t];
  if (!d) throw new Error(`Tipo de documento desconocido: ${t}`);
  return d;
};

export const decimalesMoneda = (codigo) => MONEDAS.find((m) => m.codigo === codigo)?.decimales ?? 0;

export function estadoInfo(estado) {
  return ESTADOS[estado] || { nombre: estado || "—", tono: "neutro" };
}

// ---------- Cálculos ----------
export function calcularLinea(l, dec = 0) {
  const cantidad = Number(l.cantidad) || 0;
  const precio = Number(l.precio) || 0;
  const descuento = Math.min(100, Math.max(0, Number(l.descuento) || 0));
  const total = redondear(cantidad * precio * (1 - descuento / 100), dec);
  const tasa = Number(l.tasa ?? 10);
  const iva = tasa ? redondear((total * tasa) / (100 + tasa), dec) : 0;
  return { ...l, cantidad, precio, descuento, tasa, total, iva, base: redondear(total - iva, dec) };
}

export function calcularTotales(lineas, dec = 0) {
  const t = { gravado10: 0, iva10: 0, gravado5: 0, iva5: 0, exenta: 0, base: 0, iva: 0, total: 0 };
  for (const l0 of lineas || []) {
    const l = calcularLinea(l0, dec);
    if (l.tasa === 10) { t.gravado10 += l.total; t.iva10 += l.iva; }
    else if (l.tasa === 5) { t.gravado5 += l.total; t.iva5 += l.iva; }
    else t.exenta += l.total;
    t.base += l.base;
    t.iva += l.iva;
    t.total += l.total;
  }
  for (const k of Object.keys(t)) t[k] = redondear(t[k], dec);
  return t;
}

// Monto en guaraníes (para reglas de aprobación, libros y contabilidad).
export const enGs = (monto, doc) => redondear((Number(monto) || 0) * (doc?.moneda && doc.moneda !== "PYG" ? Number(doc.cotizacion) || 1 : 1), 0);

export function sumarDias(fechaISO, dias) {
  const d = new Date(`${fechaISO}T12:00:00`);
  d.setDate(d.getDate() + (Number(dias) || 0));
  return d.toISOString().slice(0, 10);
}

export function formatearNumero(serie, n) {
  const digitos = Number(serie?.digitos) || 0;
  return `${serie?.prefijo || ""}${digitos ? String(n).padStart(digitos, "0") : n}`;
}

export async function tomarNumero(ctx, claveSerie) {
  const serie = ctx.params.numeracion?.[claveSerie] || { prefijo: "", proximo: 1, digitos: 6 };
  const n = await ctx.db.siguienteNumero(ctx.rutaEmpresa("contadores"), claveSerie, serie.proximo);
  return { numero: formatearNumero(serie, n), correlativo: n, timbrado: serie.timbrado || "" };
}

// ---------- Lectura ----------
export async function listarDocumentos(ctx, tipo, { estado, desde, hasta } = {}) {
  const def = tipoDoc(Array.isArray(tipo) ? tipo[0] : tipo);
  let lista = await ctx.db.listar(ctx.rutaEmpresa(def.coleccion));
  // facturasCompra/facturasVenta guardan facturas y notas de crédito: se filtra por tipo.
  const tipos = Array.isArray(tipo) ? tipo : [tipo];
  lista = lista.filter((d) => tipos.includes(d.tipo));
  if (estado) lista = lista.filter((d) => (Array.isArray(estado) ? estado.includes(d.estado) : d.estado === estado));
  if (desde) lista = lista.filter((d) => d.fecha >= desde);
  if (hasta) lista = lista.filter((d) => d.fecha <= hasta);
  return lista.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.numero).localeCompare(String(a.numero)));
}

// Facturas (y notas de crédito) con saldo pendiente de un tercero.
export async function documentosConSaldo(ctx, lado, terceroId) {
  const coleccion = lado === "compra" ? "facturasCompra" : "facturasVenta";
  const lista = await ctx.db.listar(ctx.rutaEmpresa(coleccion), { fresco: true });
  return lista
    .filter((d) => (!terceroId || d.terceroId === terceroId) && ["emitido", "pagadoParcial"].includes(d.estado) && Math.abs(Number(d.saldo) || 0) > 0)
    .sort((a, b) => String(a.vencimiento || a.fecha).localeCompare(String(b.vencimiento || b.fecha)));
}

// ---------- Validación ----------
function validar(ctx, tipo, doc) {
  const def = tipoDoc(tipo);
  if (!doc.terceroId) throw new Error(`Elegí el ${def.tercero}.`);
  if (!doc.fecha) throw new Error("Falta la fecha.");
  if (!doc.lineas?.length) throw new Error("Agregá al menos una línea.");
  if (doc.lineas.some((l) => !(Number(l.cantidad) > 0))) throw new Error("Todas las líneas necesitan una cantidad mayor a cero.");
  if (doc.lineas.some((l) => !String(l.descripcion || "").trim())) throw new Error("Todas las líneas necesitan una descripción.");
  if (doc.moneda && doc.moneda !== "PYG" && !(Number(doc.cotizacion) > 0)) throw new Error("Indicá la cotización de la moneda.");
  if (def.numeroExterno) {
    if (!/^\d{3}-\d{3}-\d{7}$/.test(String(doc.numero || ""))) throw new Error("El número del comprobante debe tener el formato 001-001-0000001.");
    if (!/^\d{8}$/.test(String(doc.timbrado || ""))) throw new Error("El timbrado debe tener 8 dígitos.");
  }
  if (doc.condicion === "credito" && !doc.vencimiento) throw new Error("Indicá el vencimiento o los días de plazo.");
}

// Arma el documento final a partir de lo que cargó el usuario (siempre recalcula montos en el cliente).
export function prepararDocumento(tipo, datos) {
  const dec = decimalesMoneda(datos.moneda || "PYG");
  const lineas = (datos.lineas || []).map((l) => {
    const c = calcularLinea(l, dec);
    return { ...c, id: l.id || uid(), atendida: Number(l.atendida) || 0 };
  });
  const totales = calcularTotales(lineas, dec);
  const vencimiento = datos.condicion === "credito" ? datos.vencimiento || sumarDias(datos.fecha, datos.plazoDias || 30) : datos.fecha;
  return { ...datos, tipo, lineas, totales, total: totales.total, totalGs: enGs(totales.total, datos), vencimiento, periodo: String(datos.fecha || "").slice(0, 7) };
}

// ---------- Guardar borrador ----------
export async function guardarBorrador(ctx, tipo, datos, id = null) {
  const def = tipoDoc(tipo);
  const doc = prepararDocumento(tipo, datos);
  let actual = null;
  if (id) {
    actual = await ctx.db.obtener(ctx.rutaEmpresa(def.coleccion), id);
    if (actual && !EDITABLES.includes(actual.estado)) throw new Error(`No se puede modificar: el documento está ${estadoInfo(actual.estado).nombre.toLowerCase()}.`);
  }
  validar(ctx, tipo, doc);
  if (def.numeroExterno) {
    const repetido = (await ctx.db.listar(ctx.rutaEmpresa(def.coleccion))).find((d) => d.id !== id && d.estado !== "anulado" && d.terceroId === doc.terceroId && d.numero === doc.numero && d.timbrado === doc.timbrado && (d.tipo || tipo) === tipo);
    if (repetido) throw new Error(`Ya existe el comprobante ${doc.numero} de este ${def.tercero}.`);
  }
  // Un pedido que vino del portal (número provisorio WEB-…) recibe su número definitivo al revisarlo.
  if ((!id || actual?.estado === "solicitado") && !def.numeroExterno && !def.numeroFiscal) {
    if (actual?.estado === "solicitado") doc.numeroPortal = actual.numero;
    Object.assign(doc, await tomarNumero(ctx, tipo));
  }
  if (!id && def.numeroFiscal) doc.numero = doc.numero || "(se asigna al confirmar)";
  doc.estado = "borrador";
  return ctx.db.guardar(ctx.rutaEmpresa(def.coleccion), doc, id);
}

// ---------- Flujo ----------
// Pedidos: enviar → (aprobación) → aprobado. Facturas: confirmar → (aprobación) → emitido.
export async function enviar(ctx, tipo, doc) {
  const def = tipoDoc(tipo);
  if (!EDITABLES.includes(doc.estado)) throw new Error("Sólo se envían documentos en borrador, rechazados o recibidos por el portal.");
  validar(ctx, tipo, doc);
  const regla = await reglaPara(ctx, tipo, doc);
  if (regla) {
    await ctx.db.guardar(ctx.rutaEmpresa(def.coleccion), { estado: "pendiente", aprobacion: iniciarAprobacion(ctx, regla) }, doc.id);
    return "pendiente";
  }
  if (tipo.startsWith("pedido")) {
    await ctx.db.guardar(ctx.rutaEmpresa(def.coleccion), { estado: "aprobado", aprobacion: null }, doc.id);
    return "aprobado";
  }
  await confirmarFactura(ctx, tipo, doc);
  return "emitido";
}

// Se llama cuando la última instancia de aprobación firma.
export async function alAprobar(ctx, tipo, doc) {
  if (tipo.startsWith("pedido")) return ctx.db.guardar(ctx.rutaEmpresa(tipoDoc(tipo).coleccion), { estado: "aprobado" }, doc.id);
  return confirmarFactura(ctx, tipo, { ...doc, estado: "aprobado" });
}

// Confirma una factura o nota de crédito: numera (venta), fija el saldo, descuenta lo pendiente del
// pedido de origen, registra el asiento y el movimiento de stock, todo en un lote.
export async function confirmarFactura(ctx, tipo, doc) {
  const def = tipoDoc(tipo);
  const ruta = ctx.rutaEmpresa(def.coleccion);
  const final = { ...doc };
  if (def.numeroFiscal && (!final.numero || final.numero.startsWith("("))) {
    let serie = ctx.params.numeracion?.[tipo] || {};
    // La nota de crédito usa su propia numeración pero, si no tiene timbrado propio, el de la factura.
    if (!serie.timbrado && tipo === "notaCreditoVenta") {
      const fv = ctx.params.numeracion?.facturaVenta || {};
      serie = { ...serie, timbrado: fv.timbrado, vigenciaDesde: fv.vigenciaDesde, vigenciaHasta: fv.vigenciaHasta };
    }
    if (!serie.timbrado) throw new Error("Configurá el timbrado de la serie en Configuración → Numeración antes de emitir.");
    if (serie.vigenciaHasta && final.fecha > serie.vigenciaHasta) throw new Error(`El timbrado ${serie.timbrado} venció el ${serie.vigenciaHasta}.`);
    Object.assign(final, await tomarNumero(ctx, tipo));
    final.timbrado = serie.timbrado;
  }
  const signo = def.signo || 1;
  const ops = [];
  const cambios = { estado: "emitido", numero: final.numero, correlativo: final.correlativo ?? null, timbrado: final.timbrado || doc.timbrado || "", saldo: final.total, confirmadoEn: new Date().toISOString(), confirmadoPor: ctx.usuario?.email || "" };

  // Pedido de origen: suma lo atendido por línea y recalcula su estado.
  if (doc.origen?.id && doc.origen.tipo?.startsWith("pedido")) {
    const defO = tipoDoc(doc.origen.tipo);
    const pedido = await ctx.db.obtener(ctx.rutaEmpresa(defO.coleccion), doc.origen.id);
    if (pedido) ops.push({ ruta: ctx.rutaEmpresa(defO.coleccion), id: pedido.id, doc: atenderPedido(pedido, doc.lineas, 1) });
  }
  // Nota de crédito: reduce el saldo de la factura asociada.
  if (signo < 0 && doc.origen?.id) {
    const factura = await ctx.db.obtener(ruta, doc.origen.id);
    if (factura) {
      const nuevoSaldo = redondear((Number(factura.saldo) || 0) - final.total, decimalesMoneda(factura.moneda));
      ops.push({ ruta, id: factura.id, doc: { saldo: Math.max(0, nuevoSaldo), estado: nuevoSaldo <= 0 ? "pagado" : "pagadoParcial" } });
      cambios.saldo = Math.max(0, -nuevoSaldo); // si la NC supera el saldo, queda a favor
      if (cambios.saldo === 0) cambios.estado = "pagado";
    }
  }
  if (ctx.params.asientoAutomatico && ctx.moduloActivo("contabilidad")) {
    const asiento = await asientoDeFactura(ctx, tipo, { ...doc, ...cambios });
    const { ops: opsA, id } = await opsAsiento(ctx, asiento);
    ops.push(...opsA);
    cambios.asientoId = id;
  }
  if (ctx.params.controlStock && ctx.moduloActivo("inventario")) ops.push(...(await opsStock(ctx, tipo, { ...doc, ...cambios })));
  ops.unshift({ ruta, id: doc.id, doc: cambios });
  await ctx.db.escribirVarios(ops);
  emitir(ctx, `${tipo}.emitida`, { ...doc, ...cambios, tipo });
  return cambios;
}

// Avisa a las integraciones (webhooks) sin demorar ni frenar la operación.
function emitir(ctx, evento, datos) {
  import("../plataforma/integraciones.js").then((m) => m.emitirEvento(ctx, evento, datos)).catch(() => {});
}

function atenderPedido(pedido, lineasFactura, signo) {
  const lineas = pedido.lineas.map((l) => {
    const usadas = lineasFactura.filter((x) => x.origenLinea === l.id).reduce((s, x) => s + Number(x.cantidad || 0), 0);
    return { ...l, atendida: Math.max(0, (Number(l.atendida) || 0) + signo * usadas) };
  });
  const completo = lineas.every((l) => l.atendida >= l.cantidad);
  const alguno = lineas.some((l) => l.atendida > 0);
  return { lineas, estado: completo ? "cerrado" : alguno ? "parcial" : "aprobado" };
}

async function opsStock(ctx, tipo, doc) {
  const def = tipoDoc(tipo);
  const productos = await ctx.db.listar(ctx.rutaEmpresa("productos"));
  const sentido = (def.lado === "compra" ? 1 : -1) * (def.signo || 1);
  return doc.lineas
    .filter((l) => productos.find((p) => p.id === l.productoId)?.tipo === "bien")
    .map((l) => ({
      ruta: ctx.rutaEmpresa("movimientosStock"),
      id: uid(),
      nuevo: true,
      doc: { fecha: doc.fecha, periodo: doc.periodo, productoId: l.productoId, descripcion: l.descripcion, depositoId: doc.depositoId || "", cantidad: sentido * l.cantidad, costo: def.lado === "compra" ? l.base / (l.cantidad || 1) : null, origen: { tipo, id: doc.id, numero: doc.numero } },
    }));
}

// Anula: revierte saldo en el origen, el asiento y el stock. Una factura con pagos aplicados no se anula.
export async function anular(ctx, tipo, doc, motivo) {
  const def = tipoDoc(tipo);
  const ruta = ctx.rutaEmpresa(def.coleccion);
  if (doc.estado === "anulado") throw new Error("El documento ya está anulado.");
  if (def.afectaSaldo && !EDITABLES.includes(doc.estado) && Number(doc.saldo) !== Number(doc.total)) throw new Error("Tiene pagos, cobros o notas de crédito aplicados: anulá primero esos movimientos.");
  if (tipo.startsWith("pedido") && (doc.lineas || []).some((l) => l.atendida > 0)) throw new Error("El pedido ya tiene facturas: anulá primero las facturas.");
  const ops = [{ ruta, id: doc.id, doc: { estado: "anulado", saldo: 0, anuladoEn: new Date().toISOString(), anuladoPor: ctx.usuario?.email || "", motivoAnulacion: motivo || "" } }];
  const confirmada = ["emitido", "pagadoParcial", "pagado"].includes(doc.estado);
  if (confirmada && doc.origen?.id && doc.origen.tipo?.startsWith("pedido")) {
    const defO = tipoDoc(doc.origen.tipo);
    const pedido = await ctx.db.obtener(ctx.rutaEmpresa(defO.coleccion), doc.origen.id);
    if (pedido) ops.push({ ruta: ctx.rutaEmpresa(defO.coleccion), id: pedido.id, doc: atenderPedido(pedido, doc.lineas, -1) });
  }
  if (confirmada && (def.signo || 1) < 0 && doc.origen?.id) {
    const factura = await ctx.db.obtener(ruta, doc.origen.id);
    if (factura) {
      const saldo = redondear((Number(factura.saldo) || 0) + Number(doc.total), decimalesMoneda(factura.moneda));
      ops.push({ ruta, id: factura.id, doc: { saldo, estado: saldo >= factura.total ? "emitido" : "pagadoParcial" } });
    }
  }
  if (doc.asientoId) ops.push(...opsAnularAsiento(ctx, doc.asientoId, motivo));
  if (confirmada && ctx.moduloActivo("inventario")) {
    const movs = (await ctx.db.listar(ctx.rutaEmpresa("movimientosStock"))).filter((m) => m.origen?.id === doc.id);
    for (const m of movs) ops.push({ ruta: ctx.rutaEmpresa("movimientosStock"), id: m.id, doc: { anulado: true, cantidad: 0, cantidadOriginal: m.cantidad } });
  }
  await ctx.db.escribirVarios(ops);
  if (confirmada) emitir(ctx, "documento.anulado", { ...doc, tipo, estado: "anulado", motivoAnulacion: motivo || "" });
}

// Prepara (sin guardar) el documento destino a partir de un pedido o de una factura (para la NC).
export function convertir(origenTipo, origen, destinoTipo) {
  const lineas = (origen.lineas || [])
    .map((l) => ({ ...l, id: uid(), origenLinea: l.id, cantidad: destinoTipo.startsWith("notaCredito") ? l.cantidad : Math.max(0, l.cantidad - (Number(l.atendida) || 0)), atendida: 0 }))
    .filter((l) => l.cantidad > 0);
  if (!lineas.length) throw new Error("No quedan cantidades pendientes en este documento.");
  return {
    terceroId: origen.terceroId,
    terceroNombre: origen.terceroNombre,
    terceroRuc: origen.terceroRuc,
    fecha: hoyISO(),
    moneda: origen.moneda || "PYG",
    cotizacion: origen.cotizacion || 1,
    condicion: origen.condicion || "contado",
    plazoDias: origen.plazoDias || 0,
    centroCosto: origen.centroCosto || "",
    depositoId: origen.depositoId || "",
    observaciones: origen.observaciones || "",
    origen: { tipo: origenTipo, id: origen.id, numero: origen.numero, timbrado: origen.timbrado || "" },
    lineas,
  };
}

// Variación de la factura frente al pedido (para avisar si supera la tolerancia configurada).
export async function controlContraPedido(ctx, doc) {
  if (!doc.origen?.id || !doc.origen.tipo?.startsWith("pedido")) return null;
  const pedido = await ctx.db.obtener(ctx.rutaEmpresa(tipoDoc(doc.origen.tipo).coleccion), doc.origen.id);
  if (!pedido) return null;
  const avisos = [];
  for (const l of doc.lineas) {
    const lp = pedido.lineas.find((x) => x.id === l.origenLinea);
    if (!lp) { avisos.push(`"${l.descripcion}" no está en el pedido.`); continue; }
    const pendiente = lp.cantidad - (Number(lp.atendida) || 0);
    if (l.cantidad > pendiente) avisos.push(`"${l.descripcion}": se factura ${l.cantidad} y quedan ${pendiente} pendientes.`);
    const tol = Number(ctx.params.toleranciaFacturaPedido) || 0;
    if (l.precio > lp.precio * (1 + tol / 100)) avisos.push(`"${l.descripcion}": el precio ${l.precio} supera el del pedido (${lp.precio}).`);
  }
  return avisos;
}
