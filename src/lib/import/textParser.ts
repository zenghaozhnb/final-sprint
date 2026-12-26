import type { Option, QuestionType } from '../../types';

/** One editable row shown in the import preview. */
export interface ImportRow {
  id: string;
  sourceFile: string;
  chapterName: string;
  type: QuestionType;
  typeWasGuessed: boolean;
  stem: string;
  options: Option[];
  answer: string[];
  analysis: string;
  images: string[];
}

export interface ParseTextOptions {
  chapterName?: string;
  /** Data URLs indexed by the [[FSIMAGE:n]] markers inserted by DOCX/PPTX parsers. */
  markerImages?: string[];
}

interface ParsedBlock {
  explicitType?: QuestionType;
  stem: string;
  options: Option[];
  answerRaw: string;
  analysis: string;
  images: string[];
  lines: string[];
}

type ParseState = 'stem' | 'option' | 'analysis' | 'tail' | 'none';

const TYPE_LABELS: Array<[RegExp, QuestionType]> = [
  [/^(?:单项?选择(?:题)?|单选题|单选|选择题)$/, 'single'],
  [/^(?:多项?选择(?:题)?|多选题|多选|不定项选择(?:题)?|不定项)$/, 'multiple'],
  [/^(?:判断(?:题)?|正误题|对错题)$/, 'judge'],
  [/^(?:填空(?:题)?|填空题)$/, 'blank'],
];

const TYPE_WORD = '(?:单项?选择(?:题)?|单选题|单选|选择题|多项?选择(?:题)?|多选题|多选|不定项选择(?:题)?|不定项|判断(?:题)?|正误题|对错题|填空(?:题)?)';
const TYPE_HEADING_RE = new RegExp(
  `^\\s*(?:[一二三四五六七八九十]+\\s*[、.．]\\s*${TYPE_WORD}|[【\\[（(]\\s*${TYPE_WORD}\\s*[】\\]）)]|${TYPE_WORD})\\s*(?:[（(][^）)]*[）)])?\\s*[：:。.、]?\\s*$`,
);
const INLINE_TYPE_RE = new RegExp(
  `^\\s*(?:[【\\[（(]\\s*(${TYPE_WORD})\\s*[】\\]）)])\\s*(.*)$`,
);
const TRAILING_TYPE_RE = new RegExp(
  `\\s*[（(【\\[]\\s*(${TYPE_WORD})\\s*[）)】\\]]\\s*$`,
);
const MAJOR_HEADING_RE = /^[一二三四五六七八九十]+\s*[、.．]\s*\S/;
const NUMBER_RE = /^(?:第\s*)?(\d{1,4})\s*(?:[.．](?!\d)|[、:：)）]|题\s*[.．、:：]?)\s*(.*)$/;
const PAREN_NUMBER_RE = /^[（(]\s*(\d{1,4})\s*[)）]\s*(.*)$/;
const OPTION_RE = /^(?:[（(]\s*([A-Ha-h])\s*[)）]|([A-Ha-h])\s*[.、．:：)）])\s*(.*)$/;
const IMAGE_MARKER_RE = /^\[\[FSIMAGE:(\d+)\]\]$/;
const ANSWER_RE = /^(?:【\s*(?:正确|参考|标准)?答案\s*】|(?:(?:正确|参考|标准)?答案|答)\s*[:：]|(?:正确|参考|标准)?答案\s+)\s*(.*)$/;
const ANALYSIS_RE = /^(?:【\s*(?:答案)?解析\s*】|(?:(?:答案)?解析|解答)\s*[:：])\s*(.*)$/;
const INLINE_ANSWER_MARKER_RE = /(?:【\s*(?:正确|参考|标准)?答案\s*】|(?:(?:正确|参考|标准)?答案|答)\s*[:：])/;
const INLINE_FIRST_OPTION_RE = /(^|[\s？?：:；;。])([Aa])\s*[.、．:：)）]\s*/;
const LATER_OPTION_RE = /[Bb]\s*[.、．:：)）]/;

let rowCounter = 0;
export function newImportRowId(): string {
  rowCounter += 1;
  return `row_${Date.now().toString(36)}_${rowCounter}`;
}

