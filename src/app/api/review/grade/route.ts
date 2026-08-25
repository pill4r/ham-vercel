import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getExistingSessionUser } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { gradeAnswer, isBank } from "@/lib/server/questions";
import {
  applyGrade,
  initialCardState,
  isAlgorithmId,
  type Grade,
  type SrsCardState,
} from "@/lib/srs";
import type { ReviewCardDto } from "@/types/review";

const bodySchema = z.object({
  bank: z.enum(["A", "B", "C"]),
  questionKey: z.string().min(1),
  selected: z.array(z.string()).max(8),
  grade: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
});

function toDto(r: Record<string, unknown>): ReviewCardDto {
  return {
    questionKey: r.question_key as string,
    state: r.state as ReviewCardDto["state"],
    easeFactor: r.ease_factor as number,
    intervalDays: r.interval_days as number,
    stability: r.stability as number,
    difficulty: r.difficulty as number,
    learningStep: r.learning_step as number,
    dueAt: new Date(r.due_at as string).getTime(),
    reps: r.reps as number,
    lapses: r.lapses as number,
    lastGrade: (r.last_grade as Grade | null) ?? null,
    lastAnsweredCorrect:
      r.last_answered_correct === null || r.last_answered_correct === undefined
        ? null
        : Boolean(r.last_answered_correct),
    lastReviewedAt: r.last_reviewed_at ? new Date(r.last_reviewed_at as string).getTime() : null,
    createdAt: new Date(r.created_at as string).getTime(),
  };
}

export async function POST(req: NextRequest) {
  const user = await getExistingSessionUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  let parsed;
  try {
    parsed = bodySchema.safeParse(await req.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "参数错误" },
      { status: 400 },
    );
  }
  const { bank, questionKey, selected, grade } = parsed.data;
  if (!isBank(bank)) {
    return NextResponse.json({ error: "无效的题库" }, { status: 400 });
  }

  try {
    // 服务端判卷：答案以部署包内题库 JSON 为准
    const graded = await gradeAnswer(bank, questionKey, selected);
    if (!graded) {
      return NextResponse.json({ error: "题目不存在，可能题库已更新" }, { status: 404 });
    }

    const db = getDb();
    const now = Date.now();

    const algoResult = await db.query("SELECT srs_algorithm FROM users WHERE id = $1", [user.id]);
    const algorithmRaw = algoResult.rows[0]?.srs_algorithm;
    const algorithm = isAlgorithmId(algorithmRaw) ? algorithmRaw : "sm2";

    const existing = await db.query(
      `SELECT question_key, state, ease_factor, interval_days, stability, difficulty,
              learning_step, due_at, reps, lapses, last_reviewed_at
       FROM review_cards WHERE user_id = $1 AND bank = $2 AND question_key = $3`,
      [user.id, bank, questionKey],
    );

    const prevRow = existing.rows[0];
    const prevState: SrsCardState = prevRow
      ? {
          state: prevRow.state as SrsCardState["state"],
          easeFactor: prevRow.ease_factor,
          intervalDays: prevRow.interval_days,
          stability: prevRow.stability,
          difficulty: prevRow.difficulty,
          learningStep: prevRow.learning_step,
          dueAt: new Date(prevRow.due_at).getTime(),
          reps: prevRow.reps,
          lapses: prevRow.lapses,
          lastReviewedAt: prevRow.last_reviewed_at
            ? new Date(prevRow.last_reviewed_at).getTime()
            : null,
        }
      : initialCardState(now);

    const next = applyGrade(prevState, grade, now, {
      algorithm,
      seedKey: `${bank}:${questionKey}`,
    });

    const upserted = await db.query(
      `INSERT INTO review_cards
         (user_id, bank, question_key, state, ease_factor, interval_days,
          stability, difficulty, learning_step, due_at,
          reps, lapses, last_grade, last_answered_correct, last_reviewed_at)
       VALUES ($1,$2,$3,$4,$5,$6, $7,$8,$9,$10, $11,$12,$13,$14,$15)
       ON CONFLICT (user_id, bank, question_key) DO UPDATE SET
         state = EXCLUDED.state,
         ease_factor = EXCLUDED.ease_factor,
         interval_days = EXCLUDED.interval_days,
         stability = EXCLUDED.stability,
         difficulty = EXCLUDED.difficulty,
         learning_step = EXCLUDED.learning_step,
         due_at = EXCLUDED.due_at,
         reps = EXCLUDED.reps,
         lapses = EXCLUDED.lapses,
         last_grade = EXCLUDED.last_grade,
         last_answered_correct = EXCLUDED.last_answered_correct,
         last_reviewed_at = EXCLUDED.last_reviewed_at
       RETURNING question_key, state, ease_factor, interval_days, stability, difficulty,
                 learning_step, due_at, reps, lapses,
                 last_grade, last_answered_correct, last_reviewed_at, created_at`,
      [
        user.id,
        bank,
        questionKey,
        next.state,
        next.easeFactor,
        next.intervalDays,
        next.stability,
        next.difficulty,
        next.learningStep,
        new Date(next.dueAt),
        next.reps,
        next.lapses,
        grade,
        graded.correct,
        new Date(now),
      ],
    );

    // 逐次评分日志（统计用）；与卡片写入同一 try 块，失败按 500 处理
    await db.query(
      `INSERT INTO review_logs (user_id, bank, question_key, grade, correct)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.id, bank, questionKey, grade, graded.correct],
    );

    return NextResponse.json({ correct: graded.correct, card: toDto(upserted.rows[0]) });
  } catch (err) {
    console.error("grade error:", err);
    return NextResponse.json({ error: "提交失败，请稍后重试" }, { status: 500 });
  }
}
