import { esc, fmtNum, parseNum, normalizar, separarRuc, debounce, sumBy } from "./utils.js";
import { traducirError } from "./auth.js";

const ICONOS = {
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2M13 17v2M13 11v2"/>',
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  journal: '<path d="M2 6h4M2 10h4M2 14h4M2 18h4"/><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9.5 8h5M9.5 12H16M9.5 16H14"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/><path d="M5 3v4M19 17v4M3 5h4M17 19h4"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-14.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  dollar: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  up: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
  down: '<path d="m22 17-8.5-8.5-5 5L2 7"/><path d="M16 17h6v-6"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.56-2.5 5.56-5.55C21.97 6.01 17.46 2 12 2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65M22 12.65l-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  pen: '<path d="M12 20h9"/><path d="M16.38 3.62a1 1 0 0 1 3 3L7.37 18.64a2 2 0 0 1-.86.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.86Z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  user: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  check2: '<path d="M21.8 10A10 10 0 1 1 17 3.34"/><path d="m9 11 3 3L22 4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  bolt: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  map: '<path d="M14.1 6.1 9.9 3.9a2 2 0 0 0-1.8 0L3.6 6.2A1 1 0 0 0 3 7.1v12.3a1 1 0 0 0 1.4.9l3.7-1.9a2 2 0 0 1 1.8 0l4.2 2.2a2 2 0 0 0 1.8 0l4.5-2.3a1 1 0 0 0 .6-.9V5.1a1 1 0 0 0-1.4-.9l-3.7 1.9a2 2 0 0 1-1.8 0Z"/><path d="M15 6v15M9 3.5v15"/>',
  pin: '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
};

export function icon(nombre, clase = "") {
  return `<svg class="ico ${clase}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONOS[nombre] || ICONOS.info}</svg>`;
}

export function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function toast(mensaje, tipo = "ok", ms = 3800) {
  let zona = document.getElementById("toasts");
  if (!zona) {
    zona = el('<div id="toasts" class="toasts" role="status" aria-live="polite"></div>');
    document.body.appendChild(zona);
  }
  const iconos = { ok: "check", error: "alert", aviso: "alert", info: "info" };
  const texto = mensaje instanceof Error ? traducirError(mensaje) : mensaje;
  const t = el(`<div class="toast toast-${tipo}">${icon(iconos[tipo] || "info")}<span>${esc(texto)}</span></div>`);
  zona.appendChild(t);
  requestAnimationFrame(() => t.classList.add("visible"));
  setTimeout(() => {
    t.classList.remove("visible");
    setTimeout(() => t.remove(), 300);
  }, ms);
}

export function abrirModal({ titulo, contenido = "", acciones = [], ancho = "md", alCerrar } = {}) {
  const overlay = el(`
    <div class="modal-overlay">
      <div class="modal modal-${ancho}" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
        <header class="modal-header">
          <h3>${esc(titulo)}</h3>
          <button class="btn-icon" data-cerrar title="Cerrar">${icon("x")}</button>
        </header>
        <div class="modal-body"></div>
        <footer class="modal-footer"></footer>
      </div>
    </div>`);
  const cuerpo = overlay.querySelector(".modal-body");
  if (typeof contenido === "string") cuerpo.innerHTML = contenido;
  else cuerpo.appendChild(contenido);
  const pie = overlay.querySelector(".modal-footer");
  const cerrar = () => {
    overlay.classList.remove("visible");
    document.removeEventListener("keydown", tecla);
    setTimeout(() => overlay.remove(), 180);
    alCerrar?.();
  };
  const tecla = (e) => {
    if (e.key === "Escape") cerrar();
  };
  for (const a of acciones) {
    const b = el(`<button class="btn ${a.clase || "btn-secundario"}">${a.icono ? icon(a.icono) : ""}<span>${esc(a.texto)}</span></button>`);
    b.addEventListener("click", async () => {
      if (!a.onClick) return cerrar();
      b.disabled = true;
      try {
        const r = await a.onClick({ cerrar, cuerpo, boton: b });
        if (r !== false && a.cierra !== false) cerrar();
      } catch (e) {
        toast(e, "error", 6000);
      } finally {
        b.disabled = false;
      }
    });
    pie.appendChild(b);
  }
  if (!acciones.length) pie.remove();
  overlay.querySelector("[data-cerrar]").addEventListener("click", cerrar);
  overlay.addEventListener("mousedown", (e) => {
    if (e.target === overlay) cerrar();
  });
  document.addEventListener("keydown", tecla);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add("visible"));
  setTimeout(() => cuerpo.querySelector("input:not([type=hidden]):not([readonly]),select,textarea")?.focus(), 60);
  return { cerrar, cuerpo, overlay };
}

