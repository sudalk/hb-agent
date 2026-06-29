// Mermaid renderer — renders Mermaid code to SVG server-side.
//
// Mermaid 11.x needs a DOM to render. We use jsdom to provide one.

import { JSDOM } from "jsdom";
import { writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";

// Set up a fake DOM environment for mermaid
let domReady = false;
function ensureDom() {
  if (domReady) return;
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
    pretendToBeVisual: true,
  });
  const { window } = dom;
  // Patch globals that mermaid expects (cast through unknown to bypass strict checks)
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = window.document;
  g.window = window;
  g.DOMParser = window.DOMParser;
  g.SVGElement = window.SVGElement;
  g.fetch = window.fetch;
  // navigator is read-only on globalThis, skip it (mermaid can work without it)
  try {
    Object.defineProperty(globalThis, "navigator", {
      value: window.navigator,
      writable: true,
      configurable: true,
    });
  } catch {
    // ignore if navigator can't be set
  }
  domReady = true;
}

let mermaidInitialized = false;
async function getMermaid() {
  const mermaid = (await import("mermaid")).default;
  if (!mermaidInitialized) {
    ensureDom();
    mermaid.initialize({
      startOnLoad: false,
      theme: "default",
      securityLevel: "loose",
      fontFamily: "sans-serif",
    });
    mermaidInitialized = true;
  }
  return mermaid;
}

/**
 * Render Mermaid code to an SVG string (server-side, using jsdom).
 */
export async function renderMermaidToSvg(code: string): Promise<string> {
  const mermaid = await getMermaid();
  const id = `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const result = await mermaid.render(id, code);
    return result.svg;
  } catch (err) {
    throw new Error(`Mermaid 渲染失败: ${(err as Error).message}`);
  }
}

/**
 * Render Mermaid code to SVG and save to public/uploads/<filename>.svg
 * Returns the relative URL path.
 */
export async function renderMermaidToSvgFile(code: string, namePrefix: string): Promise<string> {
  const svg = await renderMermaidToSvg(code);
  const uploadsDir = join(process.cwd(), "public", "uploads");
  if (!existsSync(uploadsDir)) {
    await mkdir(uploadsDir, { recursive: true });
  }
  const filename = `${namePrefix}-${Date.now()}.svg`;
  const filepath = join(uploadsDir, filename);
  await writeFile(filepath, svg, "utf-8");
  return `/uploads/${filename}`;
}
