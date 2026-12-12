// Pedidos, facturas y notas de crédito de compra y de venta: una sola vista para los cuatro
// circuitos (ctx.tipo = pedidoCompra | facturaCompra | pedidoVenta | facturaVenta).
import { TIPOS_DOC, MONEDAS, TASAS_IVA, CONDICIONES } from "../config.js";
import { encabezado, boton, renderTabla, insignia, abrirModal, toast, confirmar, pedirMotivo, opciones, icon, el, estadoVacio, cargando } from "../ui.js";
import { esc, fmtNum, fmtFecha, fmtFechaHora, parseNum, hoyISO, formatearRuc, normalizar } from "../utils.js";
import { tipoDoc, estadoInfo, EDITABLES, listarDocumentos, prepararDocumento, guardarBorrador, enviar, anular, convertir, controlContraPedido, alAprobar, decimalesMoneda, sumarDias } from "../erp/documentos.js";
import { puedeAprobar, firmar, resumenAprobacion } from "../erp/aprobaciones.js";
import { imprimirDocumento } from "../imprimir.js";

const simbolo = (m) => MONEDAS.find((x) => x.codigo === (m || "PYG"))?.simbolo || m;
const dinero = (n, m = "PYG") => `${simbolo(m)} ${fmtNum(n, decimalesMoneda(m))}`;
const CONFIRMADOS = ["emitido", "pagadoParcial", "pagado"];

