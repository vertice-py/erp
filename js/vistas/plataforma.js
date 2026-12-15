// Plataforma (sólo administradores): ambientes sandbox/producción, copias de seguridad, integraciones,
// imágenes y cierre automático de sesión.
import { encabezado, icon, toast, cargando, abrirModal, confirmar, renderCampos, conectarCampos, leerCampos, renderTabla, insignia, estadoVacio } from "../ui.js";
import { esc, fmtFecha, fmtFechaHora, hoyISO } from "../utils.js";
import { APP } from "../config.js";
import { RUTAS, ROLES_DEFECTO } from "../modulos.js";
import { ENTORNO, ES_SANDBOX, HOST_LOCAL, URLS, rutaBase, firebaseConfig, FIREBASE_PRODUCCION, FIREBASE_SANDBOX, configuracionValida } from "../entorno.js";
import * as amb from "../plataforma/ambientes.js";
import * as integ from "../plataforma/integraciones.js";
import { configImagenes, dibujarMarcaAgua, obtenerImagen, selectorImagen, reprocesarImagenes, verImagen } from "../imagen.js";
import { configSesion, SESION_DEFECTO } from "../plataforma/sesion.js";

const PESTANAS = [
  ["ambiente", "layers", "Ambiente"],
  ["copias", "database", "Copias de seguridad"],
  ["integraciones", "plug", "Integraciones"],
  ["imagenes", "image", "Imágenes"],
  ["sesion", "clock", "Sesión"],
];

function descargar(nombre, texto, tipo = "application/json") {
  const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const nombreAmbiente = (e) => (e === "sandbox" ? "Sandbox" : "Producción");

export default {
  async render(contenedor, ctx) {
    if (!ctx.esAdmin) {
      contenedor.innerHTML = estadoVacio("Sólo administradores", "La plataforma (ambientes, copias e integraciones) la maneja un administrador.");
      return;
    }
    let pestana = sessionStorage.getItem("p02:plataforma") || "ambiente";
    contenedor.innerHTML = `
      ${encabezado("Plataforma", "Ambientes de prueba y producción, copias de seguridad, conectores con otros sistemas, imágenes y seguridad de la sesión.")}
      <div class="tabs">${PESTANAS.map(([id, ic, t]) => `<button class="tab" data-tab="${id}">${icon(ic)}<span>${esc(t)}</span></button>`).join("")}</div>
      <div data-zona></div>`;
    const zona = contenedor.querySelector("[data-zona]");
    const vistas = { ambiente, copias, integraciones, imagenes, sesion };
    const mostrar = async (id) => {
      pestana = id;
      sessionStorage.setItem("p02:plataforma", id);
      contenedor.querySelectorAll(".tabs .tab").forEach((t) => t.classList.toggle("activo", t.dataset.tab === id));
      zona.innerHTML = cargando();
      try {
        await vistas[id](zona, ctx);
      } catch (e) {
        console.error(e);
        zona.innerHTML = estadoVacio("No se pudo cargar", String(e?.message || e));
      }
    };
    contenedor.querySelectorAll(".tabs .tab").forEach((t) => t.addEventListener("click", () => mostrar(t.dataset.tab)));
    mostrar(PESTANAS.some(([id]) => id === pestana) ? pestana : "ambiente");
  },
};

// =====================================================================================
// Ambiente
// =====================================================================================

async function leerVersion(url) {
  try {
    const r = await fetch(`${url}version.json?nc=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

async function ambiente(zona, ctx) {
  const base = rutaBase();
  const [vPrd, vSb] = await Promise.all([leerVersion(base), leerVersion(`${base}sandbox/`)]);
  const sbListo = configuracionValida(FIREBASE_SANDBOX);
  zona.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h3>${icon("layers")} Dónde estás</h3>
        <dl class="lista-datos">
          <dt>Ambiente</dt><dd>${insignia(ctx.modoLocal ? "Modo local (esta PC)" : nombreAmbiente(ENTORNO), ES_SANDBOX || ctx.modoLocal ? "aviso" : "ok")}</dd>
          <dt>Proyecto Firebase</dt><dd class="mono">${esc(ctx.modoLocal ? "— (datos en el navegador)" : firebaseConfig.projectId)}</dd>
          <dt>Versión de esta pantalla</dt><dd class="mono">v${esc(APP.version)}</dd>
          <dt>Versión publicada en producción</dt><dd class="mono">${vPrd ? `v${esc(vPrd.version)} · ${esc(vPrd.fecha || "")}` : "—"}</dd>
          <dt>Versión publicada en sandbox</dt><dd class="mono">${vSb ? `v${esc(vSb.version)} · ${esc(vSb.fecha || "")}` : "—"}</dd>
        </dl>
        <p class="ayuda">Producción: <a href="${esc(URLS.produccion)}" target="_blank" rel="noopener">${esc(URLS.produccion)}</a><br>Sandbox: <a href="${esc(URLS.sandbox)}" target="_blank" rel="noopener">${esc(URLS.sandbox)}</a>${sbListo ? "" : " (todavía sin proyecto de Firebase)"}</p>
      </div>
      <div class="card">
        <h3>${icon("send")} Promover código a producción</h3>
        <p>Los cambios nuevos se suben siempre a la rama <strong>sandbox</strong> del repositorio y se prueban en el sandbox. Cuando estén bien, la tarea <strong>Promover sandbox a producción</strong> de GitHub une la rama <code>sandbox</code> en <code>main</code> (producción), controla que no haya errores de sintaxis y vuelve a publicar.</p>
        <ol class="pasos">
          <li>Abrí la tarea con el botón (entrás con tu propia cuenta de GitHub).</li>
          <li>Tocá <strong>Run workflow</strong>, escribí <strong>PROMOVER</strong> y confirmá.</li>
          <li>En uno o dos minutos producción muestra la versión nueva.</li>
        </ol>
        <a class="btn btn-primario" href="${esc(URLS.promover)}" target="_blank" rel="noopener">${icon("send")}<span>Abrir «Promover a producción» en GitHub</span></a>
        <p class="ayuda">El sistema nunca guarda claves de GitHub: la aprobación la hacés vos en GitHub.</p>
      </div>
    </div>
    <div class="card" data-roles></div>
    <div class="card" data-refrescar></div>
    <div class="card" data-config></div>`;
  pintarActualizarRoles(zona.querySelector("[data-roles]"), ctx);
  pintarRefresco(zona.querySelector("[data-refrescar]"), ctx);
  pintarPaseConfig(zona.querySelector("[data-config]"), ctx);
}

async function pintarActualizarRoles(cont, ctx) {
  const doc = await ctx.db.leerDoc("config/roles").catch(() => null);
  const faltan = amb.permisosFaltantes(doc?.roles || {});
  const roles = Object.keys(faltan);
  cont.innerHTML = `
    <h3>${icon("key")} Permisos nuevos de esta versión</h3>
    ${roles.length
      ? `<p>Esta versión agregó permisos que tus roles guardados todavía no tienen:</p>
         <ul class="lista-simple">${roles.map((r) => `<li><strong>${esc(ROLES_DEFECTO[r].nombre)}</strong>: <span class="mono">${faltan[r].map(esc).join(", ")}</span></li>`).join("")}</ul>
         <button class="btn btn-primario" data-actualizar>${icon("check")}<span>Actualizar roles con los permisos nuevos</span></button>
         <p class="ayuda">Sólo se agregan los que faltan; no se quita ni se cambia nada de lo que ya configuraste.</p>`
      : `<p>${icon("check")} Tus roles ya tienen todos los permisos de esta versión.</p>`}`;
  cont.querySelector("[data-actualizar]")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try {
      const nuevos = structuredClone(doc?.roles || {});
      for (const [rol, lista] of Object.entries(faltan)) for (const p of lista) nuevos[rol].permisos[p] = true;
      await ctx.db.escribirDoc("config/roles", { roles: nuevos });
      for (const [k, v] of Object.entries(nuevos)) ctx.estado.roles[k] = { ...(ctx.estado.roles[k] || {}), ...v };
      toast("Roles actualizados. Los usuarios ven los permisos nuevos al volver a ingresar.");
      pintarActualizarRoles(cont, ctx);
    } catch (err) {
      toast(err.message || String(err), "error");
      e.currentTarget.disabled = false;
    }
  });
}

function soloDesdeSandbox(cont, titulo, texto) {
  cont.innerHTML = `<h3>${esc(titulo)}</h3><p>${esc(texto)}</p><a class="btn btn-secundario" href="${esc(URLS.sandbox)}" target="_blank" rel="noopener">${icon("link")}<span>Abrir el sandbox</span></a>`;
}

function pintarRefresco(cont, ctx) {
  if (!ES_SANDBOX) return soloDesdeSandbox(cont, "Refrescar el sandbox con datos de producción", "Se hace desde el sandbox: allí elegís qué copiar y si se anonimizan los datos personales. Producción sólo se lee.");
  if (ctx.modoLocal) {
    cont.innerHTML = `<h3>Refrescar con datos de producción</h3><p class="ayuda">No disponible en modo local.</p>`;
    return;
  }
  const progreso = amb.progresoCopia();
  const hayPendiente = Object.keys(progreso).length > 0;
  cont.innerHTML = `
    <h3>${icon("refresh")} Refrescar el sandbox con datos de producción</h3>
    <p>Copia los datos de producción a este sandbox para probar con información real. Producción sólo se lee. Los documentos que ya existan en el sandbox con el mismo identificador se reemplazan.</p>
    ${hayPendiente ? `<div class="alerta alerta-aviso">${icon("info")}<span>Hay una copia anterior sin terminar: al continuar sigue desde donde quedó.</span></div>` : ""}
    <div class="acciones-linea"><button class="btn btn-primario" data-conectar>${icon("key")}<span>Conectar con producción</span></button></div>
    <div data-paso></div>`;
  cont.querySelector("[data-conectar]").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try {
      const otro = await amb.conectarOtroAmbiente("produccion");
      await pasoElegir(cont.querySelector("[data-paso]"), ctx, otro.fb);
    } catch (err) {
      toast(err.message || String(err), "error", 8000);
      e.currentTarget.disabled = false;
    }
  });
}

