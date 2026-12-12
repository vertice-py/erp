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
  try {
    await ac.mod.getToken(ac.inst, false);
  } catch (e) {
    throw Object.assign(new Error(MENSAJE_APP_CHECK), { codigo: "app-check", causa: e });
  }
  return ac.inst;
}

export function esErrorAppCheck(e) {
  return e?.codigo === "app-check" || /app-?check|appCheck|attestation|recaptcha/i.test(String(e?.message || e || ""));
}