export function typeFromLabel(label: string): QuestionType | undefined {
  const cleaned = label.replace(/\s+/g, '');
  return TYPE_LABELS.find(([pattern]) => pattern.test(cleaned))?.[1];
}

function imageMarkerIndex(line: string): number | null {
  const match = IMAGE_MARKER_RE.exec(line.trim());
  return match ? Number(match[1]) : null;
}

function isQuestionStart(line: string): { number: string; rest: string } | null {
  const match = NUMBER_RE.exec(line) ?? PAREN_NUMBER_RE.exec(line);
  if (!match) return null;
  return { number: match[1], rest: match[2] };
}

/** Split "A. 甲 B. 乙 C. 丙" into separate option fragments. */
function splitOptionLine(line: string): string[] {
  const first = OPTION_RE.exec(line.trim());
  if (!first) return [line];
  const marker = first[1] ?? first[2];
  const body = first[3] ?? '';
  // Only uppercase B-H continue an inline option list; lowercase letters often
  // occur inside normal text ("vitamin b.") and would be split by mistake.
  if (marker.toUpperCase() >= 'H') return [line];
  const continued = new RegExp(`\\s+(?=[${nextLetters(marker)}]\\s*[.、．:：])`);
  const parts = body.split(continued);
  if (parts.length === 1) return [line];
  const label = first[1] ? `（${marker.toUpperCase()}）` : `${marker.toUpperCase()}．`;
  const rebuilt = [label + parts[0], ...parts.slice(1).map((part) => part.trim())];
  return rebuilt;
}

function nextLetters(marker: string): string {
  const start = marker.toUpperCase().charCodeAt(0) + 1;
  let letters = '';
  for (let code = start; code <= 'H'.charCodeAt(0); code += 1) letters += String.fromCharCode(code);
  return letters;
}

function cleanStemStrayType(stem: string): { stem: string; type?: QuestionType; hadType: boolean } {
  const trailing = TRAILING_TYPE_RE.exec(stem);
  if (trailing) {
    return {
      stem: stem.slice(0, trailing.index).trim(),
      type: typeFromLabel(trailing[1]),
      hadType: true,
    };
  }
  return { stem, hadType: false };
}

function joinStem(current: string, extra: string): string {
  if (!current) return extra;
  if (!extra) return current;
  return `${current}\n${extra}`;
}

function judgeValue(raw: string): 'A' | 'B' | null {
  const value = raw.replace(/[。.；;\s]/g, '').toUpperCase();
  if (['对', '√', '✓', '✔', '正确', 'T', 'TRUE', 'Y', 'YES', '是', 'A'].includes(value)) return 'A';
  if (['错', '×', '✕', '✗', '✘', '错误', 'F', 'FALSE', 'N', 'NO', '否', 'B'].includes(value)) return 'B';
  return null;
}

function isJudgeKeyword(raw: string): boolean {
  const value = raw.replace(/[。.；;\s]/g, '').toUpperCase();
  return ['对', '错', '√', '×', '✓', '✕', '✗', '✘', '✔', '正确', '错误', 'T', 'F', 'TRUE', 'FALSE', 'Y', 'N', 'YES', 'NO', '是', '否'].includes(value);
}

function choiceLetters(raw: string): string[] {
  const cleaned = raw.replace(/[。.；;]+$/g, '').trim();
  const direct = cleaned.match(/^[A-Ha-h](?:[\s,，、;；/|]*[A-Ha-h])*$/);
  if (!direct) return [];
  const letters = Array.from(new Set(cleaned.toUpperCase().match(/[A-H]/g) ?? []));
  return letters.sort();
}