async function pasoElegir(cont, ctx, fbPrd) {
  const f = fbPrd.fsMod;
  const empresas = (await f.getDocs(f.collection(fbPrd.firestore, "empresas"))).docs.map((d) => ({ id: d.id, ...d.data() }));
  const cols = amb.coleccionesEmpresa();
  cont.innerHTML = `
    <div class="form-grid">
      <div class="campo span-full"><label>Empresas de producción</label>
        <div class="lista-checks">${empresas.map((e) => `<label class="check"><input type="checkbox" name="emp" value="${esc(e.id)}" checked><span>${esc(e.nombre || e.id)}</span></label>`).join("") || "<span class=ayuda>Producción no tiene empresas.</span>"}</div></div>
      <div class="campo span-full"><label>Colecciones</label>
        <div class="lista-checks">${cols.map((c) => `<label class="check"><input type="checkbox" name="col" value="${esc(c)}" ${amb.NO_COPIAR_POR_DEFECTO.includes(c) ? "" : "checked"}><span>${esc(c)}</span></label>`).join("")}</div></div>
      <label class="check"><input type="checkbox" name="anon" checked><span><strong>Anonimizar</strong> nombres, RUC/CI, teléfonos, correos, direcciones y cuentas (recomendado)</span></label>
      <label class="check"><input type="checkbox" name="config" checked><span>Copiar configuración general y roles</span></label>
      <label class="check"><input type="checkbox" name="usuarios"><span>Copiar usuarios (accesos) — no se copia si se anonimiza</span></label>
      <label class="check"><input type="checkbox" name="imagenes"><span>Copiar imágenes (logos, fotos) — pesadas; no se copian si se anonimiza</span></label>
    </div>
    <div class="acciones-linea"><button class="btn btn-secundario" data-estimar>${icon("chart")}<span>Calcular cuánto se copia</span></button></div>
    <div data-estimacion></div>`;
  cont.querySelector("[data-estimar]").addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    const sel = (n) => [...cont.querySelectorAll(`input[name=${n}]:checked`)].map((i) => i.value);
    const anon = cont.querySelector("[name=anon]").checked;
    const rutas = [];
    if (cont.querySelector("[name=config]").checked) rutas.push("config");
    if (cont.querySelector("[name=usuarios]").checked && !anon) rutas.push("usuarios");
    if (cont.querySelector("[name=imagenes]").checked && !anon) rutas.push("imagenes", "imagenesIndice");
    rutas.push("empresas");
    for (const e of sel("emp")) for (const c of sel("col")) rutas.push(`empresas/${e}/${c}`);
    const est = cont.querySelector("[data-estimacion]");
    est.innerHTML = cargando("Contando documentos en producción…");
    try {
      const conteos = {};
      for (const r of rutas) conteos[r] = await amb.contar(fbPrd, r).catch(() => 0);
      const q = amb.estimarCuota(conteos);
      const filas = Object.entries(conteos).filter(([, n]) => n > 0);
      est.innerHTML = `
        <p><strong>${q.docs.toLocaleString("es-PY")}</strong> documentos: unas ${q.lecturas.toLocaleString("es-PY")} lecturas en producción (${q.porcentajeLecturas} % del límite diario gratuito) y ${q.escrituras.toLocaleString("es-PY")} escrituras en sandbox (${q.porcentajeEscrituras} %).</p>
        ${!q.entraLecturas || !q.entraEscrituras ? `<div class="alerta alerta-aviso">${icon("alert")}<span>Supera el 80 % del límite diario del plan gratuito. Elegí menos colecciones o hacelo en varios días: la copia se puede detener y continuar.</span></div>` : ""}
        <details><summary>Detalle por colección</summary><ul class="lista-simple">${filas.map(([r, n]) => `<li><span class="mono">${esc(r)}</span> · ${n}</li>`).join("")}</ul></details>
        <div class="acciones-linea"><button class="btn btn-primario" data-copiar>${icon("download")}<span>Copiar a este sandbox</span></button><button class="btn btn-fantasma" data-detener hidden>${icon("ban")}<span>Detener</span></button></div>
        <div class="progreso" hidden><div class="progreso-barra"><span></span></div><small data-estado></small></div>`;
      let detener = false;
      est.querySelector("[data-detener]").addEventListener("click", () => { detener = true; });
      est.querySelector("[data-copiar]").addEventListener("click", async (e2) => {
        if (!(await confirmar(`¿Copiar ${q.docs} documentos de producción a este sandbox${anon ? " (anonimizados)" : " SIN anonimizar"}?`, { textoOk: "Copiar" }))) return;
        e2.currentTarget.disabled = true;
        est.querySelector("[data-detener]").hidden = false;
        const prog = est.querySelector(".progreso");
        prog.hidden = false;
        try {
          const r = await amb.copiarRutas(fbPrd, ctx.fb, filas.map(([ruta]) => ruta), {
            anonimizar: anon,
            detener: () => detener,
            alAvanzar: ({ ruta, copiados }) => {
              prog.querySelector("span").style.width = `${Math.min(100, Math.round((copiados / Math.max(1, q.docs)) * 100))}%`;
              prog.querySelector("[data-estado]").textContent = `${copiados} de ${q.docs} · ${ruta}`;
            },
          });
          ctx.db.limpiarCache();
          toast(r.detenido ? `Copia detenida: ${r.copiados} documentos copiados. Podés continuar después.` : `Listo: ${r.copiados} documentos copiados al sandbox.`, r.detenido ? "aviso" : "ok", 7000);
          if (!r.detenido) await ctx.recargarEmpresas();
        } catch (err) {
          toast(`La copia se interrumpió: ${err.message || err}. Podés continuar: sigue desde donde quedó.`, "error", 9000);
        } finally {
          est.querySelector("[data-detener]").hidden = true;
        }
      });
    } catch (err) {
      est.innerHTML = `<div class="alerta alerta-error">${icon("alert")}<span>${esc(err.message || err)}</span></div>`;
    } finally {
      btn.disabled = false;
    }
  });
}

