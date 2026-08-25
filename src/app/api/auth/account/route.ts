import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { clearSessionCookie, getExistingSessionUser, verifyPassword } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";

const bodySchema = z.object({
  password: z.string().min(1),
});

// 注销账号：需要密码确认；users 行删除后级联清除 review_cards / review_logs
export async function DELETE(req: NextRequest) {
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
    return NextResponse.json({ error: "请输入密码确认" }, { status: 400 });
  }

  try {
    const db = getDb();
    const { rows } = await db.query("SELECT password_hash FROM users WHERE id = $1", [user.id]);
    const hash = rows[0]?.password_hash as string | undefined;
    if (!hash || !(await verifyPassword(parsed.data.password, hash))) {
      return NextResponse.json({ error: "密码不正确" }, { status: 403 });
    }
    await db.query("DELETE FROM users WHERE id = $1", [user.id]);
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("account delete error:", err);
    return NextResponse.json({ error: "注销失败，请稍后重试" }, { status: 500 });
  }
}
