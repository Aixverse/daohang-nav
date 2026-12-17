/**
 * Web3 导航站 · 本地后台服务（零依赖 Node.js）
 *
 * 启动：node server.js     然后浏览器打开 http://127.0.0.1:8900/
 *      后台：http://127.0.0.1:8900/admin/
 *
 * 设计原则（照搬博客后台那套）：
 *   1. 改动直接落到硬盘上的真实文件，不存浏览器
 *   2. 写文件前自动备份，删东西进回收站
 *   3. 图片上传存本地磁盘，不再转 base64 塞进 data.js
 *   4. 「发布」= 把改动合并进 data/data.js + 自动 git 提交，可回退
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const https = require('https');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8900;
const HOST = '127.0.0.1';
const ROOT = __dirname;                    // 我的导航站/
const SITE = path.join(ROOT, '站点');       // 静态站点根目录
const ADMIN_DIR = path.join(ROOT, 'admin'); // 管理后台目录（与公网站点隔离）
const DATA_DIR = path.join(ROOT, '数据');   // 服务端状态（不在站点里，不会被部署出去）
const BACKUP_DIR = path.join(ROOT, '数据备份');
const TRASH_DIR = path.join(ROOT, '回收站');
const UPLOAD_DIR = path.join(SITE, 'assets', 'upload');
const OVERRIDES_FILE = path.join(DATA_DIR, 'overrides.json');
const DATA_JS = path.join(SITE, 'data', 'data.js');
// nav_data.json 只是数据备份，不参与前台渲染，也不该被部署出去 → 放在 数据/
const NAV_JSON = path.join(DATA_DIR, 'nav_data.json');
const MAX_BODY = 40 * 1024 * 1024; // 40MB，够传大图

// ==================== 小工具 ====================
function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); }
[BACKUP_DIR, TRASH_DIR, DATA_DIR, UPLOAD_DIR].forEach(ensureDir);

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function isAllowedHost(hostHeader) {
  if (!hostHeader) return true;
  const h = String(hostHeader).trim().toLowerCase();
  return h === `127.0.0.1:${PORT}` || h === `localhost:${PORT}` || h === '127.0.0.1' || h === 'localhost';
}

function isAllowedOrigin(originHeader) {
  if (!originHeader) return true;
  const o = String(originHeader).trim().toLowerCase();
  return o === `http://127.0.0.1:${PORT}` || o === `http://localhost:${PORT}`;
}

function corsHeaders(req) {
  const origin = req && req.headers && req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Vary': 'Origin',
    };
  }
  return {};
}

function json(res, code, obj, req) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }, corsHeaders(req)));
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// 备份一个文件（带时间戳，默认最多保留最近 60 份）
function backupFile(file, tag, maxKeep) {
  const keep = maxKeep || 60;
  if (!fs.existsSync(file)) return null;
  const base = path.basename(file);
  const dest = path.join(BACKUP_DIR, `${stamp()}_${tag || ''}${base}`);
  try {
    fs.copyFileSync(file, dest);
    const list = fs.readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith(`_${tag || ''}${base}`))
      .sort();
    while (list.length > keep) {
      const old = list.shift();
      try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch (e) {}
    }
    return dest;
  } catch (e) {
    return null;
  }
}

// ==================== 读取基线数据 ====================
// data/data.js 是 `window.NAV_DATA = {...};`，在 Node 里用 evil 的等价物安全取出
function loadBaseData() {
  const src = fs.readFileSync(DATA_JS, 'utf8');
  const i = src.indexOf('{');
  const j = src.lastIndexOf('}');
  if (i < 0 || j < 0) throw new Error('data.js 格式异常，找不到 JSON 主体');
  return JSON.parse(src.slice(i, j + 1));
}

function loadOverrides() {
  try {
    return JSON.parse(fs.readFileSync(OVERRIDES_FILE, 'utf8')) || {};
  } catch (e) {
    return {};
  }
}

let writeQueue = Promise.resolve();
let publishBusy = false;

function enqueueWrite(task) {
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => {});
  return run;
}

function saveOverrides(ov) {
  ensureDir(DATA_DIR);
  ensureDir(BACKUP_DIR);
  backupFile(OVERRIDES_FILE, '改动前_');
  fs.writeFileSync(OVERRIDES_FILE, JSON.stringify(ov, null, 2), 'utf8');
}

function clearOverridesAfterPublish() {
  try {
    ensureDir(DATA_DIR);
    ensureDir(BACKUP_DIR);
    backupFile(OVERRIDES_FILE, '发布后清理_', 20);
    fs.writeFileSync(OVERRIDES_FILE, '{}\n', 'utf8');
    return true;
  } catch (e) {
    return false;
  }
}

// 合并规则必须和 admin.js / app.js 的 mergedData 完全一致
function mergeData(base, ov) {
  const out = JSON.parse(JSON.stringify(base));
  if (!ov) return out;
  if (Array.isArray(ov.sections)) out.sections = JSON.parse(JSON.stringify(ov.sections));
  if (ov.dapps && Array.isArray(out.dapps)) {
    // ★ 保留原始顺序:数字 id 若用对象键重建数组会被强制升序,等于把全站顺序重排
    const pos = new Map();
    out.dapps.forEach((d, i) => pos.set(String(d.id), i));
    const added = [];
    Object.keys(ov.dapps).forEach((id) => {
      const p = ov.dapps[id];
      const at = pos.get(String(id));
      if (p === null) { if (at !== undefined) out.dapps[at] = null; }
      else if (at !== undefined) Object.assign(out.dapps[at], p);
      else added.push(p);
    });
    out.dapps = out.dapps.filter(Boolean).concat(added);
  }
  if (Array.isArray(ov.banners)) out.banners = ov.banners;
  if (Array.isArray(ov.news)) out.news = ov.news;
  if (Array.isArray(ov.home_sections)) out.home_sections = JSON.parse(JSON.stringify(ov.home_sections));
  if (ov.info) out.info = Object.assign({}, out.info || {}, ov.info);
  if (ov.topPicks) out.topPicks = ov.topPicks;
  return out;
}

// ==================== 发布 ====================
function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// 把「浏览器标签文字 + 图标」写进 index.html 本身，
// 这样不用等 JS 执行、搜索引擎抓到的也是对的。JS 那边还有一份运行时兜底。
function applySiteMeta(merged) {
  const file = path.join(SITE, 'index.html');
  if (!fs.existsSync(file)) return;
  const info = (merged && merged.info) || {};
  const title = (info.title || '').trim() || 'CORVOD 导航';
  const tabTitle = (typeof info.tab_title === 'string' && info.tab_title.trim()) || (title + ' - DApp 商店');
  const favicon = (typeof info.favicon === 'string' ? info.favicon.trim() : '');

  let html = fs.readFileSync(file, 'utf8');
  html = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>' + escapeHtml(tabTitle) + '</title>');

  const ext = (favicon.match(/\.(svg|png|ico|webp|jpg|jpeg)$/i) || [])[1];
  const typeMap = { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
  const href = favicon || 'favicon.svg';
  const type = typeMap[(ext || (favicon ? '' : 'svg')).toLowerCase()] || '';
  const tag = '<link rel="icon" href="' + escapeHtml(href) + '"' + (type ? ' type="' + type + '"' : '') + ' />';
  if (/<link[^>]*rel=["']?icon["']?[^>]*>/i.test(html)) {
    html = html.replace(/<link[^>]*rel=["']?icon["']?[^>]*>/i, tag);
  } else {
    html = html.replace(/<title>[\s\S]*?<\/title>/i, '$&\n  ' + tag);
  }
  fs.writeFileSync(file, html, 'utf8');
}

async function publish() {
  if (publishBusy) {
    return { ok: false, busy: true, error: '正在发布中，请稍候再试' };
  }
  publishBusy = true;
  try {
    await writeQueue;
    const base = loadBaseData();
    const ov = loadOverrides();
    const merged = mergeData(base, ov);

    ensureDir(DATA_DIR);
    // 只留 20 份：资讯每几小时就自动发布一次，60 份纯属囤垃圾
    backupFile(DATA_JS, '发布前_', 20);

    const outJs = '/* 统一可编辑数据(后台发布生成) */\nwindow.NAV_DATA = '
      + JSON.stringify(merged) + ';\n';
    fs.writeFileSync(DATA_JS, outJs, 'utf8');
    fs.writeFileSync(NAV_JSON, JSON.stringify(merged, null, 2), 'utf8');
    applySiteMeta(merged);

    return await new Promise((resolve) => {
      const commitMsg = `发布：${merged.dapps.length} 个网址 / ${merged.sections.length} 个板块 (${stamp()})`;
      const done = (baseRes) => {
        if (!baseRes.ok) {
          return resolve(Object.assign({}, baseRes, {
            pushed: false,
            pushMsg: '',
            deployed: false,
            deployMsg: '',
            clearedOverrides: false,
          }));
        }
        pushRemote((pr) => {
          deployPages((dr) => {
            const finish = (cl) => {
              const clearedOverrides = clearOverridesAfterPublish();
              const parts = [baseRes.msg];
              if (pr.msg) parts.push(pr.msg);
              if (dr.msg) parts.push(dr.msg);
              if (cl && cl.deleted) parts.push(cl.msg);
              resolve(Object.assign({}, baseRes, {
                pushed: !!pr.ok,
                pushMsg: pr.msg || '',
                deployed: !!dr.ok,
                deployMsg: dr.msg || '',
                deployUrl: dr.url || '',
                deployCleaned: (cl && cl.deleted) || 0,
                deployHistoryLeft: (cl && cl.remaining) || 0,
                clearedOverrides,
                msg: parts.join('；'),
              }));
            };
            if (!dr.ok) return finish(null);
            const keep = Number(readDeployCfg().deployKeep) || 15;
            cleanupDeployments(keep).then(finish).catch(() => finish(null));
          });
        });
      };
      // 只提交站点目录：临时工作状态、备份、回收站一律不入库
      execFile('git', ['add', '--', '站点'], { cwd: ROOT }, (e1) => {
        if (e1) {
          return done({
            ok: false,
            git: false,
            error: '已写入文件，但 git 暂存失败：' + e1.message,
            msg: '已写入文件，但 git 暂存失败：' + e1.message,
          });
        }
        execFile('git', ['diff', '--cached', '--quiet', '--', '站点'], { cwd: ROOT }, (diffErr) => {
          if (!diffErr) {
            return done({ ok: true, git: false, noChange: true, msg: '数据没变化，没有产生新提交' });
          }
          execFile('git', ['commit', '-m', commitMsg], { cwd: ROOT }, (e2, stdout, stderr) => {
            if (e2) {
              const all = String(stdout || '') + String(stderr || '') + String(e2.stdout || '') + String(e2.stderr || '');
              const noChange = /nothing to commit|no changes added|working tree clean|没有要提交|无文件要提交/i.test(all);
              if (noChange) {
                return done({ ok: true, git: false, noChange: true, msg: '数据没变化，没有产生新提交' });
              }
              const reason = '已写入文件，但 git 提交失败：' + (all.trim().split('\n').pop() || e2.message || '未知原因');
              return done({ ok: false, git: false, noChange: false, error: reason, msg: reason });
            }
            execFile('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }, (e3, hash) => {
              done({ ok: true, git: true, commit: String(hash || '').trim(), msg: '已发布并提交' });
            });
          });
        });
      });
    });
  } finally {
    publishBusy = false;
  }
}

