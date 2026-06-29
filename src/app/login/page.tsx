"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function LoginPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("123456");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setError("");
    setLoading(true);
    try {
      const resp = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, password }),
      });
      const result = await resp.json();
      if (result.ok) {
        router.push("/dashboard");
      } else {
        setError(result?.error?.message ?? "登录失败");
      }
    } catch {
      setError("网络错误");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-purple-50">
      <div className="bg-white rounded-xl shadow-xl p-8 w-96 space-y-4">
        <div className="text-center">
          <h1 className="text-2xl font-bold">🎨 AI 画布</h1>
          <p className="text-xs text-muted-foreground mt-1">输入账号登录（密码统一 123456）</p>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground">账号</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleLogin(); }}
              placeholder="任意账号，如 likang"
              className="mt-1"
              autoFocus
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">密码</label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleLogin(); }}
              className="mt-1"
            />
          </div>
        </div>

        {error && <p className="text-xs text-red-600 text-center">{error}</p>}

        <Button onClick={handleLogin} disabled={loading || !name.trim()} className="w-full">
          {loading ? "登录中..." : "登录"}
        </Button>

        <p className="text-[10px] text-muted-foreground text-center">
          首次登录自动注册账号
        </p>
      </div>
    </div>
  );
}
