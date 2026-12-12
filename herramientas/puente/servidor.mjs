// Puente local de Vértice (ERP, Contable y Alquiler): SIFEN y conectores.
// Recibe pedidos de la app web y habla con los servicios de la DNIT (SIFEN) usando el certificado
// digital de cada empresa. El certificado (.p12), su clave y el CSC quedan SOLO en esta máquina.
//
//   npm install
//   copy config.ejemplo.json config.json   (y completalo)
//   npm start
//
// Librerías: facturacionelectronicapy-* (TIPS S.A., MIT) para generar, firmar, agregar el QR y enviar.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// Las librerías de SIFEN se cargan sólo cuando hacen falta: el proxy funciona aunque no estén instaladas.
let xmlgen, xmlsign, qrgen, setApi;
async function sifen() {
  if (setApi) return;
  try {
    [xmlgen, xmlsign, qrgen, setApi] = (await Promise.all([
      import("facturacionelectronicapy-xmlgen"), import("facturacionelectronicapy-xmlsign"),
      import("facturacionelectronicapy-qrgen"), import("facturacionelectronicapy-setapi"),
    ])).map((m) => m.default || m);
  } catch {
    throw new Error("Faltan las librerías de SIFEN: ejecutá «npm install» en la carpeta del puente.");
  }
}

const dir = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8"));
const PUERTO = Number(process.env.PORT || cfg.puerto || 8787);
const ORIGENES = cfg.origenesPermitidos || ["https://vertice-py.github.io", "http://localhost:5500", "http://localhost:5517"];
let secuencia = Date.now() % 1e9;

async function sifenDisponible() {
  try { await sifen(); return true; } catch { return false; }
}

function empresaPorRuc(ruc) {
  const e = (cfg.empresas || []).find((x) => String(x.ruc) === String(ruc));
  if (!e) throw new Error(`No hay certificado configurado para el RUC ${ruc} en config.json.`);
  if (!fs.existsSync(e.certificado)) throw new Error(`No se encuentra el certificado ${e.certificado}.`);
  return e;
}

const ambienteDe = (a) => (a === "prod" ? "prod" : "test");

// Extrae el texto de la primera etiqueta (con o sin prefijo de namespace).
function tag(xml, nombre) {
  const m = String(xml).match(new RegExp(`<(?:\\w+:)?${nombre}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${nombre}>`));
  return m ? m[1].trim() : "";
}

function desescapar(x) {
  return String(x).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

async function consultarCDC({ cdc, ambiente, empresaRuc }) {
  await sifen();
  const e = empresaPorRuc(empresaRuc);
  const resp = await setApi.consulta(++secuencia, cdc, ambienteDe(ambiente), e.certificado, e.clave);
  const contenido = tag(resp, "xContenDE");
  const xml = contenido ? (contenido.startsWith("&lt;") ? desescapar(contenido) : contenido) : "";
  return { ok: true, estado: tag(resp, "dMsgRes") || tag(resp, "dCodRes"), codigo: tag(resp, "dCodRes"), xml, respuesta: resp };
}

async function consultarRUC({ ruc, ambiente, empresaRuc }) {
  await sifen();
  const e = empresaPorRuc(empresaRuc);
  const resp = await setApi.consultaRuc(++secuencia, String(ruc).split("-")[0], ambienteDe(ambiente), e.certificado, e.clave);
  return { ok: true, codigo: tag(resp, "dCodRes"), mensaje: tag(resp, "dMsgRes"), razonSocial: tag(resp, "dRazCons"), estado: tag(resp, "dDesEstCons"), facturadorElectronico: tag(resp, "dRUCFactElec") === "S", respuesta: resp };
}

async function emitir({ documento, ambiente, empresaRuc }) {
  await sifen();
  const e = empresaPorRuc(empresaRuc);
  const env = ambienteDe(ambiente);
  const xml = await xmlgen.generateXMLDE(documento.params, documento.data, {});
  const firmado = await xmlsign.signXML(xml, e.certificado, e.clave);
  const conQR = await qrgen.generateQR(firmado, e.idCSC, e.csc, env);
  const cdc = (conQR.match(/<DE[^>]*Id="(\d{44})"/) || [])[1] || "";
  const resp = await setApi.recibe(++secuencia, conQR, env, e.certificado, e.clave);
  const estado = tag(resp, "dEstRes") || tag(resp, "dMsgRes");
  if (cfg.guardarXML !== false) {
    const carpeta = path.join(dir, "emitidos", String(empresaRuc));
    fs.mkdirSync(carpeta, { recursive: true });
    fs.writeFileSync(path.join(carpeta, `${cdc || Date.now()}.xml`), conQR);
  }
  return { ok: true, cdc, estado, codigo: tag(resp, "dCodRes"), mensaje: tag(resp, "dMsgRes"), qr: tag(conQR, "dCarQR"), respuesta: resp };
}

// Reenvía un pedido HTTP a un host de la lista blanca (proxyPermitidos) y le agrega las cabeceras
// secretas configuradas para ese host (proxySecretos). Así las claves de bancos u otros servicios
// quedan sólo en esta PC y la app llega a servicios que no aceptan llamadas desde el navegador (CORS).
async function proxy({ url, metodo = "POST", cabeceras = {}, cuerpo }) {
  let destino;
  try {
    destino = new URL(url);
  } catch {
    throw new Error("URL inválida.");
  }
  const permitidos = cfg.proxyPermitidos || [];
  const local = ["localhost", "127.0.0.1"].includes(destino.hostname); // sólo para pruebas en la misma PC
  if ((destino.protocol !== "https:" && !(local && destino.protocol === "http:")) || !permitidos.includes(destino.host)) throw new Error(`El host ${destino.host} no está en proxyPermitidos de config.json (y debe ser https).`);
  const metodoOk = ["GET", "POST", "PUT", "PATCH"].includes(String(metodo).toUpperCase()) ? String(metodo).toUpperCase() : "POST";
  const limpias = Object.fromEntries(Object.entries(cabeceras || {}).filter(([k]) => !/^(host|cookie|authorization)$/i.test(k)));
  const secretas = (cfg.proxySecretos || {})[destino.host] || {};
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), 20000);
  try {
    const r = await fetch(destino, { method: metodoOk, headers: { "Content-Type": "application/json", ...limpias, ...secretas }, body: metodoOk === "GET" ? undefined : cuerpo, signal: control.signal, redirect: "error" });
    const texto = await r.text();
    return { ok: r.ok, estado: r.status, cuerpo: texto.slice(0, 20000) };
  } finally {
    clearTimeout(reloj);
  }
}

