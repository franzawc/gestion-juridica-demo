"use strict";

const calendarScope = "https://www.googleapis.com/auth/calendar.events.owned";
const calendarEventsUrl = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const calendarTimeZone = "America/Santiago";
const calendarWallClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: calendarTimeZone,
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

class CalendarSyncError extends Error {}

function calendarWallTime(instant) {
  const parts = Object.fromEntries(calendarWallClock.formatToParts(instant).map(({ type, value }) => [type, value]));
  return Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
}

function calendarHearingStart(localDate) {
  const wall = Date.parse(localDate + ":00Z");
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== localDate) {
    throw new CalendarSyncError("Revisa la fecha y la hora de la audiencia en la ficha.");
  }

  const offsets = new Set([-86_400_000, 0, 86_400_000].map((delta) => {
    const sample = wall + delta;
    return calendarWallTime(sample) - sample;
  }));
  const candidates = Array.from(offsets, (offset) => wall - offset)
    .filter((instant) => calendarWallTime(instant) === wall);
  if (candidates.length !== 1) {
    throw new CalendarSyncError("La hora coincide con un cambio de horario en Santiago. Revisa la hora confirmada.");
  }
  return candidates[0];
}

function calendarHearingEvent(date, minutes) {
  const start = calendarHearingStart(date);
  const end = start + minutes * 60_000;
  return {
    summary: "Audiencia preparatoria (ficticia)",
    start: { dateTime: new Date(start).toISOString(), timeZone: calendarTimeZone },
    end: { dateTime: new Date(end).toISOString(), timeZone: calendarTimeZone },
    visibility: "private",
  };
}

function requestCalendarAccess(oauth, clientId) {
  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: calendarScope,
      include_granted_scopes: false,
      callback(response) {
        if (response.error || !response.access_token || !oauth.hasGrantedAllScopes(response, calendarScope)) {
          reject(new CalendarSyncError("Autoriza el acceso a los eventos de tu calendario para continuar."));
          return;
        }
        resolve({
          token: response.access_token,
          expiresAt: Date.now() + Number(response.expires_in) * 1000,
        });
      },
      error_callback() {
        reject(new CalendarSyncError("No se completó la autorización de Google. Vuelve a intentarlo."));
      },
    });
    client.requestAccessToken({ prompt: "select_account" });
  });
}

function calendarRequest(endpoint, token, { method = "GET", event, etag } = {}) {
  const headers = { Authorization: "Bearer " + token };
  if (event) headers["Content-Type"] = "application/json";
  if (etag) headers["If-Match"] = etag;
  return fetch(endpoint, {
    method, headers,
    body: event && JSON.stringify(event),
    cache: "no-store", credentials: "omit",
    signal: AbortSignal.timeout(20_000),
  });
}

async function calendarResult(response) {
  if (response.ok) return response.json();
  const messages = {
    401: "Google requiere una nueva autorización. Conecta Google Calendar para enviar la audiencia pendiente.",
    403: "Google no autorizó el cambio en el calendario. Revisa el acceso de la cuenta.",
    410: "El evento fue eliminado en Google Calendar. Revisa el calendario antes de sincronizar.",
    412: "El evento cambió en Google Calendar. Abre la configuración de Calendar y guarda para reintentar.",
    429: "Google Calendar recibió demasiadas solicitudes. Vuelve a intentarlo en unos minutos.",
  };
  const error = new CalendarSyncError(messages[response.status] ?? "Google Calendar no pudo guardar la audiencia. Vuelve a intentarlo.");
  error.status = response.status;
  throw error;
}

