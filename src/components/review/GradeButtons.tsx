"use client";

import type { ReviewCardDto } from "@/types/review";
import type { Grade } from "@/lib/srs";
import { formatInterval, previewIntervals, type SrsCardState } from "@/lib/srs";
import { Button } from "@/components/ui/button";

type Props = {
  card: ReviewCardDto | undefined;
  suggestedGrade: Grade | null; // 答错时推荐「忘记」
  onGrade: (grade: Grade) => void;
};

const gradeMeta: Record<Grade, { label: string; hint: string; className: string }> = {
  1: { label: "忘记", hint: "1", className: "border-destructive/40 text-destructive hover:bg-destructive/10" },
  2: { label: "困难", hint: "2", className: "" },
  3: { label: "一般", hint: "3", className: "" },
  4: { label: "简单", hint: "4", className: "" },
};

export function GradeButtons({ card, suggestedGrade, onGrade }: Props) {
  const now = Date.now();
  const srsState: SrsCardState = card
    ? {
        state: card.state,
        easeFactor: card.easeFactor,
        intervalDays: card.intervalDays,
        dueAt: card.dueAt,
        reps: card.reps,
        lapses: card.lapses,
      }
    : {
        state: "new",
        easeFactor: 2.5,
        intervalDays: 0,
        dueAt: now,
        reps: 0,
        lapses: 0,
      };
  const previews = previewIntervals(srsState, now);

  return (
    <div className="grid grid-cols-4 gap-2" role="group" aria-label="评分">
      {([1, 2, 3, 4] as Grade[]).map((grade) => {
        const meta = gradeMeta[grade];
        const suggested = suggestedGrade === grade;
        return (
          <Button
            key={grade}
            type="button"
            variant="outline"
            onClick={() => onGrade(grade)}
            className={`h-auto flex-col gap-0.5 py-2 ${meta.className} ${
              suggested ? "ring-2 ring-primary" : ""
            }`}
            title={`${meta.label}（快捷键 ${meta.hint}）`}
          >
            <span className="text-sm font-medium">
              {meta.label}
              <span className="ml-1 text-xs text-muted-foreground">{meta.hint}</span>
            </span>
            <span className="text-xs text-muted-foreground">
              {formatInterval(previews[grade], now)}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
