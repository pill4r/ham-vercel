// 复习进度同步：远端拉取 + localStorage 缓存 + 离线评分队列
import { apiGet, apiPost } from "@/lib/api-client";
import type { GradeRequest, GradeResponse, ReviewCardDto } from "@/types/review";
import type { QuestionBankType } from "@/types/question-bank";

const progressKey = (bank: QuestionBankType) => `review:progress:${bank}`;
const pendingKey = "review:pendingGrades";
const newCountKey = (bank: QuestionBankType, day: string) => `review:newSeen:${bank}:${day}`;

export function localDay(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// ---------- 进度缓存 ----------
export function loadCachedProgress(bank: QuestionBankType): ReviewCardDto[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(progressKey(bank));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { cards: ReviewCardDto[] };
    return Array.isArray(parsed.cards) ? parsed.cards : null;
  } catch {
    return null;
  }
}

export async function fetchProgress(bank: QuestionBankType): Promise<ReviewCardDto[]> {
  const data = await apiGet<{ cards: ReviewCardDto[] }>(
    `/api/review/progress?bank=${bank}`,
  );
  try {
    window.localStorage.setItem(
      progressKey(bank),
      JSON.stringify({ cards: data.cards, fetchedAt: Date.now() }),
    );
  } catch {
    // 缓存失败不影响功能
  }
  return data.cards;
}

// ---------- 每日新卡计数（按设备本地日期，跨设备略有误差可接受） ----------
export function getNewSeenToday(bank: QuestionBankType): number {
  if (typeof window === "undefined") return 0;
  try {
    return Number(window.localStorage.getItem(newCountKey(bank, localDay())) || "0");
  } catch {
    return 0;
  }
}

export function incNewSeenToday(bank: QuestionBankType, by = 1): void {
  if (typeof window === "undefined") return;
  try {
    const cur = getNewSeenToday(bank);
    window.localStorage.setItem(newCountKey(bank, localDay()), String(cur + by));
  } catch {
    // ignore
  }
}

// ---------- 每日新卡限额 ----------
export function getDailyNewLimit(defaultValue: number): number {
  if (typeof window === "undefined") return defaultValue;
  try {
    const raw = window.localStorage.getItem("review:dailyNewLimit");
    if (raw === null) return defaultValue;
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 200 ? Math.floor(v) : defaultValue;
  } catch {
    return defaultValue;
  }
}

export function setDailyNewLimit(value: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("review:dailyNewLimit", String(Math.max(0, Math.min(200, Math.floor(value)))));
  } catch {
    // ignore
  }
}

// ---------- 离线评分队列 ----------
function readPending(): GradeRequest[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(pendingKey);
    const parsed = raw ? (JSON.parse(raw) as GradeRequest[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePending(items: GradeRequest[]): void {
  try {
    window.localStorage.setItem(pendingKey, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export function pendingGradeCount(): number {
  return readPending().length;
}

export function queueGrade(entry: GradeRequest): void {
  writePending([...readPending(), entry]);
}

// 顺序 flush：保证同一张卡的多次离线评分按顺序到达服务端
// （服务端按存储状态逐步应用，顺序打乱会导致间隔计算错误）
// 返回是否全部 flush 成功
export async function flushPendingGrades(
  onProgress?: (card: GradeResponse) => void,
): Promise<boolean> {
  const items = readPending();
  if (items.length === 0) return true;
  const remaining = [...items];
  while (remaining.length > 0) {
    const entry = remaining[0];
    try {
      const res = await apiPost<GradeResponse>("/api/review/grade", entry);
      remaining.shift();
      writePending([...remaining]);
      onProgress?.(res);
    } catch {
      // 网络/服务不可用，保留剩余队列，下次再试
      return false;
    }
  }
  return true;
}

// ---------- 提交评分：先尝试在线，失败进离线队列 ----------
export async function submitGrade(entry: GradeRequest): Promise<GradeResponse | null> {
  try {
    return await apiPost<GradeResponse>("/api/review/grade", entry);
  } catch (err) {
    // 401/404/400 属于业务错误，不进队列（登录失效或题目失效重试也无用）
    if (err instanceof Error && "status" in err) {
      const status = (err as { status: number }).status;
      if (status === 400 || status === 401 || status === 404) throw err;
    }
    queueGrade(entry);
    return null;
  }
}
