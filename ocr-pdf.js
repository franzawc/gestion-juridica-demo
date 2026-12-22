"use strict";

let ocrEnginePromise;

function loadOcrEngine() {
  ocrEnginePromise ??= loadScript("vendor/tesseract-local.js").catch((error) => {
    ocrEnginePromise = undefined;
    throw error;
  });
  return ocrEnginePromise;
}

async function startOcrWorker(signal) {
  await loadOcrEngine();
  signal.throwIfAborted();
  const { worker, spa } = globalThis.ocrLocalAssets;
  const workerPath = URL.createObjectURL(new Blob([worker], { type: "text/javascript" }));

  try {
    return await new Promise((resolve, reject) => {
      globalThis.Tesseract.createWorker("spa", 1, {
        workerPath,
        // Tesseract agrega el nombre de idioma al fragmento del URL local.
        langPath: "data:application/gzip;base64," + spa + "#",
        workerBlobURL: false,
        cacheMethod: "none",
        errorHandler: reject,
      }).then(resolve, reject);
    });
  } finally {
    URL.revokeObjectURL(workerPath);
  }
}

function createPdfOcr(signal) {
  let workerPromise;

  async function recognize(page) {
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 2400 / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    try {
      await page.render({ canvas, viewport }).promise;
      signal.throwIfAborted();
      workerPromise ??= startOcrWorker(signal);
      const worker = await workerPromise;
      signal.throwIfAborted();
      const { data } = await worker.recognize(canvas);
      return data.text;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  async function close() {
    const worker = await workerPromise?.catch(() => undefined);
    await worker?.terminate();
  }

  return { recognize, close };
}
