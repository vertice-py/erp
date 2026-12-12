import { uid } from "./utils.js";

const CLAVE_LOCAL = "p02:datos";
const TTL_CACHE = 60_000;

let adaptador = null;
let usuario = null;
let auditar = () => false;
let permiso = () => true;
// Colecciones donde "eliminar" es lógico (va a la papelera). El resto (config, imágenes de sistema) se borra directo.
const SIN_PAPELERA = /^(config|usuarios|imagenes|imagenesIndice)(\/|$)|\/(auditoria|contadores|integracionesLog)$/;
const cache = new Map();

function separarRutaDoc(rutaDoc) {
  const partes = rutaDoc.split("/");
  return { ruta: partes.slice(0, -1).join("/"), id: partes[partes.length - 1] };
}

function cumple(doc, [campo, op, valor]) {
  const v = doc[campo];
  switch (op) {
    case "==": return v === valor;
    case "!=": return v !== valor;
    case ">=": return v >= valor;
    case "<=": return v <= valor;
    case ">": return v > valor;
    case "<": return v < valor;
    case "in": return Array.isArray(valor) && valor.includes(v);
    case "array-contains": return Array.isArray(v) && v.includes(valor);
    default: return true;
  }
}

function crearAdaptadorLocal() {
  let datos;
  try {
    datos = JSON.parse(localStorage.getItem(CLAVE_LOCAL) || "{}");
  } catch {
    datos = {};
  }
  const persistir = () => {
    try {
      localStorage.setItem(CLAVE_LOCAL, JSON.stringify(datos));
    } catch (e) {
      throw new Error("El almacenamiento del navegador está lleno. Exportá un respaldo y limpiá datos antiguos.");
    }
  };
  const col = (ruta) => (datos[ruta] ||= {});
  return {
    tipo: "local",
    selloServidor: () => new Date().toISOString(),
    async siguiente(ruta, id, minimo) {
      const actual = Number(col(ruta)[id]?.proximo || 0);
      const n = Math.max(actual, Number(minimo) || 1);
      col(ruta)[id] = { ...(col(ruta)[id] || {}), proximo: n + 1 };
      persistir();
      return n;
    },
    async listar(ruta, { donde = [] } = {}) {
      return Object.entries(datos[ruta] || {})
        .map(([id, d]) => ({ ...d, id }))
        .filter((d) => donde.every((w) => cumple(d, w)));
    },
    async obtener(ruta, id) {
      const d = datos[ruta]?.[id];
      return d ? { ...d, id } : null;
    },
    async crear(ruta, doc, id) {
      const nuevoId = id || uid();
      col(ruta)[nuevoId] = { ...doc };
      persistir();
      return nuevoId;
    },
    async actualizar(ruta, id, doc) {
      col(ruta)[id] = { ...(col(ruta)[id] || {}), ...doc };
      persistir();
    },
    async reemplazar(ruta, id, doc) {
      col(ruta)[id] = { ...doc };
      persistir();
    },
    async eliminar(ruta, id) {
      if (datos[ruta]) delete datos[ruta][id];
      persistir();
    },
    async lote(operaciones) {
      for (const op of operaciones) {
        if (op.tipo === "set") col(op.ruta)[op.id] = { ...op.doc };
        else if (op.tipo === "merge") col(op.ruta)[op.id] = { ...(col(op.ruta)[op.id] || {}), ...op.doc };
        else if (op.tipo === "delete" && datos[op.ruta]) delete datos[op.ruta][op.id];
      }
      persistir();
    },
  };
}

