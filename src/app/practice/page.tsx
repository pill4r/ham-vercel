"use client";

import * as React from "react";
import { Suspense, useEffect, useState, useRef, useDeferredValue, useMemo } from "react";
import { loadQuestionsWithVersion, type QuestionBank } from "@/lib/load-questions";
import type { QuestionVersionId } from "@/types/question-bank";
import type { QuestionItem } from "@/types/question";
import { QuestionCard } from "@/components/exam/question-card";
import { Button } from "@/components/ui/button";
import { Search, Settings } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { BottomBar } from "@/components/exam/bottom-bar";
import { useNoSiteFooter } from "@/hooks/useNoSiteFooter";
import { useQuestionShortcuts } from "@/hooks/useQuestionShortcuts";
import { QuestionProgressHeader } from "@/components/common/question-progress-header";
import { PracticeResumeDialog } from "@/components/practice/PracticeResumeDialog";
import { PracticeSettingsDialog } from "@/components/practice/PracticeSettingsDialog";
import { PracticeSearchDialog } from "@/components/practice/PracticeSearchDialog";
import { MessageDialog } from "@/components/common/MessageDialog";
import { ExplanationCard } from "@/components/common/ExplanationCard";
import { toDisplayQuestion } from "@/lib/option-order";
import {
  clearSavedStateWithVersion,
  loadLastMode,
  loadNoResumeWithVersion,
  loadSavedStateWithVersion,
  normalizeJ,
  saveLastMode,
  saveNoResumeWithVersion,
  saveState,
  shouldResume,
  type SavedState,
} from "@/lib/practice-storage";
import {
  usePracticeStore,
  ensureDisplayOrder,
  getDisplayOrders,
  type AnswersMap,
  type DisplayOrdersMap,
} from "@/store/practice";

const getKeyByStrategy = (q: QuestionItem | undefined, pos: number) => {
  if (!q) return `pos:${pos}`;
  return (q.id || q.codes?.J || `pos:${pos}`).toString();
};

