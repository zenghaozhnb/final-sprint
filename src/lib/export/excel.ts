import * as XLSX from 'xlsx';
import type { Attempt, Chapter, Question, Subject } from '../../types';
import { QUESTION_TYPE_LABEL, formatAnswer } from '../grading';
import { formatDate, formatDateTime } from '../format';

export const WRONG_BOOK_SHEET = '错题本';
export const WRONG_BOOK_HEADERS = [
  '序号',
  '科目',
  '章节',
  '题型',
  '题干',
  '选项A',
  '选项B',
  '选项C',
  '选项D',
  '选项E',
  '选项F',
  '选项G',
  '选项H',
  '正确答案',
  '错误次数',
  '订正状态',
  '最近错误时间',
  '你的错误答案',
  '是否已完全掌握',
  '不确定标记',
  '解析',
] as const;

export interface WrongBookSource {
  questions: Question[];
  attempts: Attempt[];
  subjects: Subject[];
  chapters: Chapter[];
  now?: number;
}

function statusLabel(question: Question): string {
  if (question.wrongCount <= 0) return '未错';
  return question.wrongStatus === 'corrected' ? '已订正' : '待订正';
}

function latestWrongResponse(question: Question, attempts: Attempt[]): string {
  const latest = attempts
    .filter((attempt) => attempt.questionId === question.id && attempt.result !== 'correct')
    .sort((left, right) => right.createdAt - left.createdAt)[0];
  if (latest && latest.response.some((value) => value.trim())) {
    return formatAnswer(question, latest.response);
  }
  return question.lastWrongAnswer ?? '';
}

/** Stable printed order: subject → chapter → higher wrong frequency first. */
export function sortWrongBookQuestions(
  questions: Question[],
  subjects: Subject[],
  chapters: Chapter[],
): Question[] {
  const subjectOrder = new Map(subjects.map((subject) => [subject.id, subject.order]));
  const chapterOrder = new Map(chapters.map((chapter) => [chapter.id, chapter.order]));
  return [...questions].sort((left, right) => {
    const leftSubject = subjectOrder.get(left.subjectId) ?? 9999;
    const rightSubject = subjectOrder.get(right.subjectId) ?? 9999;
    if (leftSubject !== rightSubject) return leftSubject - rightSubject;
    const leftChapter = left.chapterId ? (chapterOrder.get(left.chapterId) ?? 9998) : 9999;
    const rightChapter = right.chapterId ? (chapterOrder.get(right.chapterId) ?? 9998) : 9999;
    if (leftChapter !== rightChapter) return leftChapter - rightChapter;
    if (right.wrongCount !== left.wrongCount) return right.wrongCount - left.wrongCount;
    return (right.lastWrongAt ?? 0) - (left.lastWrongAt ?? 0) || left.id.localeCompare(right.id);
  });
}

export function buildWrongBookWorkbook({
  questions,
  attempts,
  subjects,
  chapters,
  now = Date.now(),
}: WrongBookSource): XLSX.WorkBook {
  const subjectMap = new Map(subjects.map((subject) => [subject.id, subject.name]));
  const chapterMap = new Map(chapters.map((chapter) => [chapter.id, chapter.name]));
  const ordered = sortWrongBookQuestions(questions, subjects, chapters);
  const rows: Array<Array<string | number>> = [];
  ordered.forEach((question, index) => {
    const options = Object.fromEntries(question.options.map((option) => [option.id.toUpperCase(), option.text]));
    rows.push([
      index + 1,
      subjectMap.get(question.subjectId) ?? '未命名科目',
      question.chapterId ? (chapterMap.get(question.chapterId) ?? '未分章') : '未分章',
      QUESTION_TYPE_LABEL[question.type],
      question.stem,
      options.A ?? '',
      options.B ?? '',
      options.C ?? '',
      options.D ?? '',
      options.E ?? '',
      options.F ?? '',
      options.G ?? '',
      options.H ?? '',
      formatAnswer(question, question.answer),
      question.wrongCount,
      statusLabel(question),
      question.lastWrongAt ? formatDateTime(question.lastWrongAt) : '',
      latestWrongResponse(question, attempts),
      question.mastered ? '是' : '否',
      question.uncertain ? '是' : '否',
      question.analysis ?? '',
    ]);
  });

  const sheet = XLSX.utils.aoa_to_sheet([[...WRONG_BOOK_HEADERS], ...rows]);
  sheet['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 18 },
    { wch: 10 },
    { wch: 56 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 22 },
    { wch: 10 },
    { wch: 10 },
    { wch: 18 },
    { wch: 26 },
    { wch: 16 },
    { wch: 12 },
    { wch: 48 },
  ];
  if (rows.length > 0) {
    sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: WRONG_BOOK_HEADERS.length - 1 } }) };
  }

  const totalWrongEvents = ordered.reduce((sum, question) => sum + question.wrongCount, 0);
  const pending = ordered.filter((question) => question.wrongCount > 0 && question.wrongStatus === 'pending').length;
  const corrected = ordered.filter((question) => question.wrongCount > 0 && question.wrongStatus === 'corrected').length;
  const summaryRows: Array<Array<string | number>> = [
    ['大学生期末刷刷计划 · 错题本'],
    ['导出时间', formatDateTime(now)],
    ['错题数量', ordered.length],
    ['待订正', pending],
    ['已订正', corrected],
    ['累计错误次数（含部分正确）', totalWrongEvents],
    [],
    ['说明', '「错题本」工作表记录导出时每道错题的错误次数、订正状态和最近一次错误答案。'],
    ['', '“已订正”的题目仍会保留在错题本中；错误次数是累计值，不会因为订正而清零。'],
    ['', '空白单元格表示该字段没有内容。部分填空题的多个可接受答案用“ / ”分隔。'],
  ];
  const summary = XLSX.utils.aoa_to_sheet(summaryRows);
  summary['!cols'] = [{ wch: 30 }, { wch: 82 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, WRONG_BOOK_SHEET);
  XLSX.utils.book_append_sheet(workbook, summary, '导出摘要');
  return workbook;
}

export function wrongBookFileName(now = Date.now()): string {
  return `错题本-${formatDate(now)}.xlsx`;
}
