// Libros fiscales a partir de las facturas confirmadas: Libro IVA compras y ventas, resumen de
// IVA del periodo y el archivo RG 90 para Marangatu (mismo formato que Contable PY).
import { TIPOS_DOC } from "../config.js";
import { fmtFecha, redondear, separarRuc } from "../utils.js";

export const COLUMNAS_RG90 = [
  { campo: "tipoRegistro", titulo: "Tipo de registro" },
  { campo: "tipoIdentificacion", titulo: "Tipo de identificación" },
  { campo: "numeroIdentificacion", titulo: "Número de identificación" },
  { campo: "razonSocial", titulo: "Nombre o razón social" },
  { campo: "codigoComprobante", titulo: "Tipo de comprobante" },
  { campo: "fecha", titulo: "Fecha de emisión" },
  { campo: "timbrado", titulo: "Número de timbrado" },
  { campo: "numeroComprobante", titulo: "Número de comprobante" },
  { campo: "monto10", titulo: "Monto gravado 10% (IVA incluido)" },
  { campo: "monto5", titulo: "Monto gravado 5% (IVA incluido)" },
  { campo: "exenta", titulo: "Monto no gravado o exento" },
  { campo: "total", titulo: "Monto total del comprobante" },
  { campo: "condicion", titulo: "Condición de venta" },
  { campo: "monedaExtranjera", titulo: "Operación en moneda extranjera" },
  { campo: "imputaIVA", titulo: "Imputa al IVA" },
  { campo: "imputaIRE", titulo: "Imputa al IRE" },
  { campo: "imputaIRP", titulo: "Imputa al IRP-RSP" },
  { campo: "noImputa", titulo: "No imputa" },
  { campo: "comprobanteAsociado", titulo: "Número comprobante asociado" },
  { campo: "timbradoAsociado", titulo: "Timbrado comprobante asociado" },
];

const CONFIRMADOS = ["emitido", "pagadoParcial", "pagado"];
const gs = (m, d) => redondear((Number(m) || 0) * (d.moneda && d.moneda !== "PYG" ? Number(d.cotizacion) || 1 : 1), 0);

// Registros del libro IVA (en guaraníes), con signo negativo para notas de crédito.
export async function libroIVA(ctx, lado, periodo) {
  const coleccion = lado === "compra" ? "facturasCompra" : "facturasVenta";
  const docs = (await ctx.db.listar(ctx.rutaEmpresa(coleccion))).filter((d) => d.periodo === periodo && CONFIRMADOS.includes(d.estado));
  const terceros = await ctx.db.listar(ctx.rutaEmpresa("terceros"));
  return docs
    .map((d) => {
      const def = TIPOS_DOC[d.tipo] || {};
      const s = def.signo || 1;
      const t = d.totales || {};
      const ter = terceros.find((x) => x.id === d.terceroId) || {};
      return {
        id: d.id, tipo: d.tipo, tipoNombre: def.nombre, codigoSet: def.codigoSet, signo: s,
        fecha: d.fecha, numero: d.numero, timbrado: d.timbrado || "", condicion: d.condicion,
        ruc: ter.ruc || d.terceroRuc || "", dv: ter.dv ?? "", tipoIdentificacion: ter.tipoIdentificacion || "11", razonSocial: ter.razonSocial || d.terceroNombre || "",
        moneda: d.moneda || "PYG",
        gravado10: s * gs(t.gravado10, d), iva10: s * gs(t.iva10, d), gravado5: s * gs(t.gravado5, d), iva5: s * gs(t.iva5, d), exenta: s * gs(t.exenta, d), total: s * gs(t.total, d),
        imputaIVA: d.imputaIVA !== false, imputaIRE: d.imputaIRE !== false, imputaIRP: Boolean(d.imputaIRP), noImputa: Boolean(d.noImputa),
        asociado: d.origen?.tipo?.startsWith("factura") ? { numero: d.origen.numero, timbrado: d.origen.timbrado || "" } : null,
        origen: "factura",
      };
    })
    .concat(lado === "compra" ? await comprasDeCajaChica(ctx, periodo) : [])
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.numero).localeCompare(String(b.numero)));
}

