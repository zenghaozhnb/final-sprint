import { parseTextQuestions, type ImportRow } from './textParser';
import { parseSpreadsheet } from './sheet';
import { isRowValid } from './validation';
import { countMeaningfulChars } from './pdfText';

export type ImportKind = 'sheet' | 'text' | 'docx' | 'pptx' | 'pdf' | 'image';

export interface ImportProgress {
  stage: 'reading' | 'parsing' | 'ocr' | 'fallback' | 'done';
  message: string;
  ratio?: number;
}

export interface ParseImportFileOptions {
  chapterName?: string;
  onProgress?: (progress: ImportProgress) => void;
}

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];

export function getImportKind(fileName: string, mimeType = ''): ImportKind | null {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (['xlsx', 'xls', 'csv', 'tsv'].includes(extension)) return 'sheet';
  if (extension === 'txt' || mimeType === 'text/plain') return 'text';
  if (extension === 'docx' || mimeType.includes('wordprocessingml')) return 'docx';
  if (extension === 'pptx' || mimeType.includes('presentationml')) return 'pptx';
  if (extension === 'pdf' || mimeType === 'application/pdf') return 'pdf';
  if (IMAGE_EXTENSIONS.includes(extension) || mimeType.startsWith('image/')) return 'image';
  return null;
}

export const SUPPORTED_IMPORT_ACCEPT =
  '.xlsx,.xls,.csv,.tsv,.txt,.docx,.pptx,.pdf,.png,.jpg,.jpeg,.webp,.bmp,.gif';

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('无法读取图片文件'));
    reader.readAsDataURL(file);
  });
}

/** A full-page screenshot used as an ungradable placeholder that can be corrected later. */
function pictureRowFromDataUrl(dataUrl: string, fileName: string, chapterName?: string): ImportRow[] {
  return parseTextQuestions('[[FSIMAGE:0]]', fileName, { markerImages: [dataUrl], chapterName }).map((row) => ({
    ...row,
    typeWasGuessed: true,
  }));
}

async function parseImageFile(
  file: File,
  options: ParseImportFileOptions,
): Promise<ImportRow[]> {
  const { chapterName, onProgress } = options;
  onProgress?.({ stage: 'ocr', message: '正在准备整题图片…' });
  const dataUrl = await fileToDataUrl(file);
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
    return pictureRowFromDataUrl(dataUrl, file.name, chapterName);
  }
  try {
    const { recognizeImage } = await import('./ocr');
    const text = await recognizeImage(file, (progress) => {
      onProgress?.({
        stage: 'ocr',
        message: `正在识别图片文字… ${progress.status}`,
        ratio: progress.progress,
      });
    });
    if (countMeaningfulChars([text]) >= 4) {
      const rows = parseTextQuestions(text, file.name, { chapterName });
      if (rows.some((row) => isRowValid(row))) return rows;
    }
  } catch {
    // Fall through to keeping the whole picture as a picture-question placeholder.
  }
  onProgress?.({ stage: 'fallback', message: '文字识别结果不可靠，已保留原图作为待补全题目' });
  return pictureRowFromDataUrl(dataUrl, file.name, chapterName);
}

/**
 * Parse any supported import file into editable ImportRows. Heavy parsers
 * (mammoth, JSZip, pdf.js, Tesseract) are loaded only when that format is used.
 */
export async function parseImportFile(file: File, options: ParseImportFileOptions = {}): Promise<ImportRow[]> {
  const kind = getImportKind(file.name, file.type);
  if (!kind) {
    throw new Error(`暂不支持「${file.name}」这种格式，请使用 Excel、Word、PPT、PDF 或图片。`);
  }
  const { chapterName, onProgress } = options;
  onProgress?.({ stage: 'reading', message: `正在读取《${file.name}》…` });
  if (kind === 'image') return parseImageFile(file, options);

  const buffer = await file.arrayBuffer();
  onProgress?.({ stage: 'parsing', message: '正在识别题目文字…' });
  if (kind === 'sheet') {
    const rows = parseSpreadsheet(buffer, file.name, { chapterName });
    onProgress?.({ stage: 'done', message: `已识别 ${rows.length} 道题` });
    return rows;
  }
  if (kind === 'text') {
    const text = new TextDecoder('utf-8').decode(buffer).replace(/^\ufeff/, '');
    const rows = parseTextQuestions(text, file.name, { chapterName });
    onProgress?.({ stage: 'done', message: `已识别 ${rows.length} 道题` });
    return rows;
  }
  if (kind === 'docx') {
    const { parseDocx } = await import('./docx');
    const rows = await parseDocx(buffer, file.name, { chapterName });
    onProgress?.({ stage: 'done', message: `已识别 ${rows.length} 道题` });
    return rows;
  }
  if (kind === 'pptx') {
    const { parsePptx } = await import('./pptx');
    const rows = await parsePptx(buffer, file.name, { chapterName });
    onProgress?.({ stage: 'done', message: `已识别 ${rows.length} 道题` });
    return rows;
  }
  const { parsePdf } = await import('./pdf');
  const rows = await parsePdf(buffer, file.name, {
    chapterName,
    onProgress: (progress) => {
      if (progress.stage === 'ocr') {
        onProgress?.({
          stage: 'ocr',
          message: `第 ${progress.page}/${progress.totalPages} 页：${progress.detail ?? '正在离线识别…'}`,
          ratio: progress.ratio,
        });
      } else if (progress.stage === 'fallback') {
        onProgress?.({
          stage: 'fallback',
          message: `第 ${progress.page}/${progress.totalPages} 页以图片题保留，可在校对时补全`,
        });
      } else if (progress.stage === 'text' || progress.stage === 'reading') {
        onProgress?.({
          stage: 'parsing',
          message: `正在读取第 ${progress.page}/${progress.totalPages} 页…`,
          ratio: progress.totalPages > 0 ? progress.page / progress.totalPages : undefined,
        });
      } else if (progress.stage === 'parsing') {
        onProgress?.({ stage: 'parsing', message: '正在整理 PDF 中的题目…' });
      }
    },
  });
  onProgress?.({ stage: 'done', message: `已识别 ${rows.length} 道题` });
  return rows;
}
