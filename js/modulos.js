// Registro de módulos del ERP. Cada empresa activa los que usa (Configuración → Módulos) y cada rol
// recibe permisos por módulo y acción ("compras.crear", "tesoreria.aprobar"…). El menú, las rutas y
// las reglas de Firestore salen de esta tabla.

const v = (archivo) => () => import(`./vistas/${archivo}.js`);

export const ACCIONES = {
  ver: "Ver",
  crear: "Cargar",
  editar: "Modificar",
  aprobar: "Aprobar",
  anular: "Anular",
  eliminar: "Eliminar",
  exportar: "Exportar",
  configurar: "Configurar",
};

export const MODULOS = [
  {
    id: "maestros", nombre: "Maestros", icono: "users", fijo: true,
    descripcion: "Clientes, proveedores, productos, cuentas bancarias y cajas.",
    acciones: ["ver", "crear", "editar", "eliminar"],
    colecciones: ["terceros", "productos", "cuentasFinancieras", "depositos", "centrosCosto", "catalogoPortal", "cotizaciones"],
  },
  {
    id: "compras", nombre: "Compras", icono: "cart",
    descripcion: "Pedido de compra con aprobaciones → factura de compra → cuentas a pagar.",
    acciones: ["ver", "crear", "editar", "aprobar", "anular", "eliminar"],
    colecciones: ["pedidosCompra", "facturasCompra", "adjuntosPortal"],
  },
  {
    id: "ventas", nombre: "Ventas", icono: "receipt",
    descripcion: "Pedido de venta → factura de venta con timbrado → cuentas a cobrar.",
    acciones: ["ver", "crear", "editar", "aprobar", "anular", "eliminar"],
    colecciones: ["pedidosVenta", "facturasVenta"],
  },
  {
    id: "tesoreria", nombre: "Tesorería", icono: "wallet", depende: ["compras", "ventas"],
    descripcion: "Pagos parciales o totales, retenciones, cobros y archivos de pago masivo por banco.",
    acciones: ["ver", "crear", "editar", "aprobar", "anular", "eliminar"],
    colecciones: ["pagos", "cobros", "lotesPago", "retenciones", "cheques", "diferenciasCambio", "cajasChicas", "rendicionesCaja"],
  },
  {
    id: "contabilidad", nombre: "Contabilidad", icono: "journal",
    descripcion: "Plan de cuentas, asientos automáticos y manuales, diario, mayor y balance.",
    acciones: ["ver", "crear", "editar", "anular", "eliminar"],
    colecciones: ["cuentas", "asientos"],
  },
  {
    id: "fiscal", nombre: "Libros fiscales", icono: "book",
    descripcion: "Libro IVA compras y ventas, exportación RG 90 y retenciones.",
    acciones: ["ver", "crear", "exportar"],
    colecciones: ["liquidacionesIva"],
  },
  {
    id: "inventario", nombre: "Inventario", icono: "box",
    descripcion: "Existencias por depósito a partir de compras y ventas.",
    acciones: ["ver", "crear", "editar"],
    colecciones: ["movimientosStock"],
  },
  {
    id: "rrhh", nombre: "Personal", icono: "user",
    descripcion: "Empleados, liquidación mensual de sueldos e IPS.",
    acciones: ["ver", "crear", "editar", "aprobar", "anular", "eliminar"],
    colecciones: ["empleados", "liquidaciones"],
  },
  {
    id: "reportes", nombre: "Reportes", icono: "chart",
    descripcion: "Cuentas a pagar y a cobrar, antigüedad, compras, ventas y pendientes.",
    acciones: ["ver", "exportar"],
    colecciones: [],
  },
  {
    id: "sistema", nombre: "Sistema", icono: "settings", fijo: true,
    descripcion: "Empresas, configuración, usuarios y roles, papelera y auditoría.",
    acciones: ["ver", "configurar", "eliminar"],
    colecciones: ["auditoria", "reglasAprobacion", "formatosBanco", "contadores", "integraciones", "integracionesLog"],
  },
];