export function confirmar(mensaje, { titulo = "Confirmar", textoOk = "Aceptar", peligro = false } = {}) {
  return new Promise((resolve) => {
    let resuelto = false;
    abrirModal({
      titulo,
      ancho: "sm",
      contenido: `<p class="confirm-texto">${esc(mensaje)}</p>`,
      acciones: [
        { texto: "Cancelar", clase: "btn-secundario" },
        { texto: textoOk, clase: peligro ? "btn-peligro" : "btn-primario", onClick: () => { resuelto = true; resolve(true); } },
      ],
      alCerrar: () => { if (!resuelto) resolve(false); },
    });
  });
}

// Pide confirmación y un motivo opcional. Devuelve el motivo ("" si no se escribió) o null si se canceló.
export function pedirMotivo(mensaje, { titulo = "Enviar a la papelera", textoOk = "Eliminar", obligatorio = false } = {}) {
  return new Promise((resolve) => {
    let listo = false;
    abrirModal({
      titulo,
      ancho: "sm",
      contenido: `<p class="confirm-texto">${esc(mensaje)}</p><div class="campo"><label for="motivo-baja">Motivo${obligatorio ? ' <span class="req">*</span>' : " (opcional)"}</label><input id="motivo-baja" type="text" maxlength="200" placeholder="Ej.: cargado por duplicado"></div>`,
      acciones: [
        { texto: "Cancelar" },
        {
          texto: textoOk,
          clase: "btn-peligro",
          onClick: ({ cuerpo }) => {
            const m = cuerpo.querySelector("#motivo-baja").value.trim();
            if (obligatorio && !m) throw new Error("Escribí el motivo.");
            listo = true;
            resolve(m);
          },
        },
      ],
      alCerrar: () => { if (!listo) resolve(null); },
    });
  });
}

export function opciones(lista, seleccionado, { valor = "value", etiqueta = "label", vacio = null } = {}) {
  const items = lista.map((o) => {
    const v = typeof o === "object" ? o[valor] : o;
    const l = typeof o === "object" ? o[etiqueta] : o;
    return `<option value="${esc(v)}" ${String(v) === String(seleccionado ?? "") ? "selected" : ""}>${esc(l)}</option>`;
  });
  if (vacio !== null) items.unshift(`<option value="">${esc(vacio)}</option>`);
  return items.join("");
}

