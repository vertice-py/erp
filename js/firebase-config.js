// Conexión con Firebase. La configuración es fija (js/entorno.js): no se acepta ninguna guardada en el
// navegador, para que nadie pueda apuntar la pantalla de ingreso a otro proyecto.
import { firebaseConfig, configuracionValida } from "./entorno.js";

export { firebaseConfig, configuracionValida };

export const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/13.5.0";

// Claves que usaban versiones anteriores para guardar otra configuración o el modo: se borran.
const CLAVES_VIEJAS = ["p02:firebaseConfig"];

export function limpiarConfiguracionesViejas() {
  for (const k of CLAVES_VIEJAS) {
    try { localStorage.removeItem(k); } catch { /* sin almacenamiento */ }
  }
}

export function obtenerConfigFirebase() {
  return configuracionValida(firebaseConfig) ? firebaseConfig : null;
}

export async function iniciarFirebase(cfg, nombre) {
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${FIREBASE_SDK}/firebase-app.js`),
    import(`${FIREBASE_SDK}/firebase-auth.js`),
    import(`${FIREBASE_SDK}/firebase-firestore.js`),
  ]);
  const app = nombre ? appMod.initializeApp(cfg, nombre) : appMod.initializeApp(cfg);
  const auth = authMod.getAuth(app);
  let firestore;
  if (nombre) firestore = fsMod.getFirestore(app); // instancia secundaria (copias entre ambientes): sin caché local
  else {
    try {
      firestore = fsMod.initializeFirestore(app, {
        localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
      });
    } catch {
      firestore = fsMod.getFirestore(app);
    }
  }
  return { app, auth, firestore, authMod, fsMod, appMod };
}