export default {
  async render(contenedor, ctx) {
    const tipoBase = ctx.tipo;
    const def = tipoDoc(tipoBase);
    const esFactura = tipoBase.startsWith("factura");
    const tipoNC = esFactura ? (def.lado === "compra" ? "notaCreditoCompra" : "notaCreditoVenta") : null;
    const modulo = def.modulo;
    const puede = (a) => ctx.puede(`${modulo}.${a}`);
    const pedidoTipo = def.lado === "compra" ? "pedidoCompra" : "pedidoVenta";
    const exigePedido = esFactura && (def.lado === "compra" ? ctx.params.exigirPedidoCompra : ctx.params.exigirPedidoVenta);
    let filtroEstado = "";
    let soloPeriodo = true;
    let verTipo = tipoBase;

    const [terceros, productos, centros, depositos, cuentas] = await Promise.all([
      ctx.db.listar(ctx.rutaEmpresa("terceros")),
      ctx.db.listar(ctx.rutaEmpresa("productos")),
      ctx.db.listar(ctx.rutaEmpresa("centrosCosto")).catch(() => []),
      ctx.db.listar(ctx.rutaEmpresa("depositos")).catch(() => []),
      ctx.moduloActivo("contabilidad") ? ctx.db.listar(ctx.rutaEmpresa("cuentas")).catch(() => []) : [],
    ]);
    const tercerosLado = terceros.filter((t) => t.activo !== false && (def.lado === "compra" ? t.esProveedor : t.esCliente));
    const etiquetaTercero = (t) => `${t.razonSocial}${t.ruc ? ` · ${formatearRuc(t.ruc, t.dv)}` : ""}`;
    const etiquetaProducto = (p) => `${p.codigo} · ${p.descripcion}`;

    contenedor.innerHTML = `
      ${encabezado(def.plural, `${def.lado === "compra" ? "Compras" : "Ventas"} · ${esc(ctx.empresa.nombre)}`, `
        ${!esFactura && puede("crear") ? boton("Nuevo pedido", { icono: "plus", clase: "btn-primario", accion: "nuevo" }) : ""}
        ${esFactura && puede("crear") ? boton("Desde pedido", { icono: "copy", accion: "desde-pedido" }) : ""}
        ${esFactura && puede("crear") && !exigePedido ? boton("Nueva factura", { icono: "plus", clase: "btn-primario", accion: "nuevo" }) : ""}`)}
      ${esFactura ? `<div class="tabs"><button class="tab activo" data-ver="${tipoBase}">${icon(def.icono)}<span>Facturas</span></button><button class="tab" data-ver="${tipoNC}">${icon("undo")}<span>Notas de crédito</span></button></div>` : ""}
      <div class="filtros card">
        <label>Estado <select data-estado>${opciones([{ value: "", label: "Todos" }, ...Object.entries(estadosPosibles(tipoBase)).map(([value, label]) => ({ value, label }))], "")}</select></label>
        <label>Rango <select data-rango>${opciones([{ value: "periodo", label: `Periodo ${ctx.periodo}` }, { value: "todo", label: "Todos los periodos" }], "periodo")}</select></label>
        <span class="ayuda flex-1">${esc(textoFlujo(tipoBase, ctx))}</span>
      </div>
      <div class="card" data-tabla>${cargando()}</div>`;

    let tabla;
    const cargar = async () => {
      const desde = soloPeriodo ? `${ctx.periodo}-01` : null;
      const hasta = soloPeriodo ? `${ctx.periodo}-31` : null;
      const filas = await listarDocumentos(ctx, verTipo, { estado: filtroEstado || undefined, desde, hasta });
      const cols = [
        { titulo: "Número", campo: "numero", clase: "mono" },
        { titulo: "Fecha", campo: "fecha", formato: (v) => fmtFecha(v) },
        { titulo: def.tercero === "proveedor" ? "Proveedor" : "Cliente", campo: "terceroNombre" },
        { titulo: "Total", campo: "total", alinear: "der", formato: (v, f) => (f ? dinero(v, f.moneda) : fmtNum(v)), total: true },
        ...(esFactura ? [{ titulo: "Saldo", campo: "saldo", alinear: "der", formato: (v, f) => (f ? (CONFIRMADOS.includes(f.estado) ? dinero(v, f.moneda) : "—") : fmtNum(v)) }] : []),
        ...(esFactura ? [{ titulo: "Vence", campo: "vencimiento", formato: (v, f) => (f?.condicion === "credito" ? fmtFecha(v) : "Contado") }] : [{ titulo: "Atendido", valor: (f) => avance(f), formato: (v) => `${v}%`, alinear: "der" }]),
        { titulo: "Estado", campo: "estado", formato: (v) => insignia(estadoInfo(v).nombre, estadoInfo(v).tono) },
        { titulo: "Origen", valor: (f) => f.origen?.numero || "", clase: "mono" },
      ];
      if (!tabla) tabla = renderTabla(contenedor.querySelector("[data-tabla]"), { columnas: cols, filas, totales: true, alClick: (f) => ficha(f), vacio: "No hay documentos con estos filtros." });
      else tabla.setFilas(filas);
    };

    const recargar = () => { tabla = null; contenedor.querySelector("[data-tabla]").innerHTML = cargando(); return cargar(); };
    contenedor.querySelector("[data-estado]").addEventListener("change", (e) => { filtroEstado = e.target.value; cargar(); });
    contenedor.querySelector("[data-rango]").addEventListener("change", (e) => { soloPeriodo = e.target.value === "periodo"; cargar(); });
    contenedor.querySelectorAll("[data-ver]").forEach((b) => b.addEventListener("click", () => {
      contenedor.querySelectorAll("[data-ver]").forEach((x) => x.classList.toggle("activo", x === b));
      verTipo = b.dataset.ver;
      recargar();
    }));
    contenedor.querySelector('[data-accion="nuevo"]')?.addEventListener("click", () => editor(verTipo === tipoNC ? tipoNC : tipoBase, null, { fecha: hoyISO(), moneda: ctx.params.monedaBase || "PYG", cotizacion: 1, condicion: "contado", lineas: [] }));
    contenedor.querySelector('[data-accion="desde-pedido"]')?.addEventListener("click", elegirPedido);

    // ---------- Selección de pedido para facturar ----------
    async function elegirPedido() {
      const pedidos = (await listarDocumentos(ctx, pedidoTipo, { estado: ["aprobado", "parcial"] }));
      if (!pedidos.length) return toast("No hay pedidos aprobados con cantidades pendientes.", "aviso");
      const cuerpo = el(`<div><p class="ayuda">Elegí el pedido aprobado. Se copian las cantidades pendientes; podés facturar menos (entrega parcial).</p><div data-t></div></div>`);
      const modal = abrirModal({ titulo: "Facturar desde pedido", ancho: "lg", contenido: cuerpo, acciones: [{ texto: "Cerrar" }] });
      renderTabla(cuerpo.querySelector("[data-t]"), {
        columnas: [
          { titulo: "Pedido", campo: "numero", clase: "mono" },
          { titulo: "Fecha", campo: "fecha", formato: (v) => fmtFecha(v) },
          { titulo: def.tercero === "proveedor" ? "Proveedor" : "Cliente", campo: "terceroNombre" },
          { titulo: "Total", campo: "total", alinear: "der", formato: (v, f) => dinero(v, f?.moneda) },
          { titulo: "Atendido", valor: (f) => avance(f), formato: (v) => `${v}%`, alinear: "der" },
        ],
        filas: pedidos,
        alClick: (p) => { modal.cerrar(); editor(tipoBase, null, convertir(pedidoTipo, p, tipoBase)); },
      });
    }

    // ---------- Ficha ----------
    async function ficha(doc0) {
      const tipo = doc0.tipo || verTipo;
      const d = tipoDoc(tipo);
      const doc = (await ctx.db.obtener(ctx.rutaEmpresa(d.coleccion), doc0.id)) || doc0;
      const info = estadoInfo(doc.estado);
      const relacionados = await documentosRelacionados(ctx, tipo, doc);
      const aprob = resumenAprobacion(doc);
      const cuerpo = el(`<div>
        <div class="flujo">${pasosFlujo(tipo, doc).map((p) => `<span class="paso-flujo ${p.clase}">${esc(p.texto)}</span>`).join("›")}</div>
        <div class="ficha-doc" style="margin-top:12px">
          <div><span>Número</span><strong class="mono">${esc(doc.numero || "—")}</strong></div>
          <div><span>Fecha</span>${fmtFecha(doc.fecha)}</div>
          <div><span>${d.tercero === "proveedor" ? "Proveedor" : "Cliente"}</span>${esc(doc.terceroNombre || "")}<br><small class="ayuda">${esc(doc.terceroRuc || "")}</small></div>
          <div><span>Estado</span>${insignia(info.nombre, info.tono)}</div>
          ${doc.timbrado ? `<div><span>Timbrado</span>${esc(doc.timbrado)}</div>` : ""}
          <div><span>Condición</span>${doc.condicion === "credito" ? `Crédito · vence ${fmtFecha(doc.vencimiento)}` : "Contado"}</div>
          <div><span>Moneda</span>${esc(doc.moneda || "PYG")}${doc.moneda && doc.moneda !== "PYG" ? ` · cotización ${fmtNum(doc.cotizacion, 2)}` : ""}</div>
          ${d.afectaSaldo && CONFIRMADOS.includes(doc.estado) ? `<div><span>Saldo</span><strong>${dinero(doc.saldo, doc.moneda)}</strong></div>` : ""}
          ${doc.origen?.numero ? `<div><span>Origen</span>${esc(tipoDoc(doc.origen.tipo).nombre)} ${esc(doc.origen.numero)}</div>` : ""}
          ${doc.centroCosto ? `<div><span>Centro de costo</span>${esc(centros.find((c) => c.id === doc.centroCosto)?.nombre || doc.centroCosto)}</div>` : ""}
          ${doc.observaciones ? `<div class="span-4" style="grid-column:1/-1"><span>Observaciones</span>${esc(doc.observaciones)}</div>` : ""}
        </div>
        ${tablaLineasHtml(doc, !d.afectaSaldo)}
        ${resumenHtml(doc.totales, doc.moneda)}
        ${aprob.length ? `<h3 class="card-titulo" style="margin-top:14px">Aprobaciones${doc.aprobacion?.reglaNombre ? ` · ${esc(doc.aprobacion.reglaNombre)}` : ""}</h3>
          <ul class="linea-tiempo">${aprob.map((n) => `<li class="${n.estado}"><div>${icon(n.estado === "ok" ? "check2" : n.estado === "actual" ? "alert" : "info")}</div><div><strong>${esc(n.nombre)}</strong> <small>${esc(n.quien)} · ${n.firmas.length}/${n.requeridas} firma(s)</small>${n.firmas.map((f) => `<small>✔ ${esc(f.nombre || f.email)} · ${fmtFechaHora(f.fecha)}${f.comentario ? ` · “${esc(f.comentario)}”` : ""}</small>`).join("")}</div></li>`).join("")}</ul>
          ${(doc.aprobacion?.historial || []).filter((h) => h.accion === "rechazado").map((h) => `<div class="alerta alerta-error" style="margin-top:8px">${icon("ban")}<span>Rechazado por ${esc(h.nombre || h.email)} el ${fmtFechaHora(h.fecha)}${h.comentario ? `: ${esc(h.comentario)}` : ""}</span></div>`).join("")}` : ""}
        ${relacionados.length ? `<h3 class="card-titulo" style="margin-top:14px">Documentos relacionados</h3><table class="tabla tabla-compacta"><tbody>${relacionados.map((r) => `<tr><td>${esc(r.tipoNombre)}</td><td class="mono">${esc(r.numero || "")}</td><td>${fmtFecha(r.fecha)}</td><td class="der num">${dinero(r.total, r.moneda)}</td><td>${insignia(estadoInfo(r.estado).nombre, estadoInfo(r.estado).tono)}</td></tr>`).join("")}</tbody></table>` : ""}
        ${doc.motivoAnulacion ? `<div class="alerta alerta-error" style="margin-top:10px">${icon("ban")}<span>Anulado: ${esc(doc.motivoAnulacion)}</span></div>` : ""}
        ${doc.origenPortal ? `<div class="alerta alerta-info" style="margin-top:10px">${icon("link")}<span>${d.tercero === "proveedor" ? "Factura enviada por el proveedor desde el portal" : "Pedido hecho por el cliente desde el portal"}${doc.numeroPortal ? ` (n.º provisorio ${esc(doc.numeroPortal)})` : ""}. Revisalo, completá lo que falte y envialo.</span>${doc.adjuntoId ? '<button type="button" class="btn btn-secundario btn-chico" data-ver-adjunto>Ver comprobante adjunto</button>' : ""}</div>` : ""}
        ${doc.confirmacionProveedor ? `<div class="alerta alerta-ok" style="margin-top:10px">${icon("check2")}<span>El proveedor ${doc.confirmacionProveedor.rechazada ? "<strong>no puede cumplir</strong>" : "confirmó la orden"}${doc.confirmacionProveedor.fechaEntrega ? ` · entrega prevista ${fmtFecha(doc.confirmacionProveedor.fechaEntrega)}` : ""}${doc.confirmacionProveedor.comentario ? ` · “${esc(doc.confirmacionProveedor.comentario)}”` : ""} (${esc(doc.confirmacionProveedor.email || "")}, ${fmtFechaHora(doc.confirmacionProveedor.fecha)})</span></div>` : ""}
        <p class="ayuda" style="margin-top:10px">Cargado por ${esc(doc.createdBy || "—")} el ${fmtFechaHora(doc.createdAt)}${doc.confirmadoPor ? ` · confirmado por ${esc(doc.confirmadoPor)}` : ""}</p>
      </div>`);

      cuerpo.querySelector("[data-ver-adjunto]")?.addEventListener("click", async () => {
        const a = await ctx.db.obtener(ctx.rutaEmpresa("adjuntosPortal"), doc.adjuntoId);
        if (!a?.datos || !/^data:image\/(png|jpe?g|webp);base64,/.test(a.datos)) return toast("No se encontró el adjunto.", "aviso");
        const img = document.createElement("img");
        img.src = a.datos;
        img.alt = a.nombre || "Comprobante";
        img.style.cssText = "max-width:100%;border-radius:8px";
        abrirModal({ titulo: `Comprobante · ${a.nombre || ""}`, ancho: "lg", contenido: img, acciones: [{ texto: "Cerrar" }] });
      });
      const acciones = [{ texto: "Cerrar" }];
      const hacer = (fn, msg) => async ({ cerrar }) => { await fn(); toast(msg); cerrar(); await cargar(); return false; };
      acciones.push({ texto: "Imprimir", icono: "printer", cierra: false, onClick: () => imprimirDoc(ctx, tipo, doc, centros) });
      if (EDITABLES.includes(doc.estado) && puede("editar")) acciones.push({ texto: "Editar", icono: "edit", onClick: () => editor(tipo, doc.id, doc) });
      if (EDITABLES.includes(doc.estado) && (puede("crear") || puede("editar")))
        acciones.push({ texto: tipo.startsWith("pedido") ? "Enviar a aprobación" : "Confirmar", icono: "send", clase: "btn-primario", onClick: hacer(async () => { const r = await enviar(ctx, tipo, doc); toast(r === "pendiente" ? "Enviado: espera aprobación." : r === "aprobado" ? "Aprobado (no requiere firmas)." : "Documento confirmado."); }, "Listo.") });
      if (puedeAprobar(ctx, doc, modulo)) {
        acciones.push({ texto: "Rechazar", icono: "ban", clase: "btn-peligro", onClick: async ({ cerrar }) => { const m = await pedirMotivo("¿Rechazar este documento? Vuelve a quien lo cargó para corregirlo.", { titulo: "Rechazar", textoOk: "Rechazar", obligatorio: true }); if (m === null) return false; const { aprobacion } = firmar(ctx, doc, "rechazado", m); await ctx.db.guardar(ctx.rutaEmpresa(d.coleccion), { estado: "rechazado", aprobacion }, doc.id); toast("Documento rechazado."); cerrar(); await cargar(); return false; } });
        acciones.push({ texto: "Aprobar", icono: "check", clase: "btn-primario", onClick: async ({ cerrar }) => { await aprobarDoc(ctx, tipo, doc); cerrar(); await cargar(); return false; } });
      }
      if (tipo.startsWith("pedido") && ["aprobado", "parcial"].includes(doc.estado) && ctx.puede(`${modulo}.crear`)) {
        const destino = d.convierteA[0];
        acciones.push({ texto: `Facturar`, icono: "copy", clase: "btn-primario", onClick: async ({ cerrar }) => { cerrar(); const base = convertir(tipo, doc, destino); sessionStorage.setItem("p02:convertir", JSON.stringify({ tipo: destino, datos: base })); ctx.navegar(TIPOS_DOC[destino].coleccion); } });
      }
      if (d.afectaSaldo && (d.signo || 1) > 0 && CONFIRMADOS.includes(doc.estado) && Number(doc.saldo) > 0 && puede("crear") && tipoNC)
        acciones.push({ texto: "Nota de crédito", icono: "undo", onClick: async ({ cerrar }) => { cerrar(); editor(tipoNC, null, convertir(tipo, doc, tipoNC)); } });
      if (!["anulado", "borrador"].includes(doc.estado) && puede("anular"))
        acciones.push({ texto: "Anular", icono: "ban", clase: "btn-peligro", onClick: hacer(async () => { const m = await pedirMotivo("¿Anular el documento? Se revierte el saldo, el asiento y el stock.", { titulo: "Anular", textoOk: "Anular", obligatorio: true }); if (m === null) throw new Error("Anulación cancelada."); await anular(ctx, tipo, doc, m); }, "Documento anulado.") });
      if (doc.estado === "borrador" && puede("eliminar"))
        acciones.push({ texto: "Eliminar", icono: "trash", clase: "btn-peligro", onClick: hacer(async () => { const m = await pedirMotivo("¿Enviar el borrador a la papelera?"); if (m === null) throw new Error("Cancelado."); await ctx.db.eliminar(ctx.rutaEmpresa(d.coleccion), doc.id, doc.numero, m); }, "Borrador eliminado.") });
      if (puede("crear")) acciones.push({ texto: "Duplicar", icono: "copy", onClick: ({ cerrar }) => { cerrar(); const { id, numero, estado, aprobacion, origen, saldo, asientoId, createdAt, createdBy, updatedAt, updatedBy, confirmadoEn, confirmadoPor, ...resto } = doc; editor(tipo, null, { ...resto, fecha: hoyISO(), numero: d.numeroExterno ? "" : undefined, lineas: doc.lineas.map(({ atendida, origenLinea, ...l }) => l) }); } });
      abrirModal({ titulo: `${d.nombre} ${doc.numero || ""}`, ancho: "xl", contenido: cuerpo, acciones });
    }

    // ---------- Editor ----------
    function editor(tipo, id, datos) {
      const d = tipoDoc(tipo);
      const doc = structuredClone(datos || {});
      doc.lineas = (doc.lineas || []).map((l) => ({ tasa: 10, descuento: 0, ...l }));
      if (!doc.lineas.length) doc.lineas.push({ cantidad: 1, precio: 0, tasa: 10, descuento: 0, descripcion: "" });
      const ter = terceros.find((t) => t.id === doc.terceroId);
      const ctaAsentables = cuentas.filter((c) => c.asentable);
      const cuerpo = el(`<form class="form-grid" novalidate style="display:block">
        <datalist id="dl-ter">${tercerosLado.map((t) => `<option value="${esc(etiquetaTercero(t))}"></option>`).join("")}</datalist>
        <datalist id="dl-prod">${productos.filter((p) => p.activo !== false).map((p) => `<option value="${esc(etiquetaProducto(p))}"></option>`).join("")}</datalist>
        <datalist id="dl-cta">${ctaAsentables.map((c) => `<option value="${esc(c.cuenta)}">${esc(c.descripcion)}</option>`).join("")}</datalist>
        ${doc.origen?.numero ? `<div class="alerta alerta-info">${icon("link")}<span>Desde ${esc(tipoDoc(doc.origen.tipo).nombre.toLowerCase())} <strong>${esc(doc.origen.numero)}</strong>. Podés bajar cantidades para una entrega parcial.</span></div>` : ""}
        <div class="doc-cabecera">
          <div class="campo span-2"><label>${d.tercero === "proveedor" ? "Proveedor" : "Cliente"} <span class="req">*</span></label><input name="tercero" list="dl-ter" autocomplete="off" value="${esc(ter ? etiquetaTercero(ter) : doc.terceroNombre || "")}" placeholder="Escribí nombre o RUC…" ${doc.origen?.id ? "readonly" : ""}></div>
          <div class="campo"><label>Fecha <span class="req">*</span></label><input type="date" name="fecha" value="${esc(doc.fecha || hoyISO())}"></div>
          ${d.numeroExterno ? `<div class="campo"><label>Número del comprobante <span class="req">*</span></label><input name="numero" value="${esc(doc.numero || "")}" placeholder="001-001-0000001"></div>` : `<div class="campo"><label>Número</label><input value="${esc(doc.numero || (d.numeroFiscal ? "Se asigna al confirmar" : "Automático"))}" readonly></div>`}
          ${d.numeroExterno ? `<div class="campo"><label>Timbrado <span class="req">*</span></label><input name="timbrado" maxlength="8" value="${esc(doc.timbrado || "")}" placeholder="12345678"></div>` : ""}
          <div class="campo"><label>Condición</label><select name="condicion">${opciones(CONDICIONES, doc.condicion || ter?.condicion || "contado")}</select></div>
          <div class="campo"><label>Plazo (días)</label><input type="number" name="plazoDias" min="0" value="${esc(doc.plazoDias ?? ter?.plazoDias ?? 30)}"></div>
          <div class="campo"><label>Vencimiento</label><input type="date" name="vencimiento" value="${esc(doc.vencimiento || "")}"></div>
          <div class="campo"><label>Moneda</label><select name="moneda">${opciones(MONEDAS.map((m) => ({ value: m.codigo, label: `${m.codigo} · ${m.nombre}` })), doc.moneda || "PYG")}</select></div>
          <div class="campo"><label>Cotización</label><input name="cotizacion" inputmode="decimal" value="${esc(fmtNum(doc.cotizacion || 1, 2))}"></div>
          ${centros.length ? `<div class="campo"><label>Centro de costo</label><select name="centroCosto">${opciones(centros.filter((c) => c.activo !== false).map((c) => ({ value: c.id, label: `${c.codigo || ""} ${c.nombre}` })), doc.centroCosto || "", { vacio: "—" })}</select></div>` : ""}
          ${depositos.length && ctx.moduloActivo("inventario") ? `<div class="campo"><label>Depósito</label><select name="depositoId">${opciones(depositos.filter((x) => x.activo !== false).map((x) => ({ value: x.id, label: x.nombre })), doc.depositoId || "", { vacio: "—" })}</select></div>` : ""}
          ${d.fiscal && d.lado === "compra" ? `<div class="campo span-2"><label>Imputa a</label><div class="fila-botones">${[["imputaIVA", "IVA", true], ["imputaIRE", "IRE", true], ["imputaIRP", "IRP", false], ["noImputa", "No imputa", false]].map(([k, t, def0]) => `<label class="switch switch-chico"><input type="checkbox" name="${k}" ${(doc[k] ?? def0) ? "checked" : ""}><span class="switch-pista"></span><span class="switch-texto">${t}</span></label>`).join("")}</div></div>` : ""}
          <div class="campo span-4"><label>Observaciones</label><input name="observaciones" value="${esc(doc.observaciones || "")}"></div>
        </div>
        <div class="tabla-scroll" style="margin-top:14px"><table class="tabla tabla-lineas doc-lineas"><thead><tr>
          <th>Producto</th><th>Descripción</th><th class="der">Cantidad</th><th class="der">Precio (IVA incl.)</th><th class="der">Desc. %</th><th>IVA</th>${d.lado === "compra" && ctaAsentables.length ? "<th>Cuenta</th>" : ""}<th class="der">Total</th><th></th>
        </tr></thead><tbody></tbody></table></div>
        <div class="fila-botones" style="margin-top:8px"><button type="button" class="btn btn-secundario btn-chico" data-mas>${icon("plus")}<span>Agregar línea</span></button></div>
        <div class="doc-pie"><div data-resumen class="flex-1"></div></div>
        <div data-avisos></div>
      </form>`);
      const tbody = cuerpo.querySelector("tbody");
      const dec = () => decimalesMoneda(cuerpo.querySelector('[name="moneda"]').value);

      const pintarLineas = () => {
        tbody.innerHTML = doc.lineas.map((l, i) => {
          const p = productos.find((x) => x.id === l.productoId);
          return `<tr data-i="${i}">
            <td class="col-desc"><input data-c="producto" list="dl-prod" value="${esc(p ? etiquetaProducto(p) : "")}" placeholder="Código o nombre"></td>
            <td class="col-desc"><input data-c="descripcion" value="${esc(l.descripcion || "")}"></td>
            <td class="num col-num"><input data-c="cantidad" inputmode="decimal" value="${esc(fmtNum(l.cantidad, 2).replace(/,00$/, ""))}"></td>
            <td class="num col-num"><input data-c="precio" inputmode="decimal" value="${esc(fmtNum(l.precio, dec()))}"></td>
            <td class="num col-chico"><input data-c="descuento" inputmode="decimal" value="${esc(l.descuento || 0)}"></td>
            <td class="col-chico"><select data-c="tasa">${opciones(TASAS_IVA, l.tasa ?? 10)}</select></td>
            ${d.lado === "compra" && ctaAsentables.length ? `<td class="col-num"><input data-c="cuenta" list="dl-cta" value="${esc(l.cuenta || "")}" placeholder="Por defecto"></td>` : ""}
            <td class="total" data-total></td>
            <td><button type="button" class="btn-icon peligro" data-quitar title="Quitar línea">${icon("trash")}</button></td>
          </tr>`;
        }).join("");
        tbody.querySelectorAll("tr").forEach((tr) => {
          const i = Number(tr.dataset.i);
          tr.querySelectorAll("[data-c]").forEach((inp) => inp.addEventListener(inp.tagName === "SELECT" ? "change" : "input", () => {
            const c = inp.dataset.c;
            const l = doc.lineas[i];
            if (c === "producto") {
              const p = productos.find((x) => etiquetaProducto(x) === inp.value);
              if (!p) return;
              l.productoId = p.id;
              l.codigo = p.codigo;
              l.descripcion = p.descripcion;
              l.unidad = p.unidad || "";
              l.tasa = Number(p.tasa ?? 10);
              l.precio = Number(d.lado === "compra" ? p.costo || 0 : p.precioVenta || 0);
              if (d.lado === "compra" && p.cuentaCompra) l.cuenta = p.cuentaCompra;
              if (d.lado === "venta" && p.cuentaVenta) l.cuenta = p.cuentaVenta;
              pintarLineas();
              return;
            }
            if (["cantidad", "precio", "descuento"].includes(c)) l[c] = parseNum(inp.value);
            else if (c === "tasa") l.tasa = Number(inp.value);
            else l[c] = inp.value;
            actualizar();
          }));
          tr.querySelector("[data-quitar]").addEventListener("click", () => { doc.lineas.splice(i, 1); if (!doc.lineas.length) doc.lineas.push({ cantidad: 1, precio: 0, tasa: 10 }); pintarLineas(); });
        });
        actualizar();
      };
      const leerCabecera = () => {
        const v = (n) => cuerpo.querySelector(`[name="${n}"]`);
        const t = tercerosLado.find((x) => etiquetaTercero(x) === v("tercero").value) || (doc.origen?.id ? terceros.find((x) => x.id === doc.terceroId) : null);
        const salida = {
          ...doc,
          terceroId: t?.id || "",
          terceroNombre: t?.razonSocial || "",
          terceroRuc: t?.ruc ? formatearRuc(t.ruc, t.dv) : "",
          fecha: v("fecha").value,
          condicion: v("condicion").value,
          plazoDias: Number(v("plazoDias").value) || 0,
          vencimiento: v("vencimiento").value,
          moneda: v("moneda").value,
          cotizacion: v("moneda").value === "PYG" ? 1 : parseNum(v("cotizacion").value),
          observaciones: v("observaciones").value.trim(),
          lineas: doc.lineas,
        };
        if (v("numero")) salida.numero = v("numero").value.trim();
        if (v("timbrado")) salida.timbrado = v("timbrado").value.trim();
        if (v("centroCosto")) salida.centroCosto = v("centroCosto").value;
        if (v("depositoId")) salida.depositoId = v("depositoId").value;
        for (const k of ["imputaIVA", "imputaIRE", "imputaIRP", "noImputa"]) if (v(k)) salida[k] = v(k).checked;
        if (salida.condicion === "credito" && !salida.vencimiento && salida.fecha) salida.vencimiento = sumarDias(salida.fecha, salida.plazoDias);
        return salida;
      };
      const actualizar = () => {
        const prep = prepararDocumento(tipo, leerCabecera());
        tbody.querySelectorAll("tr").forEach((tr) => { tr.querySelector("[data-total]").textContent = fmtNum(prep.lineas[Number(tr.dataset.i)]?.total || 0, dec()); });
        cuerpo.querySelector("[data-resumen]").innerHTML = resumenHtml(prep.totales, prep.moneda);
      };
      cuerpo.querySelector("[data-mas]").addEventListener("click", () => { doc.lineas.push({ cantidad: 1, precio: 0, tasa: 10, descuento: 0 }); pintarLineas(); });
      cuerpo.querySelector('[name="tercero"]').addEventListener("change", (e) => {
        const t = tercerosLado.find((x) => etiquetaTercero(x) === e.target.value);
        if (!t) return;
        if (t.condicion) cuerpo.querySelector('[name="condicion"]').value = t.condicion;
        if (t.plazoDias !== undefined && t.plazoDias !== null) cuerpo.querySelector('[name="plazoDias"]').value = t.plazoDias;
        if (t.moneda) cuerpo.querySelector('[name="moneda"]').value = t.moneda;
      });
      cuerpo.querySelectorAll('[name="moneda"],[name="cotizacion"],[name="fecha"],[name="plazoDias"],[name="condicion"]').forEach((x) => x.addEventListener("change", () => { if (x.name === "fecha" || x.name === "plazoDias" || x.name === "condicion") cuerpo.querySelector('[name="vencimiento"]').value = ""; actualizar(); }));
      pintarLineas();

      const guardar = async (yEnviar) => {
        const datosForm = leerCabecera();
        if (!datosForm.terceroId) throw new Error(`Elegí un ${d.tercero} de la lista (cargalo antes en Clientes y proveedores).`);
        if (d.fiscal && !datosForm.origen?.id && exigePedido && !tipo.startsWith("notaCredito")) throw new Error("La configuración exige partir de un pedido aprobado.");
        const avisos = await controlContraPedido(ctx, prepararDocumento(tipo, datosForm));
        if (avisos?.length) {
          cuerpo.querySelector("[data-avisos]").innerHTML = `<div class="alerta alerta-aviso" style="margin-top:10px">${icon("alert")}<span>${avisos.map(esc).join("<br>")}</span></div>`;
          if (!(await confirmar(`La factura no coincide con el pedido:\n${avisos.join("\n")}\n¿Guardar igual?`, { textoOk: "Guardar igual" }))) return false;
        }
        const nuevoId = await guardarBorrador(ctx, tipo, datosForm, id);
        if (yEnviar) {
          const guardado = await ctx.db.obtener(ctx.rutaEmpresa(d.coleccion), nuevoId);
          const r = await enviar(ctx, tipo, guardado);
          toast(r === "pendiente" ? "Guardado y enviado a aprobación." : r === "aprobado" ? "Guardado y aprobado (no requiere firmas)." : "Guardado y confirmado.");
        } else toast("Borrador guardado.");
        await cargar();
      };
      abrirModal({
        titulo: `${id ? "Editar" : "Nuevo"}: ${d.nombre}`,
        ancho: "xl",
        contenido: cuerpo,
        acciones: [
          { texto: "Cancelar" },
          { texto: "Guardar borrador", icono: "check", onClick: () => guardar(false) },
          { texto: tipo.startsWith("pedido") ? "Guardar y enviar" : "Guardar y confirmar", icono: "send", clase: "btn-primario", onClick: () => guardar(true) },
        ],
      });
    }

    await cargar();
    // Conversión pedida desde la ficha de un pedido (se navega a esta vista y se abre el editor).
    const pendiente = sessionStorage.getItem("p02:convertir");
    if (pendiente) {
      sessionStorage.removeItem("p02:convertir");
      try {
        const { tipo, datos } = JSON.parse(pendiente);
        if (tipo === tipoBase) editor(tipo, null, datos);
      } catch { /* ignorar */ }
    }
  },
};

