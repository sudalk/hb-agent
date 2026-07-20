"use client";

import { useEffect, useMemo, useState, type ComponentType } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock3,
  Cpu,
  Gauge,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  LogOut,
  MessageSquareText,
  Plus,
  RefreshCw,
  Save,
  ScrollText,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

type AdminView = "overview" | "operations" | "models" | "access";
type OperationPeriod = "24h" | "7d" | "30d";
type OperationStatusFilter = "all" | "success" | "failed";
type OperationCategoryFilter = "all" | "dream_notes" | "image" | "admin";

interface SessionUser {
  id: string;
  name: string;
  isAdmin?: boolean;
}

interface AllowlistEntry {
  id: string;
  email: string;
  note: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

interface EditableEntry extends AllowlistEntry {
  draftEmail: string;
  draftNote: string;
  draftEnabled: boolean;
  saving?: boolean;
  deleting?: boolean;
}

type ModelSettingKey =
  | "default_chat_model"
  | "default_image_model"
  | "planner_model"
  | "generator_model"
  | "reviewer_model"
  | "vision_model";

interface ModelSettingRow {
  key: ModelSettingKey;
  value: string;
  updatedAt: string;
}

interface EditableModelSetting extends ModelSettingRow {
  draftValue: string;
}

interface OperationLog {
  id: string;
  userId: string | null;
  userEmail: string | null;
  category: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  status: "success" | "failed";
  durationMs: number | null;
  model: string | null;
  intent: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface OperationDashboard {
  summary: {
    total: number;
    succeeded: number;
    failed: number;
    successRate: number;
    avgDurationMs: number;
    activeUsers: number;
    textTurns: number;
    imageTurns: number;
  };
  trend: Array<{ date: string; total: number; failed: number }>;
  stages: Array<{ action: string; total: number; failed: number; avgDurationMs: number }>;
  errors: Array<{ code: string; count: number }>;
  logs: OperationLog[];
}

const EMPTY_OPERATIONS: OperationDashboard = {
  summary: { total: 0, succeeded: 0, failed: 0, successRate: 100, avgDurationMs: 0, activeUsers: 0, textTurns: 0, imageTurns: 0 },
  trend: [],
  stages: [],
  errors: [],
  logs: [],
};

const NAV_ITEMS: Array<{ id: AdminView; label: string; description: string; icon: ComponentType<{ className?: string }> }> = [
  { id: "overview", label: "运行总览", description: "健康度与耗时", icon: LayoutDashboard },
  { id: "operations", label: "操作记录", description: "执行链路与错误", icon: ScrollText },
  { id: "models", label: "模型配置", description: "运行时模型选择", icon: Cpu },
  { id: "access", label: "登录权限", description: "邮箱白名单", icon: ShieldCheck },
];

const MODEL_SETTING_LABELS: Record<ModelSettingKey, { label: string; description: string }> = {
  default_chat_model: { label: "默认聊天模型", description: "普通文本任务和通用回复" },
  default_image_model: { label: "图片模型", description: "支持逗号分隔 fallback，如 gpt-image-2,seedream-5-lite" },
  planner_model: { label: "Planner 模型", description: "分析需求并拆解计划" },
  generator_model: { label: "Generator 模型", description: "生成文本、流程图和图片提示词" },
  reviewer_model: { label: "Reviewer 模型", description: "检查生成结果质量" },
  vision_model: { label: "Vision 模型", description: "梦幻笔记和图片理解" },
};

const ACTION_LABELS: Record<string, string> = {
  "turn.create": "创建笔记轮次",
  "asset.load": "读取手写图片",
  ocr: "OCR 识别",
  interpret: "理解与回应",
  "image.generate": "生成图片",
  "turn.complete": "完成轮次",
  "models.update": "更新模型配置",
  "allowlist.create": "添加白名单",
  "allowlist.update": "更新白名单",
  "allowlist.delete": "删除白名单",
};

const ERROR_LABELS: Record<string, string> = {
  ocr_fallback: "OCR 降级",
  ocr_error: "OCR 失败",
  image_503: "生图服务 503",
  image_rate_limit: "生图限流",
  image_empty: "生图无结果",
  image_generate_failed: "生图失败",
  timeout: "请求超时",
  storage_error: "存储异常",
  vision_error: "视觉模型异常",
  unknown_error: "未知异常",
  unknown: "未分类错误",
};

const PERIOD_OPTIONS = [
  { value: "24h", label: "最近 24 小时" },
  { value: "7d", label: "最近 7 天" },
  { value: "30d", label: "最近 30 天" },
];

function toEditable(entry: AllowlistEntry): EditableEntry {
  return { ...entry, draftEmail: entry.email, draftNote: entry.note ?? "", draftEnabled: entry.enabled };
}

function toEditableModel(setting: ModelSettingRow): EditableModelSetting {
  return { ...setting, draftValue: setting.value };
}

function isModelSettingRow(value: unknown): value is ModelSettingRow {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<ModelSettingRow>;
  return typeof row.key === "string" && typeof row.value === "string" && typeof row.updatedAt === "string";
}

function extractModelSettings(payload: unknown): ModelSettingRow[] {
  const direct = (payload as { settings?: unknown })?.settings;
  const nested = (payload as { data?: { settings?: unknown } })?.data?.settings;
  const settings = Array.isArray(direct) ? direct : Array.isArray(nested) ? nested : null;
  if (!settings || !settings.every(isModelSettingRow)) {
    throw new Error("模型配置响应格式异常");
  }
  return settings;
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(value: number | null | undefined): string {
  if (value === null || value === undefined) return "-";
  if (value < 1000) return `${value} ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)} s`;
  return `${Math.floor(value / 60_000)}m ${Math.round((value % 60_000) / 1000)}s`;
}

function shortId(value: string | null): string {
  if (!value) return "-";
  return value.length > 12 ? `${value.slice(0, 8)}...` : value;
}

function categoryLabel(category: string): string {
  if (category === "dream_notes") return "梦幻笔记";
  if (category === "image") return "图片生成";
  if (category === "admin") return "系统管理";
  return category;
}

function AdminSkeleton() {
  return (
    <div className="flex min-h-screen bg-[oklch(0.965_0.006_235)]">
      <div className="hidden w-60 border-r border-[oklch(0.88_0.009_235)] bg-[oklch(0.94_0.008_235)] md:block" />
      <div className="flex-1 p-8">
        <div className="h-7 w-48 animate-pulse rounded bg-[oklch(0.88_0.008_235)]" />
        <div className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[oklch(0.87_0.009_235)] bg-[oklch(0.87_0.009_235)] lg:grid-cols-5">
          {[0, 1, 2, 3, 4].map((item) => <div key={item} className="h-24 animate-pulse bg-[oklch(0.97_0.005_235)]" />)}
        </div>
        <div className="mt-8 h-72 animate-pulse rounded-md bg-[oklch(0.91_0.007_235)]" />
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: "success" | "failed" }) {
  return status === "success" ? (
    <Badge variant="success" className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-700">
      <CheckCircle2 className="h-3 w-3" />成功
    </Badge>
  ) : (
    <Badge variant="destructive" className="gap-1 border-red-200 bg-red-50 text-red-700">
      <XCircle className="h-3 w-3" />失败
    </Badge>
  );
}

function TrendChart({ data }: { data: OperationDashboard["trend"] }) {
  const max = Math.max(1, ...data.map((item) => item.total));
  if (!data.length) {
    return <div className="flex h-44 items-center justify-center text-xs text-slate-500">暂无趋势数据</div>;
  }
  return (
    <div className="flex h-44 items-end gap-2" aria-label="请求趋势图">
      {data.map((item) => {
        const height = Math.max(8, Math.round((item.total / max) * 132));
        const failedHeight = item.total ? Math.round((item.failed / item.total) * height) : 0;
        return (
          <div key={item.date} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-2">
            <div className="relative w-full max-w-10 overflow-hidden rounded-sm bg-[oklch(0.73_0.055_210)]" style={{ height }} title={`${item.total} 次，失败 ${item.failed} 次`}>
              {failedHeight > 0 && <div className="absolute inset-x-0 bottom-0 bg-[oklch(0.64_0.17_28)]" style={{ height: failedHeight }} />}
            </div>
            <span className="truncate text-[10px] text-slate-500">{item.date.slice(5)}</span>
          </div>
        );
      })}
    </div>
  );
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: ComponentType<{ className?: string }> }) {
  return (
    <div className="min-w-0 bg-[oklch(0.978_0.004_235)] px-4 py-4">
      <div className="flex items-center gap-2 text-xs text-slate-500"><Icon className="h-3.5 w-3.5" />{label}</div>
      <div className="mt-2 text-2xl font-semibold text-slate-950">{value}</div>
      <div className="mt-1 truncate text-[11px] text-slate-500">{detail}</div>
    </div>
  );
}

export default function AdminPage() {
  const router = useRouter();
  const [view, setView] = useState<AdminView>("overview");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [entries, setEntries] = useState<EditableEntry[]>([]);
  const [modelSettings, setModelSettings] = useState<EditableModelSetting[]>([]);
  const [operations, setOperations] = useState<OperationDashboard>(EMPTY_OPERATIONS);
  const [period, setPeriod] = useState<OperationPeriod>("24h");
  const [statusFilter, setStatusFilter] = useState<OperationStatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<OperationCategoryFilter>("all");
  const [loading, setLoading] = useState(true);
  const [operationsLoading, setOperationsLoading] = useState(false);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelSaving, setModelSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newNote, setNewNote] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const enabledCount = useMemo(() => entries.filter((entry) => entry.enabled).length, [entries]);
  const currentNav = NAV_ITEMS.find((item) => item.id === view) ?? NAV_ITEMS[0];

