// Copias entre ambientes y respaldos.
//  - Producción → Sandbox: datos (opcionalmente anonimizados), desde el navegador del administrador.
//  - Sandbox → Producción: SÓLO configuración (roles, parámetros sin contadores ni timbrados, reglas de
//    aprobación, formatos de banco, plan de cuentas). Nunca movimientos, contadores ni datos de personas.
//  - Exportar respaldo (JSON con SHA-256) y restaurarlo SÓLO en sandbox o en modo local.
// Límites del plan gratuito de Firebase (Spark): 50.000 lecturas y 20.000 escrituras por día y proyecto.
import { MODULO_DE_COLECCION, ROLES_DEFECTO } from "../modulos.js";
import { FIREBASE_PRODUCCION, FIREBASE_SANDBOX, ES_SANDBOX, configuracionValida } from "../entorno.js";
import { iniciarFirebase } from "../firebase-config.js";
import { sha256 } from "./integraciones.js";

export const LIMITE_LECTURAS = 50_000;
export const LIMITE_ESCRITURAS = 20_000;
const LOTE = 400;

// Colecciones de una empresa que existen además de las del registro de módulos.
const EXTRA_EMPRESA = ["contadores", "auditoria", "integraciones", "integracionesLog", "cotizaciones", "diferenciasCambio"];

export function coleccionesEmpresa() {
  return [...new Set([...Object.keys(MODULO_DE_COLECCION), ...EXTRA_EMPRESA])].sort();
}

// Colecciones que por defecto NO se copian a sandbox (pesadas o sin sentido en pruebas).
export const NO_COPIAR_POR_DEFECTO = ["auditoria", "integracionesLog", "adjuntosPortal"];

// Lo que se considera "configuración" (lo único que pasa de sandbox a producción).
export const CONFIG_GLOBAL = ["config/roles", "config/general"];
export const CONFIG_EMPRESA_COLECCIONES = ["reglasAprobacion", "formatosBanco", "cuentas"];

// ---------- Serialización (Timestamps de Firestore ↔ JSON) ----------

export function aJSON(valor) {
  if (valor === null || valor === undefined) return valor;
  if (typeof valor?.toDate === "function" && typeof valor?.seconds === "number") return { __ts: valor.toDate().toISOString() };
  if (Array.isArray(valor)) return valor.map(aJSON);
  if (typeof valor === "object") return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, aJSON(v)]));
  return valor;
}

export function desdeJSON(valor, fsMod) {
  if (valor === null || valor === undefined) return valor;
  if (Array.isArray(valor)) return valor.map((v) => desdeJSON(v, fsMod));
  if (typeof valor === "object") {
    if (Object.keys(valor).length === 1 && typeof valor.__ts === "string") return fsMod ? fsMod.Timestamp.fromDate(new Date(valor.__ts)) : valor.__ts;
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, desdeJSON(v, fsMod)]));
  }
  return valor;
}

// ---------- Anonimización (determinística: el mismo dato produce el mismo reemplazo) ----------

const CAMPOS_NOMBRE = ["razonSocial", "nombreFantasia", "terceroNombre", "apellido", "apellidos", "contacto", "titular", "beneficiario"];
const CAMPOS_DOC = ["ruc", "terceroRuc", "ci", "cedula", "documento", "nroDocumento"];
const CAMPOS_CONTACTO = { email: "correo", correo: "correo", telefono: "tel", celular: "tel", whatsapp: "tel", direccion: "dir", domicilio: "dir" };
const CAMPOS_CUENTA = ["numeroCuenta", "cuentaBancaria", "cbu", "iban"];
// Colecciones con nombres de personas en el campo "nombre".
const NOMBRE_ES_PERSONA = ["terceros", "empleados", "usuarios"];

