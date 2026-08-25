"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CloudOff, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { QuestionCard } from "@/components/exam/question-card";
import { ExplanationCard } from "@/components/common/ExplanationCard";
import { QuestionProgressHeader } from "@/components/common/question-progress-header";
import { GradeButtons } from "@/components/review/GradeButtons";
import { AlgorithmSelector } from "@/components/review/AlgorithmSelector";
import { toDisplayQuestion } from "@/lib/option-order";
import { useNoSiteFooter } from "@/hooks/useNoSiteFooter";
import { loadQuestionsWithVersion } from "@/lib/load-questions";
import { questionKey } from "@/lib/question-key";
import {
  fetchProgress,
  flushPendingGrades,
  getDailyNewLimit,
  loadCachedAlgorithm,
  loadCachedProgress,
  pendingGradeCount,
  putSrsAlgorithm,
  setDailyNewLimit as persistDailyNewLimit,
} from "@/lib/review-sync";
import { ALGORITHMS, type AlgorithmId } from "@/lib/srs";
import type { GradeResponse, ReviewCardDto } from "@/types/review";
import type { QuestionBankType, QuestionVersionId } from "@/types/question-bank";
import { useAuthStore } from "@/store/auth";
import { useReviewStore, ensureReviewDisplayOrder, getReviewDisplayOrder } from "@/store/review";

function isBank(v: string | null): v is QuestionBankType {
  return v === "A" || v === "B" || v === "C";
}

