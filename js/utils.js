export const MESES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

export function calcularDV(ruc, base = 11) {
  const limpio = String(ruc ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!limpio) return null;
  let numerico = "";
  for (const ch of limpio) numerico += /[0-9]/.test(ch) ? ch : String(ch.charCodeAt(0));
  let k = 2;
  let total = 0;
  for (let i = numerico.length - 1; i >= 0; i--) {
    total += Number(numerico[i]) * k;
    k = k >= base ? 2 : k + 1;
  }
  const resto = total % 11;
  return resto > 1 ? 11 - resto : 0;
}

export function separarRuc(texto) {
  const t = String(texto ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!t) return { ruc: "", dv: null, dvIngresado: null };
  const [ruc, dvTxt] = t.split("-");
  const rucLimpio = ruc.replace(/\./g, "");
  const dvIngresado = dvTxt !== undefined && dvTxt !== "" ? Number(dvTxt) : null;
  return { ruc: rucLimpio, dv: calcularDV(rucLimpio), dvIngresado };
}

export function formatearRuc(ruc, dv) {
  if (!ruc) return "";
  return dv === null || dv === undefined || dv === "" ? String(ruc) : `${ruc}-${dv}`;
}

const formatos = new Map();
function formateador(dec) {
  if (!formatos.has(dec)) {
    formatos.set(dec, new Intl.NumberFormat("es-PY", { minimumFractionDigits: dec, maximumFractionDigits: dec }));
  }
  return formatos.get(dec);
}

export function fmtNum(n, dec = 0) {
  const v = Number(n);
  return formateador(dec).format(Number.isFinite(v) ? v : 0);
}

export function fmtGs(n, dec = 0) {
  return `Gs. ${fmtNum(n, dec)}`;
}

export function fmtMoneda(n, simbolo = "Gs.", dec = 0) {
  return `${simbolo} ${fmtNum(n, dec)}`;
}

export function parseNum(valor) {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : 0;
  const t = String(valor ?? "").trim().replace(/\s|Gs\.?|US\$|R\$|\$|€/gi, "");
  if (!t) return 0;
  let normal = t;
  if (t.includes(",")) normal = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) normal = t.replace(/\./g, "");
  const n = Number(normal);
  return Number.isFinite(n) ? n : 0;
}

export function redondear(n, dec = 0) {
  const f = 10 ** dec;
  return Math.round((Number(n) || 0) * f) / f;
}

export function calcularIVA(montoIncluido, tasa) {
  const monto = Number(montoIncluido) || 0;
  const t = Number(tasa) || 0;
  if (!monto || !t) return { gravada: monto, iva: 0 };
  const iva = Math.round((monto * t) / (100 + t));
  return { gravada: monto - iva, iva };
}

export function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function periodoActual() {
  return hoyISO().slice(0, 7);
}

export function periodoDeFecha(fechaISO) {
  return String(fechaISO || "").slice(0, 7);
}

export function fmtFecha(fechaISO) {
  if (!fechaISO) return "";
  const [a, m, d] = String(fechaISO).slice(0, 10).split("-");
  // Se escapa: el resultado suele ir directo a HTML y el dato puede venir alterado.
  return esc(d ? `${d}/${m}/${a}` : String(fechaISO));
}

export function fmtFechaHora(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(String(iso));
  return d.toLocaleString("es-PY", { dateStyle: "short", timeStyle: "short" });
}

export function fmtPeriodo(periodo) {
  if (!periodo) return "";
  const [a, m] = String(periodo).split("-");
  return esc(`${MESES[Number(m) - 1] ?? m} ${a ?? ""}`.trim());
}

