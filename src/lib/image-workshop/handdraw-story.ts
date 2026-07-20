import { z } from "zod";
import { llmGenerateImage, llmGenerateObject, llmStubMode } from "@/lib/llm/client";
import { getStoredFile, storeFile } from "@/lib/storage/fileStorage";
import { SEEDREAM_MODELS, getSeedreamModel } from "@/lib/image-workshop/models";
import { generateSeedreamImages } from "@/lib/image-workshop/seedream";
import { makeStoredZip, utf8 } from "@/lib/image-workshop/zip";
import type { HanddrawStoryGenerateInput, SeedreamModelId } from "@/lib/image-workshop/types";

const DEFAULT_STYLE_PROMPT = [
  "竖屏 3:4 手绘故事插画，细而清楚的黑色成人故事线条，低饱和彩铅填色，大面积纸白留白。",
  "主体位于画面下方 45% 到 55%，顶部保留字幕安全区；人物最多 2-3 个，背景锚点最多两个。",
  "温暖、克制、生活化，不要漫画分格，不要照片质感，不要密集文字。",
].join("\n");

const BEATS = [
  ["建立问题", "在生活化场景中建立具体困难，出现主角、另一人的踪迹和缺失或受阻的资源。"],
  ["展示反应", "展示受影响者的反应，并通过环境让障碍变得清楚；改变景别或地点状态。"],
  ["出现线索", "用道具特写引入线索或小小的帮助。"],
  ["决定帮助", "展示主角理解并决定行动，转折不能只靠字幕说明。"],
  ["帮助发生", "展示帮助正在被使用，环境或物体状态同时发生变化。"],
  ["善意延续", "展示主角回来、继续或把善意传下去，并加入新的生活细节。"],
  ["善意扩散", "至少让另一人加入或回应，让善意扩散变得可见。"],
  ["具体结果", "用包含多个故事元素的宽景展示累积结果，只保留一句克制的结尾。"],
  ["余韵收束", "用一个安静的环境细节收束故事，让结果留在画面中。"],
] as const;

const storyPlanSchema = z.object({
  title: z.string().min(1).max(40),
  throughline: z.string().min(1).max(160).optional(),
  scenes: z.array(z.object({
    story_beat: z.string().min(1).max(24).optional(),
    connection_to_previous: z.string().max(80).optional(),
    caption_lines: z.array(z.string().max(18)).min(0).max(3),
    narration: z.string().min(1).max(70),
    visual_prompt: z.string().min(8).max(1200),
    breath_before: z.number().min(0).max(1.2).optional(),
    breath_after: z.number().min(0).max(1.8).optional(),
  })).min(7).max(9),
});

interface GeneratedScene {
  id: string;
  duration: number;
  story_beat?: string;
  connection_to_previous?: string;
  caption_lines: string[];
  narration: string;
  color_image: string;
  line_image: string;
  visual_prompt: string;
  breath_before: number;
  breath_after: number;
  crop: { scale: number; x: number; y: number };
}

