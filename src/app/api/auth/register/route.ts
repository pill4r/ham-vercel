import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/server/db";
import { hashPassword, setSessionCookie } from "@/lib/server/auth";

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6, "密码至少 6 位").max(72),
});

export async function POST(req: NextRequest) {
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
  const { email, password } = parsed.data;

  try {
    const db = getDb();
    const existing = await db.query("SELECT id FROM users WHERE email = $1", [email]);
    if (existing.rowCount && existing.rowCount > 0) {
      return NextResponse.json({ error: "该邮箱已注册" }, { status: 409 });
    }
    const passwordHash = await hashPassword(password);
    const inserted = await db.query<{ id: string; email: string }>(
      "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email",
      [email, passwordHash],
    );
    const user = inserted.rows[0];
    await setSessionCookie(user);
    return NextResponse.json({ user: { id: user.id, email: user.email } });
  } catch (err) {
    console.error("register error:", err);
    return NextResponse.json({ error: "注册失败，请稍后重试" }, { status: 500 });
  }
}
