"use strict";

const pdfMonths = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
  "septiembre", "octubre", "noviembre", "diciembre",
];
const pdfDatePattern = "(\\d{1,2} de (?:" + pdfMonths.join("|") + ") de \\d{4})";
const pdfFields = [
  {
    key: "rit",
    label: "RIT",
    pattern: /(?:\bRIT\s*:?\s*|Expediente ficticio\s*[·:]\s*)([A-Z]{1,3}\s*-\s*\d{1,8}\s*-\s*\d{4})\b/giu,
    value: ([, rit]) => rit.replace(/\s/g, "").toUpperCase(),
  },
  {
    key: "tribunal",
    label: "Tribunal",
    pattern: /\b(Juzgado de Familia de [\p{L}\p{M}\p{N} -]+?)(?=[.,;:]|\s+RIT\b|$)/giu,
    value: ([, tribunal]) => tribunal.length <= 120 ? tribunal : null,
  },
  {
    key: "monto",
    label: "Monto mensual solicitado",
    pattern: /\bpensi[oó]n de alimentos mensual de\s*\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?!\d|[.,]\d)/giu,
    value: ([, amount]) => {
      const pesos = Number(amount.replaceAll(".", ""));
      return Number.isSafeInteger(pesos) && pesos > 0 && pesos <= 99_999_999_999 ? String(pesos) : null;
    },
    display: (value) => amountFormat.format(Number(value)),
  },
  {
    key: "audiencia",
    label: "Audiencia preparatoria",
    pattern: new RegExp(
      "(?:se cita a las partes a audiencia preparatoria el |fecha de audiencia preparatoria\\s*:\\s*)" +
      pdfDatePattern + " a las ([01]?\\d|2[0-3]):([0-5]\\d)\\b", "giu",
    ),
    value: ([, date, hour, minute]) => {
      const iso = parsePdfDate(date);
      return iso && iso + "T" + hour.padStart(2, "0") + ":" + minute;
    },
    display: (value) => {
      const [day, time] = value.split("T");
      return displayPdfDate(day) + ", " + time;
    },
  },
  {
    key: "notificacion",
    label: "Fecha de notificación",
    pattern: new RegExp("\\bfecha de notificaci[oó]n\\s*:\\s*" + pdfDatePattern, "giu"),
    value: ([, date]) => parsePdfDate(date),
    display: displayPdfDate,
    missingEvidence: /\bno consta la fecha de notificaci[oó]n\b/iu,
  },
];
let pdfEnginePromise;

function parsePdfDate(value) {
  const [day, month, year] = value.toLowerCase().split(" de ");
  if (year < "1900" || year > "2099") return null;
  const monthNumber = pdfMonths.indexOf(month) + 1;
  const iso = [year, String(monthNumber).padStart(2, "0"), day.padStart(2, "0")].join("-");
  const date = new Date(iso + "T12:00:00Z");
  return date.getUTCDate() === Number(day) ? iso : null;
}

function displayPdfDate(iso) {
  return dateFormat.format(new Date(iso + "T12:00:00Z"));
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error("No se pudo cargar " + src));
    };
    document.head.append(script);
  });
}

function loadPdfEngine() {
  pdfEnginePromise ??= loadScript("vendor/pdfjs.js")
    .then(() => globalThis.pdfLocal)
    .catch((error) => {
      pdfEnginePromise = undefined;
      throw error;
    });
  return pdfEnginePromise;
}

function normalizePdfText(text) {
  return text.normalize("NFKC").replace(/\s+/g, " ").trim();
}

async function readPdfPage(page, ocr, onOcr, signal) {
  try {
    const { items } = await page.getTextContent();
    const digital = normalizePdfText(items
      .map((item) => (item.str ?? "") + (item.hasEOL ? "\n" : ""))
      .join(""));
    if (digital) return { text: digital, fromOcr: false };

    signal.throwIfAborted();
    onOcr();
    try {
      const text = normalizePdfText(await ocr.recognize(page));
      return { text, fromOcr: Boolean(text) };
    } catch {
      signal.throwIfAborted();
      return { text: "", fromOcr: false };
    }
  } finally {
    page.cleanup();
  }
}

async function readPdfFields(file, signal, onOcr) {
  const engine = await loadPdfEngine();
  signal.throwIfAborted();
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const loading = engine.getDocument({ data: new Uint8Array(bytes), useWasm: false, useWorkerFetch: false });
  const matches = pdfFields.map((field) => ({ field, values: new Map(), missingSource: undefined }));
  const ocr = createPdfOcr(signal);
  let pagesWithoutText = 0;
  let pagesWithOcr = 0;
  try {
    const pdf = await loading.promise;
    for (let number = 1; number <= pdf.numPages; number++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const { text, fromOcr } = await readPdfPage(page, ocr, () => onOcr(number, pdf.numPages), signal);
      if (!text) pagesWithoutText++;
      if (fromOcr) pagesWithOcr++;

      const source = { page: number, fromOcr };
      for (const result of matches) {
        for (const match of text.matchAll(result.field.pattern)) {
          const value = result.field.value(match);
          const previous = result.values.get(value);
          if (value && (!previous || (previous.fromOcr && !fromOcr))) result.values.set(value, source);
        }
        if (result.field.missingEvidence?.test(text)) result.missingSource ??= source;
      }
    }
    return { matches, pagesWithOcr, pagesWithoutText };
  } finally {
    await Promise.all([ocr.close(), loading.destroy()]);
  }
}

