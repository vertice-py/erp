// App Check (reCAPTCHA Enterprise / "Fraud Defense") para Firebase AI Logic.
// En la consola de Firebase, App Check está APLICADO sólo a AI Logic: Firestore y Authentication no lo
// exigen, así que si reCAPTCHA falla el sistema sigue funcionando y sólo la IA muestra un aviso claro.
// La clave de sitio es pública (va en el código) y hay una por ambiente (producción y sandbox).
//
// Desarrollo en la propia PC (localhost): se activa el modo depuración de App Check. La primera vez el SDK
// escribe en la consola del navegador un "App Check debug token"; hay que registrarlo en Firebase →
// App Check → Apps → (menú de la app web) → Administrar tokens de depuración. Sin eso la IA no responde en
// localhost, y es lo esperable.

const iniciados = new Map();

export const MENSAJE_APP_CHECK =
  "No se pudo verificar este sitio con App Check (reCAPTCHA), que Firebase exige para usar Gemini. Recargá la página; si sigue, revisá en la consola de Firebase → App Check que la app web tenga registrada la clave de reCAPTCHA Enterprise de este ambiente y que el dominio esté autorizado en la clave.";

/**
 * Inicia App Check en la instancia de Firebase que llama a AI Logic (una sola vez por instancia) y
 * comprueba que se pueda obtener un token. `sdkBase` debe ser la MISMA versión del SDK con que se creó `app`.
 */
export async function asegurarAppCheck(sdkBase, app, clave, { local = false } = {}) {
  if (!clave) throw Object.assign(new Error("Falta la clave de sitio de reCAPTCHA Enterprise (App Check) para este ambiente."), { codigo: "app-check" });
  let ac = iniciados.get(app.name);
  if (!ac) {
    const mod = await import(`${sdkBase}/firebase-app-check.js`);
    if (local) self.FIREBASE_APPCHECK_DEBUG_TOKEN = self.FIREBASE_APPCHECK_DEBUG_TOKEN || true;
    const inst = mod.initializeAppCheck(app, { provider: new mod.ReCaptchaEnterpriseProvider(clave), isTokenAutoRefreshEnabled: true });
    ac = { mod, inst };
    iniciados.set(app.name, ac);
  }
  // reCAPTCHA a veces todavía no terminó de cargar en el primer intento: se reintenta una vez antes de avisar.
  let ultimo = null;
  for (let intento = 0; intento < 2; intento++) {
    try {
      await ac.mod.getToken(ac.inst, intento > 0);
      return ac.inst;
    } catch (e) {
      ultimo = e;
      if (/throttled/i.test(String(e?.code || e?.message))) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  const detalle = String(ultimo?.code || ultimo?.name || "").replace(/^appCheck\//, "");
  console.warn("[App Check] no se obtuvo el token:", ultimo);
  throw Object.assign(new Error(explicarFalloAppCheck(ultimo)), { codigo: "app-check", causa: ultimo, detalle });
}

/** Mensaje claro según la causa técnica (se muestra también el código para soporte). */
export function explicarFalloAppCheck(e) {
  const t = `${e?.code || ""} ${e?.message || ""}`;
  const cod = String(e?.code || e?.name || "error").replace(/^appCheck\//, "");
  if (/throttled/i.test(t)) return `Gemini quedó en pausa por intentos fallidos de verificación (App Check). Esperá unos minutos y recargá la página. (código: ${cod})`;
  if (/recaptcha-error|recaptcha|grecaptcha|Failed to fetch|NetworkError|load/i.test(t) && !/40[13]/.test(t)) return `El navegador no pudo cargar la verificación de Google (reCAPTCHA) que exige Gemini. Suele pasar con bloqueadores de anuncios, la protección de rastreo estricta o una red que bloquea google.com. Desactivá el bloqueador para este sitio o probá en Chrome/Edge, y recargá. (código: ${cod})`;
  if (/40[13]|fetch-status-error|attestation/i.test(t)) return `Firebase rechazó la verificación de este sitio (App Check). Revisá en la consola de Firebase → App Check que la app web tenga la clave de reCAPTCHA Enterprise de este ambiente y que el dominio vertice-py.github.io esté autorizado en la clave. (código: ${cod})`;
  return `${MENSAJE_APP_CHECK} (código: ${cod})`;
}

export function esErrorAppCheck(e) {
  return e?.codigo === "app-check" || /app-?check|appCheck|attestation|recaptcha/i.test(String(e?.message || e || ""));
}