function hash32(texto) {
  let h = 2166136261;
  for (const c of String(texto)) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function anonimizarValor(tipo, valor) {
  const s = String(valor ?? "");
  if (!s) return valor;
  const h = hash32(`${tipo}|${s}`);
  switch (tipo) {
    case "nombre": return `Tercero ${String(h % 100000).padStart(5, "0")}`;
    case "persona": return `Persona ${String(h % 100000).padStart(5, "0")}`;
    case "doc": return String(1000000 + (h % 8999999));
    case "correo": return `usuario${h % 100000}@ejemplo.test`;
    case "tel": return `0981${String(h % 1000000).padStart(6, "0")}`;
    case "dir": return `Calle ${h % 900 + 100} c/ Ficticia`;
    case "cuenta": return `000${String(h % 10000000).padStart(7, "0")}`;
    default: return s;
  }
}

/** Anonimiza un documento (copia). Recorre también objetos anidados y listas (líneas, aplicaciones…). */
export function anonimizarDoc(coleccion, doc) {
  const visitar = (obj, nivel = 0) => {
    if (Array.isArray(obj)) return obj.map((x) => visitar(x, nivel + 1));
    if (!obj || typeof obj !== "object" || obj.__ts) return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== null && typeof v === "object") out[k] = visitar(v, nivel + 1);
      else if (CAMPOS_NOMBRE.includes(k)) out[k] = anonimizarValor("nombre", v);
      else if (k === "nombre" && nivel === 0 && NOMBRE_ES_PERSONA.includes(coleccion)) out[k] = anonimizarValor("persona", v);
      else if (CAMPOS_DOC.includes(k)) out[k] = anonimizarValor("doc", v);
      else if (CAMPOS_CONTACTO[k]) out[k] = anonimizarValor(CAMPOS_CONTACTO[k], v);
      else if (CAMPOS_CUENTA.includes(k)) out[k] = anonimizarValor("cuenta", v);
      else out[k] = v;
    }
    return out;
  };
  const r = visitar(doc);
  if (coleccion === "imagenes" || coleccion === "imagenesIndice") return null; // fotos: no se copian anonimizadas
  return r;
}

// ---------- Plan de copia ----------

/** Cuántas lecturas/escrituras gasta copiar `conteos` ({ ruta: n }) y si entra en el día. */
export function estimarCuota(conteos, { yaLeidas = 0, yaEscritas = 0 } = {}) {
  const docs = Object.values(conteos).reduce((s, n) => s + (Number(n) || 0), 0);
  const lecturas = docs + Object.keys(conteos).length; // + consultas de conteo
  const escrituras = docs;
  return {
    docs, lecturas, escrituras,
    entraLecturas: lecturas + yaLeidas <= LIMITE_LECTURAS * 0.8,
    entraEscrituras: escrituras + yaEscritas <= LIMITE_ESCRITURAS * 0.8,
    porcentajeLecturas: Math.round(((lecturas + yaLeidas) / LIMITE_LECTURAS) * 100),
    porcentajeEscrituras: Math.round(((escrituras + yaEscritas) / LIMITE_ESCRITURAS) * 100),
  };
}

// ---------- Configuración: diferencias entre ambientes ----------

const sinSellos = (d) => {
  if (!d) return d;
  const { createdAt, createdBy, updatedAt, updatedBy, id, ...resto } = d;
  return resto;
};

function ordenar(v) {
  if (Array.isArray(v)) return v.map(ordenar);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenar(v[k])]));
  return v;
}

export function iguales(a, b) {
  return JSON.stringify(ordenar(sinSellos(a) ?? null)) === JSON.stringify(ordenar(sinSellos(b) ?? null));
}

/** Parámetros de empresa que pasan de sandbox a producción: todo menos contadores y timbrados. */
export function parametrosParaProduccion(paramSb = {}, paramPrd = {}) {
  const out = structuredClone(paramSb || {});
  const numSb = paramSb?.numeracion || {};
  const numPrd = paramPrd?.numeracion || {};
  const num = {};
  for (const serie of new Set([...Object.keys(numSb), ...Object.keys(numPrd)])) {
    const base = { ...(numSb[serie] || {}) };
    const prd = numPrd[serie] || {};
    // Se conservan los datos legales y el contador de producción.
    for (const k of ["proximo", "timbrado", "vigenciaDesde", "vigenciaHasta", "establecimiento", "puntoExpedicion"]) {
      if (prd[k] !== undefined) base[k] = prd[k];
      else delete base[k];
    }
    num[serie] = base;
  }
  if (Object.keys(num).length) out.numeracion = num;
  if (paramSb?.retenciones || paramPrd?.retenciones) {
    out.retenciones = { ...(paramSb?.retenciones || {}) };
    if (paramPrd?.retenciones?.numeracion) out.retenciones.numeracion = paramPrd.retenciones.numeracion;
    else delete out.retenciones.numeracion;
  }
  return out;
}

/**
 * Compara configuración. origen/destino: { global: { "config/roles": doc }, empresas: { id: { parametros, colecciones: { col: { id: doc } } } } }
 * Devuelve [{ ruta, cambio: "nuevo"|"cambia"|"igual", doc }] (doc = lo que se escribiría en destino).
 */
