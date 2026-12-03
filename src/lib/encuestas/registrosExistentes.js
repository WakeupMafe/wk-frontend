import { apiUrl } from "../api/baseUrl";
import { limpiarDocumentoPaciente } from "./documentoPaciente";
import { alertConfirm } from "../alerts/appAlert";

/**
 * Fecha legible para listados de encuestas existentes (tablet/móvil).
 * @param {unknown} iso
 * @returns {string}
 */
export function formatFechaRegistro(iso) {
  if (iso == null || iso === "") return "sin fecha";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("es-CO", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

/**
 * Línea tipo: "1. Logros 1 — 05/10/2026, 9:15 a. m. · Sede"
 * Preferir tipo_label/numero del API; fallback a etiqueta.
 * @param {Record<string, unknown>} r
 * @returns {string}
 */
export function lineaRegistroExistente(r) {
  if (!r || typeof r !== "object") return "";
  const fecha = formatFechaRegistro(r.created_at);
  const sede = r.sede ? ` · ${String(r.sede).trim()}` : "";
  const tipoLabel =
    r.tipo === "logros1" || r.tipo === "logros2" || r.tipo === "logros3"
      ? nombreLogrosDeRegistro(r)
      : String(r.tipo_label || "").trim() || "Encuesta";
  const codigo = codigoDeRegistro(r);
  const codigoTxt = codigo ? ` (${codigo})` : "";
  const numero =
    r.numero != null && Number.isFinite(Number(r.numero))
      ? Number(r.numero)
      : null;
  if (numero != null) {
    return `${numero}. ${tipoLabel}${codigoTxt} — ${fecha}${sede}`;
  }
  const etiqueta = String(r.etiqueta || "").trim();
  if (etiqueta) return `${etiqueta} — ${fecha}${sede}`;
  return `${tipoLabel}${codigoTxt} — ${fecha}${sede}`;
}

/**
 * @param {unknown} registros
 * @returns {string[]}
 */
export function lineasRegistrosExistentes(registros) {
  if (!Array.isArray(registros)) return [];
  return registros.map(lineaRegistroExistente).filter(Boolean);
}

/**
 * Texto plano para SweetAlert `text` (sin HTML).
 * @param {unknown} registros
 * @param {{ intro?: string }} [opts]
 */
export function buildRegistrosExistentesText(registros, opts = {}) {
  const lines = lineasRegistrosExistentes(registros);
  if (!lines.length) return "";
  const intro =
    opts.intro || "Para este documento ya hay encuestas registradas:";
  return `${intro}\n\n${lines.join("\n")}`;
}

/**
 * HTML seguro (texto escapado) para SweetAlert `html`.
 * @param {unknown} registros
 * @param {{ intro?: string, footnote?: string }} [opts]
 */
export function buildRegistrosExistentesHtml(registros, opts = {}) {
  const lines = lineasRegistrosExistentes(registros);
  if (!lines.length) return "";

  const escape = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const intro =
    opts.intro || "Para este documento ya hay encuestas registradas:";
  const items = lines
    .map(
      (line) =>
        `<li style="margin:0.2rem 0;text-align:left;line-height:1.45">${escape(line)}</li>`,
    )
    .join("");
  const footnote = opts.footnote
    ? `<p style="margin:0.85rem 0 0;text-align:left;font-size:0.92em;opacity:0.92">${escape(opts.footnote)}</p>`
    : "";

  return (
    `<div style="text-align:left">` +
    `<p style="margin:0 0 0.65rem">${escape(intro)}</p>` +
    `<ul style="margin:0;padding-left:0;list-style:none">${items}</ul>` +
    footnote +
    `</div>`
  );
}

/**
 * GET /verificacion/registros/:documento — L1 + L2 + L3.
 * Acepta cédula (dígitos) o pasaporte/registro civil (alfanumérico).
 * @param {string|number} documento
 * @param {string|null|undefined} [tipoDocumento]
 */
export async function fetchRegistrosPorDocumento(documento, tipoDocumento) {
  const docLimpio = limpiarDocumentoPaciente(documento, tipoDocumento);
  if (!docLimpio) {
    return {
      ok: false,
      status: 0,
      documento: "",
      registros: [],
      resumen: [],
      conteo: { logros1: 0, logros2: 0, logros3: 0 },
      total: 0,
      detail: "Documento inválido",
    };
  }

  try {
    const res = await fetch(
      apiUrl(`/verificacion/registros/${encodeURIComponent(docLimpio)}`),
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail =
        typeof json?.detail === "string"
          ? json.detail
          : "No se pudieron consultar los registros del documento.";
      return {
        ok: false,
        status: res.status,
        documento: docLimpio,
        registros: [],
        resumen: [],
        conteo: { logros1: 0, logros2: 0, logros3: 0 },
        total: 0,
        detail,
      };
    }

    const registros = Array.isArray(json?.registros) ? json.registros : [];
    const resumen = Array.isArray(json?.resumen)
      ? json.resumen
      : registros.map((r) => r?.etiqueta).filter(Boolean);
    const conteo = {
      logros1: Number(json?.conteo?.logros1) || 0,
      logros2: Number(json?.conteo?.logros2) || 0,
      logros3: Number(json?.conteo?.logros3) || 0,
    };

    return {
      ok: true,
      status: res.status,
      documento: String(json?.documento || docLimpio),
      registros,
      resumen,
      conteo,
      total: Number(json?.total_registros) || registros.length,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      documento: docLimpio,
      registros: [],
      resumen: [],
      conteo: { logros1: 0, logros2: 0, logros3: 0 },
      total: 0,
      detail: "No fue posible conectar con el servidor.",
    };
  }
}

/** Código tipo "123-L2-02" de un registro Logros 2 (vacío si no tiene). */
export function codigoDeRegistro(r) {
  if (!r || typeof r !== "object") return "";
  return String(r?.data?.codigo_seguimiento || "").trim();
}

/**
 * Número del nombre "Logros N": L1 = 1; L2-NN = NN + 1
 * (L2-01 → Logros 2, L2-02 → Logros 3, L2-03 → Logros 4).
 */
export function numeroLogrosDeRegistro(r) {
  if (!r || typeof r !== "object") return null;
  if (r.tipo === "logros1") return 1;
  if (r.tipo === "logros3") return 3;
  if (r.tipo === "logros2") {
    const m = /-L2-(\d+)$/i.exec(codigoDeRegistro(r));
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0) return n + 1;
    }
    return 2;
  }
  return null;
}

