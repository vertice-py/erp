// Retenciones: las practicadas a proveedores (comprobantes que emite la empresa al confirmar un
// pago) y las recibidas de clientes (informadas en los cobros).
import { encabezado, boton, toast, icon, renderTabla, insignia, cargando, estadoVacio } from "../ui.js";
import { esc, fmtNum, fmtFecha, fmtPeriodo, formatearRuc, toCSV, descargarCSV, sumBy } from "../utils.js";
import { imprimirDocumento } from "../imprimir.js";

const PESTANAS = [
  { id: "emitidas", texto: "Practicadas (proveedores)", icono: "shield" },
  { id: "recibidas", texto: "Recibidas (clientes)", icono: "receipt" },
];

const monto = (n, moneda = "PYG") => fmtNum(n || 0, moneda === "PYG" ? 0 : 2);

export function htmlRetencion(r, empresa, tercero) {
  const filas = r.detalle || [];
  const rucTercero = tercero?.ruc ? formatearRuc(tercero.ruc, tercero.dv) : r.terceroRuc || "";
  return `
    <div class="ficha">
      <div><span>Comprobante de retención N°</span><strong>${esc(r.numero || "")}</strong></div>
      <div><span>Timbrado</span>${esc(r.timbrado || "—")}</div>
      <div><span>Fecha</span>${esc(fmtFecha(r.fecha))}</div>
      <div><span>Agente de retención</span>${esc(empresa?.razonSocial || empresa?.nombre || "")}</div>
      <div><span>RUC del agente</span>${esc(empresa?.ruc ? formatearRuc(empresa.ruc, empresa.dv) : "")}</div>
      <div><span>Domicilio</span>${esc(empresa?.domicilio || "")}</div>
      <div><span>Retenido</span>${esc(tercero?.razonSocial || r.terceroNombre || "")}</div>
      <div><span>RUC / CI del retenido</span>${esc(rucTercero)}</div>
      <div><span>Moneda</span>${esc(r.moneda || "PYG")}${r.moneda && r.moneda !== "PYG" ? ` · cotización ${esc(r.cotizacion)}` : ""}</div>
      <div class="ancho"><span>Orden de pago</span>${esc(r.pagoNumero || "")}${r.estado === "anulado" ? ' · <strong class="texto-error">ANULADO</strong>' : ""}</div>
    </div>
    <table class="tabla">
      <thead><tr><th>Comprobante</th><th>Timbrado</th><th>Fecha</th><th class="der">Total</th><th class="der">Base imponible</th><th class="der">IVA</th><th class="der">Retención IVA</th><th class="der">Retención renta</th></tr></thead>
      <tbody>${filas.map((d) => `<tr><td>${esc(d.numero || "")}</td><td>${esc(d.timbrado || "")}</td><td>${esc(fmtFecha(d.fecha))}</td><td class="num">${monto(d.total, r.moneda)}</td><td class="num">${monto(d.base, r.moneda)}</td><td class="num">${monto(d.iva, r.moneda)}</td><td class="num">${monto(d.retIva, r.moneda)}</td><td class="num">${monto(d.retRenta, r.moneda)}</td></tr>`).join("") || `<tr><td colspan="8" class="vacio">Sin detalle.</td></tr>`}</tbody>
      <tfoot><tr><td colspan="6">Total retenido</td><td class="num">${monto(r.retIva, r.moneda)}</td><td class="num">${monto(r.retRenta, r.moneda)}</td></tr>
      <tr><td colspan="7">Total del comprobante</td><td class="num">${monto(r.total, r.moneda)}</td></tr></tfoot>
    </table>`;
}