export const RUTAS = {
  inicio: { titulo: "Inicio", icono: "home", modulo: "maestros", vista: v("inicio"), empresa: true },
  aprobaciones: { titulo: "Mis aprobaciones", icono: "check2", modulo: null, vista: v("aprobaciones"), empresa: true },

  pedidosCompra: { titulo: "Pedidos de compra", icono: "file", modulo: "compras", vista: v("documentos"), params: { tipo: "pedidoCompra" }, empresa: true },
  facturasCompra: { titulo: "Facturas de compra", icono: "cart", modulo: "compras", vista: v("documentos"), params: { tipo: "facturaCompra" }, empresa: true },

  pedidosVenta: { titulo: "Pedidos de venta", icono: "file", modulo: "ventas", vista: v("documentos"), params: { tipo: "pedidoVenta" }, empresa: true },
  facturasVenta: { titulo: "Facturas de venta", icono: "receipt", modulo: "ventas", vista: v("documentos"), params: { tipo: "facturaVenta" }, empresa: true },

  pagos: { titulo: "Pagos a proveedores", icono: "send", modulo: "tesoreria", vista: v("movimientos"), params: { tipo: "pago" }, empresa: true },
  cobros: { titulo: "Cobros a clientes", icono: "dollar", modulo: "tesoreria", vista: v("movimientos"), params: { tipo: "cobro" }, empresa: true },
  lotesPago: { titulo: "Pagos masivos", icono: "layers", modulo: "tesoreria", vista: v("lotes"), empresa: true },
  retenciones: { titulo: "Retenciones", icono: "shield", modulo: "tesoreria", vista: v("retenciones"), empresa: true },
  cheques: { titulo: "Cheques", icono: "ticket", modulo: "tesoreria", vista: v("cheques"), empresa: true },
  cajaChica: { titulo: "Caja chica", icono: "wallet", modulo: "tesoreria", vista: v("cajaChica"), empresa: true },
  cotizaciones: { titulo: "Cotizaciones y dif. de cambio", icono: "dollar", modulo: "maestros", vista: v("cotizaciones"), empresa: true },

  cuentas: { titulo: "Plan de cuentas", icono: "book", modulo: "contabilidad", vista: v("cuentas"), empresa: true },
  asientos: { titulo: "Asientos", icono: "journal", modulo: "contabilidad", vista: v("asientos"), empresa: true },
  libros: { titulo: "Diario, mayor y balance", icono: "list", modulo: "contabilidad", vista: v("libros"), empresa: true },

  libroIva: { titulo: "Libro IVA y RG 90", icono: "book", modulo: "fiscal", vista: v("fiscal"), empresa: true },
  liquidacionIva: { titulo: "Liquidación de IVA (F120)", icono: "shield", modulo: "fiscal", vista: v("liquidacionIva"), empresa: true },

  existencias: { titulo: "Existencias", icono: "box", modulo: "inventario", vista: v("existencias"), empresa: true },
  kardex: { titulo: "Kardex valorizado", icono: "list", modulo: "inventario", vista: v("kardex"), empresa: true },

  empleados: { titulo: "Empleados", icono: "users", modulo: "rrhh", vista: v("empleados"), empresa: true },
  liquidaciones: { titulo: "Sueldos", icono: "dollar", modulo: "rrhh", vista: v("liquidaciones"), empresa: true },
  ipsRei: { titulo: "Planilla IPS (REI)", icono: "upload", modulo: "rrhh", vista: v("ipsRei"), empresa: true },

  reportes: { titulo: "Reportes", icono: "chart", modulo: "reportes", vista: v("reportes"), empresa: true },

  terceros: { titulo: "Clientes y proveedores", icono: "users", modulo: "maestros", vista: v("terceros"), empresa: true },
  productos: { titulo: "Productos y servicios", icono: "box", modulo: "maestros", vista: v("productos"), empresa: true },
  cuentasFinancieras: { titulo: "Bancos y cajas", icono: "wallet", modulo: "maestros", vista: v("cuentasFinancieras"), empresa: true },

  empresas: { titulo: "Empresas", icono: "building", modulo: "sistema", vista: v("empresas"), empresa: false },
  configuracion: { titulo: "Configuración", icono: "settings", modulo: "sistema", permiso: "sistema.configurar", vista: v("configuracion"), empresa: false },
  usuarios: { titulo: "Usuarios y roles", icono: "key", modulo: "sistema", permiso: "sistema.configurar", vista: v("usuarios"), empresa: false },
  papelera: { titulo: "Papelera", icono: "trash", modulo: "sistema", permiso: "sistema.eliminar", vista: v("papelera"), empresa: true },
  auditoria: { titulo: "Auditoría", icono: "eye", modulo: "sistema", permiso: "sistema.configurar", vista: v("auditoria"), empresa: true },
  // Plataforma: ambientes (sandbox/producción), copias, integraciones, imágenes y sesión (sólo administradores).
  plataforma: { titulo: "Plataforma", icono: "layers", modulo: "sistema", permiso: "sistema.configurar", soloAdmin: true, vista: v("plataforma"), empresa: true },
  mapaTerceros: { titulo: "Mapa de clientes y proveedores", icono: "map", modulo: "maestros", vista: v("mapaTerceros"), empresa: true },
};

