// Pruebas de la plataforma (sin navegador): node herramientas/pruebas-plataforma.mjs
import assert from "node:assert/strict";
import { esHostLocal, detectarEntorno, rutaBase, configuracionValida, FIREBASE_SANDBOX, FIREBASE_PRODUCCION } from "../js/entorno.js";
import { evaluarSesion, configSesion } from "../js/plataforma/sesion.js";
import * as amb from "../js/plataforma/ambientes.js";
import { aplicarPlantilla, leerCabeceras, resumenParaEvento, configCompleta, sha256 } from "../js/plataforma/integraciones.js";
import { ROLES_DEFECTO } from "../js/modulos.js";

let n = 0;
const prueba = async (nombre, fn) => {
  await fn();
  n++;
  console.log(`✓ ${nombre}`);
};

await prueba("Modo local sólo en la PC del desarrollador", () => {
  for (const h of ["localhost", "127.0.0.1", "app.localhost", "erp.test", "[::1]"]) assert.equal(esHostLocal(h), true, h);
  for (const h of ["vertice-py.github.io", "127.0.0.2", "localhost.evil.com", "test.com", "github.io"]) assert.equal(esHostLocal(h), false, h);
});

await prueba("Ambiente por la ruta y raíz del sitio", () => {
  assert.equal(detectarEntorno("/erp/"), "produccion");
  assert.equal(detectarEntorno("/erp/index.html"), "produccion");
  assert.equal(detectarEntorno("/erp/sandbox/"), "sandbox");
  assert.equal(detectarEntorno("/erp/sandbox/index.html"), "sandbox");
  assert.equal(detectarEntorno("/erp/sandboxes/"), "produccion");
  assert.equal(rutaBase("/erp/sandbox/index.html"), "/erp/");
  assert.equal(rutaBase("/erp/"), "/erp/");
  assert.equal(configuracionValida(FIREBASE_PRODUCCION), true);
  assert.equal(configuracionValida(FIREBASE_SANDBOX), true);
  assert.notEqual(FIREBASE_SANDBOX.projectId, FIREBASE_PRODUCCION.projectId);
});

await prueba("Sesión: aviso, cierre por inactividad y por duración máxima", () => {
  const cfg = configSesion({ sesion: { inactividadMin: 30, avisoSeg: 60, maxHoras: 12 } });
  const t0 = Date.UTC(2026, 11, 12, 8);
  const min = 60_000;
  assert.equal(evaluarSesion({ ahora: t0 + 10 * min, ultimaActividad: t0, inicio: t0 }, cfg).accion, "nada");
  const aviso = evaluarSesion({ ahora: t0 + 29.5 * min, ultimaActividad: t0, inicio: t0 }, cfg);
  assert.equal(aviso.accion, "avisar");
  assert.equal(aviso.restanteSeg, 30);
  assert.deepEqual(evaluarSesion({ ahora: t0 + 30 * min, ultimaActividad: t0, inicio: t0 }, cfg), { accion: "cerrar", motivo: "inactividad" });
  assert.deepEqual(evaluarSesion({ ahora: t0 + 12 * 60 * min, ultimaActividad: t0 + 12 * 60 * min - 1000, inicio: t0 }, cfg), { accion: "cerrar", motivo: "duracion" });
  const def = configSesion({});
  assert.deepEqual(def, { inactividadMin: 30, avisoSeg: 60, maxHoras: 12 });
  assert.equal(configSesion({ sesion: { inactividadMin: 0, maxHoras: 999 } }).inactividadMin, 30);
  assert.equal(configSesion({ sesion: { maxHoras: 999 } }).maxHoras, 72);
});

