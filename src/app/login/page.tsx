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
    <div className="relative min-h-dvh overflow-hidden bg-slate-50 text-slate-950">
      <div
        className="absolute inset-0 bg-cover bg-[position:34%_center] lg:bg-center"
        style={{ backgroundImage: "url('/images/login-background.png')" }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(90deg, rgba(248,250,252,0.1) 0%, rgba(248,250,252,0.35) 48%, rgba(248,250,252,0.94) 76%, rgba(248,250,252,0.98) 100%)",
        }}
      />
      <div className="absolute inset-0 bg-slate-50/50 lg:bg-transparent" />

      <main className="relative z-10 flex min-h-dvh items-center justify-center px-5 py-8 sm:px-8 lg:justify-end lg:px-16 xl:px-24">
        <div className="w-full max-w-[420px]">
          <div className="mb-6 flex items-center gap-3 text-slate-900">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/80 bg-white/85 shadow-sm">
              <span className="text-sm font-semibold">AI</span>
            </div>
            <div>
              <div className="text-sm font-semibold">AI 画布</div>
              <div className="mt-0.5 text-xs text-slate-500">Agent Collaboration Canvas</div>
            </div>
          </div>

          <div className="rounded-lg border border-white/80 bg-slate-50/95 p-7 shadow-[0_24px_80px_rgba(80,87,117,0.18)] sm:p-8">
            <div>
              <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-lg border border-violet-100 bg-violet-50 text-violet-700">
                {step === "email" ? <Mail className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
              </div>
              <h1 className="text-2xl font-semibold leading-8 text-slate-950">登录工作台</h1>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                {step === "email" ? "使用白名单邮箱获取验证码，继续进入画布。" : "验证码已发送至邮箱，请在下方完成验证。"}
              </p>
            </div>

            <div className="mt-7 space-y-5">
              <div>
                <label className="text-sm font-medium text-slate-700">邮箱</label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !disabled) primaryAction();
                  }}
                  placeholder="name@example.com"
                  className="mt-2 h-11 border-slate-200 bg-white px-3.5 shadow-none placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-violet-300"
                  autoFocus
                  disabled={step === "code"}
                />
              </div>

              {step === "code" && (
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium text-slate-700">验证码</label>
                    <button
                      type="button"
                      className="text-xs font-medium text-violet-700 hover:text-violet-900"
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
                    className="mt-2 h-11 border-slate-200 bg-white text-center text-lg tracking-[0.35em] shadow-none placeholder:text-slate-300 focus-visible:ring-2 focus-visible:ring-violet-300"
                  />
                </div>
              )}
            </div>

            {notice && (
              <p className="mt-5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm leading-5 text-emerald-700">
                {notice}
              </p>
            )}
            {error && (
              <p className="mt-5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm leading-5 text-red-700">
                {error}
              </p>
            )}

            <Button
              onClick={primaryAction}
              disabled={disabled}
              className="mt-6 h-11 w-full bg-slate-950 text-slate-50 shadow-sm hover:bg-slate-800 focus-visible:ring-slate-400"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {step === "email" ? "发送验证码" : "进入工作台"}
              {!loading ? <ArrowRight className="h-4 w-4" /> : null}
            </Button>

            {step === "code" && (
              <button
                type="button"
                className="mt-4 w-full text-center text-xs font-medium text-slate-500 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={requestCode}
                disabled={loading}
              >
                重新发送验证码
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
