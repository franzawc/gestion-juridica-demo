"use strict";

const { storageKey, isExample } = activeCase;
const fixture = expedienteFicticio;
const ficha = activeCase.ficha;
const review = Object.fromEntries(fixture.campos.map((field) => [
  field.clave,
  activeCase.review?.[field.clave] ?? { valor: isExample ? field.valor : "", confirmado: false },
]));
const pdfSources = { ...activeCase.pdfSources };
const dateFormat = new Intl.DateTimeFormat("es-CL", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const shortMonth = new Intl.DateTimeFormat("es-CL", { month: "short", timeZone: "UTC" });
const amountFormat = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP" });
const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const caseForm = document.querySelector("#case-form");
const caseDialog = document.querySelector("#case-dialog");
const pageList = document.querySelector("#page-list");
const previousPage = document.querySelector("#previous-page");
const nextPage = document.querySelector("#next-page");
const reviewFields = document.querySelector("#review-fields");
const feedback = document.querySelector("#feedback");
let activePage = 1;
let currentPdf;

function saveState(message) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ficha, review, pdfSources }));
    feedback.textContent = message;
  } catch {
    feedback.textContent = "Este navegador no pudo guardar el cambio. Puedes consultarlo hasta que recargues la ficha.";
  }
}

function renderCase() {
  document.title = ficha.rit + " · Gestión jurídica";
  for (const item of document.querySelectorAll("[data-case]")) {
    item.textContent = ficha[item.dataset.case];
  }
}

function currentFieldValue(key) {
  return review[key]?.valor ?? ficha[key];
}

function renderFieldSource(target, key, samplePage) {
  target.replaceChildren();
  const source = pdfSources[key];
  if (source) {
    if (currentPdf?.id === source.id) {
      target.append(makePdfSourceLink(currentPdf.url, source));
    } else {
      const reference = document.createElement("span");
      reference.className = "saved-reference";
      reference.textContent = source.name + " · " + pdfSourceLabel(source);
      target.append(reference);
    }
  } else if (isExample && samplePage) {
    const sampleValue = fixture.campos.find((field) => field.clave === key)?.valor;
    const link = document.createElement("button");
    link.type = "button";
    link.className = "source-link";
    link.dataset.page = samplePage;
    link.textContent = sampleValue === currentFieldValue(key) ? "Pág. " + samplePage : "Ejemplo, pág. " + samplePage;
    target.append(link);
  }
}

function renderDataSources() {
  renderFieldSource(document.querySelector("#rit-source"), "rit");
  renderFieldSource(document.querySelector("#tribunal-source"), "tribunal");
  renderFieldSource(document.querySelector("#amount-source"), "monto");
  renderFieldSource(document.querySelector("#new-amount-source"), "monto");
  renderFieldSource(document.querySelector("#hearing-source"), "audiencia", 3);
  renderFieldSource(document.querySelector("#notification-source"), "notificacion", 4);
  for (const field of fixture.campos) {
    const input = document.getElementById("review-" + field.clave);
    renderFieldSource(input.form.querySelector(".review-source"), field.clave, field.pagina);
  }
}

function renderReviewSummary() {
  const amount = review.monto.valor
    ? amountFormat.format(Number(review.monto.valor))
    : "Pendiente de confirmar";
  document.querySelector("#summary-amount").textContent = `${amount} mensuales`;
  document.querySelector("#new-case-amount").textContent = amount;

  const hearingValue = review.audiencia.valor;
  document.querySelector(".calendar-date").hidden = !hearingValue;
  let hearingLabel = "Fecha y hora pendientes de confirmar";
  if (hearingValue) {
    const [day, hour] = hearingValue.split("T");
    const hearingDate = new Date(`${day}T12:00:00Z`);
    document.querySelector("#hearing-day").textContent = hearingDate.getUTCDate();
    document.querySelector("#hearing-month").textContent = shortMonth.format(hearingDate).replace(".", "");
    hearingLabel = `${dateFormat.format(hearingDate)}, ${hour}`;
  }
  document.querySelector("#hearing-datetime").textContent = hearingLabel;
  updateStatus(document.querySelector("#hearing-status"), review.audiencia.confirmado);

  const notification = document.querySelector("#notification-summary");
  if (review.notificacion.confirmado) {
    const date = new Date(`${review.notificacion.valor}T12:00:00Z`);
    notification.textContent = `Notificación registrada el ${dateFormat.format(date)}. `;
  } else {
    notification.textContent = "Confirmar la fecha de notificación. ";
  }
  const pending = Object.values(review).filter((item) => !item.confirmado).length;
  const counter = document.querySelector("#pending-count");
  counter.textContent = pending;
  counter.setAttribute("aria-label", `${pending} datos de la ficha pendientes`);
  hearingCalendar.refresh();
}

