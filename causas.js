"use strict";

const exampleCaseId = "ejemplo";
const exampleStorageKey = "gestion-juridica.familia.alimentos.v1";
const casePrefix = "gestion-juridica.familia.causa.";
const caseIdPattern = /^[a-f0-9]{32}$/;
const caseDefaults = { rit: "", tribunal: "", responsable: "", etapa: "" };

function readCase(id) {
  const isExample = id === exampleCaseId;
  if (!isExample && !caseIdPattern.test(id)) return null;
  const storageKey = isExample ? exampleStorageKey : casePrefix + id;
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    saved = null;
  }
  if (!isExample && !saved?.ficha) return null;

  return {
    id,
    isExample,
    storageKey,
    attachmentId: isExample ? expedienteFicticio.ficha.rit : id,
    calendarEventId: isExample ? expedienteFicticio.calendarEventId : id,
    ficha: { ...(isExample ? expedienteFicticio.ficha : caseDefaults), ...saved?.ficha },
    review: saved?.review,
    pdfSources: saved?.pdfSources,
  };
}

function caseUrl(id) {
  return "index.html?causa=" + encodeURIComponent(id);
}

function newRecordId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function listCaseIds() {
  const ids = [exampleCaseId];
  try {
    for (const key of Object.keys(localStorage)) {
      const id = key.startsWith(casePrefix) && key.slice(casePrefix.length);
      if (id && caseIdPattern.test(id)) ids.push(id);
    }
  } catch {
    // La causa de ejemplo sigue disponible cuando el navegador bloquea el almacenamiento.
  }
  return ids;
}

function renderCaseList() {
  const rows = [];
  const reminders = [];
  const today = deadlineToday();
  for (const record of listCaseIds().map(readCase).filter(Boolean)) {
    const row = document.createElement("tr");
    const reference = document.createElement("th");
    const open = document.createElement("a");
    reference.scope = "row";
    open.href = caseUrl(record.id);
    open.textContent = record.ficha.rit;
    open.setAttribute("aria-label", "Abrir causa " + record.ficha.rit + " en " + record.ficha.tribunal);
    reference.append(open);
    if (record.isExample) {
      const example = document.createElement("small");
      example.textContent = "Ejemplo";
      reference.append(example);
    }
    const deadlines = readDeadlines(record.storageKey);
    const deadlinesUrl = open.href + "&vista=plazos";
    const deadlineLink = caseDeadlineLink(deadlines, deadlinesUrl, record.ficha.rit, today);
    if (deadlineLink) reference.append(deadlineLink);
    for (const deadline of deadlines) {
      const daysLeft = activeReminder(deadline, today);
      if (daysLeft !== null) reminders.push({ deadline, daysLeft, url: deadlinesUrl, rit: record.ficha.rit });
    }
    row.append(reference);
    for (const value of [record.ficha.tribunal, record.ficha.responsable]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    rows.push(row);
  }
  document.querySelector("#case-list-rows").replaceChildren(...rows);
  renderCaseReminders(reminders);
}

function setupNewCase() {
  const dialog = document.querySelector("#new-case-dialog");
  const form = document.querySelector("#new-case-form");
  const status = document.querySelector("#new-case-status");
  const submit = form.querySelector('[type="submit"]');
  document.querySelector("#new-case").addEventListener("click", () => {
    form.reset();
    status.textContent = "";
    submit.disabled = false;
    for (const input of form.querySelectorAll("input")) input.setCustomValidity("");
    dialog.showModal();
  });
  document.querySelector("#cancel-new-case").addEventListener("click", () => dialog.close());
  form.addEventListener("input", (event) => event.target.setCustomValidity(""));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const ficha = { ...caseDefaults };
    for (const [name, value] of new FormData(form)) {
      ficha[name] = value.trim();
      if (!ficha[name]) {
        const input = form.elements.namedItem(name);
        input.setCustomValidity("Escribe un valor para este campo.");
        input.reportValidity();
        return;
      }
    }
    ficha.rit = ficha.rit.toUpperCase();
    const id = newRecordId();
    try {
      localStorage.setItem(casePrefix + id, JSON.stringify({ ficha }));
    } catch {
      status.textContent = "El navegador no pudo guardar la causa. Revisa el almacenamiento e inténtalo de nuevo.";
      return;
    }
    submit.disabled = true;
    dialog.close();
    location.assign(caseUrl(id));
  });
}

const requestedCaseId = new URLSearchParams(location.search).get("causa");
const activeCase = requestedCaseId && readCase(requestedCaseId);
if (activeCase) {
  document.querySelector("#breadcrumb-divider").hidden = false;
  document.querySelector("#breadcrumb-current").textContent = "Ficha de causa";
  document.querySelector("#rail-active-case").hidden = false;
  document.querySelector("#case-list").hidden = true;
  for (const item of document.querySelectorAll("[data-example]")) item.hidden = !activeCase.isExample;
  for (const item of document.querySelectorAll("[data-new-case]")) item.hidden = activeCase.isExample;
  document.querySelector(".case-meta").classList.toggle("single-case-meta", !activeCase.isExample);
  loadScript("ficha.js").then(() => {
    document.querySelector("#case-detail").hidden = false;
    const deadline = document.getElementById(location.hash.slice(1));
    if (deadline?.matches(".deadline-row") && !deadline.closest("#plazos").hidden) deadline.focus();
  }).catch(() => {
    document.querySelector("#route-status").textContent = "No se pudo abrir la ficha. Recarga la página e inténtalo de nuevo.";
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) location.reload();
  });
} else {
  document.querySelector("#cases-link").setAttribute("aria-current", "page");
  if (requestedCaseId) {
    document.querySelector("#route-status").textContent = "La causa solicitada no está guardada en este navegador.";
  }
  renderCaseList();
  setupNewCase();
  watchDeadlineDay(renderCaseList);
  window.addEventListener("storage", (event) => {
    if (!event.key || event.key.startsWith(casePrefix) || event.key.startsWith(exampleStorageKey)) renderCaseList();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) renderCaseList();
  });
}