await prueba("Anonimización determinística y completa", () => {
  const t = { razonSocial: "JUAN PEREZ SA", ruc: "80012345", dv: 6, email: "juan@empresa.com.py", telefono: "0981123456", direccion: "Mcal. López 123", cuentasBancarias: [{ numeroCuenta: "1234567", titular: "JUAN PEREZ SA" }], plazoDias: 30 };
  const a = amb.anonimizarDoc("terceros", t);
  const b = amb.anonimizarDoc("terceros", t);
  assert.deepEqual(a, b);
  assert.notEqual(a.razonSocial, t.razonSocial);
  assert.notEqual(a.ruc, t.ruc);
  assert.match(a.email, /@ejemplo\.test$/);
  assert.notEqual(a.cuentasBancarias[0].numeroCuenta, "1234567");
  assert.equal(a.cuentasBancarias[0].titular, a.razonSocial, "el mismo nombre se reemplaza igual en todos lados");
  assert.equal(a.plazoDias, 30);
  const f = amb.anonimizarDoc("facturasVenta", { terceroNombre: "JUAN PEREZ SA", terceroRuc: "80012345", total: 110000, lineas: [{ descripcion: "Servicio", total: 110000 }] });
  assert.equal(f.terceroNombre, a.razonSocial);
  assert.equal(f.total, 110000);
  assert.equal(f.lineas[0].descripcion, "Servicio");
  assert.equal(amb.anonimizarDoc("productos", { nombre: "Tornillo" }).nombre, "Tornillo", "nombre de producto no se toca");
  assert.equal(amb.anonimizarDoc("imagenes", { dataUrl: "x" }), null);
});

await prueba("Sandbox → producción: parámetros sin contadores ni timbrados", () => {
  const sb = { asientoAutomatico: true, numeracion: { facturaVenta: { prefijo: "001-001-", proximo: 999, timbrado: "11111111", vigenciaHasta: "2027-01-01" }, pedidoCompra: { prefijo: "OC-", proximo: 50 } }, retenciones: { agenteRetencion: true, numeracion: { proximo: 77 } } };
  const prd = { asientoAutomatico: false, numeracion: { facturaVenta: { prefijo: "001-002-", proximo: 15, timbrado: "22222222", vigenciaHasta: "2026-12-31" } }, retenciones: { numeracion: { proximo: 5 } } };
  const r = amb.parametrosParaProduccion(sb, prd);
  assert.equal(r.asientoAutomatico, true);
  assert.equal(r.numeracion.facturaVenta.prefijo, "001-001-");
  assert.equal(r.numeracion.facturaVenta.proximo, 15);
  assert.equal(r.numeracion.facturaVenta.timbrado, "22222222");
  assert.equal(r.numeracion.facturaVenta.vigenciaHasta, "2026-12-31");
  assert.equal(r.numeracion.pedidoCompra.proximo, undefined, "serie nueva sin contador: producción empieza la suya");
  assert.equal(r.retenciones.agenteRetencion, true);
  assert.equal(r.retenciones.numeracion.proximo, 5);
});

await prueba("Diferencias de configuración entre ambientes", () => {
  const sb = { global: { "config/roles": { roles: { x: 1 }, updatedAt: "a" } }, empresas: { E1: { parametros: { a: 1 }, colecciones: { cuentas: { c1: { codigo: "1", nombre: "Caja" }, c2: { codigo: "2" } } } }, E9: { parametros: {}, colecciones: {} } } };
  const prd = { global: { "config/roles": { roles: { x: 1 }, updatedAt: "b" } }, empresas: { E1: { parametros: { a: 1 }, colecciones: { cuentas: { c1: { codigo: "1", nombre: "CAJA" } } } } } };
  const d = amb.diferenciasConfig(sb, prd);
  const por = Object.fromEntries(d.map((x) => [x.ruta, x.cambio]));
  assert.equal(por["config/roles"], "igual", "los sellos no cuentan como diferencia");
  assert.equal(por["empresas/E1#parametros"], "igual");
  assert.equal(por["empresas/E1/cuentas/c1"], "cambia");
  assert.equal(por["empresas/E1/cuentas/c2"], "nuevo");
  assert.equal(por["empresas/E9"], "sin-empresa");
  assert.equal(d.find((x) => x.ruta === "empresas/E1/cuentas/c2").doc.updatedAt, undefined);
});

await prueba("Estimación de cuota del plan gratuito", () => {
  const q = amb.estimarCuota({ a: 1000, b: 500 });
  assert.equal(q.docs, 1500);
  assert.equal(q.entraLecturas, true);
  const g = amb.estimarCuota({ a: 19000 });
  assert.equal(g.entraEscrituras, false);
});

