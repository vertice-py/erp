// Constantes y valores por defecto del ERP. Todo lo que es "regla de negocio" se puede cambiar
// desde Configuración; estos valores sólo se usan cuando la empresa todavía no definió los suyos.

export const APP = {
  nombre: "Vértice ERP",
  marca: "Vértice",
  version: "0.3.0",
  prefijoStorage: "p02",
};

// ---------- Monedas, identificación, impuestos ----------
export const MONEDAS = [
  { codigo: "PYG", nombre: "Guaraní", simbolo: "Gs.", decimales: 0 },
  { codigo: "USD", nombre: "Dólar estadounidense", simbolo: "US$", decimales: 2 },
  { codigo: "BRL", nombre: "Real brasileño", simbolo: "R$", decimales: 2 },
  { codigo: "EUR", nombre: "Euro", simbolo: "€", decimales: 2 },
];

export const TIPOS_IDENTIFICACION = [
  { codigo: "11", nombre: "RUC" },
  { codigo: "12", nombre: "Cédula de identidad" },
  { codigo: "13", nombre: "Pasaporte" },
  { codigo: "14", nombre: "Cédula de extranjero" },
  { codigo: "15", nombre: "Sin nombre" },
  { codigo: "17", nombre: "Identificación tributaria" },
];

export const TASAS_IVA = [
  { value: 10, label: "IVA 10%" },
  { value: 5, label: "IVA 5%" },
  { value: 0, label: "Exenta" },
];

export const CONDICIONES = [
  { value: "contado", label: "Contado" },
  { value: "credito", label: "Crédito" },
];

export const MEDIOS_PAGO = [
  { value: "transferencia", label: "Transferencia" },
  { value: "cheque", label: "Cheque" },
  { value: "efectivo", label: "Efectivo" },
  { value: "tarjeta", label: "Tarjeta" },
  { value: "compensacion", label: "Compensación" },
];

export const TIPOS_CUENTA_BANCARIA = [
  { value: "CC", label: "Cuenta corriente" },
  { value: "CA", label: "Caja de ahorro" },
];

// Bancos de plaza (el código es interno: el que pida cada banco va en el formato de archivo).
export const BANCOS = [
  "Banco Nacional de Fomento", "Banco Itaú Paraguay", "Banco Continental", "Banco GNB Paraguay", "Banco Basa",
  "Banco Familiar", "Banco Atlas", "Banco Rio", "Sudameris Bank", "Ueno Bank", "Banco Bancop", "Interfisa Banco",
  "Banco do Brasil", "Citibank", "Zeta Banco", "Visión Banco", "Financiera FIC", "Otro",
].map((n) => ({ value: n, label: n }));

// ---------- Documentos ----------
// Cada tipo define su colección, a qué módulo pertenece, de qué lado está (compra/venta),
// en qué se puede convertir y si afecta saldos, el libro IVA y la contabilidad.
export const TIPOS_DOC = {
  pedidoCompra: {
    nombre: "Pedido de compra", plural: "Pedidos de compra", coleccion: "pedidosCompra", modulo: "compras", lado: "compra",
    prefijo: "PC", tercero: "proveedor", convierteA: ["facturaCompra"], afectaSaldo: false, fiscal: false, contable: false, icono: "file",
  },
  facturaCompra: {
    nombre: "Factura de compra", plural: "Facturas de compra", coleccion: "facturasCompra", modulo: "compras", lado: "compra",
    prefijo: "FC", tercero: "proveedor", convierteA: [], origenes: ["pedidoCompra"], afectaSaldo: true, signo: 1,
    fiscal: true, contable: true, numeroExterno: true, codigoSet: "109", icono: "cart",
  },
  notaCreditoCompra: {
    nombre: "Nota de crédito de compra", plural: "Notas de crédito recibidas", coleccion: "facturasCompra", modulo: "compras", lado: "compra",
    prefijo: "NCC", tercero: "proveedor", convierteA: [], origenes: ["facturaCompra"], afectaSaldo: true, signo: -1,
    fiscal: true, contable: true, numeroExterno: true, codigoSet: "110", icono: "undo",
  },
  pedidoVenta: {
    nombre: "Pedido de venta", plural: "Pedidos de venta", coleccion: "pedidosVenta", modulo: "ventas", lado: "venta",
    prefijo: "PV", tercero: "cliente", convierteA: ["facturaVenta"], afectaSaldo: false, fiscal: false, contable: false, icono: "file",
  },
  facturaVenta: {
    nombre: "Factura de venta", plural: "Facturas de venta", coleccion: "facturasVenta", modulo: "ventas", lado: "venta",
    prefijo: "FV", tercero: "cliente", convierteA: [], origenes: ["pedidoVenta"], afectaSaldo: true, signo: 1,
    fiscal: true, contable: true, numeroFiscal: true, codigoSet: "109", icono: "receipt",
  },
  notaCreditoVenta: {
    nombre: "Nota de crédito de venta", plural: "Notas de crédito emitidas", coleccion: "facturasVenta", modulo: "ventas", lado: "venta",
    prefijo: "NCV", tercero: "cliente", convierteA: [], origenes: ["facturaVenta"], afectaSaldo: true, signo: -1,
    fiscal: true, contable: true, numeroFiscal: true, codigoSet: "110", icono: "undo",
  },
};

