// 调度算法共享类型：SM-2（Anki V3 经典调度器）与 FSRS（Anki 默认集成）共用一套卡片状态。

export type Grade = 1 | 2 | 3 | 4; // 1 忘记 / 2 困难 / 3 一般 / 4 简单（对应 Anki Again/Hard/Good/Easy）

export type CardState = "new" | "learning" | "review" | "relearning";

export type AlgorithmId = "sm2" | "fsrs";

// 卡片调度状态超集：SM-2 用 easeFactor，FSRS 用 stability/difficulty，其余字段共用。
// 切换算法时由 convert.ts 换算对应字段。
export type SrsCardState = {
  state: CardState;
  easeFactor: number; // SM-2：初始 2.5，下限 1.3，无上限（Anki 同款）
  stability: number; // FSRS：记忆稳定性（0 = 未初始化）
  difficulty: number; // FSRS：难度 [1,10]（0 = 未初始化）
  intervalDays: number; // 复习态当前排期间隔（整天数）；新卡/学习中为 0
  learningStep: number; // 学习/再学习当前步索引（0 起，对应 Anki 默认步进 1m/10m）
  dueAt: number; // epoch ms
  reps: number;
  lapses: number;
  lastReviewedAt: number | null; // epoch ms
};

export const DAY_MS = 24 * 60 * 60 * 1000;

export type SchedOptions = {
  algorithm: AlgorithmId;
  // 稳定 fuzz 种子（`bank:questionKey`），保证按钮预览、客户端乐观计算与服务端权威计算一致
  seedKey: string;
};

export function initialCardState(now: number): SrsCardState {
  return {
    state: "new",
    easeFactor: 2.5,
    stability: 0,
    difficulty: 0,
    intervalDays: 0,
    learningStep: 0,
    dueAt: now,
    reps: 0,
    lapses: 0,
    lastReviewedAt: null,
  };
}

// 距上次复习经过的整天数（FSRS 的 delta_t、SM-2 的 elapsed_days）
export function elapsedDays(card: SrsCardState, now: number): number {
  if (!card.lastReviewedAt) return 0;
  return Math.max(0, Math.floor((now - card.lastReviewedAt) / DAY_MS));
}