// ==================== 上传到 GitHub（一键发布的一部分） ====================
// 规则：仓库接好以后，发布 = 写文件 + 提交 + 推送，Cloudflare 收到推送自己重新部署。
// 没接仓库时不报错，只在结果里说明「这次只发布了本地」，后台弹窗会照实显示。
function readDeployCfg() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, '部署配置.json'), 'utf8')) || {};
  } catch (e) { return {}; }
}

function keychainToken() {
  try {
    const t = execFileSync('security',
      ['find-internet-password', '-s', 'github.com', '-l', 'corvod-backup-pat', '-w'],
      { encoding: 'utf8', timeout: 8000 });
    return String(t || '').trim();
  } catch (e) { return ''; }
}

function redact(s) {
  return String(s || '')
    .replace(/gh[ps]_[A-Za-z0-9_]+/g, '***')
    .replace(/https:\/\/[^@\s/]*@/g, 'https://');
}

function pushRemote(cb) {
  const cfg = readDeployCfg();
  if (cfg.push === false) {
    return cb({ ok: false, skipped: true, msg: '自动上传已关闭（部署配置.json 里 push:false）' });
  }
  execFile('git', ['remote', 'get-url', 'origin'], { cwd: ROOT }, (e, url) => {
    const remote = String(url || '').trim();
    if (e || !remote) {
      return cb({ ok: false, noRemote: true, msg: '这次只发布了本地：还没接 GitHub 仓库，所以没有上传到线上' });
    }
    const branch = cfg.branch || 'main';
    let target = remote;
    if (/^https:\/\/github\.com\//i.test(remote)) {
      const tok = keychainToken();
      if (!tok) return cb({ ok: false, msg: '本地已发布，但钥匙串里读不到 GitHub 令牌，没能上传' });
      const user = cfg.user || 'Aixverse';
      target = remote.replace(/^https:\/\/github\.com\//i, 'https://' + user + ':' + tok + '@github.com/');
    }
    const env = Object.assign({}, process.env);
    delete env.NODE_OPTIONS;
    execFile('git', ['push', target, 'HEAD:' + branch],
      { cwd: ROOT, env, timeout: 120000, maxBuffer: 10 * 1024 * 1024 }, (err, so, se) => {
        if (err) {
          const raw = redact(String(se || '') + String(so || ''));
          return cb({ ok: false, msg: '本地已发布，但上传 GitHub 失败：' + raw.slice(-300) });
        }
        cb({ ok: true, msg: '已上传到 GitHub' });
      });
  });
}

// ==================== 清理 Cloudflare 部署历史 ====================
// Pages 每发布一次就留一条历史。不清理会一直堆（一年两千多条），
// 后台那个列表越来越长，看着烦也可能拖慢控制台。
// 策略：每次成功上线后顺手删旧的，只留最近 keep 条。
// 铁律：index 0（最新那条）永远不删——它是当前正在服务的版本。
function readCfToken() {
  const home = process.env.HOME || '';
  const cands = [
    path.join(home, 'Library', 'Preferences', '.wrangler', 'config', 'default.toml'),
    path.join(home, '.wrangler', 'config', 'default.toml'),
  ];
  for (const f of cands) {
    try {
      const t = fs.readFileSync(f, 'utf8');
      const m = t.match(/^oauth_token\s*=\s*"([^"]+)"/m);
      if (m && m[1]) return m[1];
    } catch (e) {}
  }
  return '';
}