function pdfSourceLabel(source) {
  return "Pág. " + source.page + (source.fromOcr ? " (OCR)" : "");
}

function makePdfSourceLink(url, source) {
  const link = document.createElement("a");
  link.className = "source-link";
  link.textContent = pdfSourceLabel(source);
  link.href = url + "#page=" + source.page;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

function renderPdfField({ field, values, missingSource }, attachment, addConfirmation) {
  const row = document.createElement("div");
  const label = document.createElement("dt");
  const answer = document.createElement("dd");
  label.textContent = field.label;
  if (values.size === 1) {
    const [[value, source]] = values;
    answer.textContent = field.display ? field.display(value) : value;
    answer.append(makePdfSourceLink(attachment.url, source));
    answer.append(addConfirmation({
      field,
      value,
      source: { ...source, id: attachment.id, name: attachment.file.name },
    }));
  } else {
    answer.textContent = values.size > 1 ? "Por confirmar. Hay valores distintos." : "Pendiente de confirmar";
    if (!values.size && missingSource) answer.append(makePdfSourceLink(attachment.url, missingSource));
  }
  row.append(label, answer);
  return row;
}

function setupPdfExtraction(showReview, confirm, isConfirmed, currentValue) {
  const button = document.querySelector("#extract-pdf");
  const panel = document.querySelector("#pdf-proposals");
  const status = document.querySelector("#pdf-extraction-status");
  const list = document.querySelector("#pdf-extraction-results");
  const confirmationUpdates = [];
  let attachment;
  let controller;

  function refreshConfirmations() {
    for (const update of confirmationUpdates) update();
  }

  function addConfirmation(proposal) {
    const { field, value } = proposal;
    const action = document.createElement("button");
    const current = document.createElement("small");
    action.type = "button";
    action.className = "button compact pdf-confirm";
    current.className = "pdf-current-value";
    const update = () => {
      const confirmed = isConfirmed(proposal);
      action.textContent = confirmed ? "Confirmado" : "Confirmar";
      action.setAttribute("aria-label", confirmed ? field.label + " confirmado" : "Confirmar " + field.label);
      action.setAttribute("aria-disabled", confirmed);
      const oldValue = currentValue(field.key);
      current.hidden = !oldValue || oldValue === value;
      current.textContent = current.hidden ? "" : "En la ficha figura " +
        (field.display ? field.display(oldValue) : oldValue) + ".";
    };
    action.addEventListener("click", () => {
      if (attachment?.id === proposal.source.id && !isConfirmed(proposal)) confirm(proposal);
    });
    confirmationUpdates.push(update);
    update();
    const controls = document.createDocumentFragment();
    controls.append(action, current);
    return controls;
  }

  button.addEventListener("click", async () => {
    if (!attachment || controller) return;
    const currentAttachment = attachment;
    controller = new AbortController();
    const { signal } = controller;
    button.disabled = true;
    panel.hidden = false;
    list.replaceChildren();
    confirmationUpdates.length = 0;
    status.textContent = "Leyendo el texto del PDF…";
    showReview();
    try {
      const { matches, pagesWithOcr, pagesWithoutText } = await readPdfFields(currentAttachment.file, signal, (page, total) => {
        status.textContent = "Aplicando OCR a la página " + page + " de " + total + "…";
      });
      signal.throwIfAborted();
      list.replaceChildren(...matches.map((match) => renderPdfField(match, currentAttachment, addConfirmation)));
      status.textContent = "Propuestas para revisar en el PDF adjunto.";
      if (pagesWithOcr === 1) status.textContent += " Se leyó una página con OCR.";
      if (pagesWithOcr > 1) status.textContent += " Se leyeron " + pagesWithOcr + " páginas con OCR.";
      if (pagesWithoutText === 1) status.textContent += " Queda una página por revisar porque no se obtuvo texto.";
      if (pagesWithoutText > 1) status.textContent += " Quedan " + pagesWithoutText + " páginas por revisar porque no se obtuvo texto.";
    } catch (error) {
      if (!signal.aborted) {
        status.textContent = error?.name === "PasswordException"
          ? "El PDF pide una contraseña. Ábrelo desde Expediente para consultarlo."
          : "No se pudo leer el texto. Vuelve a intentarlo desde Expediente o abre el PDF para revisarlo.";
      }
    } finally {
      if (!signal.aborted) {
        controller = undefined;
        button.disabled = false;
      }
    }
  });

  function changeAttachment(record) {
    controller?.abort();
    controller = undefined;
    attachment = record;
    button.disabled = !record;
    panel.hidden = true;
    list.replaceChildren();
    confirmationUpdates.length = 0;
    status.textContent = "";
  }

  return { changeAttachment, refreshConfirmations };
}
