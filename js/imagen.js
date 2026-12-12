// Imágenes sin Firebase Storage: se procesan en el navegador y se guardan como texto (data URL) en
// Firestore.
//  - Fotos (productos, adjuntos): se achican al lado máximo configurado, se pasan a WebP (o JPEG si el
//    navegador no codifica WebP), se les pone la marca de agua de la empresa si está activa, y quedan
//    por debajo de ~600 KB (un documento de Firestore admite 1 MiB y el texto base64 ocupa un 33 % más).
//  - Una miniatura de 320 px (≤ 30 KB) va dentro del registro que la usa (lista rápida); la imagen grande
//    vive en su propio documento de "imagenes" y se pide sólo cuando hace falta.
//  - "imagenesIndice" guarda los datos livianos de cada imagen (sin la imagen grande) para la galería.
//  - Logos, pies y firmas se siguen guardando como PNG (necesitan transparencia y nunca llevan marca).

const LIMITE_BYTES = 700 * 1024; // PNG de logos y firmas
const LIMITE_FOTO_CARACTERES = 800_000; // ≈ 600 KB binarios en base64
const LIMITE_MINI_CARACTERES = 40_000; // ≈ 30 KB

export const CONFIG_IMAGENES_DEFECTO = {
  maxLado: 1600,
  calidad: 0.72,
  guardarOriginal: false,
  marcaAgua: { activa: false, tipo: "texto", texto: "", logoId: "", posicion: "abajo-derecha", opacidad: 0.35, tamano: 0.06 },
};

export function configImagenes(params) {
  const c = params?.imagenes || {};
  return { ...CONFIG_IMAGENES_DEFECTO, ...c, marcaAgua: { ...CONFIG_IMAGENES_DEFECTO.marcaAgua, ...(c.marcaAgua || {}) } };
}

function cargarImagen(fuente) {
  return new Promise((resolve, reject) => {
    const esArchivo = typeof fuente !== "string";
    const url = esArchivo ? URL.createObjectURL(fuente) : fuente;
    const img = new Image();
    img.onload = () => resolve({ img, liberar: () => esArchivo && URL.revokeObjectURL(url) });
    img.onerror = () => {
      if (esArchivo) URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen. Usá PNG, JPG, WEBP, GIF o SVG."));
    };
    img.src = url;
  });
}

let webpSoportado = null;
export function soportaWebp() {
  if (webpSoportado === null) {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 2;
      webpSoportado = c.toDataURL("image/webp").startsWith("data:image/webp");
    } catch {
      webpSoportado = false;
    }
  }
  return webpSoportado;
}

// Vuelve transparentes los píxeles casi blancos (útil para firmas escaneadas o fotografiadas).
function quitarFondoBlanco(ctx, ancho, alto, umbral) {
  const datos = ctx.getImageData(0, 0, ancho, alto);
  const p = datos.data;
  for (let i = 0; i < p.length; i += 4) {
    const brillo = (p[i] + p[i + 1] + p[i + 2]) / 3;
    if (brillo >= umbral) p[i + 3] = 0;
    else if (brillo > umbral - 40) p[i + 3] = Math.round(p[i + 3] * ((umbral - brillo) / 40));
  }
  ctx.putImageData(datos, 0, 0);
}

// Recorta los márgenes transparentes.
function recortar(canvas) {
  const ctx = canvas.getContext("2d");
  const { width: w, height: h } = canvas;
  const p = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (p[(y * w + x) * 4 + 3] > 10) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return canvas;
  const m = 4;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext("2d").drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/**
 * Convierte un archivo de imagen a PNG (logos, pies de página, firmas).
 * @returns {Promise<{dataUrl:string, ancho:number, alto:number, bytes:number}>}
 */
export async function convertirAPNG(archivo, { maxAncho = 800, maxAlto = 400, quitarFondo = false, umbral = 225, recortarBordes = false } = {}) {
  if (!archivo) throw new Error("Elegí una imagen.");
  if (archivo.type === "application/pdf") throw new Error("Subí la imagen (PNG o JPG), no un PDF.");
  if (archivo.size > 15 * 1024 * 1024) throw new Error("La imagen supera 15 MB.");
  const { img, liberar } = await cargarImagen(archivo);
  try {
    let escala = Math.min(1, maxAncho / (img.naturalWidth || maxAncho), maxAlto / (img.naturalHeight || maxAlto));
    for (let intento = 0; intento < 6; intento++) {
      let canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round((img.naturalWidth || maxAncho) * escala));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || maxAlto) * escala));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      if (quitarFondo) quitarFondoBlanco(ctx, canvas.width, canvas.height, umbral);
      if (recortarBordes || quitarFondo) canvas = recortar(canvas);
      const dataUrl = canvas.toDataURL("image/png");
      const bytes = Math.round((dataUrl.length - 22) * 0.75);
      if (bytes <= LIMITE_BYTES) return { dataUrl, ancho: canvas.width, alto: canvas.height, bytes };
      escala *= 0.75;
    }
    throw new Error("La imagen es demasiado grande incluso reducida. Probá con una más simple.");
  } finally {
    liberar();
  }
}

