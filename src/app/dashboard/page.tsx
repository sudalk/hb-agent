"use client";

import { useEffect, useState } from "react";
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
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">加载中...</div>;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50">
      {/* Header */}
      <header className="bg-white border-b">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <h1 className="text-lg font-bold">🎨 AI 画布工作台</h1>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">
              👤 {user?.name}
            </span>
            <Button variant="ghost" size="sm" onClick={handleLogout} className="text-xs">
              退出登录
            </Button>
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="max-w-6xl mx-auto px-6 py-8">
        {/* Create new */}
        <section className="mb-8">
          <h2 className="text-sm font-semibold text-muted-foreground mb-3">新建画板</h2>
          <div className="flex gap-2">
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleCreate(); }}
              placeholder="画板名称，如：登录流程设计"
              className="max-w-sm"
            />
            <Button onClick={handleCreate} disabled={creating || !newTitle.trim()}>
              {creating ? "创建中..." : "＋ 创建画板"}
            </Button>
          </div>
        </section>

        {/* Canvas list */}
        <section>
          <h2 className="text-sm font-semibold text-muted-foreground mb-3">
            我的画板（{canvases.length}）
          </h2>
          {canvases.length === 0 ? (
            <div className="text-center py-20 text-muted-foreground">
              <p className="text-4xl mb-3">📋</p>
              <p className="text-sm">还没有画板，创建一个开始吧</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {canvases.map((c) => (
                <div
                  key={c.id}
                  className="group bg-white rounded-lg border shadow-sm hover:shadow-md transition-shadow overflow-hidden"
                >
                  {/* Thumbnail */}
                  <button
                    onClick={() => router.push(`/canvas/${c.id}`)}
                    className="block w-full h-32 bg-gradient-to-br from-blue-50 to-purple-50 hover:from-blue-100 hover:to-purple-100 transition-colors flex items-center justify-center"
                  >
                    <span className="text-4xl opacity-50">🎨</span>
                  </button>
                  {/* Body */}
                  <div className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        onClick={() => router.push(`/canvas/${c.id}`)}
                        className="flex-1 text-left font-medium text-sm hover:text-blue-600 truncate"
                      >
                        {c.title}
                      </button>
                      <button
                        onClick={() => handleDelete(c.id, c.title)}
                        className="text-muted-foreground hover:text-red-600 text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                        title="删除"
                      >
                        ✕
                      </button>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      更新于 {new Date(c.updated_at).toLocaleString("zh-CN")}
                    </p>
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