// Estados de un documento (el flujo exacto depende del tipo y de las reglas de aprobación).
export const ESTADOS = {
  borrador: { nombre: "Borrador", tono: "neutro" },
  pendiente: { nombre: "Pendiente de aprobación", tono: "aviso" },
  aprobado: { nombre: "Aprobado", tono: "info" },
  rechazado: { nombre: "Rechazado", tono: "error" },
  parcial: { nombre: "Atendido parcial", tono: "acento" },
  cerrado: { nombre: "Atendido", tono: "ok" },
  emitido: { nombre: "Confirmado", tono: "info" },
  pagadoParcial: { nombre: "Saldo parcial", tono: "acento" },
  pagado: { nombre: "Cancelado", tono: "ok" },
  anulado: { nombre: "Anulado", tono: "error" },
  recibida: { nombre: "Recibida por el portal", tono: "aviso" },
  solicitado: { nombre: "Pedido web", tono: "aviso" },
};

// ---------- Tesorería ----------
export const TIPOS_MOVIMIENTO = {
  pago: { nombre: "Pago a proveedor", plural: "Pagos a proveedores", coleccion: "pagos", modulo: "tesoreria", lado: "compra", prefijo: "OP", tercero: "proveedor", docs: "facturasCompra" },
  cobro: { nombre: "Cobro a cliente", plural: "Cobros a clientes", coleccion: "cobros", modulo: "tesoreria", lado: "venta", prefijo: "RC", tercero: "cliente", docs: "facturasVenta" },
};

// Valores de referencia: la empresa los ajusta en Configuración → Impuestos y retenciones.
// Verificar siempre con la normativa vigente de la DNIT y la condición de agente de retención.
export const RETENCIONES_DEFECTO = {
  agenteRetencion: false,
  iva: { activo: true, porcentaje: 30, minimo: 0, descripcion: "Retención de IVA (sobre el IVA de la factura)" },
  renta: { activo: false, porcentaje: 0.4, minimo: 0, descripcion: "Retención de renta (sobre el monto sin IVA)" },
  // Cuando somos el retenido (ventas): sólo se registra lo que el cliente informe.
  numeracion: { prefijo: "001-001-", proximo: 1, timbrado: "" },
};

