// 选项乱序：同一会话内保持稳定（持久化到练习进度），
// 每次新会话重新洗牌，避免"记位置不记内容"。
import type { QuestionItem } from "@/types/question";

export function shuffledIndices(count: number): number[] {
  const arr = Array.from({ length: count }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 选项字母（A./B./C.）随内容一起移动，answer_keys 始终指向原始字母，
// 因此判卷与"正确答案"显示无需任何映射
export function applyDisplayOrder(q: QuestionItem, order: number[] | undefined): QuestionItem {
  if (!order || order.length === 0) return q;
  return { ...q, options: order.map((i) => q.options[i]).filter(Boolean) };
}
