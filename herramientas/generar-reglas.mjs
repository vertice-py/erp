// Genera firestore.rules a partir del registro de módulos (js/modulos.js), para que los permisos
// del servidor sean siempre los mismos que muestra el sistema.
//   node herramientas/generar-reglas.mjs                 → firestore.rules con el correo de ejemplo
//   node herramientas/generar-reglas.mjs tu@correo.com   → idem con tu correo como administrador fijo
//   (la versión con tu correo es la que se pega en la consola de Firebase; no la subas al repositorio)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { MODULO_DE_COLECCION, ROLES_PORTAL, CAMPOS_PORTAL } from "../js/modulos.js";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const correo = (process.argv[2] || "TU_CORREO@gmail.com").toLowerCase();
const salida = process.argv[3] || join(raiz, "firestore.rules");

const mapa = Object.entries(MODULO_DE_COLECCION).map(([c, m]) => `'${c}': '${m}'`).join(", ");
const lista = (arr) => `[${arr.map((x) => `'${x}'`).join(", ")}]`;
const rolesPortal = lista(Object.keys(ROLES_PORTAL));

const reglas = `rules_version = '2';

// Vértice ERP · reglas de seguridad (generadas por herramientas/generar-reglas.mjs, no editar a mano)
// - Cada usuario tiene una ficha en usuarios/{correo} con su rol, las empresas que ve (["*"] = todas)
//   y si está activo. Los permisos de cada rol están en config/roles (los edita un administrador en
//   Sistema → Usuarios y roles) con la forma { roles: { rol: { permisos: { "compras.crear": true } } } }.
// - Cada colección de una empresa pertenece a un módulo; para leer hace falta "<módulo>.ver" y para
//   escribir "<módulo>.crear" (alta) o crear/editar/aprobar/anular (cambios).
// - Efectos automáticos permitidos entre módulos: al confirmar o anular un documento se escriben
//   asientos automáticos y movimientos de stock; al confirmar un pago o cobro tesorería sólo cambia
//   saldo y estado de las facturas.
// - "Quién lo hizo" (createdBy, updatedBy, eliminadoPor, anuladoPor y el usuario de la auditoría) tiene
//   que ser el correo de quien escribe; la auditoría lleva además la hora del servidor. Borrar
//   físicamente sólo puede un administrador.
// - Portal: un cliente o proveedor invitado (rol ${rolesPortal}) ve sólo los documentos con su
//   terceroId en su única empresa, y sólo puede enviar facturas (proveedor), hacer pedidos (cliente)
//   y confirmar órdenes de compra (proveedor). No lee configuración, maestros ni datos de otros.

service cloud.firestore {
  match /databases/{database}/documents {

    // Primer administrador (entra aunque no tenga ficha). En minúsculas.
    function adminsFijos() {
      return ['${correo}'];
    }

    function moduloDe(col) {
      return {${mapa}}.get(col, '');
    }

    function acceso() {
      let autenticado = request.auth != null && request.auth.token.email != null && request.auth.token.email_verified == true;
      let correo = autenticado ? request.auth.token.email.lower() : '';
      let rutaFicha = /databases/$(database)/documents/usuarios/$(correo);
      let tieneFicha = autenticado && exists(rutaFicha);
      let ficha = tieneFicha ? get(rutaFicha).data : {};
      let activa = tieneFicha && ficha.get('activo', true) == true;
      let rol = ficha.get('rol', 'consulta');
      let admin = autenticado && (correo in adminsFijos() || (activa && rol == 'admin'));
      let portal = !admin && activa && rol in ${rolesPortal};
      // (las reglas admiten hasta 10 variables por función)
      let permisos = (activa && !portal && !admin && exists(/databases/$(database)/documents/config/roles))
        ? get(/databases/$(database)/documents/config/roles).data.get('roles', {}).get(rol, {}).get('permisos', {}) : {};
      return {
        'correo': correo,
        'admin': admin,
        'ok': admin || activa,
        'interno': admin || (activa && !portal),
        'portal': portal,
        'rol': rol,
        'tercero': portal ? ficha.get('terceroId', '') : '',
        'empresas': admin ? ['*'] : (portal ? ficha.get('empresas', []) : ficha.get('empresas', ['*'])),
        'permisos': permisos
      };
    }

    function permite(u, p) {
      return u.admin || (u.interno && u.permisos.get(p, false) == true);
    }

    function veEmpresa(u, empresaId) {
      return u.admin
        || (u.interno && u.empresas.hasAny(['*', empresaId]))
        || (u.portal && u.empresas.hasAny([empresaId]));
    }

    // ---- Quién lo hizo ----
    function soyYo(u, campo) {
      return request.resource.data.get(campo, '') == u.correo;
    }
    function sinCambio(campo) {
      return request.resource.data.get(campo, null) == resource.data.get(campo, null);
    }
    function vacioOYo(u, campo) {
      return request.resource.data.get(campo, '') in ['', u.correo] || sinCambio(campo);
    }
    function sellosAlta(u) {
      return u.admin || (soyYo(u, 'createdBy') && soyYo(u, 'updatedBy'));
    }
    function sellosCambio(u) {
      return u.admin || (soyYo(u, 'updatedBy') && (sinCambio('createdBy') || resource.data.get('createdBy', '') == '')
        && vacioOYo(u, 'eliminadoPor') && vacioOYo(u, 'anuladoPor') && vacioOYo(u, 'confirmadoPor'));
    }

    function cambiaSolo(campos) {
      return request.resource.data.diff(resource.data).affectedKeys().hasOnly(campos);
    }

    // ---- Permisos por colección de empresa (usuarios internos) ----
    function puedeLeer(u, col) {
      let m = moduloDe(col);
      // Configuración operativa y contadores: cualquier usuario interno con acceso a la empresa.
      return (u.interno && col in ['contadores', 'reglasAprobacion', 'formatosBanco', 'integraciones'])
        || (col in ['auditoria', 'integracionesLog'] && permite(u, 'sistema.configurar'))
        || (m != '' && m != 'sistema' && permite(u, m + '.ver'))
        // Tesorería y reportes leen facturas; las facturas leen terceros y productos.
        || (m == 'maestros' && u.interno)
        || (col in ['facturasCompra', 'facturasVenta', 'cuentasFinancieras'] && permite(u, 'tesoreria.ver'))
        || (col in ['cuentas'] && (permite(u, 'compras.ver') || permite(u, 'ventas.ver') || permite(u, 'maestros.ver')))
        || (col == 'movimientosStock' && (permite(u, 'compras.ver') || permite(u, 'ventas.ver')))
        || (col in ['pagos', 'cobros'] && (permite(u, 'compras.ver') || permite(u, 'ventas.ver') || permite(u, 'maestros.ver')));
    }

    function operativo(u) {
      return permite(u, 'compras.crear') || permite(u, 'ventas.crear') || permite(u, 'tesoreria.crear') || permite(u, 'rrhh.crear') || permite(u, 'fiscal.crear')
        || permite(u, 'compras.aprobar') || permite(u, 'ventas.aprobar') || permite(u, 'rrhh.aprobar')
        || permite(u, 'compras.anular') || permite(u, 'ventas.anular') || permite(u, 'tesoreria.anular') || permite(u, 'rrhh.anular');
    }

    function puedeAlta(u, col) {
      let m = moduloDe(col);
      return (m != '' && m != 'sistema' && permite(u, m + '.crear'))
        || (col in ['reglasAprobacion', 'formatosBanco', 'integraciones'] && permite(u, 'sistema.configurar'))
        || (col == 'asientos' && request.resource.data.get('automatico', false) == true && operativo(u))
        || (col == 'movimientosStock' && request.resource.data.origen.tipo != 'ajuste' && operativo(u));
    }

    function puedeCambio(u, col) {
      let m = moduloDe(col);
      let enModulo = m != '' && m != 'sistema' && (permite(u, m + '.crear') || permite(u, m + '.editar') || permite(u, m + '.aprobar') || permite(u, m + '.anular'));
      let papelera = request.resource.data.get('eliminado', false) != resource.data.get('eliminado', false);
      return (
          (enModulo && (!papelera || permite(u, m + '.eliminar')))
          || (col in ['reglasAprobacion', 'formatosBanco', 'integraciones'] && permite(u, 'sistema.configurar'))
          || (col == 'asientos' && resource.data.get('automatico', false) == true && operativo(u)
              && cambiaSolo(['estado', 'anuladoEn', 'anuladoPor', 'motivoAnulacion', 'updatedAt', 'updatedBy']))
          || (col == 'movimientosStock' && operativo(u) && cambiaSolo(['anulado', 'cantidad', 'cantidadOriginal', 'updatedAt', 'updatedBy']))
          || (col in ['facturasCompra', 'facturasVenta'] && (permite(u, 'tesoreria.crear') || permite(u, 'tesoreria.editar') || permite(u, 'tesoreria.anular'))
              && cambiaSolo(['saldo', 'estado', 'updatedAt', 'updatedBy']))
        );
    }

    // ---- Portal de clientes y proveedores ----
    function esMio(u, datos) {
      return u.portal && u.tercero != '' && datos.get('terceroId', '') == u.tercero;
    }
    function portalLee(u, col, docId) {
      let proveedor = u.rol == 'portalProveedor';
      let cliente = u.rol == 'portalCliente';
      return u.portal && (
        (col == 'terceros' && u.tercero != '' && docId == u.tercero)
        || (cliente && col == 'catalogoPortal')
        || (esMio(u, resource.data) && (
          (col == 'adjuntosPortal')
          || (proveedor && col == 'facturasCompra')
          || (proveedor && col == 'pedidosCompra' && resource.data.get('estado', '') in ['aprobado', 'parcial', 'cerrado'])
          || (proveedor && col in ['pagos', 'retenciones'] && resource.data.get('estado', '') == 'emitido')
          || (cliente && col == 'pedidosVenta')
          || (cliente && col == 'facturasVenta' && resource.data.get('estado', '') in ['emitido', 'pagadoParcial', 'pagado'])
          || (cliente && col == 'cobros' && resource.data.get('estado', '') == 'emitido')
        ))
      );
    }
    function portalCrea(u, col) {
      let d = request.resource.data;
      return esMio(u, d) && d.get('createdBy', '') == u.correo && d.get('updatedBy', '') == u.correo && (
        (u.rol == 'portalProveedor' && col == 'facturasCompra' && d.get('tipo', '') == 'facturaCompra'
          && d.get('estado', '') == 'recibida' && d.get('origenPortal', false) == true
          && d.keys().hasOnly(${lista(CAMPOS_PORTAL.facturaProveedor)}))
        || (u.rol == 'portalCliente' && col == 'pedidosVenta' && d.get('tipo', '') == 'pedidoVenta'
          && d.get('estado', '') == 'solicitado' && d.get('origenPortal', false) == true
          && d.keys().hasOnly(${lista(CAMPOS_PORTAL.pedidoCliente)}))
        || (col == 'adjuntosPortal' && d.get('datos', '') is string && d.get('datos', '').size() < 900000
          && d.keys().hasOnly(${lista(CAMPOS_PORTAL.adjunto)}))
      );
    }
    // El proveedor confirma (o comenta) una orden de compra aprobada.
    function portalCambia(u, col) {
      return u.rol == 'portalProveedor' && col == 'pedidosCompra' && esMio(u, resource.data)
        && resource.data.get('estado', '') in ['aprobado', 'parcial']
        && cambiaSolo(['confirmacionProveedor', 'updatedAt', 'updatedBy'])
        && request.resource.data.get('updatedBy', '') == u.correo
        && request.resource.data.confirmacionProveedor.get('email', '') == u.correo;
    }
    // Invitación al portal: la hace quien puede editar maestros, sólo para un tercero de su empresa.
    function invitaPortal(u) {
      let d = request.resource.data;
      return permite(u, 'maestros.editar')
        && d.get('rol', '') in ${rolesPortal}
        && d.get('empresas', []) is list && d.get('empresas', []).size() == 1 && d.empresas[0] != '*'
        && veEmpresa(u, d.empresas[0])
        && d.get('terceroId', '') is string && d.get('terceroId', '') != ''
        && exists(/databases/$(database)/documents/empresas/$(d.empresas[0])/terceros/$(d.terceroId))
        && d.get('updatedBy', '') == u.correo
        && d.keys().hasOnly(${lista(CAMPOS_PORTAL.invitacion)});
    }

    // Cada regla llama a acceso() una sola vez y pasa el resultado (u) a estas funciones: así la
    // evaluación queda lejos del límite de expresiones de Firestore.
    function leerUsuario(u, correo) {
      return u.correo == correo || u.admin || (resource.data.get('rol', '') in ${rolesPortal} && permite(u, 'maestros.ver'));
    }
    function crearUsuario(u) {
      return u.admin || (invitaPortal(u) && request.resource.data.get('invitadoPor', '') == u.correo);
    }
    function cambiarUsuario(u, correo) {
      return u.admin
        || (request.auth != null && request.auth.token.email.lower() == correo && request.auth.token.email_verified == true
            && cambiaSolo(['nombre', 'ultimoIngreso', 'updatedAt', 'updatedBy']))
        || (resource.data.get('rol', '') in ${rolesPortal} && invitaPortal(u) && sinCambio('invitadoPor'));
    }
    function leerDeEmpresa(u, empresaId, col, docId) {
      return veEmpresa(u, empresaId) && (puedeLeer(u, col) || portalLee(u, col, docId));
    }
    function crearEnEmpresa(u, empresaId, col) {
      return veEmpresa(u, empresaId) && (
        (col == 'auditoria' && u.ok && request.resource.data.get('usuario', '') == u.correo
          && request.resource.data.get('en', null) == request.time)
        || (col == 'contadores' && u.interno)
        // Registro de ejecuciones de conectores: lo crea quien dispara el evento; nadie lo modifica.
        || (col == 'integracionesLog' && u.interno && sellosAlta(u) && request.resource.data.get('usuario', '') == u.correo)
        || (puedeAlta(u, col) && sellosAlta(u))
        || portalCrea(u, col)
      );
    }
    function cambiarEnEmpresa(u, empresaId, col) {
      return veEmpresa(u, empresaId) && !(col in ['auditoria', 'integracionesLog']) && (
        (col == 'contadores' && u.interno && request.resource.data.proximo > resource.data.get('proximo', 0))
        || (puedeCambio(u, col) && sellosCambio(u))
        || portalCambia(u, col)
      );
    }

    // ---- Configuración global ----
    match /config/{doc} {
      allow read: if leerConfig(acceso(), doc);
      // Los roles definen permisos: sólo un administrador (evita que alguien se dé más permisos).
      allow write: if escribirConfig(acceso(), doc);
    }
    function leerConfig(u, doc) {
      return u.interno && (doc != 'sistema' || u.admin);
    }
    function escribirConfig(u, doc) {
      return (doc in ['roles', 'sistema'] && u.admin) || (!(doc in ['roles', 'sistema']) && permite(u, 'sistema.configurar'));
    }

    // ---- Usuarios ----
    match /usuarios/{correo} {
      allow read: if request.auth != null && leerUsuario(acceso(), correo);
      allow create: if crearUsuario(acceso());
      allow delete: if acceso().admin;
      // Cada uno puede actualizar sólo su nombre y su último ingreso; maestros sólo toca fichas del portal.
      allow update: if cambiarUsuario(acceso(), correo);
    }

    // ---- Imágenes (logos, fotos) y su índice liviano (miniaturas para la galería) ----
    match /imagenes/{id} {
      allow read: if acceso().ok;
      allow write: if escribirImagen(acceso());
    }
    match /imagenesIndice/{id} {
      allow read: if acceso().ok;
      allow write: if escribirImagen(acceso());
    }
    function escribirImagen(u) {
      return permite(u, 'sistema.configurar') || permite(u, 'maestros.editar');
    }

    // ---- Empresas ----
    match /empresas/{empresaId} {
      allow read: if veEmpresa(acceso(), empresaId);
      allow create: if crearEmpresa(acceso());
      allow update: if cambiarEmpresa(acceso(), empresaId);
      allow delete: if acceso().admin;

      match /{coleccion}/{docId} {
        allow read: if leerDeEmpresa(acceso(), empresaId, coleccion, docId);
        allow create: if crearEnEmpresa(acceso(), empresaId, coleccion);
        allow update: if cambiarEnEmpresa(acceso(), empresaId, coleccion);
        allow delete: if acceso().admin;
      }
    }
    function crearEmpresa(u) {
      return permite(u, 'sistema.configurar') && sellosAlta(u);
    }
    function cambiarEmpresa(u, empresaId) {
      return veEmpresa(u, empresaId) && permite(u, 'sistema.configurar') && sellosCambio(u);
    }
  }
}
`;

writeFileSync(salida, reglas);
console.log(`Reglas escritas en ${salida} (administrador fijo: ${correo})`);