async function syncCalendarHearing(eventId, token, event) {
  const endpoint = calendarEventsUrl + "/" + encodeURIComponent(eventId);
  let lookup = await calendarRequest(endpoint, token);
  if (lookup.status === 404) {
    const created = await calendarRequest(calendarEventsUrl + "?sendUpdates=none", token, {
      method: "POST",
      event: { ...event, id: eventId, extendedProperties: { private: { gestionJuridica: eventId } } },
    });
    if (created.status !== 409) return calendarResult(created);
    lookup = await calendarRequest(endpoint, token);
  }

  const existing = await calendarResult(lookup);
  if (existing.status === "cancelled") {
    throw new CalendarSyncError("El evento figura como cancelado en Google Calendar. Revisa el calendario.");
  }
  if (existing.extendedProperties?.private?.gestionJuridica !== eventId) {
    throw new CalendarSyncError("Otro evento ya usa esta referencia en Google Calendar. Revisa el calendario.");
  }
  if (existing.summary === event.summary && existing.visibility === event.visibility &&
      Date.parse(existing.start?.dateTime) === Date.parse(event.start.dateTime) &&
      Date.parse(existing.end?.dateTime) === Date.parse(event.end.dateTime) &&
      existing.start.timeZone === event.start.timeZone && existing.end.timeZone === event.end.timeZone) {
    return existing;
  }
  return calendarResult(await calendarRequest(endpoint + "?sendUpdates=none", token, {
    method: "PATCH", event, etag: existing.etag,
  }));
}

function calendarEventLink(value) {
  try {
    const url = new URL(value);
    const isCalendar = url.hostname === "calendar.google.com" ||
      (url.hostname === "www.google.com" && url.pathname.startsWith("/calendar/"));
    if (url.protocol === "https:" && isCalendar) return url.href;
  } catch {
    return undefined;
  }
}