// Firma de aprobación compartida con la bandeja "Mis aprobaciones".
export async function aprobarDoc(ctx, tipo, doc, comentario = "") {
  const d = tipoDoc(tipo);
  const { aprobacion, completo } = firmar(ctx, doc, "aprobado", comentario);
  await ctx.db.guardar(ctx.rutaEmpresa(d.coleccion), { aprobacion }, doc.id);
  if (completo) {
    await alAprobar(ctx, tipo, { ...doc, aprobacion });
    toast(tipo.startsWith("pedido") ? "Pedido aprobado." : "Aprobado y confirmado.");
  } else toast("Firma registrada: pasa al siguiente nivel.");
}

function estadosPosibles(tipo) {
  const base = { borrador: "Borrador", pendiente: "Pendiente de aprobación", rechazado: "Rechazado" };
  if (tipo.startsWith("pedido")) return { ...base, aprobado: "Aprobado", parcial: "Atendido parcial", cerrado: "Atendido", anulado: "Anulado" };
  return { ...base, emitido: "Confirmado (con saldo)", pagadoParcial: "Saldo parcial", pagado: "Cancelado", anulado: "Anulado" };
}

function textoFlujo(tipo, ctx) {
  if (tipo === "pedidoCompra") return "Pedido → aprobación según reglas → factura de compra (total o parcial).";
  if (tipo === "pedidoVenta") return "Pedido → aprobación según reglas → factura de venta (total o parcial).";
  if (tipo === "facturaCompra") return `Factura → ${ctx.params.exigirPedidoCompra ? "exige pedido aprobado → " : ""}confirmación → saldo a pagar en Tesorería.`;
  return "Factura → confirmación (numera con el timbrado) → saldo a cobrar en Tesorería.";
}

