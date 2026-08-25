"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Bell,
  Flame,
  Github,
  Globe,
  Hash,
  Loader2,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  Zap,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/theme-toggle";

interface FeedItem {
  id: string;
  queryId: string;
  kind: string;
  rank: number;
  title: string;
  summary: string;
  whyHot: string;
  sources: string[];
  url: string | null;
  engagement: Record<string, Record<string, number>>;
  engagementTotal: number;
  momentum: string | null;
  velocityScore: number | null;
  score: number | null;
  publishedAt: string | null;
  createdAt: string;
  query: { id: string; mode: string; topic: string; status: string; createdAt: string };
}

interface Subscription {
  id: string;
  topic: string;
  mode: string;
  enabled: boolean;
  lastRunAt: string | null;
  createdAt: string;
}

const SOURCE_META: Record<string, { label: string; icon: typeof Globe; color: string }> = {
  reddit: { label: "Reddit", icon: MessageSquare, color: "text-orange-400" },
  x: { label: "X", icon: Hash, color: "text-cyan-300" },
  youtube: { label: "YouTube", icon: Globe, color: "text-red-400" },
  tiktok: { label: "TikTok", icon: Globe, color: "text-pink-300" },
  instagram: { label: "Instagram", icon: Globe, color: "text-violet-300" },
  hackernews: { label: "HN", icon: Newspaper, color: "text-orange-300" },
  github: { label: "GitHub", icon: Github, color: "text-foreground" },
  polymarket: { label: "Polymarket", icon: TrendingUp, color: "text-emerald-300" },
  digg: { label: "Digg", icon: Globe, color: "text-yellow-300" },
  google_trends: { label: "Google Trends", icon: TrendingUp, color: "text-red-300" },
  google_news: { label: "Google News", icon: Newspaper, color: "text-blue-300" },
  grounding: { label: "Web", icon: Globe, color: "text-slate-200" },
  web: { label: "Web", icon: Globe, color: "text-slate-200" },
};

function sourceMeta(source: string) {
  return SOURCE_META[source] ?? { label: source, icon: Globe, color: "text-muted-foreground" };
}