function cfApi(method, urlPath, token) {
  return new Promise((resolve) => {
    const req = https.request({
      hostname: 'api.cloudflare.com',
      path: '/client/v4' + urlPath,
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      timeout: 25000,
    }, (res) => {
      let buf = '';
      res.on('data', (d) => { buf += d; });
      res.on('end', () => {
        let j = null;
        try { j = JSON.parse(buf); } catch (e) {}
        resolve({ status: res.statusCode, body: j || {}, raw: buf });
      });
    });
    req.on('error', (e) => resolve({ status: 0, body: {}, error: e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: {}, error: '请求超时' }); });
    req.end();
  });
}

// 列全部部署记录（每页最多 25，翻页拿全）
async function listDeployments(token, account, project) {
  const all = [];
  for (let page = 1; page <= 6; page++) {
    const r = await cfApi('GET',
      `/accounts/${account}/pages/projects/${project}/deployments?page=${page}&per_page=25`, token);
    const rows = (r.body && r.body.result) || [];
    if (!rows.length) break;
    all.push(...rows);
    const info = (r.body && r.body.result_info) || {};
    if (page >= (info.total_pages || 1)) break;
  }
  return all;
}

async function cleanupDeployments(keep) {
  const cfg = readDeployCfg();
  const token = readCfToken();
  if (!token) return { ok: false, skipped: true, msg: '读不到 Cloudflare 登录令牌，跳过历史清理' };
  const project = cfg.pagesProject || 'daohang-nav';

  let account = cfg.accountId || '';
  if (!account) {
    const a = await cfApi('GET', '/accounts', token);
    const first = ((a.body && a.body.result) || [])[0];
    if (!first) return { ok: false, msg: '查不到 Cloudflare 账号 ID' };
    account = first.id;
  }

  const rows = await listDeployments(token, account, project);
  if (rows.length <= keep) return { ok: true, total: rows.length, deleted: 0, remaining: rows.length };

  // rows 已按时间倒序；第 0 条是正在服务的，绝不动
  const victims = rows.slice(keep).slice(0, 10); // 单次最多删 10 条：删一条约 1 秒，别把发布拖成 20 秒
  let deleted = 0;
  const fails = [];
  for (const d of victims) {
    if (!d || !d.id) continue;
    const r = await cfApi('DELETE', `/accounts/${account}/pages/projects/${project}/deployments/${d.id}`, token);
    if (r.body && r.body.success) deleted++;
    else fails.push(d.short_id || d.id);
  }
  const left = rows.length - deleted;
  const msg = deleted
    ? `已清理 ${deleted} 条旧部署记录，历史保留 ${left} 条`
    : ('部署历史清理失败' + (fails.length ? '（' + fails.slice(0, 3).join(',') + '）' : ''));
  console.log('[部署清理] ' + msg);
  return { ok: deleted > 0, total: rows.length, deleted, remaining: left, msg };
}

