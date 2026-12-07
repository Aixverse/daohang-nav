/**
 * 自动抓取"最新资讯"（中文）
 * 真正的来源：ChainCatcher 中文站首页 window.__NUXT__ 里的 articleList/latestNewsList
 * （截图里的中文资讯就是这里来的；TP 接口只返回英文版，故不用）
 * 输出：构建/news_latest.json
 *
 * 用法：node 构建/fetch_news.js
 * 部署：Cloudflare Workers Cron 定时跑此逻辑，或本地跑完发布静态文件。
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const vm = require('vm');

const HOST = 'www.chaincatcher.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const OUT = path.join(__dirname, 'news_latest.json');
const WANT = 6;

function getHtml() {
  return new Promise((resolve, reject) => {
    https.get({ host: HOST, path: '/', headers: { 'User-Agent': UA }, timeout: 30000 }, (r) => {
      let b = '';
      r.on('data', (c) => (b += c));
      r.on('end', () => resolve(b));
    }).on('error', reject);
  });
}

// 从 HTML 中执行 window.__NUXT__ 的 IIFE，拿到数据对象
function parseNuxt(html) {
  const i = html.indexOf('window.__NUXT__=');
  if (i < 0) throw new Error('页面中没有 window.__NUXT__');
  const start = html.indexOf('=', i) + 1;
  const end = html.indexOf('</script>', start);
  let code = html.slice(start, end).trim();
  if (code.endsWith(';')) code = code.slice(0, -1);
  const ctx = { window: {} };
  vm.createContext(ctx);
  return vm.runInContext('(' + code + ')', ctx);
}

(async () => {
  const html = await getHtml();
  const nuxt = parseNuxt(html);
  const d0 = (nuxt.data || [])[0] || {};

  // 取文章列表（含时间/标题/摘要），不足 6 条用快讯补
  const articles = (d0.articleList || []).map((a) => ({
    title: a.title || '',
    desc: a.description || a.digest || '',
    content: a.content || a.description || a.digest || '',
    source: '链捕手ChainCatcher',
    url: 'https://www.chaincatcher.com/article/' + a.id,
    img: a.imgUrl || a.thumb || '',
    time: a.releaseTime || a.createTime || a.times || '',
  }));
  const flash = (d0.latestNewsList || []).map((a) => ({
    title: a.title || '',
    desc: a.description || '',
    content: a.description || '',
    source: '链捕手ChainCatcher',
    url: 'https://www.chaincatcher.com/news/' + a.id,
    img: a.imgUrl || '',
    time: a.releaseTime || a.createTime || '',
  }));
  const news = articles.concat(flash).slice(0, WANT);

  if (!news.length) throw new Error('未解析出任何资讯');

  const result = {
    fetched_at: new Date().toISOString(),
    source: HOST,
    count: news.length,
    news,
  };
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2), 'utf8');
  console.log('抓到资讯:', news.length, '条');
  news.forEach((n, i) => console.log(`  ${i + 1}. ${n.time} | ${n.source} | ${n.title.slice(0, 40)}`));
  console.log('已写入:', path.relative(process.cwd(), OUT));

  // 写入覆盖层的 news 字段（只动 news，不碰其它后台改动）
  if (process.argv.includes('--apply')) {
    const ovPath = path.join(__dirname, '..', '数据', 'overrides.json');
    let ov = {};
    try { ov = JSON.parse(fs.readFileSync(ovPath, 'utf8')) || {}; } catch (e) { ov = {}; }
    ov.news = news;
    fs.writeFileSync(ovPath, JSON.stringify(ov, null, 2), 'utf8');
    console.log('已写入覆盖层 news 字段:', path.relative(process.cwd(), ovPath));
    console.log('下一步：在后台点「发布」，或在项目根目录执行发布命令。');
  }
})().catch((e) => { console.error('抓取失败:', e.message); process.exit(1); });