function updateStatus(status, confirmed) {
  status.classList.toggle("confirmed", confirmed);
  status.textContent = confirmed ? "Confirmado" : "Por confirmar";
}

function confirmReviewValue(key, value) {
  review[key] = { valor: value, confirmado: true };
  const input = document.getElementById("review-" + key);
  input.value = value;
  updateStatus(document.getElementById(input.id + "-status"), true);
}

function isPdfProposalConfirmed({ field, value, source }) {
  const savedSource = pdfSources[field.key];
  return currentFieldValue(field.key) === value && savedSource?.id === source.id &&
    savedSource.page === source.page && savedSource.fromOcr === source.fromOcr;
}

function confirmPdfProposal({ field, value, source }) {
  if (Object.hasOwn(review, field.key)) confirmReviewValue(field.key, value);
  else ficha[field.key] = value;
  pdfSources[field.key] = source;
  renderCase();
  renderReviewSummary();
  renderDataSources();
  pdfExtraction.refreshConfirmations();
  saveState("Dato confirmado en esta ficha.");
  if (field.key === "audiencia") void hearingCalendar.hearingConfirmed();
}

function showTab(selected, focus = true) {
  for (const tab of tabs) {
    const active = tab.getAttribute("aria-controls") === selected;
    tab.setAttribute("aria-selected", active);
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
    if (active && focus) tab.focus();
  }
}

function renderPage(page) {
  activePage = page;
  const documentPage = fixture.paginas[page - 1];
  document.querySelector("#page-indicator").textContent = `Página ${page} de ${fixture.paginas.length}`;
  document.querySelector("#document-title").textContent = documentPage.titulo;
  document.querySelector("#document-date").textContent = documentPage.fecha;
  const paragraphs = documentPage.parrafos.map((text) => {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    return paragraph;
  });
  document.querySelector("#document-body").replaceChildren(...paragraphs);
  for (const button of pageList.children) {
    if (Number(button.dataset.page) === page) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  previousPage.disabled = page === 1;
  nextPage.disabled = page === fixture.paginas.length;
}

function openPage(page, bringReaderIntoView) {
  pdfAttachment.showSample();
  if (isExample) renderPage(page);
  showTab("expediente", false);
  if (bringReaderIntoView) document.getElementById(isExample ? "document-title" : "empty-document-title").focus();
}

function buildPageList() {
  for (const [index, page] of fixture.paginas.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.page = index + 1;
    button.textContent = `${index + 1}. ${page.titulo}`;
    pageList.append(button);
  }
}

function buildReviewForm(field) {
  const row = document.createElement("form");
  row.className = "review-row";
  row.innerHTML = `
    <div>
      <label></label>
      <div class="review-links">
        <span class="review-source field-source"></span>
        <span class="review-status"></span>
      </div>
    </div>
    <div class="review-controls">
      <input required>
      <button type="submit" class="button">Confirmar</button>
    </div>
  `;
  const input = row.querySelector("input");
  input.id = `review-${field.clave}`;
  input.type = field.tipo;
  input.value = review[field.clave].valor;
  if (field.tipo === "number") {
    input.min = "1";
    input.max = "99999999999";
    input.step = "1";
  }
  if (field.tipo === "date" || field.tipo === "datetime-local") {
    input.min = field.tipo === "date" ? "1900-01-01" : "1900-01-01T00:00";
    input.max = field.tipo === "date" ? "2099-12-31" : "2099-12-31T23:59";
  }
  const label = row.querySelector("label");
  label.htmlFor = input.id;
  label.textContent = field.etiqueta;
  const status = row.querySelector(".review-status");
  status.id = `${input.id}-status`;
  input.setAttribute("aria-describedby", status.id);
  updateStatus(status, review[field.clave].confirmado);

  input.addEventListener("input", () => {
    if (input.value !== review[field.clave].valor) {
      status.classList.remove("confirmed");
      status.textContent = "Por guardar";
    } else {
      updateStatus(status, review[field.clave].confirmado);
    }
  });
  row.addEventListener("submit", (event) => {
    event.preventDefault();
    if (review[field.clave].valor !== input.value) delete pdfSources[field.clave];
    confirmReviewValue(field.clave, input.value);
    renderReviewSummary();
    renderDataSources();
    pdfExtraction.refreshConfirmations();
    saveState("Dato confirmado en esta ficha.");
    if (field.clave === "audiencia") void hearingCalendar.hearingConfirmed();
  });
  return row;
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-page]");
  if (button) openPage(Number(button.dataset.page), !pageList.contains(button) || matchMedia("(max-width: 650px)").matches);
});

