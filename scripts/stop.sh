#!/bin/bash
# 停止开发服务
# 用法: ./scripts/stop.sh

cd "$(dirname "$0")/.."

# 优先用 PID 文件停
if [ -f /tmp/hb_agent_next.pid ]; then
  PID=$(cat /tmp/hb_agent_next.pid)
  if kill -0 "$PID" 2>/dev/null; then
    kill "$PID"
    sleep 1
    # 还没死就强杀
    if kill -0 "$PID" 2>/dev/null; then
      kill -9 "$PID" 2>/dev/null
    fi
    echo "🛑 已停止 (PID: $PID)"
  else
    echo "PID $PID 已不存在"
  fi
  rm -f /tmp/hb_agent_next.pid
fi

# 兜底：按进程名杀
pkill -f "next dev" 2>/dev/null && echo "🛑 已清理所有 next dev 进程"

# 检查端口
if command -v lsof &> /dev/null; then
  PORT_PIDS=$(lsof -ti:3000 2>/dev/null)
  if [ -n "$PORT_PIDS" ]; then
    echo "$PORT_PIDS" | xargs kill -9 2>/dev/null
    echo "🛑 已清理占用 3000 端口的进程"
  fi
fi

echo "✅ 停止完成"