function PracticeClient() {
  useNoSiteFooter();
  // Component-level UI state
  const [jumpInput, setJumpInput] = useState("");
  const [resumeOpen, setResumeOpen] = useState(false);
  const [pendingResume, setPendingResume] = useState<null | SavedState>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [noPromptThisBank, setNoPromptThisBank] = useState(false);
  const autoHelpShownRef = useRef(false);
  const [errorOpen, setErrorOpen] = useState(false);
  const [errorText, setErrorText] = useState<string>("");

  const search = useSearchParams();
  const versionParam = search.get("version") as QuestionVersionId | null;
  const bankParam = (search.get("bank") as QuestionBank | null) ?? "A";

  const {
    allQuestions,
    questions,
    currentIndex,
    answers,
    draft,
    order,
    showExplanation,
    isLoading,
    loadBank,
    setOrder,
    nextQuestion,
    prevQuestion,
    jumpToQuestion,
    setDraft,
    submitDraft,
    toggleShowExplanation,
    reset,
    applySavedState,
  } = usePracticeStore();

  // Initialize 'no prompt for this bank' checkbox from storage
  useEffect(() => {
    const version = versionParam || undefined;
    setNoPromptThisBank(!!loadNoResumeWithVersion(bankParam, version));
  }, [bankParam, versionParam]);

  // Load questions for the bank
  useEffect(() => {
    const loadQuestions = async () => {
      const version = versionParam || undefined;
      try {
        const qs = await loadQuestionsWithVersion(version, bankParam, { strict: true });
        loadBank(bankParam, qs);
      } catch {
        setErrorText(`题库 ${bankParam} 暂不可用`);
        setErrorOpen(true);
      }
    };

    loadQuestions();

    return () => {
      reset();
    }
  }, [versionParam, bankParam, loadBank, reset]);

  // Initialize order from last saved preference
  useEffect(() => {
    if (isLoading) return;
    const last = loadLastMode();
    if (last && last !== order) {
      setOrder(last);
    }
  }, [isLoading, order, setOrder]);

  // Check for saved progress to resume
  useEffect(() => {
    const version = versionParam || undefined;
    if (isLoading || order !== "sequential" || loadNoResumeWithVersion(bankParam, version)) return;
    const lastMode = loadLastMode();
    if (lastMode === "random") return;

    const saved = loadSavedStateWithVersion(bankParam, version);
    if (saved && saved.total === allQuestions.length && saved.order === "sequential" && shouldResume(saved)) {
      setPendingResume(saved);
      setResumeOpen(true);
    }
  }, [versionParam, bankParam, allQuestions.length, order, isLoading]);

  const currentQuestion = questions[currentIndex];
  const currentKey = currentQuestion ? getKeyByStrategy(currentQuestion, currentIndex) : "";
  const isSubmitted = currentKey ? answers.has(currentKey) : false;
  // selectedAnswers 始终存原始选项键（判卷与存档用），显示时再映射为字母
  const selectedAnswers = isSubmitted ? answers.get(currentKey) || [] : draft;
  // 选项乱序：字母固定 A/B/C/…，内容在字母下随机换位；同一会话稳定，新会话重洗
  const displayOrder = currentQuestion && currentKey
    ? ensureDisplayOrder(currentKey, currentQuestion.options.length)
    : [];
  const display = currentQuestion && displayOrder.length
    ? toDisplayQuestion(currentQuestion, displayOrder)
    : null;
  const displayQuestion = display?.question;
  const displaySelected = display
    ? selectedAnswers.map(display.toDisplayLetter)
    : selectedAnswers;
  const answeredCount = useMemo(
    () => questions.filter((q, i) => answers.has(getKeyByStrategy(q, i))).length,
    [questions, answers],
  );
  const percent = questions.length ? Math.round((answeredCount / questions.length) * 100) : 0;

  function handleSetOrder(nextOrder: "sequential" | "random") {
    setOrder(nextOrder);
    saveLastMode(nextOrder);
    // Prompt for resume if switching to sequential and a valid save exists
    if (nextOrder === "sequential") {
      const saved = loadSavedStateWithVersion(bankParam, versionParam || undefined);
      if (saved && saved.order === "sequential" && saved.total === allQuestions.length && !loadNoResumeWithVersion(bankParam, versionParam || undefined) && shouldResume(saved)) {
        setPendingResume(saved);
        setResumeOpen(true);
      }
    }
  }

  // Persist progress (sequential mode only)
  useEffect(() => {
    if (isLoading || order !== "sequential") return;

    const answersByPosition: (string[] | null)[] = [];
    const displayOrdersByPosition: (number[] | null)[] = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const key = getKeyByStrategy(q, i);
      const ans = answers.get(key);
      answersByPosition.push(ans && ans.length > 0 ? [...ans] : null);
      displayOrdersByPosition.push(getDisplayOrders().get(key) ?? null);
    }

    if (currentIndex === 0 && answersByPosition.filter(Boolean).length === 0) return;

    // Build order indices relative to original question set; if any missing, skip saving to avoid misalignm
    const orderIndices = questions.map((q) => allQuestions.indexOf(q));
    if (orderIndices.some((i) => i < 0)) return;

    const payload: SavedState = {
      version: 3,
      bank: bankParam,
      versionId: versionParam || undefined,
      timestamp: Date.now(),
      index: currentIndex,
      order,
      showExplanation,
      orderIndices,
      answersByPosition,
      displayOrdersByPosition,
      total: allQuestions.length,
    };
    saveState(payload);
  }, [versionParam, allQuestions, questions, currentIndex, answers, order, showExplanation, bankParam, isLoading]);

  // Search functionality
  const deferredJump = useDeferredValue(jumpInput);
  const jumpQueryUpper = useMemo(() => {
    if (order !== "sequential") return "";
    return deferredJump.trim().toUpperCase();
  }, [order, deferredJump]);

  const computedMatches = useMemo(() => {
    if (!jumpQueryUpper) return [] as { pos: number; j: string; text: string }[];
    const results: { pos: number; j: string; text: string }[] = [];
    for (let i = 0; i < questions.length; i++) {
      const item = questions[i];
      const jraw = (item.codes?.J || "").toUpperCase();
      const jParts = jraw ? jraw.split(",").map((s: string) => s.trim()) : [];
      const byJ = jParts.some((p) => p.includes(jumpQueryUpper));
      const byText = item.question.toUpperCase().includes(jumpQueryUpper);
      if (byJ || byText) {
        results.push({ pos: i, j: jParts[0] || "-", text: item.question });
      }
      if (results.length > 50) break;
    }
    return results;
  }, [jumpQueryUpper, questions]);

  const jumpLoading = useMemo(() => {
    if (order !== "sequential") return false;
    const raw = jumpInput.trim();
    return raw ? deferredJump.trim() !== raw : false;
  }, [order, jumpInput, deferredJump]);

  function handleJump() {
    if (order !== "sequential") return;
    const raw = normalizeJ(jumpInput);
    if (!raw) return;
    let pos = questions.findIndex((q) => {
      const j = (q.codes?.J || "").toUpperCase();
      if (!j) return false;
      if (j === raw || j.split(",").map((s: string) => s.trim()).includes(raw)) return true;
      return false;
    });
    if (pos < 0) pos = questions.findIndex((q) => (q.codes?.J || "").toUpperCase().includes(raw));
    if (pos < 0) pos = questions.findIndex((q) => q.question.toUpperCase().includes(jumpInput.trim().toUpperCase()));

    if (pos >= 0) {
      jumpToQuestion(pos);
    } else {
      alert(`未找到题号：${raw}`);
    }
  }

  function handleResume() {
    if (!pendingResume) return;
    const { orderIndices, answersByPosition, displayOrdersByPosition, index: savedIndex } = pendingResume;

    const reconstructed = orderIndices.map((origIdx) => allQuestions[origIdx]).filter(Boolean) as QuestionItem[];
    const restoredAnswers: AnswersMap = new Map();
    const restoredDisplayOrders: DisplayOrdersMap = new Map();
    reconstructed.forEach((q, pos) => {
      const key = getKeyByStrategy(q, pos);
      const val = answersByPosition[pos];
      if (val && val.length) restoredAnswers.set(key, val);
      const ord = displayOrdersByPosition?.[pos];
      if (ord && ord.length) restoredDisplayOrders.set(key, ord);
    });

    applySavedState({
      order: 'sequential',
      questions: reconstructed,
      answers: restoredAnswers,
      displayOrders: restoredDisplayOrders,
      currentIndex: Math.min(Math.max(savedIndex, 0), reconstructed.length - 1),
      showExplanation: pendingResume.showExplanation ?? true,
    });

    if (noPromptThisBank) saveNoResumeWithVersion(bankParam, true, versionParam || undefined);
    setResumeOpen(false);
    setPendingResume(null);
  }

  function handleRestart() {
    clearSavedStateWithVersion(bankParam, versionParam || undefined);
    setOrder(order); // re-apply current order to reset questions
    if (noPromptThisBank) saveNoResumeWithVersion(bankParam, true, versionParam || undefined);
    setResumeOpen(false);
    setPendingResume(null);
  }

  useQuestionShortcuts({
    onPrev: prevQuestion,
    onNext: nextQuestion,
    onSelectDigit: (n) => {
      if (!display || isSubmitted) return;
      const opt = display.question.options[n - 1];
      if (!opt) return;
      const originalKey = display.toOriginalKey(opt.key);
      if (display.question.type === "multiple") {
        const next = draft.includes(originalKey)
          ? draft.filter((k) => k !== originalKey)
          : [...draft, originalKey];
        setDraft(next);
      } else {
        setDraft([originalKey]);
      }
    },
  });

  // Enter 提交当前答案
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Enter") return;
      const node = e.target as HTMLElement | null;
      const tag = node?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || node?.isContentEditable) return;
      const state = usePracticeStore.getState();
      if (!isSubmitted && state.draft.length > 0) {
        e.preventDefault();
        state.submitDraft();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSubmitted]);

  useEffect(() => {
    if (autoHelpShownRef.current || typeof window === "undefined") return;
    const seen = window.localStorage.getItem("ui:shortcutsHelpSeen:practice") === "1";
    if (seen) {
      autoHelpShownRef.current = true;
      return;
    }
    if (!resumeOpen && !isLoading) {
      autoHelpShownRef.current = true;
      const timer = setTimeout(() => {
        setSettingsOpen(true);
        try {
          window.localStorage.setItem("ui:shortcutsHelpSeen:practice", "1");
        } catch {}
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isLoading, resumeOpen]);

  if (isLoading) return <div className="p-6">加载题库中...</div>;
  if (!questions.length) return <div className="p-6">题库暂不可用或为空</div>;

  return (
    <div className="container mx-auto px-4 py-6 max-w-4xl space-y-4 pb-24 sm:pb-20">
      <PracticeResumeDialog
        open={resumeOpen}
        onOpenChange={setResumeOpen}
        noPromptThisBank={noPromptThisBank}
        setNoPromptThisBank={setNoPromptThisBank}
        onRestart={handleRestart}
        onResume={handleResume}
      />
      <QuestionProgressHeader
        percent={percent}
        right={
          <>
            {order === "sequential" ? (
              <Button
                size="icon"
                variant="outline"
                aria-label="搜索"
                title="搜索"
                onClick={() => setSearchOpen(true)}
              >
                <Search className="h-4 w-4" />
              </Button>
            ) : null}
            <Button
              size="icon"
              variant="outline"
              aria-label="设置"
              title="设置"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="h-4 w-4" />
            </Button>
          </>
        }
      />
      <PracticeSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        order={order}
        onChangeOrder={handleSetOrder}
        showExplanation={showExplanation}
        onChangeShowExplanation={toggleShowExplanation}
      />
      <PracticeSearchDialog
        open={order === "sequential" && searchOpen}
        onOpenChange={setSearchOpen}
        jumpInput={jumpInput}
        setJumpInput={setJumpInput}
        computedMatches={computedMatches}
        jumpLoading={jumpLoading}
        onPick={jumpToQuestion}
        onJump={handleJump}
      />

      {displayQuestion ? (
        <QuestionCard
          index={currentIndex}
          total={questions.length}
          question={displayQuestion}
          selected={displaySelected}
          onChange={(next) => {
            if (!isSubmitted) {
              setDraft(display ? next.map(display.toOriginalKey) : next);
            }
          }}
          showImmediateAnswer={isSubmitted}
          readOnly={isSubmitted}
        />
      ) : null}

      {isSubmitted && showExplanation ? (
        <ExplanationCard question={displayQuestion} />
      ) : null}

      {!isSubmitted ? (
        <div className="flex justify-center">
          <Button
            size="lg"
            className="min-w-48"
            disabled={draft.length === 0}
            onClick={() => submitDraft()}
          >
            提交答案
          </Button>
        </div>
      ) : (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={nextQuestion} disabled={currentIndex === questions.length - 1}>
            下一题
          </Button>
        </div>
      )}
      <p className="text-center text-xs text-muted-foreground">
        数字键 1-9 选择选项 · Enter 提交 · ←/→ 切换题目 · 选项内容已随机换位（同一题的答案字母每次可能不同）
      </p>

      <BottomBar
        statsNode={
            <>
                题库：{bankParam} 类｜模式：{order === 'sequential' ? '顺序练习' : '随机练习'}｜已答：{answeredCount} / {questions.length}
            </>
        }
        left={
          <Button
            onClick={prevQuestion}
            disabled={currentIndex === 0}
            variant="secondary"
            className="active:scale-[0.98] transition-transform"
          >
            上一题
          </Button>
        }
        right={
          <Button
            onClick={nextQuestion}
            disabled={currentIndex === questions.length - 1}
            className="active:scale-[0.98] transition-transform"
          >
            下一题
          </Button>
        }
        mobileTop={
          <div className="grid grid-cols-2 gap-2">
            <Button
              className="w-full active:scale-[0.98] transition-transform"
              onClick={prevQuestion}
              disabled={currentIndex === 0}
              variant="secondary"
            >
              上一题
            </Button>
            <Button
              className="w-full active:scale-[0.98] transition-transform"
              onClick={nextQuestion}
              disabled={currentIndex === questions.length - 1}
            >
              下一题
            </Button>
          </div>
        }
      />

      <MessageDialog
        open={errorOpen}
        onOpenChange={setErrorOpen}
        title="加载失败"
        description={errorText}
        confirmText="知道了"
      />
    </div>
  );
}

export default function PracticePage() {
  return (
    <Suspense fallback={<div className="p-6">加载中...</div>}>
      <PracticeClient />
    </Suspense>
  );
}
