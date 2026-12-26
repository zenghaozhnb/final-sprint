import rawSample from './sample.json';
import type { Option, QuestionType } from '../types';

export interface SampleQuestion {
  chapter: string;
  type: QuestionType;
  stem: string;
  options: Option[];
  answer: string[];
  analysis?: string;
}

export interface SampleBank {
  subject: { name: string; color: string };
  chapters: { key: string; name: string }[];
  questions: SampleQuestion[];
}

export const SAMPLE_BANK = rawSample as unknown as SampleBank;
export const SAMPLE_SUBJECT_NAME = SAMPLE_BANK.subject.name;
export const SAMPLE_QUESTION_COUNT = rawSample.questions.length;
