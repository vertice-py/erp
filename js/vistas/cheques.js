// Cartera de cheques recibidos y emitidos (al día y diferidos), con alertas de vencimiento,
// cambios de estado con historial y asientos automáticos.
import { encabezado, boton, renderTabla, kpis, toast, cargando, abrirFormulario, abrirModal, insignia, estadoVacio, icon } from "../ui.js";
import { esc, fmtNum, fmtGs, fmtFecha, hoyISO, uid, toCSV, descargarCSV } from "../utils.js";
import { BANCOS, MONEDAS, ESTADOS_CHEQUE, TRANSICIONES_CHEQUE } from "../config.js";
import { traducirError } from "../auth.js";
import { validarCheque, transicionPermitida, lineasCheque, conHistorial, resumenCartera, porVencer, diasParaVencer, montoGs } from "../erp/cheques.js";
import { cuentasDe, ctaFondosDe, ctaTerceroDe, opsAsientoAuto } from "../erp/pymeOps.js";

const PESTANAS = [
  { id: "recibido", texto: "Recibidos", icono: "down" },
  { id: "emitido", texto: "Emitidos", icono: "up" },
  { id: "vencer", texto: "Por vencer", icono: "bell" },
];
const etiquetaEstado = (c) => ESTADOS_CHEQUE[c.estado]?.[c.tipo] || c.estado;
const tono = (c) => ESTADOS_CHEQUE[c.estado]?.tono || "neutro";

