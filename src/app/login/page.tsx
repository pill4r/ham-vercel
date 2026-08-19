"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, GraduationCap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNoSiteFooter } from "@/hooks/useNoSiteFooter";
import { useAuthStore } from "@/store/auth";

function LoginClient() {
  useNoSiteFooter();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next") || "/";
  const { login, register } = useAuthStore();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
      } else {
        await register(email.trim(), password);
      }
      // 支持外部域名跳转无意义，仅允许站内路径
      router.push(nextUrl.startsWith("/") ? nextUrl : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请重试");
      setSubmitting(false);
    }
  }

  return (
    <main className="container mx-auto px-4 py-10 max-w-md">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5" />
            {mode === "login" ? "登录同步复习进度" : "注册账号"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="email">邮箱</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">密码</Label>
              <Input
                id="password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                placeholder="至少 6 位"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
              />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "请稍候…" : mode === "login" ? "登录" : "注册并登录"}
            </Button>
          </form>
          <div className="mt-4 text-sm text-muted-foreground flex items-center justify-between">
            <button
              type="button"
              className="underline underline-offset-4 hover:text-foreground transition-colors"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError(null);
              }}
            >
              {mode === "login" ? "没有账号？注册一个" : "已有账号？直接登录"}
            </button>
            <Link
              href="/"
              className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3 w-3" />
              返回首页
            </Link>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            账号用于在服务端保存各题库的记忆复习进度，多设备登录即可同步。练习与模拟考试模式无需登录。
          </p>
        </CardContent>
      </Card>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginClient />
    </Suspense>
  );
}
