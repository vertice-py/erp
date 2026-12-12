// Cotizaciones y diferencia de cambio.
// Un pago/cobro en moneda extranjera cancela facturas registradas con otra cotización. El asiento
// del movimiento usa la cotización del día del pago, el de la factura la de su fecha: la diferencia
// queda en la cuenta del proveedor/cliente. Este cálculo la lleva a Diferencia de cambio.
import { redondear } from "../utils.js";

// Busca la cotización vigente (último día con dato <= fecha). cotizaciones: [{ fecha, monedas: { USD: { compra, venta } } }]
export function cotizacionPara(cotizaciones, moneda, fecha, lado = "venta") {
  if (!moneda || moneda === "PYG") return 1;
  const lista = cotizaciones.filter((c) => c.fecha <= fecha && Number(c.monedas?.[moneda]?.[lado]) > 0).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  return lista.length ? Number(lista[0].monedas[moneda][lado]) : null;
}

// aplicaciones: [{ docId, numero, importe, cotizacionFactura }]; cotMov: cotización del movimiento.
// Devuelve el detalle por factura y el total. Para pagos: positivo = pérdida (se pagó más en Gs);
// para cobros: positivo = ganancia (se cobró más en Gs).
export function diferenciaCambio(tipo, aplicaciones, cotMov) {
  const detalle = (aplicaciones || []).map((a) => {
    const cf = Number(a.cotizacionFactura) || 0;
    const imp = Number(a.importe) || 0;
    const gsFactura = redondear(imp * cf, 0);
    const gsMov = redondear(imp * (Number(cotMov) || 0), 0);
    return { docId: a.docId, numero: a.numero, importe: imp, cotizacionFactura: cf, cotizacionMovimiento: Number(cotMov) || 0, gsFactura, gsMovimiento: gsMov, diferencia: gsMov - gsFactura };
  });
  const total = detalle.reduce((s, d) => s + d.diferencia, 0);
  const resultado = total === 0 ? "ninguna" : (tipo === "pago" ? (total > 0 ? "perdida" : "ganancia") : (total > 0 ? "ganancia" : "perdida"));
  return { detalle, total, monto: Math.abs(total), resultado };
}

// Líneas del asiento que limpia el saldo residual del tercero.
//  Pago con pérdida:  D Dif. cambio negativa / H Proveedores
//  Pago con ganancia: D Proveedores / H Dif. cambio positiva
//  Cobro con ganancia: D Clientes / H Dif. cambio positiva
//  Cobro con pérdida:  D Dif. cambio negativa / H Clientes
export function lineasDiferencia(tipo, dif, cuentas, ctaTercero = "") {
  if (!dif.monto) return [];
  const tercero = ctaTercero || (tipo === "pago" ? cuentas.proveedores : cuentas.clientes);
  const m = dif.monto;
  if (dif.resultado === "perdida") return [{ cuenta: cuentas.diferenciaCambioNeg, debe: m, haber: 0, descripcion: "Diferencia de cambio negativa" }, { cuenta: tercero, debe: 0, haber: m, descripcion: "Ajuste por cotización" }];
  return [{ cuenta: tercero, debe: m, haber: 0, descripcion: "Ajuste por cotización" }, { cuenta: cuentas.diferenciaCambioPos, debe: 0, haber: m, descripcion: "Diferencia de cambio positiva" }];
}

export function validarCotizacion(doc, monedas) {
  if (!doc.fecha) throw new Error("Falta la fecha.");
  let alguna = false;
  for (const m of monedas) {
    const c = doc.monedas?.[m] || {};
    if ((Number(c.compra) || 0) < 0 || (Number(c.venta) || 0) < 0) throw new Error(`La cotización de ${m} no puede ser negativa.`);
    if (Number(c.compra) > 0 && Number(c.venta) > 0 && Number(c.compra) > Number(c.venta)) throw new Error(`En ${m} la compra no debería superar a la venta.`);
    if (Number(c.compra) > 0 || Number(c.venta) > 0) alguna = true;
  }
  if (!alguna) throw new Error("Cargá al menos una cotización.");
  return true;
}
