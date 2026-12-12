// Cotizaciones diarias (compra/venta) y diferencia de cambio de pagos y cobros en moneda extranjera.
import { encabezado, boton, renderTabla, toast, cargando, abrirFormulario, abrirModal, insignia, estadoVacio, icon, kpis } from "../ui.js";
import { esc, fmtNum, fmtGs, fmtFecha, hoyISO, toCSV, descargarCSV } from "../utils.js";
import { MONEDAS_COTIZACION } from "../config.js";
import { traducirError } from "../auth.js";
import { diferenciaCambio, lineasDiferencia, validarCotizacion, cotizacionPara } from "../erp/cambio.js";
import { cuentasDe, ctaTerceroDe, opsAsientoAuto } from "../erp/pymeOps.js";

export default {
  async render(contenedor, ctx) {
    const verDif = ctx.puede("tesoreria.ver") && ctx.moduloActivo("tesoreria");
    let pestana = sessionStorage.getItem("p02:cotiz") || "cotizaciones";
    if (!verDif) pestana = "cotizaciones";
    contenedor.innerHTML = `
      ${encabezado("Cotizaciones y diferencia de cambio", "Cotización diaria de compra y venta por moneda (referencia: BCP o tu banco). Los pagos y cobros en moneda extranjera generan diferencia de cambio contra la cotización de la factura.",
        `${boton("Exportar", { icono: "download", accion: "csv" })}${ctx.puede("maestros.crear") ? boton("Cargar cotización", { icono: "plus", clase: "btn-primario", accion: "nueva" }) : ""}`)}
      <div class="tabs"><button class="tab" data-tab="cotizaciones">${icon("dollar")}<span>Cotizaciones</span></button>${verDif ? `<button class="tab" data-tab="diferencias">${icon("refresh")}<span>Diferencia de cambio</span></button>` : ""}</div>
      <div data-kpis></div>
      <div class="card" data-zona>${cargando()}</div>`;
    const zona = contenedor.querySelector("[data-zona]");
    const rutaCot = ctx.rutaEmpresa("cotizaciones");
    let cotizaciones = [];

    const editar = (fila = null) => {
      const campos = [{ nombre: "fecha", etiqueta: "Fecha", tipo: "date", requerido: true, soloLectura: Boolean(fila), ayuda: "Día al que corresponde la cotización. Hay una sola carga por día; para corregir, editala." }];
      for (const m of MONEDAS_COTIZACION) {
        campos.push({ tipo: "titulo", etiqueta: m });
        campos.push({ nombre: `${m}_compra`, etiqueta: `${m} compra`, tipo: "dinero", decimales: 2, ayuda: `Guaraníes que paga el banco por 1 ${m} (se usa en cobros).` });
        campos.push({ nombre: `${m}_venta`, etiqueta: `${m} venta`, tipo: "dinero", decimales: 2, ayuda: `Guaraníes que cobra el banco por 1 ${m} (se usa en pagos y facturas de compra).` });
      }
      campos.push({ nombre: "fuente", etiqueta: "Fuente", ancho: 2, ayuda: "De dónde sale el dato: BCP (referencial), tu banco, DNIT, etc." });
      const valores = fila ? { fecha: fila.fecha, fuente: fila.fuente || "", ...Object.fromEntries(MONEDAS_COTIZACION.flatMap((m) => [[`${m}_compra`, fila.monedas?.[m]?.compra || ""], [`${m}_venta`, fila.monedas?.[m]?.venta || ""]])) } : { fecha: hoyISO(), fuente: "BCP" };
      abrirFormulario({
        titulo: fila ? `Cotización del ${fmtFecha(fila.fecha)}` : "Cargar cotización",
        campos, valores, ancho: "lg",
        alGuardar: async (d) => {
          const doc = { fecha: d.fecha, fuente: d.fuente || "", monedas: Object.fromEntries(MONEDAS_COTIZACION.map((m) => [m, { compra: Number(d[`${m}_compra`]) || 0, venta: Number(d[`${m}_venta`]) || 0 }])) };
          validarCotizacion(doc, MONEDAS_COTIZACION);
          await ctx.db.guardar(rutaCot, doc, d.fecha);
          toast("Cotización guardada.");
          await cargar();
        },
      });
    };

    const pintarCotizaciones = () => {
      const ult = [...cotizaciones].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
      contenedor.querySelector("[data-kpis]").innerHTML = ult ? kpis(MONEDAS_COTIZACION.filter((m) => ult.monedas?.[m]?.venta).map((m) => ({ titulo: `${m} venta · ${fmtFecha(ult.fecha)}`, valor: fmtNum(ult.monedas[m].venta, 2), icono: "dollar", detalle: `compra ${fmtNum(ult.monedas[m].compra || 0, 2)}` }))) : "";
      zona.innerHTML = "";
      renderTabla(zona, {
        columnas: [
          { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
          ...MONEDAS_COTIZACION.flatMap((m) => [
            { titulo: `${m} compra`, valor: (f) => Number(f.monedas?.[m]?.compra) || 0, alinear: "der", formato: (v) => (v ? fmtNum(v, 2) : "—") },
            { titulo: `${m} venta`, valor: (f) => Number(f.monedas?.[m]?.venta) || 0, alinear: "der", formato: (v) => (v ? fmtNum(v, 2) : "—") },
          ]),
          { titulo: "Fuente", campo: "fuente" },
        ],
        filas: [...cotizaciones].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))),
        acciones: ctx.puede("maestros.editar") ? [{ icono: "edit", titulo: "Editar", onClick: (f) => editar(f) }] : [],
        vacio: "Todavía no hay cotizaciones cargadas.",
      });
    };

    // ---------- Diferencia de cambio ----------
    let movimientos = [];
    let registradas = new Map();
    const calcularMov = async (m) => {
      const col = m._tipo === "pago" ? "facturasCompra" : "facturasVenta";
      const apl = [];
      for (const a of m.aplicaciones || []) {
        const f = await ctx.db.obtener(ctx.rutaEmpresa(col), a.docId).catch(() => null);
        apl.push({ ...a, cotizacionFactura: Number(f?.cotizacion) || cotizacionPara(cotizaciones, m.moneda, f?.fecha || m.fecha, m._tipo === "pago" ? "venta" : "compra") || 0 });
      }
      return diferenciaCambio(m._tipo, apl, Number(m.cotizacion) || 0);
    };

    const pintarDiferencias = async () => {
      contenedor.querySelector("[data-kpis]").innerHTML = "";
      zona.innerHTML = cargando("Calculando diferencias…");
      const [cobros, pagos, regs] = await Promise.all([
        ctx.db.listar(ctx.rutaEmpresa("cobros")).catch(() => []),
        ctx.db.listar(ctx.rutaEmpresa("pagos")).catch(() => []),
        ctx.db.listar(ctx.rutaEmpresa("diferenciasCambio")).catch(() => []),
      ]);
      registradas = new Map(regs.filter((r) => r.estado !== "anulado").map((r) => [r.id, r]));
      const enExt = [...cobros.map((m) => ({ ...m, _tipo: "cobro" })), ...pagos.map((m) => ({ ...m, _tipo: "pago" }))].filter((m) => m.estado === "emitido" && m.moneda && m.moneda !== "PYG");
      movimientos = [];
      for (const m of enExt) movimientos.push({ ...m, _dif: registradas.get(m.id) ? { ...registradas.get(m.id), resultado: registradas.get(m.id).resultado } : await calcularMov(m) });
      movimientos.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
      const pend = movimientos.filter((m) => !registradas.has(m.id) && m._dif.monto);
      const gan = movimientos.filter((m) => m._dif.resultado === "ganancia").reduce((s, m) => s + m._dif.monto, 0);
      const per = movimientos.filter((m) => m._dif.resultado === "perdida").reduce((s, m) => s + m._dif.monto, 0);
      contenedor.querySelector("[data-kpis]").innerHTML = kpis([
        { titulo: "Pendientes de registrar", valor: String(pend.length), icono: "alert", tono: pend.length ? "aviso" : "ok" },
        { titulo: "Ganancias de cambio", valor: fmtGs(gan), icono: "up", tono: "ok" },
        { titulo: "Pérdidas de cambio", valor: fmtGs(per), icono: "down", tono: "peligro" },
      ]);
      zona.innerHTML = "";
      renderTabla(zona, {
        columnas: [
          { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
          { titulo: "Movimiento", valor: (m) => `${m._tipo === "pago" ? "Pago" : "Cobro"} ${m.numero || ""}`, formato: (v, m) => `${esc(v)}<br><small class="ayuda">${esc(m?.terceroNombre || "")}</small>` },
          { titulo: "Moneda", campo: "moneda" },
          { titulo: "Cotiz. del movimiento", valor: (m) => Number(m.cotizacion) || 0, alinear: "der", formato: (v) => fmtNum(v, 2) },
          { titulo: "Diferencia (Gs.)", valor: (m) => m._dif.monto, alinear: "der", formato: (v, m) => (m ? `${fmtNum(v)} ${m._dif.resultado === "ganancia" ? insignia("ganancia", "ok") : m._dif.resultado === "perdida" ? insignia("pérdida", "peligro") : ""}` : fmtNum(v)) },
          { titulo: "Estado", valor: (m) => (registradas.has(m.id) ? "Registrada" : m._dif.monto ? "Pendiente" : "Sin diferencia"), formato: (v) => insignia(v, v === "Registrada" ? "ok" : v === "Pendiente" ? "aviso" : "neutro") },
        ],
        filas: movimientos,
        acciones: [
          { icono: "eye", titulo: "Detalle", onClick: (m) => detalle(m) },
          { icono: "check", titulo: "Registrar asiento", visible: (m) => !registradas.has(m.id) && m._dif.monto > 0 && (ctx.puede("tesoreria.crear") || ctx.puede("tesoreria.editar")), onClick: (m) => registrar(m) },
        ],
        vacio: "No hay pagos ni cobros confirmados en moneda extranjera.",
      });
    };

    const detalle = (m) => {
      const d = m._dif;
      abrirModal({
        titulo: `Diferencia de cambio · ${m._tipo === "pago" ? "Pago" : "Cobro"} ${m.numero || ""}`,
        ancho: "lg",
        contenido: `<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Factura</th><th class="der">Importe (${esc(m.moneda)})</th><th class="der">Cotiz. factura</th><th class="der">Cotiz. movimiento</th><th class="der">Gs. factura</th><th class="der">Gs. movimiento</th><th class="der">Diferencia</th></tr></thead><tbody>${(d.detalle || []).map((x) => `<tr><td class="mono">${esc(x.numero || "")}</td><td class="der num">${fmtNum(x.importe, 2)}</td><td class="der num">${fmtNum(x.cotizacionFactura, 2)}</td><td class="der num">${fmtNum(x.cotizacionMovimiento, 2)}</td><td class="der num">${fmtNum(x.gsFactura)}</td><td class="der num">${fmtNum(x.gsMovimiento)}</td><td class="der num">${fmtNum(x.diferencia)}</td></tr>`).join("")}</tbody></table></div><p class="ayuda">${d.resultado === "ninguna" ? "Sin diferencia." : `Resultado: <strong>${d.resultado === "ganancia" ? "ganancia" : "pérdida"}</strong> de ${fmtGs(d.monto)}. El asiento ajusta la cuenta del ${m._tipo === "pago" ? "proveedor" : "cliente"} contra Diferencia de cambio.`}</p>`,
        acciones: [{ texto: "Cerrar" }],
      });
    };

    const registrar = async (m) => {
      try {
        const d = m._dif;
        const ctaTercero = await ctaTerceroDe(ctx, m.terceroId, m._tipo === "pago" ? "compra" : "venta");
        const a = await opsAsientoAuto(ctx, { fecha: m.fecha, concepto: `Diferencia de cambio ${m._tipo === "pago" ? "pago" : "cobro"} ${m.numero || ""} · ${m.terceroNombre || ""}`, origen: { tipo: "diferenciaCambio", id: m.id, numero: m.numero || "" }, lineas: lineasDiferencia(m._tipo, d, cuentasDe(ctx), ctaTercero) });
        const ops = [{ ruta: ctx.rutaEmpresa("diferenciasCambio"), id: m.id, nuevo: true, doc: { movimientoTipo: m._tipo, movimientoId: m.id, numero: m.numero || "", fecha: m.fecha, periodo: String(m.fecha || "").slice(0, 7), terceroId: m.terceroId || "", terceroNombre: m.terceroNombre || "", moneda: m.moneda, total: d.total, monto: d.monto, resultado: d.resultado, detalle: d.detalle, asientoId: a.id || "", estado: "registrada" } }, ...a.ops];
        await ctx.db.escribirVarios(ops);
        toast(a.id ? "Diferencia registrada con su asiento." : "Diferencia registrada (la empresa no usa asientos automáticos).");
        await pintarDiferencias();
      } catch (e) {
        toast(traducirError(e), "error", 7000);
      }
    };

    const pintar = async () => {
      contenedor.querySelectorAll(".tab").forEach((t) => t.classList.toggle("activo", t.dataset.tab === pestana));
      const bn = contenedor.querySelector('[data-accion="nueva"]'); if (bn) bn.style.display = pestana === "cotizaciones" ? "" : "none";
      if (pestana === "diferencias") await pintarDiferencias();
      else pintarCotizaciones();
    };
    const cargar = async () => {
      cotizaciones = await ctx.db.listar(rutaCot);
      await pintar();
    };
    contenedor.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { pestana = t.dataset.tab; sessionStorage.setItem("p02:cotiz", pestana); pintar().catch((e) => { zona.innerHTML = estadoVacio("No se pudo cargar", traducirError(e)); }); }));
    contenedor.querySelector('[data-accion="nueva"]')?.addEventListener("click", () => editar());
    contenedor.querySelector('[data-accion="csv"]')?.addEventListener("click", () => {
      if (pestana === "diferencias") {
        descargarCSV(`diferencias_cambio_${hoyISO()}.csv`, toCSV(movimientos.map((m) => ({ fecha: m.fecha, tipo: m._tipo, numero: m.numero, tercero: m.terceroNombre, moneda: m.moneda, cotizacion: m.cotizacion, diferencia: m._dif.total, resultado: m._dif.resultado, registrada: registradas.has(m.id) ? "S" : "N" })), [
          { campo: "fecha", titulo: "Fecha" }, { campo: "tipo", titulo: "Tipo" }, { campo: "numero", titulo: "Número" }, { campo: "tercero", titulo: "Tercero" }, { campo: "moneda", titulo: "Moneda" }, { campo: "cotizacion", titulo: "Cotización" }, { campo: "diferencia", titulo: "Diferencia Gs" }, { campo: "resultado", titulo: "Resultado" }, { campo: "registrada", titulo: "Registrada" },
        ]));
      } else {
        descargarCSV(`cotizaciones_${hoyISO()}.csv`, toCSV(cotizaciones.map((c) => ({ fecha: c.fecha, fuente: c.fuente || "", ...Object.fromEntries(MONEDAS_COTIZACION.flatMap((m) => [[`${m}_compra`, c.monedas?.[m]?.compra || ""], [`${m}_venta`, c.monedas?.[m]?.venta || ""]])) })), [
          { campo: "fecha", titulo: "Fecha" }, ...MONEDAS_COTIZACION.flatMap((m) => [{ campo: `${m}_compra`, titulo: `${m} compra` }, { campo: `${m}_venta`, titulo: `${m} venta` }]), { campo: "fuente", titulo: "Fuente" },
        ]));
      }
    });
    cargar().catch((e) => { zona.innerHTML = estadoVacio("No se pudo cargar", traducirError(e)); });
  },
};