// ---------- Pagos masivos: formatos de archivo por banco ----------
// Campos disponibles para armar el archivo. Cada banco publica su especificación: copiá un
// formato de ejemplo y ajustá columnas, anchos y separador a lo que pida tu banco.
export const CAMPOS_ARCHIVO_BANCO = [
  { value: "secuencia", label: "N° de línea" },
  { value: "fecha", label: "Fecha de pago (AAAAMMDD)" },
  { value: "fechaDMY", label: "Fecha de pago (DD/MM/AAAA)" },
  { value: "documento", label: "Documento del beneficiario (RUC/CI sin DV)" },
  { value: "documentoDv", label: "RUC con DV" },
  { value: "tipoDocumento", label: "Tipo de documento (RUC/CI)" },
  { value: "nombre", label: "Nombre del beneficiario" },
  { value: "banco", label: "Banco del beneficiario" },
  { value: "codigoBanco", label: "Código de banco del beneficiario" },
  { value: "cuenta", label: "Cuenta del beneficiario" },
  { value: "tipoCuenta", label: "Tipo de cuenta (CC/CA)" },
  { value: "moneda", label: "Moneda (PYG/USD)" },
  { value: "importe", label: "Importe (sin decimales)" },
  { value: "importe2", label: "Importe con 2 decimales" },
  { value: "importeCentavos", label: "Importe en centavos" },
  { value: "referencia", label: "Referencia (N° de orden de pago)" },
  { value: "concepto", label: "Concepto" },
  { value: "email", label: "Correo del beneficiario" },
  { value: "cuentaDebito", label: "Cuenta de débito (empresa)" },
  { value: "rucEmpresa", label: "RUC de la empresa" },
  { value: "fijo", label: "Texto fijo" },
];

export const FORMATOS_BANCO_EJEMPLO = [
  {
    id: "csv-generico",
    nombre: "CSV genérico (ejemplo)",
    banco: "Otro",
    tipo: "delimitado",
    separador: ";",
    extension: "csv",
    encabezado: true,
    columnas: [
      { campo: "documento", titulo: "Documento" },
      { campo: "nombre", titulo: "Beneficiario" },
      { campo: "banco", titulo: "Banco" },
      { campo: "cuenta", titulo: "Cuenta" },
      { campo: "tipoCuenta", titulo: "Tipo" },
      { campo: "moneda", titulo: "Moneda" },
      { campo: "importe", titulo: "Importe" },
      { campo: "referencia", titulo: "Referencia" },
      { campo: "concepto", titulo: "Concepto" },
    ],
  },
  {
    id: "ancho-fijo",
    nombre: "Texto de ancho fijo (ejemplo)",
    banco: "Otro",
    tipo: "ancho_fijo",
    separador: "",
    extension: "txt",
    encabezado: false,
    columnas: [
      { campo: "tipoDocumento", ancho: 3, relleno: " ", alinear: "izq" },
      { campo: "documento", ancho: 15, relleno: "0", alinear: "der" },
      { campo: "cuenta", ancho: 20, relleno: "0", alinear: "der" },
      { campo: "importe", ancho: 15, relleno: "0", alinear: "der" },
      { campo: "nombre", ancho: 40, relleno: " ", alinear: "izq" },
      { campo: "referencia", ancho: 20, relleno: " ", alinear: "izq" },
    ],
  },
];

// ---------- Contabilidad ----------
// Cuentas que usan los asientos automáticos. Se cambian en Configuración → Contabilización.
export const CUENTAS_DEFECTO = {
  caja: "1.1.1.01",
  banco: "1.1.1.02",
  clientes: "1.1.2.01",
  anticiposProveedores: "1.1.2.03",
  ivaCredito10: "1.1.3.01",
  ivaCredito5: "1.1.3.02",
  retencionesRecibidas: "1.1.3.03",
  mercaderias: "1.1.4.01",
  proveedores: "2.1.1.01",
  ivaDebito10: "2.1.2.01",
  ivaDebito5: "2.1.2.02",
  retencionesAPagar: "2.1.2.05",
  sueldosAPagar: "2.1.3.01",
  ipsAPagar: "2.1.3.02",
  ventas10: "4.1.01",
  ventas5: "4.1.02",
  ventasExentas: "4.1.03",
  compras: "5.1.02",
  sueldos: "5.2.01",
  cargasSociales: "5.2.02",
  diferenciaCambioPos: "4.2.02",
  diferenciaCambioNeg: "5.3.03",
  resultadoEjercicio: "3.3.02",
};

