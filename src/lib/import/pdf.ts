import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { parseTextQuestions, type ImportRow, type ParseTextOptions } from './textParser';
import { recognizeImage } from './ocr';
import {
  groupTextItemsIntoLines,
  hasUsableTextLayer,
  rawPdfItemsToTextItems,
  type RawPdfTextLike,
} from './pdfText';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfImportProgress {
  stage: 'reading' | 'text' | 'ocr' | 'fallback' | 'parsing';
  page: number;
  totalPages: number;
  detail?: string;
  ratio?: number;
}

export type PdfProgressHandler = (progress: PdfImportProgress) => void;

export type ParsePdfOptions = Pick<ParseTextOptions, 'chapterName'> & {
  onProgress?: PdfProgressHandler;
  /** Upper bound for OCR/fallback page images; large PDFs stay manageable. */
  maxCanvasWidth?: number;
};

export function isPdfFile(name: string, mimeType = ''): boolean {
  return mimeType === 'application/pdf' || /\.pdf$/i.test(name);
}

async function renderPageToCanvas(page: pdfjs.PDFPageProxy, maxWidth: number): Promise<HTMLCanvasElement> {
  const baseViewport = page.getViewport({ scale: 1 });
  // Aim for crisp Chinese OCR while bounding memory use (about 1600px wide).
  const width = Math.min(Math.max(1200, maxWidth), 2000);
  const scale = Math.min(3, Math.max(1.2, width / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器无法创建 PDF 渲染画布');
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas;
}

/**
 * Import a PDF. Pages with a usable text layer go straight to the text parser;
 * image-only pages are rendered and OCR'd, and OCR failures are kept as
 * picture-question placeholders so no page silently disappears.
 */
export async function parsePdf(
  buffer: ArrayBuffer,
  sourceFile = '题库.pdf',
  options: ParsePdfOptions = {},
): Promise<ImportRow[]> {
  const { chapterName, onProgress, maxCanvasWidth = 1600 } = options;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    // Avoid the network for standard fonts; embedded fonts work offline.
    useSystemFonts: true,
  });
  const document = await loadingTask.promise;
  const totalPages = document.numPages;
  const rows: ImportRow[] = [];
  const pendingText: string[] = [];

  const flushText = () => {
    if (!pendingText.some((line) => line.trim())) {
      pendingText.length = 0;
      return;
    }
    onProgress?.({ stage: 'parsing', page: 1, totalPages });
    rows.push(...parseTextQuestions(pendingText.join('\n'), sourceFile, { chapterName }));
    pendingText.length = 0;
  };

  try {
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      onProgress?.({ stage: 'text', page: pageNumber, totalPages });
      const page = await document.getPage(pageNumber);
      let lines: string[] = [];
      try {
        const textContent = await page.getTextContent();
        lines = groupTextItemsIntoLines(rawPdfItemsToTextItems(textContent.items as RawPdfTextLike[]));
      } catch {
        lines = [];
      }

      if (hasUsableTextLayer(lines)) {
        pendingText.push(...lines, '');
        page.cleanup();
        continue;
      }

      // Image-only or very sparse page: try OCR on a rendered image.
      let canvas: HTMLCanvasElement | undefined;
      try {
        canvas = await renderPageToCanvas(page, maxCanvasWidth);
      } catch {
        canvas = undefined;
      }

      if (canvas) {
        let ocrText = '';
        try {
          onProgress?.({ stage: 'ocr', page: pageNumber, totalPages, detail: '正在加载离线 OCR 引擎…' });
          ocrText = await recognizeImage(canvas, (ocr) => {
            onProgress?.({
              stage: 'ocr',
              page: pageNumber,
              totalPages,
              detail: ocr.status,
              ratio: ocr.progress,
            });
          });
        } catch {
          ocrText = '';
        }
        const ocrLines = ocrText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (hasUsableTextLayer(ocrLines)) {
          pendingText.push(...ocrLines, '');
          page.cleanup();
          continue;
        }
        // OCR returned too little text: keep the rendered page as a picture
        // question and flush any text accumulated from earlier pages first.
        flushText();
        onProgress?.({ stage: 'fallback', page: pageNumber, totalPages });
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        const imageRows = parseTextQuestions(`[[FSIMAGE:0]]`, sourceFile, {
          chapterName,
          markerImages: [dataUrl],
        }).map((row) => ({ ...row, typeWasGuessed: true }));
        rows.push(...imageRows);
      }
      page.cleanup();
    }
    flushText();
  } finally {
    await document.destroy().catch(() => undefined);
  }
  return rows;
}
