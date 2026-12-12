// Liquidación mensual de IVA (resumen con la lógica del Formulario 120) y cierre del periodo.
import { encabezado, boton, renderTabla, kpis, toast, cargando, estadoVacio, insignia, confirmar, abrirFormulario } from "../ui.js";
import { esc, fmtNum, fmtGs, fmtPeriodo, sumarMeses, toCSV, descargarCSV, redondear } from "../utils.js";
import { traducirError } from "../auth.js";
import { libroIVA } from "../erp/fiscal.js";
import { liquidacionIVA, filasLiquidacion, lineasCierreIVA } from "../erp/iva120.js";
import { cuentasDe, opsAsientoAuto } from "../erp/pymeOps.js";

const ultimoDia = (p) => { const [y, m] = p.split("-").map(Number); return `${p}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`; };
const gs = (m, d) => redondear((Number(m) || 0) * (d.moneda && d.moneda !== "PYG" ? Number(d.cotizacion) || 1 : 1), 0);

export default {
  async render(contenedor, ctx) {
    const periodo = ctx.periodo;
    const ruta = ctx.rutaEmpresa("liquidacionesIva");
    const puedeCerrar = ctx.puede("fiscal.crear");
    contenedor.innerHTML = `
      ${encabezado("Liquidación de IVA (Form. 120)", `Periodo <strong>${esc(fmtPeriodo(periodo))}</strong>. Resumen de débito y crédito fiscal a partir del libro IVA, con retenciones recibidas y saldo a favor del periodo anterior. Es una guía: el formulario oficial se presenta en Marangatu.`,
        `${boton("Exportar CSV", { icono: "download", accion: "csv" })}${puedeCerrar ? boton("Ajustar créditos", { icono: "edit", accion: "ajustar" }) + boton("Cerrar periodo", { icono: "check", clase: "btn-primario", accion: "cerrar" }) : ""}`)}
      <div data-kpis></div>
      <div class="card" data-zona>${cargando()}</div>`;
    const zona = contenedor.querySelector("[data-zona]");
    let r = null;
    let cerrada = null;
    let ajustes = { otrosCreditos: 0, saldoFavorAnterior: null };

    const calcular = async () => {
      const [ventas, compras, cobros, liqs] = await Promise.all([
        ctx.moduloActivo("ventas") ? libroIVA(ctx, "venta", periodo) : [],
        ctx.moduloActivo("compras") ? libroIVA(ctx, "compra", periodo) : [],
        ctx.moduloActivo("tesoreria") ? ctx.db.listar(ctx.rutaEmpresa("cobros")).catch(() => []) : [],
        ctx.db.listar(ruta).catch(() => []),
      ]);
      cerrada = liqs.find((l) => l.id === periodo && l.estado === "cerrada") || null;
      const anterior = liqs.find((l) => l.id === sumarMeses(periodo, -1) && l.estado === "cerrada");
      const retenciones = cobros.filter((c) => c.estado === "emitido" && c.periodo === periodo).reduce((s, c) => s + gs(c.totales?.retIva, c), 0);
      const saldoAnt = ajustes.saldoFavorAnterior ?? (anterior ? Number(anterior.saldoFavorSiguiente) || 0 : 0);
      r = cerrada ? cerrada.resultado : liquidacionIVA({ ventas, compras, retencionesRecibidas: retenciones, saldoFavorAnterior: saldoAnt, otrosCreditos: ajustes.otrosCreditos });
      return { anterior };
    };

    const pintar = async () => {
      zona.innerHTML = cargando();
      const { anterior } = await calcular();
      contenedor.querySelector("[data-kpis]").innerHTML = kpis([
        { titulo: "Débito fiscal", valor: fmtGs(r.debitoTotal), icono: "up" },
        { titulo: "Créditos totales", valor: fmtGs(r.creditoTotal), icono: "down" },
        { titulo: r.aPagar ? "Impuesto a pagar" : "Saldo a favor", valor: fmtGs(r.aPagar || r.saldoFavorSiguiente), icono: "shield", tono: r.aPagar ? "aviso" : "ok" },
        { titulo: "Estado del periodo", valor: cerrada ? "Cerrado" : "Abierto", icono: "book", tono: cerrada ? "ok" : "info", detalle: cerrada ? `por ${esc(cerrada.cerradoPor || "")}` : anterior ? `anterior cerrado: saldo a favor ${fmtNum(anterior.saldoFavorSiguiente || 0)}` : "periodo anterior sin cerrar" },
      ]);
      zona.innerHTML = "";
      renderTabla(zona, {
        columnas: [
          { titulo: "Rubro", campo: "rubro", clase: "mono" },
          { titulo: "Concepto", campo: "descripcion", formato: (v, f) => (f?.total ? `<strong>${esc(v)}</strong>` : esc(v)) },
          { titulo: "Importe (Gs.)", campo: "importe", alinear: "der", formato: (v, f) => (f?.total ? `<strong>${fmtNum(v)}</strong>` : fmtNum(v)) },
        ],
        filas: filasLiquidacion(r),
        buscar: false,
      });
      const btnCerrar = contenedor.querySelector('[data-accion="cerrar"]');
      if (btnCerrar) btnCerrar.disabled = Boolean(cerrada);
      const btnAj = contenedor.querySelector('[data-accion="ajustar"]');
      if (btnAj) btnAj.disabled = Boolean(cerrada);
    };

    contenedor.querySelector('[data-accion="ajustar"]')?.addEventListener("click", () => {
      abrirFormulario({
        titulo: "Ajustar créditos del periodo",
        campos: [
          { nombre: "saldoFavorAnterior", etiqueta: "Saldo a favor del periodo anterior", tipo: "dinero", ayuda: "Se toma automáticamente del periodo anterior cerrado. Cambialo sólo si venís de otro sistema o la DNIT reconoció otro saldo." },
          { nombre: "otrosCreditos", etiqueta: "Otros créditos", tipo: "dinero", ayuda: "Créditos que no salen del libro IVA (p. ej. retenciones informadas por tarjetas o percepciones). Dejalo en cero si no corresponde." },
        ],
        valores: { saldoFavorAnterior: r?.saldoFavorAnterior || 0, otrosCreditos: r?.otrosCreditos || 0 },
        alGuardar: async (d) => { ajustes = { saldoFavorAnterior: Number(d.saldoFavorAnterior) || 0, otrosCreditos: Number(d.otrosCreditos) || 0 }; await pintar(); },
      });
    });

    contenedor.querySelector('[data-accion="cerrar"]')?.addEventListener("click", async () => {
      if (cerrada) return;
      const ok = await confirmar(`¿Cerrar el IVA de ${fmtPeriodo(periodo)}? Se guarda el resultado (${r.aPagar ? `a pagar ${fmtGs(r.aPagar)}` : `saldo a favor ${fmtGs(r.saldoFavorSiguiente)}`}), pasa al periodo siguiente y, si la empresa usa asientos automáticos, se genera el asiento de cierre de IVA.`, { textoOk: "Cerrar periodo" });
      if (!ok) return;
      try {
        const a = await opsAsientoAuto(ctx, { fecha: ultimoDia(periodo), concepto: `Liquidación de IVA ${fmtPeriodo(periodo)}`, origen: { tipo: "liquidacionIva", id: periodo, numero: periodo }, lineas: lineasCierreIVA(r, cuentasDe(ctx)) });
        await ctx.db.escribirVarios([{ ruta, id: periodo, nuevo: true, doc: { periodo, estado: "cerrada", resultado: r, aPagar: r.aPagar, saldoFavorSiguiente: r.saldoFavorSiguiente, cerradoEn: new Date().toISOString(), cerradoPor: ctx.usuario?.email || "", asientoId: a.id || "" } }, ...a.ops]);
        toast("Periodo de IVA cerrado.");
        await pintar();
      } catch (e) {
        toast(traducirError(e), "error", 7000);
      }
    });

    contenedor.querySelector('[data-accion="csv"]').addEventListener("click", () => {
      if (!r) return;
      descargarCSV(`liquidacion_iva_${periodo}.csv`, toCSV(filasLiquidacion(r), [{ campo: "rubro", titulo: "Rubro" }, { campo: "descripcion", titulo: "Concepto" }, { campo: "importe", titulo: "Importe Gs" }]));
    });

    pintar().catch((e) => { zona.innerHTML = estadoVacio("No se pudo calcular", traducirError(e)); });
  },
};
