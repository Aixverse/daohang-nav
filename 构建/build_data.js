/* ==========================================================================
   统一数据模型生成脚本
   把 TokenPocket 抓取快照 + AI 工具 转换为「全站可编辑」的统一静态数据结构,
   输出 data/data.js(浏览器用,window.NAV_DATA)+ 全量 JSON 备份。

   数据模型设计(后台与前端共用):
   NAV_DATA = {
     version,
     blockchains: [{id,name,icon,symbol}],          // 网络(区块链)清单,用于网络二级筛选
     sections: [                                     // 板块 = 左导航项(可排序/增删改)
       {
         id, title, icon, type, sort,               // type: 'blockchain' | 'general'
         sublabels: [...],                          // 非区块链板块的二级标签;空=不分类
         risk: 'on'|'off',                          // 板块级风险提示默认(区块链默认 on,非区块链默认 off)
         items: [ {dappId} ... ]                    // 板块下的网址 id(引用 dapps)
       }
     ],
     dapps: [                                        // 全部网址(抓取+AI+自定义),统一结构
       {
         id, title, url, desc, icon,
         chains: [id...],                            // 引用的网络 id(blockchains)
         categories: [sectionId...],                 // 归属的板块 id(可多属)
         tags: [ {label,color} ... ],                // 角标
         risk: 'on'|'off'|'inherit',                 // 网址级风险:on=强制显示 off=强制不显示 inherit=跟随板块
         sublabel: '' ,                              // 非区块链板块里归属的二级标签(如 '对话')
         sort: n,                                    // 板块内排序
         tokens:[], tutorial:[],                     // 附加信息(弹窗用)
       }
     ],
     home_sections: [...],  // 首页分组(保留原展示形态)
     banners: [...],        // 首页 banner(左右各一,可后台改)
     news: [...],           // 最新资讯
     info: { title, desc }  // 站点信息
   }

   说明:此脚本把「板块」从原来「47 个分类里挑 15 个功能分类」升级为:
   - 区块链板块:原本按公链分组(如 ETH/BSC/SOL...),但用户要求导航里去掉公链,
     区块链板块 = 原 15 个功能分类(新品/DEX/借贷/...)+ 它们共享网络二级筛选。
     因此一个「区块链板块」= 一个功能分类,内部按网络二次筛选。
   - 非区块链板块:AI 工具(带二级标签),以及未来的自定义板块。
   ========================================================================== */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;                                  // 构建/
const SITE = path.join(ROOT, '..', '站点');               // 站点源码
const DATA = path.join(SITE, 'data');                    // 输出 data.js 到 站点/data
const DATA_BACKUP_DIR = path.join(ROOT, '..', '数据');    // nav_data.json 统一输出到 数据/

// 读取抓取快照（放在构建目录里，不进上线包）
const tpRawPath = path.join(ROOT, 'tp_slim.json');
const tp = JSON.parse(fs.readFileSync(tpRawPath, 'utf8'));

// 读取 AI 工具源(文本,去掉 window.AI_TOOLS 包装)
const aiSrc = fs.readFileSync(path.join(ROOT, 'ai_tools.js'), 'utf8');
const aiMatch = aiSrc.match(/AI_TOOLS\s*=\s*(\[[\s\S]*?\])\s*;/);
let aiTools = [];
if (aiMatch) {
  try { aiTools = JSON.parse(aiMatch[1]); } catch (e) { aiTools = []; }
}

// ---------- 公链(网络)分类名 ----------
const NETWORK_CATS = ['ETH','Blast','BTC','BSC','SOL','ZetaChain','Polygon','ARB','OP','ETH 2.0','Arb-Nova','FTM','TRON','Solana','Aptos','CFX','Heco','BTTC','AVAX','WAX','ETC','OKC','Harmony','Klaytn','IOST','HALO','Moonbeam','PlatON','EOS','Kusama','Aurora','Polkadot'];

