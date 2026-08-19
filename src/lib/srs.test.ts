import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyGrade,
  formatInterval,
  initialCardState,
  previewIntervals,
  MIN_PER_DAY,
  LEARNING_STEP_MS,
} from "./srs.ts";

const NOW = Date.UTC(2026, 7, 19, 12, 0, 0);

test("新卡按「一般」毕业：1 天后进入复习态", () => {
  const card = initialCardState(NOW);
  const next = applyGrade(card, 3, NOW);
  assert.equal(next.state, "review");
  assert.equal(next.intervalDays, 1);
  assert.equal(next.dueAt, NOW + 1 * MIN_PER_DAY);
  assert.equal(next.reps, 1);
  assert.equal(next.easeFactor, 2.5);
});

test("新卡按「简单」直接毕业：4 天且 EF+0.15", () => {
  const next = applyGrade(initialCardState(NOW), 4, NOW);
  assert.equal(next.state, "review");
  assert.equal(next.intervalDays, 4);
  assert.equal(next.easeFactor, 2.65);
});

test("新卡按「忘记/困难」进入学习态：10 分钟后重来", () => {
  for (const grade of [1, 2] as const) {
    const next = applyGrade(initialCardState(NOW), grade, NOW);
    assert.equal(next.state, "learning");
    assert.equal(next.dueAt, NOW + LEARNING_STEP_MS);
    assert.equal(next.intervalDays, 0);
  }
  // 困难额外扣 EF
  const hard = applyGrade(initialCardState(NOW), 2, NOW);
  assert.equal(hard.easeFactor, 2.35);
});

test("学习态按「一般」毕业；按「忘记」继续学习循环", () => {
  const learning = applyGrade(initialCardState(NOW), 1, NOW);
  const graduated = applyGrade(learning, 3, NOW + LEARNING_STEP_MS);
  assert.equal(graduated.state, "review");
  assert.equal(graduated.intervalDays, 1);

  const again = applyGrade(learning, 1, NOW + LEARNING_STEP_MS);
  assert.equal(again.state, "learning");
  assert.equal(again.dueAt, NOW + 2 * LEARNING_STEP_MS);
});

test("复习态「一般」：间隔 × EF", () => {
  const review = applyGrade(initialCardState(NOW), 3, NOW); // interval 1d, EF 2.5
  const next = applyGrade(review, 3, NOW + MIN_PER_DAY);
  assert.equal(next.state, "review");
  assert.equal(next.intervalDays, 2.5);
  assert.equal(next.dueAt, NOW + MIN_PER_DAY + 2.5 * MIN_PER_DAY);
});

test("复习态「困难」：间隔 ×1.2 且 EF 下调；「简单」：间隔 ×EF×1.3 且 EF 上调", () => {
  const review = applyGrade(initialCardState(NOW), 3, NOW); // interval 1d, EF 2.5
  const hard = applyGrade(review, 2, NOW + MIN_PER_DAY);
  assert.equal(hard.intervalDays, 1.2);
  assert.equal(hard.easeFactor, 2.35);

  const easy = applyGrade(review, 4, NOW + MIN_PER_DAY);
  assert.equal(easy.intervalDays, 1 * 2.5 * 1.3);
  assert.equal(easy.easeFactor, 2.65);
});

test("复习态「忘记」：进入再学习、lapses+1、EF-0.2", () => {
  const review = applyGrade(initialCardState(NOW), 3, NOW);
  const again = applyGrade(review, 1, NOW + MIN_PER_DAY);
  assert.equal(again.state, "relearning");
  assert.equal(again.lapses, 1);
  assert.equal(again.easeFactor, 2.3);
  assert.equal(again.dueAt, NOW + MIN_PER_DAY + LEARNING_STEP_MS);
});

test("再学习毕业后回到复习态", () => {
  const review = applyGrade(initialCardState(NOW), 3, NOW);
  const relearning = applyGrade(review, 1, NOW + MIN_PER_DAY);
  const regraduated = applyGrade(relearning, 3, NOW + 2 * MIN_PER_DAY);
  assert.equal(regraduated.state, "review");
  assert.equal(regraduated.intervalDays, 1);
});

test("EF 下限 1.3，间隔上限 365 天", () => {
  // 连续忘记把 EF 打到下限
  let card = initialCardState(NOW);
  for (let i = 0; i < 20; i++) {
    card = applyGrade(card, 1, NOW + i * MIN_PER_DAY);
    // 忘记后处于 learning/relearning，用「一般」推回复习态再忘记
    card = applyGrade(card, 3, NOW + i * MIN_PER_DAY + LEARNING_STEP_MS);
  }
  assert.equal(card.easeFactor, 1.3);

  // 间隔封顶
  let long = applyGrade(initialCardState(NOW), 3, NOW);
  let t = NOW;
  for (let i = 0; i < 30; i++) {
    t += long.intervalDays * MIN_PER_DAY;
    long = applyGrade(long, 4, t);
  }
  assert.equal(long.intervalDays, 365);
});

test("previewIntervals 返回四档时间且单调不降（一般档合理）", () => {
  const review = applyGrade(initialCardState(NOW), 3, NOW);
  const p = previewIntervals(review, NOW + MIN_PER_DAY);
  assert.equal(Object.keys(p).length, 4);
  assert.ok(p[2] >= p[1]);
  assert.ok(p[4] > p[3]);
});

test("formatInterval 输出", () => {
  assert.equal(formatInterval(NOW + 30 * 60000, NOW), "30 分钟");
  assert.equal(formatInterval(NOW + 2 * 3600000, NOW), "2 小时");
  assert.equal(formatInterval(NOW + MIN_PER_DAY, NOW), "1 天");
  assert.equal(formatInterval(NOW + 2.5 * MIN_PER_DAY, NOW), "2.5 天");
  assert.equal(formatInterval(NOW + 45 * MIN_PER_DAY, NOW), "45 天");
  assert.equal(formatInterval(NOW + 90 * MIN_PER_DAY, NOW), "3 个月");
});
