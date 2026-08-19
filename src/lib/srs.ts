// SM-2 变体调度（Anki 风格），纯函数、无副作用。
// 服务端在 grade 接口里权威计算；前端用 previewIntervals 在按钮上展示预测间隔。

export type Grade = 1 | 2 | 3 | 4; // 1 忘记 / 2 困难 / 3 一般 / 4 简单

export type CardState = "new" | "learning" | "review" | "relearning";

export type SrsCardState = {
  state: CardState;
  easeFactor: number; // 1.3 ~ 3.0，初始 2.5
  intervalDays: number; // 复习态的当前间隔；新卡/学习中为 0
  dueAt: number; // epoch ms
  reps: number;
  lapses: number;
};

export const LEARNING_STEP_MS = 10 * 60 * 1000; // 学习步：10 分钟后重新出现
export const GRADUATE_DAYS = 1; // 学习步毕业后间隔
export const EASY_DAYS = 4; // 新卡/学习卡按「简单」直接毕业的间隔
export const MIN_EF = 1.3;
export const MAX_EF = 3.0;
export const MAX_INTERVAL_DAYS = 365;

export const MIN_PER_DAY = 24 * 60 * 60 * 1000;

export function initialCardState(now: number): SrsCardState {
  return {
    state: "new",
    easeFactor: 2.5,
    intervalDays: 0,
    dueAt: now,
    reps: 0,
    lapses: 0,
  };
}

function clampEf(ef: number): number {
  return Math.min(MAX_EF, Math.max(MIN_EF, ef));
}

function clampInterval(days: number): number {
  return Math.min(MAX_INTERVAL_DAYS, Math.max(GRADUATE_DAYS, days));
}

export function applyGrade(
  card: SrsCardState,
  grade: Grade,
  now: number,
): SrsCardState {
  const next: SrsCardState = { ...card, reps: card.reps + 1 };

  if (card.state === "new" || card.state === "learning" || card.state === "relearning") {
    // 学习阶段（新卡、首次学习中、遗忘后的再学习共用同一套步进）
    if (grade === 1) {
      next.state = card.state === "new" ? "learning" : card.state;
      next.dueAt = now + LEARNING_STEP_MS;
    } else if (grade === 2) {
      next.state = card.state === "new" ? "learning" : card.state;
      next.easeFactor = clampEf(card.easeFactor - 0.15);
      next.dueAt = now + LEARNING_STEP_MS;
    } else if (grade === 3) {
      // 毕业：进入复习队列
      next.state = "review";
      next.intervalDays = GRADUATE_DAYS;
      next.dueAt = now + GRADUATE_DAYS * MIN_PER_DAY;
    } else {
      next.state = "review";
      next.easeFactor = clampEf(card.easeFactor + 0.15);
      next.intervalDays = EASY_DAYS;
      next.dueAt = now + EASY_DAYS * MIN_PER_DAY;
    }
    return next;
  }

  // 复习态
  if (grade === 1) {
    next.state = "relearning";
    next.lapses = card.lapses + 1;
    next.easeFactor = clampEf(card.easeFactor - 0.2);
    next.intervalDays = GRADUATE_DAYS;
    next.dueAt = now + LEARNING_STEP_MS;
  } else if (grade === 2) {
    next.easeFactor = clampEf(card.easeFactor - 0.15);
    next.intervalDays = clampInterval(card.intervalDays * 1.2);
    next.dueAt = now + next.intervalDays * MIN_PER_DAY;
  } else if (grade === 3) {
    next.intervalDays = clampInterval(card.intervalDays * card.easeFactor);
    next.dueAt = now + next.intervalDays * MIN_PER_DAY;
  } else {
    next.easeFactor = clampEf(card.easeFactor + 0.15);
    next.intervalDays = clampInterval(card.intervalDays * card.easeFactor * 1.3);
    next.dueAt = now + next.intervalDays * MIN_PER_DAY;
  }
  return next;
}

// 四个评分键对应的下一次出现时间（epoch ms），用于按钮上的间隔预览
export function previewIntervals(
  card: SrsCardState,
  now: number,
): Record<Grade, number> {
  return {
    1: applyGrade(card, 1, now).dueAt,
    2: applyGrade(card, 2, now).dueAt,
    3: applyGrade(card, 3, now).dueAt,
    4: applyGrade(card, 4, now).dueAt,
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