// ---------- 板块图标映射(功能分类 + 特殊项) ----------
const CAT_ICONS = {
  'hot': 'ri-fire-fill',
  'ai': 'ri-robot-2-fill',
  'collect': 'ri-star-fill',
  '新品': 'ri-sparkling-2-fill',
  'DEX': 'ri-swap-box-fill',
  '跨链桥': 'ri-route-line',
  '借贷': 'ri-bank-line',
  '质押': 'ri-shield-star-fill',
  'NFT': 'ri-image-2-fill',
  '领水工具': 'ri-drop-fill',
  'DeFi': 'ri-fingerprint-line',
  '币安 Alpha': 'ri-vip-crown-fill',
  '任务平台': 'ri-task-line',
  'GameFi': 'ri-gamepad-fill',
  '工具': 'ri-tools-fill',
  '浏览器': 'ri-global-line',
  '其它': 'ri-more-fill',
  '铭文': 'ri-barcode-box-fill'
};

// ---------- 解析 TP 数据 ----------
const categories = tp.categories || [];
const blockchains = tp.blockchains || [];
const homeSections = tp.home_sections || [];
const tpDapps = tp.dapps || [];   // 注意:tp_slim.json 里可能字段名不同,需确认

// 网络 name → id 映射(dapp.chains 字段是 [{n(name),i(icon)}],无 id,需反查)
const chainIdByName = {};
blockchains.forEach(b => { chainIdByName[b.name] = b.id; });

// 公链分类名 → blockchains.id 映射(用于 fallback:dapp.categories 里公链是纯字符串时反查)
// 注意:categories 表的公链 id(如 ETH=40)与 blockchains 表的 id(以太坊=1)不同,须统一到 blockchains.id
const chainNameAlias = {
  'ETH': '以太坊', 'ETH 2.0': '以太坊', 'Blast': 'Blast', 'BTC': '比特币',
  'BSC': '币安智能链', 'SOL': 'Solana', 'ZetaChain': 'ZetaChain', 'Polygon': 'Polygon',
  'ARB': 'Arbitrum', 'OP': 'Optimism', 'Arb-Nova': 'Arbitrum Nova', 'FTM': 'Fantom',
  'TRON': 'Tron', 'Solana': 'Solana', 'Aptos': 'Aptos', 'CFX': 'Conflux',
  'Heco': 'HECO', 'BTTC': 'BitTorrent', 'AVAX': 'Avalanche', 'WAX': 'WAX',
  'ETC': 'Ethereum Classic', 'OKC': 'OKT Chain', 'Harmony': 'Harmony', 'Klaytn': 'Klaytn',
  'IOST': 'IOST', 'HALO': 'HALO', 'Moonbeam': 'Moonbeam', 'PlatON': 'PlatON',
  'EOS': 'EOS', 'Kusama': 'Kusama', 'Aurora': 'Aurora', 'Polkadot': 'Polkadot'
};
// 反查:先看 blockchains.name 里是否有完全一致的,否则用 alias
const blockchainNameSet = {};
blockchains.forEach(b => { blockchainNameSet[b.name] = b.id; });
function resolveChainId(name) {
  if (chainIdByName[name] != null) return chainIdByName[name];
  // 公链分类名 → 需 alias 映射
  const alias = chainNameAlias[name];
  if (alias && chainIdByName[alias] != null) return chainIdByName[alias];
  // 最后:模糊匹配(去掉空格/大小写)
  const norm = (name || '').replace(/\s+/g, '').toLowerCase();
  for (let i = 0; i < blockchains.length; i++) {
    if (blockchains[i].name.replace(/\s+/g, '').toLowerCase() === norm) return blockchains[i].id;
  }
  return null;
}

// 兼容:tp_slim.json 与 tp_data.js 结构可能不同,先探测
console.log('tp_slim 顶层键:', Object.keys(tp));
if (!tpDapps.length && tp.dapps && tp.dapps.length) {
  // ok
}
console.log('categories', categories.length, 'blockchains', blockchains.length, 'dapps', tpDapps.length);

// ---------- 构建板块(sections) ----------
// 区块链板块 = 功能分类(15个)
// 非区块链板块 = AI(1个,带二级标签)
const funcCats = categories.filter(c => NETWORK_CATS.indexOf(c.title) < 0);

const sections = [];

// 热门 / 收藏 作为固定特殊板块(排序置顶)
// 这里板块 id 用前缀区分:固定项 'hot'/'collect',功能分类用原 id
sections.push({
  id: 'collect',
  key: 'collect',
  title: '我的收藏',
  icon: 'ri-star-fill',
  type: 'general',
  fixed: true,
  sort: 0,
  sublabels: [],
  risk: 'off',
});