await prueba("Respaldo: fechas del servidor, huella y detección de cambios", async () => {
  const ts = { seconds: 1, nanoseconds: 0, toDate: () => new Date("2026-12-12T10:00:00Z") };
  const j = amb.aJSON({ en: ts, lista: [ts], n: 1 });
  assert.deepEqual(j, { en: { __ts: "2026-12-12T10:00:00.000Z" }, lista: [{ __ts: "2026-12-12T10:00:00.000Z" }], n: 1 });
  assert.equal(amb.desdeJSON(j, null).en, "2026-12-12T10:00:00.000Z");
  const datos = { config: [{ id: "general", x: 1 }], empresas: [{ id: "E1", nombre: "Uno" }, { id: "E2", nombre: "Dos" }], "empresas/E1/terceros": [{ id: "t1", razonSocial: "A" }] };
  const r = await amb.armarRespaldo({ rutas: Object.keys(datos), leerColeccion: async (ruta) => datos[ruta] || [], meta: { sistema: "vertice-erp", empresaIds: ["E1"] } });
  assert.equal(r.docs, 3, "sólo la empresa pedida");
  const obj = await amb.verificarRespaldo(r.texto);
  assert.deepEqual(amb.contarRespaldo(obj), { config: 1, empresas: 1, "empresas/E1/terceros": 1 });
  const alterado = r.texto.replace('"A"', '"B"');
  await assert.rejects(() => amb.verificarRespaldo(alterado), /huella/i);
  await assert.rejects(() => amb.verificarRespaldo("{}"), /no es un respaldo/i);
  assert.equal((await sha256("abc")).slice(0, 8), "ba7816bf");
});

await prueba("Rutas del respaldo y colecciones de empresa", () => {
  const cols = amb.coleccionesEmpresa();
  for (const c of ["terceros", "facturasVenta", "cheques", "integraciones", "contadores", "auditoria"]) assert.ok(cols.includes(c), c);
  const r = amb.rutasRespaldo(["E1"], { incluirUsuarios: false });
  assert.ok(!r.includes("usuarios"));
  assert.ok(r.includes("empresas/E1/terceros"));
});

await prueba("Webhooks: plantilla segura, cabeceras y resumen del documento", () => {
  const datos = { evento: "facturaVenta.emitida", documento: { numero: "001-001-0000001", total: 110000, terceroNombre: 'Cliente "raro"' } };
  const cuerpo = aplicarPlantilla('{"n":"{{documento.numero}}","t":{{documento.total}},"c":"{{documento.terceroNombre}}","x":"{{no.existe}}"}', datos);
  assert.deepEqual(JSON.parse(cuerpo), { n: "001-001-0000001", t: 110000, c: 'Cliente "raro"', x: "" });
  assert.deepEqual(leerCabeceras("Content-Type: application/json\nX-Origen: vertice\nmal"), { "Content-Type": "application/json", "X-Origen": "vertice" });
  const r = resumenParaEvento({ id: "f1", numero: "1", total: 5, costoInterno: 3, lineas: [{ descripcion: "a", cantidad: 1, precio: 5, cuentaContable: "x" }] });
  assert.equal(r.costoInterno, undefined);
  assert.equal(r.lineas[0].cuentaContable, undefined);
  assert.deepEqual(configCompleta("googleMaps", { clave: "AIzaX" }).centroLat, -25.2867);
});

await prueba("Roles: permisos nuevos de la versión (sin quitar nada)", () => {
  const guardados = structuredClone(Object.fromEntries(Object.entries(ROLES_DEFECTO).filter(([k]) => k !== "admin")));
  delete guardados.contador.permisos["fiscal.crear"];
  guardados.contador.permisos["contabilidad.eliminar"] = false; // apagado a propósito
  delete guardados.contador.permisos["contabilidad.eliminar"];
  guardados.vendedor.permisos["ventas.anular"] = false;
  const f = amb.permisosFaltantes(guardados);
  assert.ok(f.contador.includes("fiscal.crear"));
  assert.ok(!f.vendedor, "un permiso apagado a propósito no se vuelve a prender");
  assert.deepEqual(amb.permisosFaltantes({}), {}, "roles nunca personalizados: nada que actualizar");
  assert.equal(ROLES_DEFECTO.contador.permisos["fiscal.crear"], true);
});

