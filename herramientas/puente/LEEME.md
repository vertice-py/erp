# Puente local de Vértice

Programa chico que corre en una PC de la empresa (o en un servidor propio con HTTPS). Guarda lo que el navegador **no debe ver** y hace las llamadas que el navegador no puede hacer:

- **SIFEN / e-Kuatia**: firma con el certificado `.p12` de la empresa y habla con la DNIT (consulta de CDC y RUC, emisión y cancelación).
- **Proxy para conectores**: reenvía webhooks y consultas (bancos, cotizaciones, otros sistemas) **sólo** a los hosts de `proxyPermitidos`, agregando las claves de `proxySecretos`. Las claves nunca pasan por el navegador ni por la base de datos.

Es el mismo puente para Vértice ERP, Vértice Contable y Vértice Alquiler.

## Instalación

1. Instalá [Node.js](https://nodejs.org) 18 o superior.
2. En esta carpeta: `npm install` (sólo hace falta para SIFEN; el proxy funciona sin instalar nada más).
3. Copiá `config.ejemplo.json` como `config.json` y completá:
   - `token`: una clave larga. Se carga en el sistema en **Plataforma → Integraciones → Puente en esta PC** (queda sólo en ese navegador).
   - `origenesPermitidos`: `https://vertice-py.github.io` (y `http://localhost:5519` para pruebas).
   - `empresas`: RUC sin DV, ruta del `.p12`, su clave, `idCSC` y `csc` (sólo si usás SIFEN).
   - `proxyPermitidos`: hosts a los que el sistema puede llamar (ej. `api.mibanco.com.py`).
   - `proxySecretos`: por host, las cabeceras secretas que agrega el puente (ej. `{"Authorization": "Bearer …"}`).
4. `npm start`.
5. En el sistema: **Plataforma → Integraciones → Puente en esta PC** → dirección `http://localhost:8787`, el token → **Probar**.

## Importante

- `config.json` **nunca** se sube a GitHub (está en `.gitignore`): tiene certificados y claves.
- Empezá SIFEN en ambiente `test`; pasá a `prod` cuando la DNIT te habilite.
- Desde otra PC, publicá el puente con HTTPS: el navegador no deja que una página `https://` llame a un `http://` que no sea `localhost`.