async function leerConfigActual(ctx, empresaIds) {
  const global = {};
  for (const r of amb.CONFIG_GLOBAL) global[r] = await ctx.db.leerDoc(r).catch(() => null);
  const empresas = {};
  for (const id of empresaIds) {
    const e = ctx.estado.empresas.find((x) => x.id === id);
    if (!e) continue;
    const colecciones = {};
    for (const c of amb.CONFIG_EMPRESA_COLECCIONES) {
      const lista = await ctx.db.listar(`empresas/${id}/${c}`, { fresco: true, incluirEliminados: true }).catch(() => []);
      colecciones[c] = Object.fromEntries(lista.map((d) => [d.id, d]));
    }
    empresas[id] = { parametros: e.parametros || {}, colecciones };
  }
  return { global, empresas };
}

async function leerConfigRemota(fb, empresaIds) {
  const f = fb.fsMod;
  const global = {};
  for (const r of amb.CONFIG_GLOBAL) {
    const s = await f.getDoc(f.doc(fb.firestore, r)).catch(() => null);
    global[r] = s?.exists() ? s.data() : null;
  }
  const empresas = {};
  for (const id of empresaIds) {
    const s = await f.getDoc(f.doc(fb.firestore, "empresas", id)).catch(() => null);
    if (!s?.exists()) continue;
    const colecciones = {};
    for (const c of amb.CONFIG_EMPRESA_COLECCIONES) {
      const snap = await f.getDocs(f.collection(fb.firestore, `empresas/${id}/${c}`)).catch(() => null);
      colecciones[c] = Object.fromEntries((snap?.docs || []).map((d) => [d.id, d.data()]));
    }
    empresas[id] = { parametros: s.data().parametros || {}, colecciones };
  }
  return { global, empresas };
}

function pintarPaseConfig(cont, ctx) {
  if (!ES_SANDBOX) return soloDesdeSandbox(cont, "Pasar configuración del sandbox a producción", "Se hace desde el sandbox. Sólo pasa configuración (roles, parámetros, reglas de aprobación, formatos de banco y plan de cuentas): nunca movimientos, contadores, timbrados ni datos de personas.");
  if (ctx.modoLocal) {
    cont.innerHTML = `<h3>Pasar configuración a producción</h3><p class="ayuda">No disponible en modo local.</p>`;
    return;
  }
  cont.innerHTML = `
    <h3>${icon("upload")} Pasar configuración del sandbox a producción</h3>
    <p>Sólo configuración: roles y permisos, configuración general, parámetros de cada empresa (conservando en producción sus contadores y timbrados), reglas de aprobación, formatos de banco y plan de cuentas. <strong>Nunca</strong> movimientos, contadores ni datos de personas. Antes de escribir vas a ver las diferencias.</p>
    <button class="btn btn-secundario" data-comparar>${icon("eye")}<span>Comparar con producción</span></button>
    <div data-difs></div>`;
  cont.querySelector("[data-comparar]").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const dz = cont.querySelector("[data-difs]");
    dz.innerHTML = cargando("Leyendo la configuración de los dos ambientes…");
    try {
      const otro = await amb.conectarOtroAmbiente("produccion");
      const ids = ctx.estado.empresas.map((x) => x.id);
      const [sb, prd] = await Promise.all([leerConfigActual(ctx, ids), leerConfigRemota(otro.fb, ids)]);
      const difs = amb.diferenciasConfig(sb, prd).filter((d) => d.cambio !== "igual");
      if (!difs.length) {
        dz.innerHTML = `<p>${icon("check")} La configuración de producción ya es igual a la del sandbox.</p>`;
        return;
      }
      const nombres = { nuevo: ["Nuevo", "info"], cambia: ["Cambia", "aviso"], "sin-empresa": ["La empresa no existe en producción", "neutro"] };
      dz.innerHTML = `
        <ul class="lista-difs">${difs.map((d, i) => `<li><label class="check"><input type="checkbox" data-i="${i}" ${d.doc ? "checked" : "disabled"}><span class="mono">${esc(d.ruta)}</span></label> ${insignia(...nombres[d.cambio])}</li>`).join("")}</ul>
        <button class="btn btn-primario" data-escribir>${icon("check")}<span>Escribir lo marcado en producción</span></button>`;
      dz.querySelector("[data-escribir]").addEventListener("click", async () => {
        const elegidas = [...dz.querySelectorAll("input[data-i]:checked")].map((i) => difs[Number(i.dataset.i)]).filter((d) => d.doc);
        if (!elegidas.length) return toast("Marcá al menos un cambio.", "aviso");
        if (!(await confirmar(`¿Escribir ${elegidas.length} cambio(s) de configuración en PRODUCCIÓN? Queda registrado en la auditoría de producción.`, { textoOk: "Escribir en producción", peligro: true }))) return;
        await escribirConfigEnProduccion(otro.fb, ctx, elegidas);
        toast("Configuración pasada a producción.");
        dz.innerHTML = `<p>${icon("check")} ${elegidas.length} cambio(s) escritos en producción.</p>`;
      });
    } catch (err) {
      dz.innerHTML = `<div class="alerta alerta-error">${icon("alert")}<span>${esc(err.message || err)}</span></div>`;
    } finally {
      btn.disabled = false;
    }
  });
}

