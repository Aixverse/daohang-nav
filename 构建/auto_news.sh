#!/bin/bash
# ============================================================
#  导航 · 最新资讯自动更新
#  ----------------------------------------------------------
#  干什么：抓链捕手中文资讯 → 写进数据 → 发布上线（git + Cloudflare）
#  谁在调：~/Library/LaunchAgents/com.corvod.daohang.news.plist（每 4 小时）
#  手动跑：bash 构建/auto_news.sh
#  看结果：tail -40 构建/auto_news.log
# ============================================================

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR" || exit 1
LOG="$APP_DIR/构建/auto_news.log"

# ---- 找 node：launchd 里的 PATH 干净得像个毛坯房，不能只靠 command -v ----
NODE=""
for c in "$(command -v node 2>/dev/null)" \
         /opt/homebrew/bin/node \
         /usr/local/bin/node; do
  if [ -n "$c" ] && [ -x "$c" ]; then NODE="$c"; break; fi
done
if [ -z "$NODE" ]; then
  NODE="$(ls -1 "$HOME"/.workbuddy/binaries/node/versions/*/bin/node 2>/dev/null | sort -V | tail -1)"
fi
if [ -z "$NODE" ] || [ ! -x "$NODE" ]; then
  echo "[$(date '+%F %T')] ❌ 找不到 node，本轮放弃" >> "$LOG"
  exit 1
fi

# 算资讯指纹：只算 news 内容，不算 fetched_at，否则每次都"有变化"
news_hash() {
  "$NODE" -e "
    try{
      const o=JSON.parse(require('fs').readFileSync('数据/overrides.json','utf8'));
      process.stdout.write(require('crypto').createHash('md5').update(JSON.stringify(o.news||[])).digest('hex'));
    }catch(e){process.stdout.write('none')}
  " 2>/dev/null
}

{
  echo "───────── $(date '+%F %T') 开始 ─────────"

  OLD="$(news_hash)"

  if ! "$NODE" 构建/fetch_news.js --apply; then
    echo "❌ 抓取失败（网站改版或断网），本轮结束，线上保持原样"
    echo "───────── $(date '+%F %T') 结束 ─────────"
    exit 1
  fi

  NEW="$(news_hash)"

  if [ "$OLD" = "$NEW" ]; then
    echo "ℹ 资讯和上次完全相同，跳过发布（省一次部署额度）"
  else
    if "$NODE" server.js --publish-only; then
      echo "✅ 已发布并上线，约 1 分钟后生效"
    else
      echo "⚠ 抓到了新资讯并写入本地，但发布/上传失败，见上方输出"
    fi
  fi

  echo "───────── $(date '+%F %T') 结束 ─────────"
} >> "$LOG" 2>&1
