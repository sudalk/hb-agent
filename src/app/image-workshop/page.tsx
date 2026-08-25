"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Copy, Download, FileArchive, Film, ImagePlus, Images, Loader2, Mic, RefreshCw, Trash2, WandSparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { SEEDREAM_MODELS, defaultModelForMode, getSeedreamModel, modeLabel } from "@/lib/image-workshop/models";
import type { ImageWorkshopJob, ImageWorkshopMode, SeedreamModelId } from "@/lib/image-workshop/types";

type WorkshopTab = "images" | "story";
type ImageMode = Exclude<ImageWorkshopMode, "handdraw_story">;

const IMAGE_MODES: Array<{ value: ImageMode; label: string; hint: string }> = [
  { value: "text_to_image", label: "文生图", hint: "从文字开始" },
  { value: "image_edit", label: "图片编辑", hint: "一张参考图" },
  { value: "image_fusion", label: "多图融合", hint: "两张以上参考图" },
  { value: "image_series", label: "组图生成", hint: "连贯多张输出" },
];

const STORY_IMAGE_MODELS = [
  { value: "gpt-image-2", label: "GPT Image 2" },
  { value: "gpt-image-1", label: "GPT Image 1" },
  { value: "seedream-5-lite", label: "Seedream 5.0 Lite" },
  { value: "seedream-4.5", label: "Seedream 4.5" },
  { value: "seedream-4.0", label: "Seedream 4.0" },
];

const STORY_SIZES: Record<string, Array<{ value: string; label: string }>> = {
  "gpt-image-2": [
    { value: "1024x1536", label: "竖屏 1024x1536" },
    { value: "1024x1024", label: "方图 1024x1024" },
  ],
  "gpt-image-1": [
    { value: "1024x1536", label: "竖屏 1024x1536" },
    { value: "1024x1024", label: "方图 1024x1024" },
  ],
  "seedream-5-lite": [
    { value: "2K", label: "2K" },
    { value: "3K", label: "3K" },
    { value: "4K", label: "4K" },
  ],
  "seedream-4.5": [
    { value: "2K", label: "2K" },
    { value: "4K", label: "4K" },
  ],
  "seedream-4.0": [
    { value: "1K", label: "1K" },
    { value: "2K", label: "2K" },
    { value: "4K", label: "4K" },
  ],
};

const DEFAULT_STORY_STYLE = "竖屏 3:4 手绘故事插画，细而清楚的黑色成人故事线条，低饱和彩铅填色，大面积纸白留白。";

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function storyModelLabel(model: string): string {
  return STORY_IMAGE_MODELS.find((item) => item.value === model)?.label ?? model;
}