async function escribirConfigEnProduccion(fb, ctx, cambios) {
  const f = fb.fsMod;
  const yo = String(fb.auth.currentUser?.email || "").toLowerCase();
  const ahora = new Date().toISOString();
  const b = f.writeBatch(fb.firestore);
  const porEmpresa = new Map();
  for (const c of cambios) {
    const sello = { updatedAt: ahora, updatedBy: yo };
    if (c.ruta.endsWith("#parametros")) {
      const id = c.ruta.split("/")[1].replace("#parametros", "");
      b.set(f.doc(fb.firestore, "empresas", id), { ...c.doc, ...sello }, { merge: true });
      porEmpresa.set(id, [...(porEmpresa.get(id) || []), "parámetros"]);
    } else {
      b.set(f.doc(fb.firestore, c.ruta), { ...c.doc, ...sello, createdBy: c.doc.createdBy || yo, createdAt: c.doc.createdAt || ahora }, { merge: false });
      const m = c.ruta.match(/^empresas\/([^/]+)\/([^/]+)/);
      if (m) porEmpresa.set(m[1], [...(porEmpresa.get(m[1]) || []), m[2]]);
    }
  }
  for (const [id, cosas] of porEmpresa) {
    b.set(f.doc(f.collection(fb.firestore, `empresas/${id}/auditoria`)), {
      fecha: ahora, en: f.serverTimestamp(), usuario: yo, coleccion: "configuracion", registro: id, operacion: "configuración desde sandbox",
      resumen: `Pasado desde el sandbox: ${[...new Set(cosas)].join(", ")}`.slice(0, 300),
    });
  }
  await b.commit();
}

// =====================================================================================
// Copias de seguridad
// =====================================================================================

