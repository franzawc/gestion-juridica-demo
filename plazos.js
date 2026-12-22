"use strict";

const deadlineClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit",
});
const shortDeadlineDate = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDeadlineDate = new Intl.DateTimeFormat("es-CL", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
const defaultReminderDays = 3;

function deadlineToday() {
  const parts = Object.fromEntries(deadlineClock.formatToParts().map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function watchDeadlineDay(render) {
  let day = deadlineToday();
  const refreshDay = () => {
    const today = deadlineToday();
    if (today === day) return;
    day = today;
    render();
  };
  window.setInterval(refreshDay, 60_000);
  document.addEventListener("visibilitychange", refreshDay);
}

function deadlinePrefix(caseKey) {
  return caseKey + ".plazo.";
}

function readDeadlines(caseKey) {
  const prefix = deadlinePrefix(caseKey);
  const deadlines = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      try {
        const deadline = JSON.parse(localStorage.getItem(key));
        if (deadline && key === prefix + deadline.id && caseIdPattern.test(deadline.id) &&
            /^\d{4}-\d{2}-\d{2}$/.test(deadline.due) && Number.isFinite(Date.parse(deadline.due)) &&
            typeof deadline.completed === "boolean") deadlines.push(deadline);
      } catch {
        // Un registro dañado no impide consultar los demás plazos.
      }
    }
  } catch {
    // El usuario todavía puede consultar la ficha con el almacenamiento bloqueado.
  }
  return deadlines.sort((a, b) => Number(a.completed) - Number(b.completed) || a.due.localeCompare(b.due));
}

function reminderDays(deadline) {
  if (deadline?.reminderDays === null) return null;
  const days = deadline?.reminderDays;
  return Number.isInteger(days) && days >= 0 ? days : defaultReminderDays;
}

function activeReminder(deadline, today) {
  const days = reminderDays(deadline);
  if (deadline.completed || days === null) return null;
  // Las fechas son días civiles de Santiago. La resta en UTC ignora los saltos de hora.
  const daysLeft = (Date.parse(deadline.due) - Date.parse(today)) / 86_400_000;
  return daysLeft >= 0 && daysLeft <= days ? daysLeft : null;
}

function caseDeadlineLink(deadlines, url, rit, today) {
  const outstanding = deadlines.filter((deadline) => !deadline.completed);
  if (!outstanding.length) return null;

  const overdue = outstanding.filter((deadline) => deadline.due < today).length;
  const upcoming = outstanding[overdue];
  const link = document.createElement("a");
  link.className = "case-deadline-link";
  link.href = url;
  if (overdue) {
    const count = document.createElement("span");
    count.className = "case-deadline-overdue";
    count.textContent = overdue === 1 ? "1 vencido" : `${overdue} vencidos`;
    link.append(count);
  }
  if (upcoming) {
    const next = document.createElement("span");
    next.textContent = upcoming.due === today ? "Vence hoy" :
      `Próx. ${shortDeadlineDate.format(new Date(upcoming.due + "T12:00:00Z"))}`;
    link.append(next);
  }
  link.setAttribute("aria-label", `Ver plazos de ${rit}. ${Array.from(link.children, (item) => item.textContent).join(". ")}`);
  return link;
}

function renderCaseReminders(reminders) {
  const list = document.querySelector("#case-reminders-list");
  const items = reminders.sort((a, b) => a.daysLeft - b.daysLeft).map(({ deadline, url, rit, daysLeft }) => {
    const row = document.createElement("li");
    const details = document.createElement("div");
    const link = document.createElement("a");
    const reference = document.createElement("p");
    const date = document.createElement("time");
    const status = document.createElement("span");
    link.href = `${url}#plazo-${deadline.id}`;
    link.textContent = deadline.title;
    date.dateTime = deadline.due;
    date.textContent = fullDeadlineDate.format(new Date(deadline.due + "T12:00:00Z"));
    reference.append(rit + " · ", date);
    details.append(link, reference);
    status.className = "review-status";
    status.textContent = daysLeft === 0 ? "Vence hoy" : daysLeft === 1 ? "Vence mañana" : `Vence en ${daysLeft} días`;
    row.append(details, status);
    return row;
  });
  list.replaceChildren(...items);
  document.querySelector("#case-reminders").hidden = !items.length;
}

function setupDeadlines(caseKey, getAttachment) {
  const prefix = deadlinePrefix(caseKey);
  const list = document.querySelector("#deadlines-list");
  const empty = document.querySelector("#deadlines-empty");
  const template = document.querySelector("#deadline-row");
  const add = document.querySelector("#new-deadline");
  const feedback = document.querySelector("#deadline-feedback");
  const dialog = document.querySelector("#deadline-dialog");
  const form = document.querySelector("#deadline-form");
  const dialogFeedback = document.querySelector("#deadline-dialog-feedback");
  const title = document.querySelector("#deadline-title");
  const due = document.querySelector("#deadline-due");
  const reminder = document.querySelector("#deadline-reminder");
  const resolution = document.querySelector("#deadline-resolution");
  const file = document.querySelector("#deadline-file");
  const page = document.querySelector("#deadline-page");
  const pageField = document.querySelector("#deadline-page-field");
  let editing;
  let attachment;

  function updatePageField() {
    const usePdf = Boolean(file.value);
    pageField.hidden = !usePdf;
    page.disabled = !usePdf;
    page.required = usePdf;
  }

  function openDialog(deadline) {
    editing = deadline;
    attachment = getAttachment();
    form.reset();
    title.setCustomValidity("");
    resolution.setCustomValidity("");
    dialogFeedback.textContent = "";
    document.querySelector("#deadline-dialog-title").textContent = editing ? "Editar plazo" : "Nuevo plazo";
    title.value = editing?.title ?? "";
    due.value = editing?.due ?? "";
    reminder.value = reminderDays(editing) ?? "";
    resolution.value = editing?.resolution ?? "";
    page.value = editing?.pdf?.page ?? "";
    file.replaceChildren(new Option("Sin PDF vinculado", ""));
    if (attachment) file.add(new Option(attachment.file.name, attachment.id));
    if (editing?.pdf && editing.pdf.id !== attachment?.id) {
      file.add(new Option(`${editing.pdf.name} (referencia guardada)`, editing.pdf.id));
    }
    file.value = editing?.pdf?.id ?? "";
    file.disabled = file.options.length === 1;
    updatePageField();
    dialog.showModal();
  }

  function save(deadline, previous, status) {
    try {
      const key = prefix + deadline.id;
      const stored = JSON.parse(localStorage.getItem(key));
      if (JSON.stringify(stored) !== JSON.stringify(previous ?? null)) {
        status.textContent = "El plazo cambió en otra pestaña. Vuelve a abrirlo antes de guardar.";
        render();
        return false;
      }
      localStorage.setItem(key, JSON.stringify(deadline));
      return true;
    } catch {
      status.textContent = "El navegador no pudo guardar el plazo. Inténtalo nuevamente.";
      return false;
    }
  }

  function render() {
    const deadlines = readDeadlines(caseKey);
    const today = deadlineToday();
    const current = getAttachment();
    const focusedDeadline = list.querySelector(".deadline-row:focus")?.id;
    const reminderCount = deadlines.filter((deadline) => activeReminder(deadline, today) !== null).length;
    const reminderLink = document.querySelector("#open-reminders");
    reminderLink.textContent = reminderCount === 1 ? "1 recordatorio activo" : `${reminderCount} recordatorios activos`;
    document.querySelector("#summary-reminders").hidden = !reminderCount;
    empty.hidden = Boolean(deadlines.length);
    const rows = deadlines.map((deadline) => {
      const row = template.content.firstElementChild.cloneNode(true);
      const status = row.querySelector(".deadline-status");
      const date = row.querySelector(".deadline-date");
      const expired = !deadline.completed && deadline.due < today;
      row.dataset.deadline = deadline.id;
      row.id = "plazo-" + deadline.id;
      row.tabIndex = -1;
      row.classList.toggle("deadline-linked", location.hash === "#" + row.id);
      status.classList.toggle("confirmed", deadline.completed);
      status.classList.toggle("deadline-expired", expired);
      status.textContent = deadline.completed ? "Cumplido" : expired ? "Vencido" :
        deadline.due === today ? "Vence hoy" : "Pendiente";
      date.dateTime = deadline.due;
      date.textContent = dateFormat.format(new Date(deadline.due + "T12:00:00Z"));
      row.querySelector("h3").textContent = deadline.title;
      row.querySelector(".deadline-resolution").textContent = deadline.resolution;
      const notice = row.querySelector(".deadline-reminder");
      const days = reminderDays(deadline);
      if (!expired && !deadline.completed && days !== null) {
        const active = activeReminder(deadline, today) !== null;
        notice.hidden = false;
        notice.classList.toggle("deadline-reminder-active", active);
        notice.textContent = active ? "Recordatorio activo" : days === 0 ? "Aviso el día del vencimiento" :
          days === 1 ? "Aviso 1 día antes" : `Aviso ${days} días antes`;
      }
      if (deadline.pdf) {
        const source = row.querySelector(".deadline-source");
        source.classList.add("saved-reference");
        source.textContent = deadline.pdf.name + " · ";
        if (deadline.pdf.id === current?.id) source.append(makePdfSourceLink(current.url, deadline.pdf));
        else source.append(pdfSourceLabel(deadline.pdf));
      }
      const edit = row.querySelector(".deadline-edit");
      const toggle = row.querySelector(".deadline-toggle");
      edit.setAttribute("aria-label", `Editar plazo ${deadline.title}`);
      edit.addEventListener("click", () => openDialog(deadline));
      toggle.textContent = deadline.completed ? "Reabrir" : "Marcar cumplido";
      toggle.setAttribute("aria-label", `${toggle.textContent} el plazo ${deadline.title}`);
      toggle.addEventListener("click", () => {
        if (!save({ ...deadline, completed: !deadline.completed }, deadline, feedback)) return;
        feedback.textContent = deadline.completed ? "Plazo reabierto." : "Plazo marcado como cumplido.";
        render();
        list.querySelector(`[data-deadline="${deadline.id}"] .deadline-toggle`).focus();
      });
      return row;
    });
    list.replaceChildren(...rows);
    if (focusedDeadline) document.getElementById(focusedDeadline)?.focus({ preventScroll: true });
  }

  add.addEventListener("click", () => openDialog());
  document.querySelector("#cancel-deadline").addEventListener("click", () => dialog.close());
  file.addEventListener("change", updatePageField);
  for (const input of [title, resolution]) input.addEventListener("input", () => input.setCustomValidity(""));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    for (const input of [title, resolution]) {
      if (input.value.trim()) continue;
      input.setCustomValidity("Escribe una referencia o descripción.");
      input.reportValidity();
      return;
    }
    const pdf = !file.value ? undefined : {
      id: file.value,
      name: file.value === attachment?.id ? attachment.file.name : editing.pdf.name,
      page: page.valueAsNumber,
    };
    const deadline = {
      id: editing?.id ?? newRecordId(),
      title: title.value.trim(),
      due: due.value,
      resolution: resolution.value.trim(),
      completed: editing?.completed ?? false,
      reminderDays: reminder.value === "" ? null : Number(reminder.value),
      pdf,
    };
    if (!save(deadline, editing, dialogFeedback)) return;
    dialog.close();
    feedback.textContent = "Plazo guardado en esta causa.";
    render();
    list.querySelector(`[data-deadline="${deadline.id}"] .deadline-edit`).focus();
  });
  window.addEventListener("storage", (event) => {
    if (!event.key || event.key.startsWith(prefix)) render();
  });
  watchDeadlineDay(render);
  render();
  return render;
}