// 直接传文件到 Cloudflare Pages（不依赖 Cloudflare 与 GitHub 的联动）
// 这套项目是「直传」类型：只有真的执行 deploy，线上才会更新。
function deployPages(cb) {
  const cfg = readDeployCfg();
  if (cfg.deploy === false) return cb({ ok: false, skipped: true, msg: '自动上线已关闭（部署配置.json 里 deploy:false）' });
  const project = cfg.pagesProject || 'daohang-nav';
  const env = Object.assign({}, process.env);
  delete env.NODE_OPTIONS;
  // 访达启动的进程 PATH 很干净，把 node 目录补进去，才能找到 wrangler
  env.PATH = path.dirname(process.execPath) + ':' + (env.PATH || '/usr/bin:/bin');

  const run = (bin, args) => new Promise((resolve) => {
    execFile(bin, args, { cwd: ROOT, env, timeout: 300000, maxBuffer: 20 * 1024 * 1024 }, (err, so, se) => {
      resolve({ err, out: String(so || '') + String(se || '') });
    });
  });

  (async () => {
    let r = await run('wrangler', ['pages', 'deploy', '站点', '--project-name', project, '--branch', 'main', '--commit-dirty=true']);
    // 找不到 wrangler 就退回 npx
    if (r.err && /ENOENT/.test(String(r.err.message))) {
      r = await run('npx', ['--yes', 'wrangler', 'pages', 'deploy', '站点', '--project-name', project, '--branch', 'main', '--commit-dirty=true']);
    }
    const out = redact(r.out);
    if (r.err) {
      return cb({ ok: false, msg: '本地和 GitHub 都成功了，但传到 Cloudflare 失败：' + out.slice(-260) });
    }
    const m = out.match(/https:\/\/[a-z0-9-]+\.pages\.dev/i);
    cb({ ok: true, url: m ? m[0] : '', msg: '已同步到线上，约 1 分钟内刷新就能看到' });
  })();
}