async function cancelar({ cdc, motivo, ambiente, empresaRuc }) {
  await sifen();
  const e = empresaPorRuc(empresaRuc);
  const env = ambienteDe(ambiente);
  const id = ++secuencia;
  const xml = await xmlgen.generateXMLEventoCancelacion(id, {}, { cdc, motivo: motivo || "Anulación" });
  const firmado = typeof xmlsign.signXMLEvento === "function" ? await xmlsign.signXMLEvento(xml, e.certificado, e.clave) : await xmlsign.signXML(xml, e.certificado, e.clave);
  const resp = await setApi.evento(id, firmado, env, e.certificado, e.clave);
  return { ok: true, codigo: tag(resp, "dCodRes"), mensaje: tag(resp, "dMsgRes"), estado: tag(resp, "dEstRes"), respuesta: resp };
}

const RUTAS = {
  "GET /estado": async () => ({ ok: true, version: "2", ambiente: cfg.ambiente || "test", empresas: (cfg.empresas || []).map((e) => e.ruc), proxy: (cfg.proxyPermitidos || []).length, sifen: await sifenDisponible() }),
  "POST /consultar-cdc": consultarCDC,
  "POST /consultar-ruc": consultarRUC,
  "POST /emitir": emitir,
  "POST /cancelar": cancelar,
  "POST /proxy": proxy,
};

function responder(res, origen, codigo, cuerpo) {
  res.writeHead(codigo, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": origen,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    // Chrome pide este permiso para que una página https llegue a localhost (Private Network Access).
    "Access-Control-Allow-Private-Network": "true",
    Vary: "Origin",
  });
  res.end(JSON.stringify(cuerpo));
}

http
  .createServer(async (req, res) => {
    const origen = ORIGENES.includes(req.headers.origin) ? req.headers.origin : ORIGENES[0];
    if (req.method === "OPTIONS") return responder(res, origen, 204, {});
    if (req.headers.origin && !ORIGENES.includes(req.headers.origin)) return responder(res, origen, 403, { ok: false, error: "Origen no permitido. Agregalo en origenesPermitidos de config.json." });
    if (cfg.token && req.headers.authorization !== `Bearer ${cfg.token}`) return responder(res, origen, 401, { ok: false, error: "Token inválido." });
    const ruta = RUTAS[`${req.method} ${req.url.split("?")[0]}`];
    if (!ruta) return responder(res, origen, 404, { ok: false, error: "Ruta inexistente." });
    let cuerpo = "";
    for await (const parte of req) {
      cuerpo += parte;
      if (cuerpo.length > 5e6) return responder(res, origen, 413, { ok: false, error: "Pedido demasiado grande." });
    }
    try {
      const datos = cuerpo ? JSON.parse(cuerpo) : {};
      const r = await ruta(datos);
      console.log(new Date().toISOString(), req.method, req.url, datos.empresaRuc || "", r.codigo || r.estado || "ok");
      responder(res, origen, 200, r);
    } catch (e) {
      console.error(new Date().toISOString(), req.method, req.url, e);
      responder(res, origen, 500, { ok: false, error: e.message || String(e) });
    }
  })
  .listen(PUERTO, () => console.log(`Puente Vértice escuchando en http://localhost:${PUERTO} (ambiente por defecto: ${cfg.ambiente || "test"})`));
