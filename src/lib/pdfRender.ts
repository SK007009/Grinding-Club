import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
// Vite bundles the worker for both `npm run dev` and `npm run build`. The
// import itself is side-effect free; a real Worker is only constructed inside
// `renderPdfToJpeg`, so jsdom/Vitest imports never touch Worker APIs.
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker";

import { MAX_PDF_BYTES } from "./pdfExtraction";
import { expandVisualCrop, regionPixels, type PdfRegion } from "./pdfLayout";

export { MAX_PDF_BYTES };
/** 1.5× the PDF's native points — readable for the vision model, small enough to upload. */
export const RENDER_SCALE = 1.5;
/** Cap the long side before JPEG encoding so uploads stay under serverless limits. */
export const MAX_RENDER_WIDTH = 1400;
export const JPEG_QUALITY = 0.75;

export interface RenderedPage {
  pageNumber: number;
  /** `data:image/jpeg;base64,...` — used for previews and diagram cropping. */
  dataUrl: string;
  width: number;
  height: number;
  /** Approximate encoded size in bytes (for the upload budget). */
  bytes: number;
}

export interface RenderedPdf {
  pages: RenderedPage[];
  pageCount: number;
}

/** Render requested source regions from the original PDF at review resolution.
 * Multiple regions are joined in reading order for split-column questions.
 */
export async function cropPdfRegions(
  file: File,
  requests: ReadonlyArray<{ key: string; regions: PdfRegion[]; visual?: boolean }>,
  onCropReview?: (key: string) => void,
): Promise<Record<string, string>> {
  if (!requests.length) return {};
  const port = new PdfWorker();
  pdfjs.GlobalWorkerOptions.workerPort = port;
  let documentProxy: PDFDocumentProxy | undefined;
  let cachedPage = 0;
  let pageCanvas: HTMLCanvasElement | null = null;
  const output: Record<string, string> = {};
  try {
    documentProxy = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    for (const request of requests) {
      const pieces: HTMLCanvasElement[] = [];
      for (const region of request.regions) {
        if (region.page > documentProxy.numPages) continue;
        if (cachedPage !== region.page || !pageCanvas) {
          const page = await documentProxy.getPage(region.page);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(3, 3000 / base.width, 4500 / base.height) });
          pageCanvas = document.createElement("canvas");
          pageCanvas.width = Math.ceil(viewport.width);
          pageCanvas.height = Math.ceil(viewport.height);
          const ctx = pageCanvas.getContext("2d");
          if (!ctx) throw new Error("Canvas 2D is unavailable.");
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;
          page.cleanup();
          cachedPage = region.page;
        }
        let rect = regionPixels(region.box, pageCanvas.width, pageCanvas.height);
        if (!rect.width || !rect.height) continue;
        if (request.visual) {
          const pageContext = pageCanvas.getContext("2d", { willReadFrequently: true });
          if (!pageContext) throw new Error("Canvas 2D is unavailable.");
          const expanded = expandVisualCrop(rect, pageCanvas.width, pageCanvas.height, (edge) => {
            const pixels = pageContext.getImageData(edge.x, edge.y, edge.width, edge.height).data;
            let darkPixels = 0;
            for (let i = 0; i < pixels.length; i += 4) {
              if (pixels[i] < 220 && pixels[i + 1] < 220 && pixels[i + 2] < 220 &&
                  ++darkPixels >= 2) return true;
            }
            return false;
          });
          rect = expanded.rect;
          if (expanded.needsReview) onCropReview?.(request.key);
        }
        const piece = document.createElement("canvas");
        piece.width = rect.width;
        piece.height = rect.height;
        const ctx = piece.getContext("2d");
        if (!ctx) throw new Error("Canvas 2D is unavailable.");
        ctx.drawImage(pageCanvas, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
        pieces.push(piece);
      }
      if (!pieces.length) continue;
      const combined = document.createElement("canvas");
      combined.width = Math.max(...pieces.map((piece) => piece.width));
      combined.height = pieces.reduce((sum, piece) => sum + piece.height + 4, 0);
      if (combined.height > 16000 || combined.width * combined.height > 32_000_000) continue;
      const ctx = combined.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D is unavailable.");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, combined.width, combined.height);
      let y = 0;
      for (const piece of pieces) {
        ctx.drawImage(piece, 0, y);
        y += piece.height + 4;
      }
      output[request.key] = combined.toDataURL("image/png");
    }
    return output;
  } finally {
    await documentProxy?.destroy();
    port.terminate();
    pdfjs.GlobalWorkerOptions.workerPort = null;
  }
}

function isPasswordProtected(error: unknown): boolean {
  // pdfjs's typed exports omit `PasswordException`, but its BaseException
  // sets `name` to exactly this string.
  return error instanceof Error && error.name === "PasswordException";
}

/**
 * Every page is rasterised in the browser, so the server never parses or
 * renders the PDF (no RAM/CPU cost, no PDF library on the backend).
 */
export async function renderPdfToJpeg(
  file: File,
  onProgress?: (done: number, total: number) => void,
): Promise<RenderedPdf> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error("This PDF is larger than 15 MB. Compress it and try again.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  // A fresh port per render: pdfjs terminates its worker on destroy, so a
  // cached port would fail every upload after the first one.
  const port = new PdfWorker();
  pdfjs.GlobalWorkerOptions.workerPort = port;
  let pdfDocument: PDFDocumentProxy | undefined;

  try {
    pdfDocument = await pdfjs.getDocument({ data: bytes }).promise;
    const pageCount = pdfDocument.numPages;
    const pages: RenderedPage[] = [];

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await pdfDocument.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: Math.min(RENDER_SCALE, MAX_RENDER_WIDTH / baseViewport.width),
      });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas 2D is unavailable in this browser.");

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: context, viewport }).promise;

      const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
      pages.push({
        pageNumber,
        dataUrl,
        width: canvas.width,
        height: canvas.height,
        bytes: Math.round((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75),
      });

      page.cleanup();
      onProgress?.(pageNumber, pageCount);

      // Let the UI paint between pages on large documents.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    return { pages, pageCount };
  } catch (error) {
    if (isPasswordProtected(error)) {
      throw new Error(
        "This PDF is password-protected. Remove the password and try again.",
      );
    }
    throw error;
  } finally {
    await pdfDocument?.destroy();
    port.terminate();
    // Never leave a terminated port behind for the next upload.
    pdfjs.GlobalWorkerOptions.workerPort = null;
  }
}