  const handleAuthResponse = (status: number): boolean => {
    if (status === 401) {
      router.push("/login");
      return true;
    }
    if (status === 403) {
      router.push("/dashboard");
      return true;
    }
    return false;
  };

  const loadOperations = async (filters?: { period?: OperationPeriod; status?: OperationStatusFilter; category?: OperationCategoryFilter }) => {
    setOperationsLoading(true);
    setError("");
    try {
      const nextPeriod = filters?.period ?? period;
      const nextStatus = filters?.status ?? statusFilter;
      const nextCategory = filters?.category ?? categoryFilter;
      const params = new URLSearchParams({ period: nextPeriod, limit: "100" });
      if (nextStatus !== "all") params.set("status", nextStatus);
      if (nextCategory !== "all") params.set("category", nextCategory);
      const resp = await fetch(`/api/admin/operations?${params}`, { cache: "no-store" });
      if (handleAuthResponse(resp.status)) return;
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "操作记录加载失败");
      setOperations(result.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作记录加载失败");
    } finally {
      setOperationsLoading(false);
    }
  };

  const loadEntries = async () => {
    setEntriesLoading(true);
    setError("");
    try {
      const resp = await fetch("/api/admin/allowlist", { cache: "no-store" });
      if (handleAuthResponse(resp.status)) return;
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "白名单加载失败");
      setEntries(result.data.entries.map(toEditable));
    } catch (err) {
      setError(err instanceof Error ? err.message : "白名单加载失败");
    } finally {
      setEntriesLoading(false);
    }
  };

