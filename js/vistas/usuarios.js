// Usuarios (usuarios/{correo}) y roles con permisos por módulo y acción (config/roles).
import { encabezado, boton, renderTabla, abrirFormulario, insignia, toast, confirmar, cargando, estadoVacio, icon } from "../ui.js";
import { esc, fmtFechaHora } from "../utils.js";
import { MODULOS, ACCIONES, ROLES_DEFECTO, todosLosPermisos, ROLES_PORTAL, esRolPortal } from "../modulos.js";
import { traducirError } from "../auth.js";

const PESTANAS = [
  { id: "usuarios", texto: "Usuarios", icono: "users" },
  { id: "roles", texto: "Roles y permisos", icono: "key" },
];

const slug = (t) => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

export default {
  async render(contenedor, ctx) {
    let pestana = sessionStorage.getItem("p02:usuarios") || "usuarios";
    contenedor.innerHTML = `
      ${encabezado("Usuarios y roles", "Quién entra al sistema, con qué rol y a qué empresas. El primer administrador está fijo en las reglas de Firestore; el resto se administra acá.")}
      <div class="tabs tabs-scroll">${PESTANAS.map((p) => `<button class="tab" data-tab="${p.id}">${icon(p.icono)}<span>${esc(p.texto)}</span></button>`).join("")}</div>
      <div data-zona></div>`;
    const zona = contenedor.querySelector("[data-zona]");
    const roles = () => ctx.estado.roles;
    const nombreRol = (r) => roles()[r]?.nombre || ROLES_PORTAL[r]?.nombre || r;

    // ---------- Usuarios ----------
    async function vistaUsuarios() {
      zona.innerHTML = `<div class="fila-botones">${boton("Nuevo usuario", { icono: "plus", clase: "btn-primario", accion: "nuevo" })}</div><div class="card" data-tabla>${cargando()}</div>`;
      const tablaZona = zona.querySelector("[data-tabla]");
      let tabla;
      const cargar = async () => {
        let filas;
        try {
          filas = (await ctx.db.listar("usuarios", { fresco: true })).sort((a, b) => String(a.id).localeCompare(String(b.id)));
        } catch (e) {
          tablaZona.innerHTML = estadoVacio("No se pudo leer la lista de usuarios", traducirError(e));
          return;
        }
        const nombreEmpresas = (lista) => {
          if (!Array.isArray(lista) || !lista.length || lista.includes("*")) return "Todas";
          return lista.map((id) => ctx.estado.empresas.find((e) => e.id === id)?.nombre || id).join(", ");
        };
        if (!tabla) {
          tabla = renderTabla(tablaZona, {
            columnas: [
              { titulo: "Correo", campo: "id", formato: (v, f) => `<strong>${esc(v)}</strong>${f?.nombre ? `<br><small class="ayuda">${esc(f.nombre)}</small>` : ""}` },
              { titulo: "Rol", campo: "rol", formato: (v, f) => insignia(nombreRol(v), v === "admin" ? "acento" : esRolPortal(v) ? "aviso" : "info") + (f?.terceroNombre ? `<br><small class="ayuda">${esc(f.terceroNombre)}</small>` : "") },
              { titulo: "Empresas", valor: (f) => nombreEmpresas(f.empresas) },
              { titulo: "Último ingreso", campo: "ultimoIngreso", formato: (v) => (v ? fmtFechaHora(v) : '<span class="ayuda">Nunca</span>') },
              { titulo: "Estado", valor: (f) => (f.activo === false ? "Inactivo" : "Activo"), formato: (v) => insignia(v, v === "Activo" ? "ok" : "neutro") },
            ],
            filas,
            vacio: "Todavía no hay usuarios. Agregá los correos de Google de las personas que van a usar el sistema.",
            acciones: [
              { icono: "edit", titulo: "Editar", onClick: (f) => editar(f) },
              { icono: "trash", titulo: "Quitar acceso", peligro: true, onClick: (f) => quitar(f) },
            ],
            alClick: (f) => editar(f),
          });
        } else tabla.setFilas(filas);
      };
      const editar = (fila = null) => {
        // Los accesos al portal se manejan desde la ficha del cliente o proveedor (así conservan su tercero).
        if (fila && esRolPortal(fila.rol)) return toast(`${fila.id} es un acceso al portal de ${fila.terceroNombre || "un tercero"}: se administra desde Maestros → Clientes y proveedores.`, "info", 7000);
        const todas = !fila || !Array.isArray(fila.empresas) || !fila.empresas.length || fila.empresas.includes("*");
        const extra = `
          <div class="form-titulo span-full">Empresas a las que accede</div>
          <div class="span-full lista-checks" data-empresas>
            <label class="switch switch-chico"><input type="checkbox" data-todas ${todas ? "checked" : ""}><span class="switch-pista"></span><span class="switch-texto"><strong>Todas (incluidas las que se creen después)</strong></span></label>
            ${ctx.estado.empresas.map((e) => `<label class="switch switch-chico"><input type="checkbox" data-emp="${esc(e.id)}" ${!todas && fila.empresas.includes(e.id) ? "checked" : ""}><span class="switch-pista"></span><span class="switch-texto">${esc(e.nombre)}</span></label>`).join("")}
          </div>`;
        abrirFormulario({
          titulo: fila ? `Editar ${fila.id}` : "Nuevo usuario",
          ancho: "md",
          valores: fila ? { ...fila, email: fila.id } : { rol: "consulta", activo: true },
          extra,
          campos: [
            { nombre: "email", etiqueta: "Correo de Google", tipo: "email", requerido: true, soloLectura: Boolean(fila), ancho: 2 },
            { nombre: "nombre", etiqueta: "Nombre", ancho: 2 },
            { nombre: "rol", etiqueta: "Rol", tipo: "select", requerido: true, opciones: Object.entries(roles()).map(([k, r]) => ({ value: k, label: r.nombre || k })), ancho: 2 },
            { nombre: "activo", tipo: "checkbox", textoCheck: "Acceso activo", defecto: true },
          ],
          alMontar: (form) => {
            const todasChk = form.querySelector("[data-todas]");
            const sync = () => form.querySelectorAll("[data-emp]").forEach((i) => (i.disabled = todasChk.checked));
            todasChk.addEventListener("change", sync);
            sync();
          },
          alGuardar: async (datos, form) => {
            const email = String(datos.email).trim().toLowerCase();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("El correo no es válido.");
            const empresas = form.querySelector("[data-todas]").checked ? ["*"] : [...form.querySelectorAll("[data-emp]:checked")].map((i) => i.dataset.emp);
            if (!empresas.length) throw new Error("Elegí al menos una empresa o marcá Todas.");
            if (!fila && (await ctx.db.obtener("usuarios", email))) throw new Error("Ese correo ya tiene acceso.");
            await ctx.db.guardar("usuarios", { email, nombre: datos.nombre, rol: datos.rol, activo: datos.activo, empresas }, email);
            toast("Usuario guardado.");
            await cargar();
          },
        });
      };
      const quitar = async (f) => {
        if (f.id === String(ctx.usuario?.email).toLowerCase()) return toast("No podés quitarte el acceso a vos mismo.", "aviso");
        if (!(await confirmar(`¿Quitar el acceso de ${f.id}? Podés volver a agregarlo cuando quieras.`, { peligro: true, textoOk: "Quitar acceso" }))) return;
        await ctx.db.purgar("usuarios", f.id, f.id);
        toast("Acceso quitado.");
        await cargar();
      };
      zona.querySelector('[data-accion="nuevo"]').addEventListener("click", () => editar());
      await cargar();
    }

    // ---------- Roles ----------
    function vistaRoles() {
      const borrador = structuredClone(roles());
      const pintar = () => {
        const claves = Object.keys(borrador);
        const filas = MODULOS.map((m) => `
          <tr class="fila-grupo"><td colspan="${claves.length + 1}">${icon(m.icono)} ${esc(m.nombre)} <small class="ayuda">${esc(m.descripcion)}</small></td></tr>
          ${m.acciones.map((a) => {
            const p = `${m.id}.${a}`;
            return `<tr><td>${esc(ACCIONES[a] || a)}</td>${claves.map((k) => `<td class="centrado"><input type="checkbox" data-rol="${esc(k)}" data-p="${esc(p)}" ${k === "admin" || borrador[k].permisos?.[p] ? "checked" : ""} ${k === "admin" ? "disabled" : ""}></td>`).join("")}</tr>`;
          }).join("")}`).join("");
        zona.innerHTML = `
          <div class="card">
            <p class="ayuda">Marcá qué puede hacer cada rol en cada módulo. "Aprobar" habilita a firmar pedidos, facturas, pagos o sueldos cuando una regla de aprobación lo pide; las reglas (Configuración → Aprobaciones) pueden además nombrar un rol o correos concretos para cada nivel. El rol Administrador siempre tiene todo.</p>
            <div class="fila-botones">${boton("Nuevo rol", { icono: "plus", accion: "nuevo-rol" })}${boton("Guardar roles", { icono: "check", clase: "btn-primario", accion: "guardar" })}</div>
            <div class="tabla-scroll"><table class="tabla tabla-compacta matriz-permisos">
              <thead><tr><th>Permiso</th>${claves.map((k) => `<th title="${esc(borrador[k].descripcion || "")}">${esc(borrador[k].nombre || k)}${k !== "admin" ? `<br><button class="btn-icon" data-renombrar="${esc(k)}" title="Renombrar">${icon("edit")}</button>${ROLES_DEFECTO[k] ? "" : `<button class="btn-icon peligro" data-borrar="${esc(k)}" title="Eliminar rol">${icon("trash")}</button>`}` : ""}</th>`).join("")}</tr></thead>
              <tbody>${filas}</tbody>
            </table></div>
          </div>`;
        zona.querySelectorAll("[data-rol]").forEach((i) => i.addEventListener("change", () => {
          const r = borrador[i.dataset.rol];
          r.permisos = { ...(r.permisos || {}) };
          if (i.checked) r.permisos[i.dataset.p] = true;
          else delete r.permisos[i.dataset.p];
        }));
        zona.querySelectorAll("[data-renombrar]").forEach((b) => b.addEventListener("click", () => editarRol(b.dataset.renombrar)));
        zona.querySelectorAll("[data-borrar]").forEach((b) => b.addEventListener("click", async () => {
          const k = b.dataset.borrar;
          const usuarios = await ctx.db.listar("usuarios").catch(() => []);
          const usan = usuarios.filter((u) => u.rol === k);
          if (usan.length) return toast(`Hay ${usan.length} usuario(s) con el rol ${borrador[k].nombre}: cambiales el rol antes de eliminarlo.`, "aviso", 6000);
          if (!(await confirmar(`¿Eliminar el rol ${borrador[k].nombre}? Se aplica al guardar.`, { peligro: true, textoOk: "Eliminar" }))) return;
          delete borrador[k];
          pintar();
        }));
        zona.querySelector('[data-accion="nuevo-rol"]').addEventListener("click", () => editarRol(null));
        zona.querySelector('[data-accion="guardar"]').addEventListener("click", guardar);
      };
      const editarRol = (clave) => {
        const r = clave ? borrador[clave] : { nombre: "", descripcion: "", permisos: {} };
        abrirFormulario({
          titulo: clave ? `Rol ${r.nombre}` : "Nuevo rol",
          ancho: "sm",
          valores: { ...r, copiarDe: "" },
          campos: [
            { nombre: "nombre", etiqueta: "Nombre", requerido: true, ancho: "full" },
            { nombre: "descripcion", etiqueta: "Descripción", ancho: "full" },
            ...(clave ? [] : [{ nombre: "copiarDe", etiqueta: "Copiar permisos de", tipo: "select", opciones: Object.entries(borrador).map(([k, x]) => ({ value: k, label: x.nombre || k })), vacio: "— ninguno —", ancho: "full" }]),
          ],
          alGuardar: async (d) => {
            if (clave) Object.assign(borrador[clave], { nombre: d.nombre, descripcion: d.descripcion });
            else {
              const k = slug(d.nombre);
              if (!k) throw new Error("El nombre no es válido.");
              if (borrador[k]) throw new Error("Ya existe un rol con ese nombre.");
              const base = d.copiarDe ? (d.copiarDe === "admin" ? Object.fromEntries(todosLosPermisos().map((p) => [p, true])) : { ...(borrador[d.copiarDe].permisos || {}) }) : {};
              borrador[k] = { nombre: d.nombre, descripcion: d.descripcion, permisos: base };
            }
            pintar();
          },
        });
      };
      const guardar = async () => {
        const aGuardar = structuredClone(borrador);
        delete aGuardar.admin;
        try {
          await ctx.db.reemplazarDoc("config/roles", { roles: aGuardar });
        } catch (e) {
          return toast(traducirError(e), "error", 6000);
        }
        ctx.estado.roles = { admin: roles().admin, ...aGuardar };
        toast("Roles guardados. Los usuarios ven los cambios al volver a ingresar.");
      };
      pintar();
    }

    const abrir = (id) => {
      pestana = id;
      sessionStorage.setItem("p02:usuarios", id);
      contenedor.querySelectorAll(".tab").forEach((t) => t.classList.toggle("activo", t.dataset.tab === id));
      if (id === "roles") vistaRoles();
      else vistaUsuarios();
    };
    contenedor.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => abrir(t.dataset.tab)));
    abrir(PESTANAS.some((p) => p.id === pestana) ? pestana : "usuarios");
  },
};