function valorCampoHtml(campo, v) {
  const comunes = `name="${esc(campo.nombre)}" id="f_${esc(campo.nombre)}" ${campo.requerido ? "required" : ""} ${campo.soloLectura ? "readonly" : ""} ${campo.placeholder ? `placeholder="${esc(campo.placeholder)}"` : ""}`;
  switch (campo.tipo) {
    case "select": {
      const ops = typeof campo.opciones === "function" ? campo.opciones() : campo.opciones || [];
      return `<select ${comunes} ${campo.soloLectura ? "disabled" : ""}>${opciones(ops, v ?? campo.defecto, { vacio: campo.vacio ?? (campo.requerido ? null : "—") })}</select>`;
    }
    case "checkbox":
      return `<label class="switch"><input type="checkbox" name="${esc(campo.nombre)}" id="f_${esc(campo.nombre)}" ${v ?? campo.defecto ? "checked" : ""}><span class="switch-pista"></span><span class="switch-texto">${esc(campo.textoCheck || "")}</span></label>`;
    case "textarea":
      return `<textarea ${comunes} rows="${campo.filas || 3}">${esc(v ?? campo.defecto ?? "")}</textarea>`;
    case "dinero":
      return `<input type="text" inputmode="decimal" class="input-dinero" data-dec="${campo.decimales || 0}" ${comunes} value="${v === undefined || v === null || v === "" ? "" : fmtNum(v, campo.decimales || 0)}">`;
    case "numero":
      return `<input type="number" ${comunes} value="${esc(v ?? campo.defecto ?? "")}" ${campo.min !== undefined ? `min="${campo.min}"` : ""} ${campo.max !== undefined ? `max="${campo.max}"` : ""} step="${campo.paso ?? "any"}">`;
    case "ruc":
      return `<div class="input-ruc"><input type="text" ${comunes} value="${esc(v ? `${v}${campo.dv !== undefined && campo.dv !== null ? `-${campo.dv}` : ""}` : "")}" autocomplete="off"><span class="ruc-dv" data-dv-de="${esc(campo.nombre)}"></span></div>`;
    case "datalist":
      return `<input type="text" list="dl_${esc(campo.nombre)}" ${comunes} value="${esc(v ?? campo.defecto ?? "")}" autocomplete="off"><datalist id="dl_${esc(campo.nombre)}">${(typeof campo.opciones === "function" ? campo.opciones() : campo.opciones || []).map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("")}</datalist>`;
    default:
      return `<input type="${campo.tipo || "text"}" ${comunes} value="${esc(v ?? campo.defecto ?? "")}" ${campo.patron ? `pattern="${esc(campo.patron)}"` : ""} ${campo.maxlength ? `maxlength="${campo.maxlength}"` : ""}>`;
  }
}

export function renderCampos(campos, valores = {}) {
  return campos
    .filter((c) => !c.oculto)
    .map((c) => {
      if (c.tipo === "titulo") return `<div class="form-titulo span-full">${esc(c.etiqueta)}</div>`;
      const campo = c.tipo === "ruc" ? { ...c, dv: valores[c.campoDv || "dv"] } : c;
      return `
      <div class="campo ${c.ancho ? `span-${c.ancho}` : ""} ${c.tipo === "checkbox" ? "campo-check" : ""}">
        ${c.tipo === "checkbox" ? "" : `<label for="f_${esc(c.nombre)}">${esc(c.etiqueta)}${c.requerido ? ' <span class="req">*</span>' : ""}</label>`}
        ${valorCampoHtml(campo, valores[c.nombre])}
        ${c.ayuda ? `<small class="ayuda">${esc(c.ayuda)}</small>` : ""}
        <small class="error-campo" data-error="${esc(c.nombre)}"></small>
      </div>`;
    })
    .join("");
}

export function conectarCampos(raiz) {
  raiz.querySelectorAll(".input-dinero").forEach((inp) => {
    inp.addEventListener("focus", () => inp.select());
    inp.addEventListener("blur", () => {
      if (inp.value.trim() === "") return;
      inp.value = fmtNum(parseNum(inp.value), inp.dataset.dec ? Number(inp.dataset.dec) : 0);
    });
  });
  raiz.querySelectorAll(".input-ruc input").forEach((inp) => {
    const marca = raiz.querySelector(`[data-dv-de="${inp.name}"]`);
    const actualizar = () => {
      const { ruc, dv, dvIngresado } = separarRuc(inp.value);
      if (!ruc) { marca.textContent = ""; marca.className = "ruc-dv"; return; }
      const ok = dvIngresado === null || dvIngresado === dv;
      marca.textContent = `DV ${dv}`;
      marca.className = `ruc-dv ${ok ? "ok" : "mal"}`;
    };
    inp.addEventListener("input", actualizar);
    actualizar();
  });
}

