import { create } from 'zustand';
import type { QuestionBank, QuestionItem } from '@/lib/load-questions';
import { shuffle } from '@/lib/load-questions';
import { shuffledIndices } from '@/lib/option-order';

export type PracticeMode = 'sequential' | 'random';
export type AnswersMap = Map<string, string[]>;
// 题目 key -> 选项乱序表（原始索引的排列）。
// 模块级非响应式 Map：渲染期间创建乱序不需要触发组件更新，
// 同一会话内保持稳定，随练习进度持久化。
export type DisplayOrdersMap = Map<string, number[]>;

const displayOrders: DisplayOrdersMap = new Map();

export function getDisplayOrders(): DisplayOrdersMap {
  return displayOrders;
}

export function ensureDisplayOrder(questionKey: string, optionCount: number): number[] {
  const existing = displayOrders.get(questionKey);
  if (existing && existing.length === optionCount) return existing;
  const next = shuffledIndices(optionCount);
  displayOrders.set(questionKey, next);
  return next;
}

function setDisplayOrders(orders: DisplayOrdersMap): void {
  displayOrders.clear();
  orders.forEach((v, k) => displayOrders.set(k, v));
}

export interface PracticeState {
  bank: QuestionBank | null;
  allQuestions: QuestionItem[];
  questions: QuestionItem[];
  currentIndex: number;
  answers: AnswersMap; // 已提交的答案（key = 题目 key）
  draft: string[]; // 当前题未提交的临时选择
  order: PracticeMode;
  showExplanation: boolean;
  isLoading: boolean;
}

export interface PracticeActions {
  loadBank: (bank: QuestionBank, questions: QuestionItem[]) => void;
  setOrder: (order: PracticeMode) => void;
  nextQuestion: () => void;
  prevQuestion: () => void;
  jumpToQuestion: (index: number) => void;
  setDraft: (selection: string[]) => void;
  submitDraft: () => void;
  toggleShowExplanation: () => void;
  reset: () => void;
  applySavedState: (saved: {
    order: PracticeMode;
    questions: QuestionItem[];
    answers: AnswersMap;
    displayOrders: DisplayOrdersMap;
    currentIndex: number;
    showExplanation: boolean;
  }) => void;
}

export type PracticeStore = PracticeState & PracticeActions;

const initialState: PracticeState = {
  bank: null,
  allQuestions: [],
  questions: [],
  currentIndex: 0,
  answers: new Map(),
  draft: [],
  order: 'sequential',
  showExplanation: true,
  isLoading: true,
};

export const usePracticeStore = create<PracticeStore>((set, get) => ({
  ...initialState,

  loadBank: (bank, questions) => {
    set({
      ...initialState,
      bank,
      allQuestions: questions,
      questions: questions, // Default to sequential
      isLoading: false,
    });
  },

  setOrder: (order) => {
    const { allQuestions } = get();
    const newQuestions = order === 'random' ? shuffle([...allQuestions]) : [...allQuestions];
    displayOrders.clear(); // 新一轮顺序 → 重新洗牌选项
    set({
      order,
      questions: newQuestions,
      currentIndex: 0,
      answers: new Map(),
      draft: [],
    });
  },

  nextQuestion: () => {
    set((state) => ({
      currentIndex: Math.min(state.currentIndex + 1, state.questions.length - 1),
      draft: [],
    }));
  },

  prevQuestion: () => {
    set((state) => ({
      currentIndex: Math.max(state.currentIndex - 1, 0),
      draft: [],
    }));
  },

  jumpToQuestion: (index) => {
    set((state) => ({
      currentIndex: Math.max(0, Math.min(index, state.questions.length - 1)),
      draft: [],
    }));
  },

  setDraft: (selection) => {
    const state = get();
    const q = state.questions[state.currentIndex];
    if (!q) return;
    const key = String(q.id || q.codes?.J || `pos:${state.currentIndex}`);
    if (state.answers.has(key)) return; // 已提交，不可再改
    set({ draft: selection });
  },

  submitDraft: () => {
    const state = get();
    const q = state.questions[state.currentIndex];
    if (!q || state.draft.length === 0) return;
    const key = String(q.id || q.codes?.J || `pos:${state.currentIndex}`);
    set({
      answers: new Map(state.answers).set(key, [...state.draft]),
      draft: [],
    });
  },

  toggleShowExplanation: () => {
    set((state) => ({ showExplanation: !state.showExplanation }));
  },

  applySavedState: (saved) => {
    setDisplayOrders(saved.displayOrders);
    set({
      order: saved.order,
      questions: saved.questions,
      answers: saved.answers,
      currentIndex: saved.currentIndex,
      showExplanation: saved.showExplanation,
      draft: [],
    });
  },

  reset: () => {
    displayOrders.clear();
    set(initialState);
  },
}));
