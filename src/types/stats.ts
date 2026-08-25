// 复习统计 DTO，API 与前端共用
import type { QuestionBankType } from "@/types/question-bank";

export type DailyStat = {
  day: string; // YYYY-MM-DD（Asia/Shanghai）
  total: number;
  correct: number;
};

export type BankStat = {
  bank: QuestionBankType;
  total: number; // 题库题目总数
  learned: number; // 已学（有卡片记录）
  due: number; // 当前到期
};

export type StatsResponse = {
  today: { total: number; correct: number };
  streak: number; // 连续打卡天数（以今天或昨天为终点）
  total: {
    reviews: number;
    correct: number;
    distinctCards: number;
    byGrade: { 1: number; 2: number; 3: number; 4: number };
  };
  daily: DailyStat[]; // 近 60 天（仅含有活动的日子，前端补零）
  banks: BankStat[];
};