export function diferenciasConfig(origen, destino) {
  const out = [];
  for (const ruta of CONFIG_GLOBAL) {
    const a = origen.global?.[ruta];
    if (!a) continue;
    const b = destino.global?.[ruta];
    out.push({ ruta, cambio: !b ? "nuevo" : iguales(a, b) ? "igual" : "cambia", doc: sinSellos(a) });
  }
  for (const [empresaId, eo] of Object.entries(origen.empresas || {})) {
    const ed = destino.empresas?.[empresaId];
    if (!ed) {
      out.push({ ruta: `empresas/${empresaId}`, cambio: "sin-empresa", doc: null });
      continue;
    }
    const nuevosParam = parametrosParaProduccion(eo.parametros, ed.parametros);
    out.push({ ruta: `empresas/${empresaId}#parametros`, cambio: iguales(nuevosParam, ed.parametros || {}) ? "igual" : "cambia", doc: { parametros: nuevosParam } });
    for (const col of CONFIG_EMPRESA_COLECCIONES) {
      for (const [id, d] of Object.entries(eo.colecciones?.[col] || {})) {
        const otro = ed.colecciones?.[col]?.[id];
        out.push({ ruta: `empresas/${empresaId}/${col}/${id}`, cambio: !otro ? "nuevo" : iguales(d, otro) ? "igual" : "cambia", doc: sinSellos(d) });
      }
    }
  }
  return out;
}

// ---------- Conexión al otro ambiente ----------

let otro = null;

/** Abre (una vez) la conexión al otro ambiente y pide ingresar con Google en él. */
export async function conectarOtroAmbiente(destino = ES_SANDBOX ? "produccion" : "sandbox") {
  const cfg = destino === "produccion" ? FIREBASE_PRODUCCION : FIREBASE_SANDBOX;
  if (!configuracionValida(cfg)) throw new Error(`El ambiente de ${destino === "produccion" ? "producción" : "sandbox"} no tiene proyecto de Firebase configurado en js/entorno.js.`);
  if (otro?.destino === destino && otro.fb.auth.currentUser) return otro;
  const fb = otro?.destino === destino ? otro.fb : await iniciarFirebase(cfg, `otro-${destino}`);
  if (!fb.auth.currentUser) {
    const p = new fb.authMod.GoogleAuthProvider();
    p.setCustomParameters({ prompt: "select_account" });
    await fb.authMod.signInWithPopup(fb.auth, p);
  }
  otro = { destino, fb };
  return otro;
}

export async function desconectarOtroAmbiente() {
  if (!otro) return;
  try { await otro.fb.authMod.signOut(otro.fb.auth); } catch { /* nada */ }
  otro = null;
}

// ---------- Lectura y escritura genéricas sobre una instancia de Firestore ----------

export async function contar(fb, ruta) {
  const f = fb.fsMod;
  const r = await f.getCountFromServer(f.collection(fb.firestore, ruta));
  return r.data().count;
}

export async function* leerPaginas(fb, ruta, { desdeId = "", tam = 300 } = {}) {
  const f = fb.fsMod;
  let ultimo = desdeId;
  for (;;) {
    const partes = [f.orderBy(f.documentId()), ...(ultimo ? [f.startAfter(ultimo)] : []), f.limit(tam)];
    const snap = await f.getDocs(f.query(f.collection(fb.firestore, ruta), ...partes));
    if (snap.empty) return;
    yield snap.docs.map((d) => ({ id: d.id, datos: d.data() }));
    ultimo = snap.docs[snap.docs.length - 1].id;
    if (snap.size < tam) return;
  }
}

export async function escribirDocs(fb, ruta, docs) {
  const f = fb.fsMod;
  for (let i = 0; i < docs.length; i += LOTE) {
    const b = f.writeBatch(fb.firestore);
    for (const d of docs.slice(i, i + LOTE)) b.set(f.doc(fb.firestore, ruta, d.id), d.datos);
    await b.commit();
  }
}

// Progreso reanudable de la copia a sandbox (por ruta: último id copiado).
const CLAVE_PROGRESO = "p02:copiaSandbox";
export function progresoCopia() {
  try { return JSON.parse(localStorage.getItem(CLAVE_PROGRESO) || "{}"); } catch { return {}; }
}
export function guardarProgresoCopia(p) {
  localStorage.setItem(CLAVE_PROGRESO, JSON.stringify(p));
}
export function borrarProgresoCopia() {
  localStorage.removeItem(CLAVE_PROGRESO);
}

/**
 * Copia rutas de PRD (fbOrigen) al sandbox (fbDestino), por páginas, con progreso reanudable.
 * rutas: ["config", "empresas", "empresas/X/terceros", …]. alAvanzar({ ruta, copiados, total }).
 */
