"use client";

import { useEffect, useMemo, useState, type ComponentType } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Clock3,
  Flame,
  Globe,
  Instagram,
  Loader2,
  MessageCircle,
  Music2,
  Pin,
  Play,
  RefreshCw,
  Search,
  Settings,
  Youtube,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/theme-toggle";
import { DISCOVER_PLATFORMS, type DiscoverCard, type DiscoverMode, type DiscoverPlatform, type DiscoverSection } from "@/lib/discover/types";

interface SessionUser {
  id: string;
  name: string;
  isAdmin?: boolean;
}

interface DiscoverPayload {
  platform: DiscoverPlatform | "overview";
  mode: DiscoverMode;
  cards: DiscoverCard[];
  sections?: DiscoverSection[];
  cursor?: string | null;
}

interface PlatformMeta {
  label: string;
  tagline: string;
  icon: ComponentType<{ className?: string }>;
  accent: string;
  active: string;
}

const PLATFORM_META: Record<DiscoverPlatform, PlatformMeta> = {
  tiktok: {
    label: "TikTok",
    tagline: "短视频热点",
    icon: Music2,
    accent: "text-pink-300 border-pink-400/30 bg-pink-400/10",
    active: "border-pink-400/60 bg-pink-400/15 text-pink-100",
  },
  youtube: {
    label: "YouTube",
    tagline: "视频与 Shorts",
    icon: Youtube,
    accent: "text-red-300 border-red-400/30 bg-red-400/10",
    active: "border-red-400/60 bg-red-400/15 text-red-100",
  },
  reddit: {
    label: "Reddit",
    tagline: "社区讨论",
    icon: MessageCircle,
    accent: "text-orange-300 border-orange-400/30 bg-orange-400/10",
    active: "border-orange-400/60 bg-orange-400/15 text-orange-100",
  },
  instagram: {
    label: "Instagram",
    tagline: "Reels 热点",
    icon: Instagram,
    accent: "text-fuchsia-300 border-fuchsia-400/30 bg-fuchsia-400/10",
    active: "border-fuchsia-400/60 bg-fuchsia-400/15 text-fuchsia-100",
  },
  pinterest: {
    label: "Pinterest",
    tagline: "视觉灵感",
    icon: Pin,
    accent: "text-sky-300 border-sky-400/30 bg-sky-400/10",
    active: "border-sky-400/60 bg-sky-400/15 text-sky-100",
  },
  google: {
    label: "Google",
    tagline: "网页搜索",
    icon: Globe,
    accent: "text-emerald-300 border-emerald-400/30 bg-emerald-400/10",
    active: "border-emerald-400/60 bg-emerald-400/15 text-emerald-100",
  },
};

