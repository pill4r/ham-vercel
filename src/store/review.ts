import { create } from "zustand";
import type { QuestionItem } from "@/types/question";
import type { QuestionBankType } from "@/types/question-bank";
import type { GradeResponse, ReviewCardDto } from "@/types/review";
import type { AlgorithmId, Grade } from "@/lib/srs";
import type { SrsCardState } from "@/lib/srs";
import { applyGrade as srsApplyGrade, initialCardState } from "@/lib/srs";
import { questionKey } from "@/lib/question-key";
import { shuffledIndices } from "@/lib/option-order";
import { pendingGradeCount, submitGrade } from "@/lib/review-sync";

export const DEFAULT_DAILY_NEW = 20;

// 选项乱序表（模块级非响应式，会话内稳定；startSession 清空重新洗牌）
const displayOrders = new Map<string, number[]>();

export function ensureReviewDisplayOrder(key: string, optionCount: number): number[] {
  const existing = displayOrders.get(key);
  if (existing && existing.length === optionCount) return existing;
  const next = shuffledIndices(optionCount);
  displayOrders.set(key, next);
  return next;
}

export function getReviewDisplayOrder(key: string): number[] | undefined {
  return displayOrders.get(key);
}

export type ReviewPhase =
  | "boot" // 等待题库与进度加载
  | "ready" // 显示队列概览，等待开始
  | "answering" // 答题中
  | "graded" // 已判卷，等待评分
  | "finished" // 本轮结束
  | "error";