export function leerCampos(raiz, campos) {
  const valores = {};
  const errores = {};
  raiz.querySelectorAll("[data-error]").forEach((e) => (e.textContent = ""));
  for (const c of campos) {
    if (c.tipo === "titulo" || c.oculto) continue;
    const input = raiz.querySelector(`[name="${c.nombre}"]`);
    if (!input) continue;
    let v;
    switch (c.tipo) {
      case "checkbox": v = input.checked; break;
      case "select": v = input.value; break;
      case "dinero": v = input.value.trim() === "" ? 0 : parseNum(input.value); break;
      case "numero": v = input.value === "" ? null : Number(input.value); break;
      case "ruc": {
        const r = separarRuc(input.value);
        v = r.ruc;
        valores[c.campoDv || "dv"] = r.ruc ? r.dv : null;
        if (r.ruc && r.dvIngresado !== null && r.dvIngresado !== r.dv) errores[c.nombre] = `El DV no coincide (corresponde ${r.dv}).`;
        break;
      }
      default: v = typeof input.value === "string" ? input.value.trim() : input.value;
    }
    if (c.mayusculas && typeof v === "string") v = v.toUpperCase();
    if (c.requerido && (v === "" || v === null || v === undefined)) errores[c.nombre] = "Campo obligatorio.";
    valores[c.nombre] = v;
  }
  for (const c of campos) {
    if (c.validar && !errores[c.nombre] && !c.oculto) {
      const msg = c.validar(valores[c.nombre], valores);
      if (msg) errores[c.nombre] = msg;
    }
  }
  for (const [k, m] of Object.entries(errores)) {
    const e = raiz.querySelector(`[data-error="${k}"]`);
    if (e) e.textContent = m;
  }
  if (Object.keys(errores).length) {
    raiz.querySelector(`[name="${Object.keys(errores)[0]}"]`)?.focus();
    throw new Error(Object.values(errores)[0]);
  }
  return valores;
}

