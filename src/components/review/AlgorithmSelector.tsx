"use client";

import { useState } from "react";
import { ALGORITHMS, type AlgorithmId } from "@/lib/srs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

type Props = {
  algorithm: AlgorithmId;
  disabled?: boolean; // 同步中禁止切换
  onSwitch: (algorithm: AlgorithmId) => Promise<void> | void;
};

const ORDER: AlgorithmId[] = ["fsrs", "sm2"];

export function AlgorithmSelector({ algorithm, disabled, onSwitch }: Props) {
  const [pending, setPending] = useState<AlgorithmId | null>(null); // 待确认的目标算法
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmSwitch = async () => {
    if (!pending) return;
    setSwitching(true);
    setError(null);
    try {
      await onSwitch(pending);
      setPending(null);
    } catch {
      setError("切换失败，请稍后重试");
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">复习算法</span>
        <Badge variant="secondary">{ALGORITHMS[algorithm].name}</Badge>
      </div>
      <RadioGroup
        value={algorithm}
        onValueChange={(v) => {
          if (v === "sm2" || v === "fsrs") setPending(v);
        }}
        className="gap-2"
      >
        {ORDER.map((id) => {
          const meta = ALGORITHMS[id];
          const checked = algorithm === id;
          return (
            <Label
              key={id}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                checked ? "border-primary bg-primary/5" : "hover:bg-muted/50"
              }`}
            >
              <RadioGroupItem value={id} className="mt-0.5" disabled={disabled} />
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {meta.name}
                  {meta.badge ? (
                    <Badge className="h-4 px-1.5 text-[10px]">{meta.badge}</Badge>
                  ) : null}
                </div>
                <p className="text-xs leading-relaxed font-normal text-muted-foreground">
                  {meta.description}
                </p>
              </div>
            </Label>
          );
        })}
      </RadioGroup>
      <p className="text-xs text-muted-foreground">
        切换算法时，现有复习进度会按 Anki 的官方换算公式自动转换，不会丢失。
      </p>

      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !switching) setPending(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>切换到 {pending ? ALGORITHMS[pending].name : ""}？</DialogTitle>
            <DialogDescription>
              所有卡片的进度会自动换算到新算法（间隔与难度记忆会平滑过渡），
              之后的新评分按新算法排期。
            </DialogDescription>
          </DialogHeader>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button variant="outline" disabled={switching} onClick={() => setPending(null)}>
              取消
            </Button>
            <Button disabled={switching} onClick={() => void confirmSwitch()}>
              {switching ? "切换中…" : "确认切换"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
