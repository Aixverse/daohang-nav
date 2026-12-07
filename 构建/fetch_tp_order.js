/**
 * 抓取 TokenPocket DApp 商店的真实数据顺序
 * 来源：TP 官网前端正在调用的同一个接口 preserver.mytokenpocket.vip
 * 输出：构建/tp_order.json  —— 只存顺序和中文名映射，不覆盖本地内容
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const HOST = 'preserver.mytokenpocket.vip';
const HEADERS = { lang: 'zh', os: 'web', 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36' };
const OUT = path.join(__dirname, 'tp_order.json');

function get(p) {
  return new Promise((resolve, reject) => {
    https.get({ host: HOST, path: p, headers: HEADERS, timeout: 30000 }, (r) => {
      let b = '';
      r.on('data', (c) => (b += c));
      r.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error(p + ' 返回非JSON: ' + b.slice(0, 100))); } });
    }).on('error', reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const result = { fetched_at: new Date().toISOString(), source: HOST, categories: [], hot_list: [], home_sections: [] };

  // 1) 分类列表
  const cats = (await get('/v1/application/category_list')).data || [];
  console.log('分类数:', cats.length);
  result.categories = cats.map((c) => ({ hid: c.hid, title: c.title }));

  // 2) 每个分类的真实顺序（count=500 一次拿全）
  for (const c of cats) {
    const url = `/v1/application/category_dapplist?category_id=${c.hid}&start=0&count=500&version=10.0.0`;
    const data = await get(url);
    const list = (data.data && (data.data.dapp_list || data.data.list)) || [];
    const ids = list.map((x) => String(x.hid));
    result.categories.find((x) => x.hid === c.hid).order = ids;
    // 中文名映射（接口 lang=zh 返回中文标题）
    result.categories.find((x) => x.hid === c.hid).titles = list.map((x) => x.title);
    console.log(`  ${c.title} (${c.hid}): ${ids.length} 条`);
    await sleep(250);
  }

  // 3) 热门榜
  const hot = (await get('/v1/application/hot_list')).data || [];
  result.hot_list = hot.map((x) => String(x.hid));
  console.log('热门榜:', result.hot_list.length, '条');

  // 4) 首页板块（home_sections）
  const home = (await get('/v1/application/home_section_list')).data || [];
  result.home_sections = home.map((s) => ({
    category_id: s.category_id,
    title: s.title || '',
    content: s.content || '',
    display_type: s.display_type,
    data_type: s.data_type,
    ids: (s.dapp_list || []).map((x) => String(x.hid)),
    infos: (s.infos || []).map((x) => ({ title: x.title, desc: x.desc, img: x.img || x.image || '' })),
    banners: (s.banners || []).map((x) => ({ img: x.img, img_pc: x.img_pc || x.img, url: x.url || '' }))
  }));
  console.log('首页板块:', result.home_sections.length, '块');
  result.home_sections.forEach((s, i) => console.log(`  ${i + 1}. ${s.title || '(首块)'} dt=${s.display_type} ids=${s.ids.length} infos=${s.infos.length} banners=${s.banners.length}`));

  fs.writeFileSync(OUT, JSON.stringify(result, null, 2), 'utf8');
  console.log('\n已写入:', OUT, (fs.statSync(OUT).size / 1024).toFixed(0) + 'KB');
})().catch((e) => { console.error('抓取失败:', e); process.exit(1); });