function ReviewClient() {
  useNoSiteFooter();
  const searchParams = useSearchParams();
  const bankParam = searchParams.get("bank");
  const bank: QuestionBankType = isBank(bankParam) ? bankParam : "A";
  const versionParam = (searchParams.get("version") ?? undefined) as QuestionVersionId | undefined;

  const { me, status: authStatus, init: initAuth } = useAuthStore();
  const store = useReviewStore();
  const {
    phase,
    errorMsg,
    cards,
    allQuestions,
    queue,
    queueIndex,
    queueTotal,
    selected,
    lastCorrect,
    sessionStats,
    dailyNewLimit,
    offlineCount,
  } = store;

  const [syncing, setSyncing] = useState(true);
  const [offlineMode, setOfflineMode] = useState(false);

  // 登录态
  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  // 每日新卡限额与算法（localStorage 缓存兜底）
  useEffect(() => {
    store.setDailyNewLimit(getDailyNewLimit(20));
    const cachedAlgo = loadCachedAlgorithm();
    if (cachedAlgo) store.setAlgorithm(cachedAlgo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 加载题库
  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let cancelled = false;
    (async () => {
      try {
        const questions = await loadQuestionsWithVersion(versionParam, bank, {
          strict: true,
        });
        if (!cancelled) {
          store.setup(bank, questions);
        }
      } catch (err) {
        console.error(err);
        if (!cancelled) store.setError("题库加载失败，请刷新重试或先构建数据集");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStatus, versionParam, bank]);

  // 加载进度：缓存先行，离线队列 flush，再远端刷新
  useEffect(() => {
    if (authStatus !== "authenticated" || allQuestions.length === 0) return;
    let cancelled = false;
    setSyncing(true);
    (async () => {
      const cached = loadCachedProgress(bank);
      if (cached && !cancelled) store.setCards(cached);

      // 先 flush 离线队列，保证服务端按正确顺序应用评分
      await flushPendingGrades((res: GradeResponse) => {
        if (!cancelled) mergeCard(res.card);
      });
      if (cancelled) return;

      try {
        const fresh = await fetchProgress(bank);
        if (!cancelled) {
          store.setCards(fresh.cards);
          store.setAlgorithm(fresh.algorithm);
          store.setPhase("ready");
          setOfflineMode(false);
        }
      } catch (err) {
        console.error(err);
        if (cancelled) return;
        if (cached) {
          // 离线场景：用本地缓存继续
          store.setPhase("ready");
          setOfflineMode(true);
        } else {
          store.setError("无法加载复习进度，请检查网络后重试");
        }
      } finally {
        if (!cancelled) {
          store.setOfflineCount(pendingGradeCount());
          setSyncing(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authStatus, bank, allQuestions.length]);

  const mergeCard = useCallback((card: ReviewCardDto) => {
    const map = new Map(useReviewStore.getState().cards);
    map.set(card.questionKey, card);
    useReviewStore.setState({ cards: map });
  }, []);

  // 网络恢复后自动同步
  useEffect(() => {
    const onOnline = () => {
      void (async () => {
        const ok = await flushPendingGrades((res) => mergeCard(res.card));
        if (ok) setOfflineMode(false);
        store.setOfflineCount(pendingGradeCount());
      })();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mergeCard]);

  // 切换调度算法：服务端换算全部卡片后，重拉进度
  const switchAlgorithm = useCallback(
    async (algorithm: AlgorithmId) => {
      await putSrsAlgorithm(algorithm);
      useReviewStore.getState().setAlgorithm(algorithm);
      try {
        const fresh = await fetchProgress(bank);
        useReviewStore.getState().setCards(fresh.cards);
      } catch {
        // 进度刷新失败不影响设置生效（下次进入页面会重新拉取）
      }
    },
    [bank],
  );

  // 键盘：答题时 1-9 选答案（按显示顺序）/ Enter 提交；评分时 1-4
  const currentQuestion = store.currentQuestion();
  const currentQKey = currentQuestion ? questionKey(bank, currentQuestion) : "";
  // 选项乱序：字母固定 A/B/C/…，内容在字母下随机换位（会话内稳定）
  const displayOrder = currentQuestion
    ? ensureReviewDisplayOrder(currentQKey, currentQuestion.options.length)
    : [];
  const display =
    currentQuestion && displayOrder.length
      ? toDisplayQuestion(currentQuestion, displayOrder)
      : null;
  const displayQuestion = display?.question ?? null;
  const displaySelected = display ? selected.map(display.toDisplayLetter) : selected;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const s = useReviewStore.getState();
      if (e.key >= "1" && e.key <= "9") {
        const idx = Number(e.key) - 1;
        if (s.phase === "answering") {
          const qk = s.queue[s.queueIndex];
          const q = qk ? s.allQuestions.find((item) => questionKey(s.bank, item) === qk) : null;
          if (!q) return;
          const ord = getReviewDisplayOrder(qk) ?? q.options.map((_, i) => i);
          const opt = ord[idx] !== undefined ? q.options[ord[idx]] : undefined;
          if (opt) {
            e.preventDefault();
            s.selectOption(opt.key);
          }
        } else if (s.phase === "graded" && idx >= 0 && idx <= 3) {
          e.preventDefault();
          s.applyGrade((idx + 1) as 1 | 2 | 3 | 4);
        }
      } else if (e.key === "Enter") {
        if (s.phase === "answering" && s.selected.length > 0) {
          e.preventDefault();
          s.submitAnswer();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // ---- 统计信息 ----（今日新卡数从服务端卡片数据计算，多设备一致）
  const now = Date.now();
  const startOfToday = useMemo(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }, []);
  const newSeenToday = useMemo(
    () => [...cards.values()].filter((c) => c.createdAt >= startOfToday).length,
    [cards, startOfToday],
  );
  const dueCount = useMemo(
    () => [...cards.values()].filter((c) => c.state !== "new" && c.dueAt <= now).length,
    [cards, now],
  );
  const newAllowance = Math.max(0, dailyNewLimit - newSeenToday);
  const nextQueueCount = useMemo(() => {
    const newKeys = new Set(
      allQuestions
        .map((q) => questionKey(bank, q))
        .filter((k) => !cards.has(k))
        .slice(0, newAllowance),
    );
    let count = 0;
    for (const c of cards.values()) {
      if (c.state !== "new" && c.dueAt <= now) count++;
    }
    return count + newKeys.size;
  }, [cards, allQuestions, newAllowance, bank, now]);
  const learnedCount = cards.size;
  const nextDueAt = useMemo(() => {
    const future = [...cards.values()].filter((c) => c.dueAt > now).map((c) => c.dueAt);
    return future.length ? Math.min(...future) : null;
  }, [cards, now]);

  // ---- 渲染分支 ----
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
    const next = encodeURIComponent(`/review?bank=${bank}`);
    return (
      <main className="container mx-auto px-4 py-10 max-w-3xl">
        <Card>
          <CardHeader>
            <CardTitle>记忆复习需要登录</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              记忆复习（Anki 式间隔重复）的进度保存在服务端，按用户隔离，多设备登录即可同步。
              练习与模拟考试模式无需登录，数据仍保存在本地。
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

  if (phase === "error") {
    return (
      <main className="container mx-auto px-4 py-10 max-w-3xl">
        <Card>
          <CardContent className="py-10 space-y-4 text-center">
            <p className="text-muted-foreground">{errorMsg}</p>
            <Button variant="outline" onClick={() => window.location.reload()}>
              刷新重试
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (phase === "boot" || (phase === "ready" && syncing)) {
    return (
      <main className="container mx-auto px-4 py-10 max-w-3xl">
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            正在同步复习进度…
          </CardContent>
        </Card>
      </main>
    );
  }

  // 会话进行中
  if (phase === "answering" || phase === "graded") {
    const done = Math.max(0, queueTotal - (queue.length - queueIndex));
    const percent = queueTotal > 0 ? Math.round((done / queueTotal) * 100) : 0;
    const cardState = currentQuestion ? cards.get(questionKey(bank, currentQuestion)) : undefined;
    return (
      <main className="container mx-auto px-4 py-6 max-w-3xl space-y-4">
        <QuestionProgressHeader
          percent={percent}
          right={
            <Button variant="outline" size="sm" onClick={() => store.endSession()}>
              结束本轮
            </Button>
          }
          meta={`本轮 ${done + 1 <= queueTotal ? done + 1 : done}/${queueTotal} · 正确 ${sessionStats.correct}/${sessionStats.answered}`}
        />
        {displayQuestion ? (
          <>
            <QuestionCard
              question={displayQuestion}
              index={done}
              total={queueTotal}
              selected={displaySelected}
              onChange={(next) => {
                if (phase === "answering") {
                  useReviewStore.setState({
                    selected: display ? next.map(display.toOriginalKey) : next,
                  });
                }
              }}
              showImmediateAnswer={phase === "graded"}
              readOnly={phase === "graded"}
            />
            {phase === "graded" ? (
              <>
                <div
                  className={`text-sm font-medium ${lastCorrect ? "text-green-600" : "text-red-600"}`}
                >
                  {lastCorrect ? "回答正确" : "回答错误"}
                </div>
                <ExplanationCard question={displayQuestion} />
              </>
            ) : null}
          </>
        ) : null}

        <div className="sticky bottom-0 z-10 -mx-4 border-t bg-background/95 backdrop-blur px-4 py-3 supports-[backdrop-filter]:bg-background/80">
          {phase === "answering" ? (
            <div className="flex flex-col items-center gap-2">
              <Button
                className="w-full sm:w-auto sm:min-w-48"
                disabled={selected.length === 0}
                onClick={() => store.submitAnswer()}
              >
                提交答案
              </Button>
              <p className="text-xs text-muted-foreground">数字键 1-9 选择选项 · Enter 提交</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <GradeButtons
                card={cardState}
                algorithm={store.algorithm}
                seedKey={`${bank}:${currentQKey}`}
                suggestedGrade={lastCorrect === false ? 1 : null}
                onGrade={(g) => store.applyGrade(g)}
              />
              <p className="text-xs text-muted-foreground">
                评分决定这道题下次出现的时间 · 数字键 1-4
              </p>
            </div>
          )}
        </div>
      </main>
    );
  }

  if (phase === "finished") {
    const total = sessionStats.answered;
    const accuracy = total > 0 ? Math.round((sessionStats.correct / total) * 100) : 0;
    return (
      <main className="container mx-auto px-4 py-10 max-w-3xl">
        <Card>
          <CardHeader>
            <CardTitle>本轮复习完成</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {total === 0 ? (
              <p className="text-muted-foreground">当前没有到期的卡片。</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">共 {total} 题</Badge>
                  <Badge variant="secondary">正确率 {accuracy}%</Badge>
                  <Badge variant="secondary">忘记 {sessionStats.grades[1]}</Badge>
                  <Badge variant="secondary">困难 {sessionStats.grades[2]}</Badge>
                  <Badge variant="secondary">一般 {sessionStats.grades[3]}</Badge>
                  <Badge variant="secondary">简单 {sessionStats.grades[4]}</Badge>
                </div>
              </>
            )}
            {nextDueAt ? (
              <p className="text-sm text-muted-foreground">
                下一批卡片将在{" "}
                {new Date(nextDueAt).toLocaleString("zh-CN", {
                  month: "numeric",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}{" "}
                到期。
              </p>
            ) : null}
            <div className="flex flex-wrap gap-3">
              {nextQueueCount > 0 ? (
                <Button onClick={() => store.startSession()}>
                  再来一轮（{nextQueueCount} 张可复习）
                </Button>
              ) : null}
              <Button asChild variant="outline">
                <Link href="/stats">查看统计</Link>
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

  // ready 概览
  return (
    <main className="container mx-auto px-4 py-10 max-w-3xl">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            记忆复习 · {bank} 类
            {offlineMode ? (
              <Badge variant="outline" className="gap-1">
                <CloudOff className="h-3 w-3" />
                离线模式
              </Badge>
            ) : null}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">到期 {dueCount} 张</Badge>
            <Badge variant="secondary">
              今日新卡 {newAllowance}/{dailyNewLimit}
            </Badge>
            <Badge variant="secondary">已学 {learnedCount} 张</Badge>
            {offlineCount > 0 ? (
              <Badge variant="destructive" className="gap-1">
                <CloudOff className="h-3 w-3" />
                {offlineCount} 条待同步
              </Badge>
            ) : null}
          </div>

          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">每日新卡上限</span>
            <Input
              type="number"
              min={0}
              max={200}
              className="w-20"
              value={dailyNewLimit}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  store.setDailyNewLimit(v);
                  persistDailyNewLimit(v);
                }
              }}
            />
            <span className="text-xs text-muted-foreground">今日已学新卡 {newSeenToday} 张</span>
          </div>

          {offlineMode ? (
            <p className="text-sm text-muted-foreground">
              当前离线：可正常刷题，评分会先记录在本地，联网后自动同步到服务端。
            </p>
          ) : null}

          <AlgorithmSelector
            algorithm={store.algorithm}
            disabled={offlineMode}
            onSwitch={switchAlgorithm}
          />

          <div className="flex gap-3">
            <Button disabled={syncing || nextQueueCount === 0} onClick={() => store.startSession()}>
              {nextQueueCount > 0 ? `开始复习（${nextQueueCount} 张）` : "今日已复习完"}
            </Button>
            {offlineCount > 0 ? (
              <Button
                variant="outline"
                onClick={() =>
                  void (async () => {
                    const ok = await flushPendingGrades((res) => mergeCard(res.card));
                    if (ok) setOfflineMode(false);
                    store.setOfflineCount(pendingGradeCount());
                  })()
                }
              >
                <RotateCcw className="mr-1 h-4 w-4" />
                同步离线记录
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href="/">返回首页</Link>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            像 Anki 一样：提交答案自动判卷，再按「忘记 / 困难 / 一般 / 简单」评分， 当前算法（
            {ALGORITHMS[store.algorithm].name}）会安排每道题下次出现的时间。
          </p>
        </CardContent>
      </Card>
    </main>
  );
}

export default function ReviewPage() {
  return (
    <Suspense>
      <ReviewClient />
    </Suspense>
  );
}
