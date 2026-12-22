"use strict";

function openPdfDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("gestion-juridica.familia", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("pdf");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function accessPdf(database, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("pdf", mode);
    const request = operation(transaction.objectStore("pdf"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function looksLikePdf(file) {
  const [start, end] = await Promise.all([
    file.slice(0, 1024).text(),
    file.slice(Math.max(0, file.size - 4096)).text(),
  ]);
  return /^%PDF-\d\.\d[\r\n]/m.test(start) && end.includes("%%EOF");
}

function makePdfAttachment(file) {
  const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
  return { id, file };
}

function setupPdfAttachment(caseId, showExpediente, reopenSample, onAttachmentChange, showOnRestore = false) {
  const upload = document.querySelector("#upload-pdf");
  const choose = document.querySelector("#choose-pdf");
  const input = document.querySelector("#pdf-input");
  const view = document.querySelector("#view-pdf");
  const remove = document.querySelector("#remove-pdf");
  const status = document.querySelector("#pdf-status");
  const filename = document.querySelector("#pdf-filename");
  const filesize = document.querySelector("#pdf-filesize");
  const sampleReader = document.querySelector("#sample-reader");
  const uploadedReader = document.querySelector("#uploaded-reader");
  const preview = document.querySelector("#pdf-preview");
  const openLink = document.querySelector("#open-pdf");
  const download = document.querySelector("#download-pdf");
  const fileSize = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });
  let database;
  let url;

  function setBusy(busy) {
    for (const control of [upload, choose, input, remove]) control.disabled = busy;
  }

  function report(message, error = false) {
    status.toggleAttribute("data-error", error);
    status.textContent = message;
  }

  function showSample() {
    sampleReader.hidden = false;
    uploadedReader.hidden = true;
    view.removeAttribute("aria-current");
  }

  function displayAttachment() {
    document.querySelector("#page-list [aria-current]")?.removeAttribute("aria-current");
    sampleReader.hidden = true;
    uploadedReader.hidden = false;
    view.setAttribute("aria-current", "true");
  }

  function open() {
    if (!url) return false;
    displayAttachment();
    showExpediente();
    document.querySelector("#uploaded-title").focus();
    return true;
  }

  function renderAttachment(attachment) {
    const file = attachment?.file;
    const oldUrl = url;
    const canPreview = Boolean(file && navigator.pdfViewerEnabled);
    url = file ? URL.createObjectURL(file) : undefined;
    view.hidden = !file;
    document.querySelector("#pdf-empty").hidden = Boolean(file);
    upload.textContent = choose.textContent = file ? "Reemplazar PDF" : "Cargar PDF";
    filename.textContent = file?.name ?? "";
    if (file) {
      filesize.textContent = file.size >= 1_000_000
        ? `${fileSize.format(file.size / 1_000_000)} MB`
        : `${fileSize.format(file.size / 1000)} kB`;
      openLink.href = download.href = url;
      download.download = file.name;
    } else {
      filesize.textContent = "";
      openLink.removeAttribute("href");
      download.removeAttribute("href");
      download.download = "";
    }
    preview.hidden = !canPreview;
    document.querySelector("#pdf-fallback").hidden = canPreview || !file;
    if (canPreview) preview.src = url;
    else preview.removeAttribute("src");
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    onAttachmentChange(attachment && { ...attachment, url });
  }

  async function restore() {
    setBusy(true);
    try {
      const connection = await openPdfDatabase();
      let migrated;
      const stored = await accessPdf(connection, "readwrite", (store) => {
        const request = store.get(caseId);
        request.onsuccess = () => {
          if (request.result instanceof File) {
            migrated = makePdfAttachment(request.result);
            store.put(migrated, caseId);
          }
        };
        return request;
      });
      database = connection;
      if (stored) {
        renderAttachment(migrated ?? stored);
        if (showOnRestore) displayAttachment();
      }
    } catch {
      // El PDF todavía se puede consultar durante la sesión si falla el almacenamiento.
    } finally {
      setBusy(false);
    }
  }

  function pickFile() {
    input.click();
  }

  upload.addEventListener("click", pickFile);
  choose.addEventListener("click", pickFile);
  view.addEventListener("click", open);
  input.addEventListener("change", async () => {
    const [selected] = input.files;
    input.value = "";
    if (!selected) return;

    showExpediente();
    setBusy(true);
    report("Comprobando el PDF…");
    try {
      if (!(await looksLikePdf(selected))) {
        report("El archivo no se reconoce como un PDF completo. Selecciona otro archivo.", true);
        return;
      }
      const file = new File([selected], selected.name, {
        type: "application/pdf", lastModified: selected.lastModified,
      });
      const attachment = makePdfAttachment(file);
      if (database) await accessPdf(database, "readwrite", (store) => store.put(attachment, caseId));
      renderAttachment(attachment);
      report(database ? "PDF guardado en este navegador." : "PDF disponible durante esta sesión.");
      open();
    } catch {
      report("No se pudo cargar el PDF. Vuelve a intentarlo o selecciona otro archivo.", true);
    } finally {
      setBusy(false);
      if (status.hasAttribute("data-error")) choose.focus();
    }
  });

  remove.addEventListener("click", async () => {
    setBusy(true);
    try {
      if (database) await accessPdf(database, "readwrite", (store) => store.delete(caseId));
      renderAttachment();
      report("Se quitó el PDF de esta ficha.");
      reopenSample();
    } catch {
      report("No se pudo quitar el PDF. Vuelve a intentarlo.", true);
    } finally {
      setBusy(false);
    }
  });

  restore();
  return { open, showSample };
}