sections.push({
  id: 'hot',
  key: 'hot',
  title: '热门',
  icon: 'ri-fire-fill',
  type: 'general',
  fixed: true,
  sort: 1,
  sublabels: [],
  risk: 'off',
});

// 功能分类 → 区块链板块(带网络二级筛选)
funcCats.forEach((c, i) => {
  sections.push({
    id: c.id,
    key: String(c.id),
    title: c.title,
    icon: CAT_ICONS[c.title] || 'ri-apps-2-line',
    type: 'blockchain',
    fixed: false,
    sort: i + 2,
    sublabels: [],
    risk: 'on',
  });
});

// AI 板块(非区块链,带二级标签)
const aiSublabels = ['对话', '编程', '搜索', '办公', '图像', '视频'];
sections.push({
  id: 'ai',
  key: 'ai',
  title: 'AI 工具',
  icon: 'ri-robot-2-fill',
  type: 'general',
  fixed: false,
  sort: 999,
  sublabels: aiSublabels,
  risk: 'off',
});

// ---------- 构建统一 dapps ----------
const sectionIdByTitle = {};
sections.forEach(s => { if (!s.fixed) sectionIdByTitle[s.title] = s.id; });
// 收藏/热门/AI 的 key 也映射
sectionIdByTitle['AI 工具'] = 'ai';

const dapps = [];

// 1) 抓取的 dapps
(tpDapps || []).forEach((d, idx) => {
  // categories 是 [ {id,title,order} ],区分功能分类与公链
  const cats = (d.categories || []).map(c => (typeof c === 'string' ? { id: null, title: c } : c));
  const funcSectionTitles = cats
    .filter(c => NETWORK_CATS.indexOf(c.title) < 0 && c.title)
    .map(c => c.title);
  const chainTitles = cats
    .filter(c => NETWORK_CATS.indexOf(c.title) >= 0)
    .map(c => c.title);
  // 归属的板块 id(功能分类)
  const sectionIds = funcSectionTitles
    .map(t => sectionIdByTitle[t])
    .filter(Boolean);
  // 去重
  const uniqSections = Array.from(new Set(sectionIds));

  // chains:优先用 d.chains(通过 name 反查 blockchains.id),否则用 category 公链标题反查
  let chains = (d.chains || []).map(c => chainIdByName[c.n]).filter(v => v != null);
  if (!chains.length && chainTitles.length) {
    chains = chainTitles.map(t => resolveChainId(t)).filter(v => v != null);
  }

  dapps.push({
    id: d.id,
    title: d.title || '',
    url: d.url || '',
    desc: d.desc || '',
    icon: d.icon || d.icon_url || '',
    chains: chains,
    sections: uniqSections,          // 归属板块 id
    tags: d.tag ? [d.tag] : [],
    risk: 'inherit',
    sublabel: '',
    sort: idx,
    tokens: d.tokens || [],
    tutorial: d.tutorial || [],
    source: 'tp',
    isAI: false,
  });
});

// 2) home_sections 里不在主数组的 dapp(如 Uniswap Earn Hub 等9个)也纳入统一 dapps,保证后台可编辑
const mainIds = {};
tpDapps.forEach(d => { mainIds[d.id] = 1; });
(homeSections || []).forEach(s => {
  (s.dapps || []).forEach(x => {
    if (!mainIds[x.id]) {
      dapps.push({
        id: x.id,
        title: x.title || '',
        url: x.url || '',
        desc: x.desc || '',
        icon: x.icon || '',
        chains: [],
        sections: [],
        tags: [],
        risk: 'inherit',
        sublabel: '',
        sort: 9999,
        tokens: x.tokens || [],
        tutorial: x.tutorial || [],
        source: 'tp',
        isAI: false,
      });
      mainIds[x.id] = 1;
    }
  });
});

// 3) AI 工具
aiTools.forEach((a, idx) => {
  dapps.push({
    id: a.id,           // 'ai-0' 等
    title: a.title || '',
    url: a.url || '',
    desc: a.desc || '',
    icon: a.icon || '',
    chains: [],
    sections: ['ai'],
    tags: [],
    risk: 'off',
    sublabel: a.category || '',
    sort: idx,
    tokens: [],
    tutorial: [],
    source: 'ai',
    isAI: true,
  });
});

