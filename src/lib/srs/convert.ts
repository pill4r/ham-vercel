// SM-2 ↔ FSRS 进度转换。
// SM-2 → FSRS 的公式来自 fsrs-rs 的 memory_state_from_sm2——Anki 在启用 FSRS 时
// 对没有完整复习记录的卡片所做的换算（historical retention 默认 0.9）：
//   stability = interval × factor / (retention^(1/decay) − 1)   （retention=0.9 时 = interval）
//   difficulty = 11 − (ease − 1) / (e^w8 · S^(−w9) · (e^((1−retention)·w10) − 1))
// FSRS → SM-2 取其代数逆：ease = 1 + (11 − D) × k(S)，interval = round(stability)
// （目标留存率 0.9 时稳定性即 90% 记忆率对应的间隔）。
import { default_w } from "ts-fsrs";
import type { AlgorithmId, SrsCardState } from "./types.ts";

const S_MIN = 0.001;
const S_MAX = 36500;
const D_MIN = 1;
const D_MAX = 10;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

export function sm2MemoryState(
  ease: number,
  interval: number,
  retention = 0.9,
): { stability: number; difficulty: number } {
  const w = default_w;
  const decay = -w[20];
  const factor = Math.pow(0.9, 1 / decay) - 1;
  const stability = clamp(
    (Math.max(interval, S_MIN) * factor) / (Math.pow(retention, 1 / decay) - 1),
    S_MIN,
    S_MAX,
  );
  const k = Math.exp(w[8]) * Math.pow(stability, -w[9]) * (Math.exp((1 - retention) * w[10]) - 1);
  const difficulty = clamp(11 - (ease - 1) / k, D_MIN, D_MAX);
  return { stability, difficulty };
}

// FSRS → SM-2：difficulty/stability 反推 ease（下限 1.3）
export function fsrsEaseAndInterval(
  stability: number,
  difficulty: number,
  retention = 0.9,
): { easeFactor: number; intervalDays: number } {
  const w = default_w;
  const k =
    Math.exp(w[8]) *
    Math.pow(Math.max(stability, S_MIN), -w[9]) *
    (Math.exp((1 - retention) * w[10]) - 1);
  return {
    easeFactor: clamp(1 + (11 - difficulty) * k, 1.3, 5),
    intervalDays: Math.max(1, Math.round(stability)),
  };
}

// 切换算法时换算卡片状态；dueAt/reps/lapses/学习进度（步索引）保持不变
export function convertCardState(card: SrsCardState, to: AlgorithmId): SrsCardState {
  if (to === "fsrs") {
    if (card.state === "review" || card.state === "relearning") {
      const { stability, difficulty } = sm2MemoryState(card.easeFactor, card.intervalDays);
      return { ...card, stability, difficulty };
    }
    // 新卡/学习卡：记忆态留空，首次评分时由 FSRS 按评分初始化（Anki 同款）
    return { ...card, stability: 0, difficulty: 0 };
  }

  if (card.stability > 0 && card.difficulty > 0) {
    const { easeFactor, intervalDays } = fsrsEaseAndInterval(card.stability, card.difficulty);
    return { ...card, easeFactor, intervalDays };
  }
  // 无 FSRS 记忆态的卡：回到初始 ease
  return { ...card, easeFactor: 2.5 };
}