// ---------- Marca de agua ----------

/** Dibuja la marca de agua sobre un canvas ya pintado con la foto. logoImg: HTMLImageElement o null. */
export function dibujarMarcaAgua(g, ancho, alto, marca, logoImg = null) {
  if (!marca?.activa) return;
  const op = Math.min(0.9, Math.max(0.05, Number(marca.opacidad) || 0.35));
  const tam = Math.min(0.3, Math.max(0.02, Number(marca.tamano) || 0.06));
  const lado = Math.min(ancho, alto);
  g.save();
  g.globalAlpha = op;
  const posiciones = () => {
    if (marca.posicion === "centro") return [[ancho / 2, alto / 2]];
    if (marca.posicion === "mosaico") {
      const paso = Math.max(120, lado * 0.45);
      const lista = [];
      for (let y = paso / 2; y < alto + paso / 2; y += paso) for (let x = paso / 2; x < ancho + paso / 2; x += paso * 1.3) lista.push([x, y]);
      return lista;
    }
    return [[ancho - lado * 0.04, alto - lado * 0.04]]; // abajo-derecha
  };
  const alinear = marca.posicion === "abajo-derecha" ? "derecha" : "centro";
  if (marca.tipo === "logo" && logoImg) {
    const h = lado * tam * 2.2;
    const w = h * ((logoImg.naturalWidth || 1) / (logoImg.naturalHeight || 1));
    for (const [x, y] of posiciones()) g.drawImage(logoImg, alinear === "derecha" ? x - w : x - w / 2, alinear === "derecha" ? y - h : y - h / 2, w, h);
  } else {
    const texto = String(marca.texto || "").trim();
    if (texto) {
      const fuente = Math.max(12, Math.round(lado * tam));
      g.font = `700 ${fuente}px Inter, system-ui, sans-serif`;
      g.textAlign = alinear === "derecha" ? "right" : "center";
      g.textBaseline = alinear === "derecha" ? "bottom" : "middle";
      g.lineWidth = Math.max(1, fuente / 14);
      g.strokeStyle = "rgba(0,0,0,0.55)";
      g.fillStyle = "#ffffff";
      for (const [x, y] of posiciones()) {
        g.save();
        if (marca.posicion === "mosaico") {
          g.translate(x, y);
          g.rotate(-Math.PI / 8);
          g.strokeText(texto, 0, 0);
          g.fillText(texto, 0, 0);
        } else {
          g.strokeText(texto, x, y);
          g.fillText(texto, x, y);
        }
        g.restore();
      }
    }
  }
  g.restore();
}

function lienzo(img, lado) {
  const escala = Math.min(1, lado / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * escala));
  c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * escala));
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff"; // fondo blanco: las fotos no necesitan transparencia
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return { c, g };
}

function codificar(canvas, calidad) {
  const tipo = soportaWebp() ? "image/webp" : "image/jpeg";
  return { dataUrl: canvas.toDataURL(tipo, calidad), formato: tipo };
}

async function cargarLogoMarca(db, marca) {
  if (!marca?.activa || marca.tipo !== "logo" || !marca.logoId || !db) return null;
  const url = await obtenerImagen(db, marca.logoId);
  if (!url) return null;
  const { img } = await cargarImagen(url);
  return img;
}

/**
 * Procesa una foto: tamaño máximo, WebP, marca de agua y miniatura.
 * @param {File|string} fuente archivo o data URL
 * @param {object} cfg resultado de configImagenes(params)
 * @param {{db?:object, marca?:boolean}} opciones marca=false para documentos (facturas, cédulas)
 */
