// Pruebas de los cálculos de cheques, diferencia de cambio, kardex CPP, IVA 120, IPS REI y caja chica.
// Uso: node herramientas/pruebas-pyme.mjs
import assert from "node:assert/strict";
import { kardexCPP, ordenarMovs } from "../js/erp/kardex.js";
import { diferenciaCambio, lineasDiferencia, cotizacionPara, validarCotizacion } from "../js/erp/cambio.js";
import { liquidacionIVA, lineasCierreIVA } from "../js/erp/iva120.js";
import { lineasCheque, transicionPermitida, cuentasExtra, porVencer, validarCheque } from "../js/erp/cheques.js";
import { textoREI, nombreArchivoREI, parametrosREI, validarREI } from "../js/erp/ipsRei.js";
import { totalesRendicion, disponible, validarRendicion, lineasReposicion } from "../js/erp/cajaChica.js";

let ok = 0;
const t = (nombre, fn) => { fn(); ok++; console.log("✓", nombre); };
const balancea = (l) => assert.equal(l.reduce((s, x) => s + x.debe, 0), l.reduce((s, x) => s + x.haber, 0));
const cuentas = cuentasExtra({});

t("CPP: entradas a distinto costo y salida al promedio", () => {
  const k = kardexCPP([
    { id: "1", fecha: "2026-01-01", cantidad: 10, costo: 1000 },
    { id: "2", fecha: "2026-01-02", cantidad: 10, costo: 2000 },
    { id: "3", fecha: "2026-01-03", cantidad: -5, costo: null },
  ]);
  assert.equal(k.filas[1].costoPromedio, 1500);
  assert.equal(k.filas[2].importeSalida, 7500);
  assert.equal(k.saldoCantidad, 15);
  assert.equal(k.saldoValor, 22500);
});

t("CPP: entrada sin costo se valúa al promedio y anulados se ignoran", () => {
  const k = kardexCPP([
    { id: "1", fecha: "2026-01-01", cantidad: 4, costo: 500 },
    { id: "2", fecha: "2026-01-02", cantidad: 2, costo: null },
    { id: "3", fecha: "2026-01-02", cantidad: 99, costo: 1, anulado: true },
  ]);
  assert.equal(k.saldoCantidad, 6);
  assert.equal(k.costoPromedio, 500);
});

t("CPP: stock negativo y luego entrada toma el costo de la entrada", () => {
  const k = kardexCPP([
    { id: "1", fecha: "2026-01-01", cantidad: -2, costo: null },
    { id: "2", fecha: "2026-01-02", cantidad: 5, costo: 300 },
  ]);
  assert.equal(k.saldoCantidad, 3);
  assert.equal(k.saldoValor, 900);
});

t("CPP: ordenar pone entradas antes que salidas el mismo día", () => {
  const o = ordenarMovs([{ id: "b", fecha: "2026-01-01", cantidad: -1 }, { id: "a", fecha: "2026-01-01", cantidad: 3 }]);
  assert.equal(o[0].id, "a");
});

t("Diferencia de cambio: pago con pérdida", () => {
  const d = diferenciaCambio("pago", [{ docId: "f", numero: "1", importe: 100, cotizacionFactura: 7300 }], 7400);
  assert.equal(d.total, 10000);
  assert.equal(d.resultado, "perdida");
  const l = lineasDiferencia("pago", d, cuentas);
  balancea(l);
  assert.equal(l[0].cuenta, cuentas.diferenciaCambioNeg);
  assert.equal(l[1].cuenta, cuentas.proveedores);
});

t("Diferencia de cambio: cobro con ganancia y pago con ganancia", () => {
  const c = diferenciaCambio("cobro", [{ importe: 50, cotizacionFactura: 7000 }], 7100);
  assert.equal(c.resultado, "ganancia");
  const lc = lineasDiferencia("cobro", c, cuentas);
  assert.equal(lc[0].cuenta, cuentas.clientes);
  assert.equal(lc[1].cuenta, cuentas.diferenciaCambioPos);
  const p = diferenciaCambio("pago", [{ importe: 50, cotizacionFactura: 7100 }], 7000);
  assert.equal(p.resultado, "ganancia");
  assert.equal(lineasDiferencia("pago", p, cuentas)[0].cuenta, cuentas.proveedores);
  assert.equal(diferenciaCambio("pago", [{ importe: 1, cotizacionFactura: 7000 }], 7000).resultado, "ninguna");
});

t("Cotización vigente: último día con dato", () => {
  const cot = [{ fecha: "2026-01-01", monedas: { USD: { compra: 7000, venta: 7100 } } }, { fecha: "2026-01-05", monedas: { USD: { compra: 7050, venta: 7150 } } }];
  assert.equal(cotizacionPara(cot, "USD", "2026-01-04"), 7100);
  assert.equal(cotizacionPara(cot, "USD", "2026-01-09", "compra"), 7050);
  assert.equal(cotizacionPara(cot, "PYG", "2026-01-09"), 1);
  assert.equal(cotizacionPara(cot, "BRL", "2026-01-09"), null);
  assert.throws(() => validarCotizacion({ fecha: "2026-01-01", monedas: { USD: { compra: 7200, venta: 7100 } } }, ["USD"]));
});

const ventas = [{ gravado10: 1000000, iva10: 100000, gravado5: 200000, iva5: 10000, exenta: 50000 }, { gravado10: -100000, iva10: -10000, gravado5: 0, iva5: 0, exenta: 0 }];
const compras = [{ gravado10: 500000, iva10: 50000, gravado5: 0, iva5: 0, exenta: 0 }, { gravado10: 300000, iva10: 30000, imputaIVA: false }];

