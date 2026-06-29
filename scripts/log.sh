#!/bin/bash
# 查看开发服务日志
# 用法:
#   ./scripts/log.sh          # 查看最近 50 行
#   ./scripts/log.sh -f       # 实时跟踪日志
#   ./scripts/log.sh 200      # 查看最近 200 行
#   ./scripts/log.sh error    # 只看错误

LOG_FILE="/tmp/hb_agent_next.log"

if [ ! -f "$LOG_FILE" ]; then
  echo "❌ 日志文件不存在: $LOG_FILE"
  echo "服务可能没启动，先运行: ./scripts/dev.sh"
  exit 1
fi

case "$1" in
  -f|--follow)
    # 实时跟踪（Ctrl+C 退出）
    echo "📝 实时日志 (Ctrl+C 退出):"
    tail -f "$LOG_FILE"
    ;;
  error|err|e)
    # 只看错误
    echo "🔍 错误日志:"
    grep -i "error\|fail\|exception\|unhandled" "$LOG_FILE" | tail -30
    ;;
  "")
    # 默认看最近 50 行
    echo "📝 最近 50 行:"
    tail -50 "$LOG_FILE"
    ;;
  *)
    # 指定行数
    echo "📝 最近 $1 行:"
    tail -"$1" "$LOG_FILE"
    ;;
esac
