import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getExistingSessionUser } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { convertCardState, isAlgorithmId, type SrsCardState } from "@/lib/srs";

const bodySchema = z.object({
  algorithm: z.enum(["sm2", "fsrs"]),
});

async function getCurrentAlgorithm(userId: string): Promise<"sm2" | "fsrs"> {
  const db = getDb();
  const { rows } = await db.query("SELECT srs_algorithm FROM users WHERE id = $1", [userId]);
  const raw = rows[0]?.srs_algorithm;
  return isAlgorithmId(raw) ? raw : "sm2";
}

export async function GET() {
  const user = await getExistingSessionUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  try {
    return NextResponse.json({ algorithm: await getCurrentAlgorithm(user.id) });
  } catch (err) {
    console.error("algorithm get error:", err);
    return NextResponse.json({ error: "读取设置失败" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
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
    return NextResponse.json({ error: "参数错误" }, { status: 400 });
  }
  const target = parsed.data.algorithm;

  try {
    const db = getDb();
    const current = await getCurrentAlgorithm(user.id);
    if (current !== target) {
      // 换算该用户全部卡片到目标算法的状态字段（fsrs-rs memory_state_from_sm2 及其逆）
      const { rows } = await db.query(
        `SELECT bank, question_key, state, ease_factor, interval_days, stability,
                difficulty, learning_step, due_at, reps, lapses, last_reviewed_at
         FROM review_cards WHERE user_id = $1`,
        [user.id],
      );
      const converted = rows.map((r) => {
        const card: SrsCardState = {
          state: r.state,
          easeFactor: r.ease_factor,
          intervalDays: r.interval_days,
          stability: r.stability,
          difficulty: r.difficulty,
          learningStep: r.learning_step,
          dueAt: new Date(r.due_at).getTime(),
          reps: r.reps,
          lapses: r.lapses,
          lastReviewedAt: r.last_reviewed_at ? new Date(r.last_reviewed_at).getTime() : null,
        };
        const c = convertCardState(card, target);
        return [
          r.bank,
          r.question_key,
          c.state,
          c.easeFactor,
          c.intervalDays,
          c.stability,
          c.difficulty,
          c.learningStep,
        ];
      });

      if (converted.length > 0) {
        await db.query(
          `UPDATE review_cards AS r SET
             state = v.state, ease_factor = v.ease, interval_days = v.ivl,
             stability = v.st, difficulty = v.diff, learning_step = v.step
           FROM (
             SELECT * FROM unnest(
               $1::text[], $2::text[], $3::text[],
               $4::real[], $5::real[], $6::real[], $7::real[], $8::int[]
             ) AS t(bank, question_key, state, ease, ivl, st, diff, step)
           ) AS v
           WHERE r.user_id = $9 AND r.bank = v.bank AND r.question_key = v.question_key`,
          [
            converted.map((c) => c[0]),
            converted.map((c) => c[1]),
            converted.map((c) => c[2]),
            converted.map((c) => c[3]),
            converted.map((c) => c[4]),
            converted.map((c) => c[5]),
            converted.map((c) => c[6]),
            converted.map((c) => c[7]),
            user.id,
          ],
        );
      }
      await db.query("UPDATE users SET srs_algorithm = $1 WHERE id = $2", [target, user.id]);
    }
    return NextResponse.json({ algorithm: target });
  } catch (err) {
    console.error("algorithm put error:", err);
    return NextResponse.json({ error: "保存设置失败" }, { status: 500 });
  }
}