export function renderTabla(contenedor, { columnas, filas = [], acciones = [], buscar = true, vacio = "No hay registros.", totales = false, porPagina = 100, alClick, filaClase, extraBarra = "" }) {
  let datos = filas;
  let texto = "";
  let orden = { col: null, dir: 1 };
  let limite = porPagina;
  contenedor.innerHTML = `
    <div class="tabla-wrap">
      ${buscar ? `<div class="tabla-barra"><div class="buscador">${icon("search")}<input type="search" placeholder="Buscar…" aria-label="Buscar"></div><span class="tabla-cuenta"></span>${extraBarra}</div>` : ""}
      <div class="tabla-scroll"><table class="tabla"><thead></thead><tbody></tbody><tfoot></tfoot></table></div>
      <div class="tabla-mas"></div>
    </div>`;
  const thead = contenedor.querySelector("thead");
  const tbody = contenedor.querySelector("tbody");
  const tfoot = contenedor.querySelector("tfoot");
  const cuenta = contenedor.querySelector(".tabla-cuenta");
  const mas = contenedor.querySelector(".tabla-mas");
  const valorDe = (c, f) => (c.valor ? c.valor(f) : f[c.campo]);

  thead.innerHTML = `<tr>${columnas.map((c, i) => `<th data-i="${i}" class="${c.alinear === "der" ? "der" : ""} ${c.ordenable === false ? "" : "ordenable"}">${esc(c.titulo)}</th>`).join("")}${acciones.length ? '<th class="acciones-th"></th>' : ""}</tr>`;
  thead.querySelectorAll("th.ordenable").forEach((th) =>
    th.addEventListener("click", () => {
      const i = Number(th.dataset.i);
      orden = { col: i, dir: orden.col === i ? -orden.dir : 1 };
      thead.querySelectorAll("th").forEach((x) => x.classList.remove("asc", "desc"));
      th.classList.add(orden.dir === 1 ? "asc" : "desc");
      pintar();
    })
  );

  const filtrados = () => {
    let r = datos;
    if (texto) {
      const q = normalizar(texto);
      r = r.filter((f) => columnas.some((c) => normalizar(c.buscar ? c.buscar(f) : valorDe(c, f)).includes(q)));
    }
    if (orden.col !== null) {
      const c = columnas[orden.col];
      r = [...r].sort((a, b) => {
        const va = valorDe(c, a);
        const vb = valorDe(c, b);
        if (typeof va === "number" && typeof vb === "number") return (va - vb) * orden.dir;
        return String(va ?? "").localeCompare(String(vb ?? ""), "es", { numeric: true }) * orden.dir;
      });
    }
    return r;
  };

  function pintar() {
    const lista = filtrados();
    if (cuenta) cuenta.textContent = `${lista.length} registro${lista.length === 1 ? "" : "s"}`;
    if (!lista.length) {
      tbody.innerHTML = `<tr><td colspan="${columnas.length + (acciones.length ? 1 : 0)}" class="vacio">${esc(vacio)}</td></tr>`;
      tfoot.innerHTML = "";
      mas.innerHTML = "";
      return;
    }
    const visibles = lista.slice(0, limite);
    tbody.innerHTML = visibles
      .map((f, idx) => `<tr data-idx="${idx}" class="${alClick ? "clicable" : ""} ${filaClase ? filaClase(f) : ""}">${columnas
        .map((c) => {
          const v = valorDe(c, f);
          const html = c.formato ? c.formato(v, f) : esc(v);
          return `<td class="${c.alinear === "der" ? "der num" : ""} ${c.clase || ""}" data-titulo="${esc(c.titulo)}">${html ?? ""}</td>`;
        })
        .join("")}${acciones.length ? `<td class="acciones">${acciones.filter((a) => !a.visible || a.visible(f)).map((a, i) => `<button class="btn-icon ${a.peligro ? "peligro" : ""}" data-accion="${acciones.indexOf(a)}" title="${esc(a.titulo)}">${icon(a.icono)}</button>`).join("")}</td>` : ""}</tr>`)
      .join("");
    tbody.querySelectorAll("tr[data-idx]").forEach((tr) => {
      const fila = visibles[Number(tr.dataset.idx)];
      tr.querySelectorAll("[data-accion]").forEach((b) =>
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          acciones[Number(b.dataset.accion)].onClick(fila);
        })
      );
      if (alClick) tr.addEventListener("click", () => alClick(fila));
    });
    if (totales) {
      tfoot.innerHTML = `<tr>${columnas
        .map((c, i) => {
          if (c.total) {
            const t = sumBy(lista, (f) => valorDe(c, f));
            return `<td class="der num">${c.formato ? c.formato(t, null) : fmtNum(t)}</td>`;
          }
          return `<td>${i === 0 ? "Totales" : ""}</td>`;
        })
        .join("")}${acciones.length ? "<td></td>" : ""}</tr>`;
    }
    mas.innerHTML = lista.length > limite ? `<button class="btn btn-fantasma">Mostrar ${Math.min(porPagina, lista.length - limite)} más (de ${lista.length - limite})</button>` : "";
    mas.querySelector("button")?.addEventListener("click", () => {
      limite += porPagina;
      pintar();
    });
  }

  contenedor.querySelector(".buscador input")?.addEventListener(
    "input",
    debounce((e) => {
      texto = e.target.value;
      limite = porPagina;
      pintar();
    }, 120)
  );
  pintar();
  const api = {
    setFilas(nuevas) {
      datos = nuevas;
      pintar();
    },
    filtrados,
    // Tabla completa (todas las filas filtradas, sin botones) para imprimir.
    htmlImpresion() {
      const lista = filtrados();
      const cab = `<tr>${columnas.map((c) => `<th class="${c.alinear === "der" ? "der" : ""}">${esc(c.titulo)}</th>`).join("")}</tr>`;
      const cuerpo = lista.length
        ? lista.map((f) => `<tr class="${filaClase ? filaClase(f) : ""}">${columnas.map((c) => { const v = valorDe(c, f); return `<td class="${c.alinear === "der" ? "der num" : ""} ${c.clase || ""}">${(c.formato ? c.formato(v, f) : esc(v)) ?? ""}</td>`; }).join("")}</tr>`).join("")
        : `<tr><td colspan="${columnas.length}" class="vacio">${esc(vacio)}</td></tr>`;
      const pie = totales && lista.length
        ? `<tfoot><tr>${columnas.map((c, i) => { if (!c.total) return `<td>${i === 0 ? "Totales" : ""}</td>`; const t = sumBy(lista, (f) => valorDe(c, f)); return `<td class="der num">${c.formato ? c.formato(t, null) : fmtNum(t)}</td>`; }).join("")}</tr></tfoot>`
        : "";
      return `<table class="tabla"><thead>${cab}</thead><tbody>${cuerpo}</tbody>${pie}</table>`;
    },
  };
  const wrap = contenedor.querySelector(".tabla-wrap");
  if (wrap) wrap._tabla = api;
  return api;
}

