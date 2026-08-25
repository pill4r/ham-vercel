import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALGORITHMS,
  applyGrade,
  convertCardState,
  fsrsEaseAndInterval,
  formatInterval,
  fuzzFactor,
  initialCardState,
  isAlgorithmId,
  previewIntervals,
  sm2MemoryState,
  type SrsCardState,
} from "./index.ts";
import { constrainedFuzzBounds, fuzzDelta } from "./fuzz.ts";
import {
  againDelaySecs,
  goodDelaySecs,
  hardDelaySecs,
  LEARNING_STEPS_SEC,
  RELEARNING_STEPS_SEC,
} from "./steps.ts";
import { DAY_MS } from "./types.ts";

const NOW = Date.UTC(2026, 7, 24, 12, 0, 0);
const OPTS = { seedKey: "A:TEST#0000abcd" } as const;
const opts = (algorithm: "sm2" | "fsrs") => ({ algorithm, ...OPTS });

const days = (dueAt: number, from: number) => (dueAt - from) / DAY_MS;

// ---------- fuzz（对齐 Anki fuzz.rs 的测试向量） ----------

test("fuzz：2.5 天以下不扰动", () => {
  assert.equal(fuzzDelta(2.49), 0);
  assert.deepEqual(constrainedFuzzBounds(2.49, 1, 36500), [2, 2]);
});

test("fuzz：区间边界与 Anki 一致（2.5/7/17/37 天）", () => {
  assert.deepEqual(constrainedFuzzBounds(2.5, 1, 36500), [2, 4]);
  assert.deepEqual(constrainedFuzzBounds(7, 1, 36500), [5, 9]);
  assert.deepEqual(constrainedFuzzBounds(17, 1, 36500), [14, 20]);
  assert.deepEqual(constrainedFuzzBounds(37, 1, 36500), [33, 41]);
});

test("fuzz：下限抬升（raw 1.2、min 2 → 2，Anki extreme_multiplier_fuzz 同款）", () => {
  const f = fuzzFactor(OPTS.seedKey, 0);
  const [lower] = constrainedFuzzBounds(1.2, 2, 36500);
  assert.equal(lower, 2);
  assert.ok(f >= 0 && f < 1);
});

test("fuzz：同 seed 同 reps 结果稳定，reps 变化则重新取样", () => {
  assert.equal(fuzzFactor(OPTS.seedKey, 3), fuzzFactor(OPTS.seedKey, 3));
  const values = new Set(Array.from({ length: 50 }, (_, i) => fuzzFactor(OPTS.seedKey, i)));
  assert.ok(values.size > 1);
});

// ---------- 学习步算术（Anki steps.rs） ----------

test("学习步：Again 回第一步，Hard 首步取均值，Good 走下一步", () => {
  assert.equal(againDelaySecs(LEARNING_STEPS_SEC), 60);
  assert.equal(hardDelaySecs(LEARNING_STEPS_SEC, 0), 330); // (60+600)/2
  assert.equal(hardDelaySecs(LEARNING_STEPS_SEC, 1), 600); // 重复当前步
  assert.equal(goodDelaySecs(LEARNING_STEPS_SEC, 0), 600);
  assert.equal(goodDelaySecs(LEARNING_STEPS_SEC, 1), null); // 最后一步 → 毕业
  // 单步（再学习 10m）：Hard = 1.5 倍 = 900s
  assert.equal(hardDelaySecs(RELEARNING_STEPS_SEC, 0), 900);
});

// ---------- SM-2（Anki V3 经典调度器） ----------

test("SM-2：新卡「一般」进入第二步（10 分钟），不直接毕业", () => {
  const next = applyGrade(initialCardState(NOW), 3, NOW, opts("sm2"));
  assert.equal(next.state, "learning");
  assert.equal(next.learningStep, 1);
  assert.equal(next.easeFactor, 2.5);
  const mins = (next.dueAt - NOW) / 60000;
  assert.ok(mins >= 10 && mins <= 12.5, `10 分钟步 + 秒级扰动，实际 ${mins}`);
});

test("SM-2：新卡「忘记」回到第一步（1 分钟），「困难」5.5 分钟", () => {
  const again = applyGrade(initialCardState(NOW), 1, NOW, opts("sm2"));
  assert.equal(again.state, "learning");
  assert.equal(again.learningStep, 0);
  const againMin = (again.dueAt - NOW) / 60000;
  assert.ok(againMin >= 1 && againMin <= 1.25);

  const hard = applyGrade(initialCardState(NOW), 2, NOW, opts("sm2"));
  assert.equal(hard.state, "learning");
  assert.equal(hard.learningStep, 0); // 困难停在当前步
  const hardMin = (hard.dueAt - NOW) / 60000;
  assert.ok(hardMin >= 5.5 && hardMin <= 6.875, `5.5 分钟 + 扰动，实际 ${hardMin}`);
});