export const MENU = [
  { grupo: "General", rutas: ["inicio", "aprobaciones"] },
  { grupo: "Compras", rutas: ["pedidosCompra", "facturasCompra"] },
  { grupo: "Ventas", rutas: ["pedidosVenta", "facturasVenta"] },
  { grupo: "Tesorería", rutas: ["pagos", "cobros", "lotesPago", "retenciones", "cheques", "cajaChica", "cotizaciones"] },
  { grupo: "Contabilidad", rutas: ["cuentas", "asientos", "libros", "libroIva", "liquidacionIva"] },
  { grupo: "Operación", rutas: ["existencias", "kardex", "empleados", "liquidaciones", "ipsRei", "reportes"] },
  { grupo: "Maestros", rutas: ["terceros", "mapaTerceros", "productos", "cuentasFinancieras"] },
  { grupo: "Sistema", rutas: ["empresas", "configuracion", "usuarios", "plataforma", "auditoria", "papelera"] },
];

export const moduloDe = (id) => MODULOS.find((m) => m.id === id);

// Colección de empresa → módulo (también lo usan las reglas de Firestore).
export const MODULO_DE_COLECCION = Object.fromEntries(MODULOS.flatMap((m) => m.colecciones.map((c) => [c, m.id])));

export function todosLosPermisos() {
  return MODULOS.flatMap((m) => m.acciones.map((a) => `${m.id}.${a}`));
}

const todo = (modulo) => Object.fromEntries(moduloDe(modulo).acciones.map((a) => [`${modulo}.${a}`, true]));
const solo = (modulo, ...acciones) => Object.fromEntries(acciones.map((a) => [`${modulo}.${a}`, true]));
const verTodo = () => Object.fromEntries(MODULOS.map((m) => [`${m.id}.ver`, true]));

