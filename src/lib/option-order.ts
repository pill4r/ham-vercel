// 选项乱序：显示时字母始终按 A、B、C…顺序排列，题目内容在字母下随机换位。
// 内部判卷/存档仍用题库原始选项键，只在显示层做"内容 ↔ 字母"的置换，
// 因此同一道题每次会话的正确答案字母可能不同，防止记住位置而非内容。
import type { QuestionItem } from "@/types/question";

const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];

export function shuffledIndices(count: number): number[] {
  const arr = Array.from({ length: count }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function letterIndex(letter: string): number {
  return LETTERS.indexOf(letter);
}

export type DisplayQuestion = {
  question: QuestionItem; // 选项已按乱序重排、字母重标、answer_keys 已映射为显示字母
  toOriginalKey: (displayLetter: string) => string; // 显示字母 -> 原始选项键
  toDisplayLetter: (originalKey: string) => string; // 原始选项键 -> 显示字母
};

export function toDisplayQuestion(q: QuestionItem, order: number[]): DisplayQuestion {
  // 显示位置 pos 上放原始索引 order[pos] 的内容，并标上字母 LETTERS[pos]
  const options = order.map((origIdx, pos) => ({
    ...q.options[origIdx],
    key: LETTERS[pos],
  }));
  const posOfOriginal = new Map<string, number>();
  order.forEach((origIdx, pos) => posOfOriginal.set(q.options[origIdx].key, pos));
  const toDisplayLetter = (originalKey: string) =>
    LETTERS[posOfOriginal.get(originalKey) ?? 0];
  return {
    question: {
      ...q,
      options,
      answer_keys: q.answer_keys.map(toDisplayLetter),
    },
    toOriginalKey: (displayLetter) => {
      const pos = letterIndex(displayLetter);
      const origIdx = order[pos];
      return origIdx !== undefined ? q.options[origIdx].key : displayLetter;
    },
    toDisplayLetter,
  };
}
