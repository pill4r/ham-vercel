"use client";

import { useEffect } from "react";
import Link from "next/link";
import { BarChart3, LogIn, LogOut, Settings, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/store/auth";

export function UserMenu() {
  const { me, status, init, logout } = useAuthStore();

  useEffect(() => {
    void init();
  }, [init]);

  if (status === "idle" || status === "loading") {
    return <div className="h-8 w-16" aria-hidden />;
  }

  if (!me) {
    return (
      <Button variant="ghost" size="sm" asChild className="flex items-center gap-2">
        <Link href="/login">
          <LogIn className="h-4 w-4" />
          <span>登录</span>
        </Link>
      </Button>
    );
  }

  const emailLocal = me.email.split("@")[0];

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="flex items-center gap-2 pointer-events-none"
        title={me.email}
      >
        <User className="h-4 w-4" />
        <span className="hidden sm:block max-w-28 truncate">{emailLocal}</span>
      </Button>
      <Button variant="ghost" size="icon" asChild aria-label="复习统计" title="复习统计">
        <Link href="/stats">
          <BarChart3 className="h-4 w-4" />
        </Link>
      </Button>
      <Button variant="ghost" size="icon" asChild aria-label="设置" title="设置">
        <Link href="/settings">
          <Settings className="h-4 w-4" />
        </Link>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        type="button"
        onClick={() => void logout()}
        aria-label="退出登录"
        title="退出登录"
      >
        <LogOut className="h-4 w-4" />
      </Button>
    </div>
  );
}
