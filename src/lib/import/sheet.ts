import * as XLSX from 'xlsx';
import type { Option, QuestionType } from '../../types';
import {
  newImportRowId,
  resolveAnswerForType,
  typeFromLabel,
  type ImportRow,
} from './textParser';

export const TEMPLATE_HEADERS = ['题型', '题干', '选项A', '选项B', '选项C', '选项D', '答案', '章节', '解析'] as const;
export const TEMPLATE_SHEET = '题目';
export const TEMPLATE_FILENAME = '大学生期末刷刷计划-导入模板.xlsx';

type ColumnKey = 'type' | 'stem' | 'answer' | 'chapter' | 'analysis' | `option:${string}`;

function headerKey(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-—/\\:：()（）[\]【】]/g, '');
}

function classifyHeader(raw: unknown): ColumnKey | null {
  const key = headerKey(raw);
  if (['题型', '类型', 'type', '题目类型'].includes(key)) return 'type';
  if (['题干', '题目', '问题', 'stem', 'question', '题目内容'].includes(key)) return 'stem';
  if (['答案', '正确答案', '参考答案', '标准答案', 'answer', 'key'].includes(key)) return 'answer';
  if (['章节', '章节名', '章节名称', '所属章节', '章', 'chapter', '章节/知识点'].includes(key)) return 'chapter';
  if (['解析', '答案解析', '题目解析', 'analysis', 'explanation'].includes(key)) return 'analysis';
  const option = /^(?:选项|option)?([a-f])(?:选项)?$/.exec(key);
  if (option) return `option:${option[1].toUpperCase()}`;
  return null;
}

function defaultColumn(index: number): ColumnKey | null {
  if (index === 0) return 'type';
  if (index === 1) return 'stem';
  if (index >= 2 && index <= 5) return `option:${String.fromCharCode(65 + index - 2)}`;
  if (index === 6) return 'answer';
  if (index === 7) return 'chapter';
  if (index === 8) return 'analysis';
  return null;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u00a0/g, ' ').trim();
}

function looksLikeJudge(raw: string): boolean {
  const value = raw.replace(/[。.；;\s]/g, '').toUpperCase();
  return ['对', '错', '√', '×', '✓', '✕', '✗', '✘', '✔', '正确', '错误', 'T', 'F', 'TRUE', 'FALSE', 'Y', 'N', 'YES', 'NO', '是', '否'].includes(value);
}

function inferType(options: Option[], answerRaw: string): QuestionType {
  if (options.length > 0) {
    const letters = answerRaw.toUpperCase().match(/[A-H]/g) ?? [];
    return new Set(letters).size > 1 ? 'multiple' : 'single';
  }
  if (looksLikeJudge(answerRaw)) return 'judge';
  return 'blank';
}

function rowFromCells(
  cells: unknown[],
  columns: Array<ColumnKey | null>,
  sourceFile: string,
  defaultChapter: string,
): ImportRow | null {
  const raw: Partial<Record<ColumnKey, string>> = {};
  columns.forEach((column, index) => {
    if (column) raw[column] = cellText(cells[index]);
  });
  const stem = raw.stem ?? '';
  const options: Option[] = [];
  for (const letter of ['A', 'B', 'C', 'D', 'E', 'F']) {
    const text = raw[`option:${letter}` as ColumnKey] ?? '';
    if (text) options.push({ id: letter, text });
  }
  const answerRaw = raw.answer ?? '';
  const chapterName = (raw.chapter ?? '').trim() || defaultChapter.trim();
  if (!stem && options.length === 0 && !answerRaw) return null;

  const explicitType = typeFromLabel(raw.type ?? '');
  const type = explicitType ?? inferType(options, answerRaw);
  const guessed = !explicitType;
  const isJudge = type === 'judge';
  const normalizedOptions: Option[] = isJudge
    ? [
        { id: 'A', text: '正确' },
        { id: 'B', text: '错误' },
      ]
    : type === 'blank'
      ? []
      : options;
  return {
    id: newImportRowId(),
    sourceFile,
    chapterName,
    type,
    typeWasGuessed: guessed,
    stem,
    options: normalizedOptions,
    answer: resolveAnswerForType(answerRaw, type),
    analysis: raw.analysis ?? '',
    images: [],
  };
}

function decodeCsvBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Text files exported on Chinese Windows are commonly GBK/GB18030.
    return new TextDecoder('gb18030').decode(bytes);
  }
}

export interface ParseSheetOptions {
  /** Used when a row's 章节 cell is blank. */
  chapterName?: string;
}

/**
 * Read .xlsx / .xls / .csv (UTF-8 or GB18030) / .tsv. Columns are matched by
 * header name; files without a recognizable header use the template order.
 */
export function parseSpreadsheet(
  buffer: ArrayBuffer,
  sourceFile = '题库.xlsx',
  options: ParseSheetOptions = {},
): ImportRow[] {
  const lower = sourceFile.toLowerCase();
  const isDelimitedText = lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt');
  const workbook = isDelimitedText
    ? XLSX.read(decodeCsvBuffer(buffer), { type: 'string' })
    : XLSX.read(new Uint8Array(buffer), { type: 'array' });
  const sheetName = workbook.SheetNames.find((name) => {
    const sheet = workbook.Sheets[name];
    return sheet && XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false }).length > 0;
  });
  if (!sheetName) return [];
  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false, blankrows: false });
  if (matrix.length === 0) return [];
  const headerRow = matrix[0].map((cell) => classifyHeader(cell));
  const recognized = new Set(headerRow.filter(Boolean)).size;
  const hasHeader = recognized >= 2 && (headerRow.includes('stem') || headerRow.includes('type') || headerRow.includes('answer'));
  const columns = hasHeader ? headerRow : matrix[0].map((_, index) => defaultColumn(index));
  const dataRows = hasHeader ? matrix.slice(1) : matrix;
  const rows: ImportRow[] = [];
  for (const cells of dataRows) {
    const row = rowFromCells(cells, columns, sourceFile, options.chapterName ?? '');
    if (row) rows.push(row);
  }
  return rows;
}

export function buildImportTemplateWorkbook(): XLSX.WorkBook {
  const rows: Array<Array<string | number>> = [
    [...TEMPLATE_HEADERS],
    ['单选题', '示例：下列哪个是质数？', '4', '7', '9', '10', 'B', '第一章', '7 只有 1 和它本身两个因数。'],
    ['多选题', '示例：以下哪些是编程语言？（多选）', 'TypeScript', 'HTML', 'Python', 'CSS', 'AC', '第一章', 'HTML 和 CSS 是标记/样式语言。'],
    ['判断题', '示例：TCP 是面向连接的协议。', '', '', '', '', '对', '第二章', ''],
    ['填空题', '示例：1919 年爆发了 ______ 运动。', '', '', '', '', '五四运动|五四', '第二章', '多个可接受答案用竖线 | 分隔。'],
  ];
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 10 }, { wch: 48 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 12 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(workbook, sheet, TEMPLATE_SHEET);
  const notes = [
    ['填写说明'],
    ['1', '“题型”可填：单选题 / 多选题 / 判断题 / 填空题；留空时会根据选项和答案推测。'],
    ['2', '选项写 A–D 四列，多选题有几个正确答案就填几个字母（例如 AC）；判断题答案可填 对/错、√/×、正确/错误。'],
    ['3', '填空题多个可接受答案请用竖线 | 分隔，例如：五四运动|五四。判分时忽略大小写、全半角与首尾空格。'],
    ['4', '“章节”可留空；同一科目里同名章节会自动合并。'],
    ['5', '“解析”可留空。第一行表头请保留，删除示例行后填入自己的题目即可。'],
    ['6', '图片题建议使用 Word（.docx）或 PPT（.pptx）导入，图片会随题目一并保留。'],
  ];
  const noteSheet = XLSX.utils.aoa_to_sheet(notes);
  noteSheet['!cols'] = [{ wch: 6 }, { wch: 100 }];
  XLSX.utils.book_append_sheet(workbook, noteSheet, '填写说明');
  return workbook;
}

/** An .xlsx byte array containing four worked examples plus a help sheet. */
export function buildImportTemplate(): Uint8Array {
  const workbook = buildImportTemplateWorkbook();
  const data = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(data);
}
