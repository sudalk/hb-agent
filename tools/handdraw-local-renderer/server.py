#!/usr/bin/env python3
"""Local web renderer for hand-drawn story video project packages.

This server intentionally uses only Python's standard library. Uploaded
project.zip files are extracted into a local runs directory, then rendered by
the project's own scripts/render.py so TTS, line-art extraction, HyperFrames,
FFmpeg, and final MP4 creation all happen on this machine.
"""

from __future__ import annotations

import argparse
import html
import json
import mimetypes
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
import uuid
import zipfile
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse


APP_DIR = Path(__file__).resolve().parent
DEFAULT_RUNS_DIR = APP_DIR / "runs"
MAX_UPLOAD_BYTES = 800 * 1024 * 1024


class Job:
    def __init__(self, job_id: str, root: Path) -> None:
        self.id = job_id
        self.root = root
        self.package_path = root / "project.zip"
        self.project_dir = root / "project"
        self.status = "uploaded"
        self.created_at = time.time()
        self.started_at: float | None = None
        self.finished_at: float | None = None
        self.error: str | None = None
        self.story: dict[str, Any] | None = None
        self.final_video: Path | None = None
        self.logs: list[str] = []
        self.lock = threading.Lock()

    def log(self, message: str) -> None:
        stamp = time.strftime("%H:%M:%S")
        with self.lock:
            self.logs.append(f"[{stamp}] {message}")
            self.logs = self.logs[-1000:]

    def snapshot(self) -> dict[str, Any]:
        with self.lock:
            return {
                "id": self.id,
                "status": self.status,
                "createdAt": self.created_at,
                "startedAt": self.started_at,
                "finishedAt": self.finished_at,
                "error": self.error,
                "story": self.story,
                "logs": self.logs,
                "finalVideo": f"/api/jobs/{self.id}/video" if self.final_video and self.final_video.is_file() else None,
                "downloadUrl": f"/api/jobs/{self.id}/download" if self.final_video and self.final_video.is_file() else None,
            }


class AppState:
    def __init__(self, runs_dir: Path) -> None:
        self.runs_dir = runs_dir
        self.jobs: dict[str, Job] = {}
        self.lock = threading.Lock()
        self.restore_existing_jobs()

    def add(self, job: Job) -> None:
        with self.lock:
            self.jobs[job.id] = job

    def get(self, job_id: str) -> Job | None:
        with self.lock:
            return self.jobs.get(job_id)

    def restore_existing_jobs(self) -> None:
        if not self.runs_dir.exists():
            return
        for root in self.runs_dir.iterdir():
            if not root.is_dir():
                continue
            project_dir = root / "project"
            story_path = project_dir / "story.json"
            if not story_path.is_file():
                continue
            job = Job(root.name, root)
            job.project_dir = project_dir
            try:
                job.story = json.loads(story_path.read_text(encoding="utf-8"))
            except Exception as exc:
                job.error = str(exc)
                job.status = "failed"
            final_video = locate_final_video(project_dir)
            if final_video:
                job.final_video = final_video
                job.status = "done"
                job.log(f"已恢复任务，找到视频：{final_video}")
            elif not job.error:
                job.status = "uploaded"
                job.log("已恢复任务，可重新开始渲染")
            self.jobs[job.id] = job


STATE: AppState


def json_bytes(data: Any) -> bytes:
    return json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")