// ==================== 静态文件 ====================
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function serveFromDir(req, res, baseDir, relPath) {
  let rel = '';
  try {
    rel = decodeURIComponent(relPath.split('?')[0]);
  } catch (e) {
    res.writeHead(400); res.end('bad request'); return;
  }
  if (rel === '/' || rel === '') rel = '/index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const resolvedBase = path.resolve(baseDir);
  const full = path.resolve(resolvedBase, '.' + path.posix.normalize('/' + rel));
  if (full !== resolvedBase && !full.startsWith(resolvedBase + path.sep)) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h1>404</h1><p>找不到 ' + escapeHtml(rel) + '</p>');
      return;
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(full).pipe(res);
  });
}

function serveStatic(req, res, urlPath) {
  if (urlPath === '/admin') {
    res.writeHead(302, { Location: '/admin/' });
    res.end();
    return;
  }
  if (urlPath.startsWith('/admin/')) {
    return serveFromDir(req, res, ADMIN_DIR, urlPath.slice('/admin'.length));
  }
  return serveFromDir(req, res, SITE, urlPath);
}

// ==================== 上传 ====================
function saveUpload(buf, originalName) {
  const ext = (path.extname(originalName || '') || '.png').toLowerCase();
  const allow = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'];
  const safeExt = allow.includes(ext) ? ext : '.png';
  const d = new Date();
  const sub = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const dir = path.join(UPLOAD_DIR, sub);
  ensureDir(dir);
  const name = crypto.createHash('md5').update(buf).digest('hex').slice(0, 12) + safeExt;
  const full = path.join(dir, name);
  if (!fs.existsSync(full)) fs.writeFileSync(full, buf);
  return `/assets/upload/${sub}/${name}`;
}

