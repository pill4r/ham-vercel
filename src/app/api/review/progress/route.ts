import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { isBank } from "@/lib/server/questions";
import type { CardState, Grade } from "@/lib/srs";
import type { ReviewCardDto } from "@/types/review";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  const bank = req.nextUrl.searchParams.get("bank");
  if (!isBank(bank)) {
    return NextResponse.json({ error: "无效的题库" }, { status: 400 });
  }
  try {
    const db = getDb();
    const result = await db.query(
      `SELECT question_key, state, ease_factor, interval_days,
              due_at, reps, lapses, last_grade, last_answered_correct, last_reviewed_at, created_at
       FROM review_cards WHERE user_id = $1 AND bank = $2`,
      [user.id, bank],
    );
    const cards: ReviewCardDto[] = result.rows.map((r) => ({
      questionKey: r.question_key,
      state: r.state as CardState,
      easeFactor: r.ease_factor,
      intervalDays: r.interval_days,
      dueAt: new Date(r.due_at).getTime(),
      reps: r.reps,
      lapses: r.lapses,
      lastGrade: (r.last_grade as Grade) ?? null,
      lastAnsweredCorrect:
        r.last_answered_correct === null ? null : Boolean(r.last_answered_correct),
      lastReviewedAt: r.last_reviewed_at ? new Date(r.last_reviewed_at).getTime() : null,
      createdAt: new Date(r.created_at).getTime(),
    }));
    return NextResponse.json({ cards });
  } catch (err) {
    console.error("progress error:", err);
    return NextResponse.json({ error: "读取进度失败" }, { status: 500 });
  }
}
