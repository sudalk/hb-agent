"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  BookOpenText,
  Flame,
  Images,
  LayoutDashboard,
  Loader2,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/theme-toggle";
import { CommandPalette, type CommandItem } from "@/components/command-palette";

type Category = "all" | "canvases" | "dream-notes" | "image-workshop";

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

const CATEGORIES: Array<{ value: Category; label: string }> = [
  { value: "all", label: "全部" },
  { value: "canvases", label: "AI 画布" },
  { value: "dream-notes", label: "梦幻笔记" },
  { value: "image-workshop", label: "图作坊" },
];

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getInitialCategory(): Category {
  if (typeof window === "undefined") return "all";
  const view = new URLSearchParams(window.location.search).get("view");
  if (view === "dream-notes" || view === "image-workshop") return view;
  return "all";
}

export default function DashboardPage() {
  const router = useRouter();
  const [category, setCategory] = useState<Category>(getInitialCategory);
  const [query, setQuery] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [canvases, setCanvases] = useState<CanvasCard[]>([]);
  const [notes, setNotes] = useState<DreamNoteCard[]>([]);
  const [imageJobs, setImageJobs] = useState<ImageWorkshopJobCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingCanvas, setCreatingCanvas] = useState(false);
  const [creatingNote, setCreatingNote] = useState(false);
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

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const changeCategory = useCallback((next: Category) => {
    setCategory(next);
    const url = next === "all" ? "/dashboard" : `/dashboard?view=${next}`;
    window.history.replaceState(null, "", url);
  }, []);

  const keyword = query.trim().toLowerCase();
  const matches = (text: string) => !keyword || text.toLowerCase().includes(keyword);

  const filteredCanvases = useMemo(
    () => canvases.filter((canvas) => matches(canvas.title)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canvases, keyword],
  );
  const filteredNotes = useMemo(
    () => notes.filter((note) => matches(note.title) || matches(note.memory)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, keyword],
  );
  const filteredJobs = useMemo(
    () => imageJobs.filter((job) => matches(job.title) || matches(job.model)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [imageJobs, keyword],
  );

  const totalCount =
    (category === "all" || category === "canvases" ? filteredCanvases.length : 0) +
    (category === "all" || category === "dream-notes" ? filteredNotes.length : 0) +
    (category === "all" || category === "image-workshop" ? filteredJobs.length : 0);

  const paletteItems = useMemo<CommandItem[]>(
    () => [
      ...canvases.map((canvas) => ({
        id: canvas.id,
        type: "canvas" as const,
        title: canvas.title,
        subtitle: `更新于 ${formatTime(canvas.updated_at)}`,
        href: `/canvas/${canvas.id}`,
      })),
      ...notes.map((note) => ({
        id: note.id,
        type: "note" as const,
        title: note.title,
        subtitle: note.memory || "等待第一段手写记忆",
        href: `/dream-notes/${note.id}`,
      })),
      ...imageJobs.map((job) => ({
        id: job.id,
        type: "job" as const,
        title: job.title,
        subtitle: `${job.status} · ${job.model}`,
        href: "/image-workshop",
      })),
    ],
    [canvases, notes, imageJobs],
  );

  const handleCreateCanvas = async () => {
    if (!newTitle.trim()) return;
    setCreatingCanvas(true);
    try {
      const resp = await fetch("/api/canvases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newTitle.trim() }),
      });
      const result = await resp.json();
      if (result.ok) router.push(`/canvas/${result.data.id}`);
    } finally {
      setCreatingCanvas(false);
    }
  };

  const handleCreateNote = async () => {
    const title = newTitle.trim() || `梦幻笔记 ${new Date().toLocaleDateString("zh-CN")}`;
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
      <div className="flex min-h-dvh items-center justify-center bg-background text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        正在加载工作台
      </div>
    );
  }

  return (
    <div className="tech-scene min-h-dvh overflow-hidden bg-background text-foreground">
      <div className="tech-orb left-[5%] top-[-8%] h-96 w-96 bg-cyan-500/15" />
      <div className="tech-orb right-[-5%] top-[20%] h-80 w-80 bg-violet-500/12" style={{ animationDelay: "-8s" }} />

      <CommandPalette
        open={paletteOpen}
        items={paletteItems}
        onClose={() => setPaletteOpen(false)}
        onSelect={(item) => router.push(item.href)}
      />

      <header className="sticky top-0 z-40 border-b border-border bg-background/70 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="glass-panel flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/90 text-primary-foreground">
              <LayoutDashboard className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-tight">AI 画布</div>
              <div className="hud-label hidden sm:block">AGENT COLLABORATION CANVAS</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push("/discover")}
              className="glow-button border-cyan-400/30 bg-cyan-400/10 text-cyan-200 hover:text-cyan-100"
            >
              <Flame className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">发现中心</span>
            </Button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden h-9 w-56 items-center gap-2 rounded-lg border border-input bg-surface px-3 text-sm text-muted-foreground shadow-sm transition-colors hover:border-ring hover:text-foreground md:flex"
            >
              <Search className="h-3.5 w-3.5 text-cyan-300/80" />
              <span className="flex-1 text-left">搜索...</span>
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px]">⌘K</kbd>
            </button>

            <ThemeToggle />

            {user?.isAdmin ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push("/dashboard/admin")}
                className="border-border bg-surface"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">管理</span>
              </Button>
            ) : null}

            <Button variant="outline" size="sm" onClick={handleLogout} className="border-border bg-surface">
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">退出</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-7xl px-5 pb-20 pt-12 sm:px-8">
        <section className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-xl">
            <div className="hud-label mb-3 flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 text-cyan-400 pulse-dot" />
              COMMAND CENTER ACTIVE
            </div>
            <h1 className="bg-gradient-to-r from-foreground via-foreground to-cyan-300 bg-clip-text text-3xl font-bold tracking-tight text-transparent sm:text-4xl">
              工作台
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              画布、梦幻笔记和图作坊集中在这里。选择上下文，交给 Agent，产出回到画布。
            </p>
            <div className="mt-5 flex flex-wrap gap-2 text-xs text-muted-foreground">
              <span className="rounded-full border border-cyan-400/25 bg-cyan-400/5 px-2.5 py-1 font-mono">
                画板 {canvases.length}
              </span>
              <span className="rounded-full border border-violet-400/25 bg-violet-400/5 px-2.5 py-1 font-mono">
                笔记 {notes.length}
              </span>
              <span className="rounded-full border border-border bg-surface px-2.5 py-1 font-mono">
                任务 {imageJobs.length}
              </span>
            </div>
          </div>

          <div className="flex w-full max-w-md flex-col gap-2 sm:flex-row">
            <Input
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleCreateCanvas();
              }}
              placeholder="新画板 / 新笔记名称"
              className="h-10 border-border bg-surface shadow-none"
            />
            <div className="flex gap-2">
              <Button
                onClick={handleCreateCanvas}
                disabled={creatingCanvas || !newTitle.trim()}
                className="glow-button h-10 shrink-0 rounded-xl"
              >
                {creatingCanvas ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                画板
              </Button>
              <Button
                variant="outline"
                onClick={handleCreateNote}
                disabled={creatingNote}
                className="h-10 shrink-0 border-border bg-surface"
              >
                {creatingNote ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                笔记
              </Button>
              <Button
                variant="outline"
                onClick={() => router.push("/image-workshop")}
                className="h-10 shrink-0 border-cyan-400/50 bg-cyan-400/10 text-cyan-700 shadow-[0_0_24px_-12px_var(--glow)] hover:bg-cyan-400/20 hover:text-cyan-900 dark:text-cyan-100 dark:hover:text-white"
              >
                <Images className="h-4 w-4" />
                图作坊
              </Button>
            </div>
          </div>
        </section>

        <section className="mt-8 grid gap-3 md:grid-cols-[1.2fr_1fr]">
          <button
            type="button"
            onClick={() => router.push("/image-workshop")}
            className="corner-frame group relative overflow-hidden rounded-2xl border border-cyan-400/35 bg-[radial-gradient(circle_at_20%_20%,rgba(34,211,238,0.20),transparent_32%),linear-gradient(135deg,rgba(15,23,42,0.96),rgba(8,47,73,0.92))] p-5 text-left text-white shadow-[0_24px_70px_-34px_rgba(8,145,178,0.75)] transition-transform hover:-translate-y-0.5"
          >
            <div className="absolute right-4 top-4 h-20 w-20 rounded-full border border-cyan-300/20" />
            <div className="absolute right-10 top-10 h-24 w-24 rounded-full border border-cyan-300/10" />
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.28em] text-cyan-200">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
              Image Workshop
            </div>
            <h2 className="mt-4 text-xl font-semibold tracking-tight">新建图作坊任务</h2>
            <p className="mt-2 max-w-lg text-sm leading-6 text-cyan-50/80">
              进入文生图、图片编辑、多图融合和组图生成，不需要先有历史任务。
            </p>
            <span className="mt-5 inline-flex items-center gap-2 rounded-full bg-cyan-300 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-transform group-hover:translate-x-1">
              立即创建
              <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/discover")}
            className="group rounded-2xl border border-amber-300/35 bg-[linear-gradient(135deg,rgba(15,23,42,0.94),rgba(69,26,3,0.90))] p-5 text-left text-white shadow-[0_24px_70px_-40px_rgba(245,158,11,0.7)] transition-transform hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.28em] text-amber-200">
              <Flame className="h-3.5 w-3.5" />
              Trend Radar
            </div>
            <h2 className="mt-4 text-lg font-semibold tracking-tight">发现中心</h2>
            <p className="mt-2 text-sm leading-6 text-amber-50/75">
              按平台查看实时热点，并直接执行关键词搜索。
            </p>
          </button>
        </section>

        <section className="mt-10 flex flex-wrap items-center gap-3 border-b border-border pb-5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="按类型筛选">
            {CATEGORIES.map((item) => {
              const active = category === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => changeCategory(item.value)}
                  className={`h-8 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? "border-cyan-400/50 bg-primary/15 text-cyan-200 shadow-[0_0_16px_-4px_var(--glow)]"
                      : "border-border bg-surface text-muted-foreground hover:border-ring hover:text-foreground"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="筛选当前内容"
              className="h-9 border-border bg-surface pl-9 shadow-none"
            />
          </div>
        </section>

        {totalCount === 0 ? (
          <div className="glass-panel mt-16 rounded-2xl border-dashed py-24 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
              <Search className="h-5 w-5" />
            </div>
            <p className="mt-4 text-sm font-medium">
              {keyword || category !== "all" ? "没有匹配的内容" : "工作台还是空的"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {keyword || category !== "all" ? "换个关键词或切换分类试试。" : "创建第一个画板，开始组织你的上下文。"}
            </p>
            {category === "image-workshop" ? (
              <Button
                onClick={() => router.push("/image-workshop")}
                className="glow-button mt-5 rounded-xl"
              >
                <Images className="h-4 w-4" />
                新建图作坊任务
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(category === "all" || category === "canvases")
              ? filteredCanvases.map((canvas) => (
                  <article
                    key={canvas.id}
                    className="glass-panel corner-frame group overflow-hidden rounded-2xl text-card-foreground transition-[transform,box-shadow] duration-300 hover:-translate-y-1"
                  >
                    <button
                      type="button"
                      onClick={() => router.push(`/canvas/${canvas.id}`)}
                      className="block w-full text-left"
                    >
                      <div className="relative flex h-36 items-center justify-center overflow-hidden border-b border-border bg-gradient-to-br from-cyan-500/10 via-transparent to-violet-500/10">
                        <div className="absolute inset-0 opacity-40" style={{ backgroundImage: "linear-gradient(to right, var(--line) 1px, transparent 1px), linear-gradient(to bottom, var(--line) 1px, transparent 1px)", backgroundSize: "20px 20px" }} />
                        <div className="absolute left-7 top-7 h-9 w-16 rounded-md border border-cyan-400/30 bg-background/70 backdrop-blur-sm" />
                        <div className="absolute bottom-8 right-9 h-11 w-11 rounded-full border border-violet-400/30 bg-background/70" />
                        <div className="absolute bottom-10 left-14 h-2 w-24 rounded-full bg-gradient-to-r from-cyan-400/50 to-violet-400/50" />
                        <LayoutDashboard className="relative h-6 w-6 text-cyan-300/80" />
                      </div>
                      <div className="flex items-start justify-between gap-3 p-5">
                        <div className="min-w-0">
                          <div className="hud-label mb-1.5">CANVAS</div>
                          <h2 className="truncate text-sm font-semibold">{canvas.title}</h2>
                          <p className="mt-1 font-mono text-[11px] text-muted-foreground">更新于 {formatTime(canvas.updated_at)}</p>
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-cyan-300" />
                      </div>
                    </button>
                    <div className="flex justify-end border-t border-border px-4 py-2.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteCanvas(canvas.id, canvas.title)}
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </Button>
                    </div>
                  </article>
                ))
              : null}

            {(category === "all" || category === "dream-notes")
              ? filteredNotes.map((note) => (
                  <article
                    key={note.id}
                    className="glass-panel corner-frame group overflow-hidden rounded-2xl text-card-foreground transition-[transform,box-shadow] duration-300 hover:-translate-y-1"
                  >
                    <button
                      type="button"
                      onClick={() => router.push(`/dream-notes/${note.id}`)}
                      className="block w-full text-left"
                    >
                      <div className="relative flex h-36 flex-col justify-center gap-2.5 overflow-hidden border-b border-border bg-gradient-to-br from-violet-500/10 via-transparent to-cyan-500/5 px-7">
                        <div className="h-1.5 w-4/5 rounded-full bg-gradient-to-r from-violet-400/50 to-muted" />
                        <div className="h-1.5 w-3/5 rounded-full bg-gradient-to-r from-cyan-400/40 to-muted" />
                        <div className="h-1.5 w-2/3 rounded-full bg-muted" />
                        <BookOpenText className="absolute bottom-4 right-5 h-5 w-5 text-violet-300/70" />
                      </div>
                      <div className="flex items-start justify-between gap-3 p-5">
                        <div className="min-w-0">
                          <div className="hud-label mb-1.5">DREAM NOTE</div>
                          <h2 className="truncate text-sm font-semibold">{note.title}</h2>
                          <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                            {note.memory || "等待第一段手写记忆"}
                          </p>
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-violet-300" />
                      </div>
                    </button>
                    <div className="flex justify-end border-t border-border px-4 py-2.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteNote(note.id, note.title)}
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </Button>
                    </div>
                  </article>
                ))
              : null}

            {(category === "all" || category === "image-workshop")
              ? filteredJobs.map((job) => (
                  <article
                    key={job.id}
                    className="glass-panel corner-frame group overflow-hidden rounded-2xl text-card-foreground transition-[transform,box-shadow] duration-300 hover:-translate-y-1"
                  >
                    <button
                      type="button"
                      onClick={() => router.push("/image-workshop")}
                      className="block w-full text-left"
                    >
                      <div className="relative flex h-36 items-center justify-center overflow-hidden border-b border-border bg-gradient-to-br from-cyan-500/10 to-violet-500/10">
                        {job.output_image_urls[0] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={job.output_image_urls[0]}
                            alt=""
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <Images className="h-6 w-6 text-muted-foreground" />
                        )}
                        <span className="absolute left-3 top-3 rounded-full border border-border bg-background/85 px-2 py-0.5 font-mono text-[10px] font-medium text-cyan-300 backdrop-blur">
                          {job.status}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-3 p-5">
                        <div className="min-w-0">
                          <div className="hud-label mb-1.5">IMAGE JOB</div>
                          <h2 className="truncate text-sm font-semibold">{job.title}</h2>
                          <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                            {job.output_image_urls.length} 张输出 · {job.model}
                          </p>
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-cyan-300" />
                      </div>
                    </button>
                    <div className="flex justify-end border-t border-border px-4 py-2.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteImageJob(job.id, job.title)}
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </Button>
                    </div>
                  </article>
                ))
              : null}
          </div>
        )}

        <footer className="mt-20 flex items-center justify-between border-t border-border pt-6 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
            <span className="font-mono">OBJECT → ANNOTATION → AGENT → OUTPUT → CANVAS</span>
          </span>
          <span className="font-mono">{user?.isAdmin ? "ADMIN" : "BETA"} · {user?.name}</span>
        </footer>
      </main>
    </div>
  );
}
