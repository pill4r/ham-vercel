// Anki V3 经典调度器（SM-2 变体）的忠实移植，全部使用 Anki 默认牌组参数：
//   学习步 1m/10m、再学习步 10m；初始 ease 2.5（下限 1.3、无上限）；
//   困难系数 1.2、简单加成 1.3；遗忘后新间隔 0%（重置为 1 天）；
//   毕业间隔 1 天 / 简单毕业 4 天；间隔修正 1.0；最长间隔 36500 天。
// 关键行为（与简化版不同）：学习/再学习阶段不调整 ease（Anki 中 ease 只在复习态
// 变化，毕业时设为初始 2.5）；新卡按「一般」需走完两步学习步才毕业；间隔全部取整
// 天数；≥ 2.5 天的间隔施加与 Anki 相同的 fuzz 扰动。
import { DAY_MS, elapsedDays, type Grade, type SrsCardState } from "./types.ts";
import { fuzzFactor, learningSecsWithFuzz, withReviewFuzz } from "./fuzz.ts";
import {
  againDelaySecs,
  goodDelaySecs,
  hardDelaySecs,
  LEARNING_STEPS_SEC,
  RELEARNING_STEPS_SEC,
} from "./steps.ts";

export const SM2_DEFAULTS = {
  initialEase: 2.5,
  minEase: 1.3,
  easeAgainDelta: -0.2,
  easeHardDelta: -0.15,
  easeEasyDelta: 0.15,
  hardFactor: 1.2,
  easyBonus: 1.3,
  lapseMultiplier: 0, // 「新间隔 %」默认 0%
  intervalModifier: 1.0,
  minLapseInterval: 1,
  graduatingGoodDays: 1,
  graduatingEasyDays: 4,
  maxIntervalDays: 36500,
} as const;

function easeAdd(ease: number, delta: number): number {
  return Math.max(SM2_DEFAULTS.minEase, ease + delta);
}

// constrain_passing_interval 的 fuzz=false 路径：× 间隔修正 → 四舍五入 → [max(min,1), 上限]
function constrainNoFuzz(interval: number, minimum: number): number {
  const i = interval * SM2_DEFAULTS.intervalModifier;
  return Math.min(Math.max(Math.round(i), Math.max(minimum, 1), 1), SM2_DEFAULTS.maxIntervalDays);
}

// constrain_passing_interval：× 间隔修正 → fuzz → ≥ min 且 ≥ 1 → ≤ 上限
function constrainPassing(factor: number, interval: number, minimum: number): number {
  const i = interval * SM2_DEFAULTS.intervalModifier;
  return withReviewFuzz(factor, i, Math.max(minimum, 1), SM2_DEFAULTS.maxIntervalDays);
}

// 遗忘后的新间隔：(max(间隔,1) × 0%) → fuzz → 至少 1 天，默认恒为 1 天
function failingInterval(factor: number, scheduledDays: number): number {
  return withReviewFuzz(
    factor,
    Math.max(scheduledDays, 1) * SM2_DEFAULTS.lapseMultiplier,
    SM2_DEFAULTS.minLapseInterval,
    SM2_DEFAULTS.maxIntervalDays,
  );
}

type Triple = { hard: number; good: number; easy: number };

// 复习态三档间隔（passing_review_intervals）
function passingIntervals(factor: number, card: SrsCardState, elapsed: number): Triple {
  const daysLate = elapsed - card.intervalDays;

  if (daysLate < 0) {
    // 提前复习（passing_early_review_intervals）：不施加 fuzz
    const scheduled = Math.max(card.intervalDays, 1);
    const halfUsual = SM2_DEFAULTS.hardFactor / 2;
    const reducedBonus = SM2_DEFAULTS.easyBonus - (SM2_DEFAULTS.easyBonus - 1) / 2;
    return {
      hard: constrainNoFuzz(Math.max(elapsed * SM2_DEFAULTS.hardFactor, scheduled * halfUsual), 0),
      good: constrainNoFuzz(Math.max(elapsed * card.easeFactor, scheduled), 0),
      easy: constrainNoFuzz(Math.max(elapsed * card.easeFactor, scheduled) * reducedBonus, 0),
    };
  }

  const current = Math.max(card.intervalDays, 1);
  const late = Math.max(daysLate, 0);
  const hardFactor = SM2_DEFAULTS.hardFactor;
  const hardMinimum = hardFactor <= 1 ? 0 : card.intervalDays + 1;
  const hard = constrainPassing(factor, current * hardFactor, hardMinimum);
  const goodMinimum = hardFactor <= 1 ? card.intervalDays + 1 : hard + 1;
  const good = constrainPassing(factor, (current + late / 2) * card.easeFactor, goodMinimum);
  const easy = constrainPassing(
    factor,
    (current + late) * card.easeFactor * SM2_DEFAULTS.easyBonus,
    good + 1,
  );
  return { hard, good, easy };
}

