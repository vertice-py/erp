// Planilla de aportes IPS (REI) generada desde una liquidación de sueldos confirmada.
import { encabezado, boton, renderTabla, toast, cargando, estadoVacio, abrirFormulario, abrirModal, insignia } from "../ui.js";
import { esc, fmtNum, fmtPeriodo, descargar } from "../utils.js";
import { CAMPOS_IPS_REI } from "../config.js";
import { traducirError } from "../auth.js";
import { parametrosREI, textoREI, nombreArchivoREI, validarREI } from "../erp/ipsRei.js";

export default {
  async render(contenedor, ctx) {
    const puedeConfig = ctx.puede("sistema.configurar");
    const exporta = ctx.puede("rrhh.ver");
    contenedor.innerHTML = `
      ${encabezado("Planilla IPS (REI)", "Archivo de aportes obrero-patronales para el sistema REI del IPS, a partir de las liquidaciones de sueldos confirmadas. Los porcentajes salen de Configuración → Personal (9 % obrero y 16,5 % patronal por defecto).",
        puedeConfig ? boton("Formato del archivo", { icono: "settings", accion: "formato" }) : "")}
      <div data-aviso></div>
      <div class="card" data-zona>${cargando()}</div>`;
    const zona = contenedor.querySelector("[data-zona]");
    let fmt = parametrosREI(ctx.params);

    const aviso = () => {
      contenedor.querySelector("[data-aviso]").innerHTML = fmt.verificado ? "" : `<div class="alerta alerta-aviso"><span><strong>Formato sin verificar.</strong> Las columnas y anchos son un punto de partida: comparalos con la especificación vigente del IPS antes de subir el archivo${puedeConfig ? " y marcá «Formato verificado» en Formato del archivo" : ""}.</span></div>`;
    };

    const configurar = () => {
      const columnasTexto = fmt.columnas.map((c) => `${c.campo}:${c.ancho || ""}`).join("\n");
      abrirFormulario({
        titulo: "Formato de la planilla IPS (REI)",
        ancho: "lg",
        campos: [
          { nombre: "numeroPatronal", etiqueta: "N° patronal", requerido: true, ayuda: "Número de empleador asignado por el IPS. Sólo dígitos." },
          { nombre: "categoria", etiqueta: "Categoría / código de actividad", ayuda: "Si el formato vigente lo pide, el código que corresponde a la empresa; si no, dejalo vacío." },
          { nombre: "anchoFijo", tipo: "checkbox", textoCheck: "Archivo de ancho fijo (sin separador)", ayuda: "Marcalo si el IPS pide columnas de largo fijo; los números se completan con ceros a la izquierda y los textos con espacios." },
          { nombre: "separador", etiqueta: "Separador", ayuda: "Carácter entre columnas cuando no es de ancho fijo (por defecto punto y coma)." },
          { nombre: "encabezado", tipo: "checkbox", textoCheck: "Incluir fila de títulos", ayuda: "Sólo en archivos con separador." },
          { nombre: "extension", etiqueta: "Extensión", ayuda: "txt o csv, según lo que acepte el sistema REI." },
          { nombre: "nombreArchivo", etiqueta: "Nombre del archivo", ancho: 2, ayuda: "Podés usar {PATRONAL}, {MM} y {AAAA}." },
          { nombre: "columnas", etiqueta: "Columnas (campo:ancho, una por línea)", tipo: "textarea", filas: 10, ancho: 2, ayuda: `Campos disponibles: ${CAMPOS_IPS_REI.map((c) => `${c.value} (${c.label})`).join(", ")}. El ancho sólo se usa en ancho fijo.` },
          { nombre: "verificado", tipo: "checkbox", textoCheck: "Formato verificado con la especificación vigente del IPS", ayuda: "Marcalo cuando alguien haya comparado columnas, anchos y códigos con el instructivo del IPS." },
        ],
        valores: { ...fmt, columnas: columnasTexto },
        alGuardar: async (d) => {
          const validos = new Set(CAMPOS_IPS_REI.map((c) => c.value));
          const columnas = String(d.columnas || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
            const [campo, ancho] = l.split(":").map((x) => x.trim());
            if (!validos.has(campo)) throw new Error(`Campo desconocido: ${campo}`);
            return { campo, ancho: Number(ancho) || 0 };
          });
          if (!columnas.length) throw new Error("Agregá al menos una columna.");
          if (d.anchoFijo && columnas.some((c) => !c.ancho)) throw new Error("En ancho fijo todas las columnas necesitan ancho.");
          const ipsRei = { numeroPatronal: d.numeroPatronal, categoria: d.categoria || "", anchoFijo: d.anchoFijo, separador: d.separador || ";", encabezado: d.encabezado, extension: d.extension || "txt", nombreArchivo: d.nombreArchivo || "REI_{PATRONAL}_{MM}{AAAA}", columnas, verificado: d.verificado };
          await ctx.guardarParametros({ ipsRei });
          fmt = parametrosREI({ ...ctx.params, ipsRei });
          toast("Formato guardado.");
          aviso();
        },
      });
    };

    const vistaPrevia = (liq) => {
      const avisos = validarREI(liq, fmt);
      const { texto, filas } = textoREI(liq, fmt);
      abrirModal({
        titulo: `Planilla IPS · ${fmtPeriodo(liq.periodo)}`,
        ancho: "xl",
        contenido: `${avisos.length ? `<div class="alerta alerta-aviso"><span>${avisos.map(esc).join("<br>")}</span></div>` : ""}
          <p class="ayuda">${filas.length} trabajador(es) · aporte total ${fmtNum(filas.reduce((s, f) => s + f.aporteTotal, 0))} Gs. · archivo <span class="mono">${esc(nombreArchivoREI(fmt, liq.periodo))}</span></p>
          <pre class="mono" style="max-height:340px;overflow:auto;white-space:pre;font-size:12px">${esc(texto)}</pre>`,
        acciones: [
          { texto: "Cerrar" },
          { texto: "Descargar archivo", clase: "btn-primario", icono: "download", onClick: () => { descargar(nombreArchivoREI(fmt, liq.periodo), texto); toast("Archivo descargado. Revisalo antes de subirlo al REI."); } },
        ],
      });
    };

    contenedor.querySelector('[data-accion="formato"]')?.addEventListener("click", configurar);
    aviso();
    try {
      const liqs = (await ctx.db.listar(ctx.rutaEmpresa("liquidaciones"))).filter((l) => l.estado === "emitido").sort((a, b) => String(b.periodo).localeCompare(String(a.periodo)));
      zona.innerHTML = "";
      renderTabla(zona, {
        columnas: [
          { titulo: "Periodo", campo: "periodo", formato: (v) => esc(fmtPeriodo(v)) },
          { titulo: "N°", campo: "numero", clase: "mono" },
          { titulo: "Empleados", valor: (l) => (l.lineas || []).filter((x) => x.aportaIPS !== false).length, alinear: "der" },
          { titulo: "Imponible", valor: (l) => (l.lineas || []).reduce((s, x) => s + (Number(x.imponible) || 0), 0), alinear: "der", formato: (v) => fmtNum(v) },
          { titulo: "IPS obrero", valor: (l) => Number(l.totales?.ipsObrero) || 0, alinear: "der", formato: (v) => fmtNum(v) },
          { titulo: "IPS patronal", valor: (l) => Number(l.totales?.ipsPatronal) || 0, alinear: "der", formato: (v) => fmtNum(v) },
          { titulo: "Estado", valor: () => "Confirmada", formato: (v) => insignia(v, "ok") },
        ],
        filas: liqs,
        acciones: exporta ? [{ icono: "download", titulo: "Generar planilla", onClick: (l) => vistaPrevia(l) }] : [],
        alClick: exporta ? (l) => vistaPrevia(l) : undefined,
        vacio: "No hay liquidaciones de sueldos confirmadas.",
      });
    } catch (e) {
      zona.innerHTML = estadoVacio("No se pudo cargar", traducirError(e));
    }
  },
};