test("SM-2：两步走完后「一般」毕业 1 天，ease 为初始 2.5", () => {
  let card = applyGrade(initialCardState(NOW), 3, NOW, opts("sm2"));
  card = applyGrade(card, 3, NOW + 10 * 60000, opts("sm2"));
  assert.equal(card.state, "review");
  assert.equal(card.intervalDays, 1); // 1 天无 fuzz
  assert.equal(card.easeFactor, 2.5); // 毕业设初始 ease，学习阶段从不调整
});

test("SM-2：新卡「简单」直接毕业 4 天（fuzz 区间 3–5），ease 仍为 2.5", () => {
  const next = applyGrade(initialCardState(NOW), 4, NOW, opts("sm2"));
  assert.equal(next.state, "review");
  assert.ok(next.intervalDays >= 3 && next.intervalDays <= 5, `4 天 fuzz 后 ${next.intervalDays}`);
  assert.equal(next.easeFactor, 2.5); // 不是简化版的 2.65
});

function reviewCard(intervalDays: number, easeFactor = 2.5): SrsCardState {
  return {
    ...initialCardState(NOW),
    state: "review",
    easeFactor,
    intervalDays,
    reps: 5,
    lapses: 0,
    lastReviewedAt: NOW - intervalDays * DAY_MS, // 按时复习
  };
}

test("SM-2：复习「一般」= 间隔 × ease（fuzz 区间内），ease 不变", () => {
  const card = reviewCard(4); // raw = 4 × 2.5 = 10 → fuzz [8,12]
  const next = applyGrade(card, 3, NOW, opts("sm2"));
  assert.equal(next.state, "review");
  assert.equal(next.easeFactor, 2.5); // Good 不动 ease
  assert.ok(next.intervalDays >= 8 && next.intervalDays <= 12);
});

test("SM-2：复习三档间隔满足 hard < good < easy（含 fuzz 后）", () => {
  const card = reviewCard(10);
  const p = previewIntervals(card, NOW, opts("sm2"));
  const hard = days(p[2], NOW);
  const good = days(p[3], NOW);
  const easy = days(p[4], NOW);
  assert.ok(hard >= 11, `hard ≥ 间隔+1，实际 ${hard}`); // 10×1.2=12，min 11，fuzz [11,13]
  assert.ok(good > hard, `good(${good}) > hard(${hard})`);
  assert.ok(easy > good, `easy(${easy}) > good(${good})`);
});

test("SM-2：复习「困难/简单」调整 ease ±0.15，「忘记」−0.2 并进入再学习", () => {
  const hard = applyGrade(reviewCard(4), 2, NOW, opts("sm2"));
  assert.equal(hard.easeFactor, 2.35);
  const easy = applyGrade(reviewCard(4), 4, NOW, opts("sm2"));
  assert.equal(easy.easeFactor, 2.65);

  const again = applyGrade(reviewCard(4), 1, NOW, opts("sm2"));
  assert.equal(again.state, "relearning");
  assert.equal(again.easeFactor, 2.3);
  assert.equal(again.lapses, 1);
  assert.equal(again.intervalDays, 1); // 新间隔 0% → 重置 1 天
  assert.ok((again.dueAt - NOW) / 60000 >= 10); // 10 分钟再学习步
});

test("SM-2：迟到复习给「一般」加分（days_late/2）", () => {
  const base = reviewCard(4);
  const late = { ...base, lastReviewedAt: NOW - 10 * DAY_MS }; // 迟到 6 天
  const next = applyGrade(late, 3, NOW, opts("sm2"));
  // raw = (4 + 6/2) × 2.5 = 17.5 → fuzz [15,20]
  assert.ok(next.intervalDays >= 15 && next.intervalDays <= 20, `实际 ${next.intervalDays}`);
});

test("SM-2：提前复习走独立公式且不施加 fuzz", () => {
  const card = reviewCard(10); // 排期 10 天
  const early = { ...card, lastReviewedAt: NOW - 4 * DAY_MS }; // 只过 4 天
  const p = previewIntervals(early, NOW, opts("sm2"));
  // hard = max(4×1.2, 10×0.6) = 6；good = max(4×2.5, 10) = 10；easy = 10×1.15 = 11.5 → 12
  assert.equal(days(p[2], NOW), 6);
  assert.equal(days(p[3], NOW), 10);
  assert.equal(days(p[4], NOW), 12);
});