function pasosFlujo(tipo, doc) {
  const e = doc.estado;
  const orden = tipo.startsWith("pedido") ? ["borrador", "pendiente", "aprobado", "parcial", "cerrado"] : ["borrador", "pendiente", "emitido", "pagadoParcial", "pagado"];
  const textos = tipo.startsWith("pedido") ? ["Borrador", "Aprobación", "Aprobado", "Facturado parcial", "Facturado"] : ["Borrador", "Aprobación", "Confirmada", "Pago parcial", tipo.includes("Venta") ? "Cobrada" : "Pagada"];
  if (e === "anulado") return [{ texto: "Anulado", clase: "actual" }];
  if (e === "rechazado") return [{ texto: "Borrador", clase: "hecho" }, { texto: "Rechazado", clase: "actual" }];
  const i = Math.max(0, orden.indexOf(e));
  return textos.map((t, k) => ({ texto: t, clase: k < i ? "hecho" : k === i ? "actual" : "" })).filter((p, k) => k !== 1 || doc.aprobacion || e === "pendiente");
}

function avance(p) {
  const total = (p.lineas || []).reduce((s, l) => s + (Number(l.cantidad) || 0), 0);
  const at = (p.lineas || []).reduce((s, l) => s + Math.min(Number(l.atendida) || 0, Number(l.cantidad) || 0), 0);
  return total ? Math.round((at / total) * 100) : 0;
}

