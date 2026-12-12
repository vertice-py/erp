// Motor de impresión: membrete de la empresa, firmas de los responsables y pie del estudio contable.
// Todo documento o reporte pasa por imprimirDocumento(), que muestra una vista previa con opciones
// y luego abre el diálogo de impresión del navegador (desde ahí también se guarda como PDF).
import { IMPRESION_DEFECTO, ESTUDIO_DEFECTO, FUNCIONES_RESPONSABLE, TIPOS_DOCUMENTO_IMPRESION } from "./config.js";
import { obtenerImagen } from "./imagen.js";
import { abrirModal, icon, toast, opciones } from "./ui.js";
import { esc, formatearRuc, fmtFechaHora } from "./utils.js";

const TAMANOS = { A4: "210mm 297mm", Carta: "216mm 279mm", Oficio: "216mm 330mm", Legal: "216mm 356mm" };

export function configImpresion(ctx) {
  const c = ctx.config?.impresion || {};
  return { ...structuredClone(IMPRESION_DEFECTO), ...c, firmas: { ...IMPRESION_DEFECTO.firmas, ...(c.firmas || {}) } };
}

export function configEstudio(ctx) {
  return { ...ESTUDIO_DEFECTO, ...(ctx.config?.estudio || {}) };
}

// Responsables vinculados a la empresa, con los datos del profesional (firma, registro…).
export async function responsablesEmpresa(ctx, empresa = ctx.empresa) {
  if (!empresa) return [];
  const vinculos = Array.isArray(empresa.responsables) ? empresa.responsables : [];
  const lista = [];
  for (const v of vinculos) {
    // En el ERP los responsables se cargan directo en la empresa (sin ficha de profesional).
    if (!v.profesionalId) {
      if (v.nombre) lista.push({ ...v });
      continue;
    }
    try {
      const p = await ctx.db.obtener("profesionales", v.profesionalId);
      if (p && !p.eliminado) lista.push({ ...p, funcion: v.funcion || p.funcion, cargo: v.cargo || "" });
    } catch {
      /* sin permiso o inexistente */
    }
  }
  // Compatibilidad con empresas que todavía tienen los nombres escritos en la ficha.
  if (!lista.some((r) => r.funcion === "representante") && empresa.representante) lista.push({ nombre: empresa.representante, documento: empresa.rucRepresentante, dv: empresa.dvRepresentante, funcion: "representante" });
  if (!lista.some((r) => r.funcion === "contador") && empresa.contador) lista.push({ nombre: empresa.contador, documento: empresa.rucContador, dv: empresa.dvContador, funcion: "contador" });
  return lista;
}

const etiquetaFuncion = (f) => FUNCIONES_RESPONSABLE.find((x) => x.value === f)?.label || f || "";

