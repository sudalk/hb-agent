"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, BookOpenText, Check, Loader2, PenLine, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Phase = "writing" | "thinking" | "revealingText" | "revealedText" | "revealingImage" | "revealedImage";

interface DreamNoteTurn {
  id: string;
  input_image_url: string;
  transcription: string;
  language: string;
  intent: "text" | "draw";
  reply_text?: string;
  draw_prompt?: string;
  output_image_url?: string;
  status: "pending" | "done" | "failed";
  error?: string;
  metadata?: {
    phase?: "vision" | "image" | "done" | "failed" | string;
    [key: string]: unknown;
  };
  created_at: string;
}

interface DreamNote {
  id: string;
  title: string;
  memory: string;
  created_at: string;
  updated_at: string;
  turns: DreamNoteTurn[];
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function InkDots() {
  return (
    <div className="flex items-center gap-1.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-2 w-2 animate-pulse rounded-full bg-stone-700"
          style={{ animationDelay: `${i * 140}ms` }}
        />
      ))}
    </div>
  );
}

function mergeTurn(turns: DreamNoteTurn[], turn: DreamNoteTurn): DreamNoteTurn[] {
  const index = turns.findIndex((item) => item.id === turn.id);
  if (index < 0) return [...turns, turn];
  return turns.map((item, itemIndex) => (itemIndex === index ? turn : item));
}

function pendingMessage(turn: DreamNoteTurn | null): string {
  if (turn?.metadata?.phase === "image") return "正在把涂鸦画出来";
  if (turn?.metadata?.phase === "failed") return "处理失败了";
  return "正在读你的笔迹";
}

function RevealText({ text, onDone }: { text: string; onDone: () => void }) {
  const [visibleCount, setVisibleCount] = useState(0);
  const onDoneRef = useRef(onDone);
  const characters = useMemo(() => Array.from(text), [text]);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    setVisibleCount(0);
    let cancelled = false;
    const run = async () => {
      for (let i = 1; i <= characters.length; i += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 38));
        if (cancelled) return;
        setVisibleCount(i);
      }
      onDoneRef.current();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [characters.length, text]);

  return (
    <p className="mx-auto max-w-3xl whitespace-pre-wrap text-center text-3xl font-medium leading-relaxed text-stone-900 max-md:text-2xl">
      {characters.map((char, index) => (
        <span
          key={`${char}-${index}`}
          className="transition-opacity duration-300 ease-out"
          style={{ opacity: index < visibleCount ? 1 : 0 }}
        >
          {char}
        </span>
      ))}
    </p>
  );
}

