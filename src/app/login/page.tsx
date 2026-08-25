"use client";

import { useState } from "react";
import { ArrowRight, Loader2, Mail, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Step = "email" | "code";

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  const normalizedEmail = email.trim().toLowerCase();

  const requestCode = async () => {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const resp = await fetch("/api/auth/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const result = await resp.json();
      if (result.ok) {
        setStep("code");
        setNotice("验证码已发送，请查看邮箱。");
      } else {
        setError(result?.error?.message ?? "验证码发送失败");
      }
    } catch {
      setError("网络错误，请稍后重试");
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async () => {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const resp = await fetch("/api/auth/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail, code }),
      });
      const result = await resp.json();
      if (result.ok) {
        router.push("/dashboard");
      } else {
        setError(result?.error?.message ?? "登录失败");
      }
    } catch {
      setError("网络错误，请稍后重试");
    } finally {
      setLoading(false);
    }
  };

  const primaryAction = step === "email" ? requestCode : verifyCode;
  const disabled =
    loading ||
    (step === "email" ? !normalizedEmail || !normalizedEmail.includes("@") : !/^\d{6}$/.test(code));

  return (
    <div className="tech-scene relative flex min-h-dvh items-center justify-center overflow-hidden bg-background px-5 py-10 text-foreground">
      <div className="tech-orb left-[8%] top-[12%] h-72 w-72 bg-cyan-500/20" />
      <div className="tech-orb right-[12%] top-[8%] h-96 w-96 bg-violet-500/15" style={{ animationDelay: "-6s" }} />
      <div className="tech-orb bottom-[6%] left-[35%] h-80 w-80 bg-cyan-400/10" style={{ animationDelay: "-12s" }} />

      <main className="relative z-10 w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="glass-panel corner-frame flex h-14 w-14 items-center justify-center rounded-2xl">
            <span className="bg-gradient-to-br from-cyan-300 to-violet-400 bg-clip-text text-xl font-black tracking-tight text-transparent">
              AI
            </span>
          </div>
          <h1 className="mt-5 text-2xl font-bold tracking-tight">Agent 协作画布</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            组织上下文，调度专属 Agent，产出可追踪地回到画布。
          </p>
          <div className="mt-5 flex items-center gap-3">
            <span className="hud-label flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 text-cyan-400 pulse-dot" />
              SYSTEM ONLINE
            </span>
            <span className="h-3 w-px bg-border" />
            <span className="hud-label">v0.3 · CANVAS PROTOCOL</span>
          </div>
        </div>

        <div className="glass-panel relative overflow-hidden rounded-2xl p-8">
          <div className="scan-line" />

          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-cyan-400/30 bg-cyan-400/10 text-cyan-300">
              {step === "email" ? <Mail className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            </div>
            <div>
              <div className="text-sm font-semibold">
                {step === "email" ? "身份验证" : "安全校验"}
              </div>
              <div className="hud-label mt-0.5">{step === "email" ? "STEP 01 / 02" : "STEP 02 / 02"}</div>
            </div>
          </div>

          <div className="space-y-5">
            <div>
              <label className="hud-label mb-2 block">白名单邮箱</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !disabled) primaryAction();
                }}
                placeholder="name@example.com"
                className="h-12 rounded-xl border-border bg-surface/80 px-4 shadow-none transition-shadow focus-visible:shadow-[0_0_0_1px_rgba(34,211,238,0.5),0_0_24px_-6px_var(--glow)]"
                autoFocus
                disabled={step === "code"}
              />
            </div>

            {step === "code" && (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="hud-label block">六位验证码</label>
                  <button
                    type="button"
                    className="text-xs font-medium text-cyan-300 underline-offset-4 hover:text-cyan-200 hover:underline"
                    onClick={() => {
                      setStep("email");
                      setCode("");
                      setError("");
                      setNotice("");
                    }}
                  >
                    修改邮箱
                  </button>
                </div>
                <Input
                  inputMode="numeric"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !disabled) verifyCode();
                  }}
                  placeholder="000000"
                  className="h-12 rounded-xl border-border bg-surface/80 text-center font-mono text-lg tracking-[0.4em] shadow-none transition-shadow focus-visible:shadow-[0_0_0_1px_rgba(34,211,238,0.5),0_0_24px_-6px_var(--glow)]"
                />
              </div>
            )}
          </div>

          {notice && (
            <p className="mt-5 rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-sm leading-5 text-cyan-200">
              {notice}
            </p>
          )}
          {error && (
            <p className="mt-5 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm leading-5 text-red-300">
              {error}
            </p>
          )}

          <Button
            onClick={primaryAction}
            disabled={disabled}
            className="glow-button mt-7 h-12 w-full rounded-xl border border-cyan-400/40 bg-primary text-sm font-semibold"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {step === "email" ? "发送验证码" : "进入指挥舱"}
            {!loading ? <ArrowRight className="h-4 w-4" /> : null}
          </Button>

          {step === "code" && (
            <button
              type="button"
              className="mt-4 w-full text-center text-xs font-medium text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              onClick={requestCode}
              disabled={loading}
            >
              重新发送验证码
            </button>
          )}
        </div>

        <p className="hud-label mt-6 text-center">ENCRYPTED CHANNEL · HMAC SESSION · 30D TTL</p>
      </main>
    </div>
  );
}