function crearAdaptadorFirestore(fb) {
  const { firestore: db, fsMod: f } = fb;
  const limpiar = (doc) => {
    const out = {};
    for (const [k, v] of Object.entries(doc)) if (v !== undefined && k !== "id") out[k] = v;
    return out;
  };
  return {
    tipo: "firebase",
    // Hora del servidor (las reglas exigen que la auditoría la lleve: no se puede fechar a mano).
    selloServidor: () => f.serverTimestamp(),
    // Numeración sin saltos ni repetidos aunque dos usuarios guarden a la vez.
    async siguiente(ruta, id, minimo, sello) {
      const ref = f.doc(db, ruta, id);
      return f.runTransaction(db, async (t) => {
        const snap = await t.get(ref);
        const actual = Number(snap.exists() ? snap.data().proximo || 0 : 0);
        const n = Math.max(actual, Number(minimo) || 1);
        t.set(ref, { proximo: n + 1, ...sello }, { merge: true });
        return n;
      });
    },
    async listar(ruta, { donde = [] } = {}) {
      const restricciones = donde.map(([c, op, v]) => f.where(c, op, v));
      const snap = await f.getDocs(restricciones.length ? f.query(f.collection(db, ruta), ...restricciones) : f.collection(db, ruta));
      return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    },
    async obtener(ruta, id) {
      const snap = await f.getDoc(f.doc(db, ruta, id));
      return snap.exists() ? { ...snap.data(), id: snap.id } : null;
    },
    async crear(ruta, doc, id) {
      if (id) {
        await f.setDoc(f.doc(db, ruta, id), limpiar(doc));
        return id;
      }
      const ref = await f.addDoc(f.collection(db, ruta), limpiar(doc));
      return ref.id;
    },
    async actualizar(ruta, id, doc) {
      await f.setDoc(f.doc(db, ruta, id), limpiar(doc), { merge: true });
    },
    async reemplazar(ruta, id, doc) {
      await f.setDoc(f.doc(db, ruta, id), limpiar(doc));
    },
    async eliminar(ruta, id) {
      await f.deleteDoc(f.doc(db, ruta, id));
    },
    async lote(operaciones) {
      for (let i = 0; i < operaciones.length; i += 400) {
        const batch = f.writeBatch(db);
        for (const op of operaciones.slice(i, i + 400)) {
          const ref = f.doc(db, op.ruta, op.id);
          if (op.tipo === "set") batch.set(ref, limpiar(op.doc));
          else if (op.tipo === "merge") batch.set(ref, limpiar(op.doc), { merge: true });
          else if (op.tipo === "delete") batch.delete(ref);
        }
        await batch.commit();
      }
    },
  };
}

function invalidar(ruta) {
  for (const k of cache.keys()) if (k === ruta || k.startsWith(`${ruta}?`)) cache.delete(k);
}

function marcaAlta() {
  const ahora = new Date().toISOString();
  return { createdAt: ahora, createdBy: usuario?.email || "", updatedAt: ahora, updatedBy: usuario?.email || "" };
}

function marcaModificacion() {
  return { updatedAt: new Date().toISOString(), updatedBy: usuario?.email || "" };
}

async function registrarAuditoria(ruta, id, operacion, resumen) {
  const m = ruta.match(/^empresas\/([^/]+)\/([^/]+)$/);
  if (!m || m[2] === "auditoria" || !auditar(m[1])) return;
  try {
    await adaptador.crear(`empresas/${m[1]}/auditoria`, {
      fecha: new Date().toISOString(),
      en: adaptador.selloServidor(),
      usuario: (usuario?.email || "").toLowerCase(),
      coleccion: m[2],
      registro: id,
      operacion,
      resumen: resumen || "",
    });
    invalidar(`empresas/${m[1]}/auditoria`);
  } catch {
    /* la auditoría nunca bloquea la operación principal */
  }
}

function exigir(accion, ruta) {
  if (!permiso(accion, ruta)) {
    const nombres = { crear: "cargar registros", editar: "modificar registros", eliminar: "eliminar registros", purgar: "borrar definitivamente", restaurar: "restaurar registros" };
    throw new Error(`Tu usuario no tiene permiso para ${nombres[accion] || accion}.`);
  }
}

function resumenDoc(doc) {
  if (!doc) return "";
  return String(doc.numero || doc.razonSocial || doc.nombre || doc.descripcion || doc.cuenta || "").slice(0, 120);
}

