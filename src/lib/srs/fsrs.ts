// FSRS 调度（按 Anki 启用 FSRS 后的默认行为移植）：
//   FSRS-6 默认参数（与 fsrs-rs/Anki 相同的 21 个权重）、目标留存率 0.9；
//   学习步仍由经典步进（1m/10m、再学习 10m）驱动——这是 Anki 的默认集成方式，
//   FSRS 只负责毕业间隔与长期复习间隔；
//   每次评分（包括学习步内）都更新记忆态（难度/稳定性）；
//   遗忘进入再学习时间隔不施加 fuzz，离开再学习（毕业）时才施加（Anki 注释原文）。
// 记忆态数学（init/forget/recall/short-term stability、难度阻尼与均值回归）由
// ts-fsrs 的 FSRSAlgorithm 提供，与 fsrs-rs 公式一致。
import { default_w, FSRSAlgorithm, generatorParameters, type FSRSState } from "ts-fsrs";
import { DAY_MS, elapsedDays, type Grade, type SrsCardState } from "./types.ts";
import {
  fuzzFactor,
  learningSecsWithFuzz,
  minimumReviewFuzzInterval,
  withReviewFuzz,
} from "./fuzz.ts";
import {
  againDelaySecs,
  goodDelaySecs,
  hardDelaySecs,
  LEARNING_STEPS_SEC,
  RELEARNING_STEPS_SEC,
} from "./steps.ts";

export const FSRS_DEFAULTS = {
  requestRetention: 0.9,
  historicalRetention: 0.9, // SM-2 → FSRS 换算时的历史留存率（Anki 默认）
  maximumInterval: 36500,
} as const;

// fuzz 统一走本项目对 Anki fuzz.rs 的移植，故此处 enable_fuzz = false
const algo = new FSRSAlgorithm(
  generatorParameters({
    request_retention: FSRS_DEFAULTS.requestRetention,
    maximum_interval: FSRS_DEFAULTS.maximumInterval,
    w: [...default_w],
    enable_fuzz: false,
    enable_short_term: true,
    learning_steps: ["1m", "10m"],
    relearning_steps: ["10m"],
  }),
);

export function fsrsWeights(): readonly number[] {
  return algo.parameters.w;
}

function memoryOf(card: SrsCardState): FSRSState | null {
  return card.stability > 0 && card.difficulty > 0
    ? { stability: card.stability, difficulty: card.difficulty }
    : null;
}

// round(clamp(S × 留存率修正, 1, 36500))，不含 fuzz
function nextInterval(stability: number): number {
  return algo.next_interval(stability, 0);
}

// 毕业间隔：fuzz + 不低于上次排期 + 下限
function fuzzGraduatingInterval(
  factor: number,
  stability: number,
  previousInterval: number,
  minimum: number,
): number {
  const raw = nextInterval(stability);
  const min = Math.max(
    minimumReviewFuzzInterval(raw, previousInterval, FSRS_DEFAULTS.maximumInterval),
    minimum,
    1,
  );
  return withReviewFuzz(factor, raw, min, FSRS_DEFAULTS.maximumInterval);
}

type Triple = { hard: number; good: number; easy: number };

// 复习态三档（passing_fsrs_review_intervals）：间隔修正不适用，fuzz 生效，
// 各档以 minimum_review_fuzz_interval 兜底并保证 hard < good < easy
function passingIntervals(factor: number, card: SrsCardState, elapsed: number): Triple {
  const mem = memoryOf(card);
  const hardS = algo.next_state(mem, elapsed, 2).stability;
  const goodS = algo.next_state(mem, elapsed, 3).stability;
  const easyS = algo.next_state(mem, elapsed, 4).stability;
  const hard = fuzzGraduatingInterval(factor, hardS, card.intervalDays, 1);
  const good = fuzzGraduatingInterval(factor, goodS, card.intervalDays, hard + 1);
  const easy = fuzzGraduatingInterval(factor, easyS, card.intervalDays, good + 1);
  return { hard, good, easy };
}

