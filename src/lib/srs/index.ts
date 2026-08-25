// 调度入口：按用户选择的算法分发到 SM-2（Anki V3 经典调度器）或 FSRS（Anki 默认集成）。
// 两个实现均为纯函数：服务端在 grade 接口里权威计算，前端用 previewIntervals 在按钮上
// 展示预测间隔（同一 seedKey + reps，两边结果一致）。
import { applySm2Grade } from "./sm2.ts";
import { applyFsrsGrade } from "./fsrs.ts";
import type { Grade, SchedOptions, SrsCardState } from "./types.ts";

export * from "./types.ts";
export { SM2_DEFAULTS } from "./sm2.ts";
export { FSRS_DEFAULTS } from "./fsrs.ts";
export { convertCardState, sm2MemoryState, fsrsEaseAndInterval } from "./convert.ts";
export { fuzzFactor } from "./fuzz.ts";

export type AlgorithmMeta = {
  id: "sm2" | "fsrs";
  name: string;
  badge: string | null; // 展示在选项上的角标（如「推荐」）
  description: string; // 选择器里的简要介绍
};

export const ALGORITHMS: Record<"sm2" | "fsrs", AlgorithmMeta> = {
  fsrs: {
    id: "fsrs",
    name: "FSRS",
    badge: "推荐",
    description:
      "新一代记忆模型（FSRS-6），按 90% 目标记忆率直接排期，能感知迟到复习、避免过量重复。" +
      "2025 年起是 Anki 新用户的默认算法。",
  },
  sm2: {
    id: "sm2",
    name: "SM-2",
    badge: null,
    description:
      "Anki 沿用二十年的经典算法（SM-2 变体 + 1m/10m 学习步进），规则简单透明，" +
      "间隔按难度系数逐步放大。",
  },
};

export function isAlgorithmId(v: unknown): v is "sm2" | "fsrs" {
  return v === "sm2" || v === "fsrs";
}

export function applyGrade(
  card: SrsCardState,
  grade: Grade,
  now: number,
  opts: SchedOptions,
): SrsCardState {
  return opts.algorithm === "sm2"
    ? applySm2Grade(card, grade, now, opts.seedKey)
    : applyFsrsGrade(card, grade, now, opts.seedKey);
}

// 四个评分键对应的下一次出现时间（epoch ms），用于按钮上的间隔预览
export function previewIntervals(
  card: SrsCardState,
  now: number,
  opts: SchedOptions,
): Record<Grade, number> {
  return {
    1: applyGrade(card, 1, now, opts).dueAt,
    2: applyGrade(card, 2, now, opts).dueAt,
    3: applyGrade(card, 3, now, opts).dueAt,
    4: applyGrade(card, 4, now, opts).dueAt,
  };
}

// 间隔人性化显示："10 分钟" / "1 天" / "2.5 天"
export function formatInterval(dueAt: number, now: number): string {
  const ms = Math.max(0, dueAt - now);
  const minutes = ms / 60000;
  if (minutes < 1) return "<1 分钟";
  if (minutes < 60) return `${Math.round(minutes)} 分钟`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.round(hours)} 小时`;
  const days = hours / 24;
  if (days < 60) {
    const rounded = Math.round(days * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded} 天` : `${rounded.toFixed(1)} 天`;
  }
  const months = days / 30;
  return `${Math.round(months)} 个月`;
}
