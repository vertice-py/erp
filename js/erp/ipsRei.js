// Planilla de aportes al IPS (sistema REI) a partir de una liquidación de sueldos confirmada.
// El formato (columnas, anchos, separador) es configurable: VERIFICAR con la especificación vigente
// que publica el IPS antes de presentar.
import { IPS_REI_DEFECTO } from "../config.js";

export const parametrosREI = (params = {}) => ({ ...IPS_REI_DEFECTO, ...(params.ipsRei || {}), columnas: (params.ipsRei?.columnas?.length ? params.ipsRei.columnas : IPS_REI_DEFECTO.columnas) });

const soloDigitos = (v) => String(v ?? "").replace(/\D/g, "");

export function filasREI(liq, fmt) {
  const [anio, mes] = String(liq.periodo || "").split("-");
  return (liq.lineas || [])
    .filter((l) => l.aportaIPS !== false)
    .map((l) => ({
      numeroPatronal: soloDigitos(fmt.numeroPatronal),
      ipsNumero: soloDigitos(l.ipsNumero),
      ci: soloDigitos(l.ci),
      nombre: String(l.nombre || "").toUpperCase(),
      periodoMMAAAA: `${mes || ""}${anio || ""}`,
      diasTrabajados: Number(l.diasTrabajados) || 0,
      imponible: Math.round(Number(l.imponible) || 0),
      ipsObrero: Math.round(Number(l.ipsObrero) || 0),
      ipsPatronal: Math.round(Number(l.ipsPatronal) || 0),
      aporteTotal: Math.round((Number(l.ipsObrero) || 0) + (Number(l.ipsPatronal) || 0)),
      categoria: fmt.categoria || "",
    }));
}

const esNumerico = (campo) => ["numeroPatronal", "ipsNumero", "ci", "diasTrabajados", "imponible", "ipsObrero", "ipsPatronal", "aporteTotal", "periodoMMAAAA"].includes(campo);

function celda(valor, col, fmt) {
  let v = String(valor ?? "");
  if (!fmt.anchoFijo) return v.replaceAll(fmt.separador || ";", " ");
  const ancho = Number(col.ancho) || v.length;
  if (v.length > ancho) v = v.slice(0, ancho);
  return esNumerico(col.campo) ? v.padStart(ancho, "0") : v.padEnd(ancho, " ");
}

export function textoREI(liq, fmt) {
  const filas = filasREI(liq, fmt);
  const sep = fmt.anchoFijo ? "" : fmt.separador || ";";
  const lineas = [];
  if (fmt.encabezado && !fmt.anchoFijo) lineas.push(fmt.columnas.map((c) => c.campo).join(sep));
  for (const f of filas) lineas.push(fmt.columnas.map((c) => celda(f[c.campo], c, fmt)).join(sep));
  return { texto: lineas.join("\r\n") + "\r\n", filas };
}

export function nombreArchivoREI(fmt, periodo) {
  const [anio, mes] = String(periodo || "").split("-");
  return `${String(fmt.nombreArchivo || "REI").replaceAll("{PATRONAL}", soloDigitos(fmt.numeroPatronal) || "SINPATRONAL").replaceAll("{MM}", mes || "").replaceAll("{AAAA}", anio || "")}.${fmt.extension || "txt"}`;
}

export function validarREI(liq, fmt) {
  const avisos = [];
  if (!soloDigitos(fmt.numeroPatronal)) avisos.push("Falta el número patronal (Configuración de la planilla).");
  if (!fmt.verificado) avisos.push("El formato no fue verificado contra la especificación vigente del IPS.");
  for (const l of liq.lineas || []) if (l.aportaIPS !== false && !soloDigitos(l.ipsNumero)) avisos.push(`${l.nombre}: falta el N° de asegurado.`);
  return avisos;
}