export const db = {
  get modo() {
    return adaptador?.tipo;
  },

  iniciar({ modo, fb }) {
    adaptador = modo === "firebase" ? crearAdaptadorFirestore(fb) : crearAdaptadorLocal();
    cache.clear();
  },

  setUsuario(u) {
    usuario = u;
  },

  setAuditoria(fn) {
    auditar = fn;
  },

  // fn(accion, ruta) => boolean. Lo define app.js según el rol del usuario.
  setPermisos(fn) {
    permiso = fn;
  },

  limpiarCache() {
    cache.clear();
  },

  async listar(ruta, opciones = {}) {
    const clave = `${ruta}?${JSON.stringify(opciones.donde || [])}`;
    const hit = cache.get(clave);
    let datos;
    if (hit && Date.now() - hit.ts < TTL_CACHE && !opciones.fresco) datos = hit.datos;
    else {
      datos = await adaptador.listar(ruta, opciones);
      cache.set(clave, { ts: Date.now(), datos });
    }
    // Los registros eliminados lógicamente sólo se ven en la papelera.
    if (opciones.soloEliminados) datos = datos.filter((d) => d.eliminado === true);
    else if (!opciones.incluirEliminados) datos = datos.filter((d) => d.eliminado !== true);
    return datos.map((d) => ({ ...d }));
  },

  async obtener(ruta, id) {
    if (!id) return null;
    return adaptador.obtener(ruta, id);
  },

  async guardar(ruta, datos, id = null) {
    const { id: _ignorado, ...doc } = datos;
    let finalId = id;
    if (id) {
      const existente = await adaptador.obtener(ruta, id);
      if (existente) {
        exigir("editar", ruta);
        if (existente.eliminado && doc.eliminado === undefined) Object.assign(doc, { eliminado: false });
        await adaptador.actualizar(ruta, id, { ...doc, ...marcaModificacion() });
        invalidar(ruta);
        await registrarAuditoria(ruta, id, "modificación", resumenDoc(doc));
        return id;
      }
    }
    exigir("crear", ruta);
    finalId = await adaptador.crear(ruta, { ...doc, ...marcaAlta() }, id || undefined);
    invalidar(ruta);
    await registrarAuditoria(ruta, finalId, "alta", resumenDoc(doc));
    return finalId;
  },

  // Eliminación lógica: el registro queda marcado y se puede restaurar desde la papelera.
  async eliminar(ruta, id, resumen = "", motivo = "") {
    if (SIN_PAPELERA.test(ruta)) return this.purgar(ruta, id, resumen);
    exigir("eliminar", ruta);
    const ahora = new Date().toISOString();
    await adaptador.actualizar(ruta, id, { eliminado: true, eliminadoEn: ahora, eliminadoPor: usuario?.email || "", motivoEliminacion: motivo || "", resumenEliminado: resumen || "", ...marcaModificacion() });
    invalidar(ruta);
    await registrarAuditoria(ruta, id, "baja", `${resumen}${motivo ? ` · motivo: ${motivo}` : ""}`);
  },

  async restaurar(ruta, id, resumen = "") {
    exigir("restaurar", ruta);
    await adaptador.actualizar(ruta, id, { eliminado: false, eliminadoEn: "", eliminadoPor: "", motivoEliminacion: "", ...marcaModificacion() });
    invalidar(ruta);
    await registrarAuditoria(ruta, id, "restauración", resumen);
  },

  // Borrado físico: sólo administradores (también lo exigen las reglas de Firestore).
  async purgar(ruta, id, resumen = "") {
    if (!SIN_PAPELERA.test(ruta)) exigir("purgar", ruta);
    await adaptador.eliminar(ruta, id);
    invalidar(ruta);
    await registrarAuditoria(ruta, id, "borrado definitivo", resumen);
  },

  async leerDoc(rutaDoc) {
    const { ruta, id } = separarRutaDoc(rutaDoc);
    return adaptador.obtener(ruta, id);
  },

  async escribirDoc(rutaDoc, datos) {
    const { ruta, id } = separarRutaDoc(rutaDoc);
    await adaptador.actualizar(ruta, id, { ...datos, ...marcaModificacion() });
    invalidar(ruta);
  },

  async reemplazarDoc(rutaDoc, datos) {
    const { ruta, id } = separarRutaDoc(rutaDoc);
    await adaptador.reemplazar(ruta, id, { ...datos, ...marcaModificacion() });
    invalidar(ruta);
  },

  // conservarSellos: sólo al restaurar un respaldo (administrador), para mantener quién cargó y modificó cada registro.
  async guardarLote(ruta, docs, { conservarSellos = false } = {}) {
    exigir("crear", ruta);
    const sello = marcaAlta();
    const ops = docs.map((d) => {
      const { id, ...resto } = d;
      return { tipo: "set", ruta, id: id || uid(), doc: conservarSellos ? { ...sello, ...resto } : { ...sello, ...resto, ...marcaModificacion() } };
    });
    await adaptador.lote(ops);
    invalidar(ruta);
    return ops.map((o) => o.id);
  },

  // Toma el próximo número de una serie (empresas/{id}/contadores/{serie}) y lo reserva.
  async siguienteNumero(rutaContadores, serie, minimo = 1) {
    return adaptador.siguiente(rutaContadores, serie, minimo, marcaModificacion());
  },

  // Varias escrituras en un solo lote atómico (hasta 400 por tanda). ops: [{ ruta, id, doc, nuevo }]
  // nuevo=true crea con sello de alta; si no, fusiona con el registro existente y sella la modificación.
  async escribirVarios(ops) {
    const listas = ops.map((o) => {
      exigir(o.nuevo ? "crear" : "editar", o.ruta);
      const id = o.id || uid();
      return { tipo: o.nuevo ? "set" : "merge", ruta: o.ruta, id, doc: o.nuevo ? { ...o.doc, ...marcaAlta() } : { ...o.doc, ...marcaModificacion() } };
    });
    await adaptador.lote(listas);
    for (const r of new Set(listas.map((o) => o.ruta))) invalidar(r);
    for (const o of listas) await registrarAuditoria(o.ruta, o.id, o.tipo === "set" ? "alta" : "modificación", resumenDoc(o.doc));
    return listas.map((o) => o.id);
  },

  async eliminarLote(ruta, ids) {
    if (!SIN_PAPELERA.test(ruta)) exigir("purgar", ruta);
    await adaptador.lote(ids.map((id) => ({ tipo: "delete", ruta, id })));
    invalidar(ruta);
  },
};
