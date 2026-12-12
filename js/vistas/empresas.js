// Empresas que administra el ERP. Al crear una se activan todos los módulos y, si se confirma,
// se carga el plan de cuentas base.
import { vistaABM, insignia, confirmar, toast } from "../ui.js";
import { esc, formatearRuc, MESES } from "../utils.js";
import { PLAN_CUENTAS_BASE } from "../config.js";
import { MODULOS_DEFECTO } from "../modulos.js";
import { selectorImagen } from "../imagen.js";
import { conPermisosDe } from "./terceros.js";

export default {
  async render(contenedor, ctx) {
    const c2 = conPermisosDe(ctx, "sistema");
    const puede = ctx.puede("sistema.configurar");
    const meses = MESES.map((m, i) => ({ value: String(i + 1).padStart(2, "0"), label: m }));
    vistaABM(contenedor, c2, {
      titulo: "Empresas",
      subtitulo: "Cada empresa tiene sus propios módulos activos, numeración, plan de cuentas y configuración.",
      tituloRegistro: "empresa",
      ruta: () => "empresas",
      anchoModal: "lg",
      permisoCrear: "sistema.configurar",
      permisoEditar: "sistema.configurar",
      campos: [
        { nombre: "nombre", etiqueta: "Nombre corto", requerido: true, placeholder: "Como aparece en el selector" },
        { nombre: "razonSocial", etiqueta: "Razón social", ancho: 2, mayusculas: true },
        { nombre: "ruc", etiqueta: "RUC", tipo: "ruc", campoDv: "dv", requerido: true },
        { nombre: "actividad", etiqueta: "Actividad principal", ancho: 2 },
        { nombre: "domicilio", etiqueta: "Domicilio", ancho: 2 },
        { nombre: "localidad", etiqueta: "Localidad" },
        { nombre: "telefono", etiqueta: "Teléfono" },
        { nombre: "email", etiqueta: "Correo", tipo: "email" },
        { nombre: "inicioEjercicio", etiqueta: "Inicio del ejercicio", tipo: "select", opciones: meses, defecto: "01" },
        { nombre: "activo", tipo: "checkbox", textoCheck: "Activa", defecto: true },
      ],
      extraForm: () => `<div class="form-titulo span-full">Logo</div><div class="span-full" data-logo></div><div class="form-titulo span-full">Ubicación</div><div class="span-full" data-ubicacion></div><div class="span-full" data-mapa-chico></div>`,
      alMontarForm: async (form, fila) => {
        import("../plataforma/mapas.js").then(({ bloqueUbicacion, mapaChico }) => {
          const dir = () => [form.querySelector('[name="domicilio"]')?.value, form.querySelector('[name="localidad"]')?.value, "Paraguay"].filter(Boolean).join(", ");
          form._ubicacion = bloqueUbicacion(form.querySelector("[data-ubicacion]"), ctx, { ubicacion: fila?.ubicacion, leerDireccion: dir, titulo: "Ubicación de la empresa" });
          if (fila?.ubicacion?.lat != null) mapaChico(form.querySelector("[data-mapa-chico]"), ctx, fila.ubicacion, { titulo: fila.nombre, direccion: dir() });
        }).catch(() => {});
        form._logoId = fila?.logoId || "";
        await selectorImagen(form.querySelector("[data-logo]"), {
          db: ctx.db,
          id: form._logoId,
          tipo: "logo",
          titulo: "Logo de la empresa",
          ayuda: "Aparece en el membrete de facturas, órdenes de pago y reportes.",
          soloLectura: !puede,
          alCambiar: async (id) => {
            form._logoId = id;
            if (fila?.id) await ctx.db.guardar("empresas", { logoId: id }, fila.id);
          },
        });
      },
      normalizarAntes: (d, fila, filas, form) => {
        d.logoId = form?._logoId || "";
        if (form?._ubicacion) d.ubicacion = form._ubicacion.valor || null;
        if (!fila) d.modulos = { ...MODULOS_DEFECTO };
        return d;
      },
      validarDuplicado: (d, fila, filas) => {
        const otra = filas.find((e) => e.id !== fila?.id && String(e.ruc) === String(d.ruc));
        return otra ? `Ya existe la empresa "${otra.nombre}" con el RUC ${formatearRuc(otra.ruc, otra.dv)}.` : "";
      },
      despues: async (guardada, fila) => {
        if (!fila && (await confirmar(`¿Cargar el plan de cuentas base (${PLAN_CUENTAS_BASE.length} cuentas) en ${guardada.nombre}? Después lo podés ajustar en Contabilidad → Plan de cuentas.`, { titulo: "Plan de cuentas", textoOk: "Cargar plan" }))) {
          await ctx.db.guardarLote(`empresas/${guardada.id}/cuentas`, PLAN_CUENTAS_BASE.map((c) => ({ ...c })));
          toast("Plan de cuentas cargado.");
        }
        await ctx.recargarEmpresas(fila ? undefined : guardada.id);
        ctx.repintarMenu();
      },
      ordenar: (a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"),
      columnas: [
        { titulo: "Empresa", campo: "nombre", formato: (v, f) => `<strong>${esc(v)}</strong>${f?.razonSocial ? `<br><small class="ayuda">${esc(f.razonSocial)}</small>` : ""}` },
        { titulo: "RUC", valor: (f) => formatearRuc(f.ruc, f.dv), clase: "mono" },
        { titulo: "Actividad", campo: "actividad" },
        { titulo: "Módulos activos", valor: (f) => Object.values({ ...MODULOS_DEFECTO, ...(f.modulos || {}) }).filter(Boolean).length, alinear: "der" },
        { titulo: "Estado", valor: (f) => (f.activo === false ? "Inactiva" : "Activa"), formato: (v) => insignia(v, v === "Activa" ? "ok" : "neutro") },
      ],
    });
  },
};