export function sumarMeses(periodo, n) {
  const [a, m] = periodo.split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function diasEntre(desdeISO, hastaISO) {
  const a = new Date(`${desdeISO}T00:00:00`);
  const b = new Date(`${hastaISO}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

export function normalizarNroComprobante(valor) {
  const t = String(valor ?? "").trim();
  const partes = t.split(/[-\s/]/).filter(Boolean);
  if (partes.length === 3 && partes.every((p) => /^\d+$/.test(p))) {
    return `${partes[0].padStart(3, "0")}-${partes[1].padStart(3, "0")}-${partes[2].padStart(7, "0")}`;
  }
  const solo = t.replace(/\D/g, "");
  if (solo.length === 13) return `${solo.slice(0, 3)}-${solo.slice(3, 6)}-${solo.slice(6)}`;
  return t;
}

export function validarNroComprobante(valor) {
  return /^\d{3}-\d{3}-\d{7}$/.test(String(valor ?? ""));
}

export function validarTimbrado(valor) {
  return /^\d{8}$/.test(String(valor ?? ""));
}

export function esc(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function sumBy(lista, campo) {
  const f = typeof campo === "function" ? campo : (x) => x[campo];
  return lista.reduce((acc, x) => acc + (Number(f(x)) || 0), 0);
}

export function groupBy(lista, campo) {
  const f = typeof campo === "function" ? campo : (x) => x[campo];
  return lista.reduce((acc, x) => {
    const k = f(x);
    (acc[k] ||= []).push(x);
    return acc;
  }, {});
}

export function toCSV(filas, columnas, separador = ";", conEncabezado = true) {
  const celda = (v) => {
    const t = v === null || v === undefined ? "" : String(v);
    return /["\n\r]/.test(t) || t.includes(separador) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const lineas = [];
  if (conEncabezado) lineas.push(columnas.map((c) => celda(c.titulo ?? c.campo)).join(separador));
  for (const f of filas) {
    lineas.push(columnas.map((c) => celda(typeof c.valor === "function" ? c.valor(f) : f[c.campo])).join(separador));
  }
  return lineas.join("\r\n");
}

export function parseCSV(texto) {
  const limpio = texto.replace(/^﻿/, "");
  const primera = limpio.split(/\r?\n/)[0] ?? "";
  const sep = (primera.match(/;/g) || []).length >= (primera.match(/,/g) || []).length ? ";" : ",";
  const filas = [];
  let fila = [];
  let celda = "";
  let comillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const ch = limpio[i];
    if (comillas) {
      if (ch === '"' && limpio[i + 1] === '"') { celda += '"'; i++; }
      else if (ch === '"') comillas = false;
      else celda += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) { fila.push(celda); celda = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && limpio[i + 1] === "\n") i++;
      fila.push(celda);
      if (fila.some((x) => x.trim() !== "")) filas.push(fila);
      fila = [];
      celda = "";
    } else celda += ch;
  }
  fila.push(celda);
  if (fila.some((x) => x.trim() !== "")) filas.push(fila);
  return filas;
}

export function descargar(nombre, contenido, mime = "text/plain;charset=utf-8") {
  const blob = contenido instanceof Blob ? contenido : new Blob([contenido], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function descargarCSV(nombre, csv) {
  descargar(nombre, "﻿" + csv, "text/csv;charset=utf-8");
}

export function descargarJSON(nombre, datos) {
  descargar(nombre, JSON.stringify(datos, null, 2), "application/json");
}

export function leerArchivoBase64(archivo) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => {
      const [cabecera, base64] = String(lector.result).split(",");
      const mime = cabecera.match(/data:(.*?);/)?.[1] || archivo.type || "application/octet-stream";
      resolve({ base64, mime, nombre: archivo.name });
    };
    lector.onerror = () => reject(lector.error);
    lector.readAsDataURL(archivo);
  });
}

export function leerArchivoTexto(archivo) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result));
    lector.onerror = () => reject(lector.error);
    lector.readAsText(archivo, "utf-8");
  });
}

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function crearZip(archivos) {
  const enc = new TextEncoder();
  const partes = [];
  const central = [];
  let offset = 0;
  const ahora = new Date();
  const hora = (ahora.getHours() << 11) | (ahora.getMinutes() << 5) | (ahora.getSeconds() >> 1);
  const fecha = ((ahora.getFullYear() - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate();
  for (const a of archivos) {
    const nombre = enc.encode(a.nombre);
    const datos = typeof a.datos === "string" ? enc.encode(a.datos) : a.datos;
    const crc = crc32(datos);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, hora, true);
    local.setUint16(12, fecha, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, datos.length, true);
    local.setUint32(22, datos.length, true);
    local.setUint16(26, nombre.length, true);
    local.setUint16(28, 0, true);
    partes.push(new Uint8Array(local.buffer), nombre, datos);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, hora, true);
    cd.setUint16(14, fecha, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, datos.length, true);
    cd.setUint32(24, datos.length, true);
    cd.setUint16(28, nombre.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nombre);
    offset += 30 + nombre.length + datos.length;
  }
  const tamCentral = central.reduce((a, p) => a + p.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true);
  fin.setUint32(16, offset, true);
  return new Blob([...partes, ...central, new Uint8Array(fin.buffer)], { type: "application/zip" });
}

export function compararCuentas(a, b) {
  const pa = String(a).split(".");
  const pb = String(b).split(".");
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    const na = Number(pa[i]);
    const nb = Number(pb[i]);
    if (na !== nb && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

export function nivelCuenta(codigo) {
  return String(codigo).split(".").length;
}

export function cuentaPadre(codigo) {
  const p = String(codigo).split(".");
  return p.length > 1 ? p.slice(0, -1).join(".") : null;
}
