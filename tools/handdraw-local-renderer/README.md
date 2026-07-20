# Handdraw Local Renderer

本地手绘故事视频渲染网站。上传图工坊下载的 `project.zip` 后，在本机完成：

- Qwen TTS 旁白合成（也可使用工程包内置 TTS）
- OpenCV 线稿提取
- HyperFrames 页面生成与视频渲染
- FFmpeg 旁白/BGM 混音
- 输出 `final.mp4`

## 启动

```bash
python3 tools/handdraw-local-renderer/server.py
```

打开：

```text
http://127.0.0.1:8789
```

## 环境检查

```bash
python3 tools/handdraw-local-renderer/server.py --check
```

基础环境需要：

- Python 3.10+
- Node.js / npm
- FFmpeg

如果选择默认的 Qwen TTS，需要设置：

```bash
export DASHSCOPE_API_KEY=你的通义千问 DashScope Key
```

默认参数：

- 模型：`qwen3-tts-flash`
- 音色：`Ethan`
- 语言：`Chinese`

也可以在页面里切换到 `qwen3-tts-instruct-flash` 并填写风格指令。

上传工程包后，页面默认会在渲染前执行：

```bash
python -m pip install -r requirements.txt
npm install
```

因此 `dashscope`、`edge-tts`、`opencv-python`、`hyperframes`、`gsap` 会按工程包里的配置安装在本机环境/工程目录里。

## 输出位置

每次上传会创建一个本地任务目录：

```text
tools/handdraw-local-renderer/runs/<job-id>/
  project.zip
  project/
    story.json
    renders/final.mp4
```

页面生成完成后可直接预览或下载最终 MP4。