test("SM-2：再学习毕业「一般」1 天、「简单」2 天", () => {
  const lapsed = applyGrade(reviewCard(4), 1, NOW, opts("sm2"));
  const good = applyGrade(lapsed, 3, NOW + 10 * 60000, opts("sm2"));
  assert.equal(good.state, "review");
  assert.equal(good.intervalDays, 1);
  const easy = applyGrade(lapsed, 4, NOW + 10 * 60000, opts("sm2"));
  assert.equal(easy.state, "review");
  assert.equal(easy.intervalDays, 2);
});

test("SM-2：ease 下限 1.3，无上限", () => {
  const floored = applyGrade(reviewCard(4, 1.35), 1, NOW, opts("sm2"));
  assert.equal(floored.easeFactor, 1.3);
  // Easy 反复加分不受 3.0 之类的上限约束（Anki 不设上限）
  let rising = reviewCard(30, 2.9);
  for (let i = 0; i < 3; i++) {
    rising.lastReviewedAt = NOW - rising.intervalDays * DAY_MS;
    rising = applyGrade(rising, 4, NOW + i, opts("sm2"));
  }
  assert.ok(rising.easeFactor > 3.0);
});

test("SM-2：间隔封顶 36500 天", () => {
  let card = reviewCard(30000);
  card.easeFactor = 3.0;
  for (let i = 0; i < 10; i++) {
    card.lastReviewedAt = NOW - card.intervalDays * DAY_MS;
    card = applyGrade(card, 4, NOW + i, opts("sm2"));
  }
  assert.equal(card.intervalDays, 36500);
});

// ---------- FSRS（Anki 默认集成方式） ----------

test("FSRS：新卡「一般」走学习步，两次「一般」后以 S0(Good)≈2.3 天毕业", () => {
  let card = applyGrade(initialCardState(NOW), 3, NOW, opts("fsrs"));
  assert.equal(card.state, "learning");
  assert.ok(card.stability > 2 && card.stability < 2.4); // S0(Good) = w[2] = 2.3065
  assert.ok(card.difficulty >= 1 && card.difficulty <= 10);

  card = applyGrade(card, 3, NOW + 10 * 60000, opts("fsrs"));
  assert.equal(card.state, "review");
  assert.equal(card.intervalDays, 2); // round(2.31)，无 fuzz
});

test("FSRS：新卡「简单」直接毕业，S0(Easy)≈8.3，间隔落在 fuzz 区间 [6,10]", () => {
  const next = applyGrade(initialCardState(NOW), 4, NOW, opts("fsrs"));
  assert.equal(next.state, "review");
  assert.ok(next.stability > 8 && next.stability < 8.4); // S0(Easy) = w[3] = 8.2956
  assert.ok(next.intervalDays >= 6 && next.intervalDays <= 10, `实际 ${next.intervalDays}`);
  assert.ok(next.difficulty <= 1.05); // D0(Easy) 触底 1
});

test("FSRS：学习步内的每次评分都更新记忆态", () => {
  let card = applyGrade(initialCardState(NOW), 1, NOW, opts("fsrs"));
  const s0 = card.stability;
  const d0 = card.difficulty;
  card = applyGrade(card, 2, NOW + 60000, opts("fsrs"));
  assert.ok(card.stability !== s0 || card.difficulty !== d0);
  assert.equal(card.state, "learning");
});

test("FSRS：复习「一般」按目标留存率 0.9 排期，间隔 ≈ 稳定性且稳定性增长", () => {
  const card = applyGrade(initialCardState(NOW), 4, NOW, opts("fsrs")); // S ≈ 8.3
  const sBefore = card.stability;
  card.lastReviewedAt = NOW - card.intervalDays * DAY_MS; // 按时
  const next = applyGrade(card, 3, NOW, opts("fsrs"));
  assert.equal(next.state, "review");
  assert.ok(next.stability > sBefore); // 成功回忆提升稳定性
  assert.ok(
    next.intervalDays >= Math.round(next.stability) - 4 &&
      next.intervalDays <= Math.round(next.stability) + 4,
    `DR=0.9 时间隔 ≈ 稳定性（±fuzz）：ivl=${next.intervalDays} S=${next.stability}`,
  );
});

test("FSRS：遗忘进入再学习，稳定性下降，毕业后回到复习态", () => {
  const card = applyGrade(initialCardState(NOW), 4, NOW, opts("fsrs"));
  card.lastReviewedAt = NOW - card.intervalDays * DAY_MS;
  const sBefore = card.stability;
  const lapsed = applyGrade(card, 1, NOW, opts("fsrs"));
  assert.equal(lapsed.state, "relearning");
  assert.equal(lapsed.lapses, 1);
  assert.ok(lapsed.stability < sBefore); // 遗忘后稳定性骤降
  assert.ok((lapsed.dueAt - NOW) / 60000 >= 10); // 10 分钟再学习步

  const regrad = applyGrade(lapsed, 3, NOW + 10 * 60000, opts("fsrs"));
  assert.equal(regrad.state, "review");
  assert.ok(regrad.intervalDays >= 1);
});