const c = (cuenta, descripcion, asentable = false) => ({ cuenta, descripcion, asentable });
export const PLAN_CUENTAS_BASE = [
  c("1", "ACTIVO"), c("1.1", "ACTIVO CORRIENTE"), c("1.1.1", "DISPONIBILIDADES"),
  c("1.1.1.01", "Caja", true), c("1.1.1.02", "Bancos", true),
  c("1.1.2", "CRÉDITOS"), c("1.1.2.01", "Deudores por ventas", true), c("1.1.2.02", "Documentos a cobrar", true), c("1.1.2.03", "Anticipos a proveedores", true),
  c("1.1.3", "CRÉDITOS FISCALES"), c("1.1.3.01", "IVA Crédito Fiscal 10%", true), c("1.1.3.02", "IVA Crédito Fiscal 5%", true), c("1.1.3.03", "Retenciones de IVA recibidas", true), c("1.1.3.04", "Anticipos de IRE", true),
  c("1.1.4", "INVENTARIOS"), c("1.1.4.01", "Mercaderías", true),
  c("1.2", "ACTIVO NO CORRIENTE"), c("1.2.1", "PROPIEDAD, PLANTA Y EQUIPO"), c("1.2.1.01", "Inmuebles", true), c("1.2.1.02", "Rodados", true), c("1.2.1.03", "Muebles y útiles", true), c("1.2.1.04", "Equipos de informática", true), c("1.2.1.90", "(-) Depreciación acumulada", true),
  c("2", "PASIVO"), c("2.1", "PASIVO CORRIENTE"), c("2.1.1", "DEUDAS COMERCIALES"), c("2.1.1.01", "Proveedores", true), c("2.1.1.02", "Documentos a pagar", true),
  c("2.1.2", "DEUDAS FISCALES"), c("2.1.2.01", "IVA Débito Fiscal 10%", true), c("2.1.2.02", "IVA Débito Fiscal 5%", true), c("2.1.2.03", "IVA a pagar", true), c("2.1.2.04", "IRE a pagar", true), c("2.1.2.05", "Retenciones a pagar", true),
  c("2.1.3", "DEUDAS SOCIALES"), c("2.1.3.01", "Sueldos a pagar", true), c("2.1.3.02", "IPS a pagar", true),
  c("2.1.4", "DEUDAS FINANCIERAS"), c("2.1.4.01", "Préstamos bancarios", true),
  c("3", "PATRIMONIO NETO"), c("3.1", "CAPITAL"), c("3.1.01", "Capital integrado", true), c("3.2", "RESERVAS"), c("3.2.01", "Reserva legal", true),
  c("3.3", "RESULTADOS"), c("3.3.01", "Resultados acumulados", true), c("3.3.02", "Resultado del ejercicio", true),
  c("4", "INGRESOS"), c("4.1", "INGRESOS OPERATIVOS"), c("4.1.01", "Ventas gravadas 10%", true), c("4.1.02", "Ventas gravadas 5%", true), c("4.1.03", "Ventas exentas", true), c("4.1.04", "Servicios prestados", true),
  c("4.2", "OTROS INGRESOS"), c("4.2.01", "Intereses ganados", true), c("4.2.02", "Diferencia de cambio positiva", true),
  c("5", "EGRESOS"), c("5.1", "COSTOS"), c("5.1.01", "Costo de mercaderías vendidas", true), c("5.1.02", "Compras de mercaderías", true),
  c("5.2", "GASTOS ADMINISTRATIVOS"), c("5.2.01", "Sueldos y jornales", true), c("5.2.02", "Cargas sociales (IPS)", true), c("5.2.03", "Honorarios profesionales", true), c("5.2.04", "Alquileres", true),
  c("5.2.05", "Energía, agua y comunicaciones", true), c("5.2.06", "Útiles de oficina", true), c("5.2.07", "Combustibles y lubricantes", true), c("5.2.08", "Mantenimiento y reparaciones", true), c("5.2.10", "Impuestos, tasas y contribuciones", true), c("5.2.11", "Gastos varios", true),
  c("5.3", "GASTOS FINANCIEROS"), c("5.3.01", "Intereses pagados", true), c("5.3.02", "Gastos bancarios", true), c("5.3.03", "Diferencia de cambio negativa", true),
];