export function nombreLogrosDeRegistro(r) {
  const n = numeroLogrosDeRegistro(r);
  if (n != null) return `Logros ${n}`;
  return String(r?.tipo_label || "").trim() || "Encuesta";
}

/**
 * Registros que disparan el aviso según el formulario:
 * - logros1: Logros 1 existentes
 * - logros2: la Logros 2 base (L2-01 o legado)
 * - logros3: Logros 3 o más (L2-02, L2-03...)
 */
export function registrosRelevantesParaRepetir(registros, kind) {
  const regs = Array.isArray(registros) ? registros : [];
  if (kind === "logros1") return regs.filter((r) => r?.tipo === "logros1");
  if (kind === "logros2") {
    return regs.filter(
      (r) => r?.tipo === "logros2" && numeroLogrosDeRegistro(r) === 2,
    );
  }
  if (kind === "logros3") {
    return regs.filter(
      (r) => r?.tipo === "logros2" && (numeroLogrosDeRegistro(r) || 0) >= 3,
    );
  }
  return [];
}

function escaparHtmlAviso(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Si el paciente ya tiene encuestas del tipo, pregunta si desea realizar otra.
 * Devuelve null (no hay nada que avisar), true (Sí, continuar) o false (cancelar).
 * @param {unknown} registros
 * @param {"logros1"|"logros2"|"logros3"} kind
 */
export async function confirmarRepetirEncuesta(registros, kind) {
  const relevantes = registrosRelevantesParaRepetir(registros, kind);
  if (!relevantes.length) return null;

  const partes = relevantes.map((r) => {
    const nombre = nombreLogrosDeRegistro(r);
    const codigo = codigoDeRegistro(r);
    const detalle = codigo || formatFechaRegistro(r.created_at);
    return `${nombre} (${detalle})`;
  });
  const lista =
    partes.length > 1
      ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`
      : partes[0];
  const nombreForm =
    kind === "logros1" ? "Logros 1" : kind === "logros2" ? "Logros 2" : "Logros 3";

  const res = await alertConfirm({
    icon: "warning",
    title: "Encuesta ya registrada",
    html:
      `<div style="text-align:left">` +
      `<p style="margin:0 0 0.65rem">Este usuario ya tiene encuesta de ${escaparHtmlAviso(lista)}.</p>` +
      `<p style="margin:0">¿Desea realizar otra encuesta de ${escaparHtmlAviso(nombreForm)}?</p>` +
      `</div>`,
    confirmButtonText: "Sí, continuar",
    cancelButtonText: "No, cancelar",
  });
  return res?.isConfirmed === true;
}