t("IVA 120: impuesto a pagar con NC y compras que no imputan", () => {
  const r = liquidacionIVA({ ventas, compras, retencionesRecibidas: 5000, saldoFavorAnterior: 15000 });
  assert.equal(r.debitoTotal, 100000);
  assert.equal(r.creditoPeriodo, 50000);
  assert.equal(r.creditoTotal, 70000);
  assert.equal(r.aPagar, 30000);
  assert.equal(r.saldoFavorSiguiente, 0);
  const l = lineasCierreIVA(r, cuentas);
  balancea(l);
  assert.equal(l.find((x) => x.cuenta === cuentas.ivaAPagar).haber, 30000);
});

t("IVA 120: saldo a favor", () => {
  const r = liquidacionIVA({ ventas: [{ iva10: 10000, gravado10: 100000 }], compras: [{ iva10: 30000, gravado10: 300000 }], saldoFavorAnterior: 5000 });
  assert.equal(r.aPagar, 0);
  assert.equal(r.saldoFavorSiguiente, 25000);
  balancea(lineasCierreIVA(r, cuentas));
});

t("Cheques: transiciones", () => {
  assert.ok(transicionPermitida("recibido", "cartera", "depositado"));
  assert.ok(!transicionPermitida("recibido", "cobrado", "cartera"));
  assert.ok(!transicionPermitida("emitido", "cartera", "endosado"));
  assert.throws(() => validarCheque({ tipo: "recibido", banco: "X", numero: "1", monto: 10, fechaEmision: "2026-02-01", fechaPago: "2026-01-01" }));
});

t("Cheques: asientos balanceados en cada evento", () => {
  const rec = { tipo: "recibido", banco: "Itaú", numero: "123", monto: 100, moneda: "USD", cotizacion: 7000, origen: { tipo: "cobro", id: "c1" } };
  for (const ev of ["alta", "cobrado", "rechazado", "anulado", "endosado"]) {
    const l = lineasCheque(ev, rec, cuentas, { ctaFondos: "1.1.1.02" });
    balancea(l);
    assert.equal(l[0].debe, 700000);
  }
  assert.equal(lineasCheque("alta", rec, cuentas, { ctaFondos: "1.1.1.02" })[1].cuenta, "1.1.1.02");
  assert.equal(lineasCheque("alta", { ...rec, origen: { tipo: "manual" } }, cuentas)[1].cuenta, cuentas.clientes);
  const emi = { tipo: "emitido", banco: "Itaú", numero: "9", monto: 500, origen: { tipo: "pago", id: "p1" } };
  for (const ev of ["alta", "cobrado", "rechazado", "anulado"]) balancea(lineasCheque(ev, emi, cuentas, { ctaFondos: "1.1.1.02" }));
  assert.equal(lineasCheque("alta", emi, cuentas, { ctaFondos: "1.1.1.02" })[1].cuenta, cuentas.chequesDiferidosEmitidos);
});

t("Cheques: por vencer", () => {
  const l = porVencer([{ estado: "cartera", fechaPago: "2026-01-05" }, { estado: "cartera", fechaPago: "2026-03-01" }, { estado: "cobrado", fechaPago: "2026-01-01" }], "2026-01-01", 7);
  assert.equal(l.length, 1);
});

t("IPS REI: texto delimitado y de ancho fijo", () => {
  const liq = { periodo: "2026-11", lineas: [{ nombre: "Ana Pérez", ci: "1.234.567", ipsNumero: "998877", diasTrabajados: 30, imponible: 3000000, ipsObrero: 270000, ipsPatronal: 495000 }, { nombre: "Sin IPS", aportaIPS: false }] };
  const fmt = parametrosREI({ ipsRei: { numeroPatronal: "12-345" } });
  const { texto, filas } = textoREI(liq, fmt);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].aporteTotal, 765000);
  assert.ok(texto.includes("12345;998877;1234567;ANA PÉREZ;112026;30;3000000;270000;495000;765000"));
  const fijo = textoREI(liq, { ...fmt, anchoFijo: true }).texto.split("\r\n")[0];
  assert.equal(fijo.length, fmt.columnas.reduce((s, c) => s + c.ancho, 0));
  assert.equal(nombreArchivoREI(fmt, "2026-11"), "REI_12345_112026.txt");
  assert.ok(validarREI(liq, fmt).some((a) => a.includes("verificado")));
});

t("Caja chica: IVA incluido, disponible, validación y asiento", () => {
  const t1 = totalesRendicion([{ concepto: "Taxi", monto: 50000, tasa: 0 }, { concepto: "Útiles", monto: 110000, tasa: 10, cuentaGasto: "5.2.06" }]);
  assert.equal(t1.total, 160000);
  assert.equal(t1.iva10, 10000);
  const caja = { id: "k", montoFondo: 500000 };
  const otras = [{ id: "r1", cajaId: "k", estado: "rendida", total: 400000 }, { id: "r0", cajaId: "k", estado: "repuesta", total: 300000 }];
  assert.equal(disponible(caja, otras), 100000);
  assert.throws(() => validarRendicion(caja, { id: "n", fecha: "2026-01-01", comprobantes: [{ concepto: "x", monto: 150000 }] }, otras));
  const l = lineasReposicion({ comprobantes: t1.comprobantes }, cuentas, "1.1.1.02");
  balancea(l);
  assert.equal(l.find((x) => x.cuenta === "5.2.06").debe, 100000);
});

console.log(`\n${ok} pruebas OK`);