function arraysEqualUnordered(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

function dtoToSrs(card: ReviewCardDto): SrsCardState {
  return {
    state: card.state,
    easeFactor: card.easeFactor,
    stability: card.stability,
    difficulty: card.difficulty,
    intervalDays: card.intervalDays,
    learningStep: card.learningStep,
    dueAt: card.dueAt,
    reps: card.reps,
    lapses: card.lapses,
    lastReviewedAt: card.lastReviewedAt,
  };
}

interface SessionStats {
  answered: number;
  correct: number;
  grades: Record<Grade, number>;
}

const emptyStats = (): SessionStats => ({
  answered: 0,
  correct: 0,
  grades: { 1: 0, 2: 0, 3: 0, 4: 0 },
});

interface ReviewState {
  bank: QuestionBankType;
  allQuestions: QuestionItem[];
  cards: Map<string, ReviewCardDto>;
  algorithm: AlgorithmId; // 用户选择的调度算法（服务端返回，缓存兜底）
  phase: ReviewPhase;
  errorMsg: string | null;
  queue: string[]; // 待处理 question key
  queueIndex: number;
  queueTotal: number; // 本轮开场队列长度（进度条分母）
  selected: string[];
  lastCorrect: boolean | null;
  sessionStats: SessionStats;
  dailyNewLimit: number;
  offlineCount: number; // 待同步的离线评分数

  setup: (bank: QuestionBankType, questions: QuestionItem[]) => void;
  setCards: (cards: ReviewCardDto[]) => void;
  setAlgorithm: (algorithm: AlgorithmId) => void;
  setPhase: (phase: ReviewPhase) => void;
  setOfflineCount: (n: number) => void;
  setDailyNewLimit: (n: number) => void;
  setError: (msg: string) => void;
  currentQuestion: () => QuestionItem | null;
  startSession: () => void;
  selectOption: (key: string) => void;
  submitAnswer: () => void;
  applyGrade: (grade: Grade) => void;
  endSession: () => void;
}

export const useReviewStore = create<ReviewState>((set, get) => ({
  bank: "A",
  allQuestions: [],
  cards: new Map(),
  algorithm: "sm2",
  phase: "boot",
  errorMsg: null,
  queue: [],
  queueIndex: 0,
  queueTotal: 0,
  selected: [],
  lastCorrect: null,
  sessionStats: emptyStats(),
  dailyNewLimit: DEFAULT_DAILY_NEW,
  offlineCount: 0,

  setup: (bank, questions) => set({ bank, allQuestions: questions, phase: "boot" }),

  setCards: (cards) => set({ cards: new Map(cards.map((c) => [c.questionKey, c])) }),

  setAlgorithm: (algorithm) => set({ algorithm }),

  setPhase: (phase) => set({ phase }),
  setOfflineCount: (n) => set({ offlineCount: n }),
  setDailyNewLimit: (n) => set({ dailyNewLimit: n }),
  setError: (msg) => set({ phase: "error", errorMsg: msg }),

  currentQuestion: () => {
    const { bank, allQuestions, queue, queueIndex } = get();
    const key = queue[queueIndex];
    if (!key) return null;
    return allQuestions.find((item) => questionKey(bank, item) === key) ?? null;
  },

  startSession: () => {
    const { bank, allQuestions, cards, dailyNewLimit } = get();
    displayOrders.clear(); // 新一轮 → 重新洗牌选项
    const now = Date.now();
    const d = new Date();
    const startOfToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    // 到期卡：按 dueAt 升序
    const due = [...cards.values()]
      .filter((c) => c.state !== "new" && c.dueAt <= now)
      .sort((a, b) => a.dueAt - b.dueAt)
      .map((c) => c.questionKey);
    // 新卡：按题库顺序补足今日限额（今日新学数从卡片数据计算）
    const newSeenToday = [...cards.values()].filter((c) => c.createdAt >= startOfToday).length;
    const newAllowance = Math.max(0, dailyNewLimit - newSeenToday);
    const newKeys: string[] = [];
    for (const q of allQuestions) {
      if (newKeys.length >= newAllowance) break;
      if (!cards.has(questionKey(bank, q))) newKeys.push(questionKey(bank, q));
    }
    const queue = [...due, ...newKeys];
    set({
      queue,
      queueIndex: 0,
      queueTotal: queue.length,
      selected: [],
      lastCorrect: null,
      sessionStats: emptyStats(),
      phase: queue.length > 0 ? "answering" : "finished",
    });
  },

  selectOption: (key) => {
    const { phase, selected, allQuestions, bank, queue, queueIndex } = get();
    if (phase !== "answering") return;
    const qk = queue[queueIndex];
    const q = qk ? allQuestions.find((item) => questionKey(bank, item) === qk) : null;
    if (!q) return;
    if (q.type === "multiple") {
      set({
        selected: selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key],
      });
    } else {
      set({ selected: [key] });
    }
  },

  submitAnswer: () => {
    const state = get();
    if (state.phase !== "answering" || state.selected.length === 0) return;
    const key = state.queue[state.queueIndex];
    const q = key ? state.allQuestions.find((item) => questionKey(state.bank, item) === key) : null;
    if (!q) {
      get().endSession();
      return;
    }
    set({
      lastCorrect: arraysEqualUnordered(state.selected, q.answer_keys),
      phase: "graded",
    });
  },

  applyGrade: (grade) => {
    const state = get();
    if (state.phase !== "graded") return;
    const key = state.queue[state.queueIndex];
    if (!key) return;

    const prev = state.cards.get(key);
    const now = Date.now();
    const next = srsApplyGrade(prev ? dtoToSrs(prev) : initialCardState(now), grade, now, {
      algorithm: state.algorithm,
      seedKey: `${state.bank}:${key}`,
    });
    const correct = state.lastCorrect ?? false;
    const answeredSelected = state.selected;

    const cards = new Map(state.cards);
    cards.set(key, {
      questionKey: key,
      state: next.state,
      easeFactor: next.easeFactor,
      stability: next.stability,
      difficulty: next.difficulty,
      intervalDays: next.intervalDays,
      learningStep: next.learningStep,
      dueAt: next.dueAt,
      reps: next.reps,
      lapses: next.lapses,
      lastGrade: grade,
      lastAnsweredCorrect: correct,
      lastReviewedAt: now,
      createdAt: prev ? prev.createdAt : now,
    });

    const stats: SessionStats = {
      answered: state.sessionStats.answered + 1,
      correct: state.sessionStats.correct + (correct ? 1 : 0),
      grades: {
        ...state.sessionStats.grades,
        [grade]: state.sessionStats.grades[grade] + 1,
      },
    };

    // 「忘记」的卡在本轮稍后（约 10 分钟）重新出现：追加到待处理队列尾部
    const consumed = state.queue.slice(state.queueIndex + 1);
    const relearn = next.state === "learning" || next.state === "relearning";
    const pending = relearn ? [...consumed, key] : consumed;

    // 到期/新卡在前，未到期学习卡靠后；若全部未到期则本轮结束
    const dueNow = pending.filter((k) => {
      const c = cards.get(k);
      return !c || c.state === "new" || c.dueAt <= now;
    });
    const future = pending.filter((k) => !dueNow.includes(k));
    const nextQueue = [...dueNow, ...future];

    set({
      cards,
      sessionStats: stats,
      queue: nextQueue,
      queueIndex: 0,
      selected: [],
      lastCorrect: null,
      phase: nextQueue.length > 0 ? "answering" : "finished",
    });

    // 异步提交服务端；网络失败自动进离线队列
    void submitGrade({
      bank: state.bank,
      questionKey: key,
      selected: answeredSelected,
      grade,
    })
      .then((res: GradeResponse | null) => {
        if (!res) set({ offlineCount: pendingGradeCount() });
      })
      .catch(() => {
        // 业务错误（登录失效/题目失效）：本地进度仍然有效，静默忽略
      });
  },

  endSession: () => {
    set({ phase: "ready", queue: [], queueIndex: 0, selected: [], lastCorrect: null });
  },
}));