interface ProjectResult {
  title: string;
  storedUrls: string[];
  packageUrl: string;
  packageName: string;
  story: Record<string, unknown>;
  scenePrompts: Array<{ id: string; prompt: string }>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sceneCountForDuration(duration: number): number {
  return clamp(Math.round(duration / 5), 7, 9);
}

function shortLine(value: string): string {
  return value.trim().slice(0, 18);
}

function fallbackPlan(topic: string, sceneCount: number) {
  const subject = topic.trim() || "一个普通的善意瞬间";
  const captions = [
    `关于${subject}，小事开始。`,
    "有人遇到一个困难。",
    "一个细节给出线索。",
    "主角决定帮一把。",
    "帮助真正发生了。",
    "温暖没有停下。",
    "旁边的人也加入。",
    "这里变得不一样。",
    "一盏灯还亮着。",
  ];
  return {
    title: subject.slice(0, 32),
    throughline: `围绕“${subject}”写一个单一主角、单一困难逐步被看见和回应的连续故事。`,
    scenes: BEATS.slice(0, sceneCount).map(([beat, action], index) => ({
      story_beat: beat,
      connection_to_previous: index === 0 ? "" : "承接上一幕已经出现的人物、道具或结果继续推进。",
      caption_lines: [shortLine(captions[index] ?? subject)],
      narration: captions[index] ?? `关于${subject}的故事，继续往前走。`,
      visual_prompt: `${beat}：故事主题是“${subject}”。${action} 事件 | 连续性锚点 | 在场人物 | 地点 | 关键道具 | 动作/反应 | 两个视觉细节 | 景别。`,
      breath_before: index === 0 ? 0.25 : 0.18,
      breath_after: index === sceneCount - 1 ? 1.1 : 0.55,
    })),
  };
}

async function generateStoryPlan(input: HanddrawStoryGenerateInput) {
  const sceneCount = sceneCountForDuration(input.duration);
  if (llmStubMode()) return fallbackPlan(input.topic, sceneCount);

  try {
    const result = await llmGenerateObject({
      temperature: 0.72,
      schema: storyPlanSchema,
      system: "你是短视频分镜编剧，擅长把生活化主题写成适合手绘线稿逐渐上色的中文暖心故事。",
      messages: [{
        role: "user",
        content: [
          `请为图作坊生成一个 ${input.duration} 秒竖屏手绘故事视频工程。`,
          `主题：${input.topic}`,
          `画风：${input.style || DEFAULT_STYLE_PROMPT}`,
          `需要 ${sceneCount} 幕，每幕时长均分。`,
          "先设计 throughline：一个主角、一个具体困难、一个连续变化的结果。不要写成公益素材合集或互不相关的暖心片段。",
          "每幕输出 story_beat、connection_to_previous、caption_lines、narration、visual_prompt、breath_before、breath_after。",
          "第 2 幕开始，connection_to_previous 必须明确承接上一幕的人物、道具、地点状态或行为结果。",
          "narration 必须适合 5 秒内朗读，18 到 34 个中文字符为宜，最多两小句；句末自然落点，不要堆解释。",
          "visual_prompt 必须包含：事件 | 连续性锚点 | 在场人物 | 地点 | 关键道具 | 动作/反应 | 两个视觉细节 | 景别。",
          "每幕必须是不同构图；至少包含环境建立镜头、道具特写、多人互动镜头、移动或过渡镜头、结尾群像宽景。",
          "所有 visual_prompt 里的主角外貌、服饰、关键道具要保持一致，只能随剧情自然变化。",
          "breath_before 用 0.12 到 0.35；breath_after 用 0.45 到 0.75，最后一幕用 1.0 到 1.4。",
          "字幕最多三行，每行不超过 18 个中文字符；旁白自然口语化。",
        ].join("\n"),
      }],
    });
    const parsed = storyPlanSchema.safeParse(result.object);
    if (parsed.success && parsed.data.scenes.length === sceneCount) return parsed.data;
    if (parsed.success) {
      return { ...parsed.data, scenes: parsed.data.scenes.slice(0, sceneCount) };
    }
  } catch (err) {
    console.warn("[handdraw-story] story plan fallback:", err instanceof Error ? err.message : String(err));
  }

  return fallbackPlan(input.topic, sceneCount);
}

function imageExt(format: "png" | "jpeg"): string {
  return format === "jpeg" ? "jpg" : "png";
}

function normalizeStoryImageModel(model: string): string {
  const value = model.trim();
  if (value === "gpt-image2" || value === "gpt-iamge2") return "gpt-image-2";
  return value || "gpt-image-2";
}

function asSeedreamModel(model: string): SeedreamModelId | null {
  const aliases: Record<string, SeedreamModelId> = {
    "seedream-5-lite": "doubao-seedream-5-0-260128",
    "seedream-5.0-lite": "doubao-seedream-5-0-260128",
    "seedream-4.5": "doubao-seedream-4-5-251128",
    "seedream-4-5": "doubao-seedream-4-5-251128",
    "seedream-4.0": "doubao-seedream-4-0-250828",
    "seedream-4-0": "doubao-seedream-4-0-250828",
  };
  const key = normalizeStoryImageModel(model).toLowerCase();
  const direct = SEEDREAM_MODELS.find((item) => item.id === model);
  return direct?.id ?? aliases[key] ?? null;
}

async function generateStoryColorImage(input: HanddrawStoryGenerateInput, prompt: string, title: string): Promise<string> {
  const seedreamModel = asSeedreamModel(input.model);
  if (seedreamModel) {
    const modelConfig = getSeedreamModel(seedreamModel);
    const result = await generateSeedreamImages({
      ownerId: input.ownerId,
      title,
      mode: "text_to_image",
      prompt,
      model: seedreamModel,
      size: modelConfig.sizes.includes(input.size) ? input.size : modelConfig.sizes[0],
      outputFormat: modelConfig.outputFormats.includes(input.outputFormat) ? input.outputFormat : modelConfig.outputFormats[0],
      watermark: input.watermark,
      inputImageUrls: [],
      optimizeMode: "standard",
    });
    const url = result.storedUrls[0];
    if (!url) throw new Error(`${title} 未返回彩色母图`);
    return url;
  }

  const result = await llmGenerateImage({
    prompt,
    model: normalizeStoryImageModel(input.model),
    size: input.size || "1024x1536",
    n: 1,
  });
  const url = result[0]?.url;
  if (!url) throw new Error(`${title} 未返回彩色母图`);
  return url;
}

function buildPrompt(input: HanddrawStoryGenerateInput, visualPrompt: string): string {
  return [
    input.style || DEFAULT_STYLE_PROMPT,
    "",
    visualPrompt,
    "",
    "画面必须是完整彩色母图，后续会从同一像素本机提取线稿。不要生成黑白线稿版，不要加字幕贴片。",
  ].join("\n");
}

function buildStoryJson(input: HanddrawStoryGenerateInput, title: string, scenes: GeneratedScene[]) {
  return {
    composition_id: "handdraw-story-video",
    title,
    width: 720,
    height: 960,
    fps: 30,
    duration: input.duration,
    voice_enabled: input.voiceEnabled,
    voice: {
      provider: "edge-tts",
      name: input.voiceName,
      rate: input.voiceRate,
      volume: input.voiceVolume,
    },
    bgm: "assets/audio/bgm.mp3",
    bgm_volume: input.bgmVolume,
    narration_volume: input.narrationVolume,
    pacing: {
      mode: "breathing-story",
      min_silence_between_scenes: 0.45,
      extend_scene_to_fit_voice: true,
    },
    captions_enabled: true,
    caption_font_size: 30,
    scenes,
  };
}

async function storedImageEntry(url: string, path: string) {
  const file = await getStoredFile(url);
  if (!file && /^https?:\/\//.test(url)) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`无法下载生成图片：HTTP ${resp.status}`);
    return { path, bytes: new Uint8Array(await resp.arrayBuffer()) };
  }
  if (!file) throw new Error(`找不到生成图片：${url}`);
  return { path, bytes: file.bytes };
}

export async function generateHanddrawStoryProject(input: HanddrawStoryGenerateInput): Promise<ProjectResult> {
  const plan = await generateStoryPlan(input);
  const sceneCount = sceneCountForDuration(input.duration);
  const sceneDuration = Number((input.duration / sceneCount).toFixed(2));
  const ext = asSeedreamModel(input.model) ? imageExt(input.outputFormat) : "png";
  const storedUrls: string[] = [];
  const scenePrompts: Array<{ id: string; prompt: string }> = [];
  const scenes: GeneratedScene[] = [];

  for (let index = 0; index < sceneCount; index += 1) {
    const id = `scene-${String(index + 1).padStart(2, "0")}`;
    const rawScene = plan.scenes[index] ?? fallbackPlan(input.topic, sceneCount).scenes[index];
    const prompt = buildPrompt(input, rawScene.visual_prompt);
    const colorUrl = await generateStoryColorImage(input, prompt, `${input.title} ${id}`);
    storedUrls.push(colorUrl);
    scenePrompts.push({ id, prompt });
    scenes.push({
      id,
      duration: index === sceneCount - 1
        ? Number((input.duration - sceneDuration * (sceneCount - 1)).toFixed(2))
        : sceneDuration,
      story_beat: rawScene.story_beat,
      connection_to_previous: rawScene.connection_to_previous,
      caption_lines: rawScene.caption_lines.map(shortLine).filter(Boolean).slice(0, 3),
      narration: rawScene.narration.trim(),
      color_image: `assets/images/${id}-color.${ext}`,
      line_image: `assets/images/${id}-line.png`,
      visual_prompt: rawScene.visual_prompt,
      breath_before: rawScene.breath_before ?? (index === 0 ? 0.25 : 0.18),
      breath_after: rawScene.breath_after ?? (index === sceneCount - 1 ? 1.1 : 0.55),
      crop: { scale: 1, x: 0, y: 0 },
    });
  }

  const title = input.title || plan.title || "手绘故事视频";
  const story = buildStoryJson(input, title, scenes);
  const packageName = `${title.replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 48) || "handdraw-story"}-project.zip`;
  const entries = [
    { path: "story.json", bytes: utf8(JSON.stringify(story, null, 2)) },
    { path: "README.md", bytes: utf8(readmeMd(title)) },
    { path: "requirements.txt", bytes: utf8(REQUIREMENTS_TXT) },
    { path: "package.json", bytes: utf8(PACKAGE_JSON) },
    { path: "templates/index-template.html", bytes: utf8("Generated by scripts/build_story.py.\n") },
    { path: "scripts/render.py", bytes: utf8(RENDER_PY) },
    { path: "scripts/make_lineart.py", bytes: utf8(MAKE_LINEART_PY) },
    { path: "scripts/synth_voice.py", bytes: utf8(SYNTH_VOICE_PY) },
    { path: "scripts/build_story.py", bytes: utf8(BUILD_STORY_PY) },
    { path: "scripts/mix_audio.py", bytes: utf8(MIX_AUDIO_PY) },
    { path: "assets/audio/.gitkeep", bytes: utf8("") },
    ...scenePrompts.map((scene) => ({ path: `prompts/${scene.id}.txt`, bytes: utf8(scene.prompt) })),
    ...(await Promise.all(storedUrls.map((url, index) => storedImageEntry(url, scenes[index].color_image)))),
  ];
  const zip = makeStoredZip(entries);
  const stored = await storeFile(zip, "application/zip", "zip");

  return {
    title,
    storedUrls,
    packageUrl: stored.url,
    packageName,
    story,
    scenePrompts,
  };
}

function readmeMd(title: string): string {
  return `# ${title}

这是图作坊生成的手绘故事视频工程。Cloudflare 负责生成 story.json、逐幕提示词和彩色母图；本机负责 TTS、线稿提取、HyperFrames 渲染和 FFmpeg 混音。

## 快速开始

\`\`\`bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm install
python scripts/render.py story.json
\`\`\`

Windows 请把虚拟环境激活命令替换为 \`.venv\\Scripts\\activate\`。

## 可选 BGM

把已授权的音乐文件放到 \`assets/audio/bgm.mp3\`。没有 BGM 时也可以正常输出旁白视频。
`;
}

const REQUIREMENTS_TXT = `opencv-python>=4.9.0
numpy>=1.26.0
edge-tts>=6.1.12
`;

const PACKAGE_JSON = `{
  "private": true,
  "scripts": {
    "render": "python scripts/render.py story.json"
  },
  "dependencies": {
    "gsap": "^3.12.5",
    "hyperframes": "latest"
  }
}
`;

const MAKE_LINEART_PY = `#!/usr/bin/env python3
from __future__ import annotations

import argparse
from pathlib import Path

import cv2
import numpy as np


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    source_bytes = np.fromfile(args.input, dtype=np.uint8)
    image = cv2.imdecode(source_bytes, cv2.IMREAD_COLOR)
    if image is None:
        raise SystemExit(f"cannot read image: {args.input}")
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY).astype(np.float32)
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    saturation = hsv[:, :, 1].astype(np.float32)
    darkness = np.clip((218.0 - gray) / 185.0, 0.0, 1.0)
    neutrality = 1.0 - np.clip((saturation - 22.0) / 92.0, 0.0, 1.0)
    ink_strength = darkness * (neutrality ** 1.35)
    extreme_black = np.clip((72.0 - gray) / 42.0, 0.0, 1.0)
    ink_strength = np.maximum(ink_strength, extreme_black * 0.92)
    ink_strength = np.clip(ink_strength, 0.0, 1.0) ** 0.72
    ink_strength = cv2.GaussianBlur(ink_strength, (0, 0), 0.28)
    paper = np.clip(252.0 + (gray - 242.0) * 0.06, 248.0, 255.0)
    lineart = paper * (1.0 - ink_strength) + 12.0 * ink_strength
    output = cv2.cvtColor(np.clip(lineart, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    ok, encoded = cv2.imencode(args.output.suffix.lower() or ".png", output)
    if not ok:
        raise SystemExit(f"cannot encode image: {args.output}")
    encoded.tofile(args.output)
    print(args.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`;

const SYNTH_VOICE_PY = `#!/usr/bin/env python3
from __future__ import annotations

import argparse
import asyncio
import json
import subprocess
import sys
from pathlib import Path

import edge_tts


async def synth(text: str, voice: dict, out: Path) -> None:
    communicate = edge_tts.Communicate(
        text,
        voice.get("name", "zh-CN-XiaoxiaoNeural"),
        rate=voice.get("rate", "+0%"),
        volume=voice.get("volume", "+0%"),
    )
    await communicate.save(str(out))


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True)


def capture(cmd: list[str]) -> str:
    proc = subprocess.run(cmd, text=True, capture_output=True, check=True)
    return (proc.stdout or proc.stderr).strip()


def audio_duration(path: Path) -> float:
    output = capture([
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(path),
    ])
    return max(0.05, float(output))


def scene_float(scene: dict, key: str, default: float) -> float:
    try:
        return max(0.0, float(scene.get(key, default)))
    except (TypeError, ValueError):
        return default


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("story_json", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    story = json.loads(args.story_json.read_text(encoding="utf-8"))
    temp = args.output.parent / "_voice_parts"
    temp.mkdir(parents=True, exist_ok=True)
    voice = story.get("voice", {})
    fixed_files: list[Path] = []
    total_duration = 0.0
    scenes = story.get("scenes", [])
    for index, scene in enumerate(scenes, 1):
        text = scene.get("narration") or "".join(scene.get("caption_lines", []))
        raw = temp / f"scene-{index:02d}.mp3"
        normalized = temp / f"scene-{index:02d}-raw.wav"
        fixed = temp / f"scene-{index:02d}.wav"
        asyncio.run(synth(text, voice, raw))
        run(["ffmpeg", "-y", "-i", str(raw), "-ar", "48000", "-ac", "2", str(normalized)])
        spoken_duration = audio_duration(normalized)
        pre_pause = max(0.02, scene_float(scene, "breath_before", 0.25 if index == 1 else 0.18))
        post_pause = max(0.02, scene_float(scene, "breath_after", 1.1 if index == len(scenes) else 0.55))
        original_duration = scene_float(scene, "duration", 5.0)
        duration = round(max(original_duration, pre_pause + spoken_duration + post_pause + 0.12), 2)
        scene["duration"] = duration
        scene["voice_timing"] = {
            "pre_pause": round(pre_pause, 2),
            "spoken_duration": round(spoken_duration, 2),
            "post_pause": round(post_pause, 2),
        }
        total_duration += duration
        silence = "anullsrc=channel_layout=stereo:sample_rate=48000"
        run([
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-t",
            f"{pre_pause:.3f}",
            "-i",
            silence,
            "-i",
            str(normalized),
            "-f",
            "lavfi",
            "-t",
            f"{post_pause:.3f}",
            "-i",
            silence,
            "-filter_complex",
            f"[0:a][1:a][2:a]concat=n=3:v=0:a=1,apad,atrim=0:{duration:.3f}[out]",
            "-map",
            "[out]",
            str(fixed),
        ])
        fixed_files.append(fixed)
    story["duration"] = round(total_duration, 2)
    args.story_json.write_text(json.dumps(story, ensure_ascii=False, indent=2), encoding="utf-8")
    concat_file = temp / "concat.txt"
    concat_file.write_text("\\n".join(f"file '{path.resolve().as_posix()}'" for path in fixed_files), encoding="utf-8")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_file), "-c:a", "pcm_s16le", str(args.output)])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`;

const MIX_AUDIO_PY = `#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("story_json", type=Path)
    parser.add_argument("video", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--narration", type=Path)
    args = parser.parse_args()
    story = json.loads(args.story_json.read_text(encoding="utf-8"))
    bgm = Path(story.get("bgm", ""))
    inputs = ["-i", str(args.video)]
    filters = []
    audio_labels = []
    input_index = 1
    if args.narration and args.narration.is_file():
        inputs += ["-i", str(args.narration)]
        filters.append(f"[{input_index}:a]volume={float(story.get('narration_volume', 1.0))}[nar]")
        audio_labels.append("[nar]")
        input_index += 1
    if bgm.is_file():
        inputs += ["-stream_loop", "-1", "-i", str(bgm)]
        filters.append(f"[{input_index}:a]volume={float(story.get('bgm_volume', 0.25))},atrim=0:{float(story.get('duration', 40))}[bgm]")
        audio_labels.append("[bgm]")
    cmd = ["ffmpeg", "-y", *inputs]
    if audio_labels:
        filters.append("".join(audio_labels) + f"amix=inputs={len(audio_labels)}:duration=first:dropout_transition=1[aout]")
        cmd += ["-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-shortest", str(args.output)]
    else:
        cmd += ["-c", "copy", str(args.output)]
    subprocess.run(cmd, check=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`;

const BUILD_STORY_PY = `#!/usr/bin/env python3
from __future__ import annotations

import argparse
import html
import json
from pathlib import Path


def esc(value: object) -> str:
    return html.escape(str(value), quote=True)


def check_assets(story: dict, base: Path) -> None:
    missing = []
    for scene in story.get("scenes", []):
        for key in ("line_image", "color_image"):
            path = scene.get(key)
            if path and not (base / path).is_file():
                missing.append(path)
    if missing:
        raise SystemExit("missing assets: " + ", ".join(missing))


def scene_html(scene: dict, start: float, width: int, height: int) -> str:
    sid = esc(scene["id"])
    lines = "".join(f"<span>{esc(line)}</span>" for line in scene.get("caption_lines", []))
    return f'''<section id="{sid}" class="scene">
  <div class="caption">{lines}</div>
  <svg viewBox="0 0 {width} {height}" class="art">
    <defs>
      <mask id="{sid}-line"><rect width="{width}" height="{height}" fill="#000"/><rect class="line-mask" width="{width}" height="{height}" fill="#fff"/></mask>
      <mask id="{sid}-color"><rect width="{width}" height="{height}" fill="#000"/><rect class="color-mask" width="{width}" height="{height}" fill="#fff"/></mask>
    </defs>
    <image href="{esc(scene["line_image"])}" width="{width}" height="{height}" preserveAspectRatio="xMidYMid slice" mask="url(#{sid}-line)"/>
    <image href="{esc(scene["color_image"])}" width="{width}" height="{height}" preserveAspectRatio="xMidYMid slice" mask="url(#{sid}-color)"/>
  </svg>
</section>'''


def build(story: dict) -> str:
    width = int(story.get("width", 720))
    height = int(story.get("height", 960))
    duration = float(story.get("duration", 40))
    starts = []
    cursor = 0.0
    scenes = []
    for scene in story.get("scenes", []):
        starts.append(cursor)
        scenes.append(scene_html(scene, cursor, width, height))
        cursor += float(scene.get("duration", 5))
    ids = json.dumps(["#" + scene["id"] for scene in story.get("scenes", [])], ensure_ascii=False)
    starts_json = json.dumps(starts)
    durations_json = json.dumps([float(scene.get("duration", 5)) for scene in story.get("scenes", [])])
    pre_pauses_json = json.dumps([float(scene.get("breath_before", 0.18)) for scene in story.get("scenes", [])])
    post_pauses_json = json.dumps([float(scene.get("breath_after", 0.55)) for scene in story.get("scenes", [])])
    return f'''<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{esc(story.get("title", "手绘故事"))}</title>
<style>
@font-face {{ font-family: 'HanddrawCaption'; src: local('Kaiti SC'), local('KaiTi'), local('STKaiti'); }}
* {{ box-sizing: border-box; }}
html, body {{ margin: 0; width: 100%; height: 100%; overflow: hidden; background: #fbfaf6; }}
#root {{ position: relative; width: {width}px; height: {height}px; overflow: hidden; background: #fbfaf6; }}
.scene {{ position: absolute; inset: 0; opacity: 0; overflow: hidden; background: #fbfaf6; filter: blur(0px); }}
.art {{ position: absolute; inset: 0; width: {width}px; height: {height}px; }}
.caption {{ position: absolute; z-index: 5; left: 46px; top: 42px; width: {width - 92}px; color: #24211d; font-family: HanddrawCaption, serif; font-size: {float(story.get("caption_font_size", 30))}px; font-weight: 700; line-height: 1.45; }}
.caption span {{ display: block; opacity: 0; }}
.line-mask, .color-mask {{ transform-origin: 0 50%; transform-box: fill-box; }}
</style>
</head>
<body>
<div id="root" data-composition-id="{esc(story.get("composition_id", "handdraw-story-video"))}" data-start="0" data-duration="{duration}" data-width="{width}" data-height="{height}">
{chr(10).join(scenes)}
</div>
<script src="assets/vendor/gsap.min.js"></script>
<script>
window.__timelines = window.__timelines || {{}};
const tl = gsap.timeline({{ paused: true }});
const scenes = {ids};
const starts = {starts_json};
const durations = {durations_json};
const prePauses = {pre_pauses_json};
const postPauses = {post_pauses_json};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
scenes.forEach((id, index) => {{
  const start = starts[index];
  const sceneDuration = durations[index];
  const prePause = prePauses[index] || 0;
  const postPause = postPauses[index] || 0;
  const el = document.getElementById(id.slice(1));
  if (index === 0) {{
    tl.fromTo(el, {{ opacity: 0, filter: "blur(10px)" }}, {{ opacity: 1, filter: "blur(0px)", duration: 0.48, ease: "sine.inOut" }}, start + 0.08);
  }} else {{
    const prev = document.getElementById(scenes[index - 1].slice(1));
    tl.to(prev, {{ opacity: 0, filter: "blur(12px)", duration: 0.62, ease: "sine.inOut" }}, start - 0.42);
    tl.fromTo(el, {{ opacity: 0, filter: "blur(12px)" }}, {{ opacity: 1, filter: "blur(0px)", duration: 0.62, ease: "sine.inOut" }}, start - 0.36);
  }}
  const readStart = start + prePause + 0.16;
  const lineStart = start + prePause + 0.48;
  const lineDuration = clamp(sceneDuration * 0.28, 1.15, 1.85);
  const colorStart = Math.min(start + sceneDuration - postPause - 2.2, lineStart + lineDuration + 0.2);
  const colorDuration = clamp(sceneDuration - postPause - (colorStart - start) - 0.55, 1.35, 2.6);
  tl.fromTo(el.querySelectorAll(".caption span"), {{ opacity: 0, x: -8 }}, {{ opacity: 1, x: 0, duration: 0.34, stagger: 0.2, ease: "power2.out" }}, readStart);
  tl.fromTo(el.querySelector(".line-mask"), {{ scaleX: 0 }}, {{ scaleX: 1, duration: lineDuration, ease: "power1.inOut" }}, lineStart);
  tl.fromTo(el.querySelector(".color-mask"), {{ scaleX: 0 }}, {{ scaleX: 1, duration: colorDuration, ease: "none" }}, colorStart);
  if (index === scenes.length - 1) {{
    tl.to(el, {{ opacity: 0, filter: "blur(8px)", duration: 0.8, ease: "sine.inOut" }}, start + sceneDuration - 0.85);
  }}
}});
window.__timelines["{esc(story.get("composition_id", "handdraw-story-video"))}"] = tl;
</script>
</body>
</html>'''


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("story_json", type=Path)
    parser.add_argument("output_html", type=Path)
    parser.add_argument("--check-assets", action="store_true")
    args = parser.parse_args()
    story = json.loads(args.story_json.read_text(encoding="utf-8"))
    if args.check_assets:
        check_assets(story, args.output_html.parent)
    args.output_html.parent.mkdir(parents=True, exist_ok=True)
    args.output_html.write_text(build(story), encoding="utf-8")
    print(args.output_html)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`;

const RENDER_PY = `#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path


def run(cmd: list[str]) -> None:
    print("+", " ".join(cmd))
    subprocess.run(cmd, check=True)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("story_json", type=Path)
    parser.add_argument("--output", type=Path, default=Path("renders/final.mp4"))
    args = parser.parse_args()
    root = args.story_json.resolve().parent
    story = json.loads(args.story_json.read_text(encoding="utf-8"))
    for scene in story.get("scenes", []):
        color = root / scene["color_image"]
        line = root / scene["line_image"]
        if not line.is_file():
            run([sys.executable, str(root / "scripts" / "make_lineart.py"), str(color), str(line)])
    vendor = root / "assets" / "vendor"
    vendor.mkdir(parents=True, exist_ok=True)
    gsap = root / "node_modules" / "gsap" / "dist" / "gsap.min.js"
    if not gsap.is_file():
        run(["npm", "install"])
    shutil.copyfile(gsap, vendor / "gsap.min.js")
    renders = root / "renders"
    renders.mkdir(parents=True, exist_ok=True)
    narration = renders / "narration.wav"
    if story.get("voice_enabled", True):
        run([sys.executable, str(root / "scripts" / "synth_voice.py"), str(args.story_json), str(narration)])
        story = json.loads(args.story_json.read_text(encoding="utf-8"))
    html = root / "index.html"
    run([sys.executable, str(root / "scripts" / "build_story.py"), str(args.story_json), str(html), "--check-assets"])
    silent_video = renders / "video.mp4"
    run(["npx", "hyperframes", "render", ".", "--output", str(silent_video), "--workers", "1"])
    run([sys.executable, str(root / "scripts" / "mix_audio.py"), str(args.story_json), str(silent_video), str(args.output), "--narration", str(narration)])
    print(f"created {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`;