export function kpis(lista) {
  return `<div class="kpis">${lista
    .map(
      (k) => `
      <div class="kpi ${k.tono ? `kpi-${k.tono}` : ""}">
        <div class="kpi-icono">${icon(k.icono || "chart")}</div>
        <div class="kpi-cuerpo">
          <span class="kpi-titulo">${esc(k.titulo)}</span>
          <strong class="kpi-valor">${k.valor}</strong>
          ${k.detalle ? `<span class="kpi-detalle">${k.detalle}</span>` : ""}
        </div>
      </div>`
    )
    .join("")}</div>`;
}

export function encabezado(titulo, subtitulo = "", acciones = "") {
  return `
    <div class="vista-encabezado">
      <div>
        <h1>${esc(titulo)}</h1>
        ${subtitulo ? `<p class="subtitulo">${subtitulo}</p>` : ""}
      </div>
      <div class="vista-acciones">${acciones}</div>
    </div>`;
}

export function boton(texto, { icono, clase = "btn-secundario", accion = "", titulo = "" } = {}) {
  return `<button class="btn ${clase}" ${accion ? `data-accion="${esc(accion)}"` : ""} ${titulo ? `title="${esc(titulo)}"` : ""}>${icono ? icon(icono) : ""}<span>${esc(texto)}</span></button>`;
}

export function estadoVacio(titulo, texto, accionHtml = "") {
  return `<div class="estado-vacio">${icon("layers", "grande")}<h3>${esc(titulo)}</h3><p>${esc(texto)}</p>${accionHtml}</div>`;
}

export function cargando(texto = "Cargando…") {
  return `<div class="cargando"><span class="spinner"></span><span>${esc(texto)}</span></div>`;
}

export function insignia(texto, tono = "neutro") {
  return `<span class="insignia insignia-${tono}">${esc(texto)}</span>`;
}

export function abrirFormulario({ titulo, campos, valores = {}, ancho = "md", alGuardar, textoGuardar = "Guardar", extra = "", alMontar }) {
  const form = el(`<form class="form-grid" novalidate>${renderCampos(campos, valores)}${extra}</form>`);
  conectarCampos(form);
  const modal = abrirModal({
    titulo,
    ancho,
    contenido: form,
    acciones: [
      { texto: "Cancelar" },
      {
        texto: textoGuardar,
        clase: "btn-primario",
        icono: "check",
        onClick: async () => {
          const datos = leerCampos(form, campos);
          await alGuardar(datos, form);
        },
      },
    ],
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    modal.overlay.querySelector(".btn-primario")?.click();
  });
  alMontar?.(form, modal);
  return modal;
}

