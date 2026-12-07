#!/bin/bash
# 把 站点/ 发布到 Cloudflare Pages（项目名 corvod-nav，域名 daohang.corvod.com）
# 用法：在「我的导航站」目录下执行  ./部署.sh
set -e
cd "$(dirname "$0")"
echo "→ 上传 站点/ 到 Cloudflare Pages ..."
wrangler pages deploy 站点 --project-name corvod-nav --branch main --commit-dirty=true
echo "✓ 完成。 https://daohang.corvod.com （CDN 缓存约 1 分钟）"
