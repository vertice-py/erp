// Portal de clientes y proveedores. Lo ve sólo quien entra con una ficha de rol "portalProveedor" o
// "portalCliente": sus propios documentos en una única empresa. Todas las consultas filtran por
// terceroId (y por estado cuando corresponde) porque así lo exigen las reglas de Firestore.
import { MONEDAS, CONDICIONES } from "../config.js";
import { renderTabla, insignia, abrirModal, toast, icon, el, cargando, estadoVacio, kpis, confirmar } from "../ui.js";
import { esc, fmtNum, fmtFecha, fmtFechaHora, parseNum, hoyISO, uid } from "../utils.js";
import { estadoInfo, prepararDocumento, decimalesMoneda, calcularLinea } from "../erp/documentos.js";
import { imprimirDoc } from "./documentos.js";
import { imprimirMov } from "./movimientos.js";
import { htmlRetencion } from "./retenciones.js";
import { imprimirDocumento } from "../imprimir.js";

const simbolo = (m) => MONEDAS.find((x) => x.codigo === (m || "PYG"))?.simbolo || m || "Gs.";
const dinero = (n, m = "PYG") => `${esc(simbolo(m))} ${fmtNum(n || 0, decimalesMoneda(m || "PYG"))}`;
const hoy = () => hoyISO();
const vencida = (f) => Number(f.saldo) > 0 && f.vencimiento && f.vencimiento < hoy();

const PESTANAS = {
  portalProveedor: [
    { id: "resumen", texto: "Resumen", icono: "home" },
    { id: "ordenes", texto: "Órdenes de compra", icono: "file" },
    { id: "facturas", texto: "Mis facturas", icono: "receipt" },
    { id: "pagos", texto: "Pagos", icono: "send" },
    { id: "retenciones", texto: "Retenciones", icono: "shield" },
  ],
  portalCliente: [
    { id: "resumen", texto: "Resumen", icono: "home" },
    { id: "facturas", texto: "Facturas", icono: "receipt" },
    { id: "cuenta", texto: "Estado de cuenta", icono: "list" },
    { id: "cobros", texto: "Pagos realizados", icono: "dollar" },
    { id: "pedido", texto: "Hacer un pedido", icono: "cart" },
    { id: "pedidos", texto: "Mis pedidos", icono: "file" },
  ],
};