// ==================== 路由 ====================
const server = http.createServer(async (req, res) => {
  if (!isAllowedHost(req.headers.host)) {
    return json(res, 403, { ok: false, error: '禁止非本机 Host 访问' }, req);
  }
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const p = u.pathname;

  if (req.headers.origin && !isAllowedOrigin(req.headers.origin)) {
    return json(res, 403, { ok: false, error: '禁止跨源访问本地后台' }, req);
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, Object.assign({
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,X-Filename',
    }, corsHeaders(req)));
    return res.end();
  }

  try {
    // 后台读取当前改动
    if (p === '/api/overrides' && req.method === 'GET') {
      return json(res, 200, { ok: true, overrides: loadOverrides() }, req);
    }

    // 后台保存改动（写入队列串行化，每次保存前自动备份）
    if (p === '/api/overrides' && req.method === 'POST') {
      const body = await readBody(req);
      const ov = JSON.parse(body.toString('utf8') || '{}');
      await enqueueWrite(() => saveOverrides(ov));
      return json(res, 200, { ok: true, savedAt: new Date().toISOString() }, req);
    }

    // 上传图片到本地磁盘
    if (p === '/api/upload' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.length) return json(res, 400, { ok: false, error: '空文件' }, req);
      const url = saveUpload(body, req.headers['x-filename'] || '');
      return json(res, 200, { ok: true, url }, req);
    }

    // 真正发布：合并 → 写 data.js → git 提交
    if (p === '/api/publish' && req.method === 'POST') {
      const r = await publish();
      return json(res, r && r.busy ? 409 : 200, r, req);
    }

    // 资讯状态：几小时前抓的、是否过期
    if (p === '/api/news/status' && req.method === 'GET') {
      let d = {};
      try { d = JSON.parse(fs.readFileSync(NEWS_JSON, 'utf8')); } catch (e) {}
      const age = newsAgeHours();
      return json(res, 200, {
        ok: true,
        count: (d.news || []).length,
        fetchedAt: d.fetched_at || null,
        ageHours: Math.round(age * 10) / 10,
        isStale: age >= NEWS_MAX_AGE_H,
        maxAgeHours: NEWS_MAX_AGE_H,
        busy: newsBusy,
      }, req);
    }

    // 手动强制更新资讯（不等过期）
    if (p === '/api/news/refresh' && req.method === 'POST') {
      const r = await autoUpdateNews('后台手动', true);
      return json(res, 200, r, req);
    }

    // 部署历史：查 / 手动清（平时不用管，发布时自动清）
    if (p === '/api/deployments' && req.method === 'GET') {
      const cfg = readDeployCfg();
      const token = readCfToken();
      if (!token) return json(res, 200, { ok: false, msg: '读不到 Cloudflare 登录令牌' }, req);
      let account = cfg.accountId || '';
      if (!account) {
        const a = await cfApi('GET', '/accounts', token);
        const first = ((a.body && a.body.result) || [])[0];
        account = first ? first.id : '';
      }
      if (!account) return json(res, 200, { ok: false, msg: '查不到 Cloudflare 账号 ID' }, req);
      const rows = await listDeployments(token, account, cfg.pagesProject || 'daohang-nav');
      return json(res, 200, {
        ok: true, total: rows.length, keep: Number(cfg.deployKeep) || 15,
        latest: rows[0] ? rows[0].created_on : null,
      }, req);
    }
    if (p === '/api/deployments/cleanup' && req.method === 'POST') {
      const keep = Number(readDeployCfg().deployKeep) || 15;
      const r = await cleanupDeployments(keep);
      return json(res, 200, r, req);
    }

    // 状态
    if (p === '/api/status' && req.method === 'GET') {
      const ov = loadOverrides();
      let base = null;
      try { base = loadBaseData(); } catch (e) {}
      return json(res, 200, {
        ok: true,
        overridesFile: fs.existsSync(OVERRIDES_FILE),
        editedDapps: ov.dapps ? Object.keys(ov.dapps).length : 0,
        baseDapps: base ? (base.dapps || []).length : 0,
        baseSections: base ? (base.sections || []).length : 0,
        lastPublish: fs.existsSync(DATA_JS) ? fs.statSync(DATA_JS).mtime.toISOString() : null,
      }, req);
    }

    if (p.startsWith('/api/')) return json(res, 404, { ok: false, error: '未知接口 ' + p }, req);
    return serveStatic(req, res, p);
  } catch (err) {
    return json(res, 500, { ok: false, error: String(err && err.message || err) }, req);
  }
});

