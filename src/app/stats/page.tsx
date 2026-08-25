"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Flame, CalendarCheck, Layers, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { apiGet } from "@/lib/api-client";
import { fillDaily, percent, shanghaiToday } from "@/lib/stats";
import type { StatsResponse } from "@/types/stats";
import { useAuthStore } from "@/store/auth";

const GRADE_META = [
  { grade: 1 as const, label: "忘记", className: "bg-destructive/80" },
  { grade: 2 as const, label: "困难", className: "bg-amber-500/80" },
  { grade: 3 as const, label: "一般", className: "bg-primary/70" },
  { grade: 4 as const, label: "简单", className: "bg-emerald-500/80" },
];

const BANK_LABEL: Record<string, string> = { A: "A 类", B: "B 类", C: "C 类" };

function Tile({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border p-4">
      <div className="mt-0.5 text-muted-foreground">{icon}</div>
      <div className="min-w-0">
        <div className="text-2xl font-semibold leading-tight">{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
        {sub ? <div className="mt-1 text-xs text-muted-foreground">{sub}</div> : null}
      </div>
    </div>
  );
}

export default function StatsPage() {
  const { me, status: authStatus, init: initAuth } = useAuthStore();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let cancelled = false;
    setStats(null);
    setError(null);
    void (async () => {
      try {
        const data = await apiGet<StatsResponse>("/api/stats");
        if (!cancelled) setStats(data);
      } catch {
        if (!cancelled) setError("无法加载统计数据，请检查网络后重试");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authStatus]);

  const chart = useMemo(() => {
    if (!stats) return [];
    return fillDaily(stats.daily, shanghaiToday(), 30);
  }, [stats]);

  const maxTotal = useMemo(
    () => Math.max(1, ...chart.map((d) => d.total)),
    [chart],
  );

  if (authStatus === "idle" || authStatus === "loading") {
    return (
      <main className="container mx-auto px-4 py-10 max-w-3xl">
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            正在检查登录状态…
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!me) {
    const next = encodeURIComponent("/stats");
    return (
      <main className="container mx-auto px-4 py-10 max-w-3xl">
        <Card>
          <CardHeader>
            <CardTitle>复习统计需要登录</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              统计数据随复习进度保存在服务端，登录后即可查看。
            </p>
            <div className="flex gap-3">
              <Button asChild>
                <Link href={`/login?next=${next}`}>登录 / 注册</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/">返回首页</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="container mx-auto px-4 py-10 max-w-3xl space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>复习统计</CardTitle>
          <CardDescription>每天刷一点，看得见的积累。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button variant="outline" onClick={() => window.location.reload()}>
                刷新重试
              </Button>
            </div>
          ) : !stats ? (
            <p className="py-6 text-center text-sm text-muted-foreground">正在加载统计…</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Tile
                  icon={<CalendarCheck className="h-4 w-4" />}
                  label="今日复习"
                  value={`${stats.today.total} 题`}
                  sub={stats.today.total > 0 ? `正确率 ${percent(stats.today.correct, stats.today.total)}%` : "还没开始"}
                />
                <Tile
                  icon={<Flame className="h-4 w-4" />}
                  label="连续打卡"
                  value={`${stats.streak} 天`}
                  sub={stats.streak > 0 ? "保持住！" : "今天开始打卡"}
                />
                <Tile
                  icon={<CheckCircle2 className="h-4 w-4" />}
                  label="累计复习"
                  value={`${stats.total.reviews} 次`}
                  sub={stats.total.reviews > 0 ? `正确率 ${percent(stats.total.correct, stats.total.reviews)}%` : undefined}
                />
                <Tile
                  icon={<Layers className="h-4 w-4" />}
                  label="覆盖题目"
                  value={`${stats.total.distinctCards} 道`}
                  sub={`共 ${stats.banks.reduce((n, b) => n + b.total, 0)} 道`}
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                  <span>近 30 天复习量</span>
                  <span className="flex items-center gap-2">
                    <span className="inline-block h-2 w-2 rounded-sm bg-emerald-500/80" />答对
                    <span className="inline-block h-2 w-2 rounded-sm bg-destructive/80" />答错
                  </span>
                </div>
                {stats.total.reviews === 0 ? (
                  <div className="flex h-32 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
                    还没有复习记录，去刷第一题吧
                  </div>
                ) : (
                  <div className="flex h-32 items-end gap-1 rounded-lg border p-2">
                    {chart.map((d) => (
                      <div
                        key={d.day}
                        className="group relative flex h-full flex-1 flex-col justify-end"
                        title={`${d.day}：复习 ${d.total} 题，答对 ${d.correct} 题`}
                      >
                        {d.total > 0 ? (
                          <div
                            className="flex w-full flex-col overflow-hidden rounded-sm"
                            style={{ height: `${Math.max(4, (d.total / maxTotal) * 100)}%` }}
                          >
                            <div
                              className="w-full flex-1 bg-destructive/80"
                              style={{ flexGrow: d.total - d.correct || 0 }}
                            />
                            <div
                              className="w-full bg-emerald-500/80"
                              style={{ flexGrow: d.correct }}
                            />
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">评分分布</span>
                {GRADE_META.map(({ grade, label, className }) => {
                  const n = stats.total.byGrade[grade];
                  const pct = stats.total.reviews > 0 ? percent(n, stats.total.reviews) : 0;
                  return (
                    <Badge key={grade} variant="outline" className="gap-1.5 font-normal">
                      <span className={`inline-block h-2 w-2 rounded-full ${className}`} />
                      {label} {n}（{pct}%）
                    </Badge>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>题库进度</CardTitle>
          <CardDescription>按题库统计已学与到期情况。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!stats ? (
            <p className="text-sm text-muted-foreground">正在加载…</p>
          ) : (
            stats.banks.map((b) => {
              const learnedPct = percent(b.learned, b.total);
              return (
                <div key={b.bank} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{BANK_LABEL[b.bank]}</span>
                    <span className="text-muted-foreground">
                      已学 {b.learned}/{b.total}
                      {b.due > 0 ? ` · ${b.due} 张待复习` : ""}
                    </span>
                  </div>
                  <Progress value={learnedPct} aria-label={`${BANK_LABEL[b.bank]} 进度 ${learnedPct}%`} />
                </div>
              );
            })
          )}
          <Button asChild variant="outline">
            <Link href="/">去复习</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