async function copias(zona, ctx) {
  const puedeRestaurar = ES_SANDBOX || ctx.modoLocal;
  zona.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h3>${icon("download")} Exportar ahora</h3>
        <p>Descarga un archivo JSON con los datos y su huella SHA-256 (para comprobar que no se modificó).</p>
        <div class="form-grid">
          <div class="campo"><label>Alcance</label><select data-alcance><option value="empresa">Sólo ${esc(ctx.empresa?.nombre || "la empresa actual")}</option><option value="todo">Todas las empresas</option></select></div>
          <label class="check"><input type="checkbox" data-usuarios checked><span>Incluir usuarios y roles</span></label>
          <label class="check"><input type="checkbox" data-imagenes><span>Incluir imágenes (archivo más pesado)</span></label>
        </div>
        <button class="btn btn-primario" data-exportar>${icon("download")}<span>Exportar respaldo</span></button>
        <p class="ayuda" data-huella></p>
      </div>
      <div class="card">
        <h3>${icon("clock")} Copia nocturna automática</h3>
        <p>Todas las noches una tarea de GitHub lee la base con una cuenta de <strong>sólo lectura</strong>, cifra la copia y la guarda en el repositorio privado <strong>respaldos</strong>. Para leerla hace falta la clave de descifrado que tiene el dueño.</p>
        <div class="acciones-linea">
          <a class="btn btn-secundario" href="${esc(URLS.respaldosActions)}" target="_blank" rel="noopener">${icon("eye")}<span>Ver las últimas copias</span></a>
          <a class="btn btn-fantasma" href="${esc(URLS.respaldos)}" target="_blank" rel="noopener">${icon("link")}<span>Repositorio de respaldos</span></a>
        </div>
      </div>
    </div>
    <div class="card">
      <h3>${icon("upload")} Restaurar un respaldo</h3>
      ${puedeRestaurar
        ? `<p>Restaura un archivo exportado en <strong>este ${ctx.modoLocal ? "modo local" : "sandbox"}</strong>. Los documentos con el mismo identificador se reemplazan.</p>
           <label class="btn btn-secundario">${icon("upload")}<span>Elegir archivo…</span><input type="file" accept="application/json,.json" hidden data-archivo></label>
           <div data-restaurar></div>`
        : `<p>Por seguridad, en producción no se restaura desde la pantalla. Restaurá primero en el sandbox, revisá que esté bien y, si hace falta volver producción atrás, pedilo al responsable técnico.</p>`}
    </div>`;
  zona.querySelector("[data-exportar]").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const todo = zona.querySelector("[data-alcance]").value === "todo";
      const empresaIds = todo ? ctx.estado.empresas.map((x) => x.id) : [ctx.empresa?.id].filter(Boolean);
      const rutas = amb.rutasRespaldo(empresaIds, { incluirUsuarios: zona.querySelector("[data-usuarios]").checked, incluirImagenes: zona.querySelector("[data-imagenes]").checked });
      const r = await amb.armarRespaldo({
        rutas,
        leerColeccion: (ruta) => ctx.db.listar(ruta, { fresco: true, incluirEliminados: true }),
        meta: { sistema: "vertice-erp", entorno: ctx.modoLocal ? "local" : ENTORNO, proyecto: ctx.modoLocal ? "local" : firebaseConfig.projectId, empresaIds, version: APP.version },
      });
      descargar(`respaldo-erp-${ctx.modoLocal ? "local" : ENTORNO}-${hoyISO()}.json`, r.texto);
      zona.querySelector("[data-huella]").innerHTML = `${r.docs} documentos · SHA-256 <span class="mono">${esc(r.huella)}</span>`;
      toast(`Respaldo exportado: ${r.docs} documentos.`);
    } catch (err) {
      toast(err.message || String(err), "error", 7000);
    } finally {
      btn.disabled = false;
    }
  });
  zona.querySelector("[data-archivo]")?.addEventListener("change", async (e) => {
    const archivo = e.target.files[0];
    if (!archivo) return;
    const caja = zona.querySelector("[data-restaurar]");
    try {
      const obj = await amb.verificarRespaldo(await archivo.text());
      const conteos = amb.contarRespaldo(obj);
      const total = Object.values(conteos).reduce((s, n) => s + n, 0);
      const q = amb.estimarCuota(conteos);
      caja.innerHTML = `
        <p>${icon("check")} Huella verificada. Respaldo de <strong>${esc(obj.sistema || "")}</strong> (${esc(obj.entorno || "")}, ${esc(fmtFechaHora ? fmtFechaHora(obj.generado) : obj.generado)}) con ${total} documentos.</p>
        ${!ctx.modoLocal && !q.entraEscrituras ? `<div class="alerta alerta-aviso">${icon("alert")}<span>Son ${q.escrituras} escrituras (${q.porcentajeEscrituras} % del límite diario gratuito).</span></div>` : ""}
        <button class="btn btn-peligro" data-ok>${icon("upload")}<span>Restaurar en este ${ctx.modoLocal ? "modo local" : "sandbox"}</span></button>`;
      caja.querySelector("[data-ok]").addEventListener("click", async () => {
        if (!(await confirmar(`¿Restaurar ${total} documentos? Los que tengan el mismo identificador se reemplazan.`, { textoOk: "Restaurar", peligro: true }))) return;
        if (ctx.modoLocal) {
          const datos = JSON.parse(localStorage.getItem("p02:datos") || "{}");
          for (const [ruta, docs] of Object.entries(obj.colecciones)) datos[ruta] = { ...(datos[ruta] || {}), ...amb.desdeJSON(docs, null) };
          localStorage.setItem("p02:datos", JSON.stringify(datos));
          toast("Respaldo restaurado. Se recarga la pantalla.");
          setTimeout(() => location.reload(), 900);
          return;
        }
        for (const [ruta, docs] of Object.entries(obj.colecciones)) {
          await amb.escribirDocs(ctx.fb, ruta, Object.entries(docs).map(([id, d]) => ({ id, datos: amb.desdeJSON(d, ctx.fb.fsMod) })));
        }
        ctx.db.limpiarCache();
        toast("Respaldo restaurado en el sandbox.");
      });
    } catch (err) {
      caja.innerHTML = `<div class="alerta alerta-error">${icon("alert")}<span>${esc(err.message || err)}</span></div>`;
    }
  });
}

// =====================================================================================
// Integraciones
// =====================================================================================

function camposDeTipo(tipo) {
  return integ.TIPOS_INTEGRACION[tipo].campos.map((c) => {
    if (c.tipo === "eventos") return { ...c, tipo: "eventos" };
    return {
      nombre: c.id, etiqueta: c.etiqueta, ayuda: c.ayuda, ancho: c.tipo === "area" ? 2 : undefined,
      tipo: c.tipo === "area" ? "textarea" : c.tipo === "casilla" ? "checkbox" : c.tipo === "seleccion" ? "select" : c.tipo === "numero" ? "numero" : "text",
      opciones: c.opciones, defecto: c.defecto, textoCheck: c.tipo === "casilla" ? c.etiqueta : undefined, filas: 4,
    };
  });
}

function editarIntegracion(ctx, tipo, existente, alGuardar) {
  const def = integ.TIPOS_INTEGRACION[tipo];
  const cfg = integ.configCompleta(tipo, existente?.config);
  const campos = camposDeTipo(tipo);
  const normales = campos.filter((c) => c.tipo !== "eventos");
  const conEventos = campos.some((c) => c.tipo === "eventos");
  const contenido = document.createElement("div");
  contenido.innerHTML = `
    <p class="ayuda">${esc(def.descripcion)}</p>
    <div class="form-grid">
      ${tipo === "webhook" ? `<div class="campo span-2"><label for="f__nombre">Nombre</label><input id="f__nombre" value="${esc(existente?.nombre || "")}" placeholder="Ej.: Aviso al sistema de logística"></div>` : ""}
      ${renderCampos(normales, cfg)}
      ${conEventos ? `<div class="campo span-2"><label>Eventos que lo disparan</label><div class="lista-checks">${Object.entries(integ.EVENTOS).filter(([k]) => k !== "prueba").map(([k, t]) => `<label class="check"><input type="checkbox" name="_ev" value="${esc(k)}" ${(cfg.eventos || []).includes(k) ? "checked" : ""}><span>${esc(t)}</span></label>`).join("")}</div></div>` : ""}
      <label class="check"><input type="checkbox" id="f__activo" ${existente?.activo === false ? "" : "checked"}><span>Activa</span></label>
    </div>`;
  conectarCampos(contenido);
  abrirModal({
    titulo: `${def.nombre}${existente ? "" : " · nueva"}`,
    ancho: "lg",
    contenido,
    acciones: [
      { texto: "Cancelar" },
      {
        texto: "Guardar", clase: "btn-primario", icono: "check",
        onClick: async () => {
          const v = leerCampos(contenido, normales);
          if (conEventos) v.eventos = [...contenido.querySelectorAll("input[name=_ev]:checked")].map((i) => i.value);
          if (conEventos && !v.eventos.length) throw new Error("Elegí al menos un evento.");
          await integ.guardarIntegracion(ctx, { tipo, nombre: contenido.querySelector("#f__nombre")?.value.trim() || def.nombre, activo: contenido.querySelector("#f__activo").checked, config: v }, existente?.id || null);
          toast("Integración guardada.");
          await alGuardar();
        },
      },
    ],
  });
}

async function probarIntegracion(ctx, i) {
  if (i.tipo === "webhook") {
    const r = await integ.ejecutarWebhook(ctx, i, "prueba", { id: "prueba", numero: "001-001-0000000", total: 110000, terceroNombre: "Cliente de prueba", fecha: hoyISO() }, { probar: true });
    toast(r.ok ? `Respondió ${r.estado}: OK.` : `Falló (${r.estado || "sin respuesta"}): ${r.mensaje}`, r.ok ? "ok" : "error", 8000);
  } else if (i.tipo === "gemini") {
    try {
      toast("Probando Gemini…", "info", 4000);
      const inicio = Date.now();
      const m = await integ.modeloGemini(ctx);
      const r = await m.generateContent("Prueba de conexión del ERP: en una sola línea, ¿qué tasas de IVA hay en Paraguay?");
      const seg = ((Date.now() - inicio) / 1000).toFixed(1);
      toast(`Gemini conectado (${m.ultimoModelo}, ${seg} s): ${r.response.text().slice(0, 120)}`, "ok", 9000);
    } catch (e) {
      toast(integ.explicarErrorGemini(e), "error", 9000);
    }
  } else if (i.tipo === "googleMaps") {
    const { cargarMaps } = await import("../plataforma/mapas.js");
    const cfg = integ.configCompleta("googleMaps", i.config);
    if (!cfg.clave) return toast("Falta la clave.", "aviso");
    await cargarMaps(cfg.clave);
    toast("Google Maps cargó correctamente.");
  } else if (i.tipo === "bcp") {
    const v = await integ.traerCotizacionPorPuente(ctx);
    const doc = await integ.guardarCotizacion(ctx, { fecha: hoyISO(), ...v });
    toast(`Cotización del ${fmtFecha(doc.fecha)} guardada.`);
  } else if (i.tipo === "sifen") {
    const r = await integ.llamarPuente("/estado");
    toast(`Puente activo · ambiente ${r.ambiente} · ${r.empresas?.length || 0} empresa(s) con certificado.`, "ok", 7000);
  }
}

async function integraciones(zona, ctx) {
  const lista = await integ.listarIntegraciones(ctx, { fresco: true });
  const puente = integ.puenteLocal();
  const estadoTipo = (tipo) => lista.filter((i) => i.tipo === tipo);
  const ipsRuta = Object.keys(RUTAS).find((r) => /ips/i.test(r));
  zona.innerHTML = `
    <div class="card">
      <h3>${icon("plug")} Puente en esta PC</h3>
      <p>Programa chico que corre en la PC de la empresa (<span class="mono">herramientas/puente</span>). Guarda las claves y certificados que el navegador no debe ver, y hace las llamadas a SIFEN, bancos y otros sistemas. Su dirección y token quedan <strong>sólo en este navegador</strong>.</p>
      <div class="form-grid">
        <div class="campo"><label for="pu-url">Dirección</label><input id="pu-url" value="${esc(puente?.url || "http://localhost:8787")}"></div>
        <div class="campo"><label for="pu-tok">Token</label><input id="pu-tok" type="password" value="${esc(puente?.token || "")}" autocomplete="off"></div>
      </div>
      <div class="acciones-linea"><button class="btn btn-secundario" data-pu-guardar>${icon("check")}<span>Guardar en este navegador</span></button><button class="btn btn-fantasma" data-pu-probar>${icon("bolt")}<span>Probar</span></button>${puente ? insignia("Configurado", "ok") : insignia("Sin configurar", "neutro")}</div>
    </div>
    <div class="grilla-integraciones">
      ${Object.entries(integ.TIPOS_INTEGRACION).map(([tipo, def]) => {
        const items = estadoTipo(tipo);
        return `<div class="card integracion">
          <div class="integracion-cab">${icon(def.icono)}<strong>${esc(def.nombre)}</strong>${items.length ? insignia(items.some((x) => x.activo !== false) ? "Activa" : "Inactiva", items.some((x) => x.activo !== false) ? "ok" : "neutro") : insignia("Sin configurar", "neutro")}</div>
          <p class="ayuda">${esc(def.descripcion)}</p>
          ${items.map((i) => `<div class="integracion-item"><span>${esc(i.nombre || def.nombre)}${tipo === "webhook" ? ` · <small class="mono">${esc((i.config?.url || "").slice(0, 48))}</small>` : ""}</span>
            <span><button class="btn btn-fantasma btn-chico" data-editar="${esc(i.id)}">${icon("edit")}<span>Configurar</span></button><button class="btn btn-fantasma btn-chico" data-probar="${esc(i.id)}">${icon("bolt")}<span>Probar</span></button></span></div>`).join("")}
          ${!items.length || !def.unica ? `<button class="btn btn-secundario btn-chico" data-nueva="${esc(tipo)}">${icon("plus")}<span>${items.length ? "Agregar otro" : "Configurar"}</span></button>` : ""}
        </div>`;
      }).join("")}
    </div>
    <div class="grid-2">
      <div class="card">
        <h3>${icon("book")} Archivos para el Estado</h3>
        <p class="ayuda">DNIT, IPS y MTESS no ofrecen API pública: el sistema genera el archivo y se sube en su portal.</p>
        <ul class="lista-simple">${integ.ARCHIVOS_ESTADO.map((a) => {
          const ruta = a.id === "ipsRei" ? ipsRuta : a.ruta;
          const disponible = ruta && RUTAS[ruta];
          return `<li>${disponible ? `<a href="#/${esc(ruta)}">${esc(a.nombre)}</a>` : esc(a.nombre)} ${insignia(disponible ? "Disponible" : "Próximamente", disponible ? "ok" : "neutro")}</li>`;
        }).join("")}</ul>
      </div>
      <div class="card">
        <h3>${icon("send")} Enviar a Vértice Contable</h3>
        <p class="ayuda">Genera un paquete con las facturas de compra y venta confirmadas del periodo, con huella SHA-256, para importarlo en Vértice Contable (Libro IVA y RG 90).</p>
        <div class="form-grid"><div class="campo"><label>Desde</label><input type="date" data-desde value="${esc(`${ctx.periodo}-01`)}"></div><div class="campo"><label>Hasta</label><input type="date" data-hasta value="${esc(hoyISO())}"></div></div>
        <button class="btn btn-secundario" data-contable>${icon("download")}<span>Descargar paquete</span></button>
      </div>
    </div>
    <div class="card"><h3>${icon("list")} Últimas ejecuciones</h3><div data-log>${cargando()}</div></div>`;

  const recargar = () => integraciones(zona, ctx);
  zona.querySelector("[data-pu-guardar]").addEventListener("click", () => {
    try {
      integ.guardarPuenteLocal({ url: zona.querySelector("#pu-url").value.trim(), token: zona.querySelector("#pu-tok").value });
      toast("Puente guardado en este navegador.");
      recargar();
    } catch (e) {
      toast(e.message, "error");
    }
  });
  zona.querySelector("[data-pu-probar]").addEventListener("click", async () => {
    try {
      const r = await integ.llamarPuente("/estado");
      toast(`Puente activo (${r.version || "v1"}) · proxy ${r.proxy ? `con ${r.proxy} destino(s) permitido(s)` : "sin destinos"} · SIFEN ${r.sifen ? "listo" : "sin instalar"}.`, "ok", 8000);
    } catch (e) {
      toast(e.message, "error", 8000);
    }
  });
  zona.querySelectorAll("[data-nueva]").forEach((b) => b.addEventListener("click", () => editarIntegracion(ctx, b.dataset.nueva, null, recargar)));
  zona.querySelectorAll("[data-editar]").forEach((b) => b.addEventListener("click", () => {
    const i = lista.find((x) => x.id === b.dataset.editar);
    editarIntegracion(ctx, i.tipo, i, recargar);
  }));
  zona.querySelectorAll("[data-probar]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await probarIntegracion(ctx, lista.find((x) => x.id === b.dataset.probar));
    } catch (e) {
      toast(e.message || String(e), "error", 8000);
    } finally {
      b.disabled = false;
      pintarLog();
    }
  }));
  zona.querySelector("[data-contable]").addEventListener("click", async () => {
    try {
      const desde = zona.querySelector("[data-desde]").value;
      const hasta = zona.querySelector("[data-hasta]").value;
      if (!desde || !hasta || desde > hasta) throw new Error("Revisá el rango de fechas.");
      const r = await integ.paqueteParaContable(ctx, { desde, hasta });
      descargar(`vertice-comprobantes-${desde}-a-${hasta}.json`, r.texto);
      toast(`Paquete con ${r.cantidad} comprobantes descargado.`);
    } catch (e) {
      toast(e.message || String(e), "error");
    }
  });
  const pintarLog = async () => {
    const cont = zona.querySelector("[data-log]");
    const filas = (await ctx.db.listar(ctx.rutaEmpresa("integracionesLog"), { fresco: true }).catch(() => [])).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, 50);
    cont.innerHTML = "";
    renderTabla(cont, {
      buscar: false,
      columnas: [
        { titulo: "Fecha", campo: "fecha", formato: (v) => esc(fmtFechaHora(v)) },
        { titulo: "Conector", campo: "integracionNombre" },
        { titulo: "Evento", campo: "evento", formato: (v) => esc(integ.EVENTOS[v] || v) },
        { titulo: "Documento", campo: "numero" },
        { titulo: "Resultado", valor: (f) => (f.ok ? "OK" : "Error"), formato: (v, f) => `${insignia(v, v === "OK" ? "ok" : "error")} <small class="ayuda">${esc(String(f?.estado || ""))} ${esc(f?.mensaje || "")}</small>` },
      ],
      filas,
      vacio: "Todavía no se ejecutó ningún conector.",
    });
  };
  pintarLog();
}

// =====================================================================================
// Imágenes
// =====================================================================================

function muestraCanvas(lado = 640) {
  const c = document.createElement("canvas");
  c.width = lado;
  c.height = Math.round(lado * 0.66);
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, c.width, c.height);
  grad.addColorStop(0, "#d9e7f5");
  grad.addColorStop(1, "#8fb3d9");
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#ffffffaa";
  g.fillRect(c.width * 0.18, c.height * 0.2, c.width * 0.42, c.height * 0.6);
  g.fillStyle = "#0b2545";
  g.font = "600 22px Inter, system-ui, sans-serif";
  g.fillText("Vista previa", c.width * 0.22, c.height * 0.32);
  return c;
}

async function imagenes(zona, ctx) {
  const cfg = configImagenes(ctx.params);
  const m = cfg.marcaAgua;
  zona.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h3>${icon("image")} Tamaño y formato</h3>
        <div class="form-grid">
          <div class="campo"><label for="im-lado">Lado máximo (px)</label><input id="im-lado" type="number" min="480" max="3000" step="40" value="${esc(cfg.maxLado)}"><small class="ayuda">1600 alcanza para catálogos y zoom. Menos = más liviano.</small></div>
          <div class="campo"><label for="im-cal">Calidad (0,40 a 0,95)</label><input id="im-cal" type="number" min="0.4" max="0.95" step="0.01" value="${esc(cfg.calidad)}"><small class="ayuda">0,72 es un buen equilibrio entre peso y nitidez.</small></div>
        </div>
        <p class="ayuda">Las fotos se guardan como WebP${""} (JPEG si el navegador no lo soporta) por debajo de ~600 KB, con una miniatura de 320 px para las listas.</p>
        <h3>${icon("pen")} Marca de agua</h3>
        <div class="form-grid">
          <label class="check span-2"><input type="checkbox" id="im-activa" ${m.activa ? "checked" : ""}><span>Poner marca de agua en las fotos nuevas (productos y catálogos; nunca en documentos ni cédulas)</span></label>
          <div class="campo"><label for="im-tipo">Tipo</label><select id="im-tipo"><option value="texto" ${m.tipo !== "logo" ? "selected" : ""}>Texto</option><option value="logo" ${m.tipo === "logo" ? "selected" : ""}>Logo</option></select></div>
          <div class="campo"><label for="im-texto">Texto</label><input id="im-texto" value="${esc(m.texto || ctx.empresa?.nombre || "")}" maxlength="60"></div>
          <div class="campo"><label for="im-pos">Posición</label><select id="im-pos">${[["abajo-derecha", "Abajo a la derecha"], ["centro", "Centro"], ["mosaico", "Mosaico (toda la foto)"]].map(([v, t]) => `<option value="${v}" ${m.posicion === v ? "selected" : ""}>${t}</option>`).join("")}</select></div>
          <div class="campo"><label for="im-op">Opacidad</label><input id="im-op" type="range" min="0.05" max="0.9" step="0.05" value="${esc(m.opacidad)}"></div>
          <div class="campo"><label for="im-tam">Tamaño</label><input id="im-tam" type="range" min="0.02" max="0.2" step="0.01" value="${esc(m.tamano)}"></div>
          <label class="check span-2"><input type="checkbox" id="im-orig" ${cfg.guardarOriginal ? "checked" : ""}><span>Guardar también la foto original sin marca (permite cambiar la marca después; ocupa el doble)</span></label>
          <div class="span-2" data-logo></div>
        </div>
        <button class="btn btn-primario" data-guardar>${icon("check")}<span>Guardar configuración</span></button>
      </div>
      <div class="card">
        <h3>${icon("eye")} Vista previa</h3>
        <div class="vista-previa-marca"><canvas data-previa></canvas></div>
        <label class="btn btn-fantasma btn-chico">${icon("upload")}<span>Probar con una foto mía</span><input type="file" accept="image/*" hidden data-muestra></label>
      </div>
    </div>
    <div class="card"><h3>${icon("layers")} Galería de imágenes de la empresa</h3><div data-galeria>${cargando()}</div></div>`;

  let logoId = m.logoId || ctx.empresa?.logoId || "";
  let logoImg = null;
  let fondo = muestraCanvas();
  const lienzo = zona.querySelector("[data-previa]");
  const leer = () => ({
    maxLado: Number(zona.querySelector("#im-lado").value) || 1600,
    calidad: Number(zona.querySelector("#im-cal").value) || 0.72,
    guardarOriginal: zona.querySelector("#im-orig").checked,
    marcaAgua: {
      activa: zona.querySelector("#im-activa").checked,
      tipo: zona.querySelector("#im-tipo").value,
      texto: zona.querySelector("#im-texto").value.trim(),
      logoId,
      posicion: zona.querySelector("#im-pos").value,
      opacidad: Number(zona.querySelector("#im-op").value),
      tamano: Number(zona.querySelector("#im-tam").value),
    },
  });
  const cargarLogo = async () => {
    logoImg = null;
    const url = logoId ? await obtenerImagen(ctx.db, logoId) : "";
    if (!url) return;
    await new Promise((res) => { const i = new Image(); i.onload = () => { logoImg = i; res(); }; i.onerror = res; i.src = url; });
  };
  const previa = () => {
    const c = leer();
    lienzo.width = fondo.width;
    lienzo.height = fondo.height;
    const g = lienzo.getContext("2d");
    g.drawImage(fondo, 0, 0);
    dibujarMarcaAgua(g, lienzo.width, lienzo.height, { ...c.marcaAgua, activa: true }, logoImg);
    if (!c.marcaAgua.activa) {
      g.fillStyle = "rgba(255,255,255,.75)";
      g.fillRect(0, 0, lienzo.width, 28);
      g.fillStyle = "#333";
      g.font = "13px Inter, system-ui, sans-serif";
      g.fillText("Marca de agua desactivada (así se vería activada)", 10, 18);
    }
  };
  await selectorImagen(zona.querySelector("[data-logo]"), {
    db: ctx.db, id: logoId, tipo: "logo", titulo: "Logo para la marca de agua", ayuda: "PNG con fondo transparente. Si no subís uno, se usa el logo de la empresa.",
    alCambiar: async (id) => { logoId = id; await cargarLogo(); previa(); },
  });
  zona.querySelectorAll("input, select").forEach((i) => i.addEventListener("input", previa));
  zona.querySelector("[data-muestra]").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const esc2 = Math.min(1, 900 / Math.max(img.width, img.height));
    fondo = document.createElement("canvas");
    fondo.width = Math.round(img.width * esc2);
    fondo.height = Math.round(img.height * esc2);
    fondo.getContext("2d").drawImage(img, 0, 0, fondo.width, fondo.height);
    URL.revokeObjectURL(url);
    previa();
  });
  zona.querySelector("[data-guardar]").addEventListener("click", async () => {
    try {
      const c = leer();
      if (c.marcaAgua.activa && c.marcaAgua.tipo === "texto" && !c.marcaAgua.texto) throw new Error("Escribí el texto de la marca de agua.");
      if (c.marcaAgua.activa && c.marcaAgua.tipo === "logo" && !logoId) throw new Error("Subí el logo para la marca de agua.");
      await ctx.guardarParametros({ imagenes: c });
      toast("Configuración de imágenes guardada.");
    } catch (e) {
      toast(e.message || String(e), "error");
    }
  });
  await cargarLogo();
  previa();

  // Galería
  const gal = zona.querySelector("[data-galeria]");
  const pintarGaleria = async () => {
    const lista = await ctx.db.listar("imagenesIndice", { donde: [["empresaId", "==", ctx.empresa.id]], fresco: true }).catch(() => []);
    const total = lista.reduce((s, x) => s + (Number(x.bytes) || 0), 0);
    gal.innerHTML = lista.length
      ? `<p class="ayuda">${lista.length} imagen(es) · ${(total / 1024 / 1024).toFixed(2)} MB en total.</p>
         <div class="galeria">${lista.map((x) => `<figure class="galeria-item" data-id="${esc(x.id)}">${x.mini ? `<img src="${esc(x.mini)}" alt="${esc(x.nombre || "")}" loading="lazy">` : `<span>${icon("image")}</span>`}<figcaption>${esc(x.nombre || x.tipo || "")}<br><small>${Math.round((x.bytes || 0) / 1024)} KB · ${x.ancho}×${x.alto}${x.conMarca ? " · con marca" : ""}</small></figcaption></figure>`).join("")}</div>
         <button class="btn btn-secundario" data-reprocesar>${icon("refresh")}<span>Reprocesar todas con la configuración actual</span></button>
         <small class="ayuda">Las que guardaron el original sin marca se vuelven a marcar; el resto sólo se recomprime (no se pone una marca encima de otra).</small>`
      : `<p class="ayuda">Todavía no hay fotos cargadas para esta empresa. Las fotos de productos aparecen acá.</p>`;
    gal.querySelectorAll("[data-id]").forEach((f) => f.addEventListener("click", () => verImagen(ctx.db, f.dataset.id, "Imagen")));
    gal.querySelector("[data-reprocesar]")?.addEventListener("click", async (e) => {
      if (!(await confirmar(`¿Reprocesar ${lista.length} imagen(es)?`, { textoOk: "Reprocesar" }))) return;
      const b = e.currentTarget;
      b.disabled = true;
      try {
        const r = await reprocesarImagenes(ctx.db, lista.map((x) => x.id), leer(), { alAvanzar: (i, n) => { b.querySelector("span").textContent = `Procesando ${i} de ${n}…`; } });
        toast(`${r.procesadas} reprocesada(s), ${r.omitidas} sin cambios, ${Math.round(r.ahorroBytes / 1024)} KB ahorrados.`, "ok", 7000);
        pintarGaleria();
      } catch (err) {
        toast(err.message || String(err), "error");
        b.disabled = false;
      }
    });
  };
  pintarGaleria();
}

