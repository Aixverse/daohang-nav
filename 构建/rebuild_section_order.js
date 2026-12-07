/**
 * 重建每个分类的独立顺序表 sectionOrders
 *
 * 背景：一个网址常同时属于多个分类，用单一全局 sort 不可能让每个分类
 *       都按 TP 官网顺序排。正确做法是每个分类存自己的顺序表。
 *
 * 数据来源：构建/tp_order.json（从 TP 官网实时接口抓取）
 * 只加字段，不改任何网址内容。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, '站点', 'data', 'data.js');
const ORDER = path.join(__dirname, 'tp_order.json');

const order = JSON.parse(fs.readFileSync(ORDER, 'utf8'));
const src = fs.readFileSync(DATA, 'utf8');
const D = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));

const ids = new Set(D.dapps.map((d) => String(d.id)));
const sectionOrders = {};

order.categories.forEach((c) => {
  const sid = String(c.hid);
  // 只保留本地存在的 id；TP 已下架的留空由前端按原顺序处理
  sectionOrders[sid] = (c.order || [])
    .map(String)
    .filter((id) => ids.has(id));
});

// 热门榜顺序也存一份（首页首块用）
sectionOrders.hot = (order.hot_list || []).map(String).filter((id) => ids.has(id));

D.sectionOrders = sectionOrders;

const out = '/* 统一可编辑数据(后台发布生成) */\nwindow.NAV_DATA = ' + JSON.stringify(D) + ';\n';
fs.writeFileSync(DATA, out, 'utf8');

console.log('写入 sectionOrders:', Object.keys(sectionOrders).length, '张表');
Object.keys(sectionOrders).forEach((k) => {
  console.log(' ', String(k).padEnd(6), sectionOrders[k].length, '条');
});
