// 复习进度 DTO，API 与前端共用
import type { AlgorithmId, CardState, Grade } from "@/lib/srs";

export type ReviewCardDto = {
  questionKey: string;
  state: CardState;
  easeFactor: number;
  intervalDays: number;
  stability: number; // FSRS 记忆稳定性（0 = 未初始化）
  difficulty: number; // FSRS 难度 [1,10]（0 = 未初始化）
  learningStep: number; // 学习/再学习当前步索引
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

export type ProgressResponse = {
  cards: ReviewCardDto[];
  algorithm: AlgorithmId;
};

export type AlgorithmResponse = {
  algorithm: AlgorithmId;
};