export async function copiarRutas(fbOrigen, fbDestino, rutas, { anonimizar = true, alAvanzar, detener = () => false } = {}) {
  const progreso = progresoCopia();
  let copiados = 0, lecturas = 0;
  for (const ruta of rutas) {
    if (progreso[ruta] === "listo") continue;
    const col = ruta.split("/").pop();
    for await (const pagina of leerPaginas(fbOrigen, ruta, { desdeId: progreso[ruta] || "" })) {
      if (detener()) return { copiados, lecturas, detenido: true };
      lecturas += pagina.length;
      const docs = pagina.map((d) => ({ id: d.id, datos: anonimizar ? anonimizarDoc(col, d.datos) : d.datos })).filter((d) => d.datos);
      await escribirDocs(fbDestino, ruta, docs);
      copiados += docs.length;
      progreso[ruta] = pagina[pagina.length - 1].id;
      guardarProgresoCopia(progreso);
      alAvanzar?.({ ruta, copiados, lecturas });
    }
    progreso[ruta] = "listo";
    guardarProgresoCopia(progreso);
  }
  borrarProgresoCopia();
  return { copiados, lecturas, detenido: false };
}

// ---------- Respaldo (exportar / restaurar) ----------

/** Rutas de un respaldo: config, usuarios y, por empresa, el documento y todas sus colecciones. */
export function rutasRespaldo(empresaIds, { incluirUsuarios = true, incluirImagenes = false } = {}) {
  const r = ["config"];
  if (incluirUsuarios) r.push("usuarios");
  if (incluirImagenes) r.push("imagenes", "imagenesIndice");
  r.push("empresas");
  for (const e of empresaIds) for (const c of coleccionesEmpresa()) r.push(`empresas/${e}/${c}`);
  return r;
}

export async function armarRespaldo({ leerColeccion, rutas, meta }) {
  const colecciones = {};
  let docs = 0;
  for (const ruta of rutas) {
    let lista = [];
    try {
      lista = await leerColeccion(ruta);
    } catch {
      continue; // sin permiso o inexistente
    }
    if (!lista.length) continue;
    if (ruta === "empresas" && meta.empresaIds?.length) lista = lista.filter((d) => meta.empresaIds.includes(d.id));
    colecciones[ruta] = Object.fromEntries(lista.map((d) => {
      const { id, ...resto } = d;
      return [id, aJSON(resto)];
    }));
    docs += lista.length;
  }
  const cuerpo = { formato: "vertice-respaldo", version: 1, ...meta, generado: new Date().toISOString(), documentos: docs, colecciones };
  const texto = JSON.stringify(cuerpo);
  const huella = await sha256(texto);
  return { texto: JSON.stringify({ ...cuerpo, sha256: huella }), docs, huella };
}

/** Verifica un respaldo leído de un archivo. Devuelve el objeto o lanza error. */
export async function verificarRespaldo(texto) {
  let obj;
  try {
    obj = JSON.parse(texto);
  } catch {
    throw new Error("El archivo no es un JSON válido.");
  }
  if (obj.formato !== "vertice-respaldo") throw new Error("El archivo no es un respaldo de Vértice.");
  const { sha256: huella, ...resto } = obj;
  if (!huella) throw new Error("El respaldo no tiene huella SHA-256.");
  const calculada = await sha256(JSON.stringify(resto));
  if (calculada !== huella) throw new Error("La huella SHA-256 no coincide: el archivo fue modificado o está dañado.");
  return obj;
}

export function contarRespaldo(obj) {
  return Object.fromEntries(Object.entries(obj.colecciones || {}).map(([r, docs]) => [r, Object.keys(docs).length]));
}

// Cuando una versión nueva trae permisos nuevos (por ejemplo «fiscal.crear» para cerrar el IVA), los
// roles ya guardados no los tienen. Esto agrega a cada rol los permisos que el rol trae por defecto y le
// faltan. Nunca quita permisos ni toca los que el administrador apagó a propósito en roles existentes.
export function permisosFaltantes(guardados) {
  const faltan = {};
  for (const [rol, def] of Object.entries(ROLES_DEFECTO)) {
    if (rol === "admin") continue;
    const actuales = guardados?.[rol]?.permisos;
    if (!actuales) continue; // rol nuevo o no personalizado: ya usa los permisos por defecto
    const nuevos = Object.keys(def.permisos).filter((p) => def.permisos[p] && !(p in actuales));
    if (nuevos.length) faltan[rol] = nuevos;
  }
  return faltan;
}
