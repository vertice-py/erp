// Caja chica / fondo fijo: fondos, rendiciones de gastos y reposición con asiento automático.
import { encabezado, boton, renderTabla, kpis, toast, cargando, estadoVacio, abrirFormulario, abrirModal, insignia, confirmar, icon, opciones } from "../ui.js";
import { esc, fmtNum, fmtGs, fmtFecha, hoyISO, uid, parseNum } from "../utils.js";
import { traducirError } from "../auth.js";
import { totalesRendicion, disponible, validarRendicion, lineasReposicion } from "../erp/cajaChica.js";
import { cuentasDe, ctaFondosDe, opsAsientoAuto } from "../erp/pymeOps.js";

const ESTADOS = { borrador: ["Borrador", "neutro"], rendida: ["Rendida", "aviso"], repuesta: ["Repuesta", "ok"], anulada: ["Anulada", "peligro"] };

export default {
  async render(contenedor, ctx) {
    const rutaCajas = ctx.rutaEmpresa("cajasChicas");
    const rutaRend = ctx.rutaEmpresa("rendicionesCaja");
    const puedeCrear = ctx.puede("tesoreria.crear");
    const puedeAprobar = ctx.puede("tesoreria.aprobar") || ctx.puede("tesoreria.editar");
    contenedor.innerHTML = `
      ${encabezado("Caja chica", "Fondos fijos para gastos menores. Cada responsable rinde sus comprobantes; al reponer se registra el gasto (y el IVA crédito si hay factura) y se repone lo gastado desde el banco.",
        puedeCrear ? boton("Nuevo fondo", { icono: "plus", accion: "fondo" }) + boton("Nueva rendición", { icono: "plus", clase: "btn-primario", accion: "rendicion" }) : "")}
      <div data-kpis></div>
      <div class="card" data-fondos>${cargando()}</div>
      <h3 class="titulo-seccion">Rendiciones</h3>
      <div class="card" data-rend>${cargando()}</div>`;
    let cajas = [], rendiciones = [], cuentasFin = [], cuentasCont = [];

    const opsCuentas = () => cuentasFin.filter((c) => c.activo !== false).map((c) => ({ value: c.id, label: c.nombre }));
    const opsGasto = () => cuentasCont.filter((c) => c.asentable !== false && String(c.cuenta).startsWith("5")).map((c) => ({ value: c.cuenta, label: `${c.cuenta} · ${c.descripcion}` }));

    const pintar = () => {
      const activas = cajas.filter((c) => c.activo !== false);
      contenedor.querySelector("[data-kpis]").innerHTML = kpis([
        { titulo: "Fondos activos", valor: String(activas.length), icono: "wallet" },
        { titulo: "Monto total de fondos", valor: fmtGs(activas.reduce((s, c) => s + (Number(c.montoFondo) || 0), 0)), icono: "dollar", tono: "info" },
        { titulo: "Pendiente de reponer", valor: fmtGs(rendiciones.filter((r) => r.estado === "rendida").reduce((s, r) => s + (Number(r.total) || 0), 0)), icono: "refresh", tono: "aviso" },
      ]);
      const zf = contenedor.querySelector("[data-fondos]");
      zf.innerHTML = "";
      renderTabla(zf, {
        columnas: [
          { titulo: "Fondo", campo: "nombre", formato: (v) => `<strong>${esc(v)}</strong>` },
          { titulo: "Responsable", campo: "responsable" },
          { titulo: "Monto del fondo", campo: "montoFondo", alinear: "der", formato: (v) => fmtNum(v) },
          { titulo: "Disponible", valor: (c) => disponible(c, rendiciones), alinear: "der", formato: (v, c) => (c && v < (Number(c.montoFondo) || 0) * 0.2 ? `<strong>${fmtNum(v)}</strong> ${insignia("reponer", "aviso")}` : fmtNum(v)) },
          { titulo: "Estado", valor: (c) => (c.activo === false ? "Cerrado" : "Activo"), formato: (v) => insignia(v, v === "Activo" ? "ok" : "neutro") },
        ],
        filas: cajas,
        buscar: false,
        acciones: puedeCrear ? [{ icono: "edit", titulo: "Editar", visible: (c) => c.activo !== false, onClick: (c) => editarFondo(c) }] : [],
        vacio: "No hay fondos de caja chica. Creá uno con «Nuevo fondo».",
      });
      const zr = contenedor.querySelector("[data-rend]");
      zr.innerHTML = "";
      renderTabla(zr, {
        columnas: [
          { titulo: "Fecha", campo: "fecha", formato: fmtFecha },
          { titulo: "N°", campo: "numero", clase: "mono" },
          { titulo: "Fondo", valor: (r) => cajas.find((c) => c.id === r.cajaId)?.nombre || "" },
          { titulo: "Comprobantes", valor: (r) => (r.comprobantes || []).length, alinear: "der" },
          { titulo: "Total", campo: "total", alinear: "der", total: true, formato: (v) => fmtNum(v) },
          { titulo: "Estado", campo: "estado", formato: (v) => insignia(...(ESTADOS[v] || [v, "neutro"])) },
        ],
        filas: [...rendiciones].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))),
        totales: true,
        acciones: [
          { icono: "edit", titulo: "Editar", visible: (r) => puedeCrear && r.estado === "borrador", onClick: (r) => editarRendicion(r) },
          { icono: "send", titulo: "Rendir", visible: (r) => puedeCrear && r.estado === "borrador", onClick: (r) => cambiar(r, "rendida") },
          { icono: "check", titulo: "Reponer fondo", visible: (r) => puedeAprobar && r.estado === "rendida", onClick: (r) => reponer(r) },
          { icono: "ban", titulo: "Anular", peligro: true, visible: (r) => puedeCrear && ["borrador", "rendida"].includes(r.estado), onClick: (r) => cambiar(r, "anulada") },
          { icono: "eye", titulo: "Ver", onClick: (r) => ver(r) },
        ],
        vacio: "No hay rendiciones.",
      });
    };

    const cargar = async () => {
      [cajas, rendiciones, cuentasFin, cuentasCont] = await Promise.all([
        ctx.db.listar(rutaCajas),
        ctx.db.listar(rutaRend),
        ctx.db.listar(ctx.rutaEmpresa("cuentasFinancieras")).catch(() => []),
        ctx.db.listar(ctx.rutaEmpresa("cuentas")).catch(() => []),
      ]);
      cajas = cajas.filter((c) => !c.eliminado);
      rendiciones = rendiciones.filter((r) => !r.eliminado);
      pintar();
    };

    const editarFondo = (fila = null) => {
      abrirFormulario({
        titulo: fila ? `Editar fondo ${fila.nombre}` : "Nuevo fondo de caja chica",
        campos: [
          { nombre: "nombre", etiqueta: "Nombre del fondo", requerido: true, ancho: 2, ayuda: "Ej.: Caja chica administración, Fondo fijo sucursal Luque." },
          { nombre: "responsable", etiqueta: "Responsable", requerido: true, ayuda: "Persona que custodia el efectivo y rinde los gastos." },
          { nombre: "montoFondo", etiqueta: "Monto del fondo", tipo: "dinero", requerido: true, soloLectura: Boolean(fila), validar: (v) => (Number(v) > 0 ? "" : "Debe ser mayor a cero."), ayuda: fila ? "Para cambiar el monto, cerrá el fondo y creá otro." : "Importe fijo que se entrega al responsable." },
          { nombre: "cuentaFinancieraId", etiqueta: "Cuenta bancaria de reposición", tipo: "select", opciones: opsCuentas(), vacio: "—", requerido: true, ayuda: "Desde dónde se entrega y se repone el efectivo." },
          { nombre: "cuentaContable", etiqueta: "Cuenta contable del fondo", ayuda: `Vacío: ${cuentasDe(ctx).fondoFijo} (Configuración). Usá una subcuenta de Caja si llevás el fondo por separado.` },
          ...(!fila ? [{ nombre: "constituir", tipo: "checkbox", textoCheck: "Registrar la entrega del fondo (asiento Fondo fijo / Banco)", defecto: true, ayuda: "Desmarcalo si el fondo ya existía antes de usar el sistema." }] : []),
          ...(fila ? [{ nombre: "activo", tipo: "checkbox", textoCheck: "Fondo activo", defecto: true, ayuda: "Desmarcar cierra el fondo (no genera asiento de devolución)." }] : []),
        ],
        valores: fila || { constituir: true },
        alGuardar: async (d) => {
          if (fila) {
            const { constituir, ...resto } = d;
            await ctx.db.guardar(rutaCajas, resto, fila.id);
          } else {
            const id = uid();
            const { constituir, ...doc } = d;
            const ops = [{ ruta: rutaCajas, id, nuevo: true, doc: { ...doc, activo: true, fechaAlta: hoyISO() } }];
            if (constituir) {
              const c = cuentasDe(ctx);
              const ctaBanco = await ctaFondosDe(ctx, d.cuentaFinancieraId);
              const m = Number(d.montoFondo) || 0;
              const a = await opsAsientoAuto(ctx, { fecha: hoyISO(), concepto: `Constitución de caja chica ${d.nombre}`, origen: { tipo: "cajaChica", id, numero: d.nombre }, lineas: [{ cuenta: d.cuentaContable || c.fondoFijo, debe: m, haber: 0, descripcion: "Fondo fijo" }, { cuenta: ctaBanco, debe: 0, haber: m, descripcion: "Entrega del fondo" }] });
              ops.push(...a.ops);
            }
            await ctx.db.escribirVarios(ops);
          }
          toast("Fondo guardado.");
          await cargar();
        },
      });
    };

    // Editor de rendición: tabla de comprobantes con filas agregables.
    const editarRendicion = (fila = null) => {
      const activas = cajas.filter((c) => c.activo !== false);
      if (!activas.length) return toast("Primero creá un fondo de caja chica.", "aviso");
      let comps = (fila?.comprobantes || []).map((c) => ({ ...c }));
      if (!comps.length) comps.push({ id: uid(), fecha: hoyISO(), tipo: "factura", numero: "", proveedor: "", ruc: "", concepto: "", cuentaGasto: "", tasa: 10, monto: 0 });
      const cuerpo = document.createElement("div");
      const gastos = opsGasto();
      const pintarCuerpo = () => {
        const t = totalesRendicion(comps);
        cuerpo.innerHTML = `
          <div class="form-grid">
            <div class="campo"><label>Fondo <span class="req">*</span></label><select data-caja>${opciones(activas.map((c) => ({ value: c.id, label: `${c.nombre} (disp. ${fmtNum(disponible(c, rendiciones.filter((r) => r.id !== fila?.id)))})` })), fila?.cajaId || activas[0].id)}</select><small class="ayuda">Fondo del que salió el dinero.</small></div>
            <div class="campo"><label>Fecha <span class="req">*</span></label><input type="date" data-fecha value="${esc(fila?.fecha || hoyISO())}"><small class="ayuda">Fecha de la rendición (la del asiento al reponer puede ser otra).</small></div>
            <div class="campo span-2"><label>Observaciones</label><input data-obs value="${esc(fila?.observaciones || "")}"><small class="ayuda">Notas para quien aprueba la reposición.</small></div>
          </div>
          <div class="tabla-scroll"><table class="tabla"><thead><tr><th>Fecha</th><th>Tipo</th><th>N° comprobante</th><th>Proveedor</th><th>RUC</th><th>Concepto</th><th>Cuenta de gasto</th><th>IVA</th><th class="der">Monto (IVA incl.)</th><th></th></tr></thead>
          <tbody>${comps.map((c, i) => `<tr data-i="${i}">
            <td><input type="date" data-k="fecha" value="${esc(c.fecha || "")}" title="Fecha del comprobante"></td>
            <td><select data-k="tipo" title="Factura (con timbrado) o recibo/ticket sin crédito fiscal">${opciones([{ value: "factura", label: "Factura" }, { value: "recibo", label: "Recibo / ticket" }], c.tipo)}</select></td>
            <td><input data-k="numero" value="${esc(c.numero || "")}" placeholder="001-001-0000123" title="Número del comprobante"></td>
            <td><input data-k="proveedor" value="${esc(c.proveedor || "")}" title="Quién emitió el comprobante"></td>
            <td><input data-k="ruc" value="${esc(c.ruc || "")}" style="width:7em" title="RUC del proveedor con DV"></td>
            <td><input data-k="concepto" value="${esc(c.concepto || "")}" placeholder="Ej.: taxi al banco" title="Qué se pagó"></td>
            <td><select data-k="cuentaGasto" title="Cuenta contable del gasto; vacío usa la de configuración">${opciones(gastos, c.cuentaGasto, { vacio: "Gastos varios" })}</select></td>
            <td><select data-k="tasa" title="Tasa de IVA incluida en el monto (sólo facturas)">${opciones([{ value: 10, label: "10%" }, { value: 5, label: "5%" }, { value: 0, label: "Exenta" }], c.tasa)}</select></td>
            <td><input data-k="monto" class="input-dinero der" value="${c.monto ? fmtNum(c.monto) : ""}" style="width:8em" title="Importe pagado, IVA incluido"></td>
            <td><button class="btn-icon peligro" data-quitar="${i}" title="Quitar">${icon("trash")}</button></td></tr>`).join("")}</tbody>
          <tfoot><tr><td colspan="8">Total · IVA 10% ${fmtNum(t.iva10)} · IVA 5% ${fmtNum(t.iva5)}</td><td class="der num"><strong>${fmtNum(t.total)}</strong></td><td></td></tr></tfoot></table></div>
          <button class="btn btn-secundario" data-agregar>${icon("plus")}<span>Agregar comprobante</span></button>`;
        cuerpo.querySelectorAll("tr[data-i]").forEach((tr) => {
          const i = Number(tr.dataset.i);
          tr.querySelectorAll("[data-k]").forEach((inp) => inp.addEventListener("change", () => {
            const k = inp.dataset.k;
            comps[i][k] = k === "monto" ? parseNum(inp.value) : k === "tasa" ? Number(inp.value) : inp.value;
            if (k === "tipo" && inp.value === "recibo") comps[i].tasa = 0;
            if (["monto", "tasa", "tipo"].includes(k)) { leerCabecera(); pintarCuerpo(); }
          }));
        });
        cuerpo.querySelectorAll("[data-quitar]").forEach((b) => b.addEventListener("click", () => { leerCabecera(); comps.splice(Number(b.dataset.quitar), 1); pintarCuerpo(); }));
        cuerpo.querySelector("[data-agregar]").addEventListener("click", () => { leerCabecera(); comps.push({ id: uid(), fecha: hoyISO(), tipo: "factura", tasa: 10, monto: 0 }); pintarCuerpo(); });
      };
      let cab = { cajaId: fila?.cajaId || activas[0].id, fecha: fila?.fecha || hoyISO(), observaciones: fila?.observaciones || "" };
      const leerCabecera = () => {
        const q = (s) => cuerpo.querySelector(s);
        if (q("[data-caja]")) cab = { cajaId: q("[data-caja]").value, fecha: q("[data-fecha]").value, observaciones: q("[data-obs]").value.trim() };
        fila = fila ? { ...fila, ...cab } : null;
      };
      pintarCuerpo();
      abrirModal({
        titulo: fila ? `Rendición ${fila.numero || ""}` : "Nueva rendición de caja chica",
        ancho: "xl",
        contenido: cuerpo,
        acciones: [
          { texto: "Cancelar" },
          { texto: "Guardar borrador", clase: "btn-primario", icono: "check", onClick: async () => {
            leerCabecera();
            const caja = cajas.find((c) => c.id === cab.cajaId);
            const rend = { ...(fila || {}), ...cab, comprobantes: comps.filter((c) => c.concepto || c.monto) };
            const t = validarRendicion(caja, rend, rendiciones);
            const doc = { ...cab, comprobantes: t.comprobantes, total: t.total, iva10: t.iva10, iva5: t.iva5, base: t.base, estado: "borrador", periodo: String(cab.fecha).slice(0, 7) };
            if (fila?.id) await ctx.db.guardar(rutaRend, doc, fila.id);
            else {
              const n = await ctx.db.siguienteNumero(ctx.rutaEmpresa("contadores"), "rendicionCaja", 1);
              await ctx.db.guardar(rutaRend, { ...doc, numero: `CCH-${String(n).padStart(5, "0")}` });
            }
            toast("Rendición guardada.");
            await cargar();
          } },
        ],
      });
    };

    const cambiar = async (r, estado) => {
      const txt = estado === "rendida" ? `¿Enviar la rendición ${r.numero} para reposición?` : `¿Anular la rendición ${r.numero}? Los gastos dejan de descontar del fondo.`;
      if (!(await confirmar(txt, { textoOk: estado === "rendida" ? "Rendir" : "Anular", peligro: estado === "anulada" }))) return;
      try {
        await ctx.db.guardar(rutaRend, { estado, [`${estado}En`]: new Date().toISOString(), [`${estado}Por`]: ctx.usuario?.email || "" }, r.id);
        toast(estado === "rendida" ? "Rendición enviada." : "Rendición anulada.");
        await cargar();
      } catch (e) { toast(traducirError(e), "error"); }
    };

    const reponer = (r) => {
      const caja = cajas.find((c) => c.id === r.cajaId);
      abrirFormulario({
        titulo: `Reponer ${caja?.nombre || "fondo"} · ${r.numero}`,
        campos: [
          { nombre: "fecha", etiqueta: "Fecha de reposición", tipo: "date", requerido: true, ayuda: "Fecha en que sale el dinero del banco; es la fecha del asiento." },
          { nombre: "cuentaFinancieraId", etiqueta: "Cuenta de la que se repone", tipo: "select", opciones: opsCuentas(), requerido: true, ayuda: "Banco o caja desde donde se entrega el efectivo al responsable." },
          { nombre: "referencia", etiqueta: "Referencia", ayuda: "N° de cheque o de transferencia de la reposición." },
        ],
        valores: { fecha: hoyISO(), cuentaFinancieraId: caja?.cuentaFinancieraId || "" },
        alGuardar: async (d) => {
          const ctaBanco = await ctaFondosDe(ctx, d.cuentaFinancieraId);
          const a = await opsAsientoAuto(ctx, { fecha: d.fecha, concepto: `Reposición caja chica ${caja?.nombre || ""} · ${r.numero}`, origen: { tipo: "rendicionCaja", id: r.id, numero: r.numero }, lineas: lineasReposicion(r, cuentasDe(ctx), ctaBanco) });
          await ctx.db.escribirVarios([{ ruta: rutaRend, id: r.id, doc: { estado: "repuesta", repuestaEn: d.fecha, repuestaPor: ctx.usuario?.email || "", cuentaFinancieraId: d.cuentaFinancieraId, referencia: d.referencia || "", asientoId: a.id || "" } }, ...a.ops]);
          toast(`Fondo repuesto (${fmtGs(r.total)}).`);
          await cargar();
        },
      });
    };

    const ver = (r) => {
      abrirModal({
        titulo: `Rendición ${r.numero} · ${ESTADOS[r.estado]?.[0] || r.estado}`,
        ancho: "lg",
        contenido: `<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Fecha</th><th>Comprobante</th><th>Proveedor</th><th>Concepto</th><th class="der">IVA</th><th class="der">Monto</th></tr></thead><tbody>${(r.comprobantes || []).map((c) => `<tr><td>${fmtFecha(c.fecha)}</td><td>${esc(c.tipo === "factura" ? "Factura" : "Recibo")} <span class="mono">${esc(c.numero || "")}</span></td><td>${esc(c.proveedor || "")}${c.ruc ? `<br><small class="mono">${esc(c.ruc)}</small>` : ""}</td><td>${esc(c.concepto || "")}</td><td class="der num">${fmtNum(c.iva || 0)}</td><td class="der num">${fmtNum(c.monto)}</td></tr>`).join("")}</tbody><tfoot><tr><td colspan="5">Total</td><td class="der num"><strong>${fmtNum(r.total)}</strong></td></tr></tfoot></table></div>${r.observaciones ? `<p class="ayuda">${esc(r.observaciones)}</p>` : ""}`,
        acciones: [{ texto: "Cerrar" }],
      });
    };

    contenedor.querySelector('[data-accion="fondo"]')?.addEventListener("click", () => editarFondo());
    contenedor.querySelector('[data-accion="rendicion"]')?.addEventListener("click", () => editarRendicion());
    cargar().catch((e) => { contenedor.querySelector("[data-fondos]").innerHTML = estadoVacio("No se pudo cargar", traducirError(e)); contenedor.querySelector("[data-rend]").innerHTML = ""; });
  },
};
