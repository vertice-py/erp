// Cierre automático de sesión: por inactividad (con aviso previo y botón «Seguir conectado») y por
// duración máxima. Se sincroniza entre pestañas: actividad en una pestaña mantiene viva la sesión en
// todas, y el cierre en una cierra todas. Configurable por empresa en Plataforma → Sesión.

export const SESION_DEFECTO = { inactividadMin: 30, avisoSeg: 60, maxHoras: 12 };

const CLAVE_ACTIVIDAD = "p02:sesion:actividad";
const CLAVE_INICIO = "p02:sesion:inicio";
const CLAVE_CIERRE = "p02:sesion:cierre";
export const CLAVE_MOTIVO = "p02:sesion:motivo";

export function configSesion(params) {
  const s = { ...SESION_DEFECTO, ...(params?.sesion || {}) };
  return {
    inactividadMin: Math.min(480, Math.max(1, Number(s.inactividadMin) || SESION_DEFECTO.inactividadMin)),
    avisoSeg: Math.min(300, Math.max(10, Number(s.avisoSeg) || SESION_DEFECTO.avisoSeg)),
    maxHoras: Math.min(72, Math.max(1, Number(s.maxHoras) || SESION_DEFECTO.maxHoras)),
  };
}

/** Decide qué corresponde según los tiempos (función pura, se prueba con node). */
export function evaluarSesion({ ahora, ultimaActividad, inicio }, cfg) {
  const inactivoMs = ahora - ultimaActividad;
  const limite = cfg.inactividadMin * 60_000;
  if (ahora - inicio >= cfg.maxHoras * 3_600_000) return { accion: "cerrar", motivo: "duracion" };
  if (inactivoMs >= limite) return { accion: "cerrar", motivo: "inactividad" };
  if (inactivoMs >= limite - cfg.avisoSeg * 1000) return { accion: "avisar", restanteSeg: Math.ceil((limite - inactivoMs) / 1000) };
  return { accion: "nada" };
}

const leerNum = (k) => Number(localStorage.getItem(k) || 0);

let control = null;

/**
 * Inicia el control. obtenerConfig(): { inactividadMin, avisoSeg, maxHoras }. alExpirar(motivo): cierra
 * sesión y limpia datos. Devuelve una función para detenerlo.
 */
export function iniciarControlSesion({ obtenerConfig, alExpirar }) {
  detenerControlSesion();
  const ahora = Date.now();
  if (!leerNum(CLAVE_INICIO)) localStorage.setItem(CLAVE_INICIO, String(ahora));
  localStorage.setItem(CLAVE_ACTIVIDAD, String(ahora));
  let ultimaEscritura = ahora;
  let aviso = null;
  let cerrando = false;
  const canal = "BroadcastChannel" in globalThis ? new BroadcastChannel("p02-sesion") : null;

  const registrarActividad = () => {
    const t = Date.now();
    if (t - ultimaEscritura < 5000) return; // no escribir a cada movimiento del mouse
    ultimaEscritura = t;
    localStorage.setItem(CLAVE_ACTIVIDAD, String(t));
    if (aviso) quitarAviso();
  };
  const eventos = ["pointerdown", "keydown", "wheel", "touchstart", "mousemove", "scroll"];
  for (const ev of eventos) document.addEventListener(ev, registrarActividad, { passive: true, capture: true });

  const quitarAviso = () => {
    aviso?.remove();
    aviso = null;
  };
  const mostrarAviso = (seg) => {
    if (!aviso) {
      aviso = document.createElement("div");
      aviso.className = "aviso-sesion";
      aviso.setAttribute("role", "alertdialog");
      aviso.innerHTML = `<p>Por inactividad, tu sesión se cierra en <strong data-seg></strong> segundos.</p><button class="btn btn-primario" data-seguir>Seguir conectado</button>`;
      aviso.querySelector("[data-seguir]").addEventListener("click", () => {
        ultimaEscritura = 0;
        registrarActividad();
      });
      document.body.appendChild(aviso);
      aviso.querySelector("[data-seguir]").focus();
    }
    aviso.querySelector("[data-seg]").textContent = String(Math.max(0, seg));
  };

  const cerrar = async (motivo, avisarOtras = true) => {
    if (cerrando) return;
    cerrando = true;
    // Avisar a las otras pestañas ANTES de cerrar el canal (después ya no se puede publicar).
    if (avisarOtras) {
      try { localStorage.setItem(CLAVE_CIERRE, `${Date.now()}|${motivo}`); } catch { /* sin almacenamiento */ }
      try { canal?.postMessage({ tipo: "cerrar", motivo }); } catch { /* canal cerrado */ }
    }
    detenerControlSesion();
    localStorage.removeItem(CLAVE_INICIO);
    localStorage.removeItem(CLAVE_ACTIVIDAD);
    sessionStorage.setItem(CLAVE_MOTIVO, motivo);
    try {
      await alExpirar(motivo);
    } finally {
      location.reload();
    }
  };

  const revisar = () => {
    const r = evaluarSesion({ ahora: Date.now(), ultimaActividad: leerNum(CLAVE_ACTIVIDAD) || Date.now(), inicio: leerNum(CLAVE_INICIO) || Date.now() }, obtenerConfig());
    if (r.accion === "cerrar") cerrar(r.motivo);
    else if (r.accion === "avisar") mostrarAviso(r.restanteSeg);
    else quitarAviso();
  };
  const reloj = setInterval(revisar, 1000);
  const alStorage = (e) => {
    if (e.key === CLAVE_CIERRE && e.newValue) cerrar(e.newValue.split("|")[1] || "inactividad", false);
    if (e.key === CLAVE_ACTIVIDAD) quitarAviso();
  };
  addEventListener("storage", alStorage);
  if (canal) canal.onmessage = (m) => { if (m.data?.tipo === "cerrar") cerrar(m.data.motivo, false); };

  control = () => {
    clearInterval(reloj);
    removeEventListener("storage", alStorage);
    for (const ev of eventos) document.removeEventListener(ev, registrarActividad, { capture: true });
    canal?.close();
    quitarAviso();
  };
  return control;
}

export function detenerControlSesion() {
  control?.();
  control = null;
}

/** Al cerrar sesión a mano: olvida el inicio para que la próxima sesión cuente de cero. */
export function olvidarSesion() {
  detenerControlSesion();
  localStorage.removeItem(CLAVE_INICIO);
  localStorage.removeItem(CLAVE_ACTIVIDAD);
  sessionStorage.removeItem(CLAVE_MOTIVO);
}

export function mensajeMotivo() {
  // Se conserva hasta el próximo ingreso (olvidarSesion), para que se vea también después de recargar.
  const m = sessionStorage.getItem(CLAVE_MOTIVO);
  if (!m) return "";
  return m === "duracion" ? "Tu sesión se cerró porque superó la duración máxima permitida. Ingresá de nuevo." : "Tu sesión se cerró por inactividad. Ingresá de nuevo.";
}