// =====================================================================================
// Sesión
// =====================================================================================

async function sesion(zona, ctx) {
  const s = configSesion(ctx.params);
  zona.innerHTML = `
    <div class="card">
      <h3>${icon("clock")} Cierre automático de la sesión</h3>
      <p>Protege la información si alguien deja la computadora abierta. Se aplica a todas las pestañas abiertas y a los usuarios del portal. Al cerrarse se borran los datos guardados en el navegador.</p>
      <div class="form-grid">
        <div class="campo"><label for="se-inac">Cerrar tras minutos sin actividad</label><input id="se-inac" type="number" min="1" max="480" value="${esc(s.inactividadMin)}"><small class="ayuda">Por defecto ${SESION_DEFECTO.inactividadMin}.</small></div>
        <div class="campo"><label for="se-aviso">Avisar segundos antes</label><input id="se-aviso" type="number" min="10" max="300" value="${esc(s.avisoSeg)}"><small class="ayuda">Muestra «Seguir conectado». Por defecto ${SESION_DEFECTO.avisoSeg}.</small></div>
        <div class="campo"><label for="se-max">Duración máxima de una sesión (horas)</label><input id="se-max" type="number" min="1" max="72" value="${esc(s.maxHoras)}"><small class="ayuda">Aunque haya actividad, pide ingresar de nuevo. Por defecto ${SESION_DEFECTO.maxHoras}.</small></div>
      </div>
      <button class="btn btn-primario" data-guardar>${icon("check")}<span>Guardar</span></button>
    </div>`;
  zona.querySelector("[data-guardar]").addEventListener("click", async () => {
    const nuevo = configSesion({ sesion: { inactividadMin: Number(zona.querySelector("#se-inac").value), avisoSeg: Number(zona.querySelector("#se-aviso").value), maxHoras: Number(zona.querySelector("#se-max").value) } });
    if (nuevo.avisoSeg >= nuevo.inactividadMin * 60) return toast("El aviso tiene que ser menor que el tiempo de inactividad.", "error");
    await ctx.guardarParametros({ sesion: nuevo });
    toast("Listo: rige desde ahora en esta empresa.");
  });
}