export const ROLES_DEFECTO = {
  admin: { nombre: "Administrador", descripcion: "Acceso total, incluida la configuración y los usuarios.", fijo: true, permisos: Object.fromEntries(todosLosPermisos().map((p) => [p, true])) },
  gerente: { nombre: "Gerente", descripcion: "Ve todo y aprueba pedidos, facturas y pagos.", permisos: { ...verTodo(), ...solo("compras", "aprobar"), ...solo("ventas", "aprobar"), ...solo("tesoreria", "aprobar"), ...solo("rrhh", "aprobar"), ...solo("reportes", "exportar"), ...solo("fiscal", "exportar") } },
  comprador: { nombre: "Compras", descripcion: "Carga pedidos y facturas de compra y proveedores.", permisos: { ...solo("maestros", "ver", "crear", "editar"), ...solo("compras", "ver", "crear", "editar"), ...solo("inventario", "ver"), ...solo("reportes", "ver") } },
  vendedor: { nombre: "Ventas", descripcion: "Carga pedidos y facturas de venta y clientes.", permisos: { ...solo("maestros", "ver", "crear", "editar"), ...solo("ventas", "ver", "crear", "editar"), ...solo("inventario", "ver"), ...solo("reportes", "ver") } },
  tesorero: { nombre: "Tesorería", descripcion: "Pagos, cobros, retenciones y archivos bancarios.", permisos: { ...solo("maestros", "ver"), ...solo("compras", "ver"), ...solo("ventas", "ver"), ...solo("tesoreria", "ver", "crear", "editar", "anular"), ...solo("reportes", "ver", "exportar") } },
  contador: { nombre: "Contabilidad", descripcion: "Contabilidad, libros fiscales y consulta de todo lo operativo.", permisos: { ...verTodo(), ...todo("contabilidad"), ...todo("fiscal"), ...solo("reportes", "exportar"), ...solo("compras", "crear", "editar") } },
  rrhh: { nombre: "Personal", descripcion: "Empleados y sueldos.", permisos: { ...solo("maestros", "ver"), ...solo("rrhh", "ver", "crear", "editar", "anular") } },
  consulta: { nombre: "Consulta", descripcion: "Sólo lectura de todo lo habilitado.", permisos: verTodo() },
};

// Módulos activos por defecto en una empresa nueva.
export const MODULOS_DEFECTO = Object.fromEntries(MODULOS.map((m) => [m.id, true]));

// ---------- Portal de clientes y proveedores ----------
// Un cliente o proveedor invitado entra con su cuenta de Google y ve sólo sus documentos. Su ficha
// (usuarios/{correo}) tiene uno de estos roles, una sola empresa y el id del tercero. No son roles
// editables: sus permisos están fijos en las reglas de Firestore.
export const ROLES_PORTAL = {
  portalProveedor: { nombre: "Portal · proveedor", descripcion: "Ve sus órdenes de compra, facturas, pagos y retenciones; confirma órdenes y envía facturas." },
  portalCliente: { nombre: "Portal · cliente", descripcion: "Ve sus facturas, estado de cuenta y cobros; descarga facturas y hace pedidos." },
};
export const esRolPortal = (rol) => Object.prototype.hasOwnProperty.call(ROLES_PORTAL, rol);

// Campos que un usuario del portal puede escribir (las reglas rechazan cualquier otro).
export const CAMPOS_PORTAL = {
  facturaProveedor: ["tipo", "estado", "origenPortal", "terceroId", "terceroNombre", "terceroRuc", "numero", "timbrado", "fecha", "vencimiento", "condicion", "plazoDias", "moneda", "cotizacion", "lineas", "totales", "total", "totalGs", "periodo", "observaciones", "adjuntoId", "createdAt", "createdBy", "updatedAt", "updatedBy"],
  pedidoCliente: ["tipo", "estado", "origenPortal", "terceroId", "terceroNombre", "terceroRuc", "numero", "fecha", "fechaEntrega", "condicion", "plazoDias", "moneda", "cotizacion", "lineas", "totales", "total", "totalGs", "vencimiento", "periodo", "observaciones", "createdAt", "createdBy", "updatedAt", "updatedBy"],
  adjunto: ["terceroId", "nombre", "tipoArchivo", "datos", "createdAt", "createdBy", "updatedAt", "updatedBy"],
  invitacion: ["rol", "empresas", "terceroId", "terceroNombre", "activo", "nombre", "invitadoPor", "invitadoEn", "ultimoIngreso", "updatedAt", "updatedBy"],
};
