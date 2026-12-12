import { APP, PARAMETROS_DEFECTO, APARIENCIA_DEFECTO } from "./config.js";
import { RUTAS, MENU, ROLES_DEFECTO, MODULOS, MODULO_DE_COLECCION, MODULOS_DEFECTO, todosLosPermisos, ROLES_PORTAL, esRolPortal } from "./modulos.js";
import { obtenerConfigFirebase, iniciarFirebase, limpiarConfiguracionesViejas } from "./firebase-config.js";
import { ENTORNO, ES_SANDBOX, HOST_LOCAL } from "./entorno.js";
import { iniciarControlSesion, configSesion, olvidarSesion, mensajeMotivo } from "./plataforma/sesion.js";
import { crearAuth, traducirError } from "./auth.js";
import { db } from "./db.js";
import { icon, toast, estadoVacio, cargando, confirmar } from "./ui.js";
import { esc, periodoActual, sumarMeses } from "./utils.js";

const CLAVE_MODO = "p02:modo";
const CLAVE_EMPRESA = "p02:empresa";
const CLAVE_PERIODO = "p02:periodo";
const CLAVE_APARIENCIA = "p02:apariencia";
// Sólo modo local: permite probar el portal "como" un cliente o proveedor.
export const CLAVE_PORTAL_LOCAL = "p02:portalLocal";

const estado = {
  modo: null,
  fb: null,
  auth: null,
  usuario: null,
  ficha: null,
  esAdmin: false,
  rol: "consulta",
  portal: null, // { rol, terceroId } si quien entra es un cliente o proveedor invitado
  roles: structuredClone(ROLES_DEFECTO),
  permisos: {},
  config: {},
  empresas: [],
  empresa: null,
  periodo: localStorage.getItem(CLAVE_PERIODO) || periodoActual(),
  apariencia: { ...APARIENCIA_DEFECTO },
};

const raiz = document.getElementById("app");

export function fusionar(base, extra) {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return extra === undefined ? base : extra;
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(extra)) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) && base?.[k] && typeof base[k] === "object" && !Array.isArray(base[k]) ? fusionar(base[k], v) : v;
  }
  return out;
}

export function parametrosDe(empresa) {
  return fusionar(structuredClone(PARAMETROS_DEFECTO), empresa?.parametros || {});
}

