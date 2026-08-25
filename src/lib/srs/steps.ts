// Anki 学习步算术（rslib/src/scheduler/states/steps.rs），默认学习步 1m 10m、再学习步 10m。

export const LEARNING_STEPS_SEC = [60, 600] as const;
export const RELEARNING_STEPS_SEC = [600] as const;

// Again：回到第一步
export function againDelaySecs(steps: readonly number[]): number {
  return steps[0];
}

// Hard：第一步取前两步均值（整数秒，避免与 Again 相同）；单步时 1.5 倍（增量封顶一天）；
// 其余情况重复当前步。
export function hardDelaySecs(steps: readonly number[], stepIdx: number): number {
  const current = steps[stepIdx] ?? steps[0];
  if (stepIdx === 0) {
    if (steps.length >= 2) {
      return Math.floor((steps[0] + steps[1]) / 2); // (60+600)/2 = 330s = 5.5 分钟
    }
    return Math.min(Math.floor((steps[0] * 3) / 2), steps[0] + 86400);
  }
  return current;
}

// Good：下一步的延时；已到最后一步返回 null（毕业）
export function goodDelaySecs(steps: readonly number[], stepIdx: number): number | null {
  return stepIdx + 1 < steps.length ? steps[stepIdx + 1] : null;
}
