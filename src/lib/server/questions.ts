// 服务端判卷：直接读部署包内 public/questions/*.json，作为答案的单一事实源
import { promises as fs } from "fs";
import path from "path";
import type { QuestionItem } from "@/types/question";
import { questionKey } from "@/lib/question-key";

const cache = new Map<string, QuestionItem[]>();

export function isBank(v: string | null): v is "A" | "B" | "C" {
  return v === "A" || v === "B" || v === "C";
}

export async function loadBankQuestions(bank: "A" | "B" | "C"): Promise<QuestionItem[]> {
  const hit = cache.get(bank);
  if (hit) return hit;
  const file = path.join(process.cwd(), "public", "questions", `${bank}.json`);
  const raw = await fs.readFile(file, "utf8");
  const parsed = JSON.parse(raw) as QuestionItem[];
  if (!Array.isArray(parsed)) throw new Error(`Invalid question bank: ${bank}`);
  cache.set(bank, parsed);
  return parsed;
}

export function arraysEqualUnordered(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

// 返回 undefined 表示题目不存在（题库更新后 key 失效等）
export async function gradeAnswer(
  bank: "A" | "B" | "C",
  qKey: string,
  selected: string[],
): Promise<{ correct: boolean; question: QuestionItem } | undefined> {
  const questions = await loadBankQuestions(bank);
  const q = questions.find((item) => questionKey(bank, item) === qKey);
  if (!q) return undefined;
  return { correct: arraysEqualUnordered(selected, q.answer_keys), question: q };
}