export async function procesarFoto(fuente, cfg = CONFIG_IMAGENES_DEFECTO, { db = null, marca = true } = {}) {
  if (!fuente) throw new Error("Elegí una imagen.");
  if (typeof fuente !== "string") {
    if (!/^image\//.test(fuente.type)) throw new Error("El archivo debe ser una imagen (JPG, PNG o WEBP).");
    if (fuente.size > 25 * 1024 * 1024) throw new Error("La imagen supera 25 MB.");
  }
  const conf = { ...CONFIG_IMAGENES_DEFECTO, ...cfg };
  const marcaCfg = marca ? conf.marcaAgua : null;
  const { img, liberar } = await cargarImagen(fuente);
  try {
    const logo = marcaCfg ? await cargarLogoMarca(db, marcaCfg) : null;
    let lado = Math.max(320, Number(conf.maxLado) || 1600);
    let calidad = Math.min(0.95, Math.max(0.4, Number(conf.calidad) || 0.72));
    let grande = null;
    for (let intento = 0; intento < 8; intento++) {
      const { c, g } = lienzo(img, lado);
      if (marcaCfg) dibujarMarcaAgua(g, c.width, c.height, marcaCfg, logo);
      const r = codificar(c, calidad);
      if (r.dataUrl.length <= LIMITE_FOTO_CARACTERES) {
        grande = { ...r, ancho: c.width, alto: c.height };
        break;
      }
      if (calidad > 0.55) calidad -= 0.08;
      else lado = Math.round(lado * 0.8);
    }
    if (!grande) throw new Error("La imagen es demasiado pesada incluso reducida. Probá con otra foto.");
    // Miniatura (con la misma marca para que no se pueda usar sin ella).
    let mini = "";
    for (const [l, q] of [[320, 0.7], [240, 0.6], [160, 0.55]]) {
      const { c, g } = lienzo(img, l);
      if (marcaCfg) dibujarMarcaAgua(g, c.width, c.height, marcaCfg, logo);
      mini = codificar(c, q).dataUrl;
      if (mini.length <= LIMITE_MINI_CARACTERES) break;
    }
    let original = "";
    if (marcaCfg?.activa && conf.guardarOriginal) {
      // Original sin marca (para poder reprocesar si cambia la marca). También respeta el límite.
      for (let l = lado; l >= 320; l = Math.round(l * 0.8)) {
        const { c } = lienzo(img, l);
        original = codificar(c, calidad).dataUrl;
        if (original.length <= LIMITE_FOTO_CARACTERES) break;
        original = "";
      }
    }
    return { dataUrl: grande.dataUrl, formato: grande.formato, ancho: grande.ancho, alto: grande.alto, bytes: Math.round(grande.dataUrl.length * 0.75), mini, original, conMarca: Boolean(marcaCfg?.activa) };
  } finally {
    liberar();
  }
}

// ---------- Guardar y leer ----------

const cacheImagenes = new Map();

export async function guardarImagen(db, { dataUrl, ancho, alto, bytes }, { tipo, nombre, idAnterior } = {}) {
  const id = await db.guardar("imagenes", { dataUrl, ancho, alto, bytes, tipo: tipo || "", nombre: nombre || "" }, idAnterior || null);
  cacheImagenes.set(id, dataUrl);
  return id;
}

/**
 * Guarda una foto procesada: la grande en "imagenes/{id}" y el índice liviano (miniatura, tamaños,
 * dónde se usa) en "imagenesIndice/{id}". Devuelve { id, mini }.
 */
export async function guardarFoto(db, foto, { empresaId = "", tipo = "foto", nombre = "", usadoEn = "", idAnterior = null } = {}) {
  const id = await db.guardar("imagenes", {
    dataUrl: foto.dataUrl, original: foto.original || "", ancho: foto.ancho, alto: foto.alto, bytes: foto.bytes,
    formato: foto.formato || "", tipo, nombre: String(nombre).slice(0, 120), empresaId, conMarca: Boolean(foto.conMarca),
  }, idAnterior);
  await db.guardar("imagenesIndice", {
    empresaId, tipo, nombre: String(nombre).slice(0, 120), usadoEn: String(usadoEn).slice(0, 160), mini: foto.mini || "",
    ancho: foto.ancho, alto: foto.alto, bytes: foto.bytes, formato: foto.formato || "", conMarca: Boolean(foto.conMarca), tieneOriginal: Boolean(foto.original),
  }, id);
  cacheImagenes.set(id, foto.dataUrl);
  return { id, mini: foto.mini || "" };
}

export async function obtenerImagen(db, id) {
  if (!id) return "";
  if (cacheImagenes.has(id)) return cacheImagenes.get(id);
  try {
    const doc = await db.obtener("imagenes", id);
    const url = doc && !doc.eliminado ? doc.dataUrl || "" : "";
    cacheImagenes.set(id, url);
    return url;
  } catch {
    return "";
  }
}

export async function borrarImagen(db, id) {
  if (!id) return;
  cacheImagenes.delete(id);
  try {
    await db.purgar("imagenes", id, "imagen reemplazada");
    await db.purgar("imagenesIndice", id, "imagen reemplazada");
  } catch {
    /* sin permiso de borrado definitivo: queda huérfana, no afecta */
  }
}

/**
 * Reprocesa imágenes ya guardadas con la configuración actual. Si la imagen tiene el original sin
 * marca, se vuelve a marcar desde el original; si no, sólo se recomprime (no se agrega otra marca
 * encima de la anterior). Devuelve { procesadas, omitidas, ahorroBytes }.
 */
export async function reprocesarImagenes(db, ids, cfg, { alAvanzar } = {}) {
  let procesadas = 0, omitidas = 0, ahorro = 0;
  for (const [i, id] of ids.entries()) {
    alAvanzar?.(i + 1, ids.length);
    const doc = await db.obtener("imagenes", id);
    if (!doc?.dataUrl) { omitidas++; continue; }
    const desdeOriginal = Boolean(doc.original);
    const foto = await procesarFoto(desdeOriginal ? doc.original : doc.dataUrl, cfg, { db, marca: desdeOriginal });
    if (!desdeOriginal) foto.conMarca = Boolean(doc.conMarca);
    if (desdeOriginal) foto.original = doc.original;
    if (!desdeOriginal && foto.dataUrl.length >= doc.dataUrl.length) { omitidas++; continue; }
    ahorro += Math.max(0, Math.round(doc.dataUrl.length * 0.75) - foto.bytes);
    await guardarFoto(db, foto, { empresaId: doc.empresaId || "", tipo: doc.tipo || "foto", nombre: doc.nombre || "", idAnterior: id });
    procesadas++;
  }
  return { procesadas, omitidas, ahorroBytes: ahorro };
}

/**
 * Selector de imagen reutilizable: vista previa, subir (convierte a PNG) y quitar.
 * El valor se guarda al instante en la colección "imagenes"; alCambiar(id) recibe el nuevo id ("" si se quitó).
 */
export async function selectorImagen(contenedor, { db, id = "", tipo = "logo", titulo = "Imagen", ayuda = "", quitarFondo = false, maxAncho = 800, maxAlto = 400, alCambiar, soloLectura = false }) {
  const { icon, toast, confirmar } = await import("./ui.js");
  const { esc } = await import("./utils.js");
  let actual = id;
  const pintar = async () => {
    const url = await obtenerImagen(db, actual);
    contenedor.innerHTML = `
      <div class="selector-imagen">
        <div class="selector-imagen-vista ${tipo === "firma" ? "es-firma" : ""}">${url ? `<img src="${esc(url)}" alt="${esc(titulo)}">` : `<span class="ayuda">${icon("image")} Sin imagen</span>`}</div>
        <div class="selector-imagen-acciones">
          <strong>${esc(titulo)}</strong>
          ${ayuda ? `<small class="ayuda">${esc(ayuda)}</small>` : ""}
          ${soloLectura ? "" : `
          <label class="btn btn-secundario btn-chico">${icon("upload")}<span>${url ? "Cambiar" : "Subir"}</span><input type="file" accept="image/*" hidden></label>
          ${quitarFondo ? `<label class="switch switch-chico"><input type="checkbox" data-fondo checked><span class="switch-pista"></span><span class="switch-texto">Quitar fondo blanco</span></label>` : ""}
          ${url ? `<button type="button" class="btn btn-fantasma btn-chico" data-quitar>${icon("trash")}<span>Quitar</span></button>` : ""}`}
        </div>
      </div>`;
    contenedor.querySelector("input[type=file]")?.addEventListener("change", async (e) => {
      const archivo = e.target.files[0];
      if (!archivo) return;
      try {
        const sinFondo = quitarFondo && contenedor.querySelector("[data-fondo]")?.checked;
        const png = await convertirAPNG(archivo, { maxAncho, maxAlto, quitarFondo: sinFondo, recortarBordes: tipo === "firma" });
        const anterior = actual;
        actual = await guardarImagen(db, png, { tipo, nombre: archivo.name });
        if (anterior) await borrarImagen(db, anterior);
        await alCambiar?.(actual);
        toast(`Imagen guardada como PNG (${png.ancho}×${png.alto}, ${Math.round(png.bytes / 1024)} KB).`);
        pintar();
      } catch (err) {
        toast(err, "error", 6000);
      }
    });
    contenedor.querySelector("[data-quitar]")?.addEventListener("click", async () => {
      if (!(await confirmar("¿Quitar esta imagen?"))) return;
      const anterior = actual;
      actual = "";
      await alCambiar?.("");
      await borrarImagen(db, anterior);
      pintar();
    });
  };
  await pintar();
  return { get id() { return actual; } };
}

/**
 * Selector de FOTO (productos, prendas…): procesa con la configuración de imágenes de la empresa
 * (tamaño, WebP, marca de agua) y guarda grande + miniatura. alCambiar({ id, mini }).
 */
export async function selectorFoto(contenedor, { ctx, id = "", mini = "", tipo = "producto", titulo = "Foto", usadoEn = "", alCambiar, soloLectura = false }) {
  const { icon, toast, confirmar } = await import("./ui.js");
  const { esc } = await import("./utils.js");
  let actual = { id, mini };
  const pintar = () => {
    contenedor.innerHTML = `
      <div class="selector-imagen">
        <div class="selector-imagen-vista">${actual.mini ? `<img src="${esc(actual.mini)}" alt="${esc(titulo)}" data-ampliar>` : `<span class="ayuda">${icon("image")} Sin foto</span>`}</div>
        <div class="selector-imagen-acciones">
          <strong>${esc(titulo)}</strong>
          <small class="ayuda">Se achica y se convierte a WebP${configImagenes(ctx.params).marcaAgua.activa ? " con la marca de agua de la empresa" : ""}.</small>
          ${soloLectura ? "" : `
          <label class="btn btn-secundario btn-chico">${icon("upload")}<span>${actual.id ? "Cambiar" : "Subir"}</span><input type="file" accept="image/*" hidden></label>
          ${actual.id ? `<button type="button" class="btn btn-fantasma btn-chico" data-quitar>${icon("trash")}<span>Quitar</span></button>` : ""}`}
        </div>
      </div>`;
    contenedor.querySelector("[data-ampliar]")?.addEventListener("click", () => verImagen(ctx.db, actual.id, titulo));
    contenedor.querySelector("input[type=file]")?.addEventListener("change", async (e) => {
      const archivo = e.target.files[0];
      if (!archivo) return;
      try {
        const foto = await procesarFoto(archivo, configImagenes(ctx.params), { db: ctx.db, marca: true });
        const anterior = actual.id;
        actual = await guardarFoto(ctx.db, foto, { empresaId: ctx.empresa?.id || "", tipo, nombre: archivo.name, usadoEn });
        if (anterior) await borrarImagen(ctx.db, anterior);
        await alCambiar?.(actual);
        toast(`Foto guardada: ${foto.ancho}×${foto.alto}, ${Math.round(foto.bytes / 1024)} KB${foto.conMarca ? ", con marca de agua" : ""}.`);
        pintar();
      } catch (err) {
        toast(err, "error", 6000);
      }
    });
    contenedor.querySelector("[data-quitar]")?.addEventListener("click", async () => {
      if (!(await confirmar("¿Quitar esta foto?"))) return;
      const anterior = actual.id;
      actual = { id: "", mini: "" };
      await alCambiar?.(actual);
      await borrarImagen(ctx.db, anterior);
      pintar();
    });
  };
  pintar();
  return { get valor() { return actual; } };
}

export async function verImagen(db, id, titulo = "Imagen") {
  if (!id) return;
  const { abrirModal } = await import("./ui.js");
  const { esc } = await import("./utils.js");
  const url = await obtenerImagen(db, id);
  if (!url) return;
  abrirModal({ titulo, ancho: "lg", contenido: `<div class="imagen-ampliada"><img src="${esc(url)}" alt="${esc(titulo)}"></div>` });
}