export function applyFsrsGrade(
  card: SrsCardState,
  grade: Grade,
  now: number,
  seedKey: string,
): SrsCardState {
  const factor = fuzzFactor(seedKey, card.reps);
  const elapsed = elapsedDays(card, now);
  const next: SrsCardState = { ...card, reps: card.reps + 1, lastReviewedAt: now };
  const setMem = (m: FSRSState) => {
    next.stability = m.stability;
    next.difficulty = m.difficulty;
  };

  if (card.state === "new" || card.state === "learning") {
    const steps = LEARNING_STEPS_SEC;
    const stepIdx = card.state === "new" ? 0 : card.learningStep;
    if (grade === 1) {
      setMem(algo.next_state(memoryOf(card), elapsed, 1));
      next.state = "learning";
      next.learningStep = 0;
      next.dueAt = now + learningSecsWithFuzz(factor, againDelaySecs(steps)) * 1000;
    } else if (grade === 2) {
      setMem(algo.next_state(memoryOf(card), elapsed, 2));
      next.state = "learning";
      next.learningStep = stepIdx;
      next.dueAt = now + learningSecsWithFuzz(factor, hardDelaySecs(steps, stepIdx)) * 1000;
    } else if (grade === 3) {
      setMem(algo.next_state(memoryOf(card), elapsed, 3));
      const delay = goodDelaySecs(steps, stepIdx);
      if (delay !== null) {
        next.state = "learning";
        next.learningStep = stepIdx + 1;
        next.dueAt = now + learningSecsWithFuzz(factor, delay) * 1000;
      } else {
        // 毕业：Good 档 FSRS 间隔（新卡即 S0(Good) ≈ 2.3 天）
        next.state = "review";
        next.learningStep = 0;
        next.intervalDays = fuzzGraduatingInterval(factor, next.stability, 0, 1);
        next.dueAt = now + next.intervalDays * DAY_MS;
      }
    } else {
      // Easy 直接毕业：Easy 档间隔，下限 = Good 档 fuzz 后 + 1
      const goodFuzzed = fuzzGraduatingInterval(
        factor,
        algo.next_state(memoryOf(card), elapsed, 3).stability,
        0,
        1,
      );
      setMem(algo.next_state(memoryOf(card), elapsed, 4));
      next.state = "review";
      next.learningStep = 0;
      next.intervalDays = Math.max(
        fuzzGraduatingInterval(factor, next.stability, 0, 1),
        goodFuzzed + 1,
      );
      next.dueAt = now + next.intervalDays * DAY_MS;
    }
    return next;
  }

  if (card.state === "relearning") {
    const steps = RELEARNING_STEPS_SEC;
    const stepIdx = card.learningStep;
    if (grade === 1) {
      setMem(algo.next_state(memoryOf(card), elapsed, 1));
      next.state = "relearning";
      next.learningStep = 0;
      next.dueAt = now + learningSecsWithFuzz(factor, againDelaySecs(steps)) * 1000;
    } else if (grade === 2) {
      setMem(algo.next_state(memoryOf(card), elapsed, 2));
      next.state = "relearning";
      next.dueAt = now + learningSecsWithFuzz(factor, hardDelaySecs(steps, stepIdx)) * 1000;
    } else if (grade === 3) {
      setMem(algo.next_state(memoryOf(card), elapsed, 3));
      const delay = goodDelaySecs(steps, stepIdx);
      if (delay !== null) {
        next.state = "relearning";
        next.learningStep = stepIdx + 1;
        next.dueAt = now + learningSecsWithFuzz(factor, delay) * 1000;
      } else {
        // 再学习毕业 Good：离开再学习时才施加 fuzz
        next.state = "review";
        next.learningStep = 0;
        next.intervalDays = fuzzGraduatingInterval(factor, next.stability, card.intervalDays, 1);
        next.dueAt = now + next.intervalDays * DAY_MS;
      }
    } else {
      const goodFuzzed = fuzzGraduatingInterval(
        factor,
        algo.next_state(memoryOf(card), elapsed, 3).stability,
        card.intervalDays,
        1,
      );
      setMem(algo.next_state(memoryOf(card), elapsed, 4));
      next.state = "review";
      next.learningStep = 0;
      next.intervalDays = Math.max(
        fuzzGraduatingInterval(factor, next.stability, card.intervalDays, 1),
        goodFuzzed + 1,
      );
      next.dueAt = now + next.intervalDays * DAY_MS;
    }
    return next;
  }

  // —— 复习态 ——
  if (grade === 1) {
    // 遗忘：lapses+1；新间隔 = 遗忘后稳定性的 FSRS 间隔（此刻不 fuzz，毕业时才 fuzz）
    setMem(algo.next_state(memoryOf(card), elapsed, 1));
    next.lapses = card.lapses + 1;
    next.intervalDays = Math.max(1, nextInterval(next.stability));
    next.state = "relearning";
    next.learningStep = 0;
    next.dueAt = now + learningSecsWithFuzz(factor, againDelaySecs(RELEARNING_STEPS_SEC)) * 1000;
    return next;
  }

  const { hard, good, easy } = passingIntervals(factor, card, elapsed);
  const mem = memoryOf(card);
  if (grade === 2) {
    setMem(algo.next_state(mem, elapsed, 2));
    next.intervalDays = hard;
  } else if (grade === 3) {
    setMem(algo.next_state(mem, elapsed, 3));
    next.intervalDays = good;
  } else {
    setMem(algo.next_state(mem, elapsed, 4));
    next.intervalDays = easy;
  }
  next.dueAt = now + next.intervalDays * DAY_MS;
  return next;
}
