/**
 * 数据清洗（可重复执行，幂等）
 *
 * 用法：
 *   node 构建/clean_data.js            清洗 站点/data/data.js（前台上线用的那份）
 *   node 构建/clean_data.js --base     清洗 数据/nav_data.json（重新构建用的源数据）
 *
 * 做三件事：
 *   1) 删掉 tp:// 开头的条目 —— 那是 TokenPocket 客户端内部跳转，网页上点了没反应
 *   2) 裸域名补 https:// —— 否则点卡片不跳转
 *   3) 标题 + 链接完全相同的重复卡片只留第一条
 *
 * 注意：build_data.js 里也有同样一段清洗，重新生成数据后不用再手动跑。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const useBase = process.argv.includes('--base');
const FILE = useBase
  ? path.join(ROOT, '数据', 'nav_data.json')
  : path.join(ROOT, '站点', 'data', 'data.js');

const raw = fs.readFileSync(FILE, 'utf8');

function pickJson(text) {
  const i = text.indexOf('{');
  const j = text.lastIndexOf('}');
  if (i < 0 || j < 0) throw new Error('找不到 JSON 主体');
  return { head: text.slice(0, i), body: JSON.parse(text.slice(i, j + 1)), tail: text.slice(j + 1) };
}

const { head, body, tail } = pickJson(raw);
const dapps = body.dapps || [];
const before = dapps.length;

// 1) 裸域名补协议
let fixedUrl = 0;
for (const d of dapps) {
  const u = String(d.url || '').trim();
  if (u && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u) && /^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(u)) {
    d.url = 'https://' + u;
    fixedUrl++;
  }
}

// 2) 去掉 tp:// 内部跳转
const noTp = dapps.filter((d) => !/^tp:\/\//i.test(String(d.url || '').trim()));

// 3) 标题 + 链接完全相同的去重
const seen = new Set();
const uniq = [];
for (const d of noTp) {
  const key = String(d.title || '').trim() + '|' + String(d.url || '').trim().replace(/\/+$/, '');
  if (seen.has(key)) continue;
  seen.add(key);
  uniq.push(d);
}

body.dapps = uniq;

// 4) 首页分组里也内嵌了一份卡片副本，同样要清洗（否则点了不跳）
let groupRemoved = 0;
const hs = Array.isArray(body.home_sections) ? body.home_sections : [];
for (const h of hs) {
  const list = Array.isArray(h.dapps) ? h.dapps : null;
  if (!list) continue;
  const before2 = list.length;
  const cleaned = [];
  const seen2 = new Set();
  for (const d of list) {
    const u = String(d.url || '').trim();
    if (/^tp:\/\//i.test(u)) continue;
    if (u && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u) && /^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(u)) {
      d.url = 'https://' + u;
    }
    const k = String(d.title || '').trim() + '|' + String(d.url || '').trim().replace(/\/+$/, '');
    if (seen2.has(k)) continue;
    seen2.add(k);
    cleaned.push(d);
  }
  h.dapps = cleaned;
  // 一组里八成以上都是死链（比如「收益专区」9 张里 8 张是 tp://），整组撤掉，别留一张孤零零的
  if (before2 > 0 && cleaned.length < before2 * 0.3) {
    h._drop = true;
    groupRemoved++;
  }
}
body.home_sections = hs.filter((h) => !h._drop);

const out = useBase
  ? JSON.stringify(body, null, 2)
  : head + JSON.stringify(body) + tail;
fs.writeFileSync(FILE, out, 'utf8');

console.log('文件: ' + path.relative(ROOT, FILE));
console.log('  网址: ' + before + ' → ' + uniq.length + '（去掉 ' + (before - uniq.length) + ' 条）');
console.log('  补全 https:// 的: ' + fixedUrl);
console.log('  首页分组: 撤掉 ' + groupRemoved + ' 个（组内八成以上是死链）');
