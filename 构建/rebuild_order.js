/**
 * 用 TP 官网真实顺序重建本地 data.js 的排序
 * - 只改 dapps 数组顺序 + sort 字段 + sections 顺序
 * - 不改任何网址标题/链接/简介/图标/分类归属
 * - 本地自定义内容（AI 工具等）保留在末尾
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, '站点', 'data', 'data.js');
const ORDER = path.join(__dirname, 'tp_order.json');

const order = JSON.parse(fs.readFileSync(ORDER, 'utf8'));
let src = fs.readFileSync(DATA, 'utf8');
const D = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));

const byId = new Map(D.dapps.map((d) => [String(d.id), d]));
const used = new Set();
const ranked = [];

// 1) 按 TP 各分类顺序，逐个把网址排进来（第一次出现的顺序为准）
//    分类顺序按 TP 官网 category_list 的顺序
order.categories.forEach((c) => {
  (c.order || []).forEach((id) => {
    if (used.has(id)) return;
    const d = byId.get(id);
    if (!d) return;
    used.add(id);
    ranked.push(d);
  });
});

// 2) TP 热门榜里本地有、但上面没覆盖到的（理论上不会发生）
order.hot_list.forEach((id) => {
  if (used.has(id)) return;
  const d = byId.get(id);
  if (d) { used.add(id); ranked.push(d); }
});

// 3) 本地剩下的（AI 工具等自定义/TP 已下架的）按原 sort 追加到末尾，不丢
const rest = D.dapps.filter((d) => !used.has(String(d.id)))
  .sort((a, b) => (a.sort == null ? 1e9 : a.sort) - (b.sort == null ? 1e9 : b.sort));
rest.forEach((d) => ranked.push(d));

// 4) 重排后重写 sort（全局序号）
ranked.forEach((d, i) => { d.sort = i; });

// 5) 板块顺序：按 TP 官网，收藏/热门置顶，AI 保留在末尾，新品/其它按用户要求处理
const tpOrder = order.categories.map((c) => String(c.hid));
const rank = {};
tpOrder.forEach((id, i) => (rank[id] = i));
const sectionRank = (id) => {
  const s = String(id);
  if (s === 'collect') return -2;
  if (s === 'hot') return -1;
  if (s === 'ai') return 9999;
  if (s === '13') return 9998;       // 新品：从导航拿掉，数据保留
  return rank[s] == null ? 9000 + Number(s) : rank[s];
};
D.sections.sort((a, b) => sectionRank(a.id) - sectionRank(b.id));
D.sections.forEach((s, i) => (s.sort = i));

// 6) 导航过滤：新品(13) 标记 hidden，不删数据
D.sections.forEach((s) => { if (String(s.id) === '13') s.hidden = true; });

D.dapps = ranked;

// 7) 写回
const out = '/* 统一可编辑数据(后台发布生成) */\nwindow.NAV_DATA = ' + JSON.stringify(D) + ';\n';
fs.writeFileSync(DATA, out, 'utf8');

console.log('重排完成:');
console.log('  dapps:', ranked.length, '（TP 排序覆盖', ranked.length - rest.length, '条，末尾保留本地专属', rest.length, '条）');
console.log('  板块顺序:', D.sections.map((s) => (s.hidden ? '[隐藏]' : '') + s.title).join(' / '));
console.log('\nDEX 前 12（应与 TP 截图一致）:');
const dex = D.dapps.filter((d) => (d.sections || []).map(String).includes('207')).slice(0, 12);
dex.forEach((d, i) => console.log('  ' + (i + 1) + '.', d.title));