export default {
  async render(contenedor, ctx) {
    let pestana = sessionStorage.getItem("p02:retenciones") || "emitidas";
    let todas = false;
    contenedor.innerHTML = `
      ${encabezado("Retenciones", `Periodo ${esc(fmtPeriodo(ctx.periodo))}`)}
      <div class="tabs">${PESTANAS.map((p) => `<button class="tab" data-tab="${p.id}">${icon(p.icono)}<span>${esc(p.texto)}</span></button>`).join("")}</div>
      <div class="filtros card no-imprimir">
        <label class="switch"><input type="checkbox" data-todas><span class="switch-pista"></span><span class="switch-texto">Ver todos los periodos</span></label>
        <span class="flex-1"></span>
        <span class="fila-botones" data-botones></span>
      </div>
      <div data-zona></div>`;
    const zona = contenedor.querySelector("[data-zona]");
    const botones = contenedor.querySelector("[data-botones]");
    const terceros = await ctx.db.listar(ctx.rutaEmpresa("terceros")).catch(() => []);
    const tercero = (id) => terceros.find((t) => t.id === id);

    const imprimir = (lista, titulo) => {
      if (!lista.length) return toast("No hay retenciones para imprimir.", "aviso");
      const cuerpo = lista.map((r, i) => `<div style="${i < lista.length - 1 ? "page-break-after:always;" : ""}">${htmlRetencion(r, ctx.empresa, tercero(r.terceroId))}</div>`).join("");
      imprimirDocumento(ctx, { titulo, subtitulo: lista.length === 1 ? `N° ${esc(lista[0].numero)}` : `${lista.length} comprobantes · ${esc(fmtPeriodo(ctx.periodo))}`, cuerpo, tipo: "retencion" });
    };

    const vistas = {
      async emitidas() {
        let lista = await ctx.db.listar(ctx.rutaEmpresa("retenciones"), { fresco: true });
        if (!todas) lista = lista.filter((r) => r.periodo === ctx.periodo || String(r.fecha || "").startsWith(ctx.periodo));
        lista.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.numero).localeCompare(String(b.numero)));
        const vigentes = lista.filter((r) => r.estado !== "anulado");
        botones.innerHTML = `${boton("Imprimir todas", { icono: "printer", accion: "imp-todas" })}${boton("Exportar CSV", { icono: "download", accion: "csv" })}`;
        botones.querySelector('[data-accion="imp-todas"]').addEventListener("click", () => imprimir(vigentes, "Comprobantes de retención"));
        botones.querySelector('[data-accion="csv"]').addEventListener("click", () => {
          if (!lista.length) return toast("No hay retenciones para exportar.", "aviso");
          const filas = lista.flatMap((r) => (r.detalle?.length ? r.detalle : [{}]).map((d) => ({ ...d, r })));
          const csv = toCSV(filas, [
            { titulo: "Número", valor: (f) => f.r.numero },
            { titulo: "Timbrado", valor: (f) => f.r.timbrado || "" },
            { titulo: "Fecha", valor: (f) => fmtFecha(f.r.fecha) },
            { titulo: "RUC retenido", valor: (f) => { const t = tercero(f.r.terceroId); return t?.ruc ? formatearRuc(t.ruc, t.dv) : f.r.terceroRuc || ""; } },
            { titulo: "Retenido", valor: (f) => f.r.terceroNombre },
            { titulo: "Orden de pago", valor: (f) => f.r.pagoNumero || "" },
            { titulo: "Comprobante", valor: (f) => f.numero || "" },
            { titulo: "Timbrado comprobante", valor: (f) => f.timbrado || "" },
            { titulo: "Base", valor: (f) => Math.round(f.base || 0) },
            { titulo: "IVA", valor: (f) => Math.round(f.iva || 0) },
            { titulo: "Retención IVA", valor: (f) => Math.round(f.retIva || 0) },
            { titulo: "Retención renta", valor: (f) => Math.round(f.retRenta || 0) },
            { titulo: "Moneda", valor: (f) => f.r.moneda || "PYG" },
            { titulo: "Estado", valor: (f) => f.r.estado },
          ]);
          descargarCSV(`retenciones_${ctx.empresa.ruc || ""}_${todas ? "todas" : ctx.periodo}.csv`, csv);
        });
        zona.innerHTML = `
          <div class="kpis">
            <div class="kpi"><div class="kpi-icono">${icon("shield")}</div><div class="kpi-cuerpo"><span class="kpi-titulo">Comprobantes</span><strong class="kpi-valor">${vigentes.length}</strong></div></div>
            <div class="kpi"><div class="kpi-icono">${icon("receipt")}</div><div class="kpi-cuerpo"><span class="kpi-titulo">Retención IVA</span><strong class="kpi-valor">${fmtNum(sumBy(vigentes, "retIva"))}</strong></div></div>
            <div class="kpi"><div class="kpi-icono">${icon("dollar")}</div><div class="kpi-cuerpo"><span class="kpi-titulo">Retención renta</span><strong class="kpi-valor">${fmtNum(sumBy(vigentes, "retRenta"))}</strong></div></div>
          </div>
          <div class="card" data-tabla></div>`;
        renderTabla(zona.querySelector("[data-tabla]"), {
          columnas: [
            { titulo: "Número", campo: "numero" },
            { titulo: "Fecha", campo: "fecha", formato: (v) => esc(fmtFecha(v)) },
            { titulo: "Proveedor", campo: "terceroNombre" },
            { titulo: "Orden de pago", campo: "pagoNumero" },
            { titulo: "Ret. IVA", campo: "retIva", alinear: "der", formato: (v, f) => monto(v, f?.moneda), total: true },
            { titulo: "Ret. renta", campo: "retRenta", alinear: "der", formato: (v, f) => monto(v, f?.moneda), total: true },
            { titulo: "Total", campo: "total", alinear: "der", formato: (v, f) => monto(v, f?.moneda), total: true },
            { titulo: "Estado", campo: "estado", formato: (v) => (v === "anulado" ? insignia("Anulado", "error") : insignia("Emitido", "ok")) },
          ],
          filas: lista,
          totales: true,
          acciones: [{ icono: "printer", titulo: "Imprimir comprobante", onClick: (r) => imprimir([r], "Comprobante de retención") }],
          alClick: (r) => imprimir([r], "Comprobante de retención"),
          vacio: ctx.params.retenciones?.agenteRetencion ? "No hay retenciones en el periodo." : "La empresa no está configurada como agente de retención (Configuración → Impuestos y retenciones).",
        });
      },

      async recibidas() {
        let cobros = await ctx.db.listar(ctx.rutaEmpresa("cobros"), { fresco: true });
        cobros = cobros.filter((c) => c.estado === "emitido" && Number(c.totales?.retenciones) > 0 && (todas || c.periodo === ctx.periodo || String(c.fecha || "").startsWith(ctx.periodo)));
        const filas = cobros.flatMap((c) =>
          (c.aplicaciones || [])
            .filter((a) => Number(a.retIva) || Number(a.retRenta))
            .map((a) => ({ id: `${c.id}-${a.docId}`, fecha: c.fecha, cobro: c.numero, cliente: c.terceroNombre, factura: a.numero, comprobante: a.comprobanteRetencion || "", retIva: Number(a.retIva) || 0, retRenta: Number(a.retRenta) || 0, moneda: c.moneda || "PYG" }))
        );
        botones.innerHTML = boton("Exportar CSV", { icono: "download", accion: "csv" });
        botones.querySelector('[data-accion="csv"]').addEventListener("click", () => {
          if (!filas.length) return toast("No hay retenciones recibidas para exportar.", "aviso");
          descargarCSV(`retenciones_recibidas_${ctx.empresa.ruc || ""}_${todas ? "todas" : ctx.periodo}.csv`, toCSV(filas, [
            { titulo: "Fecha", valor: (f) => fmtFecha(f.fecha) }, { titulo: "Cobro", campo: "cobro" }, { titulo: "Cliente", campo: "cliente" },
            { titulo: "Factura", campo: "factura" }, { titulo: "Comprobante de retención", campo: "comprobante" },
            { titulo: "Retención IVA", valor: (f) => Math.round(f.retIva) }, { titulo: "Retención renta", valor: (f) => Math.round(f.retRenta) }, { titulo: "Moneda", campo: "moneda" },
          ]));
        });
        const sinComprobante = filas.filter((f) => !f.comprobante).length;
        zona.innerHTML = `${sinComprobante ? `<div class="alerta alerta-aviso">${icon("alert")}<span>${sinComprobante} retención(es) sin número de comprobante del cliente: pedí el comprobante para poder computarlas.</span></div>` : ""}<div class="card" data-tabla></div>`;
        renderTabla(zona.querySelector("[data-tabla]"), {
          columnas: [
            { titulo: "Fecha", campo: "fecha", formato: (v) => esc(fmtFecha(v)) },
            { titulo: "Cobro", campo: "cobro" },
            { titulo: "Cliente", campo: "cliente" },
            { titulo: "Factura", campo: "factura" },
            { titulo: "Comprobante de retención", campo: "comprobante", formato: (v) => (v ? esc(v) : insignia("Falta", "aviso")) },
            { titulo: "Ret. IVA", campo: "retIva", alinear: "der", formato: (v, f) => monto(v, f?.moneda), total: true },
            { titulo: "Ret. renta", campo: "retRenta", alinear: "der", formato: (v, f) => monto(v, f?.moneda), total: true },
          ],
          filas,
          totales: true,
          vacio: "No hay cobros con retenciones en el periodo.",
        });
      },
    };

    const abrir = async (id) => {
      pestana = id;
      sessionStorage.setItem("p02:retenciones", id);
      contenedor.querySelectorAll(".tab").forEach((t) => t.classList.toggle("activo", t.dataset.tab === id));
      zona.innerHTML = cargando();
      try {
        await vistas[id]();
      } catch (e) {
        zona.innerHTML = estadoVacio("No se pudo cargar", e.message || String(e));
      }
    };
    contenedor.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => abrir(t.dataset.tab)));
    contenedor.querySelector("[data-todas]").addEventListener("change", (e) => {
      todas = e.target.checked;
      abrir(pestana);
    });
    await abrir(PESTANAS.some((p) => p.id === pestana) ? pestana : "emitidas");
  },
};