// ---------- RRHH ----------
export const RRHH_DEFECTO = {
  ipsObrero: 9,
  ipsPatronal: 16.5,
  salarioMinimo: 2899048, // referencia: actualizar cuando cambie el decreto
  bonificacionHijo: 5, // % del salario mínimo por hijo menor
};

// ---------- RG 90 (Marangatu) ----------
export const RG90_DEFECTO = {
  separador: ";",
  encabezado: false,
  nombreArchivo: "{RUC}_REG_{MM}{AAAA}_V0001",
  codigoVenta: "1",
  codigoCompra: "2",
  codigoContado: "1",
  codigoCredito: "2",
};

// ---------- Numeración ----------
// Una serie por tipo de documento. Las facturas de venta llevan timbrado y establecimiento-punto.
export const NUMERACION_DEFECTO = {
  pedidoCompra: { prefijo: "PC-", proximo: 1, digitos: 6 },
  pedidoVenta: { prefijo: "PV-", proximo: 1, digitos: 6 },
  facturaVenta: { prefijo: "001-001-", proximo: 1, digitos: 7, timbrado: "", vigenciaDesde: "", vigenciaHasta: "" },
  notaCreditoVenta: { prefijo: "001-001-", proximo: 1, digitos: 7, timbrado: "", vigenciaDesde: "", vigenciaHasta: "" },
  pago: { prefijo: "OP-", proximo: 1, digitos: 6 },
  cobro: { prefijo: "RC-", proximo: 1, digitos: 6 },
  lotePago: { prefijo: "LP-", proximo: 1, digitos: 5 },
  liquidacion: { prefijo: "LS-", proximo: 1, digitos: 5 },

};

// ---------- Parámetros de la empresa ----------
export const PARAMETROS_DEFECTO = {
  monedaBase: "PYG",
  // Si está activo, una factura de compra sólo se puede cargar desde un pedido aprobado.
  exigirPedidoCompra: false,
  exigirPedidoVenta: false,
  // Tolerancia: cuánto puede superar la factura al pedido (en %) sin volver a aprobación.
  toleranciaFacturaPedido: 0,
  asientoAutomatico: true,
  controlStock: true,
  auditoria: true,
  diasAvisoVencimiento: 7,
  cuentas: CUENTAS_DEFECTO,
  retenciones: RETENCIONES_DEFECTO,
  numeracion: NUMERACION_DEFECTO,
  rrhh: RRHH_DEFECTO,
  rg90: RG90_DEFECTO,
};

// ---------- Impresión ----------
export const FUNCIONES_RESPONSABLE = [
  { value: "representante", label: "Representante legal" },
  { value: "contador", label: "Contador/a" },
  { value: "gerente", label: "Gerente" },
  { value: "tesorero", label: "Tesorero/a" },
  { value: "otro", label: "Otro" },
];

export const TIPOS_DOCUMENTO_IMPRESION = [
  { id: "documento", nombre: "Pedidos y facturas" },
  { id: "recibo", nombre: "Órdenes de pago y recibos" },
  { id: "retencion", nombre: "Comprobantes de retención" },
  { id: "reporte", nombre: "Reportes" },
  { id: "libro", nombre: "Libros (diario, mayor, IVA)" },
  { id: "listado", nombre: "Listados" },
];

export const IMPRESION_DEFECTO = {
  papel: "A4",
  orientacion: "vertical",
  margen: 15,
  tamanoLetra: 10,
  mostrarLogoEmpresa: true,
  mostrarMembreteEstudio: false,
  mostrarPie: true,
  mostrarNumeroPagina: true,
  mostrarFechaImpresion: true,
  mostrarUsuario: true,
  mostrarRegistro: false,
  colorEncabezado: "#334155",
  firmas: { documento: [], recibo: ["tesorero"], retencion: ["representante"], reporte: ["contador"], libro: ["contador"], listado: [] },
};

export const ESTUDIO_DEFECTO = { nombre: "", ruc: "", dv: "", direccion: "", telefono: "", email: "", web: "", pieTexto: "", logoId: "", pieImagenId: "" };