function aplicarApariencia(a) {
  const html = document.documentElement;
  const oscuro = a.tema === "oscuro" || (a.tema === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  html.dataset.tema = oscuro ? "oscuro" : "claro";
  html.dataset.densidad = a.densidad || "normal";
  html.style.setProperty("--acento", a.acento || APARIENCIA_DEFECTO.acento);
  document.title = `${ES_SANDBOX ? "[SB] " : ""}${a.nombreApp || APP.nombre}`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", oscuro ? "#0f1117" : "#f6f7fb");
}

function leerAparienciaLocal() {
  try {
    const a = { ...APARIENCIA_DEFECTO, ...JSON.parse(localStorage.getItem(CLAVE_APARIENCIA) || "{}") };
    if (a.nombreApp === "ERP PY") a.nombreApp = APP.nombre; // nombre anterior del producto
    return a;
  } catch {
    return { ...APARIENCIA_DEFECTO };
  }
}

const ctx = {
  db,
  get estado() { return estado; },
  get empresa() { return estado.empresa; },
  get periodo() { return estado.periodo; },
  get config() { return estado.config; },
  get params() { return parametrosDe(estado.empresa); },
  get usuario() { return estado.usuario; },
  get esAdmin() { return estado.esAdmin; },
  get rol() { return estado.rol; },
  get portal() { return estado.portal; },
  get roles() { return estado.roles; },
  // permiso: "compras.crear". Sin punto se entiende como permiso general (imprimir siempre está permitido).
  puede(permiso) {
    if (permiso === "imprimir") return true;
    if (estado.portal) return false;
    if (estado.esAdmin) return true;
    return Boolean(estado.permisos[permiso]);
  },
  moduloActivo(id) {
    const m = MODULOS.find((x) => x.id === id);
    if (!m || m.fijo) return true;
    const activos = { ...MODULOS_DEFECTO, ...(estado.empresa?.modulos || {}) };
    if (!activos[id]) return false;
    return !m.depende || m.depende.some((d) => activos[d]);
  },
  rutaEmpresa(coleccion) {
    if (!estado.empresa) throw new Error("Seleccioná una empresa.");
    return `empresas/${estado.empresa.id}/${coleccion}`;
  },
  navegar(ruta) {
    location.hash = `#/${ruta}`;
  },
  async recargarEmpresas(seleccionarId) {
    const permitidas = estado.ficha?.empresas;
    let lista;
    if (estado.esAdmin || !Array.isArray(permitidas) || !permitidas.length || permitidas.includes("*")) lista = await db.listar("empresas", { fresco: true });
    else lista = (await Promise.all(permitidas.map((id) => db.obtener("empresas", id).catch(() => null)))).filter((e) => e && !e.eliminado);
    estado.empresas = lista.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
    const id = seleccionarId || estado.empresa?.id || localStorage.getItem(CLAVE_EMPRESA);
    estado.empresa = estado.empresas.find((e) => e.id === id) || estado.empresas.find((e) => e.activo !== false) || estado.empresas[0] || null;
    if (estado.empresa) localStorage.setItem(CLAVE_EMPRESA, estado.empresa.id);
    pintarSelectorEmpresa();
  },
  async guardarParametros(parcial) {
    const nuevos = fusionar(estado.empresa.parametros || {}, parcial);
    // Las listas se reemplazan completas (no se fusionan por posición).
    for (const [k, v] of Object.entries(parcial)) if (Array.isArray(v)) nuevos[k] = v;
    await db.escribirDoc(`empresas/${estado.empresa.id}`, { parametros: nuevos });
    estado.empresa = { ...estado.empresa, parametros: nuevos };
    estado.empresas = estado.empresas.map((e) => (e.id === estado.empresa.id ? estado.empresa : e));
  },
  async guardarEmpresa(parcial) {
    await db.escribirDoc(`empresas/${estado.empresa.id}`, parcial);
    estado.empresa = { ...estado.empresa, ...parcial };
    estado.empresas = estado.empresas.map((e) => (e.id === estado.empresa.id ? estado.empresa : e));
  },
  async guardarConfigGeneral(parcial) {
    await db.escribirDoc("config/general", parcial);
    estado.config = fusionar(estado.config, parcial);
  },
  setApariencia(a) {
    estado.apariencia = { ...estado.apariencia, ...a };
    localStorage.setItem(CLAVE_APARIENCIA, JSON.stringify(estado.apariencia));
    aplicarApariencia(estado.apariencia);
    const marca = document.querySelector(".marca-nombre");
    if (marca) marca.textContent = estado.apariencia.nombreApp || APP.nombre;
  },
  setPeriodo(p) {
    cambiarPeriodo(p);
  },
  repintarMenu() {
    pintarMenu();
  },
  // Sólo en la PC del desarrollador (localhost): en internet el modo es siempre Firebase.
  cambiarModo(modo) {
    if (!HOST_LOCAL) return;
    localStorage.setItem(CLAVE_MODO, modo);
    location.reload();
  },
  async salir() {
    olvidarSesion();
    await estado.auth?.salir();
  },
};

// Franja fija "SANDBOX" para que nadie confunda los datos de prueba con los reales.
function marcarAmbiente() {
  document.documentElement.dataset.entorno = ENTORNO;
  if (!ES_SANDBOX || document.querySelector(".franja-sandbox")) return;
  const f = document.createElement("div");
  f.className = "franja-sandbox";
  f.setAttribute("role", "status");
  f.textContent = "SANDBOX · datos de prueba: lo que hagas acá no afecta a producción";
  document.body.prepend(f);
}

function pantallaCentrada(html) {
  raiz.innerHTML = `<div class="pantalla-centro"><div class="panel-acceso">${html}</div></div>`;
}

// Isotipo de Vértice: un vértice (dos trazos que se unen arriba) sobre un cuadrado redondeado.
export function logoVertice(tam = 34) {
  return `<svg class="logo-vertice" width="${tam}" height="${tam}" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="10" fill="var(--marca-fondo, #0b2545)"/><path d="M10 13 20 29 30 13" fill="none" stroke="var(--marca-trazo, #2dd4bf)" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="20" cy="29" r="2.6" fill="#fff"/></svg>`;
}

function marcaHtml() {
  return `<div class="logo-grande">${logoVertice(54)}</div><h1 class="acceso-titulo">${esc(estado.apariencia.nombreApp || APP.nombre)}</h1>`;
}

const MODULOS_LANDING = [
  ["cart", "Compras con aprobaciones", "Pedidos de compra con circuitos de firma por monto y centro de costo, que se convierten en facturas y controlan lo pendiente."],
  ["receipt", "Ventas y facturación", "Pedidos de venta, facturas con timbrado, notas de crédito y cuentas a cobrar por cliente."],
  ["wallet", "Tesorería", "Pagos y cobros parciales o totales, retenciones de IVA y renta, y archivos de pago masivo para cada banco."],
  ["journal", "Contabilidad automática", "Cada confirmación genera su asiento. Diario, mayor, sumas y saldos, resultados y balance."],
  ["book", "Libros fiscales", "Libro IVA de compras y ventas, resumen de IVA y archivo RG 90 listo para Marangatu."],
  ["users", "Portal de clientes y proveedores", "Tus proveedores ven sus órdenes, pagos y retenciones y te envían sus facturas; tus clientes consultan su estado de cuenta y hacen pedidos."],
];

function pantallaLogin() {
  const local = estado.modo === "local";
  const motivoCierre = mensajeMotivo();
  const g = `<svg class="ico" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>`;
  const botonIngresar = (id, grande = false) => `<button class="btn ${grande ? "btn-primario btn-grande" : "btn-primario"}" data-ingresar id="${id}">${local ? icon("eye") : g}<span>${local ? "Entrar en modo local" : "Ingresar con Google"}</span></button>`;
  raiz.innerHTML = `
    <div class="landing">
      <header class="landing-barra">
        <div class="landing-marca">${logoVertice(34)}<span><strong>Vértice</strong> ERP</span></div>
        <nav class="landing-nav"><a href="#modulos">Módulos</a><a href="#portal">Portal</a><a href="#seguridad">Seguridad</a></nav>
        ${botonIngresar("btn-login-top")}
      </header>
      <section class="landing-hero">
        <div class="landing-hero-texto">
          <span class="landing-etiqueta">Hecho para empresas de Paraguay</span>
          <h1>Compras, ventas, tesorería y contabilidad en un solo sistema</h1>
          <p>Vértice ERP ordena el circuito completo: del pedido aprobado a la factura, del saldo al pago con su retención, y de cada operación a su asiento y a los libros fiscales.</p>
          <div class="landing-acciones">${botonIngresar("btn-login", true)}<a class="btn btn-secundario btn-grande" href="#modulos">Ver módulos</a></div>
          ${motivoCierre ? `<div class="alerta alerta-aviso">${icon("clock")}<span>${esc(motivoCierre)}</span></div>` : ""}
          <p class="landing-nota">${local ? "Modo local: los datos quedan sólo en este navegador." : "Acceso para usuarios autorizados por el administrador de tu empresa, y para clientes y proveedores invitados al portal."}</p>
        </div>
        <div class="landing-hero-panel" aria-hidden="true">
          <div class="mock-fila"><span>Pedido de compra OC-00124</span><span class="mock-chip aviso">Nivel 2 de 2</span></div>
          <div class="mock-fila"><span>Factura 001-001-0004521</span><span class="mock-chip info">Confirmada</span></div>
          <div class="mock-fila"><span>Orden de pago OP-00087 · ret. IVA</span><span class="mock-chip ok">Pagada</span></div>
          <div class="mock-fila"><span>Asiento 2026-000312</span><span class="mock-chip">Automático</span></div>
          <div class="mock-total"><span>Saldo a pagar a proveedores</span><strong>Gs. 48.250.000</strong></div>
        </div>
      </section>
      <section class="landing-seccion" id="modulos">
        <h2>Módulos</h2>
        <p class="landing-sub">Cada empresa activa los que usa y define quién puede ver, cargar, aprobar o anular en cada uno.</p>
        <div class="landing-grilla">${MODULOS_LANDING.map(([ic, t, d]) => `<article class="landing-card"><div class="landing-card-ico">${icon(ic)}</div><h3>${esc(t)}</h3><p>${esc(d)}</p></article>`).join("")}</div>
      </section>
      <section class="landing-seccion landing-dos" id="portal">
        <div><h2>Portal para clientes y proveedores</h2><p class="landing-sub">Invitás a cada cliente o proveedor con su correo. Entra con su cuenta de Google y ve sólo lo suyo.</p></div>
        <ul class="landing-lista">
          <li>${icon("check")}<span>Proveedores: órdenes de compra aprobadas para confirmar, facturas con saldo y vencimiento, pagos y comprobantes de retención.</span></li>
          <li>${icon("check")}<span>Envío de facturas desde el portal con la foto del comprobante, que entran a revisión en Compras.</span></li>
          <li>${icon("check")}<span>Clientes: facturas, estado de cuenta, cobros y pedidos en línea.</span></li>
        </ul>
      </section>
      <section class="landing-seccion landing-dos" id="seguridad">
        <div><h2>Seguridad</h2><p class="landing-sub">Los permisos se aplican en el servidor, no sólo en la pantalla.</p></div>
        <ul class="landing-lista">
          <li>${icon("shield")}<span>Ingreso con Google y acceso sólo para correos autorizados.</span></li>
          <li>${icon("shield")}<span>Permisos por módulo y acción, separación de funciones en aprobaciones y auditoría con hora del servidor.</span></li>
          <li>${icon("shield")}<span>Cada cliente o proveedor ve únicamente sus propios documentos.</span></li>
        </ul>
      </section>
      <footer class="landing-pie">
        <div class="landing-marca">${logoVertice(26)}<span><strong>Vértice</strong> · sistemas de gestión</span></div>
        <span>© ${new Date().getFullYear()} Vértice · Asunción, Paraguay · v${esc(APP.version)}</span>
        ${HOST_LOCAL ? `<button class="btn btn-fantasma btn-chico" id="btn-cambiar">${icon("settings")}<span>Modo de conexión (sólo en esta PC)</span></button>` : ""}
      </footer>
    </div>`;
  raiz.querySelectorAll("[data-ingresar]").forEach((b) => b.addEventListener("click", async (e) => {
    const boton = e.currentTarget;
    boton.disabled = true;
    try {
      olvidarSesion(); // la sesión nueva cuenta su duración desde cero
      await estado.auth.ingresar();
    } catch (err) {
      toast(err.message || err, "error", 7000);
      boton.disabled = false;
    }
  }));
  raiz.querySelector("#btn-cambiar")?.addEventListener("click", () => {
    localStorage.removeItem(CLAVE_MODO);
    pantallaSetup();
  });
}

// Elegir el modo: sólo existe en la PC del desarrollador (localhost). En internet no se muestra.
function pantallaSetup(error = "") {
  if (!HOST_LOCAL) return pantallaSinConfiguracion(error);
  const hayFirebase = Boolean(obtenerConfigFirebase());
  pantallaCentrada(`
    ${marcaHtml()}
    <p class="acceso-texto">Estás en tu PC (${esc(location.hostname)}). Elegí cómo probar el sistema.</p>
    ${error ? `<div class="alerta alerta-error">${icon("alert")}<span>${esc(error)}</span></div>` : ""}
    <div class="setup-opciones">
      <div class="setup-op">
        <h3>${icon("database")} Firebase del ${ES_SANDBOX ? "sandbox" : "ambiente de producción"}</h3>
        <p>${hayFirebase ? "Usa el proyecto configurado en <code>js/entorno.js</code>." : "Este ambiente todavía no tiene proyecto de Firebase en <code>js/entorno.js</code>."}</p>
        <button class="btn btn-primario btn-bloque" id="btn-fb" ${hayFirebase ? "" : "disabled"}>${icon("check")}<span>Conectar</span></button>
      </div>
      <div class="setup-op">
        <h3>${icon("box")} Modo local</h3>
        <p>Los datos quedan sólo en este navegador. Sirve para desarrollar y probar sin tocar la nube.</p>
        <button class="btn btn-secundario btn-bloque" id="btn-local">${icon("eye")}<span>Usar modo local</span></button>
      </div>
    </div>`);
  raiz.querySelector("#btn-fb").addEventListener("click", () => {
    localStorage.setItem(CLAVE_MODO, "firebase");
    location.reload();
  });
  raiz.querySelector("#btn-local").addEventListener("click", () => {
    localStorage.setItem(CLAVE_MODO, "local");
    location.reload();
  });
}

function pantallaSinConfiguracion(detalle = "") {
  pantallaCentrada(`
    ${marcaHtml()}
    <div class="alerta alerta-aviso">${icon("alert")}<span>${ES_SANDBOX ? "El sandbox todavía no está conectado a su proyecto de Firebase." : "El sistema no pudo conectarse."}</span></div>
    <p class="acceso-texto">Avisale al administrador del sistema.</p>
    ${detalle ? `<p class="acceso-pie">${esc(detalle)}</p>` : ""}`);
}
function pantallaNoAutorizado(detalle = "") {
  pantallaCentrada(`
    ${marcaHtml()}
    <div class="alerta alerta-aviso">${icon("shield")}<span>La cuenta <strong>${esc(estado.usuario?.email)}</strong> no está autorizada.</span></div>
    <p class="acceso-texto">Pedile al administrador que te agregue en Sistema → Usuarios y roles.</p>
    ${detalle ? `<p class="acceso-pie">${esc(detalle)}</p>` : ""}
    <button class="btn btn-secundario btn-bloque" id="btn-salir">${icon("logout")}<span>Usar otra cuenta</span></button>`);
  raiz.querySelector("#btn-salir").addEventListener("click", () => estado.auth.salir());
}

// Traduce una operación sobre una ruta de Firestore al permiso de módulo que exige.
function permisoParaRuta(accion, ruta) {
  if (estado.portal) {
    const col = ruta.match(/^empresas\/[^/]+\/([^/]+)$/)?.[1];
    if (col === "auditoria") return true;
    const prov = estado.portal.rol === "portalProveedor";
    if (accion === "crear") return col === "adjuntosPortal" || (prov ? col === "facturasCompra" : col === "pedidosVenta");
    if (accion === "editar") return prov && col === "pedidosCompra";
    return false;
  }
  if (estado.esAdmin) return true;
  if (/^(config|usuarios)(\/|$)/.test(ruta) || ruta === "empresas") return ctx.puede("sistema.configurar");
  if (/^imagenes(Indice)?(\/|$)/.test(ruta)) return ctx.puede("sistema.configurar") || ctx.puede("maestros.editar");
  const m = ruta.match(/^empresas\/[^/]+\/([^/]+)/);
  if (!m) return false;
  if (m[1] === "auditoria" || m[1] === "contadores") return true;
  if (m[1] === "integraciones") return ctx.puede("sistema.configurar");
  if (m[1] === "integracionesLog") return accion === "crear" || ctx.puede("sistema.configurar");
  // Efectos automáticos (las reglas del servidor limitan qué campos se tocan): asientos y movimientos de
  // stock al confirmar, y saldo/estado de facturas al pagar o cobrar.
  const operativo = ["compras", "ventas", "tesoreria", "rrhh", "fiscal"].some((mo) => ["crear", "aprobar", "anular"].some((a) => ctx.puede(`${mo}.${a}`)));
  if ((m[1] === "asientos" || m[1] === "movimientosStock") && (accion === "crear" || accion === "editar") && operativo) return true;
  if ((m[1] === "facturasCompra" || m[1] === "facturasVenta") && accion === "editar" && ["crear", "editar", "anular"].some((a) => ctx.puede(`tesoreria.${a}`))) return true;
  const modulo = MODULO_DE_COLECCION[m[1]];
  if (!modulo) return false;
  const traduccion = { crear: "crear", editar: "editar", eliminar: "eliminar", restaurar: "eliminar", purgar: null };
  const a = traduccion[accion];
  if (!a) return false;
  // Quien puede aprobar o anular también modifica el registro (estado, firma de aprobación).
  if (a === "editar") return ctx.puede(`${modulo}.editar`) || ctx.puede(`${modulo}.aprobar`) || ctx.puede(`${modulo}.anular`) || ctx.puede(`${modulo}.crear`);
  return ctx.puede(`${modulo}.${a}`);
}

async function cargarSesion() {
  pantallaCentrada(`${marcaHtml()}${cargando("Preparando tu espacio de trabajo…")}`);
  db.setUsuario(estado.usuario);
  const email = String(estado.usuario.email || "").toLowerCase();
  if (estado.modo === "local") {
    estado.rol = "admin";
    try {
      const p = JSON.parse(localStorage.getItem(CLAVE_PORTAL_LOCAL) || "null");
      if (p && esRolPortal(p.rol) && p.terceroId) {
        estado.portal = { rol: p.rol, terceroId: p.terceroId };
        estado.rol = p.rol;
        estado.ficha = { rol: p.rol, empresas: [p.empresaId], terceroId: p.terceroId };
      }
    } catch {
      /* sin simulación de portal */
    }
  } else {
    try {
      estado.ficha = await db.leerDoc(`usuarios/${email}`);
    } catch {
      estado.ficha = null;
    }
    if (estado.ficha) {
      if (estado.ficha.activo === false) return pantallaNoAutorizado("Tu acceso está desactivado.");
      estado.rol = estado.ficha.rol || "consulta";
      if (esRolPortal(estado.rol)) estado.portal = { rol: estado.rol, terceroId: estado.ficha.terceroId || "" };
      db.escribirDoc(`usuarios/${email}`, { ultimoIngreso: new Date().toISOString(), nombre: estado.usuario.nombre || "" }).catch(() => {});
    } else {
      // Sin ficha: sólo entra el administrador fijo de las reglas (único que puede leer config/sistema).
      try {
        await db.leerDoc("config/sistema");
        estado.rol = "admin";
      } catch (e) {
        return pantallaNoAutorizado(e?.code === "permission-denied" ? "" : traducirError(e));
      }
    }
  }
  activarCierreAutomatico();
  if (estado.portal) return cargarPortal();
  try {
    const roles = await db.leerDoc("config/roles");
    if (roles?.roles) for (const [k, v] of Object.entries(roles.roles)) estado.roles[k] = { ...(estado.roles[k] || {}), ...v };
    // Las reglas de Firestore leen los permisos de config/roles: el administrador los deja guardados
    // la primera vez (con los roles por defecto) para que el resto de los usuarios pueda trabajar.
    else if (estado.rol === "admin" && estado.modo !== "local") {
      const { admin, ...resto } = ROLES_DEFECTO;
      await db.reemplazarDoc("config/roles", { roles: resto });
    }
  } catch {
    /* sin roles personalizados */
  }
  estado.esAdmin = estado.rol === "admin";
  estado.permisos = estado.esAdmin ? Object.fromEntries(todosLosPermisos().map((p) => [p, true])) : { ...(estado.roles[estado.rol]?.permisos || {}) };
  db.setPermisos(permisoParaRuta);
  try {
    estado.config = (await db.leerDoc("config/general")) || {};
  } catch {
    estado.config = {};
  }
  try {
    db.setAuditoria((empresaId) => parametrosDe(estado.empresas.find((e) => e.id === empresaId)).auditoria !== false);
    await ctx.recargarEmpresas();
  } catch (e) {
    if (e?.code === "permission-denied") return pantallaNoAutorizado();
    toast(e, "error", 8000);
  }
  pintarShell();
  window.onhashchange = enrutar;
  if (!location.hash || !rutaPermitida(location.hash.replace("#/", "").split("?")[0])) {
    history.replaceState(null, "", estado.empresas.length ? "#/inicio" : "#/empresas");
  }
  enrutar();
}

// Cierre automático por inactividad y por duración máxima (configurable por empresa).
function activarCierreAutomatico() {
  iniciarControlSesion({
    obtenerConfig: () => configSesion(parametrosDe(estado.empresa)),
    alExpirar: async () => {
      db.limpiarCache();
      try { localStorage.removeItem(CLAVE_PORTAL_LOCAL); } catch { /* nada */ }
      try { await estado.auth?.salir(); } catch { /* ya cerrada */ }
      // Borra la copia local de Firestore (datos en caché del navegador).
      if (estado.fb?.fsMod && estado.fb.firestore) {
        try {
          await estado.fb.fsMod.terminate(estado.fb.firestore);
          await estado.fb.fsMod.clearIndexedDbPersistence(estado.fb.firestore);
        } catch { /* otra pestaña la usa: se borra al cerrarse */ }
      }
    },
  });
}

async function cargarPortal() {
  estado.esAdmin = false;
  estado.permisos = {};
  db.setPermisos(permisoParaRuta);
  db.setAuditoria(() => true);
  try {
    const ids = (estado.ficha?.empresas || []).filter((x) => x && x !== "*").slice(0, 1);
    estado.empresas = (await Promise.all(ids.map((id) => db.obtener("empresas", id).catch(() => null)))).filter(Boolean);
    estado.empresa = estado.empresas[0] || null;
  } catch {
    estado.empresa = null;
  }
  if (!estado.empresa || !estado.portal.terceroId) return pantallaNoAutorizado("Tu acceso al portal no está completo. Pedile a la empresa que te vuelva a invitar.");
  const { default: vista } = await import("./vistas/portal.js");
  await vista.render(raiz, {
    ...ctx_getters(),
    portal: estado.portal,
    modoLocal: estado.modo === "local",
    salirSimulacion: () => { localStorage.removeItem(CLAVE_PORTAL_LOCAL); location.reload(); },
    logo: logoVertice,
  });
}

function rutaPermitida(nombre) {
  const r = RUTAS[nombre];
  if (!r) return false;
  if (r.soloAdmin && !estado.esAdmin) return false;
  if (r.modulo && r.empresa && estado.empresa && !ctx.moduloActivo(r.modulo)) return false;
  if (r.permiso) return ctx.puede(r.permiso);
  if (r.modulo) return ctx.puede(`${r.modulo}.ver`);
  return true;
}

function pintarMenu() {
  const nav = document.querySelector(".nav");
  if (!nav) return;
  const actual = location.hash.replace(/^#\//, "").split("?")[0];
  nav.innerHTML = MENU.map((g) => {
    const rutas = g.rutas.filter(rutaPermitida);
    if (!rutas.length) return "";
    return `<div class="nav-grupo"><span class="nav-titulo">${esc(g.grupo)}</span>${rutas.map((r) => `<a href="#/${r}" class="nav-item ${r === actual ? "activo" : ""}" data-ruta="${r}">${icon(RUTAS[r].icono)}<span>${esc(RUTAS[r].titulo)}</span>${r === "aprobaciones" ? '<span class="nav-contador" data-pendientes></span>' : ""}</a>`).join("")}</div>`;
  }).join("");
  const sidebar = document.getElementById("sidebar");
  nav.querySelectorAll(".nav-item").forEach((a) => a.addEventListener("click", () => {
    sidebar.classList.remove("abierto");
    document.getElementById("sidebar-fondo").classList.remove("visible");
  }));
  actualizarPendientes();
}

async function actualizarPendientes() {
  const punto = document.querySelector("[data-avisos]");
  if (punto && estado.empresa) contarAvisos().then((l) => { punto.textContent = l.length ? String(l.length) : ""; }).catch(() => {});
  const marca = document.querySelector("[data-pendientes]");
  if (!marca || !estado.empresa) return;
  try {
    const { pendientesDeUsuario } = await import("./erp/aprobaciones.js");
    const n = (await pendientesDeUsuario(ctx_getters())).length;
    marca.textContent = n ? String(n) : "";
  } catch {
    marca.textContent = "";
  }
}

function pintarShell() {
  const u = estado.usuario;
  const iniciales = (u.nombre || u.email).split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  raiz.innerHTML = `
    <div class="app">
      <aside class="sidebar" id="sidebar">
        <div class="marca">
          <div class="marca-logo">${logoVertice(34)}</div>
          <div class="marca-textos"><span class="marca-nombre">${esc(estado.apariencia.nombreApp || APP.nombre)}</span><span class="marca-sub">Gestión empresarial · Paraguay</span></div>
        </div>
        <nav class="nav"></nav>
        <div class="sidebar-pie">
          <span class="insignia ${estado.modo === "local" || ES_SANDBOX ? "insignia-aviso" : "insignia-ok"}">${estado.modo === "local" ? "Modo local" : ES_SANDBOX ? "Sandbox" : "Producción"}</span>
          <span class="version">v${APP.version}</span>
        </div>
      </aside>
      <div class="sidebar-fondo" id="sidebar-fondo"></div>
      <div class="principal">
        <header class="topbar">
          <button class="btn-icon solo-movil" id="btn-menu" title="Menú">${icon("menu")}</button>
          <div class="selector-empresa">
            ${icon("building")}
            <select id="sel-empresa" aria-label="Empresa activa"></select>
          </div>
          <div class="selector-periodo">
            <button class="btn-icon" id="per-ant" title="Mes anterior">‹</button>
            <input type="month" id="sel-periodo" value="${estado.periodo}" aria-label="Periodo de trabajo">
            <button class="btn-icon" id="per-sig" title="Mes siguiente">›</button>
          </div>
          <div class="topbar-espacio"></div>
          <button class="buscador-global" id="btn-buscar" title="Buscar pantallas (Ctrl+K)">${icon("search")}<span>Buscar…</span><kbd>Ctrl K</kbd></button>
          <div class="notificaciones">
            <button class="btn-icon" id="btn-avisos" title="Avisos">${icon("bell")}<span class="punto-avisos" data-avisos></span></button>
            <div class="avisos-menu" id="menu-avisos"><div class="avisos-titulo">Avisos</div><div data-lista-avisos>${cargando()}</div></div>
          </div>
          <button class="btn-icon" id="btn-asistente" title="Asistente (Gemini)">${icon("sparkles")}</button>
          <button class="btn-icon" id="btn-imprimir" title="Imprimir esta pantalla">${icon("printer")}</button>
          <button class="btn-icon" id="btn-tema" title="Cambiar tema">${icon(document.documentElement.dataset.tema === "oscuro" ? "sun" : "moon")}</button>
          <div class="usuario" id="usuario">
            <button class="usuario-btn" id="btn-usuario">
              ${u.foto ? `<img src="${esc(u.foto)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc(iniciales)}</span>`}
              <span class="usuario-nombre">${esc(u.nombre)}</span>
            </button>
            <div class="usuario-menu" id="menu-usuario">
              <div class="usuario-datos"><strong>${esc(u.nombre)}</strong><span>${esc(u.email)}</span><span class="insignia insignia-acento">${esc(estado.roles[estado.rol]?.nombre || estado.rol)}</span></div>
              ${ctx.puede("sistema.configurar") ? `<a href="#/configuracion" class="menu-item">${icon("settings")}<span>Configuración</span></a>` : ""}
              ${estado.esAdmin ? `<a href="#/plataforma" class="menu-item">${icon("layers")}<span>Plataforma</span></a>` : ""}
              <button class="menu-item" id="btn-salir">${icon("logout")}<span>Cerrar sesión</span></button>
            </div>
          </div>
        </header>
        <main id="vista" class="vista"></main>
      </div>
    </div>`;
  pintarSelectorEmpresa();
  pintarMenu();
  const sidebar = raiz.querySelector("#sidebar");
  const fondo = raiz.querySelector("#sidebar-fondo");
  raiz.querySelector("#btn-menu").addEventListener("click", () => { sidebar.classList.add("abierto"); fondo.classList.add("visible"); });
  fondo.addEventListener("click", () => { sidebar.classList.remove("abierto"); fondo.classList.remove("visible"); });
  raiz.querySelector("#sel-empresa").addEventListener("change", (e) => {
    if (e.target.value === "__nueva") {
      ctx.navegar("empresas");
      pintarSelectorEmpresa();
      return;
    }
    estado.empresa = estado.empresas.find((x) => x.id === e.target.value) || null;
    if (estado.empresa) localStorage.setItem(CLAVE_EMPRESA, estado.empresa.id);
    pintarMenu();
    enrutar();
  });
  raiz.querySelector("#sel-periodo").addEventListener("change", (e) => e.target.value && cambiarPeriodo(e.target.value));
  raiz.querySelector("#per-ant").addEventListener("click", () => cambiarPeriodo(sumarMeses(estado.periodo, -1)));
  raiz.querySelector("#per-sig").addEventListener("click", () => cambiarPeriodo(sumarMeses(estado.periodo, 1)));
  raiz.querySelector("#btn-imprimir").addEventListener("click", async () => {
    const nombre = location.hash.replace(/^#\//, "").split("?")[0] || "inicio";
    const vista = document.getElementById("vista");
    const { imprimirVista } = await import("./imprimir.js");
    const titulo = vista.querySelector(".vista-encabezado h1")?.textContent || RUTAS[nombre]?.titulo || "";
    const sub = vista.querySelector(".tab.activo span")?.textContent || "";
    imprimirVista(ctx_getters(), vista, { titulo: sub ? `${titulo} · ${sub}` : titulo, subtitulo: estado.empresa ? `Periodo ${estado.periodo}` : "", tipo: ["reportes", "libros", "libroIva"].includes(nombre) ? "reporte" : "listado" });
  });
  raiz.querySelector("#btn-tema").addEventListener("click", (e) => {
    const oscuro = document.documentElement.dataset.tema === "oscuro";
    ctx.setApariencia({ tema: oscuro ? "claro" : "oscuro" });
    e.currentTarget.innerHTML = icon(oscuro ? "moon" : "sun");
  });
  const menu = raiz.querySelector("#menu-usuario");
  raiz.querySelector("#btn-usuario").addEventListener("click", (e) => { e.stopPropagation(); menu.classList.toggle("visible"); });
  document.addEventListener("click", () => menu.classList.remove("visible"));
  raiz.querySelector("#btn-salir").addEventListener("click", async () => {
    if (await confirmar("¿Cerrar la sesión?", { textoOk: "Cerrar sesión" })) estado.auth.salir();
  });
  const avisos = raiz.querySelector("#menu-avisos");
  raiz.querySelector("#btn-avisos").addEventListener("click", (e) => {
    e.stopPropagation();
    avisos.classList.toggle("visible");
    if (avisos.classList.contains("visible")) pintarAvisos();
  });
  avisos.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", () => avisos.classList.remove("visible"));
  raiz.querySelector("#btn-buscar").addEventListener("click", abrirBuscador);
  raiz.querySelector("#btn-asistente").addEventListener("click", async () => {
    const { abrirAsistente } = await import("./plataforma/asistente.js");
    abrirAsistente(ctx_getters());
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && document.getElementById("btn-buscar")) {
      e.preventDefault();
      abrirBuscador();
    }
  });
}

// Avisos: aprobaciones pendientes y lo que llegó por el portal (facturas de proveedores, pedidos web).
async function contarAvisos() {
  const lista = [];
  if (!estado.empresa) return lista;
  try {
    const { pendientesDeUsuario } = await import("./erp/aprobaciones.js");
    const n = (await pendientesDeUsuario(ctx_getters())).length;
    if (n) lista.push({ icono: "check2", texto: `${n} documento${n === 1 ? "" : "s"} esperando tu aprobación`, ruta: "aprobaciones" });
  } catch { /* sin aprobaciones */ }
  const ruta = (c) => `empresas/${estado.empresa.id}/${c}`;
  if (ctx.puede("compras.ver") && ctx.moduloActivo("compras")) {
    try {
      const n = (await db.listar(ruta("facturasCompra"), { donde: [["estado", "==", "recibida"]] })).length;
      if (n) lista.push({ icono: "cart", texto: `${n} factura${n === 1 ? "" : "s"} de proveedores recibida${n === 1 ? "" : "s"} por el portal`, ruta: "facturasCompra" });
    } catch { /* sin acceso */ }
  }
  if (ctx.puede("ventas.ver") && ctx.moduloActivo("ventas")) {
    try {
      const n = (await db.listar(ruta("pedidosVenta"), { donde: [["estado", "==", "solicitado"]] })).length;
      if (n) lista.push({ icono: "receipt", texto: `${n} pedido${n === 1 ? "" : "s"} web de clientes`, ruta: "pedidosVenta" });
    } catch { /* sin acceso */ }
  }
  // Cheques en cartera que vencen pronto (recibidos para depositar, emitidos que se van a debitar).
  if (ctx.puede("tesoreria.ver") && ctx.moduloActivo("tesoreria")) {
    try {
      const dias = Number(parametrosDe(estado.empresa).chequesAvisoDias ?? 3);
      const hoy = new Date().toISOString().slice(0, 10);
      const limite = new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
      const cheques = (await db.listar(ruta("cheques"), { donde: [["estado", "==", "cartera"]] })).filter((c) => c.fechaPago && c.fechaPago <= limite);
      const rec = cheques.filter((c) => c.tipo === "recibido");
      const emi = cheques.filter((c) => c.tipo === "emitido");
      const vencidos = cheques.filter((c) => c.fechaPago < hoy).length;
      if (rec.length) lista.push({ icono: "ticket", texto: `${rec.length} cheque${rec.length === 1 ? "" : "s"} recibido${rec.length === 1 ? "" : "s"} para depositar en ${dias} día${dias === 1 ? "" : "s"}${vencidos ? ` (${vencidos} ya vencido${vencidos === 1 ? "" : "s"})` : ""}`, ruta: "cheques" });
      if (emi.length) lista.push({ icono: "ticket", texto: `${emi.length} cheque${emi.length === 1 ? "" : "s"} emitido${emi.length === 1 ? "" : "s"} se debita${emi.length === 1 ? "" : "n"} en ${dias} día${dias === 1 ? "" : "s"}: revisá el saldo del banco`, ruta: "cheques" });
    } catch { /* sin acceso */ }
  }
  return lista;
}

async function pintarAvisos() {
  const cont = document.querySelector("[data-lista-avisos]");
  if (!cont) return;
  const lista = await contarAvisos();
  cont.innerHTML = lista.length
    ? lista.map((a) => `<a class="aviso-item" href="#/${esc(a.ruta)}">${icon(a.icono)}<span>${esc(a.texto)}</span></a>`).join("")
    : `<p class="avisos-vacio">No tenés avisos pendientes.</p>`;
  cont.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => document.getElementById("menu-avisos")?.classList.remove("visible")));
}

function abrirBuscador() {
  if (document.querySelector(".paleta")) return;
  const opcionesRutas = MENU.flatMap((g) => g.rutas.filter(rutaPermitida).map((r) => ({ ruta: r, titulo: RUTAS[r].titulo, grupo: g.grupo, icono: RUTAS[r].icono })));
  const capa = document.createElement("div");
  capa.className = "paleta-capa";
  capa.innerHTML = `<div class="paleta" role="dialog" aria-label="Buscar pantallas"><div class="paleta-entrada">${icon("search")}<input type="search" placeholder="¿Adónde querés ir? Ej.: pagos, IVA, proveedores" aria-label="Buscar"></div><div class="paleta-lista"></div></div>`;
  document.body.appendChild(capa);
  const input = capa.querySelector("input");
  const listaEl = capa.querySelector(".paleta-lista");
  let sel = 0;
  let actuales = [];
  const norm = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const cerrar = () => capa.remove();
  const ir = (o) => { if (o) { cerrar(); ctx.navegar(o.ruta); } };
  const pintar = () => {
    const q = norm(input.value.trim());
    actuales = opcionesRutas.filter((o) => !q || norm(`${o.titulo} ${o.grupo}`).includes(q)).slice(0, 12);
    sel = Math.min(sel, Math.max(0, actuales.length - 1));
    listaEl.innerHTML = actuales.length
      ? actuales.map((o, i) => `<button class="paleta-item ${i === sel ? "activo" : ""}" data-i="${i}">${icon(o.icono)}<span>${esc(o.titulo)}</span><small>${esc(o.grupo)}</small></button>`).join("")
      : `<p class="avisos-vacio">Sin resultados.</p>`;
    listaEl.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => ir(actuales[Number(b.dataset.i)])));
  };
  input.addEventListener("input", () => { sel = 0; pintar(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { sel = Math.min(sel + 1, actuales.length - 1); pintar(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); pintar(); e.preventDefault(); }
    else if (e.key === "Enter") ir(actuales[sel]);
    else if (e.key === "Escape") cerrar();
  });
  capa.addEventListener("mousedown", (e) => { if (e.target === capa) cerrar(); });
  pintar();
  input.focus();
}

function pintarSelectorEmpresa() {
  const sel = document.getElementById("sel-empresa");
  if (!sel) return;
  const puedeCrear = ctx.puede("sistema.configurar");
  sel.innerHTML = estado.empresas.length
    ? estado.empresas.map((e) => `<option value="${esc(e.id)}" ${e.id === estado.empresa?.id ? "selected" : ""}>${esc(e.nombre)}${e.activo === false ? " (inactiva)" : ""}</option>`).join("") + (puedeCrear ? '<option value="__nueva">＋ Nueva empresa…</option>' : "")
    : `<option value="">Sin empresas</option>${puedeCrear ? '<option value="__nueva">＋ Crear empresa…</option>' : ""}`;
}

function cambiarPeriodo(p) {
  estado.periodo = p;
  localStorage.setItem(CLAVE_PERIODO, p);
  const input = document.getElementById("sel-periodo");
  if (input) input.value = p;
  enrutar();
}

let tokenRuta = 0;
async function enrutar() {
  const nombre = location.hash.replace(/^#\//, "").split("?")[0] || "inicio";
  const ruta = rutaPermitida(nombre) ? RUTAS[nombre] : RUTAS.inicio;
  const vista = document.getElementById("vista");
  if (!vista) return;
  document.querySelectorAll(".nav-item").forEach((a) => a.classList.toggle("activo", a.dataset.ruta === nombre));
  const mi = ++tokenRuta;
  if (ruta.empresa && !estado.empresa) {
    vista.innerHTML = estadoVacio("Primero creá una empresa", "Todos los módulos trabajan sobre la empresa seleccionada arriba.", ctx.puede("sistema.configurar") ? '<a class="btn btn-primario" href="#/empresas">Ir a Empresas</a>' : "");
    return;
  }
  vista.innerHTML = cargando();
  vista.scrollTop = 0;
  try {
    const mod = (await ruta.vista()).default;
    if (mi !== tokenRuta) return;
    vista.innerHTML = "";
    vista.className = `vista vista-${nombre}`;
    await mod.render(vista, Object.assign(ctx_getters(), ruta.params || {}));
  } catch (e) {
    console.error(e);
    if (mi === tokenRuta) vista.innerHTML = estadoVacio("Ocurrió un error", traducirError(e));
  }
  actualizarPendientes();
}

function ctx_getters() {
  return {
    db,
    estado,
    get empresa() { return estado.empresa; },
    get periodo() { return estado.periodo; },
    get config() { return estado.config; },
    get params() { return parametrosDe(estado.empresa); },
    get roles() { return estado.roles; },
    usuario: estado.usuario,
    esAdmin: estado.esAdmin,
    rol: estado.rol,
    portal: estado.portal,
    puede: ctx.puede,
    moduloActivo: ctx.moduloActivo,
    rutaEmpresa: ctx.rutaEmpresa,
    navegar: ctx.navegar,
    recargarEmpresas: ctx.recargarEmpresas,
    guardarParametros: ctx.guardarParametros,
    guardarEmpresa: ctx.guardarEmpresa,
    guardarConfigGeneral: ctx.guardarConfigGeneral,
    setApariencia: ctx.setApariencia,
    setPeriodo: ctx.setPeriodo,
    repintarMenu: ctx.repintarMenu,
    cambiarModo: ctx.cambiarModo,
    modoLocal: estado.modo === "local",
    fb: estado.fb,
    entorno: ENTORNO,
    salir: ctx.salir,
    refrescar: enrutar,
  };
}

async function arrancar() {
  estado.apariencia = leerAparienciaLocal();
  aplicarApariencia(estado.apariencia);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => aplicarApariencia(estado.apariencia));
  limpiarConfiguracionesViejas();
  marcarAmbiente();
  const cfg = obtenerConfigFirebase();
  let modo;
  if (HOST_LOCAL) {
    modo = localStorage.getItem(CLAVE_MODO);
    if (!modo && cfg) modo = "firebase";
    if (!modo) return pantallaSetup();
  } else {
    // En internet no hay modo local ni configuración guardada en el navegador.
    localStorage.removeItem(CLAVE_MODO);
    modo = "firebase";
  }
  if (modo === "firebase" && !cfg) return pantallaSetup("Falta la configuración de Firebase de este ambiente.");
  estado.modo = modo;
  if (modo === "firebase") {
    try {
      estado.fb = await iniciarFirebase(cfg);
    } catch (e) {
      return pantallaSetup(`No se pudo iniciar Firebase: ${traducirError(e)}`);
    }
  }
  db.iniciar({ modo, fb: estado.fb });
  // Integraciones: los documentos confirmados disparan los conectores configurados (webhooks).
  import("./plataforma/integraciones.js").then((m) => m.conectarEventos(ctx_getters)).catch(() => {});
  estado.auth = crearAuth(modo, estado.fb);
  estado.auth.alCambiar(async (u) => {
    estado.usuario = u;
    if (!u) return pantallaLogin();
    await cargarSesion();
  });
}

arrancar();
