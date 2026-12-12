// Kardex valorizado por Costo Promedio Ponderado (CPP): resumen por producto y ficha de movimientos.
import { encabezado, boton, renderTabla, kpis, cargando, estadoVacio, opciones } from "../ui.js";
import { esc, fmtNum, fmtGs, fmtFecha, hoyISO, toCSV, descargarCSV, redondear } from "../utils.js";
import { traducirError } from "../auth.js";
import { kardexCPP, ordenarMovs, resumenPorProducto } from "../erp/kardex.js";

export default {
  async render(contenedor, ctx) {
    contenedor.innerHTML = `
      ${encabezado("Kardex valorizado (CPP)", "Existencias valuadas por Costo Promedio Ponderado, por producto y depósito. Las compras confirmadas fijan el costo (convertido a guaraníes); salidas y ajustes sin costo se valúan al promedio vigente.", boton("Exportar CSV", { icono: "download", accion: "csv" }))}
      <div class="card filtros" data-filtros></div>
      <div data-kpis></div>
      <div class="card" data-zona>${cargando()}</div>`;
    const zona = contenedor.querySelector("[data-zona]");
    let productos = [], depositos = [], movimientos = [], facturas = new Map();
    let deposito = "", productoId = "", hasta = hoyISO();
    let filasActuales = [], modo = "resumen";

    // Costo unitario en Gs: si el movimiento viene de una factura de compra en otra moneda, se convierte con su cotización.
    const costoGs = (m) => {
      if (m.costo === null || m.costo === undefined || m.costo === "") return null;
      const f = m.origen?.tipo === "facturaCompra" ? facturas.get(m.origen.id) : null;
      const cot = f && f.moneda && f.moneda !== "PYG" ? Number(f.cotizacion) || 1 : 1;
      return Number(m.costo) * cot;
    };

    const filtros = () => {
      contenedor.querySelector("[data-filtros]").innerHTML = `
        <div class="form-grid">
          <div class="campo"><label>Depósito</label><select data-dep>${opciones(depositos.map((d) => ({ value: d.id, label: d.nombre })), deposito, { vacio: "Todos los depósitos" })}</select><small class="ayuda">El promedio se calcula por depósito si elegís uno; si no, sobre el total de la empresa.</small></div>
          <div class="campo span-2"><label>Producto</label><select data-prod>${opciones(productos.map((p) => ({ value: p.id, label: `${p.codigo ? p.codigo + " · " : ""}${p.descripcion || p.nombre || ""}` })), productoId, { vacio: "Todos (resumen valorizado)" })}</select><small class="ayuda">Elegí un producto para ver su ficha de kardex movimiento por movimiento.</small></div>
          <div class="campo"><label>Hasta</label><input type="date" data-hasta value="${esc(hasta)}"><small class="ayuda">Saldo a esta fecha (incluida).</small></div>
        </div>`;
      const q = (s) => contenedor.querySelector(s);
      q("[data-dep]").addEventListener("change", (e) => { deposito = e.target.value; pintar(); });
      q("[data-prod]").addEventListener("change", (e) => { productoId = e.target.value; pintar(); });
      q("[data-hasta]").addEventListener("change", (e) => { hasta = e.target.value || hoyISO(); pintar(); });
    };

    const movsFiltrados = () => movimientos.filter((m) => !m.anulado && String(m.fecha) <= hasta);
    const nombreDep = (id) => depositos.find((d) => d.id === id)?.nombre || (id ? id : "Sin depósito");

    const pintar = () => {
      zona.innerHTML = "";
      if (!productoId) {
        modo = "resumen";
        filasActuales = resumenPorProducto(productos, movsFiltrados(), costoGs, deposito);
        const total = filasActuales.reduce((s, f) => s + Math.max(0, f.saldoValor), 0);
        contenedor.querySelector("[data-kpis]").innerHTML = kpis([
          { titulo: "Inventario valorizado", valor: fmtGs(total), icono: "wallet", tono: "info" },
          { titulo: "Productos con movimiento", valor: String(filasActuales.length), icono: "box" },
          { titulo: "Costo de las salidas", valor: fmtGs(filasActuales.reduce((s, f) => s + f.costoSalidas, 0)), icono: "down" },
        ]);
        renderTabla(zona, {
          columnas: [
            { titulo: "Código", campo: "codigo", clase: "mono" },
            { titulo: "Producto", campo: "descripcion" },
            { titulo: "Entradas", campo: "entradas", alinear: "der", formato: (v) => fmtNum(v, 2).replace(/,00$/, "") },
            { titulo: "Salidas", campo: "salidas", alinear: "der", formato: (v) => fmtNum(v, 2).replace(/,00$/, "") },
            { titulo: "Saldo", campo: "saldoCantidad", alinear: "der", formato: (v) => fmtNum(v, 2).replace(/,00$/, "") },
            { titulo: "Costo promedio", campo: "costoPromedio", alinear: "der", formato: (v) => fmtNum(v, 0) },
            { titulo: "Valor del saldo", campo: "saldoValor", alinear: "der", total: true, formato: (v) => fmtNum(v) },
            { titulo: "Costo de salidas", campo: "costoSalidas", alinear: "der", total: true, formato: (v) => fmtNum(v) },
          ],
          filas: filasActuales,
          totales: true,
          alClick: (f) => { productoId = f.id; filtros(); pintar(); },
          vacio: "No hay movimientos de stock hasta esa fecha.",
        });
        return;
      }
      modo = "ficha";
      const movs = ordenarMovs(movsFiltrados().filter((m) => m.productoId === productoId && (!deposito || (m.depositoId || "") === deposito)));
      const k = kardexCPP(movs, costoGs);
      filasActuales = k.filas;
      const p = productos.find((x) => x.id === productoId);
      contenedor.querySelector("[data-kpis]").innerHTML = kpis([
        { titulo: "Saldo en unidades", valor: fmtNum(k.saldoCantidad, 2).replace(/,00$/, ""), icono: "box" },
        { titulo: "Costo promedio", valor: fmtGs(redondear(k.costoPromedio, 0)), icono: "chart", tono: "info" },
        { titulo: "Valor del saldo", valor: fmtGs(k.saldoValor), icono: "wallet" },
      ]);
      renderTabla(zona, {
        columnas: [
          { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
          { titulo: "Concepto", valor: (f) => (f.origen?.numero ? `${f.origen.tipo || ""} ${f.origen.numero}` : f.descripcion || f.origen?.tipo || "Ajuste") },
          ...(deposito ? [] : [{ titulo: "Depósito", valor: (f) => nombreDep(f.depositoId) }]),
          { titulo: "Entrada", campo: "entrada", alinear: "der", formato: (v) => (v ? fmtNum(v, 2).replace(/,00$/, "") : "") },
          { titulo: "Salida", campo: "salida", alinear: "der", formato: (v) => (v ? fmtNum(v, 2).replace(/,00$/, "") : "") },
          { titulo: "Costo unit.", campo: "costoUnitario", alinear: "der", formato: (v) => fmtNum(v, 0) },
          { titulo: "Debe (Gs.)", campo: "importeEntrada", alinear: "der", total: true, formato: (v) => (v ? fmtNum(v) : "") },
          { titulo: "Haber (Gs.)", campo: "importeSalida", alinear: "der", total: true, formato: (v) => (v ? fmtNum(v) : "") },
          { titulo: "Saldo cant.", campo: "saldoCantidad", alinear: "der", formato: (v) => fmtNum(v, 2).replace(/,00$/, "") },
          { titulo: "Saldo valor", campo: "saldoValor", alinear: "der", formato: (v) => fmtNum(v) },
          { titulo: "CPP", campo: "costoPromedio", alinear: "der", formato: (v) => fmtNum(v, 0) },
        ],
        filas: k.filas,
        totales: true,
        buscar: false,
        vacio: `${p?.descripcion || "El producto"} no tiene movimientos hasta esa fecha.`,
      });
    };

    contenedor.querySelector('[data-accion="csv"]').addEventListener("click", () => {
      const cols = modo === "resumen"
        ? [{ campo: "codigo", titulo: "Código" }, { campo: "descripcion", titulo: "Producto" }, { campo: "entradas", titulo: "Entradas" }, { campo: "salidas", titulo: "Salidas" }, { campo: "saldoCantidad", titulo: "Saldo" }, { campo: "costoPromedio", titulo: "Costo promedio" }, { campo: "saldoValor", titulo: "Valor saldo" }, { campo: "costoSalidas", titulo: "Costo salidas" }]
        : [{ campo: "fecha", titulo: "Fecha" }, { campo: "descripcion", titulo: "Concepto" }, { campo: "entrada", titulo: "Entrada" }, { campo: "salida", titulo: "Salida" }, { campo: "costoUnitario", titulo: "Costo unitario" }, { campo: "importeEntrada", titulo: "Debe" }, { campo: "importeSalida", titulo: "Haber" }, { campo: "saldoCantidad", titulo: "Saldo cantidad" }, { campo: "saldoValor", titulo: "Saldo valor" }, { campo: "costoPromedio", titulo: "CPP" }];
      descargarCSV(`kardex_${modo}_${hasta}.csv`, toCSV(filasActuales, cols));
    });

    try {
      const [p, d, m, f] = await Promise.all([
        ctx.db.listar(ctx.rutaEmpresa("productos")),
        ctx.db.listar(ctx.rutaEmpresa("depositos")).catch(() => []),
        ctx.db.listar(ctx.rutaEmpresa("movimientosStock")),
        ctx.db.listar(ctx.rutaEmpresa("facturasCompra")).catch(() => []),
      ]);
      productos = p.filter((x) => !x.eliminado).sort((a, b) => String(a.descripcion || a.nombre).localeCompare(String(b.descripcion || b.nombre), "es"));
      depositos = d.filter((x) => !x.eliminado);
      movimientos = m;
      facturas = new Map(f.map((x) => [x.id, x]));
      filtros();
      pintar();
    } catch (e) {
      zona.innerHTML = estadoVacio("No se pudo cargar", traducirError(e));
    }
  },
};
