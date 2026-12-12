// Liquidación mensual de IVA (resumen con la lógica del Formulario 120 de la DNIT).
// Toma los registros del libro IVA (libroIVA de fiscal.js, en Gs, NC con signo negativo).
// Los rubros son de referencia: el formulario oficial se completa en Marangatu.
import { redondear } from "../utils.js";

const suma = (l, k) => redondear(l.filter((r) => r.imputaIVA !== false).reduce((s, r) => s + (Number(r[k]) || 0), 0), 0);

export function liquidacionIVA({ ventas = [], compras = [], retencionesRecibidas = 0, saldoFavorAnterior = 0, otrosCreditos = 0 }) {
  const r = {
    ventasGravadas10: suma(ventas, "gravado10"), ventasGravadas5: suma(ventas, "gravado5"), ventasExentas: suma(ventas, "exenta"),
    debito10: suma(ventas, "iva10"), debito5: suma(ventas, "iva5"),
    comprasGravadas10: suma(compras, "gravado10"), comprasGravadas5: suma(compras, "gravado5"), comprasExentas: suma(compras, "exenta"),
    credito10: suma(compras, "iva10"), credito5: suma(compras, "iva5"),
    retencionesRecibidas: redondear(Number(retencionesRecibidas) || 0, 0),
    saldoFavorAnterior: redondear(Number(saldoFavorAnterior) || 0, 0),
    otrosCreditos: redondear(Number(otrosCreditos) || 0, 0),
  };
  r.debitoTotal = r.debito10 + r.debito5;
  r.creditoPeriodo = r.credito10 + r.credito5;
  r.creditoTotal = r.creditoPeriodo + r.retencionesRecibidas + r.saldoFavorAnterior + r.otrosCreditos;
  const neto = r.debitoTotal - r.creditoTotal;
  r.aPagar = neto > 0 ? neto : 0;
  r.saldoFavorSiguiente = neto < 0 ? -neto : 0;
  return r;
}

// Filas para mostrar/exportar (rubro, descripción, importe).
export function filasLiquidacion(r) {
  return [
    { rubro: "1", descripcion: "Ventas gravadas 10% (sin IVA)", importe: r.ventasGravadas10 },
    { rubro: "1", descripcion: "Ventas gravadas 5% (sin IVA)", importe: r.ventasGravadas5 },
    { rubro: "1", descripcion: "Ventas exentas", importe: r.ventasExentas },
    { rubro: "2", descripcion: "Débito fiscal IVA 10%", importe: r.debito10 },
    { rubro: "2", descripcion: "Débito fiscal IVA 5%", importe: r.debito5 },
    { rubro: "2", descripcion: "Total débito fiscal", importe: r.debitoTotal, total: true },
    { rubro: "3", descripcion: "Compras gravadas 10% (sin IVA)", importe: r.comprasGravadas10 },
    { rubro: "3", descripcion: "Compras gravadas 5% (sin IVA)", importe: r.comprasGravadas5 },
    { rubro: "3", descripcion: "Compras exentas", importe: r.comprasExentas },
    { rubro: "4", descripcion: "Crédito fiscal IVA 10%", importe: r.credito10 },
    { rubro: "4", descripcion: "Crédito fiscal IVA 5%", importe: r.credito5 },
    { rubro: "4", descripcion: "Retenciones de IVA recibidas", importe: r.retencionesRecibidas },
    { rubro: "4", descripcion: "Saldo a favor del periodo anterior", importe: r.saldoFavorAnterior },
    { rubro: "4", descripcion: "Otros créditos", importe: r.otrosCreditos },
    { rubro: "4", descripcion: "Total créditos", importe: r.creditoTotal, total: true },
    { rubro: "5", descripcion: "Impuesto a pagar", importe: r.aPagar, total: true },
    { rubro: "5", descripcion: "Saldo a favor para el próximo periodo", importe: r.saldoFavorSiguiente, total: true },
  ];
}

// Asiento de cierre del IVA del periodo:
//  D IVA débito 10/5 · H IVA crédito 10/5 · H Retenciones recibidas · H IVA a pagar (o D crédito remanente).
export function lineasCierreIVA(r, cuentas) {
  const L = (cuenta, debe, haber, descripcion) => ({ cuenta, debe, haber, descripcion });
  const lineas = [
    L(cuentas.ivaDebito10, r.debito10, 0, "Cierre IVA débito 10%"),
    L(cuentas.ivaDebito5, r.debito5, 0, "Cierre IVA débito 5%"),
    L(cuentas.ivaCredito10, 0, r.credito10, "Cierre IVA crédito 10%"),
    L(cuentas.ivaCredito5, 0, r.credito5, "Cierre IVA crédito 5%"),
    L(cuentas.retencionesRecibidas, 0, r.retencionesRecibidas, "Retenciones aplicadas"),
  ];
  const neto = r.debitoTotal - r.creditoPeriodo - r.retencionesRecibidas;
  // El saldo a favor anterior ya está en IVA crédito (no se cerró): sólo se aplica contra el impuesto.
  if (neto > 0) {
    const aplicaAnterior = Math.min(neto, r.saldoFavorAnterior);
    if (aplicaAnterior) lineas.push(L(cuentas.ivaCredito10, 0, aplicaAnterior, "Aplicación de saldo a favor anterior"));
    if (neto - aplicaAnterior) lineas.push(L(cuentas.ivaAPagar, 0, neto - aplicaAnterior, "IVA a pagar"));
  } else if (neto < 0) {
    lineas.push(L(cuentas.ivaCredito10, -neto, 0, "Saldo a favor a trasladar"));
  }
  return lineas.filter((l) => l.cuenta && (l.debe || l.haber));
}
