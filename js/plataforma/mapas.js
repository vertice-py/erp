// Google Maps (opcional). Sólo se carga si un administrador activó la integración con su clave de
// navegador. Sin clave, todo sigue funcionando con la dirección escrita y un enlace a Google Maps.
// Ubicación guardada en cada registro: ubicacion = { lat, lng, direccionNormalizada }.
import { icon, abrirModal, toast } from "../ui.js";
import { esc } from "../utils.js";
import { integracionDeTipo, configCompleta } from "./integraciones.js";

let cargaMaps = null;

export async function configMaps(ctx) {
  const integ = await integracionDeTipo(ctx, "googleMaps");
  const cfg = configCompleta("googleMaps", integ?.config);
  return integ && cfg.clave ? cfg : null;
}

export function enlaceGoogleMaps(ubicacion, direccion = "") {
  const q = ubicacion?.lat != null && ubicacion?.lng != null ? `${ubicacion.lat},${ubicacion.lng}` : String(direccion || ubicacion?.direccionNormalizada || "").trim();
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : "";
}

/** Carga la API de Maps JavaScript una sola vez. Devuelve el objeto google.maps. */
export function cargarMaps(clave) {
  if (globalThis.google?.maps?.Map) return Promise.resolve(globalThis.google.maps);
  if (cargaMaps) return cargaMaps;
  cargaMaps = new Promise((resolve, reject) => {
    const cb = `__mapsListo_${Date.now()}`;
    globalThis[cb] = () => {
      delete globalThis[cb];
      resolve(globalThis.google.maps);
    };
    // La API avisa los errores de clave por esta función global.
    globalThis.gm_authFailure = () => reject(new Error("Google rechazó la clave de Maps (revisá que esté habilitada para Maps JavaScript API y restringida a este sitio)."));
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(clave)}&v=weekly&language=es&region=PY&loading=async&callback=${cb}`;
    s.async = true;
    s.onerror = () => {
      cargaMaps = null;
      reject(new Error("No se pudo cargar Google Maps (¿sin conexión?)."));
    };
    document.head.appendChild(s);
  });
  return cargaMaps;
}

function marcador(maps, mapa, posicion, opciones = {}) {
  return new maps.Marker({ map: mapa, position: posicion, ...opciones });
}

/** Mapa chico (sólo lectura) para la ficha de un registro. */
export async function mapaChico(contenedor, ctx, ubicacion, { titulo = "", direccion = "" } = {}) {
  const enlace = enlaceGoogleMaps(ubicacion, direccion);
  const cfg = await configMaps(ctx).catch(() => null);
  if (!cfg || ubicacion?.lat == null) {
    contenedor.innerHTML = enlace ? `<a class="btn btn-fantasma btn-chico" href="${esc(enlace)}" target="_blank" rel="noopener">${icon("pin")}<span>Ver en Google Maps</span></a>` : "";
    return;
  }
  contenedor.innerHTML = `<div class="mapa-chico" role="img" aria-label="Mapa de ubicación"></div><a class="ayuda" href="${esc(enlace)}" target="_blank" rel="noopener">${icon("pin")} Abrir en Google Maps</a>`;
  try {
    const maps = await cargarMaps(cfg.clave);
    const pos = { lat: Number(ubicacion.lat), lng: Number(ubicacion.lng) };
    const mapa = new maps.Map(contenedor.querySelector(".mapa-chico"), { center: pos, zoom: 15, disableDefaultUI: true, gestureHandling: "cooperative", ...(cfg.mapId ? { mapId: cfg.mapId } : {}) });
    marcador(maps, mapa, pos, { title: titulo });
  } catch (e) {
    contenedor.querySelector(".mapa-chico").outerHTML = `<span class="ayuda">${esc(e.message)}</span>`;
  }
}

/**
 * Elige una ubicación: busca la dirección (Geocoding) o se marca a mano en el mapa.
 * Resuelve { lat, lng, direccionNormalizada } o null si se cancela. Sin clave, pide sólo la dirección.
 */
export async function elegirUbicacion(ctx, { direccion = "", ubicacion = null, titulo = "Ubicación" } = {}) {
  const cfg = await configMaps(ctx).catch(() => null);
  if (!cfg) {
    toast("Google Maps no está configurado: se guarda sólo la dirección escrita. Un administrador lo activa en Plataforma → Integraciones.", "aviso", 7000);
    return null;
  }
  const maps = await cargarMaps(cfg.clave);
  return new Promise((resolve) => {
    let elegido = ubicacion?.lat != null ? { lat: Number(ubicacion.lat), lng: Number(ubicacion.lng), direccionNormalizada: ubicacion.direccionNormalizada || direccion } : null;
    let terminado = false;
    const modal = abrirModal({
      titulo,
      ancho: "lg",
      contenido: `
        <div class="mapa-buscador"><input type="search" value="${esc(direccion)}" placeholder="Calle, número, ciudad" aria-label="Dirección"><button class="btn btn-secundario" data-buscar>${icon("search")}<span>Buscar</span></button></div>
        <div class="mapa-grande" role="application" aria-label="Mapa: hacé clic para marcar la ubicación"></div>
        <p class="ayuda" data-texto>${elegido ? esc(elegido.direccionNormalizada || `${elegido.lat}, ${elegido.lng}`) : "Buscá la dirección o hacé clic en el mapa para marcar el lugar."}</p>`,
      acciones: [
        { texto: "Cancelar", clase: "btn-secundario", onClick: () => { terminado = true; resolve(null); } },
        { texto: "Usar esta ubicación", clase: "btn-primario", icono: "check", onClick: () => { if (!elegido) throw new Error("Marcá un punto en el mapa."); terminado = true; resolve(elegido); } },
      ],
      alCerrar: () => { if (!terminado) resolve(null); },
    });
    const raiz = modal.cuerpo;
    const div = raiz.querySelector(".mapa-grande");
    const texto = raiz.querySelector("[data-texto]");
    const centro = elegido || { lat: Number(cfg.centroLat) || -25.2867, lng: Number(cfg.centroLng) || -57.647 };
    const mapa = new maps.Map(div, { center: centro, zoom: elegido ? 16 : 12, streetViewControl: false, ...(cfg.mapId ? { mapId: cfg.mapId } : {}) });
    let pin = elegido ? marcador(maps, mapa, centro, { draggable: true }) : null;
    const geocoder = new maps.Geocoder();
    const fijar = (lat, lng, dir) => {
      elegido = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, direccionNormalizada: dir || elegido?.direccionNormalizada || "" };
      if (!pin) {
        pin = marcador(maps, mapa, { lat, lng }, { draggable: true });
        pin.addListener("dragend", (ev) => inverso(ev.latLng.lat(), ev.latLng.lng()));
      } else pin.setPosition({ lat, lng });
      texto.textContent = elegido.direccionNormalizada || `${elegido.lat}, ${elegido.lng}`;
    };
    const inverso = (lat, lng) => {
      fijar(lat, lng, "");
      geocoder.geocode({ location: { lat, lng } }).then((r) => { if (r.results?.[0]) fijar(lat, lng, r.results[0].formatted_address); }).catch(() => {});
    };
    pin?.addListener("dragend", (ev) => inverso(ev.latLng.lat(), ev.latLng.lng()));
    mapa.addListener("click", (ev) => inverso(ev.latLng.lat(), ev.latLng.lng()));
    raiz.querySelector("[data-buscar]").addEventListener("click", async () => {
      const q = raiz.querySelector(".mapa-buscador input").value.trim();
      if (!q) return;
      try {
        const r = await geocoder.geocode({ address: q, region: "py" });
        const g = r.results?.[0];
        if (!g) throw new Error("No se encontró esa dirección.");
        const p = g.geometry.location;
        mapa.setCenter(p);
        mapa.setZoom(17);
        fijar(p.lat(), p.lng(), g.formatted_address);
      } catch (e) {
        toast(/REQUEST_DENIED|not authorized|Geocoding/i.test(String(e?.message || e)) ? "La búsqueda de direcciones necesita habilitar «Geocoding API» para esta clave. Mientras tanto, marcá el punto en el mapa." : e.message || String(e), "aviso", 7000);
      }
    });
  });
}

/** Mapa con varios puntos: [{ lat, lng, titulo, subtitulo, color }]. */
export async function mapaDePuntos(contenedor, ctx, puntos) {
  const cfg = await configMaps(ctx).catch(() => null);
  if (!cfg) return false;
  const maps = await cargarMaps(cfg.clave);
  const centro = { lat: Number(cfg.centroLat) || -25.2867, lng: Number(cfg.centroLng) || -57.647 };
  const mapa = new maps.Map(contenedor, { center: centro, zoom: 11, streetViewControl: false, ...(cfg.mapId ? { mapId: cfg.mapId } : {}) });
  const limites = new maps.LatLngBounds();
  const info = new maps.InfoWindow();
  for (const p of puntos) {
    const pos = { lat: Number(p.lat), lng: Number(p.lng) };
    const m = marcador(maps, mapa, pos, { title: p.titulo, label: p.etiqueta ? { text: p.etiqueta, color: "#fff", fontSize: "11px" } : undefined });
    m.addListener("click", () => {
      const d = document.createElement("div");
      d.className = "mapa-info";
      d.innerHTML = `<strong>${esc(p.titulo)}</strong>${p.subtitulo ? `<br><span>${esc(p.subtitulo)}</span>` : ""}`;
      info.setContent(d);
      info.open({ map: mapa, anchor: m });
    });
    limites.extend(pos);
  }
  if (puntos.length > 1) mapa.fitBounds(limites, 40);
  else if (puntos.length === 1) { mapa.setCenter(limites.getCenter()); mapa.setZoom(15); }
  return true;
}

/**
 * Bloque de ubicación para formularios: muestra lo elegido, botón «Elegir en el mapa» y enlace.
 * leerDireccion(): texto de la dirección del formulario. Devuelve { valor } (ubicacion actual).
 */
export function bloqueUbicacion(contenedor, ctx, { ubicacion = null, leerDireccion = () => "", titulo = "Ubicación" } = {}) {
  let actual = ubicacion?.lat != null ? { ...ubicacion } : null;
  const pintar = () => {
    const enlace = enlaceGoogleMaps(actual, leerDireccion());
    contenedor.innerHTML = `
      <div class="bloque-ubicacion">
        <span class="ayuda">${icon("pin")} ${actual ? esc(actual.direccionNormalizada || `${actual.lat}, ${actual.lng}`) : "Sin ubicación en el mapa"}</span>
        <div class="bloque-ubicacion-acciones">
          <button type="button" class="btn btn-secundario btn-chico" data-elegir>${icon("map")}<span>${actual ? "Cambiar" : "Elegir en el mapa"}</span></button>
          ${actual ? `<button type="button" class="btn btn-fantasma btn-chico" data-quitar>${icon("x")}<span>Quitar</span></button>` : ""}
          ${enlace ? `<a class="btn btn-fantasma btn-chico" href="${esc(enlace)}" target="_blank" rel="noopener">${icon("link")}<span>Google Maps</span></a>` : ""}
        </div>
      </div>`;
    contenedor.querySelector("[data-elegir]").addEventListener("click", async () => {
      try {
        const r = await elegirUbicacion(ctx, { direccion: leerDireccion(), ubicacion: actual, titulo });
        if (r) { actual = r; pintar(); }
      } catch (e) {
        toast(e.message || String(e), "error", 7000);
      }
    });
    contenedor.querySelector("[data-quitar]")?.addEventListener("click", () => { actual = null; pintar(); });
  };
  pintar();
  return { get valor() { return actual; } };
}
