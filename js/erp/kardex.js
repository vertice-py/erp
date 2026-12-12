// Kardex valorizado por Costo Promedio Ponderado (CPP), por producto y depósito.
// Entradas con costo recalculan el promedio; entradas sin costo (ajustes, devoluciones) y salidas
// se valúan al promedio vigente. Todo en guaraníes.
import { redondear } from "../utils.js";

// movs: movimientos del producto (y depósito) ordenados por fecha; costoGs(m) => costo unitario en Gs o null.
export function kardexCPP(movs, costoGs = (m) => (m.costo === null || m.costo === undefined ? null : Number(m.costo))) {
  let cant = 0;
  let valor = 0;
  const filas = [];
  for (const m of movs) {
    if (m.anulado) continue;
    const q = Number(m.cantidad) || 0;
    if (!q) continue;
    const prom = cant > 0 ? valor / cant : 0;
    let unit;
    if (q > 0) {
      const c = costoGs(m);
      unit = c !== null && c !== undefined && !Number.isNaN(c) ? c : prom;
      if (cant < 0) {
        // Stock negativo previo: la entrada primero cubre el faltante; el promedio pasa a ser el de la entrada.
        cant += q;
        valor = cant > 0 ? cant * unit : cant * unit;
      } else {
        cant += q;
        valor += q * unit;
      }
    } else {
      unit = prom;
      cant += q;
      valor = cant > 0 ? valor + q * unit : cant * unit;
    }
    filas.push({
      id: m.id, fecha: m.fecha, descripcion: m.descripcion || "", origen: m.origen || null, depositoId: m.depositoId || "",
      entrada: q > 0 ? q : 0, salida: q < 0 ? -q : 0, costoUnitario: redondear(unit, 2),
      importeEntrada: q > 0 ? redondear(q * unit, 0) : 0, importeSalida: q < 0 ? redondear(-q * unit, 0) : 0,
      saldoCantidad: redondear(cant, 4), saldoValor: redondear(valor, 0), costoPromedio: redondear(cant > 0 ? valor / cant : unit, 2),
    });
  }
  return { filas, saldoCantidad: redondear(cant, 4), saldoValor: redondear(valor, 0), costoPromedio: redondear(cant > 0 ? valor / cant : 0, 2) };
}

export const ordenarMovs = (movs) => [...movs].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || (Number(b.cantidad) > 0) - (Number(a.cantidad) > 0) || String(a.id).localeCompare(String(b.id)));

// Resumen por producto (todos los depósitos o uno) para el listado valorizado.
export function resumenPorProducto(productos, movimientos, costoGs, depositoId = "") {
  const porProd = new Map();
  for (const m of movimientos) {
    if (depositoId && (m.depositoId || "") !== depositoId) continue;
    if (!porProd.has(m.productoId)) porProd.set(m.productoId, []);
    porProd.get(m.productoId).push(m);
  }
  return productos
    .filter((p) => porProd.has(p.id))
    .map((p) => {
      const k = kardexCPP(ordenarMovs(porProd.get(p.id)), costoGs);
      const entradas = k.filas.reduce((s, f) => s + f.entrada, 0);
      const salidas = k.filas.reduce((s, f) => s + f.salida, 0);
      const costoVentas = k.filas.reduce((s, f) => s + f.importeSalida, 0);
      return { id: p.id, codigo: p.codigo || "", descripcion: p.descripcion || p.nombre || "", unidad: p.unidad || "", entradas, salidas, saldoCantidad: k.saldoCantidad, costoPromedio: k.costoPromedio, saldoValor: k.saldoValor, costoSalidas: costoVentas };
    });
}
