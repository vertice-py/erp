// Panel lateral del asistente (Gemini vía Firebase AI Logic): cruzar ideas, leer un comprobante
// (foto o PDF) y devolver sus datos, o redactar textos. No guarda la conversación en la base.
import { icon, toast } from "../ui.js";
import { esc } from "../utils.js";
import { modeloGemini, explicarErrorGemini, archivoAParte } from "./integraciones.js";

const PROMPT_COMPROBANTE = `Leé este comprobante paraguayo (factura, nota de crédito o recibo) y devolvé SOLO un JSON con:
{"tipo":"factura|notaCredito|recibo|otro","numero":"001-001-0000000","timbrado":"","fecha":"AAAA-MM-DD","condicion":"contado|credito",
"ruc":"","razonSocial":"","moneda":"PYG|USD","gravado10":0,"iva10":0,"gravado5":0,"iva5":0,"exento":0,"total":0,"cdc":"","lineas":[{"descripcion":"","cantidad":0,"precio":0,"tasa":10}],"dudas":""}
Montos sin separadores de miles. Si un dato no se lee, dejalo vacío y explicalo en "dudas".`;

function textoAHtml(t) {
  // Markdown mínimo y seguro: escapa todo y sólo interpreta **negrita**, `código` y saltos de línea.
  return esc(t).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\n/g, "<br>");
}

export function abrirAsistente(ctx) {
  const previo = document.querySelector(".asistente");
  if (previo) {
    previo.remove();
    return;
  }
  const panel = document.createElement("aside");
  panel.className = "asistente";
  panel.setAttribute("aria-label", "Asistente");
  panel.innerHTML = `
    <header class="asistente-cabecera">${icon("sparkles")}<strong>Asistente</strong><span class="ayuda">Gemini</span>
      <button class="btn-icon" data-cerrar title="Cerrar">${icon("x")}</button></header>
    <div class="asistente-mensajes" aria-live="polite">
      <div class="asistente-msg sistema">Preguntá lo que necesites, pedí una segunda opinión sobre un proceso o adjuntá la foto o el PDF de un comprobante para extraer sus datos. No compartas contraseñas ni datos que no quieras enviar a Google.</div>
    </div>
    <form class="asistente-entrada">
      <label class="btn-icon" title="Adjuntar foto o PDF">${icon("upload")}<input type="file" accept="image/*,application/pdf" hidden data-archivo></label>
      <textarea rows="2" placeholder="Escribí tu consulta…" aria-label="Consulta"></textarea>
      <button class="btn btn-primario btn-chico" type="submit">${icon("send")}</button>
    </form>
    <div class="asistente-adjunto" hidden></div>`;
  document.body.appendChild(panel);
  const lista = panel.querySelector(".asistente-mensajes");
  const area = panel.querySelector("textarea");
  const etiquetaAdj = panel.querySelector(".asistente-adjunto");
  let adjunto = null;
  let chat = null;
  const agregar = (clase, html) => {
    const d = document.createElement("div");
    d.className = `asistente-msg ${clase}`;
    d.innerHTML = html;
    lista.appendChild(d);
    lista.scrollTop = lista.scrollHeight;
    return d;
  };
  panel.querySelector("[data-cerrar]").addEventListener("click", () => panel.remove());
  panel.querySelector("[data-archivo]").addEventListener("change", (e) => {
    adjunto = e.target.files[0] || null;
    etiquetaAdj.hidden = !adjunto;
    etiquetaAdj.innerHTML = adjunto ? `${icon("file")}<span>${esc(adjunto.name)}</span><button type="button" class="btn btn-fantasma btn-chico" data-leer>Leer comprobante</button><button type="button" class="btn-icon" data-quitar title="Quitar">${icon("x")}</button>` : "";
    etiquetaAdj.querySelector("[data-quitar]")?.addEventListener("click", () => { adjunto = null; etiquetaAdj.hidden = true; e.target.value = ""; });
    etiquetaAdj.querySelector("[data-leer]")?.addEventListener("click", () => enviar(PROMPT_COMPROBANTE, true));
  });
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      panel.querySelector("form").requestSubmit();
    }
  });
  panel.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const t = area.value.trim();
    if (!t && !adjunto) return;
    enviar(t || "Describí este archivo.", false);
  });

  async function enviar(texto, esComprobante) {
    agregar("usuario", textoAHtml(esComprobante ? "Leer el comprobante adjunto" : texto) + (adjunto ? `<small>${icon("file")} ${esc(adjunto.name)}</small>` : ""));
    area.value = "";
    const espera = agregar("modelo", `<span class="spinner"></span>`);
    try {
      const modelo = await modeloGemini(ctx);
      const partes = [{ text: texto }];
      if (adjunto) partes.push(await archivoAParte(adjunto));
      let respuesta;
      if (adjunto || esComprobante) {
        const r = await modelo.generateContent(partes);
        respuesta = r.response.text();
      } else {
        chat ||= modelo.startChat({ history: [] });
        const r = await chat.sendMessage(texto);
        respuesta = r.response.text();
      }
      if (esComprobante) {
        const json = (respuesta.match(/\{[\s\S]*\}/) || [""])[0];
        let datos = null;
        try { datos = JSON.parse(json); } catch { /* respuesta no JSON */ }
        espera.innerHTML = datos
          ? `<p>Datos leídos (revisalos antes de usarlos):</p><pre class="asistente-json">${esc(JSON.stringify(datos, null, 2))}</pre><button class="btn btn-secundario btn-chico" data-copiar>${icon("copy")}<span>Copiar</span></button>`
          : textoAHtml(respuesta);
        espera.querySelector("[data-copiar]")?.addEventListener("click", () => navigator.clipboard.writeText(JSON.stringify(datos, null, 2)).then(() => toast("Copiado.")));
      } else espera.innerHTML = textoAHtml(respuesta);
    } catch (e) {
      espera.className = "asistente-msg error";
      espera.innerHTML = `${icon("alert")} ${esc(explicarErrorGemini(e))}`;
    } finally {
      adjunto = null;
      etiquetaAdj.hidden = true;
      panel.querySelector("[data-archivo]").value = "";
    }
  }
  area.focus();
}
