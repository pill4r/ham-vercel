"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { AlgorithmSelector } from "@/components/review/AlgorithmSelector";
import { apiDelete } from "@/lib/api-client";
import { putSrsAlgorithm } from "@/lib/review-sync";
import type { AlgorithmId } from "@/lib/srs";
import { useAuthStore } from "@/store/auth";

export default function SettingsPage() {
  const router = useRouter();
  const { me, status: authStatus, init: initAuth, logout } = useAuthStore();
  const [algorithm, setAlgorithm] = useState<AlgorithmId | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/review/algorithm", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { algorithm: AlgorithmId };
        if (!cancelled) setAlgorithm(data.algorithm);
      } catch {
        // 离线等场景：保持 null，选择器不展示算法状态
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authStatus]);

  const switchAlgorithm = async (target: AlgorithmId) => {
    const applied = await putSrsAlgorithm(target);
    setAlgorithm(applied);
  };

  const confirmDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiDelete("/api/auth/account", { password: deletePassword });
      setDeleteOpen(false);
      // 清空本地缓存的复习进度与算法设置
      try {
        for (const key of Object.keys(window.localStorage)) {
          if (key.startsWith("review:")) window.localStorage.removeItem(key);
        }
      } catch {
        // ignore
      }
      await logout();
      router.push("/");
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "注销失败，请重试");
    } finally {
      setDeleting(false);
    }
  };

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
    const next = encodeURIComponent("/settings");
    return (
      <main className="container mx-auto px-4 py-10 max-w-3xl">
        <Card>
          <CardHeader>
            <CardTitle>设置需要登录</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              账号设置（记忆算法、注销账号）与登录账号绑定。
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
          <CardTitle>账号</CardTitle>
          <CardDescription>复习进度保存在服务端，按账号隔离，多设备登录同步。</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">邮箱</span>
            <span className="font-medium">{me.email}</span>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              onClick={() => {
                void logout().then(() => router.push("/"));
              }}
            >
              <LogOut className="mr-1 h-4 w-4" />
              退出登录
            </Button>
            <Button variant="destructive" onClick={() => {
              setDeletePassword("");
              setDeleteError(null);
              setDeleteOpen(true);
            }}>
              <Trash2 className="mr-1 h-4 w-4" />
              注销账号
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>记忆算法</CardTitle>
          <CardDescription>决定每道题下次出现时间的调度算法。</CardDescription>
        </CardHeader>
        <CardContent>
          {algorithm ? (
            <AlgorithmSelector algorithm={algorithm} onSwitch={switchAlgorithm} />
          ) : (
            <p className="text-sm text-muted-foreground">正在读取当前算法…</p>
          )}
        </CardContent>
      </Card>

      <Dialog open={deleteOpen} onOpenChange={(open) => !deleting && setDeleteOpen(open)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-destructive">确认注销账号</DialogTitle>
            <DialogDescription>
              将永久删除账号 <span className="font-medium text-foreground">{me.email}</span>
              及其全部数据：所有题库的复习进度、统计数据、算法设置。
              此操作不可恢复。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="delete-password">输入密码确认</Label>
            <Input
              id="delete-password"
              type="password"
              autoComplete="current-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              disabled={deleting}
            />
            {deleteError ? <p className="text-sm text-destructive">{deleteError}</p> : null}
          </div>
          <Separator />
          <DialogFooter>
            <Button variant="outline" disabled={deleting} onClick={() => setDeleteOpen(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={deleting || deletePassword.length === 0}
              onClick={() => void confirmDelete()}
            >
              {deleting ? "注销中…" : "永久注销"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
