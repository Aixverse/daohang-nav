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

const HOST = 'www.chaincatcher.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const OUT = path.join(__dirname, 'news_latest.json');
const WANT = 6;

function getHtml() {
  return new Promise((resolve, reject) => {
    const req = https.get({ host: HOST, path: '/', headers: { 'User-Agent': UA }, timeout: 30000 }, (r) => {
      if (r.statusCode && r.statusCode >= 400) {
        r.resume();
        return reject(new Error('HTTP ' + r.statusCode));
      }
      let b = '';
      r.setEncoding('utf8');
      r.on('data', (c) => (b += c));
      r.on('end', () => resolve(b));
    });
    req.on('timeout', () => {
      req.destroy(new Error('请求超时'));
    });
    req.on('error', reject);
  });
}

// 安全解析：将 JS 字符串字面量解码为普通字符串（不执行任何代码）
function unquoteJsString(raw) {
  if (!raw) return '';
  if (raw[0] === '"') {
    try { return JSON.parse(raw); } catch (e) { return raw.slice(1, -1); }
  }
  if (raw[0] === "'") {
    const inner = raw.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"');
    try { return JSON.parse('"' + inner + '"'); } catch (e) { return raw.slice(1, -1); }
  }
  return raw;
}

// 按顶层逗号拆分参数列表（识别字符串/嵌套括号）
function splitTopLevel(str) {
  const parts = [];
  let cur = '';
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      cur += ch;
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') { depth++; cur += ch; continue; }
    if (ch === ')' || ch === ']' || ch === '}') { depth--; cur += ch; continue; }
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

// 从括号起点提取配对的 [...] 或 {...}
function extractBalanced(src, openIdx, openCh, closeCh) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return src.slice(openIdx, i + 1);
    }
  }
  return null;
}

// 安全提取数组里的对象字段（支持 Nuxt IIFE 变量映射，不执行远程 JS）
function parseItemsFromArrayLiteral(arrSrc, varMap) {
  if (!arrSrc || arrSrc[0] !== '[') return [];
  const inner = arrSrc.slice(1, -1);
  const items = [];
  let i = 0;
  while (i < inner.length) {
    const start = inner.indexOf('{', i);
    if (start < 0) break;
    const objSrc = extractBalanced(inner, start, '{', '}');
    if (!objSrc) break;
    i = start + objSrc.length;
    const obj = {};
    const fields = splitTopLevel(objSrc.slice(1, -1));
    fields.forEach((f) => {
      const colon = f.indexOf(':');
      if (colon < 0) return;
      const k = f.slice(0, colon).trim().replace(/^["']|["']$/g, '');
      const vRaw = f.slice(colon + 1).trim();
      if (!k) return;
      if (vRaw[0] === '"' || vRaw[0] === "'") {
        obj[k] = unquoteJsString(vRaw);
      } else if (/^-?\d+(\.\d+)?$/.test(vRaw)) {
        obj[k] = Number(vRaw);
      } else if (vRaw === 'true') {
        obj[k] = true;
      } else if (vRaw === 'false') {
        obj[k] = false;
      } else if (vRaw === 'null' || vRaw === 'void 0' || vRaw === 'undefined') {
        obj[k] = '';
      } else if (Object.prototype.hasOwnProperty.call(varMap, vRaw)) {
        obj[k] = varMap[vRaw];
      }
    });
    if (obj.id != null || obj.title) items.push(obj);
  }
  return items;
}

// 纯静态解析 window.__NUXT__（零 vm / 零 eval）
function parseNuxtSafe(html) {
  const i = html.indexOf('window.__NUXT__=');
  if (i < 0) throw new Error('页面中没有 window.__NUXT__');
  const start = html.indexOf('=', i) + 1;
  const end = html.indexOf('</script>', start);
  if (end < 0) throw new Error('window.__NUXT__ 脚本标签不完整');
  let code = html.slice(start, end).trim();
  if (code.endsWith(';')) code = code.slice(0, -1).trim();

  // 情况 1：本身就是标准 JSON
  if (code[0] === '{') {
    const parsed = JSON.parse(code);
    const d0 = (parsed.data || [])[0] || {};
    return {
      articleList: d0.articleList || [],
      latestNewsList: d0.latestNewsList || [],
    };
  }

  // 情况 2：Nuxt2 IIFE (function(a,b,...){return ...}(val1,val2,...))
  const varMap = {};
  const fnMatch = code.match(/^\(?function\s*\(([^)]*)\)\s*\{/);
  if (fnMatch) {
    const params = fnMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
    const callIdx = code.lastIndexOf('}(');
    if (callIdx > 0) {
      const argsEnd = code.lastIndexOf(')');
      const rawArgs = code.slice(callIdx + 2, argsEnd);
      // 去掉最外层闭合括号（如果是 (function(...){...}(...)) 形式）
      const cleanArgs = rawArgs.endsWith(')') ? rawArgs.slice(0, -1) : rawArgs;
      const args = splitTopLevel(cleanArgs);
      params.forEach((p, idx) => {
        const val = args[idx];
        if (val == null) return;
        if (val[0] === '"' || val[0] === "'") varMap[p] = unquoteJsString(val);
        else if (/^-?\d+(\.\d+)?$/.test(val)) varMap[p] = Number(val);
        else if (val === 'true') varMap[p] = true;
        else if (val === 'false') varMap[p] = false;
        else if (val === 'null' || val === 'void 0') varMap[p] = '';
      });
    }
  }

  function extractList(key) {
    const re = new RegExp('(?:"' + key + '"|\\b' + key + ')\\s*:\\s*\\[');
    const m = re.exec(code);
    if (!m) return [];
    const arrStart = m.index + m[0].length - 1;
    const arrSrc = extractBalanced(code, arrStart, '[', ']');
    return parseItemsFromArrayLiteral(arrSrc, varMap);
  }

  return {
    articleList: extractList('articleList'),
    latestNewsList: extractList('latestNewsList'),
  };
}

(async () => {
  const html = await getHtml();
  const d0 = parseNuxtSafe(html);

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