export default function DreamNotePage({ params }: { params: Promise<{ noteId: string }> }) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollTimer = useRef<number | null>(null);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const isDrawing = useRef(false);
  const hasInkRef = useRef(false);

  const [noteId, setNoteId] = useState("");
  const [note, setNote] = useState<DreamNote | null>(null);
  const [loading, setLoading] = useState(true);
  const [phase, setPhase] = useState<Phase>("writing");
  const [hasInk, setHasInk] = useState(false);
  const [inkOpacity, setInkOpacity] = useState(1);
  const [activeTurn, setActiveTurn] = useState<DreamNoteTurn | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    params.then((p) => setNoteId(p.noteId));
  }, [params]);

  const resizeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const rect = container.getBoundingClientRect();
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "oklch(0.30 0.018 255)";
    ctx.lineWidth = 3.25;
  }, []);

  useEffect(() => {
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
    return () => window.removeEventListener("resize", resizeCanvas);
  }, [resizeCanvas]);

  useEffect(() => {
    if (loading) return;
    const frame = window.requestAnimationFrame(resizeCanvas);
    return () => window.cancelAnimationFrame(frame);
  }, [loading, note?.id, resizeCanvas]);

  useEffect(() => {
    if (!noteId) return;
    (async () => {
      try {
        const meResp = await fetch("/api/auth/me");
        const meResult = await meResp.json();
        if (!meResult.ok || !meResult.data) {
          router.push("/login");
          return;
        }
        const resp = await fetch(`/api/dream-notes/${noteId}`);
        const result = await resp.json();
        if (!result.ok) {
          router.push("/dream-notes");
          return;
        }
        setNote(result.data);
      } finally {
        setLoading(false);
      }
    })();
  }, [noteId, router]);

  const clearIdleTimer = useCallback(() => {
    if (idleTimer.current) {
      clearTimeout(idleTimer.current);
      idleTimer.current = null;
    }
  }, []);

  const clearPollTimer = useCallback(() => {
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  useEffect(() => clearPollTimer, [clearPollTimer]);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    hasInkRef.current = false;
    setHasInk(false);
    lastPoint.current = null;
  }, []);

  const exportCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return "";
    const rect = canvas.getBoundingClientRect();
    const out = document.createElement("canvas");
    const scale = 1.5;
    out.width = Math.floor(rect.width * scale);
    out.height = Math.floor(rect.height * scale);
    const ctx = out.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "rgb(222, 227, 226)";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.scale(scale, scale);
    ctx.drawImage(canvas, 0, 0, rect.width, rect.height);
    return out.toDataURL("image/png");
  }, []);

  const refreshNote = useCallback(async () => {
    if (!noteId) return;
    const resp = await fetch(`/api/dream-notes/${noteId}`);
    const result = await resp.json();
    if (result.ok) setNote(result.data);
  }, [noteId]);

  const applyTurnState = useCallback((turn: DreamNoteTurn) => {
    setActiveTurn(turn);
    setNote((current) => current ? { ...current, turns: mergeTurn(current.turns, turn) } : current);

    if (turn.status === "pending") {
      setPhase("thinking");
      return;
    }

    clearPollTimer();
    if (turn.status === "failed") {
      setError(turn.error || "识别失败，重新写一遍试试。");
      setPhase("writing");
      void refreshNote();
      return;
    }

    void refreshNote();
    setPhase(turn.intent === "draw" && turn.output_image_url ? "revealingImage" : "revealingText");
  }, [clearPollTimer, refreshNote]);

  const pollTurn = useCallback((turnId: string) => {
    if (!noteId) return;
    clearPollTimer();

    let attempts = 0;
    const tick = async () => {
      attempts += 1;
      try {
        const resp = await fetch(`/api/dream-notes/${noteId}/turns`, { cache: "no-store" });
        const result = await resp.json();
        if (!result.ok) throw new Error(result.error?.message ?? "获取生成状态失败");
        const turns = result.data as DreamNoteTurn[];
        setNote((current) => current ? { ...current, turns } : current);
        const nextTurn = turns.find((item) => item.id === turnId);
        if (!nextTurn) throw new Error("找不到这次生成记录");
        applyTurnState(nextTurn);
        if (nextTurn.status === "pending" && attempts < 240) {
          pollTimer.current = window.setTimeout(tick, 1500);
        } else if (nextTurn.status === "pending") {
          throw new Error("生成时间太久了，请稍后刷新页面查看。");
        }
      } catch (err) {
        clearPollTimer();
        setError(err instanceof Error ? err.message : "获取生成状态失败");
        setPhase("writing");
        void refreshNote();
      }
    };

    void tick();
  }, [applyTurnState, clearPollTimer, noteId, refreshNote]);

  const dismissReply = useCallback(() => {
    if (phase !== "revealedText" && phase !== "revealedImage") return;
    setActiveTurn(null);
    setInkOpacity(1);
    setPhase("writing");
    setError("");
  }, [phase]);

  const submitInk = useCallback(async () => {
    if (!hasInkRef.current || phase !== "writing" || !noteId) return;
    clearIdleTimer();
    const imageDataUrl = exportCanvas();
    if (!imageDataUrl) return;
    setError("");
    setPhase("thinking");
    setInkOpacity(0);

    window.setTimeout(() => {
      clearCanvas();
      setInkOpacity(1);
    }, 520);

    try {
      const resp = await fetch(`/api/dream-notes/${noteId}/turns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl }),
      });
      const result = await resp.json();
      if (!result.ok) throw new Error(result.error?.message ?? "提交失败");
      const turn = result.data as DreamNoteTurn;
      applyTurnState(turn);
      pollTurn(turn.id);
      void fetch(`/api/dream-notes/${noteId}/turns/${turn.id}/execute`, {
        method: "POST",
      })
        .then(async (executeResp) => {
          const executeResult = await executeResp.json();
          if (!executeResult.ok) throw new Error(executeResult.error?.message ?? "生成失败");
          applyTurnState(executeResult.data as DreamNoteTurn);
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : "生成失败");
          void refreshNote();
        });
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败");
      setPhase("writing");
    }
  }, [applyTurnState, clearCanvas, clearIdleTimer, exportCanvas, noteId, phase, pollTurn, refreshNote]);

  const armIdleTimer = useCallback(() => {
    clearIdleTimer();
    idleTimer.current = setTimeout(() => {
      void submitInk();
    }, 2000);
  }, [clearIdleTimer, submitInk]);

  const getPoint = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }, []);

  const beginDrawing = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (phase !== "writing") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    isDrawing.current = true;
    lastPoint.current = getPoint(event);
    clearIdleTimer();
  }, [clearIdleTimer, getPoint, phase]);

  const draw = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing.current || phase !== "writing") return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const prev = lastPoint.current;
    if (!canvas || !ctx || !prev) return;
    const next = getPoint(event);
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    lastPoint.current = next;
    hasInkRef.current = true;
    setHasInk(true);
  }, [getPoint, phase]);

  const endDrawing = useCallback((event: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing.current) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    isDrawing.current = false;
    lastPoint.current = null;
    if (phase === "writing") armIdleTimer();
  }, [armIdleTimer, phase]);

  const latestTurns = note?.turns.slice(-6).reverse() ?? [];

  if (loading || !noteId) {
    return (
      <div className="flex h-screen items-center justify-center bg-stone-100 text-sm text-stone-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        正在铺开纸面
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-[oklch(0.88_0.012_230)] text-stone-950">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[oklch(0.72_0.012_235_/_0.55)] bg-[oklch(0.90_0.01_230)] px-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/dream-notes")}
            className="flex items-center gap-1 text-xs text-stone-600 hover:text-stone-950"
            title="返回梦幻笔记"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            梦幻笔记
          </button>
          <span className="text-stone-400">/</span>
          <span className="text-sm font-semibold">{note?.title ?? "未命名"}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void submitInk()}
            disabled={!hasInk || phase !== "writing"}
            className="border-stone-300 bg-stone-100 text-xs"
          >
            <Check className="h-3.5 w-3.5" />
            提交
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              clearIdleTimer();
              clearCanvas();
              setError("");
              setPhase("writing");
              setActiveTurn(null);
            }}
            className="border-stone-300 bg-stone-100 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            清空
          </Button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_320px] max-lg:grid-cols-1">
        <main className="relative min-h-0 overflow-hidden">
          <div
            ref={containerRef}
            className="absolute inset-5 overflow-hidden rounded-sm border border-[oklch(0.70_0.012_230_/_0.38)] shadow-[0_18px_55px_oklch(0.42_0.03_245_/_0.16)] max-md:inset-2"
            style={{
              backgroundColor: "oklch(0.84 0.012 215)",
              backgroundImage:
                "linear-gradient(105deg, oklch(0.94 0.006 210 / 0.72) 0%, oklch(0.81 0.014 215 / 0.26) 36%, oklch(0.88 0.018 285 / 0.22) 68%, oklch(0.77 0.012 225 / 0.18) 100%), linear-gradient(178deg, oklch(0.36 0.014 235 / 0.14) 0%, transparent 20%, transparent 76%, oklch(0.35 0.012 245 / 0.10) 100%)",
            }}
            onClick={dismissReply}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(92deg, oklch(0.98 0.004 220 / 0.14), transparent 28%, transparent 76%, oklch(0.58 0.012 250 / 0.10)), linear-gradient(0deg, oklch(0.98 0.005 210 / 0.18), transparent 20%, transparent 84%, oklch(0.42 0.012 245 / 0.08))",
                boxShadow:
                  "inset 0 42px 100px oklch(0.98 0.004 210 / 0.16), inset 0 -64px 110px oklch(0.40 0.012 245 / 0.12)",
              }}
            />
            <canvas
              ref={canvasRef}
              className="absolute inset-0 h-full w-full cursor-crosshair touch-none transition-opacity duration-500 ease-out"
              style={{ opacity: inkOpacity }}
              onPointerDown={beginDrawing}
              onPointerMove={draw}
              onPointerUp={endDrawing}
              onPointerCancel={endDrawing}
            />

            {phase === "thinking" && (
              <div className="absolute inset-0 flex items-end justify-center pb-20">
                <div className="flex items-center gap-3 rounded-full border border-stone-300 bg-stone-100 px-4 py-2 text-xs font-medium text-stone-700 shadow-sm">
                  <InkDots />
                  {pendingMessage(activeTurn)}
                </div>
              </div>
            )}

            {(phase === "revealingText" || phase === "revealedText") && activeTurn && (
              <div className="absolute inset-0 flex items-center justify-center px-10">
                <RevealText
                  text={activeTurn.reply_text || "我读到了。"}
                  onDone={() => setPhase("revealedText")}
                />
              </div>
            )}

            {(phase === "revealingImage" || phase === "revealedImage") && activeTurn?.output_image_url && (
              <div className="absolute inset-0 flex items-center justify-center p-10">
                <img
                  src={activeTurn.output_image_url}
                  alt={activeTurn.draw_prompt || "梦幻笔记生成图"}
                  className="max-h-[76%] max-w-[76%] rounded-sm object-contain opacity-0 shadow-sm transition-opacity duration-700 ease-out"
                  onLoad={(event) => {
                    event.currentTarget.style.opacity = "1";
                    window.setTimeout(() => setPhase("revealedImage"), 450);
                  }}
                />
              </div>
            )}

            {phase === "writing" && !hasInk && !activeTurn && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center">
                <div className="max-w-sm text-stone-500">
                  <PenLine className="mx-auto h-7 w-7 text-stone-400" />
                  <p className="mt-3 text-sm font-medium text-stone-700">在纸上写一句话，停笔后我会回应。</p>
                  <p className="mt-1 text-xs">也可以写“画一只猫”，让它在纸面上浮现。</p>
                </div>
              </div>
            )}

            {error && (
              <button
                type="button"
                onClick={() => setError("")}
                className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 shadow-sm"
              >
                {error}
              </button>
            )}
          </div>
        </main>

        <aside className="border-l border-[oklch(0.70_0.012_230_/_0.46)] bg-[oklch(0.86_0.011_220)] p-4 max-lg:hidden">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <BookOpenText className="h-4 w-4" />
            最近回应
          </div>
          <div className="mt-4 space-y-3">
            {latestTurns.length === 0 ? (
              <div className="rounded-md border border-[oklch(0.70_0.012_230_/_0.42)] bg-[oklch(0.91_0.008_220_/_0.68)] p-4 text-xs text-slate-500 shadow-sm">
                第一段回应会出现在这里。
              </div>
            ) : latestTurns.map((turn) => (
              <button
                key={turn.id}
                type="button"
                onClick={() => {
                  setActiveTurn(turn);
                  setError("");
                  setPhase(turn.intent === "draw" && turn.output_image_url ? "revealedImage" : "revealedText");
                }}
                className="block w-full rounded-md border border-[oklch(0.70_0.012_230_/_0.42)] bg-[oklch(0.91_0.008_220_/_0.72)] p-3 text-left shadow-sm transition-colors hover:bg-[oklch(0.94_0.006_220_/_0.82)]"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate text-xs font-medium text-slate-800">{turn.transcription}</span>
                  <span className="shrink-0 text-[10px] text-slate-500">{formatTime(turn.created_at)}</span>
                </div>
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-500">
                  {turn.status === "pending"
                    ? pendingMessage(turn)
                    : turn.status === "failed"
                    ? turn.error
                    : turn.intent === "draw"
                      ? turn.draw_prompt || "绘图回应"
                      : turn.reply_text || "文字回应"}
                </p>
              </button>
            ))}
          </div>
          {note?.memory && (
            <div className="mt-5 rounded-md border border-[oklch(0.70_0.012_230_/_0.42)] bg-[oklch(0.91_0.008_220_/_0.68)] p-3 shadow-sm">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800">
                <Sparkles className="h-3.5 w-3.5" />
                笔记记得
              </div>
              <p className="mt-2 line-clamp-5 text-xs leading-relaxed text-slate-500">{note.memory}</p>
            </div>
          )}
          {activeTurn && (
            <Button
              variant="outline"
              size="sm"
              className="mt-5 w-full border-[oklch(0.70_0.012_230_/_0.48)] bg-[oklch(0.91_0.008_220_/_0.72)] text-xs text-slate-700 hover:bg-[oklch(0.94_0.006_220_/_0.86)]"
              onClick={() => {
                setActiveTurn(null);
                setPhase("writing");
                setError("");
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              收起回应
            </Button>
          )}
        </aside>
      </div>
    </div>
  );
}
