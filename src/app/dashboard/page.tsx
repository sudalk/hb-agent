"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, BookOpenText, Images, LayoutDashboard, Loader2, LogOut, Plus, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type DashboardTab = "canvases" | "dream-notes" | "image-workshop";

interface CanvasCard {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface DreamNoteCard {
  id: string;
  title: string;
  memory: string;
  created_at: string;
  updated_at: string;
}

interface ImageWorkshopJobCard {
  id: string;
  title: string;
  mode: string;
  model: string;
  status: string;
  output_image_urls: string[];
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

function getInitialTab(): DashboardTab {
  if (typeof window === "undefined") return "canvases";
  const view = new URLSearchParams(window.location.search).get("view");
  if (view === "image-workshop") return "image-workshop";
  return view === "dream-notes" ? "dream-notes" : "canvases";
}

export default function DashboardPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<DashboardTab>(getInitialTab);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [canvases, setCanvases] = useState<CanvasCard[]>([]);
  const [notes, setNotes] = useState<DreamNoteCard[]>([]);
  const [imageJobs, setImageJobs] = useState<ImageWorkshopJobCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingCanvas, setCreatingCanvas] = useState(false);
  const [creatingNote, setCreatingNote] = useState(false);
  const [newCanvasTitle, setNewCanvasTitle] = useState("");
  const [newNoteTitle, setNewNoteTitle] = useState("");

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

        const [canvasResp, notesResp, imageJobsResp] = await Promise.all([
          fetch("/api/canvases"),
          fetch("/api/dream-notes"),
          fetch("/api/image-workshop/jobs"),
        ]);
        if (canvasResp.ok) {
          const listResult = await canvasResp.json();
          if (listResult.ok) setCanvases(listResult.data);
        }
        if (notesResp.ok) {
          const listResult = await notesResp.json();
          if (listResult.ok) setNotes(listResult.data);
        }
        if (imageJobsResp.ok) {
          const listResult = await imageJobsResp.json();
          if (listResult.ok) setImageJobs(listResult.data);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  const canvasLastUpdated = useMemo(() => {
    if (!canvases.length) return "暂无";
    return formatTime(canvases[0].updated_at);
  }, [canvases]);

  const noteLastUpdated = useMemo(() => {
    if (!notes.length) return "暂无";
    return formatTime(notes[0].updated_at);
  }, [notes]);

  const imageJobLastUpdated = useMemo(() => {
    if (!imageJobs.length) return "暂无";
    return formatTime(imageJobs[0].updated_at);
  }, [imageJobs]);

  const changeTab = useCallback((value: string) => {
    const next = value === "dream-notes" || value === "image-workshop" ? value : "canvases";
    setActiveTab(next);
    const url = next === "canvases" ? "/dashboard" : `/dashboard?view=${next}`;
    window.history.replaceState(null, "", url);
  }, []);

  const handleCreateCanvas = async () => {
    if (!newCanvasTitle.trim()) return;
    setCreatingCanvas(true);
    try {
      const resp = await fetch("/api/canvases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newCanvasTitle.trim() }),
      });
      const result = await resp.json();
      if (result.ok) router.push(`/canvas/${result.data.id}`);
    } finally {
      setCreatingCanvas(false);
    }
  };

