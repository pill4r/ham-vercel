import { NextRequest, NextResponse } from "next/server";
import { getExistingSessionUser } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { isBank } from "@/lib/server/questions";
import { isAlgorithmId, type CardState, type Grade } from "@/lib/srs";
import type { ReviewCardDto } from "@/types/review";

export async function GET(req: NextRequest) {
  const user = await getExistingSessionUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  const bank = req.nextUrl.searchParams.get("bank");
  if (!isBank(bank)) {
    return NextResponse.json({ error: "无效的题库" }, { status: 400 });
  }
  try {
    const db = getDb();
    const [result, algoResult] = await Promise.all([
      db.query(
        `SELECT question_key, state, ease_factor, interval_days, stability, difficulty,
                learning_step, due_at, reps, lapses,
                last_grade, last_answered_correct, last_reviewed_at, created_at
         FROM review_cards WHERE user_id = $1 AND bank = $2`,
        [user.id, bank],
      ),
      db.query("SELECT srs_algorithm FROM users WHERE id = $1", [user.id]),
    ]);
    const algorithmRaw = algoResult.rows[0]?.srs_algorithm;
    const cards: ReviewCardDto[] = result.rows.map((r) => ({
      questionKey: r.question_key,
      state: r.state as CardState,
      easeFactor: r.ease_factor,
      intervalDays: r.interval_days,
      stability: r.stability,
      difficulty: r.difficulty,
      learningStep: r.learning_step,
      dueAt: new Date(r.due_at).getTime(),
      reps: r.reps,
      lapses: r.lapses,
      lastGrade: (r.last_grade as Grade) ?? null,
      lastAnsweredCorrect:
        r.last_answered_correct === null ? null : Boolean(r.last_answered_correct),
      lastReviewedAt: r.last_reviewed_at ? new Date(r.last_reviewed_at).getTime() : null,
      createdAt: new Date(r.created_at).getTime(),
    }));
    return NextResponse.json({
      cards,
      algorithm: isAlgorithmId(algorithmRaw) ? algorithmRaw : "sm2",
    });
  } catch (err) {
    console.error("progress error:", err);
    return NextResponse.json({ error: "读取进度失败" }, { status: 500 });
  }
}