function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function TrendsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [topic, setTopic] = useState("");
  const [running, setRunning] = useState<null | "topic" | "discover">(null);
  const [error, setError] = useState("");
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [newSubscription, setNewSubscription] = useState("");

  const loadFeed = useCallback(async () => {
    const resp = await fetch("/api/trends/feed?limit=60", { cache: "no-store" });
    const result = await resp.json();
    if (result.ok) setFeed(result.data);
  }, []);

  const loadSubscriptions = useCallback(async () => {
    const resp = await fetch("/api/trends/subscriptions", { cache: "no-store" });
    const result = await resp.json();
    if (result.ok) setSubscriptions(result.data);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const authResp = await fetch("/api/auth/me");
        const auth = await authResp.json();
        if (!auth.ok || !auth.data) {
          router.push("/login");
          return;
        }
        await Promise.all([loadFeed(), loadSubscriptions()]);
      } finally {
        setLoading(false);
      }
    })();
  }, [router, loadFeed, loadSubscriptions]);

  const runResearch = async (mode: "topic" | "discover") => {
    if (mode === "topic" && !topic.trim()) {
      setError("先输入一个话题，比如 AI agents 或某个公司名");
      return;
    }
    setError("");
    setRunning(mode);
    try {
      const resp = await fetch("/api/trends/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, topic: topic.trim() }),
      });
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "研究失败");
      await loadFeed();
    } catch (err) {
      setError(err instanceof Error ? err.message : "研究失败");
    } finally {
      setRunning(null);
    }
  };

  const addSubscription = async () => {
    if (!newSubscription.trim()) return;
    try {
      const resp = await fetch("/api/trends/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: newSubscription.trim(), mode: "discover" }),
      });
      const result = await resp.json();
      if (result.ok) {
        setNewSubscription("");
        await loadSubscriptions();
      }
    } catch {
      // ignore
    }
  };

  const removeSubscription = async (id: string) => {
    await fetch(`/api/trends/subscriptions/${id}`, { method: "DELETE" });
    await loadSubscriptions();
  };

  const refreshSubscription = async (id: string) => {
    setRefreshingId(id);
    setError("");
    try {
      const resp = await fetch(`/api/trends/subscriptions/${id}/refresh`, { method: "POST" });
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "刷新失败");
      await Promise.all([loadFeed(), loadSubscriptions()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "刷新失败");
    } finally {
      setRefreshingId(null);
    }
  };

  const maxVelocity = useMemo(
    () => Math.max(1, ...feed.map((item) => item.velocityScore ?? 0)),
    [feed],
  );

  const topTopics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of feed) {
      counts.set(item.query.topic, (counts.get(item.query.topic) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [feed]);

  if (loading) {
    return (
      <div className="trend-radar-scene tech-scene flex min-h-dvh items-center justify-center bg-background text-sm text-slate-200">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        正在启动热点雷达
      </div>
    );
  }

  return (
    <div className="trend-radar-scene tech-scene min-h-dvh overflow-hidden bg-background text-foreground">
      <div className="tech-orb left-[5%] top-[-8%] h-96 w-96 bg-orange-500/20" />
      <div className="tech-orb right-[-5%] top-[25%] h-80 w-80 bg-cyan-500/20" style={{ animationDelay: "-8s" }} />

      <header className="sticky top-0 z-40 border-b border-border bg-background/70 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-5">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => router.push("/dashboard")} className="h-8 w-8" title="返回工作台">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/90 text-primary-foreground">
              <Flame className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight">热点雷达</div>
              <div className="hud-label mt-0.5 text-cyan-100/75">TREND RADAR · DIRECT SEARCH</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hud-label hidden items-center gap-1.5 sm:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 text-emerald-300 pulse-dot" />
              ENGINE ONLINE
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto grid max-w-6xl gap-6 px-5 pb-20 pt-8 lg:grid-cols-[240px_1fr_280px]">
        <aside className="hidden lg:block">
          <nav className="sticky top-20 space-y-1">
            <div className="hud-label mb-3 px-3 text-cyan-100/75">NAVIGATION</div>
            {[
              { label: "热点流", icon: Flame, active: true },
              { label: "我的订阅", icon: Bell, active: false },
              { label: "工作台", icon: ArrowLeft, active: false },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => item.label === "工作台" && router.push("/dashboard")}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                  item.active
                    ? "border border-orange-300/50 bg-orange-300/15 text-orange-50 shadow-[0_0_20px_-8px_rgba(251,146,60,0.85)]"
                    : "border border-transparent text-slate-300 hover:bg-surface hover:text-white"
                }`}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </button>
            ))}

            <div className="mt-8">
              <div className="hud-label mb-3 px-3 text-cyan-100/75">QUICK DOMAINS</div>
              {["AI agents", "AI coding", "Crypto", "Startups"].map((domain) => (
                <button
                  key={domain}
                  type="button"
                  onClick={() => {
                    setTopic(domain);
                    void runResearch("discover");
                  }}
                  disabled={running !== null}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-surface hover:text-white disabled:opacity-50"
                >
                  <Zap className="h-3 w-3 text-cyan-300" />
                  {domain}
                </button>
              ))}
            </div>
          </nav>
        </aside>

        <section className="min-w-0">
          <div className="glass-panel corner-frame rounded-2xl p-5">
            <div className="hud-label mb-3 flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-orange-300" />
              HOTSPOT SEARCH
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Input
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !running) void runResearch("topic");
                }}
                placeholder="研究任何话题、人物、公司…（发现模式可留空）"
                className="h-11 flex-1 rounded-xl border-cyan-200/25 bg-slate-950/60 text-slate-50 shadow-none placeholder:text-slate-400 transition-shadow focus-visible:shadow-[0_0_0_1px_rgba(251,146,60,0.6),0_0_24px_-6px_rgba(251,146,60,0.8)]"
                disabled={running !== null}
              />
              <div className="flex gap-2">
                <Button
                  onClick={() => void runResearch("topic")}
                  disabled={running !== null}
                  className="h-11 rounded-xl border border-cyan-200/30 bg-slate-100 text-slate-950 shadow-[0_0_30px_-12px_rgba(226,232,240,0.7)] hover:bg-white"
                >
                  {running === "topic" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  深度研究
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void runResearch("discover")}
                  disabled={running !== null}
                  className="h-11 rounded-xl border-orange-300/70 bg-orange-300 text-slate-950 shadow-[0_0_34px_-10px_rgba(251,146,60,0.9)] hover:bg-orange-200 hover:text-slate-950"
                >
                  {running === "discover" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  热点检索
                </Button>
              </div>
            </div>
            {running ? (
              <div className="mt-4 flex items-center gap-3 rounded-lg border border-orange-300/40 bg-orange-300/12 px-3 py-2.5 text-xs font-medium text-orange-50">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {running === "discover"
                  ? "正在直连检索 X / Google Trends / Google News / HN，按热度与源优先级排序…"
                  : "Agent 正在调用本地 last30days 深度研究链路，多源聚合与总结中…"}
              </div>
            ) : null}
            {error ? (
              <div className="mt-4 rounded-lg border border-red-300/60 bg-red-500/20 px-3 py-2 text-xs font-semibold text-red-100">
                {error}
              </div>
            ) : null}
          </div>

          <div className="mt-6 space-y-4">
            {feed.length === 0 ? (
              <div className="glass-panel rounded-2xl border-dashed py-20 text-center">
                <Flame className="mx-auto h-8 w-8 text-orange-300" />
                <p className="mt-4 text-sm font-semibold text-white">还没有热点数据</p>
                <p className="mt-1 text-xs text-slate-300">
                  输入话题开始研究，或点击「热点检索」扫描当前最热的话题。
                </p>
              </div>
            ) : (
              feed.map((item) => {
                const primarySource = item.sources[0] ?? "web";
                const meta = sourceMeta(primarySource);
                const Icon = meta.icon;
                return (
                  <article
                    key={item.id}
                    className="glass-panel group rounded-2xl p-5 text-slate-100 transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-surface ${meta.color}`}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="truncate text-xs font-medium text-slate-300">
                          {item.query.topic}
                        </span>
                        {item.sources.slice(0, 3).map((source) => (
                          <span key={source} className="rounded-full border border-cyan-200/20 bg-slate-950/55 px-2 py-0.5 font-mono text-[10px] text-slate-200">
                            {sourceMeta(source).label}
                          </span>
                        ))}
                        <span className="rounded-full border border-orange-300/40 bg-orange-300/15 px-2 py-0.5 font-mono text-[10px] uppercase text-orange-200">
                          {item.query.mode === "discover" ? "直连" : "Agent"}
                        </span>
                        {item.momentum ? (
                          <span className="rounded-full border border-cyan-300/40 bg-cyan-300/10 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-200">
                            {item.momentum === "new-this-week" ? "NEW" : "BUILDING"}
                          </span>
                        ) : null}
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        {formatTime(item.createdAt)}
                      </span>
                    </div>

                    <h2 className="mt-3 text-base font-semibold leading-6 text-foreground">
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-white underline-offset-4 hover:text-orange-200 hover:underline"
                          onClick={(event) => {
                            event.preventDefault();
                            window.open(item.url ?? "", "_blank", "noopener,noreferrer");
                          }}
                        >
                          {item.title}
                        </a>
                      ) : (
                        item.title
                      )}
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-slate-300">{item.summary}</p>
                    {item.whyHot ? (
                      <p className="mt-2 flex items-start gap-1.5 text-xs font-medium leading-5 text-orange-100">
                        <Zap className="mt-0.5 h-3 w-3 shrink-0" />
                        {item.whyHot}
                      </p>
                    ) : null}

                    <div className="mt-4 flex items-center justify-between gap-4 border-t border-border pt-3">
                      <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] text-slate-300">
                        <span className="flex items-center gap-1.5">
                          <Flame className="h-3 w-3 text-orange-400" />
                          {formatCount(item.engagementTotal)}
                        </span>
                        {item.velocityScore ? (
                          <span className="flex items-center gap-1.5">
                            <TrendingUp className="h-3 w-3 text-cyan-300" />
                            {Math.round(item.velocityScore)}
                          </span>
                        ) : null}
                        {item.score ? (
                          <span className="flex items-center gap-1.5">
                            <Sparkles className="h-3 w-3 text-violet-300" />
                            {(item.score * 100).toFixed(0)}%
                          </span>
                        ) : null}
                      </div>
                      {item.velocityScore ? (
                        <div className="hidden h-1 w-28 overflow-hidden rounded-full bg-muted sm:block">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400"
                            style={{ width: `${Math.min(100, (item.velocityScore / maxVelocity) * 100)}%` }}
                          />
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-5">
            <div className="glass-panel rounded-2xl p-4">
              <div className="hud-label mb-3 text-cyan-100/75">PUSH SUBSCRIPTIONS</div>
              <div className="flex gap-2">
                <Input
                  value={newSubscription}
                  onChange={(event) => setNewSubscription(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void addSubscription();
                  }}
                  placeholder="订阅话题"
                  className="h-9 border-cyan-200/25 bg-slate-950/60 text-xs text-slate-50 shadow-none placeholder:text-slate-400"
                />
                <Button size="sm" onClick={() => void addSubscription()} disabled={!newSubscription.trim()} className="h-9 shrink-0">
                  <Bell className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="mt-4 space-y-2">
                {subscriptions.length === 0 ? (
                  <p className="py-4 text-center font-mono text-[11px] text-muted-foreground">暂无订阅</p>
                ) : (
                  subscriptions.map((subscription) => (
                    <div key={subscription.id} className="rounded-lg border border-cyan-200/15 bg-slate-950/50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium">{subscription.topic}</span>
                        <div className="flex shrink-0 gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-cyan-300"
                            title="刷新"
                            disabled={refreshingId !== null}
                            onClick={() => void refreshSubscription(subscription.id)}
                          >
                            {refreshingId === subscription.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3 w-3" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-destructive"
                            title="退订"
                            onClick={() => void removeSubscription(subscription.id)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                      <p className="mt-1 font-mono text-[10px] text-slate-400">
                        {subscription.lastRunAt ? `上次刷新 ${formatTime(subscription.lastRunAt)}` : "未刷新过"}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            {topTopics.length ? (
              <div className="glass-panel rounded-2xl p-4">
                <div className="hud-label mb-3 text-cyan-100/75">TRACKED TOPICS</div>
                <div className="space-y-2">
                  {topTopics.map(([name, count]) => (
                    <div key={name} className="flex items-center justify-between text-xs">
                      <span className="truncate text-slate-300">{name}</span>
                      <span className="font-mono text-[11px] text-cyan-300">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      </main>
    </div>
  );
}