await prueba("Cheque rechazado reabre el saldo de las facturas (y se revierte al re-presentarlo)", async () => {
  const { opsSaldoPorCheque } = await import("../js/erp/tesoreria.js");
  const docs = {
    "empresas/E1/cobros/cb1": { id: "cb1", estado: "emitido", moneda: "PYG", aplicaciones: [{ docId: "f1", numero: "001-001-0000001", importe: 600000 }, { docId: "f2", numero: "001-001-0000002", importe: 400000, retIva: 0 }] },
    "empresas/E1/facturasVenta/f1": { id: "f1", total: 600000, saldo: 0, estado: "pagado", moneda: "PYG" },
    "empresas/E1/facturasVenta/f2": { id: "f2", total: 1000000, saldo: 600000, estado: "pagadoParcial", moneda: "PYG" },
  };
  const ctx = { rutaEmpresa: (c) => `empresas/E1/${c}`, db: { obtener: async (ruta, id) => docs[`${ruta}/${id}`] || null } };
  // Cheque por la mitad del cobro: reabre la mitad de cada aplicación.
  const r = await opsSaldoPorCheque(ctx, { origen: { tipo: "cobro", id: "cb1" }, monto: 500000 }, 1);
  assert.deepEqual(r.detalle.map((d) => d.importe), [300000, 200000]);
  assert.deepEqual(r.ops.map((o) => o.doc), [{ saldo: 300000, estado: "pagadoParcial" }, { saldo: 800000, estado: "pagadoParcial" }]);
  // Cheque por todo: f1 vuelve a estar impaga por completo.
  const t = await opsSaldoPorCheque(ctx, { origen: { tipo: "cobro", id: "cb1" }, monto: 1000000 }, 1);
  assert.deepEqual(t.ops[0].doc, { saldo: 600000, estado: "emitido" });
  // Re-presentado: se descuenta exactamente lo reabierto.
  docs["empresas/E1/facturasVenta/f1"].saldo = 300000;
  const v = await opsSaldoPorCheque(ctx, { origen: { tipo: "cobro", id: "cb1" }, saldoReabierto: r.detalle }, -1);
  assert.deepEqual(v.ops[0].doc, { saldo: 0, estado: "pagado" });
  // Cheque cargado a mano (sin cobro de origen): no toca facturas.
  assert.deepEqual((await opsSaldoPorCheque(ctx, { origen: { tipo: "manual" }, monto: 1 }, 1)).ops, []);
});
await prueba("Libro IVA compras incluye facturas pagadas con caja chica (repuestas)", async () => {
  const { libroIVA, resumenIVA } = await import("../js/erp/fiscal.js");
  const colecciones = {
    "empresas/E1/facturasCompra": [{ id: "fc1", tipo: "facturaCompra", estado: "emitido", periodo: "2026-12", fecha: "2026-12-02", numero: "001-001-0000010", totales: { gravado10: 110000, iva10: 10000, total: 110000 }, terceroNombre: "PROV" }],
    "empresas/E1/terceros": [],
    "empresas/E1/rendicionesCaja": [
      { id: "r1", estado: "repuesta", fecha: "2026-12-05", comprobantes: [
        { tipo: "factura", fecha: "2026-12-04", numero: "001-002-0000099", proveedor: "Librería", ruc: "80012345-6", monto: 55000, tasa: 10, iva: 5000 },
        { tipo: "recibo", fecha: "2026-12-04", numero: "T-1", proveedor: "Taxi", monto: 30000, tasa: 0 },
        { tipo: "factura", fecha: "2026-11-30", numero: "001-002-0000098", proveedor: "Otro mes", monto: 11000, tasa: 10 },
      ] },
      { id: "r2", estado: "rendida", fecha: "2026-12-06", comprobantes: [{ tipo: "factura", fecha: "2026-12-06", numero: "X", monto: 11000, tasa: 10 }] },
    ],
  };
  const ctx = { rutaEmpresa: (c) => `empresas/E1/${c}`, db: { listar: async (ruta) => colecciones[ruta] || [] } };
  const compras = await libroIVA(ctx, "compra", "2026-12");
  assert.equal(compras.length, 2, "factura normal + la factura de caja chica repuesta del mes");
  const cc = compras.find((x) => x.origen === "cajaChica");
  assert.equal(cc.numero, "001-002-0000099");
  assert.equal(cc.ruc, "80012345");
  assert.equal(cc.iva10, 5000);
  assert.equal(cc.gravado10, 55000);
  assert.equal(resumenIVA(compras, []).credito, 15000);
  assert.equal((await libroIVA(ctx, "venta", "2026-12")).length, 0, "ventas no incluyen caja chica");
});
console.log(`\n${n} pruebas OK`);
