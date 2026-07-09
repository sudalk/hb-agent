"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Cpu, Loader2, LogOut, Plus, RefreshCw, Save, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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

const MODEL_SETTING_LABELS: Record<ModelSettingKey, { label: string; description: string }> = {
  default_chat_model: {
    label: "默认聊天模型",
    description: "没有指定 Agent 模型时使用",
  },
  default_image_model: {
    label: "图片模型",
    description: "文生图、图生图默认使用",
  },
  planner_model: {
    label: "Planner 模型",
    description: "分析需求、拆解计划",
  },
  generator_model: {
    label: "Generator 模型",
    description: "生成文本、流程图、图片 prompt",
  },
  reviewer_model: {
    label: "Reviewer 模型",
    description: "检查生成结果质量",
  },
  vision_model: {
    label: "Vision 模型",
    description: "图片批注理解和编辑 prompt",
  },
};

function toEditable(entry: AllowlistEntry): EditableEntry {
  return {
    ...entry,
    draftEmail: entry.email,
    draftNote: entry.note ?? "",
    draftEnabled: entry.enabled,
  };
}

function toEditableModel(setting: ModelSettingRow): EditableModelSetting {
  return { ...setting, draftValue: setting.value };
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdminAllowlistPage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [entries, setEntries] = useState<EditableEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modelRefreshing, setModelRefreshing] = useState(false);
  const [modelSaving, setModelSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newNote, setNewNote] = useState("");
  const [modelSettings, setModelSettings] = useState<EditableModelSetting[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const enabledCount = useMemo(() => entries.filter((entry) => entry.enabled).length, [entries]);

  const loadEntries = async (quiet = false) => {
    if (quiet) setRefreshing(true);
    setError("");
    try {
      const resp = await fetch("/api/admin/allowlist");
      const result = await resp.json();
      if (resp.status === 401) {
        router.push("/login");
        return;
      }
      if (resp.status === 403) {
        router.push("/dashboard");
        return;
      }
      if (!result.ok) {
        setError(result?.error?.message ?? "白名单加载失败");
        return;
      }
      setEntries(result.data.entries.map(toEditable));
    } finally {
      setRefreshing(false);
    }
  };

  const loadModelSettings = async (quiet = false) => {
    if (quiet) setModelRefreshing(true);
    setError("");
    try {
      const resp = await fetch("/api/admin/model-settings");
      const result = await resp.json();
      if (resp.status === 401) {
        router.push("/login");
        return;
      }
      if (resp.status === 403) {
        router.push("/dashboard");
        return;
      }
      if (!result.ok) {
        setError(result?.error?.message ?? "模型配置加载失败");
        return;
      }
      setModelSettings(result.data.settings.map(toEditableModel));
    } finally {
      setModelRefreshing(false);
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
        await Promise.all([loadModelSettings(), loadEntries()]);
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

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
      if (!result.ok) {
        setError(result?.error?.message ?? "新增失败");
        return;
      }
      setEntries((prev) => [toEditable(result.data), ...prev]);
      setNewEmail("");
      setNewNote("");
      setMessage("已加入白名单");
    } finally {
      setCreating(false);
    }
  };

  const patchEntry = (id: string, patch: Partial<EditableEntry>) => {
    setEntries((prev) => prev.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  };

  const patchModelSetting = (key: ModelSettingKey, draftValue: string) => {
    setModelSettings((prev) => prev.map((setting) => (setting.key === key ? { ...setting, draftValue } : setting)));
  };

  const handleSaveModels = async () => {
    setModelSaving(true);
    setError("");
    setMessage("");
    try {
      const payload = Object.fromEntries(
        modelSettings.map((setting) => [setting.key, setting.draftValue.trim()]),
      );
      const resp = await fetch("/api/admin/model-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await resp.json();
      if (!result.ok) {
        setError(result?.error?.message ?? "模型配置保存失败");
        return;
      }
      await loadModelSettings(true);
      setMessage("已保存模型配置，新任务会使用新的模型");
    } finally {
      setModelSaving(false);
    }
  };

  const handleSave = async (entry: EditableEntry) => {
    patchEntry(entry.id, { saving: true });
    setError("");
    setMessage("");
    try {
      const resp = await fetch(`/api/admin/allowlist/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: entry.draftEmail.trim(),
          note: entry.draftNote.trim() || null,
          enabled: entry.draftEnabled,
        }),
      });
      const result = await resp.json();
      if (!result.ok) {
        setError(result?.error?.message ?? "保存失败");
        return;
      }
      patchEntry(entry.id, { ...toEditable(result.data), saving: false });
      setMessage("已保存白名单配置");
    } finally {
      patchEntry(entry.id, { saving: false });
    }
  };

  const handleDelete = async (entry: EditableEntry) => {
    if (!confirm(`删除白名单邮箱 ${entry.email}？`)) return;
    patchEntry(entry.id, { deleting: true });
    setError("");
    setMessage("");
    try {
      const resp = await fetch(`/api/admin/allowlist/${entry.id}`, { method: "DELETE" });
      const result = await resp.json();
      if (!result.ok) {
        setError(result?.error?.message ?? "删除失败");
        return;
      }
      setEntries((prev) => prev.filter((item) => item.id !== entry.id));
      setMessage("已删除白名单记录");
    } finally {
      patchEntry(entry.id, { deleting: false });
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
        正在加载白名单
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      <header className="border-b border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={() => router.push("/dashboard")}
              title="返回工作台"
              className="border-slate-200 bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-700">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-normal">系统管理</h1>
              <p className="text-xs text-slate-500">配置模型和邮箱登录权限</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <div className="text-xs font-medium text-slate-700">{user?.name}</div>
              <div className="text-[11px] text-slate-500">管理员</div>
            </div>
            <Button variant="outline" size="sm" onClick={handleLogout} className="border-slate-200 bg-slate-50">
              <LogOut className="h-3.5 w-3.5" />
              退出
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-7">
        <section className="border-b border-slate-200 pb-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Cpu className="h-3.5 w-3.5" />
                <span>当前默认聊天模型 {modelSettings.find((setting) => setting.key === "default_chat_model")?.value ?? "加载中"}</span>
              </div>
              <h2 className="mt-3 text-xl font-semibold tracking-normal text-slate-950">模型配置</h2>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => loadModelSettings(true)}
                disabled={modelRefreshing || modelSaving}
                className="border-slate-200 bg-slate-50"
              >
                <RefreshCw className={`h-4 w-4 ${modelRefreshing ? "animate-spin" : ""}`} />
                刷新
              </Button>
              <Button
                onClick={handleSaveModels}
                disabled={modelSaving || modelSettings.some((setting) => !setting.draftValue.trim())}
                className="bg-slate-950 text-slate-50 hover:bg-slate-800"
              >
                {modelSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                保存模型
              </Button>
            </div>
          </div>

          <div className="mt-5 grid gap-3 lg:grid-cols-3">
            {modelSettings.map((setting) => {
              const meta = MODEL_SETTING_LABELS[setting.key];
              return (
                <label
                  key={setting.key}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-4"
                >
                  <span className="text-sm font-medium text-slate-900">{meta.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-500">{meta.description}</span>
                  <Input
                    value={setting.draftValue}
                    onChange={(e) => patchModelSetting(setting.key, e.target.value)}
                    className="mt-3 h-9 border-slate-200 bg-slate-100 font-mono text-xs shadow-none focus-visible:ring-slate-400"
                  />
                </label>
              );
            })}
          </div>
        </section>

        <section className="mt-7 grid gap-4 border-b border-slate-200 pb-6 lg:grid-cols-[1fr_560px] lg:items-end">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>总计 {entries.length}</span>
              <span className="h-1 w-1 rounded-full bg-slate-300" />
              <span>启用 {enabledCount}</span>
            </div>
            <h2 className="mt-3 text-xl font-semibold tracking-normal text-slate-950">邮箱登录白名单</h2>
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <Input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate();
              }}
              placeholder="name@example.com"
              className="border-slate-200 bg-slate-100 shadow-none focus-visible:ring-slate-400"
            />
            <Input
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate();
              }}
              placeholder="备注，可选"
              className="border-slate-200 bg-slate-100 shadow-none focus-visible:ring-slate-400"
            />
            <Button
              onClick={handleCreate}
              disabled={creating || !newEmail.trim()}
              className="shrink-0 bg-slate-950 text-slate-50 hover:bg-slate-800"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              添加
            </Button>
          </div>
        </section>

        {(message || error) && (
          <div
            className={`mt-5 rounded-md border px-3 py-2 text-sm ${
              error ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            {error || message}
          </div>
        )}

        <section className="mt-6 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
          <div className="grid grid-cols-[minmax(220px,1fr)_minmax(180px,280px)_96px_140px_120px] border-b border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-medium text-slate-500 max-lg:hidden">
            <div>邮箱</div>
            <div>备注</div>
            <div>状态</div>
            <div>更新时间</div>
            <div className="text-right">
              <button
                type="button"
                onClick={() => loadEntries(true)}
                disabled={refreshing}
                className="inline-flex items-center gap-1 hover:text-slate-950 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                刷新
              </button>
            </div>
          </div>

          {entries.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-slate-100 text-slate-500">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <p className="mt-4 text-sm font-medium text-slate-800">还没有白名单记录</p>
              <p className="mt-1 text-xs text-slate-500">添加邮箱后，对方即可使用验证码登录。</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="grid grid-cols-[minmax(220px,1fr)_minmax(180px,280px)_96px_140px_120px] items-center gap-3 px-4 py-3 text-sm max-lg:grid-cols-1"
                >
                  <Input
                    type="email"
                    value={entry.draftEmail}
                    onChange={(e) => patchEntry(entry.id, { draftEmail: e.target.value })}
                    className="h-9 border-slate-200 bg-slate-100 shadow-none focus-visible:ring-slate-400"
                  />
                  <Input
                    value={entry.draftNote}
                    onChange={(e) => patchEntry(entry.id, { draftNote: e.target.value })}
                    placeholder="备注"
                    className="h-9 border-slate-200 bg-slate-100 shadow-none focus-visible:ring-slate-400"
                  />
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                    <input
                      type="checkbox"
                      checked={entry.draftEnabled}
                      onChange={(e) => patchEntry(entry.id, { draftEnabled: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-slate-950"
                    />
                    <Badge
                      variant={entry.draftEnabled ? "success" : "secondary"}
                      className={entry.draftEnabled ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}
                    >
                      {entry.draftEnabled ? "启用" : "停用"}
                    </Badge>
                  </label>
                  <div className="text-xs text-slate-500 max-lg:hidden">{formatTime(entry.updatedAt)}</div>
                  <div className="flex justify-end gap-1 max-lg:justify-start">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleSave(entry)}
                      disabled={entry.saving || entry.deleting || !entry.draftEmail.trim()}
                      title="保存"
                      className="h-8 w-8 text-slate-500 hover:text-slate-950"
                    >
                      {entry.saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(entry)}
                      disabled={entry.saving || entry.deleting}
                      title="删除"
                      className="h-8 w-8 text-slate-400 hover:text-red-600"
                    >
                      {entry.deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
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
