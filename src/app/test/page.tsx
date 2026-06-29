"use client";

import { useEffect, useState } from "react";

export default function TestPage() {
  const [mounted, setMounted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    // Try to load the store
    try {
      const store = require("@/stores/canvasStore");
      console.log("store loaded", Object.keys(store));
    } catch (e) {
      setError("store error: " + (e as Error).message);
    }
  }, []);

  return (
    <div style={{ padding: 40, fontFamily: "sans-serif" }}>
      <h1>Test Page</h1>
      <p>Mounted: {String(mounted)}</p>
      <p>Error: {error ?? "none"}</p>
      <p>Time: {new Date().toISOString()}</p>
    </div>
  );
}
