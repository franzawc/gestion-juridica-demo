# PDF.js

`pdfjs.js` empaqueta PDF.js 6.5.438 de Mozilla. La licencia Apache 2.0 se incluye en `LICENSE.pdfjs`. La ficha carga este archivo al seleccionar **Extraer datos**.

Para regenerarlo, usa `pdfjs-dist@6.5.438` y `esbuild@0.25.12`. Crea un archivo de entrada con estas dos líneas y pásalo a esbuild.

```js
import "pdfjs-dist/build/pdf.worker.min.mjs";
export { getDocument } from "pdfjs-dist/build/pdf.min.mjs";
```

```sh
esbuild entrada.mjs --bundle --platform=browser --format=iife --global-name=pdfLocal \
  --minify --legal-comments=inline --define:import.meta.url='""' \
  --banner:js='/* PDF.js 6.5.438 (Mozilla). Apache-2.0; see LICENSE.pdfjs. */' \
  --outfile=pdfjs.js
```

El paquete incluye el procesamiento de PDF en el mismo contexto para que la ficha también funcione al abrir el HTML como archivo local. [Publicación de PDF.js 6.5.438](https://github.com/mozilla/pdf.js/releases/tag/v6.5.438)

# Tesseract

`tesseract-local.js` incluye Tesseract.js y su núcleo WebAssembly 7.0.0, con el modelo en español de tessdata_fast 4.1.0. El navegador solo carga el archivo al encontrar una página sin texto. El paquete incluye el código del worker y los datos del idioma para funcionar también desde el HTML local. [Tesseract.js](https://github.com/naptha/tesseract.js/tree/v7.0.0) · [Modelo de español](https://github.com/tesseract-ocr/tessdata_fast/blob/4.1.0/spa.traineddata)

Para regenerar el archivo, obtén las dependencias de esas versiones, comprime `spa.traineddata` con `gzip -n` y ejecuta el script desde esta carpeta.

```sh
node preparar-ocr.mjs tesseract.min.js worker.min.js tesseract-core-lstm.wasm.js spa.traineddata.gz > tesseract-local.js
```

Las licencias y avisos están en `LICENSE.tesseract`.