export function resumenIVA(compras, ventas, retencionesRecibidas = 0) {
  const suma = (l, k) => l.filter((r) => r.imputaIVA).reduce((s, r) => s + r[k], 0);
  const debito = suma(ventas, "iva10") + suma(ventas, "iva5");
  const credito = suma(compras, "iva10") + suma(compras, "iva5");
  return {
    ventasGravadas10: suma(ventas, "gravado10"), ventasGravadas5: suma(ventas, "gravado5"), ventasExentas: suma(ventas, "exenta"),
    comprasGravadas10: suma(compras, "gravado10"), comprasGravadas5: suma(compras, "gravado5"), comprasExentas: suma(compras, "exenta"),
    debito, credito, retencionesRecibidas,
    saldo: debito - credito - retencionesRecibidas,
  };
}

export function filaRG90(r, lado, rg) {
  const sn = (v) => (v ? "S" : "N");
  const abs = (v) => Math.abs(Math.round(v || 0));
  return {
    tipoRegistro: lado === "venta" ? rg.codigoVenta : rg.codigoCompra,
    tipoIdentificacion: r.tipoIdentificacion,
    numeroIdentificacion: r.ruc,
    razonSocial: r.razonSocial,
    codigoComprobante: r.codigoSet,
    fecha: fmtFecha(r.fecha),
    timbrado: r.timbrado,
    numeroComprobante: r.numero,
    monto10: abs(r.gravado10),
    monto5: abs(r.gravado5),
    exenta: abs(r.exenta),
    total: abs(r.total),
    condicion: r.condicion === "credito" ? rg.codigoCredito : rg.codigoContado,
    monedaExtranjera: sn(r.moneda !== "PYG"),
    imputaIVA: sn(r.imputaIVA),
    imputaIRE: sn(r.imputaIRE),
    imputaIRP: sn(r.imputaIRP),
    noImputa: sn(r.noImputa),
    comprobanteAsociado: r.asociado?.numero || "",
    timbradoAsociado: r.asociado?.timbrado || "",
  };
}

export function validarRG90(r) {
  const e = [];
  if (!r.ruc) e.push("Sin RUC o documento");
  if (!/^\d{8}$/.test(String(r.timbrado || ""))) e.push("Timbrado inválido");
  if (!/^\d{3}-\d{3}-\d{7}$/.test(String(r.numero || ""))) e.push("Número inválido");
  if (!r.razonSocial) e.push("Sin razón social");
  return e;
}

export function nombreArchivoRG90(plantilla, empresa, periodo) {
  const [a, m] = periodo.split("-");
  return String(plantilla || "{RUC}_REG_{MM}{AAAA}_V0001").replace("{RUC}", empresa?.ruc || "").replace("{MM}", m).replace("{AAAA}", a);
}
// Facturas pagadas con caja chica (rendiciones ya repuestas): su IVA es crédito fiscal y van al libro de
// compras, a la RG 90 y a la liquidación (F120), marcadas con origen "cajaChica".
export async function comprasDeCajaChica(ctx, periodo) {
  let rendiciones = [];
  try {
    rendiciones = await ctx.db.listar(ctx.rutaEmpresa("rendicionesCaja"));
  } catch {
    return [];
  }
  const def = TIPOS_DOC.facturaCompra || {};
  const filas = [];
  for (const r of rendiciones) {
    if (r.estado !== "repuesta" || r.eliminado) continue;
    (r.comprobantes || []).forEach((c, i) => {
      const fecha = c.fecha || r.fecha;
      if (c.tipo !== "factura" || String(fecha || "").slice(0, 7) !== periodo) return;
      const monto = redondear(Number(c.monto) || 0, 0);
      const tasa = Number(c.tasa) || 0;
      const iva = tasa ? redondear(Number(c.iva) || (monto * tasa) / (100 + tasa), 0) : 0;
      const { ruc, dv } = separarRuc(String(c.ruc || ""));
      filas.push({
        id: `${r.id}#${i}`, tipo: "facturaCompra", tipoNombre: `${def.nombre || "Factura de compra"} (caja chica)`, codigoSet: def.codigoSet, signo: 1,
        fecha, numero: c.numero || "", timbrado: c.timbrado || "", condicion: "contado",
        ruc: ruc || "", dv: ruc ? dv : "", tipoIdentificacion: "11", razonSocial: c.proveedor || "", moneda: "PYG",
        gravado10: tasa === 10 ? monto : 0, iva10: tasa === 10 ? iva : 0, gravado5: tasa === 5 ? monto : 0, iva5: tasa === 5 ? iva : 0,
        exenta: tasa ? 0 : monto, total: monto,
        imputaIVA: true, imputaIRE: true, imputaIRP: false, noImputa: false, asociado: null,
        origen: "cajaChica", rendicionId: r.id,
      });
    });
  }
  return filas;
}