export default {
  async render(raiz, ctx) {
    const { portal, empresa } = ctx;
    const proveedor = portal.rol === "portalProveedor";
    const ruta = (c) => `empresas/${empresa.id}/${c}`;
    const mio = [["terceroId", "==", portal.terceroId]];
    const tercero = (await ctx.db.obtener(ruta("terceros"), portal.terceroId).catch(() => null)) || { razonSocial: "" };
    const u = ctx.usuario;

    raiz.innerHTML = `
      <div class="portal">
        <header class="portal-barra">
          <div class="portal-marca">${ctx.logo(32)}<div><strong>${esc(empresa.nombre || "")}</strong><span>Portal de ${proveedor ? "proveedores" : "clientes"}</span></div></div>
          <div class="portal-quien"><strong>${esc(tercero.razonSocial || tercero.nombre || "")}</strong><span>${esc(u.email)}</span></div>
          <button class="btn btn-secundario btn-chico" data-salir>${icon("logout")}<span>Salir</span></button>
        </header>
        ${ctx.modoLocal ? `<div class="alerta alerta-aviso portal-simulacion">${icon("eye")}<span>Vista de prueba del portal (modo local) como <strong>${esc(tercero.razonSocial || "")}</strong>.</span><button class="btn btn-secundario btn-chico" data-fin-sim>Volver al ERP</button></div>` : ""}
        <nav class="tabs portal-tabs">${PESTANAS[portal.rol].map((p, i) => `<button class="tab ${i === 0 ? "activo" : ""}" data-tab="${p.id}">${icon(p.icono)}<span>${esc(p.texto)}</span></button>`).join("")}</nav>
        <main class="portal-cuerpo" data-cuerpo></main>
        <footer class="portal-pie">${ctx.logo(18)}<span>Vértice ERP · los datos que ves son los que ${esc(empresa.nombre || "la empresa")} tiene registrados a tu nombre.</span></footer>
      </div>`;
    raiz.querySelector("[data-salir]").addEventListener("click", async () => {
      if (await confirmar("¿Cerrar la sesión?", { textoOk: "Cerrar sesión" })) ctx.salir();
    });
    raiz.querySelector("[data-fin-sim]")?.addEventListener("click", ctx.salirSimulacion);
    const cuerpo = raiz.querySelector("[data-cuerpo]");

    // ---------- Datos ----------
    const cache = {};
    const leer = async (col, extra = [], fresco = false) => {
      const clave = `${col}${JSON.stringify(extra)}`;
      if (!cache[clave] || fresco) cache[clave] = await ctx.db.listar(ruta(col), { donde: [...mio, ...extra], fresco: true });
      return cache[clave].slice().sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")));
    };
    const facturasProv = () => leer("facturasCompra");
    const ordenes = (fresco) => leer("pedidosCompra", [["estado", "in", ["aprobado", "parcial", "cerrado"]]], fresco);
    const pagos = () => leer("pagos", [["estado", "==", "emitido"]]);
    const retenciones = () => leer("retenciones", [["estado", "==", "emitido"]]);
    const facturasCli = () => leer("facturasVenta", [["estado", "in", ["emitido", "pagadoParcial", "pagado"]]]);
    const cobros = () => leer("cobros", [["estado", "==", "emitido"]]);
    const pedidos = (fresco) => leer("pedidosVenta", [], fresco);

    const colFactura = [
      { titulo: "Comprobante", valor: (f) => `${f.tipo === "notaCreditoCompra" || f.tipo === "notaCreditoVenta" ? "NC " : ""}${f.numero || ""}`, clase: "mono" },
      { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
      { titulo: "Vence", campo: "vencimiento", formato: (v, f) => (f && vencida(f) ? `<span class="texto-error">${fmtFecha(v)}</span>` : fmtFecha(v)) },
      { titulo: "Total", campo: "total", alinear: "der", formato: (v, f) => dinero(v, f?.moneda) },
      { titulo: "Saldo", campo: "saldo", alinear: "der", formato: (v, f) => (f && ["emitido", "pagadoParcial", "pagado"].includes(f.estado) ? dinero(v, f.moneda) : "—") },
      { titulo: "Estado", valor: (f) => estadoInfo(f.estado).nombre, formato: (v, f) => (f ? insignia(estadoInfo(f.estado).nombre, estadoInfo(f.estado).tono) : esc(v)) },
    ];

    // ---------- Pestañas ----------
    const vistas = {
      async resumen() {
        if (proveedor) {
          const [fs, oc] = await Promise.all([facturasProv(), ordenes()]);
          const abiertas = fs.filter((f) => ["emitido", "pagadoParcial"].includes(f.estado));
          const porConfirmar = oc.filter((o) => ["aprobado", "parcial"].includes(o.estado) && !o.confirmacionProveedor);
          cuerpo.innerHTML = `
            ${kpis([
              { titulo: "Saldo a cobrar de la empresa", valor: dinero(abiertas.reduce((s, f) => s + (Number(f.saldo) || 0) * (f.moneda && f.moneda !== "PYG" ? Number(f.cotizacion) || 1 : 1), 0)), icono: "wallet", detalle: `${abiertas.length} factura(s) abiertas` },
              { titulo: "Vencido", valor: String(abiertas.filter(vencida).length), icono: "alert", tono: abiertas.some(vencida) ? "error" : "", detalle: "facturas con vencimiento pasado" },
              { titulo: "Órdenes por confirmar", valor: String(porConfirmar.length), icono: "file", tono: porConfirmar.length ? "aviso" : "", detalle: "confirmá fecha de entrega" },
              { titulo: "En revisión", valor: String(fs.filter((f) => f.estado === "recibida").length), icono: "receipt", detalle: "facturas enviadas por el portal" },
            ])}
            <div class="card"><h3 class="card-titulo">Próximos vencimientos</h3><div data-t></div></div>`;
          renderTabla(cuerpo.querySelector("[data-t]"), { columnas: colFactura, filas: abiertas.sort((a, b) => String(a.vencimiento).localeCompare(String(b.vencimiento))).slice(0, 10), buscar: false, vacio: "No tenés facturas con saldo pendiente." });
        } else {
          const fs = await facturasCli();
          const abiertas = fs.filter((f) => Number(f.saldo) > 0 && f.tipo === "facturaVenta");
          cuerpo.innerHTML = `
            ${kpis([
              { titulo: "Saldo pendiente", valor: dinero(abiertas.reduce((s, f) => s + (Number(f.saldo) || 0) * (f.moneda && f.moneda !== "PYG" ? Number(f.cotizacion) || 1 : 1), 0)), icono: "wallet", detalle: `${abiertas.length} factura(s)` },
              { titulo: "Vencido", valor: String(abiertas.filter(vencida).length), icono: "alert", tono: abiertas.some(vencida) ? "error" : "", detalle: "facturas vencidas" },
              { titulo: "Facturas del año", valor: String(fs.filter((f) => String(f.fecha).startsWith(String(new Date().getFullYear()))).length), icono: "receipt" },
            ])}
            <div class="card"><h3 class="card-titulo">Facturas pendientes de pago</h3><div data-t></div></div>`;
          renderTabla(cuerpo.querySelector("[data-t]"), { columnas: colFactura, filas: abiertas, buscar: false, vacio: "No tenés facturas pendientes. ¡Gracias!", alClick: (f) => imprimirDoc(ctx, f.tipo, f) });
        }
      },

      async ordenes() {
        const lista = await ordenes(true);
        cuerpo.innerHTML = `<div class="card"><h3 class="card-titulo">Órdenes de compra aprobadas</h3><p class="ayuda">Abrí una orden para ver el detalle, imprimirla y confirmar la fecha de entrega.</p><div data-t></div></div>`;
        renderTabla(cuerpo.querySelector("[data-t]"), {
          columnas: [
            { titulo: "Orden", campo: "numero", clase: "mono" },
            { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
            { titulo: "Total", campo: "total", alinear: "der", formato: (v, f) => dinero(v, f?.moneda) },
            { titulo: "Estado", valor: (o) => estadoInfo(o.estado).nombre, formato: (v, o) => (o ? insignia(estadoInfo(o.estado).nombre, estadoInfo(o.estado).tono) : esc(v)) },
            { titulo: "Tu confirmación", valor: (o) => (o.confirmacionProveedor ? (o.confirmacionProveedor.rechazada ? "No puede cumplir" : `Entrega ${o.confirmacionProveedor.fechaEntrega || ""}`) : "Pendiente"), formato: (v, o) => insignia(v, !o?.confirmacionProveedor ? "aviso" : o.confirmacionProveedor.rechazada ? "error" : "ok") },
          ],
          filas: lista,
          vacio: "No tenés órdenes de compra aprobadas.",
          alClick: (o) => fichaOrden(o),
        });
      },

      async facturas() {
        const lista = proveedor ? await facturasProv() : await facturasCli();
        cuerpo.innerHTML = `<div class="card"><div class="card-cabecera"><h3 class="card-titulo">${proveedor ? "Facturas que emitiste a la empresa" : "Tus facturas"}</h3>${proveedor ? `<button class="btn btn-primario" data-enviar>${icon("upload")}<span>Enviar una factura</span></button>` : ""}</div><div data-t></div></div>`;
        cuerpo.querySelector("[data-enviar]")?.addEventListener("click", () => enviarFactura());
        renderTabla(cuerpo.querySelector("[data-t]"), {
          columnas: colFactura,
          filas: lista,
          vacio: proveedor ? "Todavía no hay facturas tuyas registradas." : "No hay facturas.",
          acciones: [{ icono: "printer", titulo: "Imprimir o descargar", onClick: (f) => imprimirDoc(ctx, f.tipo, f) }],
          alClick: (f) => imprimirDoc(ctx, f.tipo, f),
        });
      },

      async pagos() {
        const lista = await pagos();
        cuerpo.innerHTML = `<div class="card"><h3 class="card-titulo">Pagos que te hizo la empresa</h3><div data-t></div></div>`;
        renderTabla(cuerpo.querySelector("[data-t]"), {
          columnas: [
            { titulo: "Orden de pago", campo: "numero", clase: "mono" },
            { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
            { titulo: "Facturas", valor: (p) => (p.aplicaciones || []).map((a) => a.numero).join(", ") },
            { titulo: "Retenciones", valor: (p) => p.totales?.retenciones || 0, alinear: "der", formato: (v, p) => dinero(v, p?.moneda) },
            { titulo: "Neto pagado", valor: (p) => p.totales?.neto || 0, alinear: "der", formato: (v, p) => dinero(v, p?.moneda) },
          ],
          filas: lista,
          vacio: "No hay pagos registrados.",
          acciones: [{ icono: "printer", titulo: "Imprimir orden de pago", onClick: (p) => imprimirMov(ctx, "pago", p, null) }],
          alClick: (p) => imprimirMov(ctx, "pago", p, null),
        });
      },

      async retenciones() {
        const lista = await retenciones();
        cuerpo.innerHTML = `<div class="card"><h3 class="card-titulo">Comprobantes de retención</h3><p class="ayuda">Los comprobantes que la empresa emitió al pagarte. Imprimilos o guardalos en PDF para tu contabilidad.</p><div data-t></div></div>`;
        const imprimir = (r) => imprimirDocumento(ctx, { titulo: "Comprobante de retención", subtitulo: `N° ${r.numero || ""}`, cuerpo: htmlRetencion(r, empresa, tercero), tipo: "retencion" });
        renderTabla(cuerpo.querySelector("[data-t]"), {
          columnas: [
            { titulo: "Comprobante", campo: "numero", clase: "mono" },
            { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
            { titulo: "Orden de pago", campo: "pagoNumero" },
            { titulo: "Ret. IVA", campo: "retIva", alinear: "der", formato: (v, r) => dinero(v, r?.moneda) },
            { titulo: "Ret. renta", campo: "retRenta", alinear: "der", formato: (v, r) => dinero(v, r?.moneda) },
            { titulo: "Total", campo: "total", alinear: "der", formato: (v, r) => dinero(v, r?.moneda) },
          ],
          filas: lista,
          vacio: "No hay comprobantes de retención.",
          acciones: [{ icono: "printer", titulo: "Imprimir", onClick: imprimir }],
          alClick: imprimir,
        });
      },

      async cuenta() {
        const [fs, cs] = await Promise.all([facturasCli(), cobros()]);
        const movs = [
          ...fs.map((f) => ({ fecha: f.fecha, detalle: `${f.tipo === "notaCreditoVenta" ? "Nota de crédito" : "Factura"} ${f.numero}`, debe: f.tipo === "notaCreditoVenta" ? 0 : Number(f.totalGs ?? f.total) || 0, haber: f.tipo === "notaCreditoVenta" ? Number(f.totalGs ?? f.total) || 0 : 0 })),
          ...cs.map((c) => ({ fecha: c.fecha, detalle: `Pago (recibo ${c.numero})`, debe: 0, haber: Number(c.totales?.aplicado || 0) * (c.moneda && c.moneda !== "PYG" ? Number(c.cotizacion) || 1 : 1) })),
        ].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
        let saldo = 0;
        for (const m of movs) m.saldo = saldo += m.debe - m.haber;
        cuerpo.innerHTML = `<div class="card"><h3 class="card-titulo">Estado de cuenta en guaraníes</h3><div data-t></div></div>`;
        renderTabla(cuerpo.querySelector("[data-t]"), {
          columnas: [
            { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
            { titulo: "Detalle", campo: "detalle" },
            { titulo: "Cargos", campo: "debe", alinear: "der", formato: (v) => (v ? fmtNum(v) : ""), total: true },
            { titulo: "Pagos y créditos", campo: "haber", alinear: "der", formato: (v) => (v ? fmtNum(v) : ""), total: true },
            { titulo: "Saldo", campo: "saldo", alinear: "der", formato: (v) => fmtNum(v) },
          ],
          filas: movs,
          totales: true,
          vacio: "Sin movimientos.",
        });
      },

      async cobros() {
        const lista = await cobros();
        cuerpo.innerHTML = `<div class="card"><h3 class="card-titulo">Pagos que registramos de tu parte</h3><div data-t></div></div>`;
        renderTabla(cuerpo.querySelector("[data-t]"), {
          columnas: [
            { titulo: "Recibo", campo: "numero", clase: "mono" },
            { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
            { titulo: "Facturas", valor: (c) => (c.aplicaciones || []).map((a) => a.numero).join(", ") },
            { titulo: "Importe", valor: (c) => c.totales?.neto || 0, alinear: "der", formato: (v, c) => dinero(v, c?.moneda) },
          ],
          filas: lista,
          vacio: "No hay pagos registrados.",
          acciones: [{ icono: "printer", titulo: "Imprimir recibo", onClick: (c) => imprimirMov(ctx, "cobro", c, null) }],
          alClick: (c) => imprimirMov(ctx, "cobro", c, null),
        });
      },

      async pedido() {
        let catalogo = [];
        try {
          catalogo = (await ctx.db.listar(ruta("catalogoPortal"), { fresco: true })).filter((p) => p.activo !== false).sort((a, b) => String(a.descripcion).localeCompare(String(b.descripcion), "es"));
        } catch {
          catalogo = [];
        }
        if (!catalogo.length) {
          cuerpo.innerHTML = estadoVacio("Catálogo no disponible", "La empresa todavía no publicó productos para pedir desde el portal. Comunicate con tu vendedor.");
          return;
        }
        const cant = {};
        cuerpo.innerHTML = `
          <div class="portal-pedido">
            <div class="card"><div class="card-cabecera"><h3 class="card-titulo">Catálogo</h3><input type="search" class="input-buscar" placeholder="Buscar producto…" data-buscar></div><div class="catalogo" data-catalogo></div></div>
            <aside class="card portal-carrito"><h3 class="card-titulo">Tu pedido</h3><div data-carrito></div>
              <div class="campo"><label for="ped-entrega">Fecha de entrega deseada</label><input type="date" id="ped-entrega" min="${hoy()}"></div>
              <div class="campo"><label for="ped-obs">Observaciones</label><textarea id="ped-obs" rows="3" maxlength="500" placeholder="Lugar de entrega, horario, contacto…"></textarea></div>
              <button class="btn btn-primario btn-bloque" data-enviar-pedido>${icon("send")}<span>Enviar pedido</span></button>
              <p class="ayuda">Los precios son de referencia: la empresa confirma el pedido y emite la factura.</p>
            </aside>
          </div>`;
        const pintarCatalogo = (q = "") => {
          const n = q.toLowerCase();
          cuerpo.querySelector("[data-catalogo]").innerHTML = catalogo
            .filter((p) => !n || `${p.codigo} ${p.descripcion}`.toLowerCase().includes(n))
            .map((p) => `<div class="producto-portal"><div><strong>${esc(p.descripcion)}</strong><small>${esc(p.codigo || "")} · ${esc(p.unidad || "UN")}</small></div><span class="num">${dinero(p.precioVenta, "PYG")}</span><input type="number" min="0" step="1" value="${cant[p.id] || ""}" placeholder="0" data-cant="${esc(p.id)}" aria-label="Cantidad de ${esc(p.descripcion)}"></div>`)
            .join("") || `<p class="ayuda">Sin coincidencias.</p>`;
          cuerpo.querySelectorAll("[data-cant]").forEach((i) => i.addEventListener("input", () => { cant[i.dataset.cant] = Number(i.value) || 0; pintarCarrito(); }));
        };
        const lineas = () => catalogo.filter((p) => cant[p.id] > 0).map((p) => calcularLinea({ id: uid(), productoId: p.id, descripcion: p.descripcion, cantidad: cant[p.id], precio: Number(p.precioVenta) || 0, tasa: Number(p.tasa ?? 10), unidad: p.unidad || "UN" }, 0));
        const pintarCarrito = () => {
          const ls = lineas();
          cuerpo.querySelector("[data-carrito]").innerHTML = ls.length
            ? `<table class="tabla tabla-compacta"><tbody>${ls.map((l) => `<tr><td>${esc(l.descripcion)}<br><small class="ayuda">${fmtNum(l.cantidad)} × ${fmtNum(l.precio)}</small></td><td class="der num">${fmtNum(l.total)}</td></tr>`).join("")}</tbody><tfoot><tr><td>Total</td><td class="der num">${dinero(ls.reduce((s, l) => s + l.total, 0))}</td></tr></tfoot></table>`
            : `<p class="ayuda">Elegí cantidades en el catálogo.</p>`;
        };
        cuerpo.querySelector("[data-buscar]").addEventListener("input", (e) => pintarCatalogo(e.target.value));
        pintarCatalogo();
        pintarCarrito();
        cuerpo.querySelector("[data-enviar-pedido]").addEventListener("click", async (e) => {
          const ls = lineas();
          if (!ls.length) return toast("Agregá al menos un producto.", "aviso");
          const boton = e.currentTarget;
          boton.disabled = true;
          try {
            const base = prepararDocumento("pedidoVenta", {
              terceroId: portal.terceroId, terceroNombre: tercero.razonSocial || "", terceroRuc: tercero.ruc ? `${tercero.ruc}${tercero.dv !== null && tercero.dv !== undefined ? `-${tercero.dv}` : ""}` : "",
              fecha: hoy(), fechaEntrega: cuerpo.querySelector("#ped-entrega").value || "", condicion: tercero.condicion || "contado", plazoDias: Number(tercero.plazoDias) || 0,
              moneda: "PYG", cotizacion: 1, lineas: ls, observaciones: cuerpo.querySelector("#ped-obs").value.trim().slice(0, 500),
            });
            const doc = soloCampos(base, ["terceroId", "terceroNombre", "terceroRuc", "fecha", "fechaEntrega", "condicion", "plazoDias", "moneda", "cotizacion", "lineas", "totales", "total", "totalGs", "vencimiento", "periodo", "observaciones"]);
            Object.assign(doc, { tipo: "pedidoVenta", estado: "solicitado", origenPortal: true, numero: `WEB-${Date.now().toString(36).toUpperCase()}` });
            await ctx.db.guardar(ruta("pedidosVenta"), doc);
            toast(`Pedido ${doc.numero} enviado. Te avisaremos cuando lo confirmemos.`);
            mostrar("pedidos");
          } catch (err) {
            toast(err, "error", 7000);
          } finally {
            boton.disabled = false;
          }
        });
      },

      async pedidos() {
        const lista = await pedidos(true);
        cuerpo.innerHTML = `<div class="card"><h3 class="card-titulo">Tus pedidos</h3><div data-t></div></div>`;
        renderTabla(cuerpo.querySelector("[data-t]"), {
          columnas: [
            { titulo: "Pedido", valor: (p) => p.numero || "", clase: "mono" },
            { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
            { titulo: "Entrega", campo: "fechaEntrega", formato: fmtFecha },
            { titulo: "Total", campo: "total", alinear: "der", formato: (v, p) => dinero(v, p?.moneda) },
            { titulo: "Estado", valor: (p) => estadoPedido(p.estado), formato: (v, p) => insignia(v, p?.estado === "solicitado" ? "aviso" : p?.estado === "rechazado" || p?.estado === "anulado" ? "error" : "ok") },
          ],
          filas: lista,
          vacio: "Todavía no hiciste pedidos desde el portal.",
        });
      },
    };

    const estadoPedido = (e) => ({ solicitado: "Recibido, en revisión", borrador: "En preparación", pendiente: "En aprobación", aprobado: "Confirmado", parcial: "Facturado en parte", cerrado: "Facturado", rechazado: "Rechazado", anulado: "Anulado" }[e] || estadoInfo(e).nombre);

    function soloCampos(o, campos) {
      const r = {};
      for (const c of campos) if (o[c] !== undefined) r[c] = o[c];
      return r;
    }

    // ---------- Orden de compra: ficha y confirmación ----------
    function fichaOrden(o) {
      const conf = o.confirmacionProveedor;
      const cont = el(`<div>
        <div class="ficha-doc">
          <div><span>Orden</span><strong class="mono">${esc(o.numero || "")}</strong></div>
          <div><span>Fecha</span>${fmtFecha(o.fecha)}</div>
          <div><span>Condición</span>${o.condicion === "credito" ? `Crédito ${esc(o.plazoDias || 0)} días` : "Contado"}</div>
          <div><span>Total</span><strong>${dinero(o.total, o.moneda)}</strong></div>
        </div>
        <table class="tabla tabla-compacta" style="margin-top:12px"><thead><tr><th>Descripción</th><th class="der">Cantidad</th><th class="der">Entregado</th><th class="der">Precio</th><th class="der">Total</th></tr></thead>
        <tbody>${(o.lineas || []).map((l) => `<tr><td>${esc(l.descripcion)}</td><td class="der num">${fmtNum(l.cantidad, 2).replace(/,00$/, "")}</td><td class="der num">${fmtNum(l.atendida || 0, 2).replace(/,00$/, "")}</td><td class="der num">${fmtNum(l.precio, decimalesMoneda(o.moneda))}</td><td class="der num">${fmtNum(l.total, decimalesMoneda(o.moneda))}</td></tr>`).join("")}</tbody></table>
        ${o.observaciones ? `<p class="ayuda">Observaciones: ${esc(o.observaciones)}</p>` : ""}
        ${conf ? `<div class="alerta alerta-${conf.rechazada ? "error" : "ok"}">${icon(conf.rechazada ? "ban" : "check2")}<span>${conf.rechazada ? "Indicaste que no podés cumplir" : `Confirmaste la entrega para el ${fmtFecha(conf.fechaEntrega)}`}${conf.comentario ? ` · “${esc(conf.comentario)}”` : ""} (${fmtFechaHora(conf.fecha)})</span></div>` : ""}
        ${["aprobado", "parcial"].includes(o.estado) ? `
          <div class="form-titulo">${conf ? "Actualizar tu respuesta" : "Confirmá la orden"}</div>
          <div class="form-grid">
            <div class="campo"><label for="conf-fecha">Fecha de entrega</label><input type="date" id="conf-fecha" value="${esc(conf?.fechaEntrega || "")}" min="${hoy()}"></div>
            <div class="campo span-2"><label for="conf-com">Comentario</label><input id="conf-com" maxlength="300" value="${esc(conf?.comentario || "")}"></div>
          </div>` : ""}
      </div>`);
      const responder = async (rechazada) => {
        const fechaEntrega = cont.querySelector("#conf-fecha")?.value || "";
        if (!rechazada && !fechaEntrega) throw new Error("Indicá la fecha de entrega.");
        const confirmacionProveedor = { email: String(u.email).toLowerCase(), nombre: u.nombre || "", fecha: new Date().toISOString(), fechaEntrega: rechazada ? "" : fechaEntrega, comentario: cont.querySelector("#conf-com")?.value.trim().slice(0, 300) || "", rechazada };
        await ctx.db.guardar(ruta("pedidosCompra"), { confirmacionProveedor }, o.id);
        toast(rechazada ? "Avisamos a la empresa que no podés cumplir." : "Orden confirmada. ¡Gracias!");
        mostrar("ordenes");
      };
      const acciones = [{ texto: "Cerrar" }, { texto: "Imprimir", icono: "printer", cierra: false, onClick: () => imprimirDoc(ctx, "pedidoCompra", o) }];
      if (["aprobado", "parcial"].includes(o.estado)) {
        acciones.push({ texto: "No puedo cumplir", clase: "btn-peligro", onClick: () => responder(true) });
        acciones.push({ texto: "Confirmar entrega", clase: "btn-primario", icono: "check", onClick: () => responder(false) });
      }
      abrirModal({ titulo: `Orden de compra ${o.numero || ""}`, ancho: "lg", contenido: cont, acciones });
    }

    // ---------- Envío de factura del proveedor ----------
    function enviarFactura() {
      const form = el(`<form class="form-grid" novalidate>
        <div class="campo"><label for="fp-num">Número <span class="req">*</span></label><input id="fp-num" placeholder="001-001-0000123" maxlength="15" inputmode="numeric"></div>
        <div class="campo"><label for="fp-tim">Timbrado <span class="req">*</span></label><input id="fp-tim" maxlength="8" inputmode="numeric" placeholder="12345678"></div>
        <div class="campo"><label for="fp-fecha">Fecha <span class="req">*</span></label><input type="date" id="fp-fecha" value="${hoy()}" max="${hoy()}"></div>
        <div class="campo"><label for="fp-cond">Condición</label><select id="fp-cond">${CONDICIONES.map((c) => `<option value="${esc(c.value)}" ${c.value === (tercero.condicion || "contado") ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></div>
        <div class="campo"><label for="fp-venc">Vencimiento</label><input type="date" id="fp-venc"></div>
        <div class="campo"><label for="fp-oc">Orden de compra (opcional)</label><select id="fp-oc"><option value="">—</option></select></div>
        <div class="form-titulo span-full">Importes (IVA incluido)</div>
        <div class="campo"><label for="fp-g10">Gravado 10%</label><input id="fp-g10" class="input-dinero" inputmode="decimal" placeholder="0"></div>
        <div class="campo"><label for="fp-g5">Gravado 5%</label><input id="fp-g5" class="input-dinero" inputmode="decimal" placeholder="0"></div>
        <div class="campo"><label for="fp-ex">Exenta</label><input id="fp-ex" class="input-dinero" inputmode="decimal" placeholder="0"></div>
        <div class="campo"><label>Total</label><strong data-total class="num">0</strong></div>
        <div class="campo span-full"><label for="fp-desc">Concepto <span class="req">*</span></label><input id="fp-desc" maxlength="200" placeholder="Ej.: provisión de materiales según OC-00124"></div>
        <div class="campo span-full"><label for="fp-img">Foto o imagen de la factura <span class="req">*</span></label><input type="file" id="fp-img" accept="image/*"><small class="ayuda">JPG o PNG. Se reduce automáticamente antes de enviarla.</small></div>
      </form>`);
      const total = () => ["#fp-g10", "#fp-g5", "#fp-ex"].reduce((s, id) => s + (parseNum(form.querySelector(id).value) || 0), 0);
      form.querySelectorAll(".input-dinero").forEach((i) => i.addEventListener("input", () => { form.querySelector("[data-total]").textContent = fmtNum(total()); }));
      ordenes().then((oc) => {
        form.querySelector("#fp-oc").innerHTML = `<option value="">—</option>${oc.filter((o) => ["aprobado", "parcial"].includes(o.estado)).map((o) => `<option value="${esc(o.id)}">${esc(o.numero)} · ${dinero(o.total, o.moneda)}</option>`).join("")}`;
      }).catch(() => {});
      abrirModal({
        titulo: "Enviar una factura",
        ancho: "lg",
        contenido: form,
        acciones: [
          { texto: "Cancelar" },
          {
            texto: "Enviar factura",
            clase: "btn-primario",
            icono: "send",
            onClick: async () => {
              const v = (id) => form.querySelector(id).value.trim();
              const numero = v("#fp-num");
              if (!/^\d{3}-\d{3}-\d{7}$/.test(numero)) throw new Error("El número debe tener el formato 001-001-0000123.");
              if (!/^\d{8}$/.test(v("#fp-tim"))) throw new Error("El timbrado tiene 8 dígitos.");
              if (!v("#fp-fecha")) throw new Error("Indicá la fecha de la factura.");
              if (!v("#fp-desc")) throw new Error("Escribí el concepto.");
              if (!(total() > 0)) throw new Error("Cargá al menos un importe.");
              const archivo = form.querySelector("#fp-img").files[0];
              if (!archivo) throw new Error("Adjuntá la foto de la factura.");
              const propias = await facturasProv();
              if (propias.some((f) => f.numero === numero && f.timbrado === v("#fp-tim") && f.estado !== "anulado")) throw new Error("Esa factura ya fue registrada.");
              const datos = await comprimirImagen(archivo);
              const adjuntoId = await ctx.db.guardar(ruta("adjuntosPortal"), { terceroId: portal.terceroId, nombre: archivo.name.slice(0, 120), tipoArchivo: "image/jpeg", datos });
              const lineas = [
                ["#fp-g10", 10], ["#fp-g5", 5], ["#fp-ex", 0],
              ].map(([id, tasa]) => ({ id: uid(), descripcion: v("#fp-desc"), cantidad: 1, precio: parseNum(form.querySelector(id).value) || 0, tasa, ...(v("#fp-oc") ? {} : {}) })).filter((l) => l.precio > 0);
              const condicion = v("#fp-cond") || "contado";
              const base = prepararDocumento("facturaCompra", {
                terceroId: portal.terceroId, terceroNombre: tercero.razonSocial || "", terceroRuc: tercero.ruc ? `${tercero.ruc}${tercero.dv !== null && tercero.dv !== undefined ? `-${tercero.dv}` : ""}` : "",
                numero, timbrado: v("#fp-tim"), fecha: v("#fp-fecha"), condicion, plazoDias: Number(tercero.plazoDias) || 30, vencimiento: v("#fp-venc") || "",
                moneda: "PYG", cotizacion: 1, lineas,
                observaciones: `${v("#fp-oc") ? `OC ${form.querySelector("#fp-oc").selectedOptions[0]?.textContent.split(" · ")[0] || ""} · ` : ""}Enviada por el proveedor desde el portal.`,
              });
              const doc = soloCampos(base, ["terceroId", "terceroNombre", "terceroRuc", "numero", "timbrado", "fecha", "vencimiento", "condicion", "plazoDias", "moneda", "cotizacion", "lineas", "totales", "total", "totalGs", "periodo", "observaciones"]);
              Object.assign(doc, { tipo: "facturaCompra", estado: "recibida", origenPortal: true, adjuntoId });
              await ctx.db.guardar(ruta("facturasCompra"), doc);
              delete cache.facturasCompra;
              for (const k of Object.keys(cache)) if (k.startsWith("facturasCompra")) delete cache[k];
              toast("Factura enviada. La empresa la revisa y te avisa si falta algo.");
              mostrar("facturas");
            },
          },
        ],
      });
    }

    // ---------- Navegación ----------
    async function mostrar(id) {
      raiz.querySelectorAll(".portal-tabs .tab").forEach((t) => t.classList.toggle("activo", t.dataset.tab === id));
      cuerpo.innerHTML = cargando();
      try {
        await vistas[id]();
      } catch (e) {
        console.error(e);
        cuerpo.innerHTML = estadoVacio("No se pudo cargar", e?.code === "permission-denied" ? "Tu usuario no tiene acceso a esta información." : String(e?.message || e));
      }
    }
    raiz.querySelectorAll(".portal-tabs .tab").forEach((t) => t.addEventListener("click", () => mostrar(t.dataset.tab)));
    mostrar("resumen");
  },
};

// Reduce la foto a JPEG de hasta ~800 KB (un documento de Firestore admite 1 MiB).
async function comprimirImagen(archivo) {
  if (!/^image\//.test(archivo.type)) throw new Error("El adjunto debe ser una imagen (JPG o PNG).");
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("No se pudo leer la imagen."));
      i.src = url;
    });
    let lado = 1800;
    for (let intento = 0; intento < 6; intento++) {
      const escala = Math.min(1, lado / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * escala);
      c.height = Math.round(img.height * escala);
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const datos = c.toDataURL("image/jpeg", 0.78);
      if (datos.length < 850000) return datos;
      lado = Math.round(lado * 0.75);
    }
    throw new Error("La imagen es demasiado grande. Probá con una foto de menor resolución.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
