// Productos y servicios, depósitos y centros de costo.
import { vistaABM, insignia, icon } from "../ui.js";
import { esc, fmtNum } from "../utils.js";
import { TASAS_IVA } from "../config.js";
import { conPermisosDe, opcionesCuentas } from "./terceros.js";
import { selectorFoto } from "../imagen.js";

const PESTANAS = [
  { id: "productos", texto: "Productos y servicios", icono: "box" },
  { id: "depositos", texto: "Depósitos", icono: "building" },
  { id: "centros", texto: "Centros de costo", icono: "layers" },
];

const estadoCol = { titulo: "Estado", valor: (f) => (f.activo === false ? "Inactivo" : "Activo"), formato: (v) => insignia(v, v === "Activo" ? "ok" : "neutro") };
const activo = { nombre: "activo", tipo: "checkbox", textoCheck: "Activo", defecto: true };

export default {
  async render(contenedor, ctx) {
    const c2 = conPermisosDe(ctx, "maestros");
    const cuentas = await opcionesCuentas(ctx);
    let pestana = sessionStorage.getItem("p02:productos") || "productos";
    contenedor.innerHTML = `<div class="tabs tabs-scroll">${PESTANAS.map((p) => `<button class="tab" data-tab="${p.id}">${icon(p.icono)}<span>${esc(p.texto)}</span></button>`).join("")}</div><div data-zona></div>`;
    const zona = contenedor.querySelector("[data-zona]");
    const comunes = { permisoCrear: "maestros.crear", permisoEditar: "maestros.editar" };

    const vistas = {
      productos: () =>
        vistaABM(zona, c2, {
          ...comunes,
          titulo: "Productos y servicios",
          subtitulo: "Lo que se compra y se vende. La tasa de IVA y las cuentas se copian a cada línea del documento.",
          tituloRegistro: "producto",
          ruta: () => ctx.rutaEmpresa("productos"),
          anchoModal: "lg",
          campos: [
            { nombre: "codigo", etiqueta: "Código", requerido: true, mayusculas: true },
            { nombre: "descripcion", etiqueta: "Descripción", requerido: true, ancho: 2 },
            { nombre: "tipo", etiqueta: "Tipo", tipo: "select", opciones: [{ value: "bien", label: "Bien (controla stock)" }, { value: "servicio", label: "Servicio" }], defecto: "bien" },
            { nombre: "unidad", etiqueta: "Unidad", defecto: "UN", mayusculas: true },
            { nombre: "tasa", etiqueta: "IVA", tipo: "select", opciones: TASAS_IVA, defecto: 10 },
            { nombre: "precioVenta", etiqueta: "Precio de venta (IVA incluido)", tipo: "dinero" },
            { nombre: "costo", etiqueta: "Costo de referencia", tipo: "dinero" },
            { nombre: "cuentaCompra", etiqueta: "Cuenta de compra", tipo: "datalist", opciones: cuentas, oculto: !cuentas.length },
            { nombre: "cuentaVenta", etiqueta: "Cuenta de venta", tipo: "datalist", opciones: cuentas, oculto: !cuentas.length },
            { nombre: "enPortal", tipo: "checkbox", textoCheck: "Mostrar en el portal de clientes (código, descripción, unidad, IVA y precio; nunca el costo)" },
            activo,
          ],
          extraForm: () => `<div class="form-titulo span-full">Foto</div><div class="span-full" data-foto></div>`,
          alMontarForm: (form, fila) => {
            form._foto = { id: fila?.fotoId || "", mini: fila?.fotoMini || "" };
            selectorFoto(form.querySelector("[data-foto]"), {
              ctx, id: form._foto.id, mini: form._foto.mini, tipo: "producto", titulo: "Foto del producto", usadoEn: fila ? `producto ${fila.codigo}` : "producto",
              soloLectura: !ctx.puede("maestros.editar"),
              alCambiar: async (v) => {
                form._foto = v;
                if (fila?.id) await ctx.db.guardar(ctx.rutaEmpresa("productos"), { fotoId: v.id, fotoMini: v.mini }, fila.id);
              },
            });
          },
          // El portal no lee "productos" (tiene costos): se publica una copia reducida en catalogoPortal.
          despues: async (p) => {
            const publicar = Boolean(p.enPortal) && p.activo !== false;
            const existe = await ctx.db.obtener(ctx.rutaEmpresa("catalogoPortal"), p.id);
            if (!publicar && !existe) return;
            await ctx.db.guardar(ctx.rutaEmpresa("catalogoPortal"), { codigo: p.codigo || "", descripcion: p.descripcion || "", unidad: p.unidad || "UN", tasa: Number(p.tasa ?? 10), precioVenta: Number(p.precioVenta) || 0, fotoMini: p.fotoMini || "", activo: publicar }, p.id);
          },
          ordenar: (a, b) => String(a.codigo).localeCompare(String(b.codigo), "es", { numeric: true }),
          columnas: [
            { titulo: "", valor: (f) => f.fotoMini || "", ordenable: false, formato: (v) => (v ? `<img class="mini-foto" src="${esc(v)}" alt="" loading="lazy">` : "") },
            { titulo: "Código", campo: "codigo", clase: "mono" },
            { titulo: "Descripción", campo: "descripcion", formato: (v) => `<strong>${esc(v)}</strong>` },
            { titulo: "Tipo", campo: "tipo", formato: (v) => insignia(v === "servicio" ? "Servicio" : "Bien", v === "servicio" ? "info" : "acento") },
            { titulo: "IVA", campo: "tasa", formato: (v) => (Number(v) ? `${v}%` : "Exenta") },
            { titulo: "Precio", campo: "precioVenta", alinear: "der", formato: (v) => fmtNum(v || 0) },
            { titulo: "Unidad", campo: "unidad" },
            { titulo: "Portal", valor: (p) => (p.enPortal ? "Sí" : ""), formato: (v) => (v ? insignia("En portal", "ok") : "") },
            estadoCol,
          ],
          normalizarAntes: (d, fila, filas, form) => {
            d.tasa = Number(d.tasa);
            if (form?._foto) Object.assign(d, { fotoId: form._foto.id || "", fotoMini: form._foto.mini || "" });
            const dup = filas.find((f) => String(f.codigo).toUpperCase() === d.codigo && f.id !== fila?.id);
            if (dup) throw new Error(`El código ${d.codigo} ya está usado por "${dup.descripcion}".`);
            return d;
          },
        }),
      depositos: () =>
        vistaABM(zona, c2, {
          ...comunes,
          titulo: "Depósitos",
          subtitulo: "Lugares donde se guarda la mercadería. Se eligen en pedidos y facturas.",
          tituloRegistro: "depósito",
          ruta: () => ctx.rutaEmpresa("depositos"),
          campos: [{ nombre: "nombre", etiqueta: "Nombre", requerido: true }, { nombre: "direccion", etiqueta: "Dirección", ancho: 2 }, activo],
          extraForm: () => `<div class="form-titulo span-full">Ubicación</div><div class="span-full" data-ubicacion></div><div class="span-full" data-mapa-chico></div>`,
          alMontarForm: (form, fila) => {
            import("../plataforma/mapas.js").then(({ bloqueUbicacion, mapaChico }) => {
              const dir = () => [form.querySelector('[name="direccion"]')?.value, "Paraguay"].filter(Boolean).join(", ");
              form._ubicacion = bloqueUbicacion(form.querySelector("[data-ubicacion]"), ctx, { ubicacion: fila?.ubicacion, leerDireccion: dir, titulo: "Ubicación del depósito" });
              if (fila?.ubicacion?.lat != null) mapaChico(form.querySelector("[data-mapa-chico]"), ctx, fila.ubicacion, { titulo: fila.nombre, direccion: dir() });
            }).catch(() => {});
          },
          normalizarAntes: (d, fila, filas, form) => {
            if (form?._ubicacion) d.ubicacion = form._ubicacion.valor || null;
            return d;
          },
          ordenar: (a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"),
          columnas: [{ titulo: "Nombre", campo: "nombre" }, { titulo: "Dirección", campo: "direccion" }, estadoCol],
        }),
      centros: () =>
        vistaABM(zona, c2, {
          ...comunes,
          titulo: "Centros de costo",
          subtitulo: "Permiten separar gastos por área. Las reglas de aprobación pueden depender del centro de costo.",
          tituloRegistro: "centro de costo",
          ruta: () => ctx.rutaEmpresa("centrosCosto"),
          campos: [{ nombre: "codigo", etiqueta: "Código", requerido: true, mayusculas: true }, { nombre: "nombre", etiqueta: "Nombre", requerido: true, ancho: 2 }, activo],
          ordenar: (a, b) => String(a.codigo).localeCompare(String(b.codigo), "es", { numeric: true }),
          columnas: [{ titulo: "Código", campo: "codigo", clase: "mono" }, { titulo: "Nombre", campo: "nombre" }, estadoCol],
          normalizarAntes: (d, fila, filas) => {
            if (filas.some((f) => f.codigo === d.codigo && f.id !== fila?.id)) throw new Error(`El código ${d.codigo} ya existe.`);
            return d;
          },
        }),
    };

    const abrir = (id) => {
      pestana = id;
      sessionStorage.setItem("p02:productos", id);
      contenedor.querySelectorAll(".tab").forEach((t) => t.classList.toggle("activo", t.dataset.tab === id));
      zona.innerHTML = "";
      vistas[id]();
    };
    contenedor.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => abrir(t.dataset.tab)));
    abrir(vistas[pestana] ? pestana : "productos");
  },
};
