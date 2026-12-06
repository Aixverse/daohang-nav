#!/bin/bash
# ============================================================
#  Web3 导航站 · 本地后台启动器（Finder 里双击即可）
#  ----------------------------------------------------------
#  从访达双击时 PATH 很干净，找不到 node 是常见坑，
#  所以这里先把 node 找出来（含 WorkBuddy 自带 / Homebrew / nvm / volta）。
# ============================================================

cd "$(dirname "$0")" || exit 1

PORT=8900

find_node() {
  if command -v node >/dev/null 2>&1; then command -v node; return; fi
  for c in "$HOME/.workbuddy/binaries/node/versions"/*/bin/node \
           /opt/homebrew/bin/node \
           /usr/local/bin/node \
           "$HOME/.volta/bin/node" \
           "$HOME/n/bin/node" \
           "$HOME/.nvm/versions/node"/*/bin/node; do
    [ -x "$c" ] && { echo "$c"; return; }
  done
}

NODE_BIN="$(find_node)"

if [ -z "$NODE_BIN" ]; then
  echo ""
  echo "  ❌ 找不到 node，后台起不来。"
  echo ""
  echo "  按这些位置找过，都没有："
  echo "    ~/.workbuddy/binaries/node/versions/*/bin/node"
  echo "    /opt/homebrew/bin/node、/usr/local/bin/node"
  echo "    ~/.volta/bin/node、~/.nvm/versions/node/*/bin/node"
  echo ""
  echo "  装一个 node 再来就行。按回车关闭。"
  read -r _
  exit 1
fi

export PATH="$(dirname "$NODE_BIN"):$PATH"

echo ""
echo "  ============================================"
echo "     Web3 导航站 · 本地后台"
echo "  ============================================"
echo ""
echo "  node：$NODE_BIN"
echo ""

# 已经在跑就直接开浏览器，不重复起
if curl -s -m 2 -o /dev/null "http://127.0.0.1:$PORT/api/status" 2>/dev/null; then
  echo "  后台已经在运行，直接打开浏览器。"
  [ -z "$NO_OPEN" ] && open "http://127.0.0.1:$PORT/admin/"
  echo ""
  echo "  这个窗口可以直接关掉，不影响后台运行。"
  echo ""
  echo "  按回车键关闭本窗口。"
  read -r _
  exit 0
fi

echo "  前台：http://127.0.0.1:$PORT/"
echo "  后台：http://127.0.0.1:$PORT/admin/"
echo ""
echo "  ⛔ 停止后台：在本窗口按 Ctrl + C，或直接关掉这个窗口。"
echo ""

export PORT
if [ -n "$NO_OPEN" ]; then
  export NO_OPEN=1
fi

exec "$NODE_BIN" server.js
