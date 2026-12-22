import { readFile } from "node:fs/promises";

const [apiPath, workerPath, corePath, modelPath] = process.argv.slice(2);
const [api, worker, core, model] = await Promise.all([
  readFile(apiPath, "utf8"),
  readFile(workerPath, "utf8"),
  readFile(corePath, "utf8"),
  readFile(modelPath),
]);

const withoutSourceMap = (code) => code.replace(/^\/\/# sourceMappingURL=.*$/gm, "");
const resources = {
  worker: [
    core,
    'if (typeof self.TesseractCore !== "function") throw new Error("Falta el núcleo de OCR.");',
    withoutSourceMap(worker),
  ].join("\n"),
  spa: model.toString("base64"),
};

process.stdout.write("/* Tesseract.js 7.0.0 y tessdata_fast 4.1.0. Licencia en LICENSE.tesseract. */\n");
process.stdout.write(withoutSourceMap(api) + "\n");
process.stdout.write("globalThis.ocrLocalAssets = " + JSON.stringify(resources) + ";\n");