function graduate(next: SrsCardState, now: number, factor: number, days: number): void {
  next.state = "review";
  next.learningStep = 0;
  // 毕业时 ease 设为初始值（学习阶段从不调整 ease）
  next.easeFactor = SM2_DEFAULTS.initialEase;
  next.intervalDays = withReviewFuzz(factor, days, 1, SM2_DEFAULTS.maxIntervalDays);
  next.dueAt = now + next.intervalDays * DAY_MS;
}

export function applySm2Grade(
  card: SrsCardState,
  grade: Grade,
  now: number,
  seedKey: string,
): SrsCardState {
  const factor = fuzzFactor(seedKey, card.reps);
  const elapsed = elapsedDays(card, now);
  const next: SrsCardState = { ...card, reps: card.reps + 1, lastReviewedAt: now };

  if (card.state === "new" || card.state === "learning") {
    const steps = LEARNING_STEPS_SEC;
    const stepIdx = card.state === "new" ? 0 : card.learningStep;
    if (grade === 1) {
      next.state = "learning";
      next.learningStep = 0;
      next.dueAt = now + learningSecsWithFuzz(factor, againDelaySecs(steps)) * 1000;
    } else if (grade === 2) {
      next.state = "learning";
      next.learningStep = stepIdx;
      next.dueAt = now + learningSecsWithFuzz(factor, hardDelaySecs(steps, stepIdx)) * 1000;
    } else if (grade === 3) {
      const delay = goodDelaySecs(steps, stepIdx);
      if (delay !== null) {
        next.state = "learning";
        next.learningStep = stepIdx + 1;
        next.dueAt = now + learningSecsWithFuzz(factor, delay) * 1000;
      } else {
        graduate(next, now, factor, SM2_DEFAULTS.graduatingGoodDays);
      }
    } else {
      graduate(next, now, factor, SM2_DEFAULTS.graduatingEasyDays);
    }
    return next;
  }

  if (card.state === "relearning") {
    const steps = RELEARNING_STEPS_SEC;
    const stepIdx = card.learningStep;
    if (grade === 1) {
      // 再学习内再次忘记：回第一步，间隔按遗忘公式重算（默认仍为 1 天）
      next.state = "relearning";
      next.learningStep = 0;
      next.intervalDays = failingInterval(factor, card.intervalDays);
      next.dueAt = now + learningSecsWithFuzz(factor, againDelaySecs(steps)) * 1000;
    } else if (grade === 2) {
      next.state = "relearning";
      next.dueAt = now + learningSecsWithFuzz(factor, hardDelaySecs(steps, stepIdx)) * 1000;
    } else if (grade === 3) {
      const delay = goodDelaySecs(steps, stepIdx);
      if (delay !== null) {
        next.state = "relearning";
        next.learningStep = stepIdx + 1;
        next.dueAt = now + learningSecsWithFuzz(factor, delay) * 1000;
      } else {
        // 毕业：间隔 = 遗忘时已定的新间隔（遗忘时已施加 fuzz）
        next.state = "review";
        next.learningStep = 0;
        next.intervalDays = card.intervalDays;
        next.dueAt = now + next.intervalDays * DAY_MS;
      }
    } else {
      // 再学习「简单」毕业：新间隔 + 1 天
      next.state = "review";
      next.learningStep = 0;
      next.intervalDays = card.intervalDays + 1;
      next.dueAt = now + next.intervalDays * DAY_MS;
    }
    return next;
  }

  // —— 复习态 ——
  if (grade === 1) {
    next.lapses = card.lapses + 1;
    next.easeFactor = easeAdd(card.easeFactor, SM2_DEFAULTS.easeAgainDelta);
    next.state = "relearning";
    next.learningStep = 0;
    next.intervalDays = failingInterval(factor, card.intervalDays);
    next.dueAt = now + learningSecsWithFuzz(factor, againDelaySecs(RELEARNING_STEPS_SEC)) * 1000;
    return next;
  }

  const { hard, good, easy } = passingIntervals(factor, card, elapsed);
  if (grade === 2) {
    next.easeFactor = easeAdd(card.easeFactor, SM2_DEFAULTS.easeHardDelta);
    next.intervalDays = hard;
  } else if (grade === 3) {
    next.intervalDays = good;
  } else {
    // Easy 无上限（Anki 不设 ease 上限）
    next.easeFactor = card.easeFactor + SM2_DEFAULTS.easeEasyDelta;
    next.intervalDays = easy;
  }
  next.dueAt = now + next.intervalDays * DAY_MS;
  return next;
}