function formatTime(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function CardMedia({ card }: { card: DiscoverCard }) {
  return (
    <a
      href={card.url}
      target="_blank"
      rel="noreferrer"
      className="group/media relative block aspect-[4/3] overflow-hidden bg-slate-900/80"
      aria-label={`打开 ${card.title}`}
    >
      {card.thumbnailUrl ? (
        <img
          src={card.thumbnailUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover opacity-95 transition duration-500 group-hover/media:scale-[1.04] group-hover/media:opacity-100"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_30%_20%,rgba(34,211,238,0.16),transparent_45%),linear-gradient(140deg,#0b1120,#122036)]">
          <span className="hud-label">No preview</span>
        </div>
      )}
      {card.mediaType === "video" ? (
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/70 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur">
          <Play className="h-3 w-3" />
          Video
        </span>
      ) : null}
      {card.durationLabel ? (
        <span className="absolute bottom-3 right-3 rounded bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-100">
          {card.durationLabel}
        </span>
      ) : null}
      <span className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-transparent opacity-70 transition group-hover/media:opacity-40" />
    </a>
  );
}

function DiscoverCardView({ card }: { card: DiscoverCard }) {
  const meta = PLATFORM_META[card.platform];
  return (
    <article className="mb-5 break-inside-avoid overflow-hidden rounded-2xl border border-border bg-card/85 shadow-[var(--card-shadow)] transition hover:border-ring/60 hover:shadow-[var(--card-shadow-hover)]">
      <CardMedia card={card} />
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${meta.accent}`}>
            <meta.icon className="h-3 w-3" />
            {meta.label}
          </span>
          {formatTime(card.publishedAt) ? (
            <span className="inline-flex items-center gap-1">
              <Clock3 className="h-3 w-3" />
              {formatTime(card.publishedAt)}
            </span>
          ) : null}
          {card.author?.name ? <span>{card.author.name}</span> : null}
        </div>

        <h3 className="text-sm font-semibold leading-6 text-foreground">
          <a href={card.url} target="_blank" rel="noreferrer" className="transition hover:text-primary">
            {card.title}
          </a>
        </h3>

        {card.summary ? (
          <p className="line-clamp-3 text-xs leading-5 text-muted-foreground">{card.summary}</p>
        ) : null}

        {card.metrics.length ? (
          <div className="flex flex-wrap gap-1.5">
            {card.metrics.map((metric) => (
              <span key={`${card.id}-${metric.label}`} className="rounded border border-border bg-surface px-2 py-1 font-mono text-[10px] text-muted-foreground">
                {metric.label} {metric.value}
              </span>
            ))}
          </div>
        ) : null}

        {card.tags?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {card.tags.slice(0, 4).map((tag) => (
              <span key={`${card.id}-${tag}`} className="text-[10px] text-primary/80">#{tag}</span>
            ))}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <span className="hud-label">Open source</span>
          <a
            href={card.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary transition hover:text-primary/80"
          >
            查看原文 <ArrowUpRight className="h-3 w-3" />
          </a>
        </div>
      </div>
    </article>
  );
}

function CardGrid({ cards }: { cards: DiscoverCard[] }) {
  if (!cards.length) {
    return (
      <div className="glass-panel rounded-2xl px-6 py-14 text-center">
        <p className="text-sm font-medium text-foreground">暂无内容</p>
        <p className="mt-2 text-xs text-muted-foreground">该平台当前没有返回可展示的数据，可以稍后刷新或换一个关键词。</p>
      </div>
    );
  }

  return (
    <div className="columns-1 gap-5 md:columns-2 xl:columns-3">
      {cards.map((card) => (
        <DiscoverCardView key={`${card.platform}-${card.id}`} card={card} />
      ))}
    </div>
  );
}

export default function DiscoverPage() {
  const router = useRouter();
  const [authed, setAuthed] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [platform, setPlatform] = useState<DiscoverPlatform | "overview">("overview");
  const [mode, setMode] = useState<DiscoverMode>("trending");
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [data, setData] = useState<DiscoverPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [notConfigured, setNotConfigured] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch("/api/auth/me", { cache: "no-store" });
        const result = await resp.json();
        if (cancelled) return;
        if (!result.ok || !result.data) {
          router.push("/login");
          return;
        }
        setUser(result.data);
        setAuthed(true);
      } catch {
        if (!cancelled) setError("登录状态检查失败");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const loadData = async (options?: { append?: boolean; cursor?: string }) => {
    if (mode === "search" && platform !== "overview" && !activeQuery.trim()) {
      setData({ platform, mode, cards: [] });
      return;
    }

    const append = options?.append ?? false;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");
    setNotConfigured(false);

    try {
      const params = new URLSearchParams({ platform, mode });
      if (mode === "search" && activeQuery.trim()) params.set("query", activeQuery.trim());
      if (append && options?.cursor) params.set("cursor", options.cursor);
      const resp = await fetch(`/api/discover?${params.toString()}`, { cache: "no-store" });
      const result = await resp.json();
      if (!result.ok) {
        setNotConfigured(result?.error?.code === "discover_not_configured");
        throw new Error(result?.error?.message ?? "发现模块加载失败");
      }
      const payload = result.data as DiscoverPayload;
      setData((prev) => append && prev ? { ...payload, cards: [...prev.cards, ...payload.cards] } : payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "发现模块加载失败");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (!authed) return;
    void loadData();
    // loadData intentionally reads the latest search state without being a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed, platform, mode, activeQuery]);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const query = searchInput.trim();
    if (!query) return;
    setActiveQuery(query);
    setMode("search");
    if (platform === "overview") setPlatform("google");
  };

  const selectPlatform = (next: DiscoverPlatform) => {
    setPlatform(next);
    setMode("trending");
  };

  const visibleCards = useMemo(() => data?.cards ?? [], [data]);
  const currentPlatform = platform === "overview" ? null : PLATFORM_META[platform];
  const nextCursor = data?.cursor ?? null;

  return (
    <div className="tech-scene min-h-dvh overflow-hidden bg-background text-foreground">
      <div className="tech-orb left-[4%] top-[-10%] h-96 w-96 bg-cyan-500/15" />
      <div className="tech-orb right-[-4%] top-[24%] h-80 w-80 bg-emerald-500/10" style={{ animationDelay: "-8s" }} />

      <header className="sticky top-0 z-40 border-b border-border bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="outline" size="icon" onClick={() => router.push("/dashboard")} className="h-8 w-8 border-border bg-surface">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-tight">发现中心</div>
              <div className="hud-label hidden sm:block">ScrapeCreators discovery grid</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {user?.isAdmin ? (
              <Button variant="outline" size="sm" onClick={() => router.push("/dashboard/admin?view=discover-engine")} className="border-border bg-surface">
                <Settings className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">发现配置</span>
              </Button>
            ) : null}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="relative z-10 mx-auto grid max-w-[1600px] gap-6 px-5 pb-20 pt-8 sm:px-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="glass-panel rounded-2xl p-3">
            <div className="px-2 pb-3 pt-1">
              <div className="hud-label">Platforms</div>
              <p className="mt-1 text-xs text-muted-foreground">手动切换平台，不做跨平台混排</p>
            </div>
            <nav className="space-y-1.5" aria-label="平台切换">
              <button
                type="button"
                onClick={() => {
                  setPlatform("overview");
                  setMode("trending");
                }}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                  platform === "overview"
                    ? "border-primary/60 bg-primary/15 text-primary"
                    : "border-transparent bg-surface/70 text-muted-foreground hover:border-border hover:text-foreground"
                }`}
              >
                <span className="font-medium">总览</span>
                <Flame className="h-4 w-4" />
              </button>

              {DISCOVER_PLATFORMS.map((item) => {
                const meta = PLATFORM_META[item];
                const active = platform === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => selectPlatform(item)}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                      active ? meta.active : "border-transparent bg-surface/70 text-muted-foreground hover:border-border hover:text-foreground"
                    }`}
                  >
                    <meta.icon className="h-4 w-4" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{meta.label}</span>
                      <span className="block truncate text-[11px] opacity-70">{meta.tagline}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        <main className="min-w-0 space-y-6">
          <section className="glass-panel relative overflow-hidden rounded-3xl p-6 sm:p-8">
            <div className="scan-line" />
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-end">
              <div>
                <div className="hud-label">Discover</div>
                <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                  {currentPlatform ? `${currentPlatform.label} 热点现场` : "实时热点检索台"}
                </h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
                  {currentPlatform
                    ? `${currentPlatform.tagline}，热点与搜索分开运行，结果保持平台原生排序。`
                    : "总览展示各平台前几条热点；输入关键词后默认从 Google 开始，也可以先切换到任意平台再搜索。"}
                </p>
              </div>
              <form onSubmit={submitSearch} className="space-y-2">
                <label className="hud-label" htmlFor="discover-search">Search query</label>
                <div className="flex gap-2">
                  <Input
                    id="discover-search"
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder={platform === "overview" ? "搜索今天的关键词" : `在 ${currentPlatform?.label ?? "平台"} 搜索`}
                    className="h-10 border-border bg-surface/80"
                  />
                  <Button type="submit" className="glow-button h-10 shrink-0">
                    <Search className="h-4 w-4" />
                    <span className="hidden sm:inline">搜索</span>
                  </Button>
                </div>
              </form>
            </div>
          </section>

          {platform !== "overview" ? (
            <section className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div className="flex rounded-xl border border-border bg-surface/70 p-1" role="tablist" aria-label="发现模式">
                {(["trending", "search"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={mode === item}
                    onClick={() => setMode(item)}
                    className={`h-9 rounded-lg px-4 text-sm font-medium transition ${
                      mode === item ? "bg-primary/20 text-primary" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {item === "trending" ? "热点" : "搜索"}
                  </button>
                ))}
              </div>
              <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading} className="border-border bg-surface">
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                刷新
              </Button>
            </section>
          ) : null}

          {error ? (
            <section className="glass-panel rounded-2xl border-destructive/30 p-6">
              <div className="text-sm font-semibold text-destructive">{error}</div>
              {notConfigured ? (
                <div className="mt-3 space-y-3 text-xs leading-5 text-muted-foreground">
                  <p>发现模块只使用 ScrapeCreators 数据源。配置后可实时获取 TikTok、YouTube、Reddit、Instagram、Pinterest 和 Google 搜索结果。</p>
                  {user?.isAdmin ? (
                    <Link href="/dashboard/admin?view=discover-engine" className="inline-flex items-center gap-1 text-primary hover:text-primary/80">
                      前往后台配置 <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {loading ? (
            <div className="glass-panel flex min-h-[280px] items-center justify-center rounded-2xl text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {mode === "search" ? "正在检索" : "正在同步热点"}
            </div>
          ) : platform === "overview" ? (
            <div className="space-y-8">
              {(data?.sections ?? []).map((section) => {
                const meta = PLATFORM_META[section.platform];
                return (
                  <section key={section.platform} className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border ${meta.accent}`}>
                          <meta.icon className="h-4 w-4" />
                        </span>
                        <div>
                          <h2 className="text-base font-semibold">{meta.label}</h2>
                          <p className="text-xs text-muted-foreground">{section.error ?? `${section.cards.length} 条热点`}</p>
                        </div>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => selectPlatform(section.platform)} className="border-border bg-surface">
                        进入平台
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <CardGrid cards={section.cards} />
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="space-y-5">
              <CardGrid cards={visibleCards} />
              {nextCursor ? (
                <div className="flex justify-center">
                  <Button variant="outline" onClick={() => void loadData({ append: true, cursor: nextCursor })} disabled={loadingMore} className="border-border bg-surface">
                    {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    加载更多
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
