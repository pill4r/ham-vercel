// 统计的纯函数部分：连续打卡、日线补零。与 API 返回的 Asia/Shanghai 日字符串配套。

// 当前上海时区日期（YYYY-MM-DD）
export function shanghaiToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(now);
}

function shiftDay(day: string, deltaDays: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

// 连续打卡：从今天往前数；今天还没复习则从昨天起算（今天的打卡还没开始，不清零）
export function computeStreak(activeDays: Iterable<string>, today: string): number {
  const set = new Set(activeDays);
  let cursor = set.has(today) ? today : shiftDay(today, -1);
  let streak = 0;
  while (set.has(cursor)) {
    streak++;
    cursor = shiftDay(cursor, -1);
  }
  return streak;
}

// 补全日线：把 daily（仅活动日）扩展为截至 today 的连续 days 天序列（旧→新，空白天补零）
export function fillDaily(
  daily: { day: string; total: number; correct: number }[],
  today: string,
  days: number,
): { day: string; total: number; correct: number }[] {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const out: { day: string; total: number; correct: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = shiftDay(today, -i);
    const hit = byDay.get(day);
    out.push(hit ? { ...hit } : { day, total: 0, correct: 0 });
  }
  return out;
}

export function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}
