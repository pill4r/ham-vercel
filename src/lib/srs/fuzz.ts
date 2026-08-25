// Anki 间隔扰动（fuzz）的忠实移植（ankitects/anki rslib/src/scheduler/states/fuzz.rs）。
// 目的：把同一天到期的卡片摊开，避免堆积。
// 与 Anki 的唯一差异：随机因子由 seedKey+reps 哈希出的确定性 PRNG 生成——分布与
// Anki 完全一致（区间边界与取法相同），同一张卡同一次评分的结果稳定可复现；
// Anki 用 StdRng(card.id + reps)，具体取值不同但不影响行为特征。

const FUZZ_RANGES = [
  { start: 2.5, end: 7, factor: 0.15 },
  { start: 7, end: 20, factor: 0.1 },
  { start: 20, end: Infinity, factor: 0.05 },
] as const;

export function fuzzDelta(interval: number): number {
  if (interval < 2.5) return 0;
  let delta = 1;
  for (const r of FUZZ_RANGES) {
    delta += r.factor * Math.max(0, Math.min(interval, r.end) - r.start);
  }
  return delta;
}

function fuzzBounds(interval: number): [number, number] {
  const d = fuzzDelta(interval);
  return [Math.round(interval - d), Math.round(interval + d)];
}

export function constrainedFuzzBounds(
  interval: number,
  minimum: number,
  maximum: number,
): [number, number] {
  const min = Math.min(minimum, maximum);
  const i = Math.min(Math.max(interval, min), maximum);
  let [lower, upper] = fuzzBounds(i);
  lower = Math.min(Math.max(lower, min), maximum);
  upper = Math.min(Math.max(upper, min), maximum);
  if (upper === lower && upper > 2 && upper < maximum) {
    upper = lower + 1;
  }
  return [lower, upper];
}

// —— 确定性 PRNG ——
function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 某张卡第 reps 次评分的稳定随机因子 ∈ [0,1)：随评分次数变化，同一时刻计算结果一致
export function fuzzFactor(seedKey: string, reps: number): number {
  return mulberry32((fnv1a32(seedKey) + reps) >>> 0)();
}

// with_review_fuzz：按 [minimum, maximum] 约束后的扰动区间取值（间隔 < 2.5 时等价于取整截断）
export function withReviewFuzz(
  factor: number,
  interval: number,
  minimum: number,
  maximum: number,
): number {
  const [lower, upper] = constrainedFuzzBounds(interval, minimum, maximum);
  return Math.floor(lower + factor * (1 + upper - lower));
}

// minimum_review_fuzz_interval：防止 fuzz 把间隔压到上次排期之下（换参数/换算法重排时用）
export function minimumReviewFuzzInterval(
  interval: number,
  previousInterval: number,
  maximumInterval: number,
): number {
  const rounded = Math.round(interval);
  const upper = constrainedFuzzBounds(interval, 1, maximumInterval)[1];
  if (rounded > previousInterval) return previousInterval + 1;
  if (previousInterval <= upper) return previousInterval;
  return 0;
}

// 学习步秒级扰动：最多 +25%，且不超过 +5 分钟（answering/learning.rs learning_ivl_with_fuzz）
export function learningSecsWithFuzz(factor: number, secs: number): number {
  const maxExtra = Math.min(secs * 0.25, 300);
  return secs + factor * maxExtra;
}