// 排序:板块内 sort 保序
sections.forEach(s => {
  const list = dapps.filter(d => d.sections.indexOf(s.id) >= 0);
  list.forEach((d, i) => { d.sort = i; });
});

// ---------- banners ----------
const bannerSec = homeSections.find(s => s.disp === 5);
const banners = (bannerSec && bannerSec.banners) ? bannerSec.banners.map((b, bi) => ({
  id: 'b' + bi,
  slot: b.slot || (bi % 2 === 0 ? 'left' : 'right'),
  img: b.img_pc || b.img || '',
  url: b.url || b.link || '',
})) : [];

// ---------- news ----------
// 优先用 fetch_news.js 抓来的最新中文资讯（news_latest.json），
// 没有或抓取失败时回退到 tp_slim.json 里的旧快照，避免资讯区空白。
const newsSec = homeSections.find(s => s.disp === 1);
let news = (newsSec && newsSec.infos) ? newsSec.infos : [];
try {
  const latestPath = path.join(ROOT, 'news_latest.json');
  if (fs.existsSync(latestPath)) {
    const latest = JSON.parse(fs.readFileSync(latestPath, 'utf8'));
    if (Array.isArray(latest.news) && latest.news.length) {
      news = latest.news;
      console.log('  资讯: 使用 news_latest.json（' + news.length + ' 条，抓取于 ' + latest.fetched_at + '）');
    }
  }
} catch (e) {
  console.warn('  资讯: 读取 news_latest.json 失败，回退旧快照:', e.message);
}

// ---------- 数据清洗 ----------
// 1) tp:// 是 TokenPocket 客户端内部跳转，网页上点了没任何反应 → 去掉
// 2) 缺协议的裸域名（daos.fun / t.me/xxx）补 https://，否则点了不跳
// 3) 标题 + 链接完全相同的重复项只留第一条
(function cleanDapps() {
  const before = dapps.length;
  dapps.forEach(d => {
    let u = (d.url || '').trim();
    if (u && !/^[a-z][a-z0-9+.-]*:\/\//i.test(u) && /^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(u)) {
      d.url = 'https://' + u;
    }
  });
  const noTp = dapps.filter(d => !/^tp:\/\//i.test(String(d.url || '').trim()));
  const seen = new Set();
  const uniq = noTp.filter(d => {
    const k = (d.title || '').trim() + '|' + String(d.url || '').trim().replace(/\/+$/, '');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  dapps.length = 0;
  dapps.push(...uniq);
  console.log('  清洗: ' + before + ' → ' + dapps.length + ' 条（去掉 tp:// 内部跳转与完全重复项）');
})();

// ---------- 组装 ----------
const NAV_DATA = {
  version: 2,
  info: {
    title: tp.meta && tp.meta.title ? tp.meta.title : 'CORVOD 导航',
    desc: '去中心化应用商店 · 发现优质 DApp',
  },
  blockchains,
  sections,
  dapps,
  home_sections: homeSections,
  banners,
  news,
};

// ---------- 输出 ----------
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(DATA_BACKUP_DIR, { recursive: true });
const outJs = '/* 统一可编辑数据(自动生成,后台改动后重新导出) */\nwindow.NAV_DATA = ' + JSON.stringify(NAV_DATA) + ';\n';
fs.writeFileSync(path.join(DATA, 'data.js'), outJs);
fs.writeFileSync(path.join(DATA_BACKUP_DIR, 'nav_data.json'), JSON.stringify(NAV_DATA, null, 2));

console.log('生成完成:');
console.log('  sections:', sections.length, '个板块');
console.log('    blockchain:', sections.filter(s => s.type === 'blockchain').length);
console.log('    general:', sections.filter(s => s.type === 'general').length);
console.log('  dapps:', dapps.length, '个网址(tp 抓取 + AI)');
console.log('    tp:', dapps.filter(d => d.source === 'tp').length);
console.log('    ai:', dapps.filter(d => d.source === 'ai').length);
console.log('  blockchains:', blockchains.length);
console.log('  banners:', banners.length, 'news:', news.length);
console.log('  data.js 大小:', (fs.statSync(path.join(DATA, 'data.js')).size / 1024).toFixed(1), 'KB');