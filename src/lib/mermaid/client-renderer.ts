// Client-side Mermaid renderer.
// Runs in the browser where DOM is available.

import mermaid from "mermaid";

let initialized = false;
function ensureInit() {
  if (initialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: "default",
    securityLevel: "loose",
    fontFamily: "sans-serif",
  });
  initialized = true;
}

export interface MermaidRenderResult {
  svgDataUrl: string;
  width: number;
  height: number;
}

/**
 * Parse SVG string to extract width/height (from width/height attrs or viewBox).
 */
function parseSvgDimensions(svg: string): { width: number; height: number } {
  const vbMatch = svg.match(/viewBox=["']\s*([\d.\-]+)\s+([\d.\-]+)\s+([\d.]+)\s+([\d.]+)\s*["']/);
  if (vbMatch) {
    return { width: parseFloat(vbMatch[3]), height: parseFloat(vbMatch[4]) };
  }
  const wMatch = svg.match(/\swidth=["']([\d.]+)(?:px)?["']/);
  const hMatch = svg.match(/\sheight=["']([\d.]+)(?:px)?["']/);
  if (wMatch && hMatch) {
    return { width: parseFloat(wMatch[1]), height: parseFloat(hMatch[1]) };
  }
  return { width: 400, height: 300 };
}

/**
 * Scale dimensions to fit within a bounding box, preserving aspect ratio.
 * Scales UP or DOWN to hit the target range.
 */
export function scaleToFit(
  width: number,
  height: number,
  maxWidth: number = 400,
  maxHeight: number = 600,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: maxWidth, height: maxHeight };
  const ratio = width / height;
  let w = width;
  let h = height;
  // Scale up if very small
  const minW = 300;
  const minH = 400;
  if (w < minW && h < minH) {
    if (ratio >= 1) {
      w = minW;
      h = Math.round(w / ratio);
    } else {
      h = minH;
      w = Math.round(h * ratio);
    }
  }
  // Scale down if too big
  if (w > maxWidth) {
    w = maxWidth;
    h = Math.round(w / ratio);
  }
  if (h > maxHeight) {
    h = maxHeight;
    w = Math.round(h * ratio);
  }
  return { width: Math.max(50, Math.round(w)), height: Math.max(50, Math.round(h)) };
}

/**
 * Inject width/height attributes into the SVG string so it displays at the
 * exact target size (prevents tldraw image shape from stretching/clipping).
 */
function setSvgSize(svg: string, width: number, height: number): string {
  // Remove existing width/height attributes
  let result = svg.replace(/\swidth=["'][^"']*["']/, "");
  result = result.replace(/\sheight=["'][^"']*["']/, "");
  // Remove style max-width/width if present (mermaid adds these)
  result = result.replace(/max-width:\s*[\d.]+px;?/g, "");
  // Inject new width/height right after the opening <svg tag
  result = result.replace(/^<svg/, `<svg width="${width}" height="${height}"`);
  return result;
}

/**
 * Render Mermaid code to an SVG data URL + display dimensions.
 * The SVG is resized to display at the scaled dimensions.
 */
export async function renderMermaid(code: string): Promise<MermaidRenderResult> {
  ensureInit();
  const id = `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const { svg } = await mermaid.render(id, code);
    const { width: natW, height: natH } = parseSvgDimensions(svg);
    const { width, height } = scaleToFit(natW, natH);
    // Resize the SVG to display at the scaled dimensions
    const resizedSvg = setSvgSize(svg, width, height);
    const encoded = encodeURIComponent(resizedSvg)
      .replace(/'/g, "%27")
      .replace(/"/g, "%22");
    return {
      svgDataUrl: `data:image/svg+xml;charset=utf-8,${encoded}`,
      width,
      height,
    };
  } catch (err) {
    console.error("Mermaid render error:", err);
    const errMsg = (err as Error).message.slice(0, 100);
    const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="100%" height="100%" fill="#fee"/><text x="10" y="30" fill="#c00" font-size="14">Mermaid 渲染失败: ${errMsg}</text><text x="10" y="60" fill="#666" font-size="12">检查代码语法</text></svg>`;
    const encoded = encodeURIComponent(fallbackSvg);
    return {
      svgDataUrl: `data:image/svg+xml;charset=utf-8,${encoded}`,
      width: 400,
      height: 200,
    };
  }
}