function tablaLineasHtml(doc, conAtendido) {
  const dec = decimalesMoneda(doc.moneda);
  return `<div class="tabla-scroll"><table class="tabla tabla-compacta"><thead><tr><th>Código</th><th>Descripción</th><th class="der">Cantidad</th>${conAtendido ? '<th class="der">Atendido</th>' : ""}<th class="der">Precio</th><th class="der">Desc.</th><th>IVA</th><th class="der">Total</th></tr></thead><tbody>
    ${(doc.lineas || []).map((l) => `<tr><td class="mono">${esc(l.codigo || "")}</td><td>${esc(l.descripcion)}${l.cuenta ? `<br><small class="ayuda">Cta. ${esc(l.cuenta)}</small>` : ""}</td><td class="der num">${fmtNum(l.cantidad, 2).replace(/,00$/, "")}</td>${conAtendido ? `<td class="der num">${fmtNum(l.atendida || 0, 2).replace(/,00$/, "")}</td>` : ""}<td class="der num">${fmtNum(l.precio, dec)}</td><td class="der num">${l.descuento ? `${l.descuento}%` : ""}</td><td>${l.tasa ? `${l.tasa}%` : "Exenta"}</td><td class="der num">${fmtNum(l.total, dec)}</td></tr>`).join("")}
  </tbody></table></div>`;
}

