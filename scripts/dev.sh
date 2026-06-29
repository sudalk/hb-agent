#!/bin/bash
# 启动开发服务
# 用法: ./scripts/dev.sh

cd "$(dirname "$0")/.."

# 先杀掉可能存在的旧进程
pkill -f "next dev" 2>/dev/null
sleep 1

# 后台启动，日志写到 /tmp/hb_agent_next.log
nohup pnpm dev > /tmp/hb_agent_next.log 2>&1 &
echo $! > /tmp/hb_agent_next.pid
echo "服务启动中... PID: $(cat /tmp/hb_agent_next.pid)"

# 等待服务就绪（最多 30 秒）
for i in $(seq 1 30); do
  if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/login 2>/dev/null | grep -q "200\|307"; then
    echo "✅ 服务就绪: http://localhost:3000"
    echo "📝 日志: /tmp/hb_agent_next.log"
    echo "🛑 停止: ./scripts/stop.sh"
    exit 0
  fi
  sleep 1
  printf "."
done

echo ""
echo "❌ 服务启动超时，看日志排查: /tmp/hb_agent_next.log"
exit 1
