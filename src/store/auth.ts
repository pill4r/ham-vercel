import { create } from "zustand";
import { apiGet, apiPost } from "@/lib/api-client";

export type SessionUser = {
  id: string;
  email: string;
};

type AuthStatus = "idle" | "loading" | "authenticated" | "guest";

interface AuthState {
  me: SessionUser | null;
  status: AuthStatus;
  init: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

// 多个组件同时 mount 时去重初始化请求
let initPromise: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set) => ({
  me: null,
  status: "idle",

  init: () => {
    if (initPromise) return initPromise;
    set({ status: "loading" });
    initPromise = (async () => {
      try {
        const data = await apiGet<{ user: SessionUser | null }>("/api/auth/me");
        set({ me: data.user, status: data.user ? "authenticated" : "guest" });
      } catch {
        set({ me: null, status: "guest" });
      }
    })();
    return initPromise;
  },

  login: async (email, password) => {
    const data = await apiPost<{ user: SessionUser }>("/api/auth/login", { email, password });
    set({ me: data.user, status: "authenticated" });
  },

  register: async (email, password) => {
    const data = await apiPost<{ user: SessionUser }>("/api/auth/register", {
      email,
      password,
    });
    set({ me: data.user, status: "authenticated" });
  },

  logout: async () => {
    try {
      await apiPost("/api/auth/logout");
    } catch {
      // 即使请求失败也清理本地状态
    }
    initPromise = null;
    set({ me: null, status: "guest" });
  },
}));