function resumenHtml(t = {}, moneda = "PYG") {
  const dec = decimalesMoneda(moneda);
  const f = (n) => fmtNum(n || 0, dec);
  return `<div class="resumen-montos">
    <div><span>Gravado 10%</span><strong>${f(t.gravado10)}</strong></div>
    <div><span>IVA 10%</span><strong>${f(t.iva10)}</strong></div>
    <div><span>Gravado 5%</span><strong>${f(t.gravado5)}</strong></div>
    <div><span>IVA 5%</span><strong>${f(t.iva5)}</strong></div>
    <div><span>Exenta</span><strong>${f(t.exenta)}</strong></div>
    <div class="resumen-total"><span>Total ${esc(simbolo(moneda))}</span><strong>${f(t.total)}</strong></div>
  </div>`;
}

async function documentosRelacionados(ctx, tipo, doc) {
  const salida = [];
  const d = tipoDoc(tipo);
  try {
    if (tipo.startsWith("pedido")) {
      const destino = TIPOS_DOC[d.convierteA[0]];
      const lista = await ctx.db.listar(ctx.rutaEmpresa(destino.coleccion));
      for (const f of lista) if (f.origen?.id === doc.id) salida.push({ ...f, tipoNombre: TIPOS_DOC[f.tipo]?.nombre || "" });
    } else {
      const lista = await ctx.db.listar(ctx.rutaEmpresa(d.coleccion));
      for (const f of lista) if (f.origen?.id === doc.id) salida.push({ ...f, tipoNombre: TIPOS_DOC[f.tipo]?.nombre || "" });
      if (ctx.moduloActivo("tesoreria")) {
        const movCol = d.lado === "compra" ? "pagos" : "cobros";
        const movs = await ctx.db.listar(ctx.rutaEmpresa(movCol));
        for (const m of movs) {
          const a = (m.aplicaciones || []).find((x) => x.docId === doc.id);
          if (a) salida.push({ ...m, total: a.importe, tipoNombre: d.lado === "compra" ? "Pago" : "Cobro" });
        }
      }
    }
  } catch { /* sin permiso sobre el módulo relacionado */ }
  return salida.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
}