export function vistaABM(contenedor, ctx, cfg) {
  const { titulo, subtitulo = "", ruta, campos, columnas, ordenar, normalizarAntes, despues, accionesExtra = "", alAccion, filtro, antesDeEliminar, anchoModal = "md", tituloRegistro = "registro", validarDuplicado, permisoCrear = "crear", permisoEditar = "editar", imprimible = true, tipoImpresion = "listado", extraForm, alMontarForm } = cfg;
  const puede = (p) => (ctx.puede ? ctx.puede(p) : true);
  contenedor.innerHTML = `${encabezado(titulo, subtitulo, `${accionesExtra}${imprimible && puede("imprimir") ? boton("Imprimir", { icono: "printer", accion: "imprimir-lista" }) : ""}${puede(permisoCrear) ? boton("Nuevo", { icono: "plus", clase: "btn-primario", accion: "nuevo" }) : ""}`)}<div class="card" data-tabla>${cargando()}</div>`;
  let tabla;
  let filas = [];
  const cargar = async () => {
    filas = await ctx.db.listar(ruta());
    if (filtro) filas = filas.filter(filtro);
    if (ordenar) filas.sort(ordenar);
    if (!tabla) {
      tabla = renderTabla(contenedor.querySelector("[data-tabla]"), {
        columnas,
        filas,
        acciones: [
          ...(puede(permisoEditar) ? [{ icono: "edit", titulo: "Editar", onClick: (f) => editar(f) }] : []),
          ...(puede("eliminar") ? [{ icono: "trash", titulo: "Eliminar (a la papelera)", peligro: true, onClick: (f) => eliminar(f) }] : []),
        ],
        alClick: (f) => (puede(permisoEditar) ? editar(f) : null),
      });
    } else tabla.setFilas(filas);
  };
  const editar = (fila = null) => {
    const camposVista = typeof campos === "function" ? campos(fila) : campos;
    abrirFormulario({
      titulo: fila ? `Editar ${tituloRegistro}` : `Nuevo ${tituloRegistro}`,
      campos: camposVista,
      valores: fila || {},
      ancho: anchoModal,
      extra: extraForm ? extraForm(fila) : "",
      alMontar: alMontarForm ? (form, modal) => alMontarForm(form, fila, modal) : undefined,
      alGuardar: async (datos, form) => {
        const final = normalizarAntes ? await normalizarAntes(datos, fila, filas, form) : datos;
        if (validarDuplicado) {
          const msg = await validarDuplicado(final, fila, filas);
          if (msg) throw new Error(msg);
        }
        const id = await ctx.db.guardar(ruta(), final, fila?.id);
        await despues?.({ ...final, id }, fila);
        toast("Guardado correctamente.");
        await cargar();
      },
    });
  };
  const eliminar = async (fila) => {
    if (antesDeEliminar) {
      const msg = await antesDeEliminar(fila);
      if (msg === true) return;
      if (msg) return toast(msg, "aviso", 6000);
    }
    const motivo = await pedirMotivo(`¿Enviar este ${tituloRegistro} a la papelera? Un usuario autorizado puede restaurarlo; sólo un administrador puede borrarlo definitivamente.`);
    if (motivo === null) return;
    await ctx.db.eliminar(ruta(), fila.id, fila.razonSocial || fila.nombre || fila.descripcion || "", motivo);
    toast("Registro enviado a la papelera.");
    await cargar();
  };
  contenedor.querySelector('[data-accion="nuevo"]')?.addEventListener("click", () => editar());
  contenedor.querySelector('[data-accion="imprimir-lista"]')?.addEventListener("click", async () => {
    const { imprimirVista } = await import("./imprimir.js");
    imprimirVista(ctx, contenedor, { titulo, tipo: tipoImpresion });
  });
  contenedor.querySelectorAll(".vista-acciones [data-accion]").forEach((b) => {
    if (b.dataset.accion !== "nuevo" && b.dataset.accion !== "imprimir-lista") b.addEventListener("click", () => alAccion?.(b.dataset.accion, { recargar: cargar, filas: () => filas }));
  });
  cargar().catch((e) => {
    contenedor.querySelector("[data-tabla]").innerHTML = estadoVacio("No se pudo cargar", traducirError(e));
  });
  return { recargar: cargar, editar };
}
