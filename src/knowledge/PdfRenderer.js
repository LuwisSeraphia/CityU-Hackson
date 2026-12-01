import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { EventBus, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import pdfViewerStyles from 'pdfjs-dist/web/pdf_viewer.css?inline';

GlobalWorkerOptions.workerSrc = worker;

function loadPdf(data) {
  const root = new URL('pdf-assets/', document.baseURI);
  return getDocument({
    data, isEvalSupported: false,
    cMapUrl: new URL('cmaps/', root).href, cMapPacked: true,
    iccUrl: new URL('iccs/', root).href,
    standardFontDataUrl: new URL('standard_fonts/', root).href,
    wasmUrl: new URL('wasm/', root).href,
  });
}

export function createPdfRenderer(container, viewerElement, data) {
  // PDF.js also styles generic names such as .sidebar. Limit those rules to the document viewport.
  const styles = document.createElement('style');
  styles.textContent = `@scope (.pdf-reader-viewport) { ${pdfViewerStyles.replaceAll(':root', ':scope')} }`;
  container.prepend(styles);
  const task = loadPdf(data);
  const events = new EventBus();
  const links = new PDFLinkService({ eventBus: events });
  links.externalLinkEnabled = false;
  const viewer = new PDFViewer({ container, viewer: viewerElement, eventBus: events, linkService: links, annotationMode: 1 });
  links.setViewer(viewer);
  return {
    events, viewer,
    ready: task.promise.then(pdf => {
      viewer.setDocument(pdf);
      links.setDocument(pdf);
      return pdf.numPages;
    }),
    destroy() {
      viewer.setDocument(null);
      styles.remove();
      return task.destroy().catch(() => {});
    },
  };
}

export async function drawPdfPreview(file, canvas, signal) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (signal.aborted) return;
  const task = loadPdf(data);
  const cancel = () => task.destroy().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 600 / page.getViewport({ scale: 1 }).width });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
  } finally {
    signal.removeEventListener('abort', cancel);
    await cancel();
  }
}