export async function imprimirDoc(ctx, tipo, doc, centros = []) {
  const d = tipoDoc(tipo);
  const aprob = resumenAprobacion(doc);
  const cuerpo = `
    <div class="ficha">
      <div><span>${d.tercero === "proveedor" ? "Proveedor" : "Cliente"}</span>${esc(doc.terceroNombre || "")}</div>
      <div><span>RUC</span>${esc(doc.terceroRuc || "")}</div>
      <div><span>Fecha</span>${fmtFecha(doc.fecha)}</div>
      <div><span>Condición</span>${doc.condicion === "credito" ? `Crédito · vence ${fmtFecha(doc.vencimiento)}` : "Contado"}</div>
      <div><span>Moneda</span>${esc(doc.moneda || "PYG")}</div>
      <div><span>Estado</span>${esc(estadoInfo(doc.estado).nombre)}</div>
      ${doc.timbrado ? `<div><span>Timbrado</span>${esc(doc.timbrado)}</div>` : ""}
      ${doc.origen?.numero ? `<div><span>Origen</span>${esc(tipoDoc(doc.origen.tipo).nombre)} ${esc(doc.origen.numero)}</div>` : ""}
      ${doc.centroCosto ? `<div><span>Centro de costo</span>${esc(centros.find((c) => c.id === doc.centroCosto)?.nombre || "")}</div>` : ""}
      ${doc.observaciones ? `<div class="ancho"><span>Observaciones</span>${esc(doc.observaciones)}</div>` : ""}
    </div>
    ${tablaLineasHtml(doc, false)}
    <table class="tabla" style="width:55%;margin-left:auto"><tbody>
      ${[["Gravado 10%", doc.totales?.gravado10], ["IVA 10%", doc.totales?.iva10], ["Gravado 5%", doc.totales?.gravado5], ["IVA 5%", doc.totales?.iva5], ["Exenta", doc.totales?.exenta]].filter(([, v]) => v).map(([t, v]) => `<tr><td>${t}</td><td class="der num">${fmtNum(v, decimalesMoneda(doc.moneda))}</td></tr>`).join("")}
      <tr class="fila-total"><td>Total ${esc(simbolo(doc.moneda))}</td><td class="der num">${fmtNum(doc.total, decimalesMoneda(doc.moneda))}</td></tr>
    </tbody></table>
    ${aprob.length ? `<h3>Aprobaciones</h3><table class="tabla"><thead><tr><th>Nivel</th><th>Firmó</th><th>Fecha</th></tr></thead><tbody>${aprob.flatMap((n) => (n.firmas.length ? n.firmas : [{}]).map((f) => `<tr><td>${esc(n.nombre)}</td><td>${esc(f.nombre || f.email || "pendiente")}</td><td>${f.fecha ? fmtFechaHora(f.fecha) : ""}</td></tr>`)).join("")}</tbody></table>` : ""}
    <p class="ayuda">Cargado por ${esc(doc.createdBy || "")}${doc.confirmadoPor ? ` · confirmado por ${esc(doc.confirmadoPor)}` : ""}</p>`;
  return imprimirDocumento(ctx, { titulo: `${d.nombre} ${doc.numero || ""}`, subtitulo: fmtFecha(doc.fecha), cuerpo, tipo: "documento" });
}
