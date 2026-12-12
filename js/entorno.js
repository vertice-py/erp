// Ambiente en el que corre el sistema. Producción y Sandbox comparten el MISMO código (la
// rama "sandbox" del repositorio se publica en /sandbox/) y se distinguen por la ruta:
//   https://vertice-py.github.io/erp/          → producción (Firebase proyect02-81ad1)
//   https://vertice-py.github.io/erp/sandbox/  → sandbox    (Firebase propio, datos de prueba)
// La configuración de Firebase sale SOLO de este archivo: no se puede cambiar desde la pantalla.

export const REPO = "erp";
export const ORG = "vertice-py";

export const FIREBASE_PRODUCCION = {
  apiKey: "AIzaSyCtABmAKTIKX8rWC_ye38zzJceRzhyoo9o",
  authDomain: "proyect02-81ad1.firebaseapp.com",
  projectId: "proyect02-81ad1",
  storageBucket: "proyect02-81ad1.firebasestorage.app",
  messagingSenderId: "198525586017",
  appId: "1:198525586017:web:d9e53baf9b33729689b820",
};

// Proyecto Firebase del sandbox.
export const FIREBASE_SANDBOX = {
  apiKey: "AIzaSyDgT2zBDOr2I089NSRy_1ij410oKl5uGG0",
  authDomain: "vertice-erp-sb.firebaseapp.com",
  projectId: "vertice-erp-sb",
  storageBucket: "vertice-erp-sb.firebasestorage.app",
  messagingSenderId: "197079970065",
  appId: "1:197079970065:web:a2b9736e8fc7f2408f1cb0",
};

// Hosts donde se permite el modo local (datos en el navegador): sólo la PC del desarrollador.
export function esHostLocal(host = globalThis.location?.hostname || "") {
  const h = String(host).toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1" || h.endsWith(".localhost") || h.endsWith(".test");
}

export function detectarEntorno(ruta = globalThis.location?.pathname || "/") {
  return /\/sandbox(\/|$)/.test(ruta) ? "sandbox" : "produccion";
}

// Raíz del sitio de producción y del sandbox (para leer version.json de cada uno).
export function rutaBase(ruta = globalThis.location?.pathname || "/") {
  const sinArchivo = ruta.replace(/[^/]*$/, "");
  return sinArchivo.replace(/sandbox\/$/, "");
}

export const ENTORNO = detectarEntorno();
export const ES_SANDBOX = ENTORNO === "sandbox";
export const HOST_LOCAL = esHostLocal();

export function configuracionValida(cfg) {
  return Boolean(cfg && cfg.apiKey && cfg.projectId && cfg.appId && !String(cfg.apiKey).startsWith("TU_") && !String(cfg.appId).startsWith("TU_"));
}

export const firebaseConfig = ES_SANDBOX ? FIREBASE_SANDBOX : FIREBASE_PRODUCCION;

// Clave de sitio (pública) de reCAPTCHA Enterprise registrada en App Check de cada proyecto Firebase.
// App Check está aplicado a Firebase AI Logic (Gemini). Plataforma → Integraciones → Gemini puede
// reemplazarla; si el campo está vacío se usa ésta.
export const RECAPTCHA_ENTERPRISE = {
  produccion: "6Ld2DUYuAAAAAMvCrT_dSqOEi_4qPBZZsMNAhbWW", // proyect02-81ad1
  sandbox: "6Lf6CUYuAAAAAFGzgha1qeaqBb8PG5Zibbg5C7w4", // vertice-erp-sb
};
export const recaptchaEnterpriseKey = RECAPTCHA_ENTERPRISE[ENTORNO];

export const URLS = {
  produccion: `https://${ORG}.github.io/${REPO}/`,
  sandbox: `https://${ORG}.github.io/${REPO}/sandbox/`,
  repo: `https://github.com/${ORG}/${REPO}`,
  promover: `https://github.com/${ORG}/${REPO}/actions/workflows/promover.yml`,
  respaldos: `https://github.com/${ORG}/respaldos`,
  respaldosActions: `https://github.com/${ORG}/respaldos/actions`,
};
