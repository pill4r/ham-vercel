// 复习进度 DTO，API 与前端共用
import type { CardState, Grade } from "@/lib/srs";

export type ReviewCardDto = {
  questionKey: string;
  state: CardState;
  easeFactor: number;
  intervalDays: number;
  dueAt: number; // epoch ms
  reps: number;
  lapses: number;
  lastGrade: Grade | null;
  lastAnsweredCorrect: boolean | null;
  lastReviewedAt: number | null; // epoch ms
  createdAt: number; // epoch ms，卡片首次学习时间（每日新卡计数用）
};

export type GradeRequest = {
  bank: "A" | "B" | "C";
  questionKey: string;
  selected: string[];
  grade: Grade;
};

export type GradeResponse = {
  correct: boolean;
  card: ReviewCardDto;
};
