// 卡片唯一标识：题号 codes.J（逗号多值取第一个）+ 题目内容哈希。
// 题库中存在大量重复题号（如 "LX" 在 A 类被 167 题共用），
// 因此用内容哈希消歧：同一题号的相同题目共享一张卡（真重复题），
// 不同题目各自成卡。内容哈希保证题库更新（增删题目）时已有卡片键尽量稳定。
import type { QuestionItem } from "@/types/question";

function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function contentHash(q: QuestionItem): string {
  const content = `${q.question}|${q.options.map((o) => `${o.key}:${o.text}`).join(";")}`;
  return fnv1a(content);
}

export function questionKey(bank: string, q: QuestionItem): string {
  const j = (q.codes?.J || "").trim();
  const primaryJ = j.includes(",") ? j.split(",")[0].trim() : j;
  const h = contentHash(q);
  if (primaryJ) return `${primaryJ}#${h}`;
  return `${bank}:${q.id ?? "pos"}#${h}`;
}