export default {
  async render(contenedor, ctx) {
    const ruta = ctx.rutaEmpresa("cheques");
    const puedeCrear = ctx.puede("tesoreria.crear");
    const puedeEditar = ctx.puede("tesoreria.editar") || ctx.puede("tesoreria.crear");
    const diasAviso = Number(ctx.params.diasAvisoVencimiento) || 7;
    let pestana = sessionStorage.getItem("p02:cheques") || "recibido";
    contenedor.innerHTML = `
      ${encabezado("Cheques", "Cartera de cheques recibidos de clientes y emitidos a proveedores, al día o diferidos. Cada cambio de estado queda en el historial y, si el cheque está contabilizado, genera su asiento.",
        `${boton("Exportar", { icono: "download", accion: "csv" })}${puedeCrear ? boton("Desde cobros y pagos", { icono: "link", accion: "desde-mov" }) + boton("Cheque recibido", { icono: "plus", clase: "btn-primario", accion: "nuevo-recibido" }) + boton("Cheque emitido", { icono: "plus", accion: "nuevo-emitido" }) : ""}`)}
      <div data-kpis></div>
      <div class="tabs">${PESTANAS.map((p) => `<button class="tab" data-tab="${p.id}">${icon(p.icono)}<span>${esc(p.texto)}</span></button>`).join("")}</div>
      <div class="card" data-tabla>${cargando()}</div>`;
    const zona = contenedor.querySelector("[data-tabla]");
    let cheques = [];
    let terceros = [];
    let cuentasFin = [];

    const filtrar = () => {
      if (pestana === "vencer") return porVencer(cheques, hoyISO(), diasAviso).sort((a, b) => String(a.fechaPago).localeCompare(String(b.fechaPago)));
      return cheques.filter((c) => c.tipo === pestana).sort((a, b) => String(b.fechaPago).localeCompare(String(a.fechaPago)));
    };

    const pintar = () => {
      contenedor.querySelectorAll(".tab").forEach((t) => t.classList.toggle("activo", t.dataset.tab === pestana));
      const r = resumenCartera(cheques);
      const pv = porVencer(cheques, hoyISO(), diasAviso);
      contenedor.querySelector("[data-kpis]").innerHTML = kpis([
        { titulo: "Recibidos en cartera", valor: fmtGs(r.recibidosCartera), icono: "wallet", tono: "info" },
        { titulo: "Depositados a acreditar", valor: fmtGs(r.recibidosDepositados), icono: "refresh" },
        { titulo: "Emitidos pendientes de débito", valor: fmtGs(r.emitidosPendientes), icono: "send", tono: "aviso" },
        { titulo: `Vencen en ${diasAviso} días o vencidos`, valor: String(pv.length), icono: "bell", tono: pv.length ? "peligro" : "ok", detalle: pv.length ? fmtGs(pv.reduce((s, c) => s + montoGs(c), 0)) : "" },
      ]);
      const filas = filtrar();
      const cols = [
        { titulo: "Pago", campo: "fechaPago", formato: (v, c) => `${fmtFecha(v)}${c && c.estado === "cartera" ? (() => { const d = diasParaVencer(c, hoyISO()); return d < 0 ? ` ${insignia(`vencido ${-d} d`, "peligro")}` : d <= diasAviso ? ` ${insignia(d === 0 ? "hoy" : `en ${d} d`, "aviso")}` : ""; })() : ""}` },
        ...(pestana === "vencer" ? [{ titulo: "Tipo", campo: "tipo", formato: (v) => insignia(v === "recibido" ? "Recibido" : "Emitido", v === "recibido" ? "info" : "acento") }] : []),
        { titulo: "Banco", campo: "banco" },
        { titulo: "N°", campo: "numero", clase: "mono" },
        { titulo: pestana === "emitido" ? "Beneficiario" : "Librador / cliente", valor: (c) => c.tipo === "emitido" ? c.terceroNombre || c.beneficiario || "" : c.librador || c.terceroNombre || "" },
        { titulo: "Emisión", campo: "fechaEmision", formato: fmtFecha },
        { titulo: "Monto", valor: (c) => montoGs(c), alinear: "der", total: true, formato: (v, c) => (c && c.moneda && c.moneda !== "PYG" ? `${esc(c.moneda)} ${fmtNum(c.monto, 2)}<br><small class="ayuda">${fmtNum(v)}</small>` : fmtNum(v)) },
        { titulo: "Origen", valor: (c) => (c.origen?.numero ? `${c.origen.tipo === "pago" ? "Pago" : "Cobro"} ${c.origen.numero}` : "Manual") },
        { titulo: "Estado", campo: "estado", formato: (v, c) => (c ? insignia(etiquetaEstado(c), tono(c)) + (c.diferido ? ` ${insignia("Diferido", "neutro")}` : "") : "") },
      ];
      const acciones = [
        { icono: "refresh", titulo: "Cambiar estado", visible: (c) => puedeEditar && (TRANSICIONES_CHEQUE[c.tipo]?.[c.estado] || []).length > 0, onClick: (c) => cambiarEstado(c) },
        { icono: "list", titulo: "Historial", onClick: (c) => verHistorial(c) },
        { icono: "edit", titulo: "Editar datos", visible: (c) => puedeEditar && c.estado === "cartera" && !c.asientos?.length, onClick: (c) => editar(c.tipo, c) },
      ];
      zona.innerHTML = "";
      renderTabla(zona, { columnas: cols, filas, acciones, totales: true, vacio: pestana === "vencer" ? "No hay cheques por vencer." : "No hay cheques cargados." });
    };

    const cargar = async () => {
      [cheques, terceros, cuentasFin] = await Promise.all([
        ctx.db.listar(ruta),
        ctx.db.listar(ctx.rutaEmpresa("terceros")).catch(() => []),
        ctx.db.listar(ctx.rutaEmpresa("cuentasFinancieras")).catch(() => []),
      ]);
      cheques = cheques.filter((c) => !c.eliminado);
      pintar();
    };

    const opsTerceros = (tipo) => terceros.filter((t) => (tipo === "emitido" ? t.esProveedor : t.esCliente) && t.activo !== false).map((t) => ({ value: t.id, label: t.razonSocial }));
    const opsCuentas = () => cuentasFin.filter((c) => c.activo !== false).map((c) => ({ value: c.id, label: c.nombre }));

    const campos = (tipo, contabilizable) => [
      { nombre: "terceroId", etiqueta: tipo === "emitido" ? "Proveedor (beneficiario)" : "Cliente", tipo: "select", opciones: opsTerceros(tipo), vacio: "—", ancho: 2, ayuda: tipo === "emitido" ? "A quién se entrega el cheque. Se usa su cuenta contable si el cheque se contabiliza." : "Quién entregó el cheque. Si vino de un cobro ya queda cargado." },
      { nombre: "banco", etiqueta: "Banco", tipo: "select", opciones: BANCOS, requerido: true, ayuda: "Banco contra el que está librado el cheque." },
      { nombre: "numero", etiqueta: "N° de cheque", requerido: true, ayuda: "Número impreso en el cheque, sin puntos ni espacios." },
      ...(tipo === "recibido" ? [{ nombre: "librador", etiqueta: "Librador (titular de la cuenta)", ancho: 2, ayuda: "Nombre que figura impreso en el cheque; puede ser distinto del cliente (cheque de terceros)." }] : []),
      { nombre: "cuentaFinancieraId", etiqueta: tipo === "emitido" ? "Cuenta bancaria propia" : "Cuenta donde se depositará", tipo: "select", opciones: opsCuentas(), vacio: "—", ayuda: tipo === "emitido" ? "Cuenta corriente de la empresa de la que sale el cheque; de ahí se debita al cobrarse." : "Opcional: la cuenta donde pensás depositarlo. Se puede elegir al depositar." },
      { nombre: "fechaEmision", etiqueta: "Fecha de emisión", tipo: "date", requerido: true, ayuda: "Fecha en que se libró el cheque." },
      { nombre: "fechaPago", etiqueta: "Fecha de pago", tipo: "date", requerido: true, ayuda: "Fecha desde la que se puede cobrar. En un cheque al día es igual a la emisión." },
      { nombre: "moneda", etiqueta: "Moneda", tipo: "select", opciones: MONEDAS.map((m) => ({ value: m.codigo, label: m.codigo })), defecto: "PYG", ayuda: "Moneda del cheque." },
      { nombre: "monto", etiqueta: "Monto", tipo: "dinero", decimales: 2, requerido: true, ayuda: "Importe escrito en el cheque, en su moneda." },
      { nombre: "cotizacion", etiqueta: "Cotización (si no es Gs.)", tipo: "dinero", decimales: 2, ayuda: "Guaraníes por unidad de moneda extranjera; se usa para valuar el cheque en Gs." },
      { nombre: "diferido", tipo: "checkbox", textoCheck: "Cheque diferido", ayuda: "Marcá si la fecha de pago es posterior a la emisión." },
      ...(contabilizable ? [{ nombre: "contabilizar", tipo: "checkbox", textoCheck: "Contabilizar (generar asiento)", defecto: true, ayuda: tipo === "emitido" ? "Pasa la deuda del proveedor a 'Cheques diferidos a pagar' hasta el débito." : "Lleva el cheque a 'Valores en cartera' contra la cuenta del cliente." }] : []),
      { nombre: "observaciones", etiqueta: "Observaciones", tipo: "textarea", ancho: 2, ayuda: "Notas internas (endosos previos, acuerdos con el cliente, etc.)." },
    ];

    const guardarNuevo = async (tipo, datos, origen = { tipo: "manual", id: "", numero: "" }) => {
      const ter = terceros.find((t) => t.id === datos.terceroId);
      const cheque = {
        ...datos, tipo, estado: "cartera", terceroNombre: ter?.razonSocial || datos.terceroNombre || "", moneda: datos.moneda || "PYG",
        cotizacion: datos.moneda && datos.moneda !== "PYG" ? Number(datos.cotizacion) || 0 : 1, origen,
        diferido: Boolean(datos.diferido) || (datos.fechaPago > datos.fechaEmision),
      };
      if (cheque.moneda !== "PYG" && !(cheque.cotizacion > 0)) throw new Error("Cargá la cotización.");
      validarCheque(cheque);
      if (cheques.some((c) => c.tipo === tipo && c.banco === cheque.banco && String(c.numero) === String(cheque.numero) && c.estado !== "anulado")) throw new Error("Ya hay un cheque de ese banco con ese número.");
      const id = uid();
      const contabilizar = origen.tipo !== "manual" ? cheque.diferido : Boolean(datos.contabilizar);
      delete cheque.contabilizar;
      cheque.contabilizado = contabilizar;
      cheque.historial = conHistorial({ estado: "" }, "cartera", ctx.usuario?.email, origen.numero ? `Desde ${origen.tipo} ${origen.numero}` : "Alta manual");
      const ops = [];
      if (contabilizar) {
        const ctaFondos = origen.tipo !== "manual" ? await ctaFondosDe(ctx, datos.cuentaFinancieraId) : "";
        const ctaTercero = await ctaTerceroDe(ctx, cheque.terceroId, tipo === "emitido" ? "compra" : "venta");
        const a = await opsAsientoAuto(ctx, { fecha: cheque.fechaEmision, concepto: `Cheque ${tipo} ${cheque.banco} N° ${cheque.numero} · ${cheque.terceroNombre}`, origen: { tipo: "cheque", id, numero: cheque.numero }, lineas: lineasCheque("alta", cheque, cuentasDe(ctx), { ctaFondos, ctaTercero }) });
        if (a.id) { ops.push(...a.ops); cheque.asientos = [a.id]; }
      }
      ops.unshift({ ruta, id, nuevo: true, doc: cheque });
      await ctx.db.escribirVarios(ops);
      return id;
    };

    const editar = (tipo, fila = null) => {
      abrirFormulario({
        titulo: fila ? `Editar cheque ${fila.numero}` : tipo === "emitido" ? "Nuevo cheque emitido" : "Nuevo cheque recibido",
        campos: campos(tipo, !fila),
        valores: fila || { fechaEmision: hoyISO(), fechaPago: hoyISO(), moneda: "PYG" },
        ancho: "lg",
        alGuardar: async (datos) => {
          if (fila) {
            const ter = terceros.find((t) => t.id === datos.terceroId);
            const final = { ...datos, terceroNombre: ter?.razonSocial || "", diferido: Boolean(datos.diferido) || datos.fechaPago > datos.fechaEmision };
            validarCheque({ ...fila, ...final });
            await ctx.db.guardar(ruta, final, fila.id);
          } else await guardarNuevo(tipo, datos);
          toast("Cheque guardado.");
          await cargar();
        },
      });
    };

    const cambiarEstado = (c) => {
      const destinos = (TRANSICIONES_CHEQUE[c.tipo]?.[c.estado] || []).map((a) => ({ value: a, label: ESTADOS_CHEQUE[a]?.[c.tipo] || a }));
      const proveedores = terceros.filter((t) => t.esProveedor).map((t) => ({ value: t.id, label: t.razonSocial }));
      abrirFormulario({
        titulo: `Cheque ${c.banco} N° ${c.numero}: cambiar estado`,
        campos: [
          { nombre: "estado", etiqueta: "Nuevo estado", tipo: "select", opciones: destinos, requerido: true, ayuda: c.tipo === "recibido" ? "Depositado: entregado al banco. Cobrado: acreditado. Rechazado: devuelto por el banco. Endosado: entregado a un proveedor. Anulado: devuelto al cliente." : "Debitado: el banco ya lo pagó. Rechazado: el banco no lo pagó. Anulado: no se entregó o se recuperó." },
          { nombre: "fecha", etiqueta: "Fecha", tipo: "date", requerido: true, defecto: hoyISO(), ayuda: "Fecha del depósito, acreditación, rechazo o endoso; es la fecha del asiento." },
          { nombre: "cuentaFinancieraId", etiqueta: "Cuenta bancaria", tipo: "select", opciones: opsCuentas(), vacio: "—", ayuda: "Para depósitos y cobros: la cuenta donde se acredita (recibidos) o de la que se debita (emitidos)." },
          ...(c.tipo === "recibido" ? [{ nombre: "endosadoA", etiqueta: "Endosado a (proveedor)", tipo: "select", opciones: proveedores, vacio: "—", ayuda: "Sólo para endosos: el proveedor al que se entrega el cheque." }] : []),
          { nombre: "nota", etiqueta: "Motivo / nota", tipo: "textarea", ancho: 2, ayuda: "Para rechazos: el motivo del banco (falta de fondos, firma, etc.)." },
        ],
        valores: { fecha: hoyISO(), cuentaFinancieraId: c.cuentaFinancieraId || "" },
        alGuardar: async (d) => {
          if (!transicionPermitida(c.tipo, c.estado, d.estado)) throw new Error("Ese cambio de estado no está permitido.");
          if (d.estado === "endosado" && !d.endosadoA) throw new Error("Elegí el proveedor al que se endosa.");
          if (["depositado", "cobrado"].includes(d.estado) && !(d.cuentaFinancieraId || c.cuentaFinancieraId)) throw new Error("Elegí la cuenta bancaria.");
          const cambios = { estado: d.estado, historial: conHistorial(c, d.estado, ctx.usuario?.email, d.nota || ""), [`fecha_${d.estado}`]: d.fecha };
          if (d.cuentaFinancieraId) cambios.cuentaFinancieraId = d.cuentaFinancieraId;
          if (d.estado === "rechazado") cambios.motivoRechazo = d.nota || "";
          let ctaEndosatario = "";
          if (d.estado === "endosado") {
            const p = terceros.find((t) => t.id === d.endosadoA);
            cambios.endosadoA = p?.razonSocial || "";
            cambios.endosadoAId = d.endosadoA;
            ctaEndosatario = await ctaTerceroDe(ctx, d.endosadoA, "compra");
          }
          const ops = [];
          const evento = d.estado === "depositado" || (d.estado === "cartera") ? "" : d.estado;
          if (c.contabilizado && evento) {
            const ctaFondos = await ctaFondosDe(ctx, cambios.cuentaFinancieraId || c.cuentaFinancieraId);
            const ctaTercero = await ctaTerceroDe(ctx, c.terceroId, c.tipo === "emitido" ? "compra" : "venta");
            const a = await opsAsientoAuto(ctx, { fecha: d.fecha, concepto: `Cheque ${c.banco} N° ${c.numero}: ${ESTADOS_CHEQUE[d.estado]?.[c.tipo] || d.estado}`, origen: { tipo: "cheque", id: c.id, numero: c.numero }, lineas: lineasCheque(evento, c, cuentasDe(ctx), { ctaFondos, ctaTercero, ctaEndosatario }) });
            if (a.id) { ops.push(...a.ops); cambios.asientos = [...(c.asientos || []), a.id]; }
          }
          // Re-presentar un cheque rechazado contabilizado: vuelve a cartera con su asiento de alta.
          if (c.contabilizado && d.estado === "cartera" && c.estado === "rechazado") {
            const ctaTercero = await ctaTerceroDe(ctx, c.terceroId, c.tipo === "emitido" ? "compra" : "venta");
            const a = await opsAsientoAuto(ctx, { fecha: d.fecha, concepto: `Cheque ${c.banco} N° ${c.numero}: vuelve a cartera`, origen: { tipo: "cheque", id: c.id, numero: c.numero }, lineas: lineasCheque("alta", { ...c, origen: { tipo: "manual" } }, cuentasDe(ctx), { ctaTercero }) });
            if (a.id) { ops.push(...a.ops); cambios.asientos = [...(c.asientos || []), a.id]; }
          }
          // Rechazo: la factura que había cancelado el pago/cobro vuelve a tener saldo (mismo lote).
          // Re-presentación: se revierte lo que se había reabierto.
          if (d.estado === "rechazado" || (d.estado === "cartera" && c.estado === "rechazado" && c.saldoReabierto?.length)) {
            const { opsSaldoPorCheque } = await import("../erp/tesoreria.js");
            const r = await opsSaldoPorCheque(ctx, c, d.estado === "rechazado" ? 1 : -1);
            ops.push(...r.ops);
            cambios.saldoReabierto = r.detalle;
          }
          ops.unshift({ ruta, id: c.id, doc: cambios });
          await ctx.db.escribirVarios(ops);
          if (d.estado === "rechazado" && cambios.saldoReabierto?.length) toast(`Se reabrió el saldo de ${cambios.saldoReabierto.map((x) => x.numero).join(", ")}.`, "aviso", 7000);
          toast(`Cheque ${ESTADOS_CHEQUE[d.estado]?.[c.tipo]?.toLowerCase() || d.estado}.`);
          await cargar();
        },
      });
    };

    const verHistorial = (c) => {
      abrirModal({
        titulo: `Historial del cheque ${c.banco} N° ${c.numero}`,
        ancho: "md",
        contenido: `<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Fecha</th><th>De</th><th>A</th><th>Usuario</th><th>Nota</th></tr></thead><tbody>${(c.historial || []).map((h) => `<tr><td>${esc(new Date(h.fecha).toLocaleString("es-PY"))}</td><td>${esc(ESTADOS_CHEQUE[h.de]?.[c.tipo] || h.de || "—")}</td><td>${esc(ESTADOS_CHEQUE[h.a]?.[c.tipo] || h.a)}</td><td>${esc(h.usuario)}</td><td>${esc(h.nota || "")}</td></tr>`).join("") || '<tr><td colspan="5" class="vacio">Sin historial.</td></tr>'}</tbody></table></div>${c.asientos?.length ? `<p class="ayuda">${c.asientos.length} asiento(s) automático(s) generado(s).</p>` : ""}`,
        acciones: [{ texto: "Cerrar" }],
      });
    };

    // Cobros y pagos confirmados con medio "cheque" que todavía no están en la cartera.
    const desdeMovimientos = async () => {
      const [cobros, pagos] = await Promise.all([
        ctx.db.listar(ctx.rutaEmpresa("cobros")).catch(() => []),
        ctx.db.listar(ctx.rutaEmpresa("pagos")).catch(() => []),
      ]);
      const ya = new Set(cheques.map((c) => c.origen?.id).filter(Boolean));
      const pendientes = [...cobros.map((m) => ({ ...m, _tipo: "cobro" })), ...pagos.map((m) => ({ ...m, _tipo: "pago" }))]
        .filter((m) => m.estado === "emitido" && m.medio === "cheque" && !ya.has(m.id))
        .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
      if (!pendientes.length) return toast("No hay cobros ni pagos con cheque pendientes de registrar.", "info");
      const cuerpo = document.createElement("div");
      cuerpo.innerHTML = `<p class="ayuda">Elegí un cobro o pago confirmado con medio "Cheque" para completar los datos del cheque. Si es diferido se reclasifica contablemente (de Bancos a Valores en cartera o a Cheques diferidos a pagar).</p><div data-t></div>`;
      const modal = abrirModal({ titulo: "Registrar cheques desde cobros y pagos", ancho: "lg", contenido: cuerpo, acciones: [{ texto: "Cerrar" }] });
      renderTabla(cuerpo.querySelector("[data-t]"), {
        columnas: [
          { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
          { titulo: "Tipo", campo: "_tipo", formato: (v) => insignia(v === "cobro" ? "Cobro" : "Pago", v === "cobro" ? "info" : "acento") },
          { titulo: "N°", campo: "numero", clase: "mono" },
          { titulo: "Tercero", campo: "terceroNombre" },
          { titulo: "Referencia", campo: "referencia", clase: "mono" },
          { titulo: "Neto", valor: (m) => Number(m.totales?.neto) || 0, alinear: "der", formato: (v, m) => `${m?.moneda && m.moneda !== "PYG" ? esc(m.moneda) + " " : ""}${fmtNum(v, m?.moneda && m.moneda !== "PYG" ? 2 : 0)}` },
        ],
        filas: pendientes,
        acciones: [{ icono: "plus", titulo: "Registrar cheque", onClick: (m) => {
          modal.cerrar();
          const tipo = m._tipo === "cobro" ? "recibido" : "emitido";
          abrirFormulario({
            titulo: `Cheque del ${m._tipo} ${m.numero}`,
            campos: campos(tipo, false),
            valores: { terceroId: m.terceroId, numero: m.referencia || "", fechaEmision: m.fecha, fechaPago: m.fecha, moneda: m.moneda || "PYG", monto: Number(m.totales?.neto) || 0, cotizacion: m.cotizacion || 1, cuentaFinancieraId: m.cuentaFinancieraId || "" },
            ancho: "lg",
            alGuardar: async (datos) => {
              await guardarNuevo(tipo, { ...datos, terceroNombre: m.terceroNombre, cuentaFinancieraId: datos.cuentaFinancieraId || m.cuentaFinancieraId }, { tipo: m._tipo, id: m.id, numero: m.numero });
              toast("Cheque registrado en la cartera.");
              await cargar();
            },
          });
        } }],
      });
    };

    contenedor.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => { pestana = t.dataset.tab; sessionStorage.setItem("p02:cheques", pestana); pintar(); }));
    contenedor.querySelector('[data-accion="nuevo-recibido"]')?.addEventListener("click", () => editar("recibido"));
    contenedor.querySelector('[data-accion="nuevo-emitido"]')?.addEventListener("click", () => editar("emitido"));
    contenedor.querySelector('[data-accion="desde-mov"]')?.addEventListener("click", () => desdeMovimientos().catch((e) => toast(traducirError(e), "error")));
    contenedor.querySelector('[data-accion="csv"]')?.addEventListener("click", () => {
      const filas = cheques.map((c) => ({ ...c, estadoTexto: etiquetaEstado(c), montoGs: montoGs(c) }));
      descargarCSV(`cheques_${hoyISO()}.csv`, toCSV(filas, [
        { campo: "tipo", titulo: "Tipo" }, { campo: "banco", titulo: "Banco" }, { campo: "numero", titulo: "Número" }, { campo: "terceroNombre", titulo: "Tercero" }, { campo: "librador", titulo: "Librador" },
        { campo: "fechaEmision", titulo: "Emisión" }, { campo: "fechaPago", titulo: "Pago" }, { campo: "moneda", titulo: "Moneda" }, { campo: "monto", titulo: "Monto" }, { campo: "montoGs", titulo: "Monto Gs" }, { campo: "estadoTexto", titulo: "Estado" },
      ]));
    });
    cargar().catch((e) => { zona.innerHTML = estadoVacio("No se pudo cargar", traducirError(e)); });
  },
};