export const APARIENCIA_DEFECTO = { tema: "auto", acento: "#0f766e", densidad: "normal", nombreApp: APP.nombre };
export const ACENTOS = ["#0ea5e9", "#6366f1", "#8b5cf6", "#14b8a6", "#10b981", "#f59e0b", "#f43f5e", "#ec4899"];

// ======================================================================================
// ---------- Funciones de pyme (cheques, multimoneda, kardex, IVA 120, IPS REI, caja chica) ----------
// Bloque agregado por el módulo de funciones extra. Las cuentas se fusionan con params.cuentas.
export const CUENTAS_EXTRA_DEFECTO = {
  chequesCartera: "1.1.2.02", // Documentos a cobrar: cheques diferidos recibidos en cartera
  chequesDiferidosEmitidos: "2.1.1.02", // Documentos a pagar: cheques diferidos emitidos pendientes de débito
  fondoFijo: "1.1.1.01", // Caja chica / fondo fijo (por defecto, Caja)
  gastosCajaChica: "5.2.11", // Gastos varios
  ivaAPagar: "2.1.2.03",
};

export const ESTADOS_CHEQUE = {
  cartera: { recibido: "En cartera", emitido: "Pendiente de débito", tono: "info" },
  depositado: { recibido: "Depositado", emitido: "Depositado", tono: "acento" },
  cobrado: { recibido: "Cobrado", emitido: "Debitado", tono: "ok" },
  rechazado: { recibido: "Rechazado", emitido: "Rechazado", tono: "peligro" },
  endosado: { recibido: "Endosado", emitido: "Endosado", tono: "neutro" },
  anulado: { recibido: "Anulado / devuelto", emitido: "Anulado", tono: "neutro" },
};

// Transiciones permitidas por tipo de cheque.
export const TRANSICIONES_CHEQUE = {
  recibido: { cartera: ["depositado", "cobrado", "endosado", "anulado"], depositado: ["cobrado", "rechazado"], rechazado: ["cartera"], cobrado: [], endosado: [], anulado: [] },
  emitido: { cartera: ["cobrado", "rechazado", "anulado"], rechazado: ["cartera"], cobrado: [], anulado: [] },
};

export const MONEDAS_COTIZACION = ["USD", "BRL", "ARS", "EUR"];

// Planilla de aportes IPS (sistema REI). VERIFICAR con el formato vigente que publica el IPS:
// columnas, anchos y códigos cambian; estos valores son sólo un punto de partida editable.
export const CAMPOS_IPS_REI = [
  { value: "numeroPatronal", label: "N° patronal" },
  { value: "ipsNumero", label: "N° de asegurado" },
  { value: "ci", label: "Cédula" },
  { value: "nombre", label: "Nombre y apellido" },
  { value: "periodoMMAAAA", label: "Periodo (MMAAAA)" },
  { value: "diasTrabajados", label: "Días trabajados" },
  { value: "imponible", label: "Salario imponible" },
  { value: "ipsObrero", label: "Aporte obrero" },
  { value: "ipsPatronal", label: "Aporte patronal" },
  { value: "aporteTotal", label: "Aporte total" },
  { value: "categoria", label: "Categoría / código de actividad" },
];
export const IPS_REI_DEFECTO = {
  verificado: false, // marca que alguien comparó el formato con la especificación vigente del IPS
  numeroPatronal: "",
  categoria: "",
  separador: ";",
  anchoFijo: false,
  encabezado: true,
  extension: "txt",
  nombreArchivo: "REI_{PATRONAL}_{MM}{AAAA}",
  columnas: [
    { campo: "numeroPatronal", ancho: 10 }, { campo: "ipsNumero", ancho: 10 }, { campo: "ci", ancho: 10 }, { campo: "nombre", ancho: 40 },
    { campo: "periodoMMAAAA", ancho: 6 }, { campo: "diasTrabajados", ancho: 2 }, { campo: "imponible", ancho: 12 },
    { campo: "ipsObrero", ancho: 12 }, { campo: "ipsPatronal", ancho: 12 }, { campo: "aporteTotal", ancho: 12 },
  ],
};
// ======================================================================================