function setupHearingCalendar(eventId, stateKey, getHearing) {
  const open = document.querySelector("#calendar-open");
  const cardStatus = document.querySelector("#calendar-card-status");
  const reviewStatus = document.querySelector("#calendar-review-status");
  const openEvent = document.querySelector("#calendar-event-link");
  const dialog = document.querySelector("#calendar-dialog");
  const form = document.querySelector("#calendar-form");
  const submit = document.querySelector("#calendar-submit");
  const close = document.querySelector("#calendar-close");
  const status = document.querySelector("#calendar-dialog-status");
  const duration = document.querySelector("#calendar-duration");
  const clientId = document.querySelector('meta[name="google-calendar-client-id"]').content.trim();
  let stored;
  let authorization;
  let expirationTimer;
  let oauth;
  let connecting = false;
  let syncing = false;
  let verifyCalendar = false;
  let syncError = "";
  let storageFailed = false;
  try {
    stored = JSON.parse(localStorage.getItem(stateKey));
  } catch {
    stored = null;
  }
  let synced = stored?.synced ?? (stored?.date ? stored : null);
  let minutes = stored?.duration ?? 30;

  function connected() {
    return Boolean(authorization && authorization.expiresAt > Date.now());
  }

  function pendingHearing() {
    const { confirmado, valor } = getHearing();
    if (confirmado && (verifyCalendar || synced?.date !== valor || synced?.duration !== minutes)) {
      return { date: valor, duration: minutes };
    }
  }

  function saveCalendarState() {
    try {
      localStorage.setItem(stateKey, JSON.stringify({ synced, duration: minutes }));
      storageFailed = false;
    } catch {
      storageFailed = true;
    }
  }

  function refresh() {
    const hearing = getHearing();
    const authorized = connected();
    open.textContent = authorized ? "Configurar Google Calendar" : "Conectar Google Calendar";
    submit.textContent = authorized ? "Guardar cambios" : "Conectar";

    let message;
    if (syncing) message = "Sincronizando la audiencia con Google Calendar…";
    else if (!hearing.confirmado) {
      message = authorized ? "La audiencia se enviará cuando confirmes la fecha y hora." : "";
    } else if (!authorized && pendingHearing()) {
      message = "Audiencia pendiente. Conecta Google Calendar en el resumen.";
    } else if (syncError) {
      message = syncError;
    } else if (pendingHearing()) {
      message = "Audiencia pendiente de sincronizar.";
    } else {
      message = authorized ? "Audiencia sincronizada con Google Calendar." : "Último envío registrado. Conecta Google Calendar para enviar cambios.";
    }
    if (storageFailed) message += " El navegador guarda este estado solo durante la sesión.";
    if (cardStatus.textContent !== message) cardStatus.textContent = message;
    const reviewMessage = hearing.confirmado ? message : "";
    if (reviewStatus.textContent !== reviewMessage) reviewStatus.textContent = reviewMessage;

    const link = calendarEventLink(synced?.link);
    openEvent.hidden = !link;
    if (link) openEvent.href = link;
  }

  async function syncPending() {
    if (syncing || !connected() || !pendingHearing()) {
      refresh();
      return;
    }
    syncing = true;
    syncError = "";
    refresh();
    try {
      let pending;
      while (connected() && (pending = pendingHearing())) {
        const access = authorization;
        try {
          const payload = calendarHearingEvent(pending.date, pending.duration);
          const result = await syncCalendarHearing(eventId, access.token, payload);
          if (authorization !== access) continue;
          synced = { ...pending, link: calendarEventLink(result.htmlLink) };
          verifyCalendar = false;
          saveCalendarState();
        } catch (error) {
          if (authorization !== access) continue;
          verifyCalendar = true;
          if (error.status === 401) {
            authorization = undefined;
            clearTimeout(expirationTimer);
          }
          const latest = pendingHearing();
          if (connected() && latest && (latest.date !== pending.date || latest.duration !== pending.duration)) continue;
          syncError = error instanceof CalendarSyncError
            ? error.message : "La audiencia quedó pendiente. Abre la configuración de Calendar y guarda para reintentar.";
          break;
        }
      }
    } finally {
      syncing = false;
      refresh();
    }
  }

  async function prepareGoogle() {
    const loopback = location.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    if (location.protocol !== "https:" && !loopback) {
      throw new CalendarSyncError("Abre la ficha desde localhost o desde su sitio HTTPS para conectar Google Calendar.");
    }
    if (!clientId.endsWith(".apps.googleusercontent.com")) {
      throw new CalendarSyncError("Configura el ID de cliente web de Google para conectar el calendario.");
    }
    if (!globalThis.google?.accounts?.oauth2) await loadScript("https://accounts.google.com/gsi/client");
    oauth = globalThis.google?.accounts?.oauth2;
    if (!oauth) throw new CalendarSyncError("No se pudo cargar la autorización de Google. Vuelve a abrir este cuadro.");
  }

  open.addEventListener("click", async () => {
    if (dialog.open) return;
    duration.value = minutes;
    const hearing = getHearing();
    document.querySelector("#calendar-hearing-date").textContent =
      hearing.confirmado ? document.querySelector("#hearing-datetime").textContent + " (hora de Santiago)" :
        "La fecha de audiencia está pendiente de confirmar.";
    refresh();
    submit.disabled = true;
    status.textContent = "Preparando la conexión con Google…";
    dialog.showModal();
    try {
      await prepareGoogle();
      status.textContent = "";
      submit.disabled = false;
    } catch (error) {
      status.textContent = error instanceof CalendarSyncError
        ? error.message : "No se pudo cargar la autorización de Google. Vuelve a abrir este cuadro.";
    }
  });

  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (connecting) event.preventDefault();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!oauth || submit.disabled || connecting) return;

    const requestedDuration = duration.valueAsNumber;
    connecting = submit.disabled = close.disabled = duration.disabled = true;
    try {
      if (!connected()) {
        status.textContent = "Autoriza el acceso en la ventana de Google…";
        authorization = await requestCalendarAccess(oauth, clientId);
        verifyCalendar = true;
        clearTimeout(expirationTimer);
        expirationTimer = setTimeout(refresh, Math.max(0, authorization.expiresAt - Date.now()));
      }
      minutes = requestedDuration;
      saveCalendarState();
      dialog.close();
      void syncPending();
    } catch (error) {
      status.textContent = error instanceof CalendarSyncError
        ? error.message : "No se pudo conectar Google Calendar. Vuelve a intentarlo.";
    } finally {
      connecting = submit.disabled = close.disabled = duration.disabled = false;
    }
  });

  window.addEventListener("online", syncPending);
  return { refresh, hearingConfirmed: syncPending };
}