// ==================== 资讯自动更新（服务自己干，不靠系统定时） ====================
// 为什么不用 launchd / cron：那玩意儿要么要系统权限，要么开机才跑。
// 这套的判断标准很简单——你开着后台，它就顺手把过期资讯更新掉。
const NEWS_JSON = path.join(ROOT, '构建', 'news_latest.json');
const NEWS_FETCHER = path.join(ROOT, '构建', 'fetch_news.js');
const NEWS_LOG = path.join(ROOT, '构建', 'auto_news.log');
const NEWS_MAX_AGE_H = Number.isFinite(Number(process.env.NEWS_MAX_AGE_H))
  ? Number(process.env.NEWS_MAX_AGE_H) : 4; // 超过几小时算过期（设 0 = 每次启动都抓）

function newsLog(msg) {
  const line = '[' + new Date().toLocaleString('zh-CN', { hour12: false }) + '] ' + msg;
  console.log(line);
  try { fs.appendFileSync(NEWS_LOG, line + '\n'); } catch (e) {}
}

function newsAgeHours() {
  try {
    const d = JSON.parse(fs.readFileSync(NEWS_JSON, 'utf8'));
    const t = d && d.fetched_at ? Date.parse(d.fetched_at) : 0;
    return t ? (Date.now() - t) / 3600000 : 9999;
  } catch (e) { return 9999; }
}

function newsFingerprint() {
  try {
    return crypto.createHash('md5').update(JSON.stringify(loadOverrides().news || [])).digest('hex');
  } catch (e) { return 'none'; }
}

let newsBusy = false;
async function autoUpdateNews(trigger, force) {
  if (newsBusy) return { ok: false, busy: true };
  const age = newsAgeHours();
  if (!force && age < NEWS_MAX_AGE_H) return { ok: true, skipped: true, ageHours: age };

  newsBusy = true;
  newsLog('开始更新（' + trigger + '）：上次抓取在 ' + age.toFixed(1) + ' 小时前');
  try {
    const before = newsFingerprint();
    await new Promise((resolve, reject) => {
      execFile(process.execPath, [NEWS_FETCHER, '--apply'],
        { cwd: ROOT, timeout: 90000, maxBuffer: 10 * 1024 * 1024 },
        (e) => (e ? reject(e) : resolve()));
    });
    if (before === newsFingerprint()) {
      newsLog('抓取完成，内容与之前相同，不重复发布');
      return { ok: true, changed: false };
    }
    const r = await publish();
    newsLog('已发布并上线：' + String((r && r.msg) || ''));
    return { ok: true, changed: true, result: r };
  } catch (e) {
    newsLog('更新失败：' + String((e && e.message) || e));
    return { ok: false, error: String((e && e.message) || e) };
  } finally {
    newsBusy = false;
  }
}

// ==================== 命令行模式（给定时任务用） ====================
// node server.js --publish-only  → 只跑一次「发布」流程，不启动服务、不开浏览器
if (process.argv.includes('--publish-only')) {
  publish().then((r) => {
    console.log(JSON.stringify(r));
    process.exit(r && r.ok ? 0 : 1);
  }).catch((e) => {
    console.error('发布失败:', String((e && e.message) || e));
    process.exit(1);
  });
} else {
server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ==========================================');
  console.log('     Web3 导航站 · 本地后台已启动');
  console.log('  ==========================================');
  console.log('');
  console.log('    前台：http://127.0.0.1:' + PORT + '/');
  console.log('    后台：http://127.0.0.1:' + PORT + '/admin/');
  console.log('');
  console.log('    改动会直接写进硬盘上的文件，关掉这个窗口只是停止服务。');
  console.log('    按 Ctrl + C 停止。');
  console.log('');
  // 自动打开浏览器（可用 NO_OPEN=1 关掉，方便脚本里跑）
  if (!process.env.NO_OPEN) {
    const { exec } = require('child_process');
    exec(`open "http://127.0.0.1:${PORT}/admin/"`, () => {});
  }

  // 资讯自动更新：启动 6 秒后先查一次（过期就抓），之后每 30 分钟查一次
  // 想临时关掉：启动时加 NO_AUTO_NEWS=1
  if (!process.env.NO_AUTO_NEWS) {
    setTimeout(() => autoUpdateNews('服务启动'), 6000);
    setInterval(() => autoUpdateNews('定时检查'), 30 * 60 * 1000);
  }
});
}