test("FSRS：复习三档间隔单调递增", () => {
  const card = applyGrade(initialCardState(NOW), 4, NOW, opts("fsrs"));
  card.lastReviewedAt = NOW - card.intervalDays * DAY_MS;
  const p = previewIntervals(card, NOW, opts("fsrs"));
  const hard = days(p[2], NOW);
  const good = days(p[3], NOW);
  const easy = days(p[4], NOW);
  assert.ok(hard < good && good < easy, `hard=${hard} good=${good} easy=${easy}`);
});

// ---------- 两算法通用 ----------

test("同 seed 同输入结果确定，预览与实际评分一致", () => {
  const card = reviewCard(6);
  for (const algorithm of ["sm2", "fsrs"] as const) {
    const a1 = applyGrade(card, 3, NOW, { algorithm, ...OPTS });
    const a2 = applyGrade(card, 3, NOW, { algorithm, ...OPTS });
    assert.deepEqual(a1, a2);
    const preview = previewIntervals(card, NOW, { algorithm, ...OPTS });
    assert.equal(preview[3], a1.dueAt);
  }
});

// ---------- 算法切换换算 ----------

test("SM-2 → FSRS：stability = 间隔，difficulty 由 ease 反推（fsrs-rs 公式）", () => {
  const fwd = sm2MemoryState(2.5, 10);
  assert.ok(Math.abs(fwd.stability - 10) < 1e-6); // 留存率 0.9 时 stability = interval
  assert.ok(fwd.difficulty > 6 && fwd.difficulty < 7.5, `ease 2.5 → D=${fwd.difficulty}`);

  const harder = sm2MemoryState(1.3, 10);
  assert.ok(harder.difficulty > fwd.difficulty); // ease 越低难度越高
});

test("SM-2 ↔ FSRS 换算可逆", () => {
  const fwd = sm2MemoryState(2.5, 10);
  const back = fsrsEaseAndInterval(fwd.stability, fwd.difficulty);
  assert.ok(Math.abs(back.easeFactor - 2.5) < 1e-3);
  assert.equal(back.intervalDays, 10);
});

test("convertCardState：复习卡换向 FSRS、学习卡记忆态置空且换回无损", () => {
  const review = reviewCard(10, 2.2);
  const toFsrs = convertCardState(review, "fsrs");
  assert.equal(toFsrs.state, "review");
  assert.ok(toFsrs.stability > 9.9 && toFsrs.stability < 10.1);
  assert.ok(toFsrs.difficulty >= 1 && toFsrs.difficulty <= 10);
  // 换回 SM-2 不丢语义
  const back = convertCardState(toFsrs, "sm2");
  assert.equal(back.state, "review");
  assert.ok(Math.abs(back.easeFactor - 2.2) < 0.01);
  assert.equal(back.intervalDays, 10);

  const learning = applyGrade(initialCardState(NOW), 1, NOW, opts("sm2"));
  const empty = convertCardState(learning, "fsrs");
  assert.equal(empty.stability, 0);
  assert.equal(empty.difficulty, 0);
  assert.equal(empty.state, "learning"); // 学习进度保留
  const restored = convertCardState(empty, "sm2");
  assert.equal(restored.easeFactor, 2.5);
});

// ---------- 元数据与展示 ----------

test("算法元数据与守卫", () => {
  assert.ok(isAlgorithmId("sm2") && isAlgorithmId("fsrs"));
  assert.ok(!isAlgorithmId("fsrs2"));
  assert.equal(ALGORITHMS.fsrs.badge, "推荐");
  assert.ok(ALGORITHMS.fsrs.description.length > 10);
  assert.ok(ALGORITHMS.sm2.description.length > 10);
});

test("formatInterval 输出", () => {
  assert.equal(formatInterval(NOW + 30 * 60000, NOW), "30 分钟");
  assert.equal(formatInterval(NOW + 2 * 3600000, NOW), "2 小时");
  assert.equal(formatInterval(NOW + DAY_MS, NOW), "1 天");
  assert.equal(formatInterval(NOW + 2.5 * DAY_MS, NOW), "2.5 天");
  assert.equal(formatInterval(NOW + 45 * DAY_MS, NOW), "45 天");
  assert.equal(formatInterval(NOW + 90 * DAY_MS, NOW), "3 个月");
});