def safe_extract(zip_path: Path, destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as archive:
        for info in archive.infolist():
            target = (destination / info.filename).resolve()
            if not str(target).startswith(str(destination.resolve()) + os.sep):
                raise ValueError(f"unsafe zip entry: {info.filename}")
            if info.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, target.open("wb") as output:
                shutil.copyfileobj(source, output)


def load_story(project_dir: Path) -> dict[str, Any]:
    story_path = project_dir / "story.json"
    if not story_path.is_file():
        candidates = list(project_dir.glob("*/story.json"))
        if candidates:
            story_path = candidates[0]
        else:
            raise ValueError("工程包里没有 story.json")
    if story_path.parent != project_dir:
        nested_dir = story_path.parent
        for child in nested_dir.iterdir():
            shutil.move(str(child), str(project_dir / child.name))
        try:
            nested_dir.rmdir()
        except OSError:
            pass
        story_path = project_dir / "story.json"
    data = json.loads(story_path.read_text(encoding="utf-8"))
    scenes = data.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        raise ValueError("story.json 缺少 scenes")
    apply_story_defaults(data)
    story_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data


def apply_story_defaults(story: dict[str, Any]) -> None:
    scenes = story.get("scenes")
    if not isinstance(scenes, list):
        return
    story.setdefault("pacing", {
        "mode": "breathing-story",
        "min_silence_between_scenes": 0.45,
        "extend_scene_to_fit_voice": True,
    })
    for index, scene in enumerate(scenes):
        if not isinstance(scene, dict):
            continue
        scene.setdefault("story_beat", f"第 {index + 1} 幕")
        scene.setdefault("connection_to_previous", "" if index == 0 else "承接上一幕的人物、地点或道具继续推进。")
        scene.setdefault("breath_before", 0.25 if index == 0 else 0.18)
        scene.setdefault("breath_after", 1.1 if index == len(scenes) - 1 else 0.55)


def command_exists(name: str) -> bool:
    return shutil.which(name) is not None


def dependency_report() -> dict[str, Any]:
    report = {
        "python": sys.version.split()[0],
        "node": run_capture(["node", "--version"]) if command_exists("node") else None,
        "npm": run_capture(["npm", "--version"]) if command_exists("npm") else None,
        "ffmpeg": run_capture(["ffmpeg", "-version"], first_line=True) if command_exists("ffmpeg") else None,
        "edgeTts": module_available("edge_tts"),
        "dashscope": module_available("dashscope"),
        "dashscopeKey": bool(os.environ.get("DASHSCOPE_API_KEY", "").strip()),
        "opencv": module_available("cv2"),
    }
    report["ready"] = bool(report["node"] and report["npm"] and report["ffmpeg"])
    return report


def module_available(name: str) -> bool:
    proc = subprocess.run(
        [sys.executable, "-c", f"import {name}"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return proc.returncode == 0


def run_capture(cmd: list[str], first_line: bool = False) -> str | None:
    try:
        proc = subprocess.run(cmd, text=True, capture_output=True, timeout=8)
    except Exception:
        return None
    output = (proc.stdout or proc.stderr).strip()
    if first_line:
        output = output.splitlines()[0] if output else ""
    return output or None


def run_logged(job: Job, cmd: list[str], cwd: Path) -> None:
    job.log("+ " + " ".join(cmd))
    proc = subprocess.Popen(
        cmd,
        cwd=str(cwd),
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=1,
    )
    assert proc.stdout is not None
    for line in proc.stdout:
        job.log(line.rstrip())
    code = proc.wait()
    if code != 0:
        raise RuntimeError(f"命令失败，退出码 {code}: {' '.join(cmd)}")


def install_dependencies(job: Job) -> None:
    requirements = job.project_dir / "requirements.txt"
    if requirements.is_file():
        run_logged(job, [sys.executable, "-m", "pip", "install", "-r", str(requirements)], job.project_dir)
    package_json = job.project_dir / "package.json"
    node_modules = job.project_dir / "node_modules"
    has_hyperframes = (node_modules / "hyperframes").exists() or (node_modules / ".bin" / "hyperframes").exists()
    has_gsap = (node_modules / "gsap" / "dist" / "gsap.min.js").is_file()
    if package_json.is_file() and has_hyperframes and has_gsap:
        job.log("npm 依赖已存在，跳过 npm install")
    elif package_json.is_file():
        run_logged(job, ["npm", "install", "--no-audit", "--no-fund", "--progress=false"], job.project_dir)


def append_requirement(project_dir: Path, package: str) -> None:
    requirements = project_dir / "requirements.txt"
    existing = requirements.read_text(encoding="utf-8") if requirements.is_file() else ""
    names = [line.split("==", 1)[0].split(">=", 1)[0].strip().lower() for line in existing.splitlines()]
    if package.lower() not in names:
        with requirements.open("a", encoding="utf-8") as handle:
            if existing and not existing.endswith("\n"):
                handle.write("\n")
            handle.write(package + "\n")


def configure_tts_provider(
    job: Job,
    provider: str,
    model: str,
    voice: str,
    language_type: str,
    instructions: str,
) -> None:
    if provider != "qwen":
        job.log("使用工程包内置 TTS 脚本")
        return
    story_path = job.project_dir / "story.json"
    story = json.loads(story_path.read_text(encoding="utf-8"))
    story["voice_enabled"] = True
    story["voice"] = {
        "provider": "qwen",
        "model": model,
        "name": voice,
        "language_type": language_type,
        "instructions": instructions,
    }
    apply_story_defaults(story)
    story_path.write_text(json.dumps(story, ensure_ascii=False, indent=2), encoding="utf-8")
    synth_path = job.project_dir / "scripts" / "synth_voice.py"
    synth_path.parent.mkdir(parents=True, exist_ok=True)
    synth_path.write_text(QWEN_SYNTH_VOICE_PY, encoding="utf-8")
    append_requirement(job.project_dir, "dashscope")
    job.story = story
    job.log(f"已启用 Qwen TTS：{model} / {voice}")


def patch_project_render_script(job: Job) -> None:
    render_script = job.project_dir / "scripts" / "render.py"
    if not render_script.is_file():
        return
    text = render_script.read_text(encoding="utf-8")
    old = '''    hyperframes = root / "hyperframes"
    html = hyperframes / "index.html"
    html.parent.mkdir(parents=True, exist_ok=True)
    run([sys.executable, str(root / "scripts" / "build_story.py"), str(args.story_json), str(html), "--check-assets"])
    renders = root / "renders"
    renders.mkdir(parents=True, exist_ok=True)
    silent_video = renders / "video.mp4"
    run(["npx", "hyperframes", "render", str(html), "--output", str(silent_video), "--workers", "1"])
'''
    new = '''    html = root / "index.html"
    run([sys.executable, str(root / "scripts" / "build_story.py"), str(args.story_json), str(html), "--check-assets"])
    renders = root / "renders"
    renders.mkdir(parents=True, exist_ok=True)
    silent_video = renders / "video.mp4"
    run(["npx", "hyperframes", "render", str(html), "--output", str(silent_video), "--workers", "1"])
'''
    if old in text:
        render_script.write_text(text.replace(old, new), encoding="utf-8")
        text = render_script.read_text(encoding="utf-8")
        job.log("已修正 render.py 资源路径：在工程根目录生成 index.html")
    if 'run(["npx", "hyperframes", "render", str(html), "--output", str(silent_video), "--workers", "1"])' in text:
        render_script.write_text(
            text.replace(
                'run(["npx", "hyperframes", "render", str(html), "--output", str(silent_video), "--workers", "1"])',
                'run(["npx", "hyperframes", "render", ".", "--output", str(silent_video), "--workers", "1"])',
            ),
            encoding="utf-8",
        )
        job.log("已修正 render.py：HyperFrames render 使用工程目录")
    text = render_script.read_text(encoding="utf-8")
    old_order = '''    html = root / "index.html"
    run([sys.executable, str(root / "scripts" / "build_story.py"), str(args.story_json), str(html), "--check-assets"])
    renders = root / "renders"
    renders.mkdir(parents=True, exist_ok=True)
    silent_video = renders / "video.mp4"
    run(["npx", "hyperframes", "render", ".", "--output", str(silent_video), "--workers", "1"])
    narration = renders / "narration.wav"
    if story.get("voice_enabled", True):
        run([sys.executable, str(root / "scripts" / "synth_voice.py"), str(args.story_json), str(narration)])
    run([sys.executable, str(root / "scripts" / "mix_audio.py"), str(args.story_json), str(silent_video), str(args.output), "--narration", str(narration)])
'''
    new_order = '''    renders = root / "renders"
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
'''
    if old_order in text:
        render_script.write_text(text.replace(old_order, new_order), encoding="utf-8")
        job.log("已修正 render.py：先合成语音并回写节奏，再渲染画面")


def patch_project_build_story_script(job: Job) -> None:
    build_script = job.project_dir / "scripts" / "build_story.py"
    if not build_script.is_file():
        return
    text = build_script.read_text(encoding="utf-8")
    changed = False
    if "pre_pauses_json" not in text:
        text = text.replace(
            '    durations_json = json.dumps([float(scene.get("duration", 5)) for scene in story.get("scenes", [])])\n',
            '    durations_json = json.dumps([float(scene.get("duration", 5)) for scene in story.get("scenes", [])])\n'
            '    pre_pauses_json = json.dumps([float(scene.get("breath_before", 0.18)) for scene in story.get("scenes", [])])\n'
            '    post_pauses_json = json.dumps([float(scene.get("breath_after", 0.55)) for scene in story.get("scenes", [])])\n',
        )
        text = text.replace(
            'const durations = {durations_json};\n',
            'const durations = {durations_json};\n'
            'const prePauses = {pre_pauses_json};\n'
            'const postPauses = {post_pauses_json};\n'
            'const clamp = (value, min, max) => Math.max(min, Math.min(max, value));\n',
        )
        changed = True
    if 'class="scene" data-start' in text:
        text = text.replace(
            'return f\'\'\'<section id="{sid}" class="scene" data-start="{start}" data-duration="{float(scene.get("duration", 5))}">',
            'return f\'\'\'<section id="{sid}" class="scene">',
        )
        changed = True
    if "HanddrawCaption" not in text:
        text = text.replace(
            '<style>\n',
            "<style>\n@font-face {{ font-family: 'HanddrawCaption'; src: local('Kaiti SC'), local('KaiTi'), local('STKaiti'); }}\n",
        )
        text = text.replace(
            'font-family: KaiTi, STKaiti, serif;',
            'font-family: HanddrawCaption, serif;',
        )
        changed = True
    if 'filter: blur(0px)' not in text:
        text = text.replace(
            '.scene {{ position: absolute; inset: 0; opacity: 0; overflow: hidden; }}',
            '.scene {{ position: absolute; inset: 0; opacity: 0; overflow: hidden; background: #fbfaf6; filter: blur(0px); }}',
        )
        changed = True
    old_timeline = '''  const el = document.getElementById(id.slice(1));
  tl.to(el, {{ opacity: 1, duration: 0.16 }}, start + 0.04);
  tl.fromTo(el.querySelectorAll(".caption span"), {{ opacity: 0, x: -8 }}, {{ opacity: 1, x: 0, duration: 0.28, stagger: 0.18 }}, start + 0.16);
  tl.fromTo(el.querySelector(".line-mask"), {{ scaleX: 0 }}, {{ scaleX: 1, duration: 1.25, ease: "power1.inOut" }}, start + 0.55);
  tl.fromTo(el.querySelector(".color-mask"), {{ scaleX: 0 }}, {{ scaleX: 1, duration: 2.15, ease: "none" }}, start + 2.15);
  tl.to(el, {{ opacity: 0, duration: 0.20 }}, start + sceneDuration - 0.22);
'''
    new_timeline = '''  const prePause = prePauses[index] || 0;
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
'''
    if old_timeline in text:
        text = text.replace(old_timeline, new_timeline)
        changed = True
    if changed:
        build_script.write_text(text, encoding="utf-8")
        job.log("已修正 build_story.py：加入气口、柔和转场和按语音长度的画面节奏")


def locate_final_video(project_dir: Path) -> Path | None:
    preferred = [
        project_dir / "renders" / "final.mp4",
        project_dir / "final.mp4",
        project_dir / "renders" / "story.mp4",
    ]
    for path in preferred:
        if path.is_file():
            return path
    videos = sorted(project_dir.glob("**/*.mp4"), key=lambda item: item.stat().st_mtime, reverse=True)
    return videos[0] if videos else None


def render_job(
    job: Job,
    install: bool,
    tts_provider: str,
    qwen_model: str,
    qwen_voice: str,
    qwen_language_type: str,
    qwen_instructions: str,
) -> None:
    with job.lock:
        if job.status == "running":
            return
        job.status = "running"
        job.started_at = time.time()
        job.finished_at = None
        job.error = None
        job.final_video = None
    try:
        configure_tts_provider(
            job,
            tts_provider,
            qwen_model,
            qwen_voice,
            qwen_language_type,
            qwen_instructions,
        )
        patch_project_render_script(job)
        patch_project_build_story_script(job)
        if install:
            install_dependencies(job)
        render_script = job.project_dir / "scripts" / "render.py"
        if not render_script.is_file():
            raise RuntimeError("工程包缺少 scripts/render.py")
        if not command_exists("ffmpeg"):
            raise RuntimeError("本机没有找到 ffmpeg，请先安装 FFmpeg")
        if not command_exists("node") or not command_exists("npm"):
            raise RuntimeError("本机没有找到 Node.js/npm，请先安装 Node.js")
        if tts_provider == "qwen" and not os.environ.get("DASHSCOPE_API_KEY", "").strip():
            raise RuntimeError("使用 Qwen TTS 需要先设置环境变量 DASHSCOPE_API_KEY")
        run_logged(job, [sys.executable, str(render_script), "story.json"], job.project_dir)
        final_video = locate_final_video(job.project_dir)
        if not final_video:
            raise RuntimeError("渲染结束了，但没有找到 MP4 产物")
        with job.lock:
            job.final_video = final_video
            job.status = "done"
            job.finished_at = time.time()
        job.log(f"视频已生成：{final_video}")
    except Exception as exc:
        with job.lock:
            job.status = "failed"
            job.error = str(exc)
            job.finished_at = time.time()
        job.log(f"失败：{exc}")


def parse_multipart(body: bytes, content_type: str) -> tuple[dict[str, str], dict[str, tuple[str, bytes]]]:
    marker = "boundary="
    if marker not in content_type:
        raise ValueError("缺少 multipart boundary")
    boundary = content_type.split(marker, 1)[1].strip().strip('"')
    boundary_bytes = ("--" + boundary).encode("utf-8")
    fields: dict[str, str] = {}
    files: dict[str, tuple[str, bytes]] = {}
    for part in body.split(boundary_bytes):
        part = part.strip(b"\r\n")
        if not part or part == b"--":
            continue
        headers_raw, _, payload = part.partition(b"\r\n\r\n")
        headers = headers_raw.decode("utf-8", errors="replace").split("\r\n")
        disposition = ""
        for header in headers:
            if header.lower().startswith("content-disposition:"):
                disposition = header
                break
        name = disposition_param(disposition, "name")
        filename = disposition_param(disposition, "filename")
        if not name:
            continue
        if payload.endswith(b"\r\n"):
            payload = payload[:-2]
        if filename is not None:
            files[name] = (filename, payload)
        else:
            fields[name] = payload.decode("utf-8", errors="replace")
    return fields, files


def disposition_param(header: str, key: str) -> str | None:
    token = key + '="'
    if token not in header:
        return None
    return header.split(token, 1)[1].split('"', 1)[0]


class Handler(BaseHTTPRequestHandler):
    server_version = "HanddrawLocalRenderer/0.1"

    def do_HEAD(self) -> None:
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if path == "/":
            self.send_html(INDEX_HTML)
            return
        if path == "/api/health":
            self.send_json({"ok": True, "data": dependency_report()})
            return
        if path.startswith("/api/jobs/"):
            self.handle_job_get(path)
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/projects":
            self.handle_upload()
            return
        if parsed.path.startswith("/api/jobs/") and parsed.path.endswith("/render"):
            self.handle_render(parsed.path)
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def log_message(self, fmt: str, *args: Any) -> None:
        sys.stderr.write("[%s] %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def read_body(self) -> bytes:
        length = int(self.headers.get("content-length", "0"))
        if length > MAX_UPLOAD_BYTES:
            raise ValueError("上传文件太大")
        return self.rfile.read(length)

    def handle_upload(self) -> None:
        try:
            body = self.read_body()
            content_type = self.headers.get("content-type", "")
            _fields, files = parse_multipart(body, content_type)
            if "file" not in files:
                raise ValueError("没有收到工程包文件")
            filename, data = files["file"]
            if not filename.endswith(".zip"):
                raise ValueError("请上传 project.zip")
            job_id = uuid.uuid4().hex[:12]
            job_root = STATE.runs_dir / job_id
            project_dir = job_root / "project"
            job_root.mkdir(parents=True, exist_ok=True)
            job = Job(job_id, job_root)
            job.package_path.write_bytes(data)
            job.log(f"已上传：{filename} ({len(data) / 1024 / 1024:.1f} MB)")
            safe_extract(job.package_path, project_dir)
            job.story = load_story(project_dir)
            job.log(f"已读取 story.json：{job.story.get('title', '未命名')}，{len(job.story.get('scenes', []))} 幕")
            STATE.add(job)
            self.send_json({"ok": True, "data": job.snapshot()})
        except Exception as exc:
            self.send_json({"ok": False, "error": {"message": str(exc)}}, status=400)

    def handle_render(self, path: str) -> None:
        job_id = path.split("/")[3]
        job = STATE.get(job_id)
        if not job:
            self.send_json({"ok": False, "error": {"message": "任务不存在"}}, status=404)
            return
        params = parse_qs(urlparse(self.path).query)
        install = params.get("install", ["1"])[0] != "0"
        tts_provider = params.get("tts", ["qwen"])[0]
        qwen_model = params.get("qwen_model", ["qwen3-tts-flash"])[0]
        qwen_voice = params.get("qwen_voice", ["Ethan"])[0]
        qwen_language_type = params.get("qwen_language_type", ["Chinese"])[0]
        qwen_instructions = params.get("qwen_instructions", [""])[0]
        thread = threading.Thread(
            target=render_job,
            args=(job, install, tts_provider, qwen_model, qwen_voice, qwen_language_type, qwen_instructions),
            daemon=True,
        )
        thread.start()
        self.send_json({"ok": True, "data": job.snapshot()})

    def handle_job_get(self, path: str) -> None:
        parts = path.strip("/").split("/")
        if len(parts) < 3:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        job = STATE.get(parts[2])
        if not job:
            self.send_json({"ok": False, "error": {"message": "任务不存在"}}, status=404)
            return
        if len(parts) == 3:
            self.send_json({"ok": True, "data": job.snapshot()})
            return
        if parts[3] in {"video", "download"}:
            self.send_file(job.final_video, download=parts[3] == "download")
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def send_json(self, data: Any, status: int = 200) -> None:
        payload = json_bytes(data)
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def send_html(self, markup: str) -> None:
        payload = markup.encode("utf-8")
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def send_file(self, path: Path | None, download: bool = False) -> None:
        if not path or not path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        mime = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        payload = path.read_bytes()
        self.send_response(200)
        self.send_header("content-type", mime)
        self.send_header("content-length", str(len(payload)))
        if download:
            self.send_header("content-disposition", f'attachment; filename="{html.escape(path.name)}"')
        self.end_headers()
        self.wfile.write(payload)


INDEX_HTML = r"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>手绘故事本地渲染器</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f8fafc; color: #0f172a; }
    header { border-bottom: 1px solid #e2e8f0; background: #f8fafc; }
    .wrap { max-width: 1180px; margin: 0 auto; padding: 22px 24px; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    h1 { margin: 0; font-size: 16px; letter-spacing: 0; }
    .muted { color: #64748b; font-size: 12px; }
    main { display: grid; grid-template-columns: 360px 1fr; gap: 18px; }
    section, aside { border: 1px solid #e2e8f0; border-radius: 8px; background: #f8fafc; padding: 16px; }
    .drop { display: grid; place-items: center; min-height: 190px; border: 1px dashed #94a3b8; border-radius: 8px; background: #f1f5f9; text-align: center; cursor: pointer; }
    .drop.drag { border-color: #0f172a; background: #e2e8f0; }
    input[type=file] { display: none; }
    button, .button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 36px; border-radius: 6px; border: 1px solid #cbd5e1; background: #fff; color: #0f172a; padding: 0 12px; font-size: 12px; font-weight: 600; cursor: pointer; text-decoration: none; }
    button.primary, .button.primary { border-color: #0f172a; background: #0f172a; color: #f8fafc; width: 100%; }
    button:disabled { opacity: .5; cursor: not-allowed; }
    label { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #475569; }
    .field { display: grid; gap: 6px; }
    .field span { font-size: 12px; font-weight: 600; color: #475569; }
    select, input[type=text] { width: 100%; height: 36px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; color: #0f172a; padding: 0 10px; font-size: 12px; }
    .grid { display: grid; gap: 12px; }
    .meta { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
    .cell { border: 1px solid #e2e8f0; border-radius: 6px; background: #fff; padding: 10px; }
    .cell b { display: block; font-size: 12px; }
    .cell span { color: #64748b; font-size: 11px; }
    .status { display: inline-flex; align-items: center; height: 24px; border-radius: 6px; padding: 0 8px; background: #e2e8f0; font-size: 11px; color: #334155; }
    .status.done { background: #dcfce7; color: #166534; }
    .status.failed { background: #fee2e2; color: #991b1b; }
    .status.running { background: #fef3c7; color: #92400e; }
    pre { min-height: 240px; max-height: 360px; overflow: auto; margin: 0; border: 1px solid #e2e8f0; border-radius: 8px; background: #020617; color: #cbd5e1; padding: 12px; font-size: 12px; line-height: 1.5; white-space: pre-wrap; }
    video { width: 100%; max-height: 520px; background: #020617; border-radius: 8px; border: 1px solid #e2e8f0; }
    .actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    .empty { display: grid; place-items: center; min-height: 300px; border: 1px dashed #cbd5e1; border-radius: 8px; color: #64748b; font-size: 13px; text-align: center; }
    @media (max-width: 900px) { main { grid-template-columns: 1fr; } .meta { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <header>
    <div class="wrap top">
      <div>
        <h1>手绘故事本地渲染器</h1>
        <div class="muted">上传图工坊工程包，在本机完成 TTS、线稿、渲染和混音</div>
      </div>
      <span id="health" class="status">检查环境中</span>
    </div>
  </header>

  <div class="wrap">
    <main>
      <aside class="grid">
        <input id="file" type="file" accept=".zip,application/zip" />
        <div id="drop" class="drop">
          <div>
            <b>上传 project.zip</b>
            <div class="muted" style="margin-top:6px">拖拽工程包到这里，或点击选择文件</div>
          </div>
        </div>
        <div class="grid">
          <label class="field">
            <span>TTS 引擎</span>
            <select id="tts">
              <option value="qwen">Qwen TTS（推荐中文）</option>
              <option value="project">工程包内置 TTS</option>
            </select>
          </label>
          <label class="field qwen">
            <span>Qwen 模型</span>
            <select id="qwenModel">
              <option value="qwen3-tts-flash">qwen3-tts-flash</option>
              <option value="qwen3-tts-instruct-flash">qwen3-tts-instruct-flash</option>
            </select>
          </label>
          <label class="field qwen">
            <span>Qwen 音色</span>
            <input id="qwenVoice" type="text" value="Ethan" />
          </label>
          <label class="field qwen">
            <span>语言类型</span>
            <input id="qwenLanguage" type="text" value="Chinese" />
          </label>
          <label class="field qwen">
            <span>风格指令</span>
            <input id="qwenInstructions" type="text" value="温暖、自然、克制，适合中文暖心故事旁白。" />
          </label>
        </div>
        <label><input id="install" type="checkbox" checked /> 渲染前自动安装 Python/npm 依赖</label>
        <button id="render" class="primary" disabled>开始生成视频</button>
        <div id="project" class="muted">还没有载入工程包</div>
      </aside>

      <section class="grid">
        <div>
          <div class="top">
            <div>
              <h1 id="title">等待工程包</h1>
              <div id="subtitle" class="muted">上传后会显示故事信息和渲染状态</div>
            </div>
            <span id="status" class="status">idle</span>
          </div>
          <div id="meta" class="meta"></div>
        </div>

        <div id="output" class="empty">生成完成后这里会显示视频预览和下载按钮</div>
        <pre id="logs"></pre>
      </section>
    </main>
  </div>

  <script>
    const fileInput = document.getElementById("file");
    const drop = document.getElementById("drop");
    const renderButton = document.getElementById("render");
    const installInput = document.getElementById("install");
    const ttsInput = document.getElementById("tts");
    const qwenModelInput = document.getElementById("qwenModel");
    const qwenVoiceInput = document.getElementById("qwenVoice");
    const qwenLanguageInput = document.getElementById("qwenLanguage");
    const qwenInstructionsInput = document.getElementById("qwenInstructions");
    const logs = document.getElementById("logs");
    const statusEl = document.getElementById("status");
    const titleEl = document.getElementById("title");
    const subtitleEl = document.getElementById("subtitle");
    const projectEl = document.getElementById("project");
    const outputEl = document.getElementById("output");
    const metaEl = document.getElementById("meta");
    const healthEl = document.getElementById("health");
    let currentJob = null;
    let pollTimer = null;

    function setStatus(value) {
      statusEl.textContent = value;
      statusEl.className = "status " + value;
    }

    function renderMeta(story) {
      if (!story) {
        metaEl.innerHTML = "";
        return;
      }
      const scenes = Array.isArray(story.scenes) ? story.scenes.length : 0;
      metaEl.innerHTML = [
        ["时长", `${story.duration || 0} 秒`],
        ["分镜", `${scenes} 幕`],
        ["配音", story.voice_enabled === false ? "关闭" : (story.voice?.name || "edge-tts")]
      ].map(([k, v]) => `<div class="cell"><span>${k}</span><b>${v}</b></div>`).join("");
    }

    function renderJob(job) {
      currentJob = job;
      setStatus(job.status);
      const story = job.story || {};
      titleEl.textContent = story.title || "未命名工程";
      subtitleEl.textContent = job.error ? job.error : `任务 ${job.id}`;
      projectEl.textContent = `工程目录：${job.id}`;
      logs.textContent = (job.logs || []).join("\n");
      logs.scrollTop = logs.scrollHeight;
      renderMeta(story);
      renderButton.disabled = job.status === "running";
      if (job.finalVideo) {
        outputEl.className = "";
        outputEl.innerHTML = `<video controls src="${job.finalVideo}"></video><div class="actions"><a class="button primary" href="${job.downloadUrl}">下载 final.mp4</a></div>`;
      }
    }

    async function checkHealth() {
      const res = await fetch("/api/health");
      const json = await res.json();
      const data = json.data;
      healthEl.textContent = data.ready ? "基础环境可用" : "缺少 Node/npm/FFmpeg";
      if (data.ready && !data.dashscopeKey) healthEl.textContent = "基础环境可用，Qwen 需 DASHSCOPE_API_KEY";
      healthEl.className = "status " + (data.ready && (ttsInput.value !== "qwen" || data.dashscopeKey) ? "done" : data.ready ? "running" : "failed");
    }

    async function upload(file) {
      const form = new FormData();
      form.append("file", file);
      logs.textContent = "上传中...";
      const res = await fetch("/api/projects", { method: "POST", body: form });
      const json = await res.json();
      if (!json.ok) {
        logs.textContent = json.error?.message || "上传失败";
        return;
      }
      renderJob(json.data);
    }

    async function startRender() {
      if (!currentJob) return;
      renderButton.disabled = true;
      const install = installInput.checked ? "1" : "0";
      const params = new URLSearchParams({
        install,
        tts: ttsInput.value,
        qwen_model: qwenModelInput.value,
        qwen_voice: qwenVoiceInput.value,
        qwen_language_type: qwenLanguageInput.value,
        qwen_instructions: qwenInstructionsInput.value
      });
      await fetch(`/api/jobs/${currentJob.id}/render?${params.toString()}`, { method: "POST" });
      startPolling();
    }

    async function poll() {
      if (!currentJob) return;
      const res = await fetch(`/api/jobs/${currentJob.id}`);
      const json = await res.json();
      if (json.ok) {
        renderJob(json.data);
        if (json.data.status === "done" || json.data.status === "failed") {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      }
    }

    function startPolling() {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(poll, 1500);
      poll();
    }

    drop.addEventListener("click", () => fileInput.click());
    drop.addEventListener("dragover", (event) => { event.preventDefault(); drop.classList.add("drag"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
    drop.addEventListener("drop", (event) => {
      event.preventDefault();
      drop.classList.remove("drag");
      const file = event.dataTransfer.files[0];
      if (file) upload(file);
    });
    fileInput.addEventListener("change", () => {
      const file = fileInput.files[0];
      if (file) upload(file);
    });
    renderButton.addEventListener("click", startRender);
    ttsInput.addEventListener("change", () => {
      document.querySelectorAll(".qwen").forEach((el) => {
        el.style.display = ttsInput.value === "qwen" ? "grid" : "none";
      });
      checkHealth();
    });
    checkHealth();
  </script>
</body>
</html>
"""


QWEN_SYNTH_VOICE_PY = r'''#!/usr/bin/env python3
from __future__ import annotations

import argparse
import base64
import json
import os
import subprocess
from pathlib import Path
from typing import Any
from urllib.request import urlopen


def synthesize_with_qwen(
    text: str,
    api_key: str,
    voice: str,
    language_type: str,
    model: str,
    instructions: str,
) -> bytes:
    try:
        import dashscope
    except ImportError as exc:
        raise RuntimeError("未安装 dashscope。请运行: pip install dashscope") from exc

    dashscope.base_http_api_url = "https://dashscope.aliyuncs.com/api/v1"
    kwargs: dict[str, Any] = {
        "model": model,
        "api_key": api_key,
        "text": text,
        "voice": voice,
        "language_type": language_type,
        "stream": False,
    }
    if instructions:
        kwargs["instructions"] = instructions

    response = dashscope.MultiModalConversation.call(**kwargs)
    if response.status_code != 200 or not response.output or not hasattr(response.output, "audio"):
        message = getattr(response, "message", str(response))
        raise RuntimeError(f"语音合成失败: {message}")

    audio_obj: Any = response.output.audio
    audio_url = getattr(audio_obj, "url", None)
    audio_data = getattr(audio_obj, "data", None)
    if audio_url:
        with urlopen(audio_url, timeout=60) as result:
            data = result.read()
        if not data:
            raise RuntimeError("下载的音频内容为空")
        return data
    if audio_data:
        return base64.b64decode(audio_data)
    raise RuntimeError("接口未返回音频 URL 或 base64 数据")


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
    voice = story.get("voice", {})
    api_key = os.environ.get("DASHSCOPE_API_KEY", "").strip()
    if not api_key:
        raise SystemExit("错误: 使用 Qwen TTS 需要先设置环境变量 DASHSCOPE_API_KEY")

    temp = args.output.parent / "_voice_parts"
    temp.mkdir(parents=True, exist_ok=True)
    fixed_files: list[Path] = []
    total_duration = 0.0
    scenes = story.get("scenes", [])
    for index, scene in enumerate(story.get("scenes", []), 1):
        text = scene.get("narration") or "".join(scene.get("caption_lines", []))
        raw = temp / f"scene-{index:02d}-qwen.audio"
        normalized = temp / f"scene-{index:02d}-raw.wav"
        fixed = temp / f"scene-{index:02d}.wav"
        print(f"qwen tts scene-{index:02d}: {text[:32]}")
        audio_bytes = synthesize_with_qwen(
            text,
            api_key=api_key,
            voice=voice.get("name", "Ethan"),
            language_type=voice.get("language_type", "Chinese"),
            model=voice.get("model", "qwen3-tts-flash"),
            instructions=voice.get("instructions", ""),
        )
        raw.write_bytes(audio_bytes)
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
    concat_file.write_text("\n".join(f"file '{path.resolve().as_posix()}'" for path in fixed_files), encoding="utf-8")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_file), "-c:a", "pcm_s16le", str(args.output)])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
'''


def run_server(host: str, port: int, runs_dir: Path) -> None:
    global STATE
    runs_dir.mkdir(parents=True, exist_ok=True)
    STATE = AppState(runs_dir)
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"Handdraw local renderer: http://{host}:{port}")
    print(f"Runs directory: {runs_dir}")
    server.serve_forever()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8789)
    parser.add_argument("--runs-dir", type=Path, default=DEFAULT_RUNS_DIR)
    parser.add_argument("--check", action="store_true", help="print local dependency report and exit")
    args = parser.parse_args()
    if args.check:
        print(json.dumps(dependency_report(), ensure_ascii=False, indent=2))
        return 0
    run_server(args.host, args.port, args.runs_dir.resolve())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
