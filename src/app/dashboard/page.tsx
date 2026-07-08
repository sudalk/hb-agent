"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, LayoutDashboard, Loader2, LogOut, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface CanvasCard {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface SessionUser {
  id: string;
  name: string;
  avatar?: string | null;
  isAdmin?: boolean;
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [canvases, setCanvases] = useState<CanvasCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const resp = await fetch("/api/auth/me");
        const result = await resp.json();
        if (!result.ok || !result.data) {
          router.push("/login");
          return;
        }
        setUser(result.data);
        const listResp = await fetch("/api/canvases");
        if (listResp.ok) {
          const listResult = await listResp.json();
          if (listResult.ok) {
            setCanvases(listResult.data);
          }
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  const lastUpdated = useMemo(() => {
    if (!canvases.length) return "暂无";
    return formatTime(canvases[0].updated_at);
  }, [canvases]);

  const handleCreate = async () => {
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const resp = await fetch("/api/canvases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newTitle.trim() }),
      });
      const result = await resp.json();
      if (result.ok) {
        router.push(`/canvas/${result.data.id}`);
      }
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`删除画板「${title}」？此操作不可恢复`)) return;
    const resp = await fetch(`/api/canvases/${id}`, { method: "DELETE" });
    if (resp.ok) {
      setCanvases((prev) => prev.filter((c) => c.id !== id));
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        正在加载工作台
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      <header className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-700">
              <LayoutDashboard className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-normal">AI 画布工作台</h1>
              <p className="text-xs text-slate-500">管理画布、进入分析和生成流程</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <div className="text-xs font-medium text-slate-700">{user?.name}</div>
              <div className="text-[11px] text-slate-500">{user?.isAdmin ? "管理员" : "内测账号"}</div>
            </div>
            {user?.isAdmin && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push("/dashboard/admin")}
                className="border-slate-200 bg-slate-50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                白名单
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={handleLogout} className="border-slate-200 bg-slate-50">
              <LogOut className="h-3.5 w-3.5" />
              退出
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-7">
        <section className="grid gap-4 border-b border-slate-200 pb-6 md:grid-cols-[1fr_360px] md:items-end">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>画板总数 {canvases.length}</span>
              <span className="h-1 w-1 rounded-full bg-slate-300" />
              <span>最近更新 {lastUpdated}</span>
            </div>
            <h2 className="mt-3 text-xl font-semibold tracking-normal text-slate-950">画板管理</h2>
          </div>

          <div className="flex gap-2">
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate();
              }}
              placeholder="新画板名称"
              className="border-slate-200 bg-slate-100 shadow-none focus-visible:ring-slate-400"
            />
            <Button
              onClick={handleCreate}
              disabled={creating || !newTitle.trim()}
              className="shrink-0 bg-slate-950 text-slate-50 hover:bg-slate-800"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              创建
            </Button>
          </div>
        </section>

        <section className="mt-6 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
          <div className="grid grid-cols-[1fr_160px_160px_92px] border-b border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-medium text-slate-500 max-md:hidden">
            <div>名称</div>
            <div>创建时间</div>
            <div>更新时间</div>
            <div className="text-right">操作</div>
          </div>

          {canvases.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-500">
                <LayoutDashboard className="h-5 w-5" />
              </div>
              <p className="mt-4 text-sm font-medium text-slate-800">还没有画板</p>
              <p className="mt-1 text-xs text-slate-500">输入名称并创建第一个工作画布。</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {canvases.map((canvas) => (
                <div
                  key={canvas.id}
                  className="grid grid-cols-[1fr_160px_160px_92px] items-center px-4 py-3 text-sm transition-colors hover:bg-slate-100 max-md:grid-cols-1 max-md:gap-2"
                >
                  <button
                    onClick={() => router.push(`/canvas/${canvas.id}`)}
                    className="min-w-0 text-left font-medium text-slate-900 hover:text-slate-600"
                  >
                    <span className="block truncate">{canvas.title}</span>
                    <span className="mt-1 hidden text-xs font-normal text-slate-500 max-md:block">
                      更新于 {formatTime(canvas.updated_at)}
                    </span>
                  </button>
                  <div className="text-xs text-slate-500 max-md:hidden">{formatTime(canvas.created_at)}</div>
                  <div className="text-xs text-slate-500 max-md:hidden">{formatTime(canvas.updated_at)}</div>
                  <div className="flex justify-end gap-1 max-md:justify-start">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => router.push(`/canvas/${canvas.id}`)}
                      title="打开"
                      className="h-8 w-8 text-slate-500 hover:text-slate-950"
                    >
                      <ArrowUpRight className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(canvas.id, canvas.title)}
                      title="删除"
                      className="h-8 w-8 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