  const handleCreateNote = async () => {
    const title = newNoteTitle.trim() || `梦幻笔记 ${new Date().toLocaleDateString("zh-CN")}`;
    setCreatingNote(true);
    try {
      const resp = await fetch("/api/dream-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      const result = await resp.json();
      if (result.ok) router.push(`/dream-notes/${result.data.id}`);
    } finally {
      setCreatingNote(false);
    }
  };

  const handleDeleteCanvas = async (id: string, title: string) => {
    if (!confirm(`删除画板「${title}」？此操作不可恢复`)) return;
    const resp = await fetch(`/api/canvases/${id}`, { method: "DELETE" });
    if (resp.ok) setCanvases((prev) => prev.filter((c) => c.id !== id));
  };

  const handleDeleteNote = async (id: string, title: string) => {
    if (!confirm(`删除梦幻笔记「${title}」？此操作不可恢复`)) return;
    const resp = await fetch(`/api/dream-notes/${id}`, { method: "DELETE" });
    if (resp.ok) setNotes((prev) => prev.filter((note) => note.id !== id));
  };

  const handleDeleteImageJob = async (id: string, title: string) => {
    if (!confirm(`删除图作坊任务「${title}」？此操作不可恢复`)) return;
    const resp = await fetch(`/api/image-workshop/jobs/${id}`, { method: "DELETE" });
    if (resp.ok) setImageJobs((prev) => prev.filter((job) => job.id !== id));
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
              <h1 className="text-sm font-semibold tracking-normal">工作台</h1>
              <p className="text-xs text-slate-500">管理画布、梦幻笔记和图作坊</p>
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
        <Tabs value={activeTab} onValueChange={changeTab}>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
            <TabsList className="h-10 rounded-md bg-slate-100 p-1 text-slate-500">
              <TabsTrigger
                value="canvases"
                className="gap-2 data-[state=active]:bg-slate-50"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                AI 画布
              </TabsTrigger>
              <TabsTrigger
                value="dream-notes"
                className="gap-2 data-[state=active]:bg-slate-50"
              >
                <BookOpenText className="h-3.5 w-3.5" />
                梦幻笔记
              </TabsTrigger>
              <TabsTrigger
                value="image-workshop"
                className="gap-2 data-[state=active]:bg-slate-50"
              >
                <Images className="h-3.5 w-3.5" />
                图作坊
              </TabsTrigger>
            </TabsList>
            <div className="text-xs text-slate-500">
              {activeTab === "canvases"
                ? `画板 ${canvases.length} 个，最近更新 ${canvasLastUpdated}`
                : activeTab === "dream-notes"
                  ? `笔记 ${notes.length} 本，最近更新 ${noteLastUpdated}`
                  : `任务 ${imageJobs.length} 个，最近更新 ${imageJobLastUpdated}`}
            </div>
          </div>

          <TabsContent value="canvases" className="mt-0">
            <section className="grid gap-4 md:grid-cols-[1fr_360px] md:items-end">
              <div>
                <h2 className="text-xl font-semibold tracking-normal text-slate-950">画板管理</h2>
                <p className="mt-1 text-xs text-slate-500">批注、Agent 协作、生成和整理。</p>
              </div>

              <div className="flex gap-2">
                <Input
                  value={newCanvasTitle}
                  onChange={(e) => setNewCanvasTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreateCanvas();
                  }}
                  placeholder="新画板名称"
                  className="border-slate-200 bg-slate-100 shadow-none focus-visible:ring-slate-400"
                />
                <Button
                  onClick={handleCreateCanvas}
                  disabled={creatingCanvas || !newCanvasTitle.trim()}
                  className="shrink-0 bg-slate-950 text-slate-50 hover:bg-slate-800"
                >
                  {creatingCanvas ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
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
                          onClick={() => handleDeleteCanvas(canvas.id, canvas.title)}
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
          </TabsContent>

          <TabsContent value="dream-notes" className="mt-0">
            <section className="grid gap-4 md:grid-cols-[1fr_360px] md:items-end">
              <div>
                <h2 className="text-xl font-semibold tracking-normal text-slate-950">梦幻笔记</h2>
                <p className="mt-1 text-xs text-slate-500">手写、停笔、让纸面回应你。</p>
              </div>

              <div className="flex gap-2">
                <Input
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreateNote();
                  }}
                  placeholder="新笔记名称，可留空"
                  className="border-slate-200 bg-slate-100 shadow-none focus-visible:ring-slate-400"
                />
                <Button
                  onClick={handleCreateNote}
                  disabled={creatingNote}
                  className="shrink-0 bg-slate-950 text-slate-50 hover:bg-slate-800"
                >
                  {creatingNote ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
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

              {notes.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-500">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <p className="mt-4 text-sm font-medium text-slate-800">还没有梦幻笔记</p>
                  <p className="mt-1 text-xs text-slate-500">创建一本，用手写开始第一轮回应。</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {notes.map((note) => (
                    <div
                      key={note.id}
                      className="grid grid-cols-[1fr_160px_160px_92px] items-center px-4 py-3 text-sm transition-colors hover:bg-slate-100 max-md:grid-cols-1 max-md:gap-2"
                    >
                      <button
                        onClick={() => router.push(`/dream-notes/${note.id}`)}
                        className="min-w-0 text-left font-medium text-slate-900 hover:text-slate-600"
                      >
                        <span className="block truncate">{note.title}</span>
                        <span className="mt-1 block truncate text-xs font-normal text-slate-500">
                          {note.memory || "等待第一段手写记忆"}
                        </span>
                      </button>
                      <div className="text-xs text-slate-500 max-md:hidden">{formatTime(note.created_at)}</div>
                      <div className="text-xs text-slate-500 max-md:hidden">{formatTime(note.updated_at)}</div>
                      <div className="flex justify-end gap-1 max-md:justify-start">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => router.push(`/dream-notes/${note.id}`)}
                          title="打开"
                          className="h-8 w-8 text-slate-500 hover:text-slate-950"
                        >
                          <ArrowUpRight className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteNote(note.id, note.title)}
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
          </TabsContent>

          <TabsContent value="image-workshop" className="mt-0">
            <section className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
              <div>
                <h2 className="text-xl font-semibold tracking-normal text-slate-950">图作坊</h2>
                <p className="mt-1 text-xs text-slate-500">文生图、图片编辑、多图融合和组图生成。</p>
              </div>

              <Button
                onClick={() => router.push("/image-workshop")}
                className="shrink-0 bg-slate-950 text-slate-50 hover:bg-slate-800"
              >
                <Images className="h-4 w-4" />
                进入图作坊
              </Button>
            </section>

            <section className="mt-6 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
              <div className="grid grid-cols-[1fr_140px_160px_92px] border-b border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-medium text-slate-500 max-md:hidden">
                <div>任务</div>
                <div>状态</div>
                <div>更新时间</div>
                <div className="text-right">操作</div>
              </div>

              {imageJobs.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-500">
                    <Images className="h-5 w-5" />
                  </div>
                  <p className="mt-4 text-sm font-medium text-slate-800">还没有图作坊任务</p>
                  <p className="mt-1 text-xs text-slate-500">进入图作坊，生成第一张 Seedream 图片。</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {imageJobs.map((job) => (
                    <div
                      key={job.id}
                      className="grid grid-cols-[1fr_140px_160px_92px] items-center px-4 py-3 text-sm transition-colors hover:bg-slate-100 max-md:grid-cols-1 max-md:gap-2"
                    >
                      <button
                        onClick={() => router.push("/image-workshop")}
                        className="min-w-0 text-left font-medium text-slate-900 hover:text-slate-600"
                      >
                        <span className="block truncate">{job.title}</span>
                        <span className="mt-1 block truncate text-xs font-normal text-slate-500">
                          {job.output_image_urls.length} 张输出 · {job.model}
                        </span>
                      </button>
                      <div className="text-xs text-slate-500 max-md:hidden">{job.status}</div>
                      <div className="text-xs text-slate-500 max-md:hidden">{formatTime(job.updated_at)}</div>
                      <div className="flex justify-end gap-1 max-md:justify-start">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => router.push("/image-workshop")}
                          title="打开"
                          className="h-8 w-8 text-slate-500 hover:text-slate-950"
                        >
                          <ArrowUpRight className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteImageJob(job.id, job.title)}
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
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
