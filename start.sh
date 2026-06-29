#!/usr/bin/env bash
# ────────────────────────────────────────────────────────────────
# Agent Collaboration Canvas — 一键启动脚本
# ────────────────────────────────────────────────────────────────
# 用法:
#   ./start.sh          # 完整启动（检查依赖 → DB → dev server）
#   ./start.sh --reset  # 重置数据库后启动（清空所有画布数据）
#   ./start.sh --build  # 生产构建后启动
#
# 环境变量（从 .env 读取）:
#   OPENAI_CHAT_API_KEY   — gpt-5.5 聊天 + 视觉
#   OPENAI_IMAGE_API_KEY  — gpt-image-2 图片生成 + 图生图
#   OPENAI_BASE_URL       — 中转 API 地址（默认 https://www.inroi.shop/v1）
# ────────────────────────────────────────────────────────────────

set -e

cd "$(dirname "$0")"

# ─── 颜色 ───
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

info()  { echo -e "${CYAN}[INFO]${NC} $1"; }
ok()    { echo -e "${GREEN}[OK]${NC} $1"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $1"; }
err()   { echo -e "${RED}[ERR]${NC} $1"; }

# ─── 1. 检查 .env ───
if [ ! -f ".env" ]; then
  warn ".env 不存在，从 .env.example 复制..."
  cp .env.example .env
  warn "请编辑 .env 填入 API Key 后重新运行此脚本"
  exit 1
fi

# 加载 .env
set -a
source .env
set +a

# ─── 2. 检查 API Key ───
CHAT_KEY="${OPENAI_CHAT_API_KEY:-${CHAT_API_KEY:-$OPENAI_API_KEY}}"
IMAGE_KEY="${OPENAI_IMAGE_API_KEY:-${IMAGE_API_KEY:-$OPENAI_API_KEY}}"

echo ""
echo "═══════════════════════════════════════════════════════════════"
echo "  Agent 协作画布 — 启动中"
echo "═══════════════════════════════════════════════════════════════"
echo ""

if [ -n "$CHAT_KEY" ]; then
  ok "Chat Key 已配置 (${CHAT_KEY:0:8}...${CHAT_KEY: -4})"
else
  warn "Chat Key 未配置 → 对话功能将进入 stub 模式"
fi

if [ -n "$IMAGE_KEY" ]; then
  ok "Image Key 已配置 (${IMAGE_KEY:0:8}...${IMAGE_KEY: -4})"
else
  warn "Image Key 未配置 → 图片生成将进入 stub 模式"
fi

if [ -n "$OPENAI_BASE_URL" ]; then
  info "Relay API: $OPENAI_BASE_URL"
fi

info "Chat Model:  ${DEFAULT_LLM_MODEL:-gpt-5.5}"
info "Image Model: ${DEFAULT_IMAGE_MODEL:-gpt-image-2}"
echo ""

# ─── 3. 检查 node_modules ───
if [ ! -d "node_modules" ]; then
  info "首次运行，安装依赖..."
  pnpm install
fi

# ─── 4. 处理 --reset ───
if [ "$1" = "--reset" ]; then
  warn "重置数据库..."
  rm -f prisma/dev.db
  rm -rf prisma/migrations
  pnpm exec prisma migrate dev --name init --skip-seed
  pnpm exec tsx prisma/seed.ts
  ok "数据库已重置并重新种子"
fi

# ─── 5. 检查数据库 ───
if [ ! -f "prisma/dev.db" ]; then
  info "数据库不存在，初始化..."
  pnpm exec prisma generate
  pnpm exec prisma migrate dev --name init --skip-seed
  pnpm exec tsx prisma/seed.ts
  ok "数据库已初始化 + Agent 已种子"
else
  # 确保 Prisma Client 是最新的
  pnpm exec prisma generate > /dev/null 2>&1 || true
  # 确保 Agent profile 是最新的（幂等 upsert）
  pnpm exec tsx prisma/seed.ts 2>/dev/null || true
fi

# ─── 6. 确保 uploads 目录存在 ───
mkdir -p public/uploads storage

# ─── 7. 启动 ───
echo ""
PORT="${PORT:-3000}"
echo "═══════════════════════════════════════════════════════════════"
ok "服务即将启动: http://localhost:${PORT}"
echo ""
echo "  画布页面:    http://localhost:${PORT}/canvas/demo"
echo "  API 文档:    见 docs/technical-design.md"
echo "  数据库 GUI:  pnpm prisma:studio"
echo ""
echo "  4 个专属 Agent: Product / Architecture / Review / Design"
echo "  支持能力: gpt-5.5 对话 + 视觉 / gpt-image-2 文生图 + 图生图"
echo ""
echo "  按 Ctrl+C 停止服务"
echo "═══════════════════════════════════════════════════════════════"
echo ""

if [ "$1" = "--build" ]; then
  info "生产构建..."
  pnpm build
  PORT=$PORT pnpm start
else
  exec pnpm dev
fi
