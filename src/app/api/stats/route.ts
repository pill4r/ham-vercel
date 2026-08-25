import { NextResponse } from "next/server";
import { getExistingSessionUser } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { loadBankQuestions } from "@/lib/server/questions";
import { computeStreak, shanghaiToday } from "@/lib/stats";
import type { BankStat, DailyStat, StatsResponse } from "@/types/stats";
import type { QuestionBankType } from "@/types/question-bank";

const DAY_BUCKET = "Asia/Shanghai";

export async function GET() {
  const user = await getExistingSessionUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  try {
    const db = getDb();
    const [dailyRes, totalRes, dayRes, bankRes] = await Promise.all([
      db.query(
        `SELECT to_char(graded_at AT TIME ZONE $2, 'YYYY-MM-DD') AS day,
                count(*)::int AS total,
                count(*) FILTER (WHERE correct)::int AS correct
         FROM review_logs
         WHERE user_id = $1 AND graded_at >= now() - interval '60 days'
         GROUP BY 1`,
        [user.id, DAY_BUCKET],
      ),
      db.query(
        `SELECT count(*)::int AS reviews,
                count(*) FILTER (WHERE correct)::int AS correct,
                count(DISTINCT (bank || ':' || question_key))::int AS distinct_cards,
                count(*) FILTER (WHERE grade = 1)::int AS g1,
                count(*) FILTER (WHERE grade = 2)::int AS g2,
                count(*) FILTER (WHERE grade = 3)::int AS g3,
                count(*) FILTER (WHERE grade = 4)::int AS g4
         FROM review_logs WHERE user_id = $1`,
        [user.id],
      ),
      db.query(
        `SELECT DISTINCT to_char(graded_at AT TIME ZONE $2, 'YYYY-MM-DD') AS day
         FROM review_logs WHERE user_id = $1`,
        [user.id, DAY_BUCKET],
      ),
      db.query(
        `SELECT bank,
                count(*)::int AS learned,
                count(*) FILTER (WHERE state != 'new' AND due_at <= now())::int AS due
         FROM review_cards WHERE user_id = $1 GROUP BY bank`,
        [user.id],
      ),
    ]);

    const daily: DailyStat[] = dailyRes.rows.map((r) => ({
      day: r.day,
      total: r.total,
      correct: r.correct,
    }));
    const t = totalRes.rows[0];
    const activeDays = dayRes.rows.map((r) => r.day as string);
    const today = shanghaiToday();
    const todayStat = daily.find((d) => d.day === today);

    const learnedByBank = new Map(bankRes.rows.map((r) => [r.bank as string, r]));
    const banks: BankStat[] = await Promise.all(
      (["A", "B", "C"] as const).map(async (bank) => {
        const questions = await loadBankQuestions(bank);
        const row = learnedByBank.get(bank);
        return {
          bank: bank as QuestionBankType,
          total: questions.length,
          learned: row?.learned ?? 0,
          due: row?.due ?? 0,
        };
      }),
    );

    const stats: StatsResponse = {
      today: { total: todayStat?.total ?? 0, correct: todayStat?.correct ?? 0 },
      streak: computeStreak(activeDays, today),
      total: {
        reviews: t.reviews,
        correct: t.correct,
        distinctCards: t.distinct_cards,
        byGrade: { 1: t.g1, 2: t.g2, 3: t.g3, 4: t.g4 },
      },
      daily,
      banks,
    };
    return NextResponse.json(stats);
  } catch (err) {
    console.error("stats error:", err);
    return NextResponse.json({ error: "读取统计失败" }, { status: 500 });
  }
}