for (const [index, tab] of tabs.entries()) {
  tab.addEventListener("click", () => showTab(tab.getAttribute("aria-controls")));
  tab.addEventListener("keydown", (event) => {
    const targets = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    showTab(tabs[targets[event.key]].getAttribute("aria-controls"));
  });
}

document.querySelector(".active-case").addEventListener("click", (event) => {
  event.preventDefault();
  showTab("resumen");
});
document.querySelector("#open-review").addEventListener("click", () => showTab("revision"));
document.querySelector("#open-reminders").addEventListener("click", () => showTab("plazos"));
document.querySelector("#open-file").addEventListener("click", () => {
  if (!pdfAttachment.open()) openPage(1, true);
});
previousPage.addEventListener("click", () => {
  renderPage(activePage - 1);
  if (previousPage.disabled) nextPage.focus();
});
nextPage.addEventListener("click", () => {
  renderPage(activePage + 1);
  if (nextPage.disabled) previousPage.focus();
});

document.querySelector("#edit-case").addEventListener("click", () => {
  for (const key of Object.keys(fixture.ficha)) {
    caseForm.elements.namedItem(key).value = ficha[key];
  }
  caseDialog.showModal();
});
document.querySelector("#cancel-edit").addEventListener("click", () => caseDialog.close());
caseForm.addEventListener("input", (event) => event.target.setCustomValidity(""));
caseForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const edits = Object.fromEntries(new FormData(caseForm));
  for (const [name, value] of Object.entries(edits)) {
    edits[name] = value.trim();
    if (!edits[name] && name !== "etapa") {
      const input = caseForm.elements.namedItem(name);
      input.setCustomValidity("Escribe un valor para este campo.");
      input.reportValidity();
      return;
    }
  }
  for (const [key, value] of Object.entries(edits)) {
    if (ficha[key] !== value) delete pdfSources[key];
    ficha[key] = value;
  }
  renderCase();
  renderDataSources();
  pdfExtraction.refreshConfirmations();
  caseDialog.close();
  saveState("Cambios guardados en esta ficha.");
});

const hearingCalendar = setupHearingCalendar(activeCase.calendarEventId, storageKey + ".calendar", () => review.audiencia);
if (isExample) {
  buildPageList();
  renderPage(1);
}
reviewFields.replaceChildren(...fixture.campos.map(buildReviewForm));
renderCase();
renderReviewSummary();
renderDataSources();

const pdfExtraction = setupPdfExtraction(
  () => showTab("revision"),
  confirmPdfProposal,
  isPdfProposalConfirmed,
  currentFieldValue,
);
const refreshDeadlines = setupDeadlines(storageKey, () => currentPdf);
const pdfAttachment = setupPdfAttachment(
  activeCase.attachmentId,
  () => showTab("expediente", false),
  () => openPage(activePage, true),
  (attachment) => {
    currentPdf = attachment;
    pdfExtraction.changeAttachment(attachment);
    renderDataSources();
    refreshDeadlines();
  },
  !isExample,
);
if (new URLSearchParams(location.search).get("vista") === "plazos") showTab("plazos", false);