function blankAnswers(raw: string): string[] {
  return raw
    .split(/[|｜]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function resolveType(
  block: ParsedBlock,
  sectionType: QuestionType | undefined,
): { type: QuestionType; guessed: boolean; answer: string[] } {
  const explicit = block.explicitType ?? sectionType;
  const letters = choiceLetters(block.answerRaw);

  if (explicit === 'judge') {
    return { type: 'judge', guessed: false, answer: judgeValue(block.answerRaw) ? [judgeValue(block.answerRaw)!] : [] };
  }
  if (explicit === 'blank') {
    return { type: 'blank', guessed: false, answer: blankAnswers(block.answerRaw) };
  }
  if (explicit === 'multiple') {
    return { type: 'multiple', guessed: false, answer: letters };
  }
  if (explicit === 'single') {
    return { type: 'single', guessed: false, answer: letters };
  }

  if (block.options.length > 0) {
    return { type: letters.length > 1 ? 'multiple' : 'single', guessed: true, answer: letters };
  }
  if (isJudgeKeyword(block.answerRaw)) {
    return { type: 'judge', guessed: true, answer: [judgeValue(block.answerRaw)!] };
  }
  return { type: 'blank', guessed: true, answer: blankAnswers(block.answerRaw) };
}

function blockToRow(
  block: ParsedBlock,
  sectionType: QuestionType | undefined,
  sourceFile: string,
  chapterName: string,
  inheritedType: { type: QuestionType; guessed: boolean } | undefined,
): ImportRow {
  const resolved = resolveType(block, inheritedType ? undefined : sectionType);
  const type = inheritedType?.type ?? resolved.type;
  const guessed = inheritedType?.guessed ?? resolved.guessed;

  let options = block.options.map((option) => ({ ...option }));
  let answer = inheritedType ? resolveAnswerForType(block.answerRaw, type) : resolved.answer;
  if (type === 'judge') {
    options = [
      { id: 'A', text: '正确' },
      { id: 'B', text: '错误' },
    ];
    if (answer.length === 0 && block.answerRaw) answer = judgeValue(block.answerRaw) ? [judgeValue(block.answerRaw)!] : [];
  }
  if (type === 'single' || type === 'multiple') {
    if (answer.length === 0) answer = choiceLetters(block.answerRaw);
  }
  return {
    id: newImportRowId(),
    sourceFile,
    chapterName,
    type,
    typeWasGuessed: guessed,
    stem: block.stem.trim(),
    options,
    answer,
    analysis: block.analysis.trim(),
    images: [...block.images],
  };
}

export function resolveAnswerForType(raw: string, type: QuestionType): string[] {
  if (type === 'blank') return blankAnswers(raw);
  if (type === 'judge') return judgeValue(raw) ? [judgeValue(raw)!] : [];
  return choiceLetters(raw);
}

function emptyBlock(): ParsedBlock {
  return { stem: '', options: [], answerRaw: '', analysis: '', images: [], lines: [] };
}

/** Pull options / answer that teachers often put on the same line as the stem. */
function expandInlineQuestionLines(lines: string[]): string[] {
  const expanded: string[] = [];
  for (const line of lines) {
    const start = isQuestionStart(line);
    if (!start) {
      expanded.push(line);
      continue;
    }
    const prefix = line.slice(0, line.length - start.rest.length);
    let content = start.rest;
    const trailing: string[] = [];
    const answerIndex = content.search(INLINE_ANSWER_MARKER_RE);
    if (answerIndex > 0) {
      trailing.push(content.slice(answerIndex).trim());
      content = content.slice(0, answerIndex).trimEnd();
    }
    let stem = content;
    let optionLine = '';
    const optionMatch = INLINE_FIRST_OPTION_RE.exec(content);
    if (optionMatch) {
      const after = content.slice(optionMatch.index + optionMatch[1].length);
      if (LATER_OPTION_RE.test(after)) {
        const keep = optionMatch[1].trim();
        stem = `${content.slice(0, optionMatch.index)}${keep ? optionMatch[1] : ''}`.trimEnd();
        optionLine = after.trim();
      }
    }
    expanded.push(`${prefix}${stem}`.trimEnd());
    if (optionLine) expanded.push(optionLine);
    expanded.push(...trailing);
  }
  return expanded;
}

function parseNumbered(
  rawLines: string[],
  sourceFile: string,
  chapterName: string,
  markerImages: string[],
): ImportRow[] {
  const rows: ImportRow[] = [];
  let sectionType: QuestionType | undefined;
  let block: ParsedBlock | null = null;
  let state: ParseState = 'none';
  const pendingImages: string[] = [];

  const addImage = (src: string) => {
    if (!src) return;
    if (block) block.images.push(src);
    else pendingImages.push(src);
  };

  const commit = () => {
    if (!block) return;
    const meaningful = block.stem.trim() || block.options.length > 0 || block.answerRaw || block.images.length > 0;
    if (meaningful) {
      rows.push(blockToRow(block, sectionType, sourceFile, chapterName, undefined));
    }
    block = null;
    state = 'none';
  };

  for (const original of rawLines) {
    const line = original.trim();
    if (!line) continue;

    const imageIndex = imageMarkerIndex(line);
    if (imageIndex !== null) {
      addImage(markerImages[imageIndex] ?? '');
      continue;
    }

    // A type heading is also a question-section marker, not question content.
    if (TYPE_HEADING_RE.test(line)) {
      commit();
      const label = new RegExp(TYPE_WORD).exec(line)?.[0] ?? line;
      sectionType = typeFromLabel(label);
      continue;
    }

    const start = isQuestionStart(line);
    if (start) {
      commit();
      block = emptyBlock();
      if (pendingImages.length > 0) {
        block.images.push(...pendingImages.splice(0));
      }
      let rest = start.rest.trim();
      const inline = INLINE_TYPE_RE.exec(rest);
      if (inline) {
        block.explicitType = typeFromLabel(inline[1]);
        rest = inline[2].trim();
      }
      const trailing = cleanStemStrayType(rest);
      if (trailing.hadType) {
        block.explicitType = trailing.type;
        rest = trailing.stem;
      }
      block.stem = rest;
      block.lines.push(rest);
      state = rest ? 'stem' : 'none';
      continue;
    }

    if (MAJOR_HEADING_RE.test(line)) {
      // A non-type chapter/section heading; the next section starts fresh.
      commit();
      sectionType = undefined;
      continue;
    }

    const answer = ANSWER_RE.exec(line);
    if (answer) {
      if (block) {
        block.answerRaw = answer[1].trim();
        block.lines.push(line);
        state = 'tail';
      }
      continue;
    }

    const analysis = ANALYSIS_RE.exec(line);
    if (analysis && block) {
      block.analysis = joinStem(block.analysis, analysis[1].trim());
      block.lines.push(line);
      state = 'analysis';
      continue;
    }

    if (!block) continue;

    // Options may be grouped on one line.
    const optionFragments = splitOptionLine(line);
    const firstOption = OPTION_RE.exec(optionFragments[0]);
    if (firstOption) {
      for (const fragment of optionFragments) {
        const match = OPTION_RE.exec(fragment.trim());
        if (!match) continue;
        const letter = (match[1] ?? match[2]).toUpperCase();
        const text = (match[3] ?? '').trim();
        const existing = block.options.find((option) => option.id === letter);
        if (existing) existing.text = joinStem(existing.text, text);
        else block.options.push({ id: letter, text });
      }
      block.lines.push(line);
      state = 'option';
      continue;
    }

    if (state === 'analysis') {
      block.analysis = joinStem(block.analysis, line);
    } else if (state === 'option' && block.options.length > 0) {
      block.options[block.options.length - 1].text = joinStem(block.options[block.options.length - 1].text, line);
    } else if (state !== 'tail') {
      // Before the first option, everything is part of the stem. Inline type
      // tags such as "（多选）" can occur anywhere in the first paragraph.
      const inline = INLINE_TYPE_RE.exec(line);
      if (inline) {
        block.explicitType = typeFromLabel(inline[1]);
        block.stem = joinStem(block.stem, inline[2].trim());
      } else {
        block.stem = joinStem(block.stem, line);
      }
      state = 'stem';
    }
    block.lines.push(line);
  }
  commit();
  return rows;
}

function parseUnnumbered(
  rawLines: string[],
  sourceFile: string,
  chapterName: string,
  markerImages: string[],
): ImportRow[] {
  const chunks: string[][] = [];
  let current: string[] = [];
  for (const original of rawLines) {
    const line = original.trim();
    if (!line) {
      if (current.length > 0) {
        chunks.push(current);
        current = [];
      }
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) chunks.push(current);
  if (chunks.length === 0) return [];

  // If a single unnumbered block clearly contains several answer lines, split
  // again after each answer/analysis tail. This covers DOCX paragraphs that
  // lost their question numbers but still carry 【答案】 lines.
  const answerLineCount = chunks[0].filter((line) => ANSWER_RE.test(line)).length;
  const splitChunks: string[][] = [];
  if (chunks.length === 1 && answerLineCount > 1) {
    let piece: string[] = [];
    for (const line of chunks[0]) {
      piece.push(line);
      if (ANSWER_RE.test(line)) {
        splitChunks.push(piece);
        piece = [];
      }
    }
    if (piece.length > 0) {
      if (splitChunks.length > 0) splitChunks[splitChunks.length - 1].push(...piece);
      else splitChunks.push(piece);
    }
  } else {
    splitChunks.push(...chunks);
  }
  if (chunks.length === 1 && answerLineCount <= 1) {
    // Prefer original single block so continuation lines are not broken further.
    splitChunks.splice(0, splitChunks.length, chunks[0]);
  }
  if (chunks.length > 1) {
    splitChunks.splice(0, splitChunks.length, ...chunks);
  }

  return splitChunks
    .map((chunk) => parseOneUnnumbered(chunk, sourceFile, chapterName, markerImages))
    .filter((row): row is ImportRow => Boolean(row));
}

function parseOneUnnumbered(
  lines: string[],
  sourceFile: string,
  chapterName: string,
  markerImages: string[],
): ImportRow | null {
  const block = emptyBlock();
  let state: ParseState = 'none';
  for (const line of lines) {
    const imageIndex = imageMarkerIndex(line);
    if (imageIndex !== null) {
      const src = markerImages[imageIndex];
      if (src) block.images.push(src);
      continue;
    }
    const answer = ANSWER_RE.exec(line);
    if (answer) {
      block.answerRaw = answer[1].trim();
      state = 'tail';
      block.lines.push(line);
      continue;
    }
    const analysis = ANALYSIS_RE.exec(line);
    if (analysis) {
      block.analysis = joinStem(block.analysis, analysis[1].trim());
      state = 'analysis';
      block.lines.push(line);
      continue;
    }
    const fragments = splitOptionLine(line);
    const firstOption = OPTION_RE.exec(fragments[0]);
    if (firstOption) {
      for (const fragment of fragments) {
        const match = OPTION_RE.exec(fragment.trim());
        if (!match) continue;
        const letter = (match[1] ?? match[2]).toUpperCase();
        const text = (match[3] ?? '').trim();
        if (!block.options.some((option) => option.id === letter)) block.options.push({ id: letter, text });
      }
      state = 'option';
      block.lines.push(line);
      continue;
    }
    if (state === 'analysis') {
      block.analysis = joinStem(block.analysis, line);
    } else if (state === 'option' && block.options.length > 0) {
      block.options[block.options.length - 1].text = joinStem(block.options[block.options.length - 1].text, line);
    } else if (state !== 'tail') {
      const inline = INLINE_TYPE_RE.exec(line);
      if (inline) {
        block.explicitType = typeFromLabel(inline[1]);
        block.stem = joinStem(block.stem, inline[2].trim());
      } else {
        block.stem = joinStem(block.stem, line);
      }
      state = 'stem';
    }
    block.lines.push(line);
  }
  if (!block.stem.trim() && block.options.length === 0 && block.images.length === 0) return null;
  return blockToRow(block, undefined, sourceFile, chapterName, undefined);
}

/**
 * Parse numbered or blank-line-separated questions from plain text.
 * This is shared by paste import, DOCX/PPTX extraction and OCR/PDF text.
 */
export function parseTextQuestions(
  text: string,
  sourceFile = '粘贴文本',
  options: ParseTextOptions = {},
): ImportRow[] {
  const chapterName = options.chapterName ?? '';
  const markerImages = options.markerImages ?? [];
  const rawLines = text
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\u3000/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\t/g, ' ').trim());

  const numbered = parseNumbered(expandInlineQuestionLines(rawLines), sourceFile, chapterName, markerImages);
  if (numbered.length > 0) return numbered;
  return parseUnnumbered(rawLines, sourceFile, chapterName, markerImages);
}
