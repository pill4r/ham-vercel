import { test } from "node:test";
import assert from "node:assert/strict";
import { computeStreak, fillDaily, percent, shanghaiToday } from "./stats.ts";

test("连续打卡：今天已复习则计入今天", () => {
  const days = ["2026-08-23", "2026-08-24", "2026-08-25"];
  assert.equal(computeStreak(days, "2026-08-25"), 3);
});

test("连续打卡：今天未复习不清零，从昨天起算", () => {
  const days = ["2026-08-23", "2026-08-24"];
  assert.equal(computeStreak(days, "2026-08-25"), 2);
});

test("连续打卡：中断后只算最近一段", () => {
  const days = ["2026-08-20", "2026-08-21", "2026-08-24", "2026-08-25"];
  assert.equal(computeStreak(days, "2026-08-25"), 2);
});

test("连续打卡：无记录为 0", () => {
  assert.equal(computeStreak([], "2026-08-25"), 0);
});

test("fillDaily：补零并对齐天数", () => {
  const filled = fillDaily(
    [
      { day: "2026-08-24", total: 5, correct: 4 },
      { day: "2026-08-26", total: 2, correct: 2 },
    ],
    "2026-08-26",
    5,
  );
  assert.equal(filled.length, 5);
  assert.deepEqual(
    filled.map((d) => d.day),
    ["2026-08-22", "2026-08-23", "2026-08-24", "2026-08-25", "2026-08-26"],
  );
  assert.equal(filled[2].total, 5);
  assert.equal(filled[3].total, 0);
});

test("percent：整除与零分母", () => {
  assert.equal(percent(4, 5), 80);
  assert.equal(percent(0, 0), 0);
});

test("shanghaiToday：输出 YYYY-MM-DD", () => {
  assert.match(shanghaiToday(new Date("2026-08-25T16:00:00Z")), /^\d{4}-\d{2}-\d{2}$/);
  // UTC 2026-08-25 16:00 = 上海 2026-08-26 00:00
  assert.equal(shanghaiToday(new Date("2026-08-25T16:00:00Z")), "2026-08-26");
});
