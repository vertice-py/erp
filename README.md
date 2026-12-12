# Vértice ERP

ERP modular para empresas de Paraguay, con portal para clientes y proveedores.

**Sistema:** https://vertice-py.github.io/erp/ · **Repositorio:** https://github.com/vertice-py/erp

Cubre:

- **Compras:** pedido con aprobaciones → factura → pago (parcial o total) con retenciones.
- **Ventas:** pedido → factura con timbrado → cobro.
- **Tesorería:** pagos masivos por banco.
- **Contabilidad:** asientos automáticos.
- **Libros fiscales:** Libro IVA y RG 90.
- **Inventario.**
- **Sueldos e IPS.**
- **Reportes.**
- **Portal de clientes y proveedores.**

Las reglas de negocio se configuran desde el propio sistema: módulos, flujos, aprobaciones, numeración y timbrados, retenciones, cuentas contables, formatos de archivo bancario, impresión, usuarios y roles.

Usa la misma base técnica que [Vértice Contable](https://github.com/vertice-py/contable): JavaScript sin compilación, Firebase (Auth con Google y Firestore) y GitHub Pages. Los datos son independientes de Vértice Contable.

## Circuitos

```
COMPRAS   Pedido de compra ──(aprobación por niveles)──► Factura de compra ──► Saldo a pagar
                                                         (total o parcial)        │
TESORERÍA                                  Orden de pago ◄────────────────────────┘
                     (retención IVA/renta, aprobación, pago individual o lote bancario)
                                                         │
CONTABILIDAD   Asiento automático en cada confirmación ◄─┘  ──►  Diario · Mayor · Balance
FISCAL         Libro IVA compras/ventas · Resumen IVA · RG 90 (Marangatu) · Retenciones

VENTAS    Pedido de venta ──(aprobación)──► Factura de venta (numera con timbrado) ──► Cobro (retención recibida)
          Nota de crédito desde la factura (baja el saldo)
```

| Paso | Qué hace el sistema |
|---|---|
| Pedido | Numera (PC-000001), calcula IVA 10/5/exenta y busca la **regla de aprobación** que corresponde al tipo, monto y centro de costo. |
| Aprobación | Por niveles, en orden. Cada nivel lo firman correos concretos o cualquier usuario de un rol, y puede exigir N firmas. Quien carga no aprueba, y una persona firma un solo nivel por documento (configurable). La bandeja es **Mis aprobaciones**. |
| Factura | Nace del pedido con las cantidades pendientes y se puede facturar menos (entrega parcial). Controla duplicados (proveedor, número y timbrado), avisa si supera el pedido y, si la configuración lo exige, obliga a partir de un pedido. Al confirmar, en un solo lote atómico: fija el saldo, descuenta lo atendido del pedido, registra el asiento y mueve el stock. |
| Pago / cobro | Aplica a una o varias facturas, total o parcial. No permite comprometer dos veces el mismo saldo. Calcula la retención de IVA o renta si la empresa es agente. Al confirmar: baja saldos, numera el comprobante de retención y registra el asiento. Al anularlo revierte todo. |
| Pagos masivos | Junta las órdenes aprobadas por transferencia de una cuenta. Genera el archivo con el **formato del banco** (CSV, TXT delimitado o ancho fijo, cabecera y pie con totales), imprime las órdenes en lote y confirma la acreditación de todas. |

## Módulos

Se activan y desactivan por empresa en **Configuración → Módulos**: el menú y los permisos se adaptan solos.

| Módulo | Pantallas |
|---|---|
| Maestros (fijo) | Clientes y proveedores (con cuentas bancarias para transferencias), productos y servicios, depósitos, centros de costo, bancos y cajas |
| Compras | Pedidos de compra, facturas y notas de crédito recibidas |
| Ventas | Pedidos de venta, facturas y notas de crédito emitidas |
| Tesorería | Pagos a proveedores, cobros a clientes, pagos masivos, retenciones practicadas y recibidas |
| Contabilidad | Plan de cuentas, asientos (automáticos y manuales), diario, mayor, sumas y saldos, resultados, balance general |
| Libros fiscales | Libro IVA ventas y compras, resumen de IVA, RG 90 (ZIP para Marangatu), retenciones del periodo |
| Inventario | Existencias por depósito, costo promedio, kardex, ajustes |
| Personal | Empleados, liquidación mensual (IPS obrero y patronal, bonificación familiar), planilla y recibos |
| Reportes | Cuentas a pagar y a cobrar con antigüedad, compras por proveedor, ventas por cliente y producto, pedidos pendientes, flujo de vencimientos |
| Sistema (fijo) | Empresas, configuración, usuarios y roles, auditoría, papelera |

## Portal de clientes y proveedores

Desde **Maestros → Clientes y proveedores**, al abrir un tercero, **Invitar al portal** da acceso a un correo de Google. Quien puede editar maestros hace la invitación; el acceso se puede quitar o reactivar desde la misma ficha.

| Quién | Qué ve | Qué puede hacer |
|---|---|---|
| Proveedor | Órdenes de compra aprobadas, sus facturas con saldo y vencimiento, pagos confirmados y comprobantes de retención (imprimibles) | Confirmar una orden con fecha de entrega o avisar que no puede cumplir; enviar una factura con la foto del comprobante |
| Cliente | Facturas emitidas, estado de cuenta, pagos registrados | Imprimir o descargar facturas y recibos; hacer pedidos desde el catálogo del portal |

- Lo que llega por el portal aparece en **Avisos** (campana de la barra superior): las facturas quedan en estado *Recibida por el portal* y los pedidos en *Pedido web*. Compras o Ventas los revisa, los completa y los envía por el circuito normal (aprobación, confirmación). El pedido web recibe su número definitivo al guardarlo.
- El catálogo del portal muestra sólo los productos marcados con *Mostrar en el portal de clientes*. Se publica una copia con código, descripción, unidad, IVA y precio; el costo nunca sale.
- En modo local, la ficha del tercero tiene **Ver el portal como este tercero** para probarlo.

## Configurable desde el sistema

**Configuración** (permiso `sistema.configurar`):

| Pestaña | Qué se configura |
|---|---|
| Módulos | Qué módulos usa cada empresa. |
| Flujo y controles | Exigir pedido antes de la factura, tolerancia de precio factura/pedido, asiento automático, control de stock, auditoría, aviso de vencimientos. |
| Numeración | Prefijo, próximo número y dígitos de cada serie, más timbrado y vigencia de facturas y notas de crédito. La numeración se reserva con una transacción: dos usuarios no obtienen el mismo número. |
| Aprobaciones | Reglas por tipo de documento (pedidos, facturas, pagos, liquidaciones), rango de monto, centro de costo y niveles. |
| Impuestos y retenciones | Agente de retención, porcentaje y mínimo de IVA y de renta, numeración del comprobante. Los valores vienen como referencia: verificarlos con la normativa vigente de la DNIT. |
| Contabilización | Cuenta contable de cada concepto de los asientos automáticos. El producto (cuenta de compra/venta), el proveedor (cuenta de gasto) y la cuenta bancaria pueden tener la suya. |
| Formatos bancarios | Columnas, anchos, relleno, separador, cabecera y pie, nombre del archivo. Trae dos ejemplos para copiar: cada banco publica su especificación y el formato se ajusta a ella. |
| RG 90, Personal | Códigos del archivo RG 90; porcentajes de IPS, salario mínimo, bonificación. |
| Impresión, Apariencia | Papel, márgenes, firmas por tipo de documento, responsables de la empresa, tema y color. |
| Respaldo | Exporta e importa en JSON todos los datos de la empresa. |

## Usuarios, roles y seguridad

- Los usuarios se dan de alta en **Sistema → Usuarios y roles** con su rol y las empresas que ven.
- Los permisos son por **módulo y acción** (`compras.crear`, `tesoreria.aprobar`, `fiscal.exportar`…) y se editan en una matriz.
- Roles por defecto: Administrador, Gerente, Compras, Ventas, Tesorería, Contabilidad, Personal, Consulta.
- Las **reglas de Firestore** (`firestore.rules`) aplican los mismos permisos en el servidor. Las genera `herramientas/generar-reglas.mjs` desde `js/modulos.js`, para que nunca se desfasen.
- **Nadie firma a nombre de otro:** `createdBy`, `updatedBy`, `confirmadoPor`, `anuladoPor` y el usuario de la auditoría tienen que ser el correo de quien escribe.
- **Efectos permitidos entre módulos:** al confirmar un documento se escriben asientos automáticos y movimientos de stock. Tesorería sólo puede cambiar saldo y estado de una factura.
- Sólo un administrador edita roles y usuarios, y sólo un administrador borra físicamente; el resto usa la papelera.
- El primer administrador está fijo en las reglas. La primera vez que entra se guardan los roles por defecto en `config/roles`.
- **Portal aislado:** un cliente o proveedor ve sólo documentos con su `terceroId` en su única empresa. No lee configuración, maestros, productos (costos), contadores ni datos de otros terceros. Sólo puede crear facturas en estado *recibida* y pedidos en estado *solicitado* con una lista cerrada de campos, y en una orden de compra sólo puede escribir su confirmación.
- **Auditoría con hora del servidor:** cada registro de auditoría lleva la marca de tiempo de Firestore; las reglas rechazan fechas puestas a mano. Nadie la modifica ni la borra.
- **Navegador:** política de seguridad de contenido (CSP) que sólo permite scripts propios y del SDK de Firebase, todo dato se escapa antes de mostrarse y la vista previa de impresión corre en un marco aislado sin scripts.

La batería de pruebas de las reglas (emulador de Firestore) cubre 122 casos: lecturas y escrituras por rol y empresa, lotes de confirmación, suplantación de firmas, numeración, auditoría, administración y el aislamiento del portal (otro tercero, otra empresa, colecciones internas, escalada de rol, invitaciones).

## Plataforma (sólo administradores)

Menú del usuario → **Plataforma**.

- **Ambientes.** Producción en `https://vertice-py.github.io/erp/` (Firebase `proyect02-81ad1`) y **sandbox** en `https://vertice-py.github.io/erp/sandbox/` (Firebase `vertice-erp-sb`), con una franja ámbar fija para no confundirlos. Es el mismo código en dos ramas: Producción se publica desde la rama `main` y el sandbox desde la rama `sandbox` (en `…/sandbox/`), con el flujo `.github/workflows/pages.yml` (GitHub → **Settings → Pages → Source: GitHub Actions**). La carpeta `herramientas/`, la documentación y los archivos de configuración del repositorio no se publican. Los cambios nuevos se suben a la rama `sandbox`.
  - **Promover código a producción:** botón que abre la tarea de GitHub *Promover sandbox a producción* (`.github/workflows/promover.yml`). La corre un administrador con su propia sesión de GitHub escribiendo `PROMOVER`; controla la sintaxis, une la rama `sandbox` en `main` y vuelve a publicar. El sistema nunca guarda claves de GitHub.
  - **Refrescar el sandbox con datos de producción** (desde el sandbox): elegís empresas y colecciones, opción de **anonimizar** nombres, RUC/CI, teléfonos, correos, direcciones y cuentas. Estima lecturas y escrituras contra el límite diario del plan gratuito (50.000 / 20.000) y se puede detener y continuar.
  - **Pasar configuración del sandbox a producción:** sólo roles, configuración general, parámetros (conservando contadores y timbrados de producción), reglas de aprobación, formatos de banco y plan de cuentas. Muestra las diferencias antes de escribir y deja constancia en la auditoría de producción. Nunca pasa movimientos ni datos de personas.
  - **Permisos nuevos de la versión:** agrega a los roles guardados los permisos que trae la versión (por ejemplo `fiscal.crear`) sin quitar nada.
- **Copias de seguridad.** Exportar a JSON con huella SHA-256; restaurar **sólo en el sandbox** (o en modo local), verificando la huella. La copia nocturna automática y cifrada vive en el repositorio privado `vertice-py/respaldos`.
- **Integraciones.** *Gemini* (Firebase AI Logic, sin claves en el navegador; App Check con reCAPTCHA Enterprise ya configurado por ambiente), *Google Maps* (clave de navegador restringida a `https://vertice-py.github.io/*`), *webhooks* por evento (factura emitida, pago o cobro confirmado, documento anulado) con registro de cada ejecución, *cotización BCP*, *SIFEN* y el **puente local** (`herramientas/puente`), que guarda certificados y claves fuera del navegador. También: archivos para el Estado (RG 90, IPS REI) y paquete de comprobantes para Vértice Contable.
- **App Check (Gemini):** Firebase exige App Check para usar Firebase AI Logic. Cada ambiente trae su clave de sitio de reCAPTCHA Enterprise (pública) en `js/entorno.js` y App Check se inicia antes de la primera consulta a Gemini. Firestore y Authentication no lo exigen, así que si reCAPTCHA falla el sistema sigue funcionando y sólo la IA muestra un aviso. En `localhost` se usa el modo depuración: la primera vez el navegador muestra en la consola un *App Check debug token* que hay que registrar en Firebase → App Check → Apps → Administrar tokens de depuración.
- **Imágenes.** Las fotos se achican (1600 px), pasan a WebP (≈ 40–600 KB) con miniatura de 320 px, y opcionalmente llevan **marca de agua** (texto o logo; esquina, centro o mosaico) con vista previa. Galería con tamaños y reprocesado.
- **Sesión.** Se cierra sola tras N minutos sin actividad (30 por defecto, con aviso y «Seguir conectado») y al superar la duración máxima (12 h). Se sincroniza entre pestañas y borra los datos guardados en el navegador.

En internet **no existe** el modo local ni forma de cambiar la conexión desde la pantalla: la configuración de Firebase está fija en `js/entorno.js`. El modo local sólo aparece en `localhost`.
## Puesta en marcha

1. **Firebase:** crear un proyecto, habilitar Authentication → Google y Firestore, y agregar el dominio de GitHub Pages en Authentication → Settings → Authorized domains.
2. **Configuración web:** pegar la configuración web en `js/firebase-config.js`, o en la pantalla inicial del sistema.
3. **Reglas:** generarlas con tu correo como administrador fijo y pegar el resultado en Firestore → Reglas.
   ```bash
   node herramientas/generar-reglas.mjs tu@correo.com reglas-consola.rules
   ```
   No subas al repositorio la versión con tu correo.
4. **Primer ingreso:** entrar con esa cuenta, crear la empresa (ofrece cargar el plan de cuentas base), revisar Configuración y dar de alta a los usuarios.

**Para probar sin Firebase:** elegí "Usar modo local" en la pantalla inicial. Los datos quedan en el navegador.

**Servidor local:**
```bash
python -m http.server 8080
```

## Estructura

```
index.html
css/styles.css          estilos base (compartidos con Vértice Contable)
css/erp.css             identidad Vértice, página de inicio, portal
js/app.js               arranque, sesión, permisos, menú y enrutador
js/modulos.js           registro de módulos, rutas, permisos y roles por defecto
js/config.js            valores por defecto (todo se puede cambiar en Configuración)
js/db.js                acceso a datos (Firestore o local), papelera, auditoría, lotes atómicos, numeración
js/erp/documentos.js    motor de pedidos, facturas y notas de crédito
js/erp/aprobaciones.js  reglas y firmas de aprobación
js/erp/tesoreria.js     pagos, cobros y retenciones
js/erp/contabilidad.js  asientos automáticos y libros
js/erp/bancos.js        archivos de pago masivo
js/erp/fiscal.js        Libro IVA y RG 90
js/erp/rrhh.js          liquidación de sueldos
js/vistas/*.js          una pantalla por ruta
js/vistas/portal.js     portal de clientes y proveedores
herramientas/generar-reglas.mjs
firestore.rules
```

## Limitaciones de esta versión (0.3)

- **Facturación electrónica:** las facturas de venta se numeran con timbrado, pero todavía no se emiten a SIFEN como documento electrónico (el puente de Contable PY se puede reutilizar más adelante).
- **Moneda:** un pago o cobro se aplica a facturas de su misma moneda. La diferencia de cambio no se calcula automáticamente.
- **Saldos a favor:** las notas de crédito bajan el saldo de la factura de origen; todavía no se aplican como saldo a favor en otro pago.
- **Formatos bancarios:** son ejemplos genéricos. Hay que cargar el formato exacto que entrega cada banco.
- **Tasas y porcentajes:** retenciones, IPS y salario mínimo son de referencia y se deben verificar con la normativa vigente.
- **Consumo de lecturas:** las pantallas leen colecciones completas de la empresa. Con el plan gratuito (Spark) no hay costo, pero un volumen grande o un usuario malintencionado con acceso puede agotar la cuota diaria. Conviene activar Firebase App Check y, con mucho volumen, paginar las consultas.
- **Auditoría:** se puede desactivar por empresa en Configuración y la escribe el navegador, así que garantiza quién y cuándo, pero no impide que alguien con permisos escriba sin dejar registro usando la API directamente.