export default function ImageWorkshopPage() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<WorkshopTab>("images");

  const [mode, setMode] = useState<ImageMode>("text_to_image");
  const [model, setModel] = useState<SeedreamModelId>("doubao-seedream-5-0-260128");
  const [size, setSize] = useState("2K");
  const [outputFormat, setOutputFormat] = useState<"png" | "jpeg">("png");
  const [watermark, setWatermark] = useState(false);
  const [optimizeMode, setOptimizeMode] = useState<"standard" | "fast">("standard");
  const [maxImages, setMaxImages] = useState(4);
  const [prompt, setPrompt] = useState("");
  const [inputImageUrls, setInputImageUrls] = useState<string[]>([]);
  const [jobs, setJobs] = useState<ImageWorkshopJob[]>([]);
  const [activeJob, setActiveJob] = useState<ImageWorkshopJob | null>(null);

  const [storyTopic, setStoryTopic] = useState("");
  const [storyStyle, setStoryStyle] = useState(DEFAULT_STORY_STYLE);
  const [storyDuration, setStoryDuration] = useState(40);
  const [storyModel, setStoryModel] = useState("gpt-image-2");
  const [storySize, setStorySize] = useState("1024x1536");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceName, setVoiceName] = useState("zh-CN-XiaoxiaoNeural");
  const [voiceRate, setVoiceRate] = useState("+0%");
  const [storyJobs, setStoryJobs] = useState<ImageWorkshopJob[]>([]);
  const [activeStoryJob, setActiveStoryJob] = useState<ImageWorkshopJob | null>(null);

  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [storyGenerating, setStoryGenerating] = useState(false);
  const [error, setError] = useState("");
  const [storyError, setStoryError] = useState("");
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const modelConfig = useMemo(() => getSeedreamModel(model), [model]);
  const canUpload = mode !== "text_to_image";
  const inputLimit = mode === "image_edit" ? 1 : modelConfig.maxReferenceImages;
  const modeHint = IMAGE_MODES.find((item) => item.value === mode)?.hint;
  const activeResultJob = tab === "story" ? activeStoryJob : activeJob;
  const outputImages = activeResultJob?.output_image_urls ?? [];
  const activePackageUrl = typeof activeStoryJob?.metadata.packageUrl === "string" ? activeStoryJob.metadata.packageUrl : "";
  const activePackageName = typeof activeStoryJob?.metadata.packageName === "string" ? activeStoryJob.metadata.packageName : "handdraw-story-project.zip";
  const previewUrl = previewIndex === null ? null : outputImages[previewIndex];

  const loadJobs = useCallback(async () => {
    const resp = await fetch("/api/image-workshop/jobs", { cache: "no-store" });
    const result = await resp.json();
    if (!result.ok) {
      if (result.error?.code === "unauthorized") router.push("/login");
      return;
    }
    setJobs(result.data);
    setActiveJob((current) => current ?? result.data[0] ?? null);
  }, [router]);

  const loadStoryJobs = useCallback(async () => {
    const resp = await fetch("/api/image-workshop/story-videos", { cache: "no-store" });
    const result = await resp.json();
    if (!result.ok) {
      if (result.error?.code === "unauthorized") router.push("/login");
      return;
    }
    setStoryJobs(result.data);
    setActiveStoryJob((current) => current ?? result.data[0] ?? null);
  }, [router]);

  useEffect(() => {
    Promise.all([loadJobs(), loadStoryJobs()]).finally(() => setLoading(false));
  }, [loadJobs, loadStoryJobs]);

  useEffect(() => {
    const options = STORY_SIZES[storyModel] ?? STORY_SIZES["gpt-image-2"];
    if (!options.some((item) => item.value === storySize)) setStorySize(options[0].value);
  }, [storyModel, storySize]);

  useEffect(() => {
    if (previewIndex === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePreview();
      if (event.key === "ArrowLeft") showPrevPreview();
      if (event.key === "ArrowRight") showNextPreview();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewIndex, outputImages.length]);

  const handleModeChange = (value: string) => {
    const next = value as ImageMode;
    setMode(next);
    const nextModel = defaultModelForMode(next);
    setModel(nextModel);
    const config = getSeedreamModel(nextModel);
    setSize(config.sizes.includes(size) ? size : config.sizes[0]);
    setOutputFormat(config.outputFormats.includes(outputFormat) ? outputFormat : config.outputFormats[0]);
    setOptimizeMode("standard");
    if (next === "text_to_image") setInputImageUrls([]);
    if (next === "image_edit") setInputImageUrls((prev) => prev.slice(0, 1));
  };

  const handleModelChange = (value: string) => {
    const next = value as SeedreamModelId;
    const config = getSeedreamModel(next);
    setModel(next);
    setSize(config.sizes.includes(size) ? size : config.sizes[0]);
    setOutputFormat(config.outputFormats.includes(outputFormat) ? outputFormat : config.outputFormats[0]);
    if (!config.supportsFastMode) setOptimizeMode("standard");
  };

  const handleUpload = async (files: FileList | null) => {
    if (!files?.length) return;
    setError("");
    setUploading(true);
    try {
      const remaining = inputLimit - inputImageUrls.length;
      const selected = Array.from(files).slice(0, remaining);
      const urls: string[] = [];
      for (const file of selected) {
        const form = new FormData();
        form.append("file", file);
        const resp = await fetch("/api/upload", { method: "POST", body: form });
        const result = await resp.json();
        if (!result.ok) throw new Error(result.error?.message || "上传失败");
        urls.push(result.data.url);
      }
      setInputImageUrls((prev) => [...prev, ...urls].slice(0, inputLimit));
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const validateImageJob = (): string | null => {
    if (!prompt.trim()) return "先写一句生成指令";
    if (mode === "image_edit" && inputImageUrls.length !== 1) return "图片编辑需要 1 张参考图";
    if (mode === "image_fusion" && inputImageUrls.length < 2) return "多图融合至少需要 2 张参考图";
    if (mode === "image_series" && inputImageUrls.length + maxImages > 15) return "参考图数量 + 生成图片数量不能超过 15 张";
    return null;
  };

  const handleGenerate = async () => {
    const validation = validateImageJob();
    if (validation) {
      setError(validation);
      return;
    }
    setError("");
    setGenerating(true);
    try {
      const resp = await fetch("/api/image-workshop/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          prompt,
          model,
          size,
          outputFormat,
          watermark,
          inputImageUrls,
          maxImages: mode === "image_series" ? maxImages : undefined,
          optimizeMode,
        }),
      });
      const result = await resp.json();
      if (!result.ok) throw new Error(result.error?.message || "生成失败");
      const job = result.data as ImageWorkshopJob;
      setActiveJob(job);
      await loadJobs();
      if (job.status === "failed") setError(job.error || "生成失败");
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败");
    } finally {
      setGenerating(false);
    }
  };

  const handleStoryGenerate = async () => {
    if (!storyTopic.trim()) {
      setStoryError("先写故事主题");
      return;
    }
    setStoryError("");
    setStoryGenerating(true);
    try {
      const resp = await fetch("/api/image-workshop/story-videos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: storyTopic,
          style: storyStyle,
          duration: storyDuration,
          model: storyModel,
          size: storySize,
          outputFormat: "png",
          voiceEnabled,
          voiceName,
          voiceRate,
        }),
      });
      const result = await resp.json();
      if (!result.ok) throw new Error(result.error?.message || "故事视频生成失败");
      const job = result.data as ImageWorkshopJob;
      setActiveStoryJob(job);
      await loadStoryJobs();
      if (job.status === "failed") setStoryError(job.error || "故事视频生成失败");
    } catch (err) {
      setStoryError(err instanceof Error ? err.message : "故事视频生成失败");
    } finally {
      setStoryGenerating(false);
    }
  };

  const restoreJob = (job: ImageWorkshopJob) => {
    const restoredModel = SEEDREAM_MODELS.some((item) => item.id === job.model)
      ? job.model as SeedreamModelId
      : defaultModelForMode(job.mode);
    const restoredConfig = getSeedreamModel(restoredModel);
    setActiveJob(job);
    setMode(job.mode as ImageMode);
    setModel(restoredModel);
    setSize(restoredConfig.sizes.includes(job.size) ? job.size : restoredConfig.sizes[0]);
    setOutputFormat(restoredConfig.outputFormats.includes(job.output_format) ? job.output_format : restoredConfig.outputFormats[0]);
    setWatermark(job.watermark);
    setInputImageUrls(job.input_image_urls);
    setPrompt(job.prompt);
    setMaxImages(typeof job.metadata.maxImages === "number" ? job.metadata.maxImages : 4);
    setOptimizeMode(job.metadata.optimizeMode === "fast" ? "fast" : "standard");
  };

  const restoreStoryJob = (job: ImageWorkshopJob) => {
    setActiveStoryJob(job);
    setStoryTopic(job.prompt);
    setStoryModel(job.model || "gpt-image-2");
    setStorySize(job.size || "1024x1536");
    setStoryDuration(typeof job.metadata.storyDuration === "number" ? job.metadata.storyDuration : 40);
    setStoryStyle(typeof job.metadata.storyStyle === "string" ? job.metadata.storyStyle : DEFAULT_STORY_STYLE);
    setVoiceEnabled(typeof job.metadata.voiceEnabled === "boolean" ? job.metadata.voiceEnabled : true);
    setVoiceName(typeof job.metadata.voiceName === "string" ? job.metadata.voiceName : "zh-CN-XiaoxiaoNeural");
    setVoiceRate(typeof job.metadata.voiceRate === "string" ? job.metadata.voiceRate : "+0%");
  };

  const deleteJob = async (job: ImageWorkshopJob) => {
    if (!confirm(`删除图作坊任务「${job.title}」？`)) return;
    const resp = await fetch(`/api/image-workshop/jobs/${job.id}`, { method: "DELETE" });
    if (!resp.ok) return;
    if (job.mode === "handdraw_story") {
      setStoryJobs((prev) => prev.filter((item) => item.id !== job.id));
      if (activeStoryJob?.id === job.id) setActiveStoryJob(null);
    } else {
      setJobs((prev) => prev.filter((item) => item.id !== job.id));
      if (activeJob?.id === job.id) setActiveJob(null);
    }
  };

  const useAsReference = (url: string) => {
    setTab("images");
    setMode("image_edit");
    setInputImageUrls([url]);
    setActiveJob(null);
  };

  const closePreview = () => setPreviewIndex(null);
  const showPrevPreview = () => {
    setPreviewIndex((current) => {
      if (current === null || outputImages.length === 0) return current;
      return current === 0 ? outputImages.length - 1 : current - 1;
    });
  };
  const showNextPreview = () => {
    setPreviewIndex((current) => {
      if (current === null || outputImages.length === 0) return current;
      return current === outputImages.length - 1 ? 0 : current + 1;
    });
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        正在打开图作坊
      </div>
    );
  }

  return (
    <div className="tech-scene min-h-screen overflow-hidden bg-background text-foreground">
      <div className="tech-orb left-[10%] top-[-10%] h-96 w-96 bg-cyan-500/15" />
      <div className="tech-orb right-[5%] top-[30%] h-80 w-80 bg-violet-500/12" style={{ animationDelay: "-9s" }} />
      <header className="sticky top-0 z-30 border-b border-border bg-background/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => router.push("/dashboard?view=image-workshop")} className="h-8 w-8" title="返回工作台">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-foreground">
              <Images className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight">图作坊</h1>
              <p className="hud-label mt-0.5">IMAGE FORGE · GENERATION CONSOLE</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => tab === "story" ? loadStoryJobs() : loadJobs()} className="border-border bg-card">
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </Button>
        </div>
      </header>

      <Tabs value={tab} onValueChange={(value) => { setTab(value as WorkshopTab); setPreviewIndex(null); }} className="mx-auto max-w-7xl px-6 py-5">
        <TabsList className="rounded-lg border border-border bg-surface">
          <TabsTrigger value="images" className="gap-2 text-xs">
            <Images className="h-3.5 w-3.5" />
            图片操作
          </TabsTrigger>
          <TabsTrigger value="story" className="gap-2 text-xs">
            <Film className="h-3.5 w-3.5" />
            手绘故事视频
          </TabsTrigger>
        </TabsList>

        <TabsContent value="images" className="mt-5">
          <main className="grid gap-5 lg:grid-cols-[390px_1fr_300px]">
            <section className="space-y-4 rounded-xl border border-border bg-card p-4" style={{ boxShadow: "var(--card-shadow)" }}>
              <div>
                <div className="text-xs font-medium text-muted-foreground">模式</div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {IMAGE_MODES.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => handleModeChange(item.value)}
                      className={`rounded-md border px-3 py-2 text-left transition-colors ${
                        mode === item.value
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-surface text-foreground hover:bg-muted"
                      }`}
                    >
                      <span className="block text-xs font-medium">{item.label}</span>
                      <span className={`mt-1 block text-[11px] ${mode === item.value ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                        {item.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <label className="grid gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">提示词</span>
                <Textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="描述你想生成或修改的画面"
                  className="min-h-36 resize-none border-border bg-surface shadow-none focus-visible:ring-ring"
                />
              </label>

              {canUpload && (
                <div className="rounded-lg border border-dashed border-input bg-surface p-3">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    multiple={mode !== "image_edit"}
                    className="hidden"
                    onChange={(e) => handleUpload(e.target.files)}
                  />
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-foreground">参考图</div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">{inputImageUrls.length}/{inputLimit}，{modeHint}</div>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading || inputImageUrls.length >= inputLimit} className="border-border bg-card">
                      {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                      上传
                    </Button>
                  </div>
                  {inputImageUrls.length > 0 && (
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      {inputImageUrls.map((url) => (
                        <div key={url} className="group relative overflow-hidden rounded-lg border border-border bg-card">
                          <img src={url} alt="参考图" className="aspect-square w-full object-cover" />
                          <button type="button" onClick={() => setInputImageUrls((prev) => prev.filter((item) => item !== url))} className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100" title="移除">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1.5">
                  <span className="hud-label">模型</span>
                  <Select value={model} onValueChange={handleModelChange} options={SEEDREAM_MODELS.map((item) => ({ value: item.id, label: item.label }))} className="text-xs" />
                </label>
                <label className="grid gap-1.5">
                  <span className="hud-label">尺寸</span>
                  <Select value={size} onValueChange={setSize} options={modelConfig.sizes.map((item) => ({ value: item, label: item }))} />
                </label>
                <label className="grid gap-1.5">
                  <span className="hud-label">格式</span>
                  <Select value={outputFormat} onValueChange={(value) => setOutputFormat(value as "png" | "jpeg")} options={modelConfig.outputFormats.map((item) => ({ value: item, label: item.toUpperCase() }))} />
                </label>
                {mode === "image_series" ? (
                  <label className="grid gap-1.5">
                    <span className="hud-label">张数</span>
                    <Input type="number" min={1} max={10} value={maxImages} onChange={(e) => setMaxImages(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} className="border-border bg-surface shadow-none" />
                  </label>
                ) : (
                  <label className="grid gap-1.5">
                    <span className="hud-label">水印</span>
                    <button type="button" onClick={() => setWatermark((prev) => !prev)} className={`h-9 rounded-lg border px-3 text-left text-xs transition-colors ${watermark ? "border-cyan-400/50 bg-primary/15 text-cyan-200" : "border-border bg-surface text-muted-foreground"}`}>
                      {watermark ? "开启" : "关闭"}
                    </button>
                  </label>
                )}
              </div>

              {modelConfig.supportsFastMode && (
                <label className="grid gap-1.5">
                  <span className="hud-label">提示词优化</span>
                  <Select value={optimizeMode} onValueChange={(value) => setOptimizeMode(value as "standard" | "fast")} options={[{ value: "standard", label: "标准模式" }, { value: "fast", label: "极速模式" }]} />
                </label>
              )}

              {error && <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</div>}

              <Button onClick={handleGenerate} disabled={generating} className="glow-button h-10 w-full rounded-xl">
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <WandSparkles className="h-4 w-4" />}
                {generating ? "生成中" : "开始生成"}
              </Button>
            </section>

            <ResultPanel
              job={activeJob}
              images={activeJob?.output_image_urls ?? []}
              title={activeJob?.title ?? "当前结果"}
              subtitle={activeJob ? `${modeLabel(activeJob.mode)} · ${getSeedreamModel(activeJob.model).label} · ${activeJob.status}` : "等待生成"}
              emptyTitle="还没有结果图"
              emptyHint="左侧设置好参数后开始生成。"
              onPreview={setPreviewIndex}
              onUseAsReference={useAsReference}
            />

            <HistoryPanel jobs={jobs} activeId={activeJob?.id} title="图片历史" onRestore={restoreJob} onDelete={deleteJob} />
          </main>
        </TabsContent>

        <TabsContent value="story" className="mt-5">
          <main className="grid gap-5 lg:grid-cols-[390px_1fr_300px]">
            <section className="glass-panel corner-frame space-y-4 rounded-2xl p-4">
              <label className="grid gap-1.5">
                <span className="hud-label">故事主题</span>
                <Textarea
                  value={storyTopic}
                  onChange={(e) => setStoryTopic(e.target.value)}
                  placeholder="例如：凌晨四点的豆浆，一位夜班司机和早餐店老板的善意接力"
                  className="min-h-32 resize-none rounded-lg border-border bg-surface shadow-none focus-visible:ring-ring"
                />
              </label>

              <label className="grid gap-1.5">
                <span className="hud-label">固定画风</span>
                <Textarea value={storyStyle} onChange={(e) => setStoryStyle(e.target.value)} className="min-h-24 resize-none rounded-lg border-border bg-surface shadow-none focus-visible:ring-ring" />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1.5">
                  <span className="hud-label">图像模型</span>
                  <Select value={storyModel} onValueChange={setStoryModel} options={STORY_IMAGE_MODELS} className="text-xs" />
                </label>
                <label className="grid gap-1.5">
                  <span className="hud-label">母图尺寸</span>
                  <Select value={storySize} onValueChange={setStorySize} options={STORY_SIZES[storyModel] ?? STORY_SIZES["gpt-image-2"]} />
                </label>
                <label className="grid gap-1.5">
                  <span className="hud-label">视频时长</span>
                  <Select value={String(storyDuration)} onValueChange={(value) => setStoryDuration(Number(value))} options={[{ value: "35", label: "35 秒 / 7 幕" }, { value: "40", label: "40 秒 / 8 幕" }, { value: "45", label: "45 秒 / 9 幕" }]} />
                </label>
                <label className="grid gap-1.5">
                  <span className="hud-label">本机配音</span>
                  <button type="button" onClick={() => setVoiceEnabled((prev) => !prev)} className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg border px-3 text-xs transition-colors ${voiceEnabled ? "border-cyan-400/50 bg-primary/15 text-cyan-200" : "border-border bg-surface text-muted-foreground"}`}>
                    <Mic className="h-3.5 w-3.5" />
                    {voiceEnabled ? "开启" : "关闭"}
                  </button>
                </label>
              </div>

              {voiceEnabled && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="grid gap-1.5">
                    <span className="hud-label">声音</span>
                    <Select value={voiceName} onValueChange={setVoiceName} options={[{ value: "zh-CN-XiaoxiaoNeural", label: "晓晓 女声" }, { value: "zh-CN-YunxiNeural", label: "云希 男声" }, { value: "zh-CN-XiaoyiNeural", label: "晓伊 女声" }]} />
                  </label>
                  <label className="grid gap-1.5">
                    <span className="hud-label">语速</span>
                    <Select value={voiceRate} onValueChange={setVoiceRate} options={[{ value: "+0%", label: "正常" }, { value: "-8%", label: "稍慢" }, { value: "+8%", label: "稍快" }]} />
                  </label>
                </div>
              )}

              {storyError && <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{storyError}</div>}

              <Button onClick={handleStoryGenerate} disabled={storyGenerating} className="glow-button h-10 w-full rounded-xl">
                {storyGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileArchive className="h-4 w-4" />}
                {storyGenerating ? "生成工程中" : "生成故事视频工程包"}
              </Button>
            </section>

            <ResultPanel
              job={activeStoryJob}
              images={activeStoryJob?.output_image_urls ?? []}
              title={activeStoryJob?.title ?? "故事视频工程"}
              subtitle={activeStoryJob ? `手绘故事 · ${storyModelLabel(activeStoryJob.model)} · ${activeStoryJob.status}` : "等待生成"}
              emptyTitle="还没有故事母图"
              emptyHint="左侧设置故事主题后生成工程包。"
              packageUrl={activePackageUrl}
              packageName={activePackageName}
              storyMode
              onPreview={setPreviewIndex}
            />

            <HistoryPanel jobs={storyJobs} activeId={activeStoryJob?.id} title="故事历史" onRestore={restoreStoryJob} onDelete={deleteJob} />
          </main>
        </TabsContent>
      </Tabs>

      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" onClick={closePreview}>
          <div className="absolute left-4 top-4 rounded-lg border border-cyan-400/30 bg-black/70 px-3 py-2 font-mono text-xs text-cyan-200">
            {previewIndex! + 1} / {outputImages.length}
          </div>
          <div className="absolute right-4 top-4 flex gap-2">
            <a href={previewUrl} download className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:border-cyan-400/40 hover:text-cyan-300" title="下载" onClick={(e) => e.stopPropagation()}>
              <Download className="h-4 w-4" />
            </a>
            <button type="button" onClick={closePreview} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:border-cyan-400/40 hover:text-cyan-300" title="关闭">
              <X className="h-4 w-4" />
            </button>
          </div>
          {outputImages.length > 1 && (
            <>
              <button type="button" onClick={(e) => { e.stopPropagation(); showPrevPreview(); }} className="absolute left-4 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:border-cyan-400/40 hover:text-cyan-300" title="上一张">
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button type="button" onClick={(e) => { e.stopPropagation(); showNextPreview(); }} className="absolute right-4 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:border-cyan-400/40 hover:text-cyan-300" title="下一张">
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
          <img src={previewUrl} alt="放大预览" className="max-h-[92vh] max-w-[92vw] object-contain" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

function ResultPanel({
  job,
  images,
  title,
  subtitle,
  emptyTitle,
  emptyHint,
  packageUrl,
  packageName,
  storyMode = false,
  onPreview,
  onUseAsReference,
}: {
  job: ImageWorkshopJob | null;
  images: string[];
  title: string;
  subtitle: string;
  emptyTitle: string;
  emptyHint: string;
  packageUrl?: string;
  packageName?: string;
  storyMode?: boolean;
  onPreview: (index: number) => void;
  onUseAsReference?: (url: string) => void;
}) {
  return (
    <section className="glass-panel corner-frame min-h-[640px] rounded-2xl p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="hud-label mb-1.5">{storyMode ? "STORY OUTPUT" : "OUTPUT FEED"}</div>
          <h2 className="text-sm font-semibold tracking-normal text-foreground">{title}</h2>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
        {packageUrl && (
          <a href={packageUrl} download={packageName} className="glow-button inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground">
            <FileArchive className="h-3.5 w-3.5" />
            下载工程包
          </a>
        )}
      </div>

      {images.length === 0 ? (
        <div className="relative flex min-h-[520px] flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-surface/50 text-center">
          <div className="absolute inset-0 opacity-30" style={{ backgroundImage: "linear-gradient(to right, var(--line) 1px, transparent 1px), linear-gradient(to bottom, var(--line) 1px, transparent 1px)", backgroundSize: "28px 28px" }} />
          {storyMode ? <Film className="relative h-8 w-8 text-cyan-300/60" /> : <Images className="relative h-8 w-8 text-cyan-300/60" />}
          <p className="relative mt-3 text-sm font-medium text-foreground">{emptyTitle}</p>
          <p className="relative mt-1 text-xs text-muted-foreground">{emptyHint}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {storyMode && (
            <div className="rounded-lg border border-border bg-surface px-3 py-2 font-mono text-[11px] text-muted-foreground">
              已生成 {images.length} 幕彩色母图；下载工程包后在本机执行 <span className="font-mono">python scripts/render.py story.json</span> 输出 MP4。
            </div>
          )}
          <div className={`grid gap-3 ${images.length === 1 ? "grid-cols-1" : "sm:grid-cols-2"}`}>
            {images.map((url, index) => (
              <figure key={url} className="overflow-hidden rounded-xl border border-border bg-card transition-shadow hover:shadow-[0_0_24px_-8px_var(--glow)]">
                <button type="button" onClick={() => onPreview(index)} className="block w-full bg-surface" title="点击放大">
                  <img src={url} alt={storyMode ? `第 ${index + 1} 幕` : `生成图 ${index + 1}`} className="max-h-[620px] w-full object-contain" />
                </button>
                <figcaption className="flex items-center justify-between gap-2 border-t border-border px-3 py-2">
                  <span className="font-mono text-[11px] text-muted-foreground">{storyMode ? `第 ${index + 1} 幕` : `IMG_${String(index + 1).padStart(2, "0")}`}</span>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8" title="复制链接" onClick={() => navigator.clipboard.writeText(url)}>
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    {!storyMode && onUseAsReference && (
                      <Button variant="ghost" size="icon" className="h-8 w-8" title="作为参考图" onClick={() => onUseAsReference(url)}>
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <a href={url} download className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground" title="下载">
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function HistoryPanel({
  jobs,
  activeId,
  title,
  onRestore,
  onDelete,
}: {
  jobs: ImageWorkshopJob[];
  activeId?: string;
  title: string;
  onRestore: (job: ImageWorkshopJob) => void;
  onDelete: (job: ImageWorkshopJob) => void;
}) {
  return (
    <aside className="glass-panel rounded-2xl p-4">
      <div className="mb-3">
        <div className="hud-label mb-1.5">HISTORY</div>
        <h2 className="text-sm font-semibold tracking-normal">{title}</h2>
        <p className="mt-1 font-mono text-[11px] text-muted-foreground">{jobs.length} 个任务</p>
      </div>
      {jobs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface/50 px-4 py-10 text-center font-mono text-xs text-muted-foreground">
          暂无历史任务
        </div>
      ) : (
        <div className="space-y-2">
          {jobs.map((job) => (
            <div key={job.id} className={`rounded-xl border p-3 transition-colors ${activeId === job.id ? "border-cyan-400/40 bg-primary/10 shadow-[0_0_20px_-6px_var(--glow)]" : "border-border bg-card hover:bg-surface"}`}>
              <button type="button" onClick={() => onRestore(job)} className="block w-full text-left">
                <span className="block truncate text-xs font-medium text-foreground">{job.title}</span>
                <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
                  {modeLabel(job.mode)} · {formatTime(job.updated_at)}
                </span>
                <span className={`mt-2 inline-flex rounded-md border px-1.5 py-0.5 font-mono text-[11px] ${job.status === "done" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" : job.status === "failed" ? "border-red-400/30 bg-red-400/10 text-red-300" : "border-amber-400/30 bg-amber-400/10 text-amber-300"}`}>
                  {job.status}
                </span>
              </button>
              <div className="mt-2 flex justify-end">
                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" title="删除" onClick={() => onDelete(job)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