  const loadModelSettings = async () => {
    setModelsLoading(true);
    setError("");
    try {
      const resp = await fetch("/api/admin/model-settings", { cache: "no-store" });
      if (handleAuthResponse(resp.status)) return;
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "模型配置加载失败");
      setModelSettings(extractModelSettings(result.data).map(toEditableModel));
    } catch (err) {
      setError(err instanceof Error ? err.message : "模型配置加载失败");
    } finally {
      setModelsLoading(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const resp = await fetch("/api/auth/me");
        const result = await resp.json();
        if (!result.ok || !result.data) {
          router.push("/login");
          return;
        }
        if (!result.data.isAdmin) {
          router.push("/dashboard");
          return;
        }
        setUser(result.data);
        await Promise.all([loadOperations(), loadEntries(), loadModelSettings()]);
      } finally {
        setLoading(false);
      }
    })();
    // Initial filters are intentionally captured once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const refreshCurrent = () => {
    if (view === "overview" || view === "operations") void loadOperations();
    if (view === "models") void loadModelSettings();
    if (view === "access") void loadEntries();
  };

  const patchEntry = (id: string, patch: Partial<EditableEntry>) => {
    setEntries((prev) => prev.map((entry) => entry.id === id ? { ...entry, ...patch } : entry));
  };

  const patchModelSetting = (key: ModelSettingKey, draftValue: string) => {
    setModelSettings((prev) => prev.map((setting) => setting.key === key ? { ...setting, draftValue } : setting));
  };

  const handleCreate = async () => {
    if (!newEmail.trim()) return;
    setCreating(true);
    setError("");
    setMessage("");
    try {
      const resp = await fetch("/api/admin/allowlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newEmail.trim(), note: newNote.trim() || null, enabled: true }),
      });
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "新增失败");
      setEntries((prev) => [toEditable(result.data), ...prev]);
      setNewEmail("");
      setNewNote("");
      setMessage("已加入登录白名单");
    } catch (err) {
      setError(err instanceof Error ? err.message : "新增失败");
    } finally {
      setCreating(false);
    }
  };

  const handleSaveModels = async () => {
    setModelSaving(true);
    setError("");
    setMessage("");
    try {
      const payload = Object.fromEntries(modelSettings.map((setting) => [setting.key, setting.draftValue.trim()]));
      const resp = await fetch("/api/admin/model-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "模型配置保存失败");
      setModelSettings(extractModelSettings(result.data).map(toEditableModel));
      setMessage("模型配置已保存，新任务会使用最新设置");
    } catch (err) {
      setError(err instanceof Error ? err.message : "模型配置保存失败");
    } finally {
      setModelSaving(false);
    }
  };

  const handleSaveEntry = async (entry: EditableEntry) => {
    patchEntry(entry.id, { saving: true });
    setError("");
    setMessage("");
    try {
      const resp = await fetch(`/api/admin/allowlist/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: entry.draftEmail.trim(), note: entry.draftNote.trim() || null, enabled: entry.draftEnabled }),
      });
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "保存失败");
      patchEntry(entry.id, { ...toEditable(result.data), saving: false });
      setMessage("登录权限已更新");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      patchEntry(entry.id, { saving: false });
    }
  };

  const handleDeleteEntry = async (entry: EditableEntry) => {
    if (!confirm(`删除白名单邮箱 ${entry.email}？`)) return;
    patchEntry(entry.id, { deleting: true });
    setError("");
    setMessage("");
    try {
      const resp = await fetch(`/api/admin/allowlist/${entry.id}`, { method: "DELETE" });
      const result = await resp.json();
      if (!result.ok) throw new Error(result?.error?.message ?? "删除失败");
      setEntries((prev) => prev.filter((item) => item.id !== entry.id));
      setMessage("白名单记录已删除");
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      patchEntry(entry.id, { deleting: false });
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  };

  if (loading) return <AdminSkeleton />;

  const renderOverview = () => (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">梦幻笔记与图片服务</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-950">运行总览</h2>
        </div>
        <Select value={period} onValueChange={(value) => { setPeriod(value as OperationPeriod); void loadOperations({ period: value as OperationPeriod }); }} options={PERIOD_OPTIONS} className="w-40" />
      </div>

      <section className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[oklch(0.86_0.01_235)] bg-[oklch(0.86_0.01_235)] lg:grid-cols-5">
        <Metric label="成功率" value={`${operations.summary.successRate}%`} detail={`${operations.summary.failed} 次失败`} icon={Gauge} />
        <Metric label="平均耗时" value={formatDuration(operations.summary.avgDurationMs)} detail={`${operations.summary.total} 条阶段记录`} icon={Clock3} />
        <Metric label="活跃用户" value={String(operations.summary.activeUsers)} detail={PERIOD_OPTIONS.find((item) => item.value === period)?.label ?? "当前时段"} icon={Users} />
        <Metric label="文字回应" value={String(operations.summary.textTurns)} detail="已完成轮次" icon={MessageSquareText} />
        <Metric label="生图回应" value={String(operations.summary.imageTurns)} detail="已完成轮次" icon={ImageIcon} />
      </section>

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
        <section>
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">请求趋势</h3>
              <p className="mt-1 text-xs text-slate-500">蓝色为全部记录，红色为失败</p>
            </div>
            <BarChart3 className="h-4 w-4 text-slate-400" />
          </div>
          <div className="pt-5"><TrendChart data={operations.trend} /></div>
        </section>

        <section>
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">失败原因</h3>
              <p className="mt-1 text-xs text-slate-500">优先处理高频异常</p>
            </div>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <div className="divide-y divide-slate-200">
            {operations.errors.length ? operations.errors.map((item) => (
              <div key={item.code} className="flex items-center justify-between py-3 text-sm">
                <span className="text-slate-700">{ERROR_LABELS[item.code] ?? item.code}</span>
                <span className="font-mono text-xs text-slate-500">{item.count}</span>
              </div>
            )) : <div className="py-10 text-center text-xs text-slate-500">当前时段没有失败记录</div>}
          </div>
        </section>
      </div>

      <section className="mt-9">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">阶段耗时</h3>
            <p className="mt-1 text-xs text-slate-500">快速定位 OCR、模型和生图瓶颈</p>
          </div>
          <Activity className="h-4 w-4 text-slate-400" />
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[620px]">
            <div className="grid grid-cols-[1fr_100px_100px_140px] px-3 py-2 text-[11px] font-medium text-slate-500">
              <span>阶段</span><span>次数</span><span>失败</span><span className="text-right">平均耗时</span>
            </div>
            <div className="divide-y divide-slate-200 border-y border-slate-200">
              {operations.stages.map((stage) => (
                <div key={stage.action} className="grid grid-cols-[1fr_100px_100px_140px] items-center px-3 py-3 text-sm">
                  <span className="font-medium text-slate-800">{ACTION_LABELS[stage.action] ?? stage.action}</span>
                  <span className="text-slate-500">{stage.total}</span>
                  <span className={stage.failed ? "text-red-600" : "text-slate-500"}>{stage.failed}</span>
                  <span className="text-right font-mono text-xs text-slate-600">{formatDuration(stage.avgDurationMs)}</span>
                </div>
              ))}
              {!operations.stages.length && <div className="py-10 text-center text-xs text-slate-500">还没有阶段数据</div>}
            </div>
          </div>
        </div>
      </section>
    </div>
  );

  const renderOperations = () => (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">不记录原始手写内容</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-950">操作记录</h2>
        </div>
        <div className="grid w-full gap-2 sm:w-auto sm:grid-cols-3">
          <Select value={period} onValueChange={(value) => setPeriod(value as OperationPeriod)} options={PERIOD_OPTIONS} className="sm:w-40" />
          <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as OperationStatusFilter)} options={[{ value: "all", label: "全部状态" }, { value: "success", label: "成功" }, { value: "failed", label: "失败" }]} className="sm:w-32" />
          <Select value={categoryFilter} onValueChange={(value) => setCategoryFilter(value as OperationCategoryFilter)} options={[{ value: "all", label: "全部类别" }, { value: "dream_notes", label: "梦幻笔记" }, { value: "image", label: "图片生成" }, { value: "admin", label: "系统管理" }]} className="sm:w-36" />
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="outline" size="sm" onClick={() => void loadOperations()} disabled={operationsLoading} className="border-slate-200 bg-[oklch(0.975_0.004_235)]">
          <RefreshCw className={`h-3.5 w-3.5 ${operationsLoading ? "animate-spin" : ""}`} />应用筛选
        </Button>
      </div>
      <section className="mt-5 overflow-hidden rounded-md border border-slate-200 bg-[oklch(0.978_0.004_235)]">
        <div className="overflow-x-auto">
          <div className="min-w-[980px]">
            <div className="grid grid-cols-[130px_130px_1fr_110px_100px_140px_150px] border-b border-slate-200 bg-[oklch(0.945_0.007_235)] px-4 py-2.5 text-[11px] font-medium text-slate-500">
              <span>时间</span><span>类别</span><span>操作</span><span>状态</span><span>耗时</span><span>用户</span><span>资源</span>
            </div>
            <div className="divide-y divide-slate-200">
              {operations.logs.map((log) => (
                <div key={log.id} className="grid grid-cols-[130px_130px_1fr_110px_100px_140px_150px] items-center px-4 py-3 text-xs hover:bg-[oklch(0.96_0.005_235)]">
                  <span className="text-slate-500">{formatTime(log.createdAt)}</span>
                  <span className="text-slate-600">{categoryLabel(log.category)}</span>
                  <div className="min-w-0 pr-3">
                    <div className="truncate font-medium text-slate-800">{ACTION_LABELS[log.action] ?? log.action}</div>
                    <div className="mt-1 truncate text-[10px] text-slate-500">{log.model || log.errorMessage || (log.intent ? `意图 ${log.intent}` : "-")}</div>
                  </div>
                  <span><StatusBadge status={log.status} /></span>
                  <span className="font-mono text-slate-600">{formatDuration(log.durationMs)}</span>
                  <span className="truncate text-slate-500" title={log.userEmail ?? "系统"}>{log.userEmail ?? "系统"}</span>
                  <span className="font-mono text-[10px] text-slate-500" title={log.resourceId ?? ""}>{shortId(log.resourceId)}</span>
                </div>
              ))}
              {!operations.logs.length && <div className="py-16 text-center text-sm text-slate-500">当前筛选条件下没有操作记录</div>}
            </div>
          </div>
        </div>
      </section>
    </div>
  );

  const renderModels = () => (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">新任务会读取最新配置</p>
          <h2 className="mt-1 text-2xl font-semibold text-slate-950">模型配置</h2>
        </div>
        <Button onClick={handleSaveModels} disabled={modelSaving || modelSettings.some((setting) => !setting.draftValue.trim())} className="bg-slate-950 text-[oklch(0.98_0.003_235)] hover:bg-slate-800">
          {modelSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}保存模型
        </Button>
      </div>
      <section className="mt-6 overflow-hidden rounded-md border border-slate-200 bg-[oklch(0.978_0.004_235)]">
        <div className="grid grid-cols-[minmax(180px,0.65fr)_minmax(280px,1fr)_150px] border-b border-slate-200 bg-[oklch(0.945_0.007_235)] px-4 py-2.5 text-[11px] font-medium text-slate-500 max-md:hidden">
          <span>用途</span><span>模型标识</span><span>更新时间</span>
        </div>
        <div className="divide-y divide-slate-200">
          {modelSettings.map((setting) => {
            const meta = MODEL_SETTING_LABELS[setting.key];
            return (
              <label key={setting.key} className="grid grid-cols-[minmax(180px,0.65fr)_minmax(280px,1fr)_150px] items-center gap-4 px-4 py-4 max-md:grid-cols-1 max-md:gap-2">
                <span>
                  <span className="block text-sm font-medium text-slate-800">{meta.label}</span>
                  <span className="mt-1 block text-xs text-slate-500">{meta.description}</span>
                </span>
                <Input value={setting.draftValue} onChange={(event) => patchModelSetting(setting.key, event.target.value)} className="h-9 border-slate-200 bg-[oklch(0.95_0.006_235)] font-mono text-xs shadow-none focus-visible:ring-slate-400" />
                <span className="text-xs text-slate-500">{setting.updatedAt ? formatTime(setting.updatedAt) : "使用默认值"}</span>
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );

  const renderAccess = () => (
    <div>
      <div>
        <p className="text-xs text-slate-500">启用 {enabledCount}，共 {entries.length} 条</p>
        <h2 className="mt-1 text-2xl font-semibold text-slate-950">登录权限</h2>
      </div>
      <section className="mt-6 border-y border-slate-200 py-5">
        <div className="grid gap-2 md:grid-cols-[minmax(220px,1fr)_minmax(220px,1fr)_auto]">
          <Input type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} placeholder="name@example.com" className="border-slate-200 bg-[oklch(0.95_0.006_235)] shadow-none focus-visible:ring-slate-400" />
          <Input value={newNote} onChange={(event) => setNewNote(event.target.value)} placeholder="备注，可选" className="border-slate-200 bg-[oklch(0.95_0.006_235)] shadow-none focus-visible:ring-slate-400" />
          <Button onClick={handleCreate} disabled={creating || !newEmail.trim()} className="bg-slate-950 text-[oklch(0.98_0.003_235)] hover:bg-slate-800">
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}添加邮箱
          </Button>
        </div>
      </section>
      <section className="mt-5 overflow-hidden rounded-md border border-slate-200 bg-[oklch(0.978_0.004_235)]">
        <div className="grid grid-cols-[minmax(220px,1fr)_minmax(180px,0.8fr)_100px_140px_92px] border-b border-slate-200 bg-[oklch(0.945_0.007_235)] px-4 py-2.5 text-[11px] font-medium text-slate-500 max-lg:hidden">
          <span>邮箱</span><span>备注</span><span>状态</span><span>更新时间</span><span className="text-right">操作</span>
        </div>
        <div className="divide-y divide-slate-200">
          {entries.map((entry) => (
            <div key={entry.id} className="grid grid-cols-[minmax(220px,1fr)_minmax(180px,0.8fr)_100px_140px_92px] items-center gap-3 px-4 py-3 max-lg:grid-cols-1">
              <Input type="email" value={entry.draftEmail} onChange={(event) => patchEntry(entry.id, { draftEmail: event.target.value })} className="h-9 border-slate-200 bg-[oklch(0.95_0.006_235)] shadow-none focus-visible:ring-slate-400" />
              <Input value={entry.draftNote} onChange={(event) => patchEntry(entry.id, { draftNote: event.target.value })} placeholder="备注" className="h-9 border-slate-200 bg-[oklch(0.95_0.006_235)] shadow-none focus-visible:ring-slate-400" />
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={entry.draftEnabled} onChange={(event) => patchEntry(entry.id, { draftEnabled: event.target.checked })} className="h-4 w-4 rounded border-slate-300 text-slate-950" />
                {entry.draftEnabled ? "启用" : "停用"}
              </label>
              <span className="text-xs text-slate-500">{formatTime(entry.updatedAt)}</span>
              <div className="flex justify-end gap-1 max-lg:justify-start">
                <Button variant="ghost" size="icon" onClick={() => void handleSaveEntry(entry)} disabled={entry.saving || entry.deleting || !entry.draftEmail.trim()} title="保存" className="h-8 w-8 text-slate-500 hover:text-slate-950">
                  {entry.saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                </Button>
                <Button variant="ghost" size="icon" onClick={() => void handleDeleteEntry(entry)} disabled={entry.saving || entry.deleting} title="删除" className="h-8 w-8 text-slate-400 hover:text-red-600">
                  {entry.deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          ))}
          {!entries.length && <div className="py-16 text-center text-sm text-slate-500">还没有白名单记录</div>}
        </div>
      </section>
    </div>
  );

  return (
    <div className="min-h-screen bg-[oklch(0.965_0.006_235)] text-slate-950">
      <div className="mx-auto flex min-h-screen max-w-[1600px]">
        <aside className="hidden w-60 shrink-0 flex-col border-r border-[oklch(0.87_0.01_235)] bg-[oklch(0.94_0.008_235)] md:flex">
          <div className="flex h-16 items-center gap-3 border-b border-[oklch(0.87_0.01_235)] px-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-slate-950 text-[oklch(0.98_0.003_235)]"><Activity className="h-4 w-4" /></div>
            <div><div className="text-sm font-semibold">系统管理</div><div className="text-[11px] text-slate-500">运行与权限</div></div>
          </div>
          <nav className="flex-1 space-y-1 p-3" aria-label="管理页面导航">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button key={item.id} type="button" onClick={() => setView(item.id)} className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors ${active ? "bg-[oklch(0.985_0.003_235)] text-slate-950 shadow-sm" : "text-slate-600 hover:bg-[oklch(0.96_0.006_235)] hover:text-slate-950"}`}>
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="min-w-0"><span className="block text-sm font-medium">{item.label}</span><span className="block truncate text-[10px] text-slate-500">{item.description}</span></span>
                </button>
              );
            })}
          </nav>
          <div className="border-t border-[oklch(0.87_0.01_235)] p-3">
            <div className="truncate px-2 text-xs font-medium text-slate-700">{user?.name}</div>
            <div className="mt-2 grid grid-cols-2 gap-1">
              <Button variant="ghost" size="sm" onClick={() => router.push("/dashboard")} className="justify-start text-slate-600"><ArrowLeft className="h-3.5 w-3.5" />工作台</Button>
              <Button variant="ghost" size="sm" onClick={handleLogout} className="justify-start text-slate-600"><LogOut className="h-3.5 w-3.5" />退出</Button>
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-[oklch(0.87_0.01_235)] bg-[oklch(0.965_0.006_235_/_0.96)] px-4 md:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <Button variant="ghost" size="icon" onClick={() => router.push("/dashboard")} className="h-8 w-8 md:hidden" title="返回工作台"><ArrowLeft className="h-4 w-4" /></Button>
              <div className="min-w-0"><div className="truncate text-sm font-semibold">{currentNav.label}</div><div className="truncate text-[11px] text-slate-500">{currentNav.description}</div></div>
            </div>
            <Button variant="outline" size="sm" onClick={refreshCurrent} disabled={operationsLoading || entriesLoading || modelsLoading} className="border-slate-200 bg-[oklch(0.98_0.003_235)]">
              <RefreshCw className={`h-3.5 w-3.5 ${(operationsLoading || entriesLoading || modelsLoading) ? "animate-spin" : ""}`} />刷新
            </Button>
          </header>

          <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 px-3 py-2 md:hidden" aria-label="移动端管理导航">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return <button key={item.id} type="button" onClick={() => setView(item.id)} className={`flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium ${view === item.id ? "bg-slate-950 text-[oklch(0.98_0.003_235)]" : "text-slate-600"}`}><Icon className="h-3.5 w-3.5" />{item.label}</button>;
            })}
          </nav>

          <main className="px-4 py-6 md:px-7 md:py-8">
            {(message || error) && (
              <div className={`mb-5 flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm ${error ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                <span className="flex items-center gap-2">{error ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}{error || message}</span>
                <button type="button" onClick={() => { setMessage(""); setError(""); }} className="text-xs opacity-70 hover:opacity-100">关闭</button>
              </div>
            )}
            {view === "overview" && renderOverview()}
            {view === "operations" && renderOperations()}
            {view === "models" && renderModels()}
            {view === "access" && renderAccess()}
          </main>
        </div>
      </div>
    </div>
  );
}
