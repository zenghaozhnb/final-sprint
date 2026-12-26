import type { Attempt, Chapter, Question, ReciteEvent, Subject } from '../src/types';

export function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: 'q1',
    subjectId: 's1',
    chapterId: 'c1',
    type: 'single',
    stem: '示例题干',
    options: [
      { id: 'A', text: '选项一' },
      { id: 'B', text: '选项二' },
    ],
    answer: ['A'],
    uncertain: false,
    mastered: false,
    wrongCount: 0,
    wrongStatus: 'none',
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

export function makeAttempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: `a-${Math.random()}`,
    questionId: 'q1',
    subjectId: 's1',
    chapterId: 'c1',
    mode: 'practice',
    context: '顺序练习',
    questionStem: '示例题干',
    response: ['A'],
    result: 'correct',
    createdAt: 1000,
    ...overrides,
  };
}

export function makeReciteEvent(overrides: Partial<ReciteEvent> = {}): ReciteEvent {
  return {
    id: `r-${Math.random()}`,
    questionId: 'q1',
    subjectId: 's1',
    chapterId: 'c1',
    rating: 'know',
    createdAt: 1000,
    ...overrides,
  };
}

export function makeSubject(overrides: Partial<Subject> = {}): Subject {
  return {
    id: 's1',
    name: '示例科目',
    color: '#147d67',
    order: 0,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

export function makeChapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: 'c1',
    subjectId: 's1',
    name: '第一章',
    order: 0,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}
