// Mapa de clientes, proveedores y depósitos. Sin Google Maps configurado muestra la lista con enlaces.
import { encabezado, icon, cargando, insignia, estadoVacio } from "../ui.js";
import { esc } from "../utils.js";
import { mapaDePuntos, configMaps, enlaceGoogleMaps } from "../plataforma/mapas.js";

const FILTROS = [
  ["todos", "Todos"],
  ["clientes", "Clientes"],
  ["proveedores", "Proveedores"],
  ["depositos", "Depósitos"],
];

export default {
  async render(contenedor, ctx) {
    let filtro = sessionStorage.getItem("p02:mapa") || "todos";
    contenedor.innerHTML = `
      ${encabezado("Mapa de clientes y proveedores", "Ubicaciones cargadas en cada ficha (botón «Elegir en el mapa»).")}
      <div class="filtros card" data-chips></div>
      <div class="card" data-zona>${cargando()}</div>`;
    const zona = contenedor.querySelector("[data-zona]");
    const [terceros, depositos, cfg] = await Promise.all([
      ctx.db.listar(ctx.rutaEmpresa("terceros")).catch(() => []),
      ctx.db.listar(ctx.rutaEmpresa("depositos")).catch(() => []),
      configMaps(ctx).catch(() => null),
    ]);
    const todos = [
      ...terceros.filter((t) => t.activo !== false).map((t) => ({ tipo: t.esCliente && t.esProveedor ? "ambos" : t.esCliente ? "cliente" : "proveedor", titulo: t.razonSocial, subtitulo: [t.direccion, t.ciudad].filter(Boolean).join(", "), ubicacion: t.ubicacion, direccion: [t.direccion, t.ciudad].filter(Boolean).join(", ") })),
      ...depositos.filter((d) => d.activo !== false).map((d) => ({ tipo: "deposito", titulo: `Depósito ${d.nombre}`, subtitulo: d.direccion || "", ubicacion: d.ubicacion, direccion: d.direccion || "" })),
    ];
    const pasa = (p) => filtro === "todos" || (filtro === "clientes" && ["cliente", "ambos"].includes(p.tipo)) || (filtro === "proveedores" && ["proveedor", "ambos"].includes(p.tipo)) || (filtro === "depositos" && p.tipo === "deposito");
    const etiqueta = { cliente: "C", proveedor: "P", ambos: "CP", deposito: "D" };
    const pintar = async () => {
      const chips = contenedor.querySelector("[data-chips]");
      chips.innerHTML = FILTROS.map(([id, t]) => `<button class="chip ${id === filtro ? "activo" : ""}" data-f="${id}">${esc(t)}</button>`).join("");
      chips.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { filtro = b.dataset.f; sessionStorage.setItem("p02:mapa", filtro); pintar(); }));
      const lista = todos.filter(pasa);
      const conPunto = lista.filter((p) => p.ubicacion?.lat != null);
      const sinPunto = lista.filter((p) => p.ubicacion?.lat == null);
      if (!lista.length) {
        zona.innerHTML = estadoVacio("Sin registros", "No hay clientes, proveedores ni depósitos activos para este filtro.");
        return;
      }
      zona.innerHTML = `
        ${cfg ? `<div class="mapa-grande" data-mapa></div>` : `<div class="alerta alerta-info">${icon("info")}<span>Google Maps no está configurado: se muestra la lista con enlaces. Un administrador lo activa en Plataforma → Integraciones.</span></div>`}
        <p class="ayuda">${conPunto.length} con ubicación en el mapa · ${sinPunto.length} sin ubicación.</p>
        <ul class="lista-simple lista-ubicaciones">${lista.map((p) => {
          const enlace = enlaceGoogleMaps(p.ubicacion, p.direccion);
          return `<li>${insignia(etiqueta[p.tipo], p.tipo === "deposito" ? "neutro" : p.tipo === "proveedor" ? "info" : "ok")} <strong>${esc(p.titulo)}</strong> <small class="ayuda">${esc(p.subtitulo || "sin dirección")}</small> ${enlace ? `<a href="${esc(enlace)}" target="_blank" rel="noopener">${icon("pin")} Google Maps</a>` : ""}</li>`;
        }).join("")}</ul>`;
      if (cfg && conPunto.length) {
        try {
          await mapaDePuntos(zona.querySelector("[data-mapa]"), ctx, conPunto.map((p) => ({ lat: p.ubicacion.lat, lng: p.ubicacion.lng, titulo: p.titulo, subtitulo: p.ubicacion.direccionNormalizada || p.subtitulo, etiqueta: etiqueta[p.tipo] })));
        } catch (e) {
          zona.querySelector("[data-mapa]").outerHTML = `<div class="alerta alerta-error">${icon("alert")}<span>${esc(e.message || e)}</span></div>`;
        }
      } else if (cfg) zona.querySelector("[data-mapa]")?.remove();
    };
    pintar();
  },
};