function estilos(cfg) {
  const [ancho, alto] = (TAMANOS[cfg.papel] || TAMANOS.A4).split(" ");
  const tam = cfg.orientacion === "horizontal" ? `${alto} ${ancho}` : `${ancho} ${alto}`;
  const m = Number(cfg.margen) || 15;
  return `
    @page { size: ${tam}; margin: ${m}mm ${m}mm ${m + 4}mm ${m}mm;
      ${cfg.mostrarNumeroPagina ? `@bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt Inter, Arial, sans-serif; color: #64748b; }` : ""} }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body { font-family: Inter, "Segoe UI", Arial, sans-serif; font-size: ${Number(cfg.tamanoLetra) || 10}pt; color: #0f172a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .pantalla body, body.pantalla { background: #e2e8f0; }
    body.pantalla .hoja { background: #fff; width: ${cfg.orientacion === "horizontal" ? alto : ancho}; min-height: ${cfg.orientacion === "horizontal" ? ancho : alto}; margin: 12px auto; padding: ${m}mm; box-shadow: 0 4px 20px rgba(15,23,42,.18); }
    table.marco { width: 100%; border-collapse: collapse; }
    table.marco > thead > tr > td, table.marco > tfoot > tr > td, table.marco > tbody > tr > td { padding: 0; }
    .membrete { display: flex; align-items: center; gap: 14px; padding-bottom: 8px; margin-bottom: 10px; border-bottom: 2px solid ${cfg.colorEncabezado || "#334155"}; }
    .membrete img.logo { max-height: 58px; max-width: 160px; object-fit: contain; }
    .membrete .empresa { flex: 1; line-height: 1.35; }
    .membrete .empresa strong { font-size: 1.25em; display: block; }
    .membrete .empresa span { color: #475569; font-size: .88em; display: block; }
    .membrete .doc { text-align: right; line-height: 1.35; }
    .membrete .doc h1 { margin: 0; font-size: 1.3em; color: ${cfg.colorEncabezado || "#334155"}; }
    .membrete .doc span { color: #475569; font-size: .88em; display: block; }
    .estudio-sup { display: flex; align-items: center; justify-content: flex-end; gap: 6px; font-size: .78em; color: #64748b; margin-bottom: 4px; }
    .estudio-sup img { max-height: 18px; }
    .contenido h2, .contenido h3 { font-size: 1.05em; margin: 12px 0 6px; color: ${cfg.colorEncabezado || "#334155"}; }
    table.tabla { width: 100%; border-collapse: collapse; margin: 4px 0 10px; font-size: .92em; }
    table.tabla th { background: #f1f5f9; color: #334155; text-align: left; font-weight: 600; padding: 5px 6px; border-bottom: 1.5px solid #94a3b8; }
    table.tabla td { padding: 4px 6px; border-bottom: .5px solid #e2e8f0; vertical-align: top; }
    table.tabla thead { display: table-header-group; }
    table.tabla tr { page-break-inside: avoid; }
    table.tabla tfoot td, .fila-total td { font-weight: 700; border-top: 1.5px solid #64748b; background: #f8fafc; }
    .fila-grupo td { font-weight: 700; background: #eef2ff; color: #3730a3; }
    .fila-resultado td { font-weight: 800; border-top: 2px solid #0f172a; font-size: 1.05em; }
    .der, .num { text-align: right !important; }
    .num, .mono { font-variant-numeric: tabular-nums; font-family: "JetBrains Mono", Consolas, monospace; font-size: .95em; }
    .cuenta-nivel { padding-left: calc(var(--nivel, 0) * 12px); display: inline-block; }
    .celda-doble { display: flex; flex-direction: column; } .celda-doble small, .celda-doble span + span { color: #64748b; font-size: .9em; }
    .insignia { display: inline-block; padding: 1px 6px; border-radius: 8px; font-size: .82em; border: .5px solid #cbd5e1; }
    .insignia-error { color: #b91c1c; border-color: #fca5a5; } .insignia-ok { color: #15803d; border-color: #86efac; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 6px; margin-bottom: 10px; }
    .kpi { border: .5px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; display: flex; flex-direction: column; }
    .kpi-icono, svg { display: none !important; }
    .kpi-titulo { font-size: .8em; color: #64748b; } .kpi-valor { font-size: 1.05em; } .kpi-detalle { font-size: .78em; color: #64748b; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .card { margin-bottom: 8px; } .ayuda { color: #64748b; font-size: .85em; }
    .barras, .barra-pista { display: none; }
    .pie-balance { margin: 6px 0; font-weight: 600; }
    .ficha { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px 14px; margin-bottom: 10px; }
    .ficha div { border-bottom: .5px solid #e2e8f0; padding: 3px 0; } .ficha span { display: block; color: #64748b; font-size: .8em; }
    .ficha .ancho { grid-column: span 3; }
    .firmas { display: flex; flex-wrap: wrap; justify-content: space-around; gap: 28px; margin-top: 46px; page-break-inside: avoid; }
    .firma { width: 220px; text-align: center; font-size: .88em; line-height: 1.35; }
    .firma .trazo { height: 64px; display: flex; align-items: flex-end; justify-content: center; }
    .firma .trazo img { max-height: 64px; max-width: 200px; }
    .firma .linea { border-top: 1px solid #0f172a; margin: 2px 0 4px; }
    .firma strong { display: block; } .firma span { display: block; color: #475569; }
    .pie { position: fixed; bottom: 0; left: 0; right: 0; font-size: .75em; color: #64748b; border-top: .5px solid #cbd5e1; padding-top: 4px; display: flex; align-items: center; gap: 8px; }
    .pie img.pie-logo { max-height: 22px; } .pie img.pie-imagen { max-height: 40px; max-width: 100%; }
    .pie .pie-texto { flex: 1; } .pie .pie-meta { text-align: right; }
    .espacio-pie { height: 34px; }
    body.pantalla .pie { position: static; margin-top: 18px; }
    body.pantalla .espacio-pie { display: none; }
    .texto-error { color: #b91c1c; }
    .vacio { text-align: center; color: #64748b; padding: 12px; }
  `;
}

async function htmlFirmas(ctx, responsables, funciones, cfg) {
  const elegidos = responsables.filter((r) => funciones.includes(r.funcion));
  if (!elegidos.length) return "";
  const bloques = [];
  for (const r of elegidos) {
    const firma = r.firmaId ? await obtenerImagen(ctx.db, r.firmaId) : "";
    const doc = r.documento ? (r.dv !== undefined && r.dv !== null && r.dv !== "" ? formatearRuc(r.documento, r.dv) : r.documento) : "";
    const registro = cfg.mostrarRegistro && r.mostrarRegistro !== false && r.registro ? `${r.organismoRegistro ? `${esc(r.organismoRegistro)} ` : "Reg. "}N° ${esc(r.registro)}` : "";
    bloques.push(`
      <div class="firma">
        <div class="trazo">${firma ? `<img src="${esc(firma)}" alt="Firma">` : ""}</div>
        <div class="linea"></div>
        <strong>${esc([r.titulo, r.nombre].filter(Boolean).join(" "))}</strong>
        <span>${esc(r.cargo || etiquetaFuncion(r.funcion))}</span>
        ${doc ? `<span>${r.tipoDocumento === "CI" ? "C.I." : "RUC"} ${esc(doc)}</span>` : ""}
        ${registro ? `<span>${registro}</span>` : ""}
      </div>`);
  }
  return `<div class="firmas">${bloques.join("")}</div>`;
}

async function armarHTML(ctx, opts, cfg, responsables) {
  const empresa = opts.empresa === null ? null : opts.empresa || ctx.empresa;
  const estudio = configEstudio(ctx);
  const [logoEmpresa, logoEstudio, pieImagen] = await Promise.all([
    cfg.mostrarLogoEmpresa && empresa?.logoId ? obtenerImagen(ctx.db, empresa.logoId) : "",
    estudio.logoId ? obtenerImagen(ctx.db, estudio.logoId) : "",
    estudio.pieImagenId ? obtenerImagen(ctx.db, estudio.pieImagenId) : "",
  ]);
  const firmas = await htmlFirmas(ctx, responsables, opts.firmas || [], cfg);
  const membreteEstudio = cfg.mostrarMembreteEstudio && estudio.nombre
    ? `<div class="estudio-sup">${logoEstudio ? `<img src="${esc(logoEstudio)}" alt="">` : ""}<span>${esc(estudio.nombre)}</span></div>`
    : "";
  const datosEmpresa = empresa
    ? `<strong>${esc(empresa.razonSocial || empresa.nombre)}</strong>
       <span>RUC ${esc(formatearRuc(empresa.ruc, empresa.dv))}${empresa.actividad ? ` · ${esc(empresa.actividad)}` : ""}</span>
       ${empresa.domicilio || empresa.localidad ? `<span>${esc([empresa.domicilio, empresa.localidad].filter(Boolean).join(" · "))}</span>` : ""}
       ${empresa.telefono || empresa.email ? `<span>${esc([empresa.telefono, empresa.email].filter(Boolean).join(" · "))}</span>` : ""}`
    : `<strong>${esc(estudio.nombre || ctx.estado?.apariencia?.nombreApp || "")}</strong>`;
  const meta = [cfg.mostrarFechaImpresion ? `Impreso el ${fmtFechaHora(new Date().toISOString())}` : "", cfg.mostrarUsuario && ctx.usuario ? `por ${esc(ctx.usuario.nombre || ctx.usuario.email)}` : ""].filter(Boolean).join(" ");
  const textoPie = [estudio.nombre, estudio.ruc ? `RUC ${formatearRuc(estudio.ruc, estudio.dv)}` : "", estudio.direccion, estudio.telefono, estudio.email, estudio.web].filter(Boolean).map(esc).join(" · ");
  const pie = cfg.mostrarPie
    ? `<div class="pie">${pieImagen ? `<img class="pie-imagen" src="${esc(pieImagen)}" alt="">` : `${logoEstudio ? `<img class="pie-logo" src="${esc(logoEstudio)}" alt="">` : ""}<div class="pie-texto">${estudio.pieTexto ? `${esc(estudio.pieTexto)}<br>` : ""}${textoPie}</div>`}<div class="pie-meta">${meta}</div></div>`
    : "";
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(opts.titulo)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">
    <style>${estilos(cfg)}</style></head>
    <body class="pantalla"><div class="hoja">
      <table class="marco">
        <thead><tr><td>
          ${membreteEstudio}
          <div class="membrete">
            ${logoEmpresa ? `<img class="logo" src="${esc(logoEmpresa)}" alt="">` : ""}
            <div class="empresa">${datosEmpresa}</div>
            <div class="doc"><h1>${esc(opts.titulo)}</h1>${opts.subtitulo ? `<span>${esc(opts.subtitulo)}</span>` : ""}</div>
          </div>
        </td></tr></thead>
        <tfoot><tr><td><div class="espacio-pie"></div></td></tr></tfoot>
        <tbody><tr><td><div class="contenido">${opts.cuerpo}</div>${firmas}</td></tr></tbody>
      </table>
      ${pie}
    </div></body></html>`;
}

/**
 * Vista previa + impresión.
 * opts: { titulo, subtitulo, cuerpo (HTML), tipo (reporte|libro|comprobante|asiento|recibo|listado), orientacion, empresa }
 */
export async function imprimirDocumento(ctx, opts) {
  if (ctx.puede && !ctx.puede("imprimir")) return toast("Tu usuario no tiene permiso para imprimir.", "aviso");
  const base = configImpresion(ctx);
  const tipo = opts.tipo || "reporte";
  const cfg = { ...base, orientacion: opts.orientacion || base.orientacion };
  const responsables = await responsablesEmpresa(ctx, opts.empresa === null ? null : opts.empresa || ctx.empresa);
  let firmas = [...(opts.firmas || base.firmas[tipo] || [])];
  const funcionesDisponibles = [...new Set(responsables.map((r) => r.funcion))];

  const contenido = document.createElement("div");
  contenido.className = "impresion-previa";
  contenido.innerHTML = `
    <div class="impresion-opciones">
      <label>Papel <select data-op="papel">${opciones(Object.keys(TAMANOS), cfg.papel)}</select></label>
      <label>Orientación <select data-op="orientacion">${opciones([{ value: "vertical", label: "Vertical" }, { value: "horizontal", label: "Horizontal" }], cfg.orientacion)}</select></label>
      <label class="switch switch-chico"><input type="checkbox" data-op="mostrarLogoEmpresa" ${cfg.mostrarLogoEmpresa ? "checked" : ""}><span class="switch-pista"></span><span class="switch-texto">Logo</span></label>
      <label class="switch switch-chico"><input type="checkbox" data-op="mostrarPie" ${cfg.mostrarPie ? "checked" : ""}><span class="switch-pista"></span><span class="switch-texto">Pie del estudio</span></label>
      <span class="impresion-firmas">Firmas:
        ${funcionesDisponibles.length ? funcionesDisponibles.map((f) => `<label class="switch switch-chico"><input type="checkbox" data-firma="${esc(f)}" ${firmas.includes(f) ? "checked" : ""}><span class="switch-pista"></span><span class="switch-texto">${esc(etiquetaFuncion(f))}</span></label>`).join("") : `<span class="ayuda">la empresa no tiene responsables cargados</span>`}
      </span>
    </div>
    <iframe class="impresion-marco" title="Vista previa de impresión" sandbox="allow-same-origin allow-modals"></iframe>`;
  const marco = contenido.querySelector("iframe");
  const pintar = async () => {
    marco.srcdoc = await armarHTML(ctx, { ...opts, firmas }, cfg, responsables);
  };
  contenido.querySelectorAll("[data-op]").forEach((i) =>
    i.addEventListener("change", () => {
      cfg[i.dataset.op] = i.type === "checkbox" ? i.checked : i.value;
      pintar();
    })
  );
  contenido.querySelectorAll("[data-firma]").forEach((i) =>
    i.addEventListener("change", () => {
      firmas = [...contenido.querySelectorAll("[data-firma]:checked")].map((x) => x.dataset.firma);
      pintar();
    })
  );
  abrirModal({
    titulo: `Imprimir · ${opts.titulo}`,
    ancho: "xl",
    contenido,
    acciones: [
      { texto: "Cerrar" },
      {
        texto: "Imprimir o guardar PDF",
        clase: "btn-primario",
        icono: "printer",
        cierra: false,
        onClick: () => {
          const w = marco.contentWindow;
          w.document.body.classList.remove("pantalla");
          w.focus();
          w.print();
          setTimeout(() => w.document.body.classList.add("pantalla"), 500);
          return false;
        },
      },
    ],
  });
  await pintar();
}

// Convierte lo que se ve en pantalla en HTML imprimible (sin botones, con las tablas completas).
export function htmlDesdeVista(nodo) {
  const copia = nodo.cloneNode(true);
  copia.querySelectorAll("select").forEach((s, i) => {
    const original = nodo.querySelectorAll("select")[i];
    const texto = original?.selectedOptions?.[0]?.textContent || "";
    s.outerHTML = `<span>${esc(texto)}</span>`;
  });
  copia.querySelectorAll("input").forEach((inp, i) => {
    const original = nodo.querySelectorAll("input")[i];
    if (inp.type === "checkbox") inp.outerHTML = original?.checked ? "☑" : "☐";
    else if (inp.type === "file" || inp.type === "search") inp.remove();
    else inp.outerHTML = `<span>${esc(original?.value ?? inp.value)}</span>`;
  });
  // Las tablas paginadas se reemplazan por la versión completa.
  const originales = nodo.querySelectorAll(".tabla-wrap");
  copia.querySelectorAll(".tabla-wrap").forEach((w, i) => {
    const api = originales[i]?._tabla;
    if (api) w.outerHTML = api.htmlImpresion();
  });
  copia.querySelectorAll(".vista-encabezado, .tabs, .subtabs, .tabla-barra, .tabla-mas, .acciones, .acciones-th, button, .btn, .no-imprimir, .fila-botones, script").forEach((x) => x.remove());
  copia.querySelectorAll(".filtros").forEach((f) => {
    const texto = f.textContent.replace(/\s+/g, " ").trim();
    f.outerHTML = texto ? `<p class="ayuda">${esc(texto)}</p>` : "";
  });
  return copia.innerHTML;
}

export function imprimirVista(ctx, nodo, { titulo, subtitulo = "", tipo = "listado", orientacion } = {}) {
  const tablaAncha = [...nodo.querySelectorAll("table thead tr")].some((tr) => tr.children.length > 8);
  return imprimirDocumento(ctx, { titulo, subtitulo, cuerpo: htmlDesdeVista(nodo), tipo, orientacion: orientacion || (tablaAncha ? "horizontal" : undefined) });
}

export { TIPOS_DOCUMENTO_IMPRESION };
