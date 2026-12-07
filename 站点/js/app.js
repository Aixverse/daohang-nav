/* ==========================================================================
   Web3 导航 · 前端(纯静态版)
   数据源:window.NAV_DATA(data/data.js,统一可编辑模型)
   编辑覆盖:localStorage『nav_overrides』(后台改动,前端读取时合并)
   ========================================================================== */
(function () {
  'use strict';

  // ---------- 小工具 ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    var t = $('#tp-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'tp-toast';
      t.className = 'tp-toast';
      document.body.appendChild(t);
    }
    t.innerHTML = '<i class="ri-checkbox-circle-fill"></i><span>' + esc(msg) + '</span>';
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  // ---------- 深色模式 ----------
  var THEME_KEY = 'web3nav_theme';
  function applyTheme(dark) {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var icon = dark ? '<i class="ri-sun-line"></i>' : '<i class="ri-moon-line"></i>';
    // 桌面在侧栏底部、手机在顶栏，两个按钮同步图标
    ['#theme-toggle', '#theme-toggle-m'].forEach(function (sel) {
      var b = $(sel);
      if (b) b.innerHTML = icon;
    });
    try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch (e) {}
  }
  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
    var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(dark);
  }
  function toggleTheme() {
    applyTheme(document.documentElement.getAttribute('data-theme') !== 'dark');
  }

  // ---------- 收藏(localStorage,像浏览器标签) ----------
  var COLLECT_KEY = 'web3nav_collect';
  var collect = loadCollect();
  function loadCollect() { try { return JSON.parse(localStorage.getItem(COLLECT_KEY)) || []; } catch (e) { return []; } }
  function saveCollect() { try { localStorage.setItem(COLLECT_KEY, JSON.stringify(collect)); } catch (e) {} }
  function isCollected(id) { return collect.some(function (c) { return String(c.id) === String(id); }); }
  function toggleCollect(dapp) {
    var i = collect.findIndex(function (c) { return String(c.id) === String(dapp.id); });
    if (i >= 0) { collect.splice(i, 1); toast('已取消收藏'); }
    else { collect.push(dapp); toast('已加入收藏'); }
    saveCollect();
  }

  // ---------- 数据层:基线 + localStorage 覆盖合并 ----------
  var BASE = window.NAV_DATA;
  var OVERRIDE_KEY = 'nav_overrides';
  var D; // 合并后的全局数据(引用,不要改 BASE)

  function loadOverrides() {
    try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY)) || null; } catch (e) { return null; }
  }
  // 合并覆盖:overrides 是 { dapps: {id: patch}, sections: [...完整的], banners: [...], news: [...], info: {...} }
  function mergeData(base, ov) {
    if (!ov) return base;
    var out = JSON.parse(JSON.stringify(base));
    // sections 整体覆盖(后台维护完整数组)
    if (Array.isArray(ov.sections)) out.sections = JSON.parse(JSON.stringify(ov.sections));
    // dapps 按 id patch —— 关键:必须保留原始数组顺序
    // (旧写法用 Object.keys(对象) 重建数组,数字键会被强制升序,等于每次保存都把全站顺序重排一遍)
    if (ov.dapps && Array.isArray(out.dapps)) {
      var pos = {};
      out.dapps.forEach(function (d, i) { pos[String(d.id)] = i; });
      var added = [];
      Object.keys(ov.dapps).forEach(function (id) {
        var patch = ov.dapps[id];
        var at = pos[String(id)];
        if (patch === null) {
          if (at != null) out.dapps[at] = null;      // 先标记删除
        } else if (at != null) {
          Object.assign(out.dapps[at], patch);       // 原地打补丁,位置不变
        } else {
          added.push(patch);                          // 新增的追加到末尾
        }
      });
      out.dapps = out.dapps.filter(Boolean).concat(added);
    }
    // banners / news / info 整体覆盖
    if (Array.isArray(ov.banners)) out.banners = ov.banners;
    if (Array.isArray(ov.news)) out.news = ov.news;
    if (ov.info) out.info = Object.assign({}, out.info || {}, ov.info);
    // 后台指定的每板块置顶（前10名）
    if (ov.topPicks) out.topPicks = ov.topPicks;
    // 新增的纯自定义 dapp(id 前缀 'custom-')放到 dapps 里(ov.dapps 已含,上面已合并)
    return out;
  }

  D = mergeData(BASE, loadOverrides());

  // 归一化:chains 可能是 id 数组,统一成 id 数组(前端展示时查 chainMap)
  var chainMap = {};
  (D.blockchains || []).forEach(function (b) { chainMap[String(b.id)] = b; });

  // 板块索引(字符串键,统一 id 类型)
  var sectionById = {};
  (D.sections || []).forEach(function (s) { sectionById[String(s.id)] = s; });

  // dapp 索引(字符串键,统一 id 类型)
  var dappById = {};
  (D.dapps || []).forEach(function (d) { dappById[String(d.id)] = d; });

  // 重建全部索引(换了一份数据后必须调用)
  function reindex() {
    chainMap = {};
    (D.blockchains || []).forEach(function (b) { chainMap[String(b.id)] = b; });
    sectionById = {};
    (D.sections || []).forEach(function (s) { sectionById[String(s.id)] = s; });
    dappById = {};
    (D.dapps || []).forEach(function (d) { dappById[String(d.id)] = d; });
  }

  // 用一份覆盖层刷新数据 + 重绘(后台改完后调用)
  function applyOverrides(ov) {
    D = mergeData(BASE, ov);
    reindex();
    if (typeof renderSideNav === 'function') renderSideNav();
    if (typeof renderFiltered === 'function') renderFiltered();
    if (typeof renderSiteInfo === 'function') renderSiteInfo();
    if (typeof renderFooterCredit === 'function') renderFooterCredit();
    if (typeof renderAdminLink === 'function') renderAdminLink();
    if (typeof renderRiskEntry === 'function') renderRiskEntry();
  }

  // 优先向本地后台服务要改动;连不上再用 localStorage(直接双击 html 打开时)
  function fetchOverrides(cb) {
    if (typeof fetch !== 'function') { cb(null); return; }
    fetch('/api/overrides', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { cb(d && d.ok ? (d.overrides || null) : null); })
      .catch(function () { cb(null); });
  }

  // ---------- 数据结构辅助 ----------
  function chainObjects(dapp) {
    // dapp.chains 是 id 数组 → 转成完整对象
    return (dapp.chains || []).map(function (cid) {
      return chainMap[String(cid)] || { id: cid, name: String(cid), icon: '', symbol: '' };
    });
  }
  function sectionTitle(dapp) {
    return (dapp.sections || []).map(function (sid) {
      var s = sectionById[String(sid)];
      return s ? s.title : '';
    }).filter(Boolean);
  }
  // 风险解析:网址级 > 板块级;inherit=跟随板块
  function riskFor(dapp) {
    if (dapp.risk === 'on') return true;
    if (dapp.risk === 'off') return false;
    // inherit:看归属板块(取第一个)
    var sids = dapp.sections || [];
    for (var i = 0; i < sids.length; i++) {
      var s = sectionById[String(sids[i])];
      if (s && s.risk === 'on') return true;
    }
    return false;
  }

  // 单值容错
  function arr(v) { return Array.isArray(v) ? v : []; }

  // 首页分组渲染用的图标(保留 home_sections 展示)
  function iconFor(t) {
    t = t || '';
    if (t.indexOf('AI') >= 0) return 'ri-robot-2-fill';
    if (t.indexOf('收益') >= 0) return 'ri-money-cny-circle-fill';
    if (t.indexOf('Meme') >= 0) return 'ri-fire-fill';
    if (t.indexOf('Solana') >= 0) return 'ri-sun-fill';
    if (t.indexOf('BNB') >= 0) return 'ri-rocket-2-fill';
    if (t.indexOf('工具') >= 0) return 'ri-tools-fill';
    if (t.indexOf('安全') >= 0) return 'ri-shield-check-fill';
    if (t.indexOf('资讯') >= 0) return 'ri-newspaper-fill';
    return 'ri-fire-fill';
  }

  // ---------- 角标 ----------
  function tagLabel(tag) {
    if (!tag) return '';
    if (typeof tag === 'string') {
      var t = tag.trim();
      if (!t) return '';
      if (t.charAt(0) === '{') {
        try { var o = JSON.parse(t); return o && o.title ? o.title : t; } catch (e) { return t; }
      }
      return t;
    }
    return tag.title || tag.text || '';
  }
  function tagBadge(dapp) {
    var tag = dapp.tag;
    // tags 数组(统一模型)或旧 tag 字符串
    var tags = arr(dapp.tags);
    if (!tags.length && tag) tags = [tag];
    if (!tags.length) return '';
    var label = tagLabel(tags[0]);
    if (!label) return '';
    var cls = 'other';
    if (/热门/.test(label)) cls = 'hot';
    else if (/新品/.test(label)) cls = 'new';
    else if (/推荐/.test(label)) cls = 'rec';
    return '<span class="tag-info ' + cls + '">' + esc(label) + '</span>';
  }

  // ---------- 网络 logo(最多4个 + N 悬浮) ----------
  function chainBadges(dapp) {
    var chains = chainObjects(dapp);
    if (!chains.length) return '';
    var MAX = 4;
    var shown = chains.slice(0, MAX);
    var rest = chains.slice(MAX);
    var icons = shown.map(function (c) {
      return '<img class="icon-1" src="' + esc(c.icon) + '" alt="' + esc(c.name) + '" title="' + esc(c.name) + '" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'"/>';
    }).join('');
    var more = '';
    if (rest.length) {
      more =
        '<span class="all-network">' +
          '<span>+' + rest.length + '</span>' +
          '<span class="all-networks-wrap"><span class="all-networks-list">' + shown.concat(rest).map(function (c) {
            return '<img class="icon-2" src="' + esc(c.icon) + '" alt="' + esc(c.name) + '" title="' + esc(c.name) + '" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'"/>';
          }).join('') + '</span></span>' +
        '</span>';
    }
    return '<div class="dapp-networks-content"><div class="dapp-networks event">' + icons + more + '</div></div>';
  }

  // 分类标签(卡片下方浅灰小标签)
  function categoryTags(dapp) {
    var titles = sectionTitle(dapp);
    if (!titles.length) return '';
    return '<div class="dapp-labels">' + titles.slice(0, 5).map(function (l) {
      return '<span class="label">' + esc(l) + '</span>';
    }).join('') + '</div>';
  }

  // ---------- 渲染卡片 ----------
  function renderCard(dapp, isSection) {
    var key = dapp.id != null ? dapp.id : dapp.title;
    var starCls = isCollected(key) ? 'collect-star active' : 'collect-star';
    var star = isSection
      ? '<span class="collect ' + starCls + '" data-collect="' + esc(key) + '" title="收藏"><i class="' + (isCollected(key) ? 'ri-star-fill' : 'ri-star-line') + '"></i></span>'
      : '';
    var desc = esc(dapp.desc || '');
    return (
      '<div class="dapp-item" data-dapp="' + esc(key) + '">' +
        '<div class="dapp-item-border"></div>' +
        '<div class="dapp-item-header">' +
          '<div class="dapp-item-header-left">' +
            '<div class="dapp-info">' +
              '<img class="dapp-logo" src="' + esc(dapp.icon || '') + '" alt="' + esc(dapp.title) + '" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'"/>' +
              '<div class="dapp">' +
                '<div class="dapp-title"><span class="title">' + esc(dapp.title) + '</span>' + tagBadge(dapp) + '</div>' +
                '<span class="dapp-desc-mob">' + desc + '</span>' +
                chainBadges(dapp) +
              '</div>' +
            '</div>' +
          '</div>' +
          star +
        '</div>' +
        '<div class="dapp-item-desc">' + desc + '</div>' +
        categoryTags(dapp) +
      '</div>'
    );
  }

  // 板块图标:有 icon_img 用图片,否则用 remixicon 类名
  function secIconHtml(s, fallback) {
    if (s && s.icon_img) {
      return '<img class="sec-icon-img" src="' + esc(s.icon_img) + '" alt="" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'"/>';
    }
    return '<i class="' + esc((s && s.icon) || fallback || 'ri-apps-2-line') + '"></i>';
  }

  function renderGroup(titleHtml, icon, desc, dapps, extraRight) {
    if (!dapps.length) return '';
    var cards = dapps.map(function (d) { return renderCard(d, true); }).join('');
    return (
      '<div class="link_group">' +
        '<div class="link_group_title_content">' +
          '<div class="link_group_title_left">' +
            (icon || '<i class="ri-archive-stack-fill"></i>') +
            '<h2 class="link_group_title">' + esc(titleHtml) + '</h2>' +
            (desc ? '<span class="link_group_desc">' + esc(desc) + '</span>' : '') +
          '</div>' +
          (extraRight ? '<div class="link_group_title_right">' + extraRight + '</div>' : '') +
        '</div>' +
        '<div class="link_group_content">' + cards + '</div>' +
      '</div>'
    );
  }

  // ---------- 资讯块 ----------
  function renderNews(infos) {
    if (!infos.length) return '';
    var items = infos.map(function (n) {
      var img = n.img || n.image_url || n.cover || '';
      return (
        '<a class="news-item" href="' + esc(n.url) + '" target="_blank" rel="noopener">' +
          (img ? '<img class="n-img" src="' + esc(img) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'"/>' : '<div class="n-icon"><i class="ri-newspaper-line"></i></div>') +
          '<div class="n-body">' +
            '<div class="n-title">' + esc(n.title || '') + '</div>' +
            '<div class="n-desc">' + esc(n.desc || n.description || '') + '</div>' +
            '<div class="n-meta">' + esc(n.source || '') + (n.time ? '　' + esc(n.time) : '') + '</div>' +
          '</div>' +
        '</a>'
      );
    }).join('');
    return (
      '<div class="link_group">' +
        '<div class="link_group_title_content">' +
          '<div class="link_group_title_left">' +
            '<i class="ri-newspaper-fill"></i>' +
            '<div>' +
              '<h2 class="link_group_title">最新资讯</h2>' +
              '<div class="link_group_desc">追踪最新最全的加密市场资讯！</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="news-grid">' + items + '</div>' +
      '</div>'
    );
  }

  // ---------- banner ----------
  // 规格(对标 TP two-banner-wrap):左右各一个展示框,每框内 1 张=静态、≥2 张=轮播(swiper),
  // 每张图片有独立跳转链接。数据模型:banners 为扁平数组,每项 {id, slot, img, url, img_pc},
  // slot ∈ 'left' | 'right'(缺省时按序号交替分配)。
  function normalizeBanners(banners) {
    return (banners || []).map(function (b, i) {
      var slot = b.slot || (i % 2 === 0 ? 'left' : 'right');
      return { id: b.id || ('b' + i), slot: slot, img: b.img_pc || b.img || '', url: b.url || b.link || '' };
    });
  }
  function renderBanner(banners, forceGrid) {
    var list = normalizeBanners(banners);
    if (!list.length) return '';
    var left = list.filter(function (b) { return b.slot === 'left'; });
    var right = list.filter(function (b) { return b.slot === 'right'; });
    // 只有单侧有图时,该侧满宽显示
    var leftHtml = renderBannerBox(left);
    var rightHtml = renderBannerBox(right);
    var both = leftHtml && rightHtml;
    return (
      '<div class="banner-wrap two-banner-wrap" id="banner-wrap">' +
        leftHtml + rightHtml +
      '</div>'
    );
  }
  // 单个展示框:1 张静态 / ≥2 张轮播
  function renderBannerBox(list) {
    if (!list || !list.length) return '';
    if (list.length === 1) {
      return '<div class="banner-box static">' + bannerSlide(list[0]) + '</div>';
    }
    // 轮播(swiper 式横向切换,带分页点)
    var slides = list.map(function (b) { return bannerSlide(b); }).join('');
    var dots = list.map(function (_, i) {
      return '<span data-i="' + i + '" class="' + (i === 0 ? 'active' : '') + '"></span>';
    }).join('');
    return (
      '<div class="banner-box carousel" data-banner-box>' +
        '<div class="banner-box-track">' + slides + '</div>' +
        '<div class="banner-box-dots">' + dots + '</div>' +
      '</div>'
    );
  }
  function bannerSlide(b) {
    var inner = '<img src="' + esc(b.img) + '" alt="" referrerpolicy="no-referrer"/>';
    if (b.url) inner = '<a href="' + esc(b.url) + '" target="_blank" rel="noopener">' + inner + '</a>';
    return '<div class="banner-slide">' + inner + '</div>';
  }
  var bannerTimers = [];
  // 轮播间隔:后台「站点设置 → 首页 Banner」可配,默认 4 秒,限定 1~30 秒
  function bannerIntervalMs() {
    var n = parseInt((D.info && D.info.banner_interval) || 4, 10);
    if (!isFinite(n) || n < 1) n = 4;
    if (n > 30) n = 30;
    return n * 1000;
  }
  function startBanner() {
    bannerTimers.forEach(clearInterval);
    bannerTimers = [];
    var gap = bannerIntervalMs();
    // 每个轮播框独立计时(左右互不影响)
    $$('#banner-wrap .banner-box.carousel').forEach(function (box) {
      var track = box.querySelector('.banner-box-track');
      var dots = Array.prototype.slice.call(box.querySelectorAll('.banner-box-dots span'));
      if (!dots.length) return;
      var i = 0, n = dots.length;
      var timer = null;
      function go(k) {
        i = (k + n) % n;
        track.style.transform = 'translateX(-' + (i * 100) + '%)';
        dots.forEach(function (d, j) { d.classList.toggle('active', j === i); });
      }
      dots.forEach(function (d) { d.addEventListener('click', function () { go(+d.dataset.i); reset(); }); });
      function reset() { clearInterval(timer); timer = setInterval(function () { go(i + 1); }, gap); }
      reset();
      bannerTimers.push(timer);
    });
  }

  // ---------- 排序(板块内按 sort 字段) ----------
  function sortBySort(list) {
    return list.slice().sort(function (a, b) {
      var oa = a.sort == null ? 1e9 : a.sort;
      var ob = b.sort == null ? 1e9 : b.sort;
      return oa - ob;
    });
  }

  // ---------- 渲染主列表 ----------
  var currentFilter = 'hot';     // section.id 字符串:hot | ai | collect | <功能分类id>
  var currentAISub = '全部';      // 非区块链板块当前选中的二级标签(默认全部)
  var selectedNets = [];          // 区块链板块网络筛选
  var searchQuery = '';

  // 板块类型判断
  function section(id) { return sectionById[String(id)]; }
  function isBlockchainSection(id) { var s = section(id); return !!(s && s.type === 'blockchain'); }
  function isGeneralSection(id) { var s = section(id); return !!(s && s.type === 'general'); }

  // 取某个板块下的 dapps
  // 排序优先级：后台指定的置顶(topPicks) > TP官网真实顺序(sectionOrders) > 原 sort
  function sectionDapps(sid) {
    var key = String(sid);
    var list = (D.dapps || []).filter(function (d) {
      return (d.sections || []).some(function (s) { return String(s) === key; });
    });
    var byId = {};
    list.forEach(function (d) { byId[String(d.id)] = d; });

    var result = [];
    var used = {};

    // 1) 后台指定的置顶（最多10个），按指定顺序排在最前
    var picks = (((D.topPicks || {})[key]) || []).map(String);
    picks.forEach(function (id) {
      if (byId[id] && !used[id]) { result.push(byId[id]); used[id] = 1; }
    });

    // 2) TP 官网该分类的真实顺序
    var order = ((D.sectionOrders || {})[key] || []).map(String);
    order.forEach(function (id) {
      if (byId[id] && !used[id]) { result.push(byId[id]); used[id] = 1; }
    });

    // 3) 其余（TP已下架/本地自定义）按原 sort 追加，一个不丢
    list.forEach(function (d) { if (!used[String(d.id)]) result.push(d); });
    return result;
  }

  function filterBySearch(list) {
    if (!searchQuery) return list;
    var q = searchQuery.toLowerCase();
    return list.filter(function (d) {
      return (d.title || '').toLowerCase().indexOf(q) >= 0 || (d.desc || '').toLowerCase().indexOf(q) >= 0;
    });
  }

  // 非区块链板块:二级标签(通用化)
  function renderSublabelNav(sid) {
    var s = section(sid);
    var subs = arr(s.sublabels);
    if (!subs.length) return ''; // 无二级标签 → 不分类,不显示 tab
    var chips = ['<span class="ai-chip' + (currentAISub === '全部' ? ' active' : '') + '" data-ai="全部"><i class="ri-grid-fill"></i>全部</span>'];
    subs.forEach(function (sub) {
      chips.push('<span class="ai-chip' + (currentAISub === sub ? ' active' : '') + '" data-ai="' + esc(sub) + '">' + esc(sub) + '</span>');
    });
    return '<div class="ai-subnav">' + chips.join('') + '</div>';
  }

  // 区块链板块:网络二级筛选下拉框(右侧)
  function renderNetworkFilter(sid) {
    // 收集该板块下所有网络(去重)
    var seen = {};
    sectionDapps(sid).forEach(function (d) {
      chainObjects(d).forEach(function (c) { seen[c.id] = c; });
    });
    var nets = Object.keys(seen).map(function (k) { return seen[k]; });
    // 按 symbol 排序(字母)
    nets.sort(function (a, b) { return (a.symbol || '').localeCompare(b.symbol || ''); });

    var active = selectedNets;
    var label = active.length ? '已选 ' + active.length + ' 个网络' : '全部网络';
    var html = '<div class="nf-wrap" id="nf-wrap">' +
      '<button class="nf-trigger" id="nf-trigger"><i class="ri-filter-3-line"></i><span id="nf-label">' + esc(label) + '</span><i class="ri-arrow-down-s-line"></i></button>' +
      '<div class="nf-dropdown" id="nf-dropdown">';
    if (!nets.length) {
      html += '<div class="nf-empty">该板块暂无网络</div>';
    } else {
      html += nets.map(function (c) {
        var on = active.indexOf(c.id) >= 0;
        return '<label class="nf-item"><input type="checkbox" data-net="' + esc(c.id) + '"' + (on ? ' checked' : '') + '><img src="' + esc(c.icon) + '" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'"/><span>' + esc(c.name) + '</span></label>';
      }).join('');
    }
    html += '</div></div>';
    return html;
  }
  function applyNetFilter(list) {
    if (!selectedNets.length) return list;
    return list.filter(function (d) {
      return chainObjects(d).some(function (c) { return selectedNets.indexOf(c.id) >= 0; });
    });
  }

  // 渲染某个板块(分类页)
  function renderSection(sid) {
    var container = $('#content-root');
    renderBannerSlot(false);
    var s = section(sid);
    if (!s) { container.innerHTML = '<div class="empty-state"><i class="ri-information-line"></i><p>板块不存在</p></div>'; return; }

    var list = sectionDapps(sid);
    if (searchQuery) list = filterBySearch(list);

    // 区块链板块:网络筛选(应用到列表)
    if (isBlockchainSection(sid)) {
      list = applyNetFilter(list);
    }
    // 非区块链板块:二级标签筛选
    if (isGeneralSection(sid)) {
      var subs = arr(s.sublabels);
      if (subs.length && currentAISub !== '全部') {
        list = list.filter(function (d) { return (d.sublabel || '') === currentAISub; });
      }
    }

    var html = '';
    // 二级导航(非区块链:标签 tab;区块链:网络筛选,放板块标题右侧)
    var extraRight = '';
    if (isGeneralSection(sid)) {
      var subnav = renderSublabelNav(sid);
      if (subnav) html += subnav;
    } else {
      extraRight = renderNetworkFilter(sid);
    }
    html += list.length
      ? renderGroup(s.title, secIconHtml(s), '共 ' + list.length + ' 个应用', list, extraRight)
      : '<div class="empty-state"><i class="ri-inbox-line"></i><p>该板块下暂无应用</p></div>';
    container.innerHTML = html;
    bindCardEvents();
    bindSublabelNav(sid);
    bindNetworkFilter();
  }

  // banner 渲染到搜索框上方的独立槽位(show=false 时清空)
  function renderBannerSlot(show) {
    var slot = $('#banner-slot');
    if (!slot) return;
    if (!show) { slot.innerHTML = ''; return; }
    var banners = (D.banners && D.banners.length) ? D.banners : [];
    if (banners.length) {
      // 自然逻辑:1 张静态、多张轮播(后台可增删张数来控制)
      slot.innerHTML = renderBanner(banners, false);
    } else {
      var bannerSec = (D.home_sections || []).find(function (s) { return s.disp === 5; });
      var builtin = bannerSec ? (bannerSec.banners || []) : [];
      slot.innerHTML = builtin.length ? renderBanner(builtin, false) : '';
    }
    startBanner();
  }

  // 热门页(首页) —— 严格按 TP 官网首页板块展示，不再铺全站 1671 条
  function renderHot() {
    var container = $('#content-root');
    var html = '';
    renderBannerSlot(true);

    // 每个板块全部展开（板块本身只有几个，不截断；不做「查看全部」——进去后没有返回键，体验差）

    // 把 home_sections 里的 dapp 对象映射回本地 D.dapps（保证收藏/详情/图标一致）
    function localDapp(x) {
      if (!x) return null;
      var id = x.id != null ? String(x.id) : '';
      var found = dappById[id];
      if (found) return found;
      // home_sections 内嵌的对象缺分类字段时，用内嵌对象补齐
      var d = JSON.parse(JSON.stringify(x));
      if (d.sections == null) d.sections = [];
      if (d.tags == null) d.tags = [];
      if (d.sort == null) d.sort = 1e9;
      return d;
    }

    (D.home_sections || []).forEach(function (s, idx) {
      var dt = s.dt != null ? s.dt : s.display_type;
      var disp = s.disp != null ? s.disp : s.display_type;

      // 资讯块：优先用 D.news（自动抓取的最新中文资讯，带时间戳），
      // 兼容旧数据：D.news 为空时回退到板块自带的 s.infos
      if (dt === 1 || disp === 1) {
        var newsList = arr(D.news).length ? D.news : arr(s.infos);
        if (newsList.length) html += renderNews(newsList);
        return;
      }
      // banner 块（已在顶部独立槽位渲染，这里跳过）
      if (dt === 2 || disp === 5) return;
      // 首块（热门推荐，无标题）
      if (idx === 0 || (!s.t && !s.title && !dt)) {
        var first = arr(s.dapps).map(localDapp).filter(Boolean);
        if (first.length) html += renderGroup('热门推荐', '<i class="ri-fire-fill"></i>', '汇聚 100+ 公链上的优质 DApp', first);
        return;
      }
      // 主题板块：全部展开，不截断、不加「查看全部」
      var title = s.t || s.title || '';
      var desc = s.c || s.content || '';
      var full = arr(s.dapps).map(localDapp).filter(Boolean);
      if (!full.length) return;
      html += renderGroup(title, '<i class="ri-apps-2-line"></i>', desc, full);
    });

    container.innerHTML = html || '<div class="empty-state"><i class="ri-inbox-line"></i><p>暂无内容</p></div>';
    bindCardEvents();
    // 「查看全部」：跳到该板块的完整列表（用板块内所有 id 精确筛选）
    Array.prototype.forEach.call(container.querySelectorAll('[data-more]'), function (a) {
      a.addEventListener('click', function () {
        var ids = a.getAttribute('data-more-ids') || '';
        window.__homeMoreIds = ids ? ids.split(',').filter(Boolean) : null;
        currentFilter = '__homeMore';
        renderFiltered();
        window.scrollTo(0, 0);
      });
    });
  }

  // 首页「查看全部」专用视图：按板内 id 展示完整列表
  function renderHomeMore() {
    var ids = window.__homeMoreIds || [];
    var idset = {};
    ids.forEach(function (id) { idset[id] = 1; });
    var list = (D.dapps || []).filter(function (d) { return idset[String(d.id)]; });
    renderBannerSlot(false);
    var container = $('#content-root');
    container.innerHTML = list.length
      ? renderGroup('板块全部应用', '<i class="ri-apps-2-line"></i>', '共 ' + list.length + ' 个应用', list)
      : '<div class="empty-state"><i class="ri-inbox-line"></i><p>暂无内容</p></div>';
    bindCardEvents();
  }

  function renderCollect() {
    var container = $('#content-root');
    renderBannerSlot(false);
    var list = collect.slice();
    if (searchQuery) list = filterBySearch(list);
    container.innerHTML = list.length
      ? renderGroup('我的收藏', '<i class="ri-star-fill"></i>', '收藏在本地浏览器(localStorage),像浏览器标签一样', list)
      : '<div class="empty-state"><i class="ri-star-line"></i><p>还没有收藏。点击卡片左上角的星标即可收藏到本地。</p></div>';
    bindCardEvents();
  }

  function renderSearchResults() {
    var container = $('#content-root');
    var q = (searchQuery || '').trim();
    if (!q) { renderFiltered(); return; }
    renderBannerSlot(false);
    var list = filterBySearch((D.dapps || []).slice());
    container.innerHTML = list.length
      ? renderGroup('搜索 "' + q + '"', '<i class="ri-search-line"></i>', '共 ' + list.length + ' 个结果', list)
      : '<div class="empty-state"><i class="ri-search-line"></i><p>没有找到相关应用</p></div>';
    bindCardEvents();
  }

  function renderFiltered() {
    if (currentFilter === 'hot') { renderHot(); return; }
    if (currentFilter === 'collect') { renderCollect(); return; }
    if (currentFilter === '__homeMore') { renderHomeMore(); return; }
    renderSection(currentFilter);
  }

  // ---------- 左侧导航(板块驱动,sections 顺序 = 顺序) ----------
  // 返回有序 sections(收藏强制置顶 → 热门 → 其余按 sort)
  function orderedSections() {
    // 隐藏的板块（如「新品」=上个 AI 误加的全站分类）不进导航，数据仍保留
    var visible = (D.sections || []).filter(function (s) { return !s.hidden; });
    var sorted = visible.slice().sort(function (a, b) {
      var oa = a.sort == null ? 1e9 : a.sort;
      var ob = b.sort == null ? 1e9 : b.sort;
      return oa - ob;
    });
    var collectSec = sorted.find(function (s) { return s.id === 'collect'; });
    var hotSec = sorted.find(function (s) { return s.id === 'hot'; });
    var rest = sorted.filter(function (s) { return s.id !== 'collect' && s.id !== 'hot'; });
    var order = [];
    if (collectSec) order.push(collectSec);
    if (hotSec) order.push(hotSec);
    return order.concat(rest);
  }

  function renderSideNav() {
    var nav = $('#left_nav_group');
    var html = '';
    orderedSections().forEach(function (s) {
      html += navItem(s.id, secIconHtml(s), s.title);
    });
    nav.innerHTML = html;
    nav.scrollTop = 0;
    renderMobileNav();
  }
  // 移动端横向标签条(TP 式,<768px 显示,水平滚动)
  function renderMobileNav() {
    var bar = $('#mobile-nav-bar');
    if (!bar) return;
    var html = orderedSections().map(function (s) {
      var key = String(s.id);
      return '<span class="mnav-item' + (key === currentFilter ? ' active' : '') + '" data-mnav="' + esc(key) + '">' +
        '<span class="nav-title">' + esc(s.title) + '</span>' +
        '<span class="nav-line"></span></span>';
    }).join('');
    bar.innerHTML = html;
    updateMbarFade();
  }

  // 标签条两端渐隐：滑到哪一端，哪一端的渐隐就消失
  function updateMbarFade() {
    var bar = $('#mobile-nav-bar');
    var wrap = $('#mobile-nav-wrap');
    if (!bar || !wrap) return;
    var max = bar.scrollWidth - bar.clientWidth;
    wrap.classList.toggle('fade-l', bar.scrollLeft > 4);
    wrap.classList.toggle('fade-r', max > 4 && bar.scrollLeft < max - 4);
  }

  // 电脑窄窗口：鼠标按住左右拖动；触屏走手机原生滑动
  function bindMbarDrag(bar) {
    var down = false, moved = false, startX = 0, startLeft = 0, lastDragEnd = 0;
    bar.addEventListener('scroll', updateMbarFade, { passive: true });
    bar.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      down = true; moved = false;
      startX = e.clientX; startLeft = bar.scrollLeft;
      bar.classList.add('dragging');
      try { bar.setPointerCapture(e.pointerId); } catch (err) {}
    });
    bar.addEventListener('pointermove', function (e) {
      if (!down) return;
      var dx = e.clientX - startX;
      if (!moved && Math.abs(dx) > 5) moved = true;
      if (!moved) return;
      e.preventDefault();
      bar.scrollLeft = startLeft - dx;
    });
    function end() {
      if (!down) return;
      down = false;
      bar.classList.remove('dragging');
      if (moved) lastDragEnd = Date.now();
      moved = false;
    }
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    // 拖动结束后紧接着的那次 click 不要当成"点了分类"
    bar.addEventListener('click', function (e) {
      if (Date.now() - lastDragEnd < 200) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    window.addEventListener('resize', updateMbarFade);
  }
  function highlightMobileNav() {
    $$('#mobile-nav-bar .mnav-item').forEach(function (it) {
      it.classList.toggle('active', it.dataset.mnav === String(currentFilter));
    });
    // 滚动到激活项可见
    var act = $('#mobile-nav-bar .mnav-item.active');
    if (act) act.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    setTimeout(updateMbarFade, 60);
  }

  function navItem(key, icon, label) {
    return (
      '<div class="left_nav_item">' +
        '<a class="left_nav_link_group_title" data-nav="' + esc(key) + '" href="javascript:void(0)" title="' + esc(label) + '">' +
          icon + '<span>' + esc(label) + '</span>' +
        '</a>' +
      '</div>'
    );
  }

  // ---------- 事件绑定 ----------
  function bindSideNav() {
    $('#left_nav_group').addEventListener('click', function (e) {
      var a = e.target.closest('[data-nav]');
      if (!a) return;
      e.preventDefault();
      currentFilter = a.dataset.nav;
      currentAISub = '全部';
      selectedNets = [];
      searchQuery = '';
      var si = $('#searchInput'); if (si) si.value = '';
      highlightNav();
      renderFiltered();
      if (window.innerWidth <= 798) hideNav();
    });
  }

  function highlightNav() {
    $$('#left_nav_group [data-nav]').forEach(function (a) {
      a.classList.toggle('active2', a.dataset.nav === currentFilter);
    });
    highlightMobileNav();
  }

  // 二级标签 tab 点击
  function bindSublabelNav(sid) {
    $$('#content-root .ai-chip').forEach(function (c) {
      c.addEventListener('click', function () {
        currentAISub = c.dataset.ai;
        searchQuery = '';
        renderSection(sid);
      });
    });
  }

  // 网络筛选下拉框
  function bindNetworkFilter() {
    var trigger = $('#nf-trigger');
    var dropdown = $('#nf-dropdown');
    if (!trigger || !dropdown) return;
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      dropdown.classList.toggle('open');
      trigger.classList.toggle('open');
    });
    $$('#nf-dropdown input[data-net]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var id = Number(cb.dataset.net);   // 统一成数字,与 chains/selectedNets 一致
        var i = selectedNets.indexOf(id);
        if (cb.checked && i < 0) selectedNets.push(id);
        if (!cb.checked && i >= 0) selectedNets.splice(i, 1);
        var lbl = $('#nf-label');
        if (lbl) lbl.textContent = selectedNets.length ? '已选 ' + selectedNets.length + ' 个网络' : '全部网络';
        renderSection(currentFilter);
        highlightNav();
      });
    });
    // 点击外部关闭
    document.addEventListener('click', function (e) {
      if (dropdown && !dropdown.contains(e.target) && trigger && !trigger.contains(e.target)) {
        dropdown.classList.remove('open');
        trigger.classList.remove('open');
      }
    });
  }

  // 卡片点击(弹窗) + 收藏星标
  function bindCardEvents() {
    $$('#content-root .dapp-item').forEach(function (card) {
      card.addEventListener('click', function (e) {
        if (e.target.closest('[data-collect]')) return; // 星标单独处理
        var key = card.dataset.dapp;
        var dapp = dappById[key] || findDapp(key);
        if (dapp) openModal(dapp);
      });
    });
    $$('#content-root [data-collect]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var key = el.dataset.collect;
        var dapp = dappById[key] || findDapp(key);
        // 收藏只存快照(展示用)
        toggleCollect(dapp);
        refreshStarsInPlace(el, key);
      });
    });
  }
  function findDapp(key) {
    return (D.dapps || []).filter(function (d) { return String(d.id) === String(key); })[0] || null;
  }
  function refreshStarsInPlace(el, key) {
    var on = isCollected(key);
    el.classList.toggle('active', on);
    el.innerHTML = '<i class="' + (on ? 'ri-star-fill' : 'ri-star-line') + '"></i>';
  }

  // ---------- 弹窗 ----------
  function parseJSONish(v) {
    if (v == null) return [];
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') {
      try { var o = JSON.parse(v); return Array.isArray(o) ? o : []; } catch (e) { return []; }
    }
    return arr(v);
  }

  function openModal(dapp) {
    var old = $('.tp-modal-mask');
    if (old) old.remove();

    var tagname = tagLabel(dapp.tag);
    var chains = chainObjects(dapp).map(function (c) {
      return '<span class="chain-tag"><img src="' + esc(c.icon) + '" alt="" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'"/ >' + esc(c.name) + '</span>';
    }).join('');
    var cats = sectionTitle(dapp).slice(0, 6).map(function (t) {
      return '<span class="cat-tag">' + esc(t) + '</span>';
    }).join('');
    var tutorials = parseJSONish(dapp.tutorial).slice(0, 3).map(function (t) {
      return '<a class="tut-item" href="' + esc(t.url || t.u) + '" target="_blank" rel="noopener"><img src="' + esc(t.icon || t.i) + '" alt="" referrerpolicy="no-referrer"/><span>' + esc(t.title || t.t) + '</span><i class="ri-arrow-right-up-line"></i></a>';
    }).join('');
    var tokens = parseJSONish(dapp.tokens).slice(0, 4).map(function (tk) {
      var sym = tk.symbol || tk.s || '';
      var bl = tk.bl_symbol || tk.bl || '';
      return '<span class="token-pill"><span class="sym">' + esc(sym) + '</span><span class="bl">' + esc(bl) + '</span></span>';
    }).join('');

    var desc = dapp.desc || '';
    var longDesc = desc.length > 120;

    // 风险提示:网址级 > 板块级(dapp.risk on/off/inherit);用户勾过「不再进行提示」就整体跳过
    var rcfg = riskCfg();
    var showRisk = riskFor(dapp) && !isRiskNoAgain();
    var riskSection = showRisk ?
      '<div class="tp-modal-section has-risk">' +
        '<div class="risk-box">' +
          '<label class="risk-check"><input type="checkbox" class="risk-agree" />' + esc(rcfg.gate_prefix) + ' <a class="risk-link" href="javascript:void(0)">《' + esc(rcfg.gate_link) + '》</a></label>' +
          '<label class="risk-noagain"><input type="checkbox" class="risk-noagain-check" />' + esc(rcfg.gate_noagain) + '</label>' +
        '</div>' +
      '</div>' : '';

    var mask = document.createElement('div');
    mask.className = 'tp-modal-mask';
    mask.innerHTML =
      '<div class="tp-modal">' +
        '<button class="tp-modal-close" title="关闭"><i class="ri-close-line"></i></button>' +
        '<div class="tp-modal-header">' +
          '<img class="logo" src="' + esc(dapp.icon || '') + '" alt="" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'"/>' +
          '<div class="meta">' +
            '<h3>' + esc(dapp.title) + (tagname ? ' <span class="cat-tag" style="margin-left:2px">' + esc(tagname) + '</span>' : '') + '</h3>' +
            '<div class="url-line"><span>' + esc(dapp.url) + '</span><button class="copy-btn" title="复制链接"><i class="ri-file-copy-line"></i></button></div>' +
          '</div>' +
        '</div>' +
        '<div class="tp-modal-body">' +
          '<div class="tp-modal-section">' +
            '<div class="sec-title"><i class="ri-quote-text"></i>简介</div>' +
            '<div class="tp-desc' + (longDesc ? ' collapsed' : '') + '">' + esc(desc) + '</div>' +
            (longDesc ? '<button class="tp-desc-toggle">展开全部</button>' : '') +
          '</div>' +
          (chains ? '<div class="tp-modal-section"><div class="sec-title"><i class="ri-link"></i>支持的网络</div><div class="chain-tags">' + chains + '</div></div>' : '') +
          (cats ? '<div class="tp-modal-section"><div class="sec-title"><i class="ri-price-tag-3-line"></i>类别</div><div class="cat-tags">' + cats + '</div></div>' : '') +
          (tutorials ? '<div class="tp-modal-section"><div class="sec-title"><i class="ri-book-open-line"></i>教程</div><div class="tut-list">' + tutorials + '</div></div>' : '') +
          (tokens ? '<div class="tp-modal-section"><div class="sec-title"><i class="ri-coins-line"></i>关联代币</div><div class="token-list">' + tokens + '</div></div>' : '') +
          riskSection +
          '<div class="modal-actions">' +
            '<button class="btn btn-primary" data-open' + (showRisk ? ' disabled' : '') + '>' + (isCollected(dapp.id) ? '已收藏' : '进入') + '</button>' +
            '<button class="btn btn-ghost" data-star><i class="' + (isCollected(dapp.id) ? 'ri-star-fill' : 'ri-star-line') + '"></i>' + (isCollected(dapp.id) ? '取消收藏' : '收藏') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(mask);
    document.body.style.overflow = 'hidden';

    // 关闭
    $('.tp-modal-close', mask).addEventListener('click', function () { closeModal(); });
    mask.addEventListener('click', function (e) { if (e.target === mask) closeModal(); });

    // 风险勾选 → 启用进入按钮;进入统一走一个口子(否则勾完点进入没反应)
    var agree = $('.risk-agree', mask);
    var noAgainChk = $('.risk-noagain-check', mask);
    var openBtn = $('[data-open]', mask);
    if (showRisk && agree && openBtn) {
      agree.addEventListener('change', function () { openBtn.disabled = !agree.checked; });
    }
    if (openBtn) {
      openBtn.addEventListener('click', function () {
        if (showRisk && agree && !agree.checked) return;
        if (showRisk && noAgainChk && noAgainChk.checked) setRiskNoAgain(true);
        if (dapp.url) window.open(dapp.url, '_blank', 'noopener');
        closeModal();
      });
    }

    // 风险声明链接 → 打开统一的可配置风险声明弹窗
    var rl = $('.risk-link', mask);
    if (rl) rl.addEventListener('click', function () { openRiskModal(); });

    // 展开/收起描述
    var dt = $('.tp-desc-toggle', mask);
    if (dt) dt.addEventListener('click', function () {
      var descEl = $('.tp-desc', mask);
      descEl.classList.toggle('collapsed');
      dt.textContent = descEl.classList.contains('collapsed') ? '展开全部' : '收起';
    });

    // 复制链接
    var cb = $('.copy-btn', mask);
    if (cb) cb.addEventListener('click', function () {
      copyText(dapp.url);
      toast('链接已复制');
    });

    // 收藏按钮
    var sb = $('[data-star]', mask);
    if (sb) sb.addEventListener('click', function () {
      toggleCollect(dapp);
      var on = isCollected(dapp.id);
      sb.innerHTML = '<i class="' + (on ? 'ri-star-fill' : 'ri-star-line') + '"></i>' + (on ? '取消收藏' : '收藏');
      var ob2 = $('[data-open]', mask);
      if (ob2) ob2.textContent = on ? '已收藏' : '进入';
    });
  }

  function copyText(t) {
    try {
      var ta = document.createElement('textarea');
      ta.value = t; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) {
      try { navigator.clipboard.writeText(t); } catch (e2) {}
    }
  }

  function closeModal() {
    // 只关详情弹窗,风险声明若开在上面单独关(避免一关全没了)
    var m = document.querySelector('.tp-modal-mask:not(#risk-mask)');
    if (m) m.remove();
    var rm = $('#risk-mask');
    if (rm) rm.remove();
    document.body.style.overflow = '';
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

  // ---------- 搜索 ----------
  function bindSearch() {
    var si = $('#searchInput');
    if (!si) return;
    var form = si.closest('form') || $('#search-form');
    function doSearch() {
      searchQuery = si.value.trim();
      currentFilter = 'hot';
      currentAISub = '全部';
      selectedNets = [];
      renderSearchResults();
    }
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); doSearch(); });
    si.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
  }

  // ---------- 导航收起(左栏) ----------
  var NAV_KEY = 'web3nav_nav_collapsed';
  function setNavCollapsed(collapsed) {
    document.body.classList.toggle('nav-collapsed', collapsed);
    var btn = $('#nav-collapse');
    if (btn) btn.innerHTML = collapsed ? '<i class="ri-menu-unfold-line"></i>' : '<i class="ri-menu-fold-line"></i>';
    try { localStorage.setItem(NAV_KEY, collapsed ? '1' : '0'); } catch (e) {}
  }
  function bindNavCollapse() {
    var btn = $('#nav-collapse');
    if (btn) btn.addEventListener('click', function () {
      setNavCollapsed(!document.body.classList.contains('nav-collapsed'));
    });
  }
  function initNavCollapse() {
    var saved = null;
    try { saved = localStorage.getItem(NAV_KEY); } catch (e) {}
    if (saved === '1') setNavCollapsed(true);
  }

  // ---------- 页脚版权(可后台配置,绑 banner 管理) ----------
  function renderFooterCredit() {
    var el = $('#footer-credit');
    if (!el) return;
    var info = (D.info && D.info.footer) ? D.info.footer : null;
    if (!info || !info.text) { el.style.display = 'none'; return; }
    el.style.display = '';
    var icon = info.icon ? '<i class="' + esc(info.icon) + '"></i> ' : '';
    var label = icon + esc(info.text);
    if (info.url) {
      el.setAttribute('href', info.url);
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener');
    } else {
      el.removeAttribute('href');
      el.removeAttribute('target');
      el.removeAttribute('rel');
    }
    if (info.title) el.setAttribute('title', info.title);
    el.innerHTML = label;
  }

  // ---------- 风险声明(可后台配置:入口文字 / 标题 / 正文 / 是否自动弹) ----------
  var RISK_DEFAULT = {
    enabled: true,
    auto: true,
    entry: '风险声明',
    title: '风险声明',
    gate_prefix: '我已阅读并同意',
    gate_link: '风险声明',
    gate_noagain: '不再进行提示',
    body: [
      '本网站仅提供 Web3 / DApp 信息聚合与导航服务，不构成任何投资建议、要约或收益承诺。',
      '## 一、信息仅供参考',
      '站内收录的项目介绍、链接、评分与行情数据来源于公开渠道或第三方接口，可能存在滞后、错误或遗漏。我们不对其准确性、完整性、时效性作出任何保证。',
      '## 二、不构成投资建议',
      '本网站不提供投资咨询、资产管理、交易撮合或代客理财服务。任何依据本站内容作出的决策，均由您自行判断并承担全部后果。',
      '## 三、第三方风险自担',
      '您通过本站跳转访问的 DApp、钱包、交易所均为独立第三方，其代码、合约、运营与资金安全与本网站无关。智能合约漏洞、项目方跑路、流动性枯竭、被钓鱼或被盗币等风险，需由您自行评估并承担。',
      '## 四、私钥与资产安全',
      '请务必自行保管助记词与私钥，不要向任何人透露，也不要授权来路不明的合约。本网站不会以任何形式索要您的私钥、助记词或验证码。',
      '## 五、合规与地域限制',
      '不同国家和地区对数字资产的法律规定存在差异。请确认您的使用行为符合所在地法律法规，因违规使用产生的责任由您自行承担。',
      '## 六、链接与广告',
      '站内部分链接可能包含推广合作内容，是否访问、是否参与完全由您自主决定。',
      '继续访问或使用本网站，即表示您已阅读、理解并同意上述声明；如不同意，请立即停止使用。'
    ].join('\n')
  };
  var RISK_SEEN_KEY = 'web3nav_risk_seen';
  var RISK_NOAGAIN_KEY = 'web3nav_risk_noagain';
  function isRiskNoAgain() {
    try { return localStorage.getItem(RISK_NOAGAIN_KEY) === '1'; } catch (e) { return false; }
  }
  function setRiskNoAgain(on) {
    try { on ? localStorage.setItem(RISK_NOAGAIN_KEY, '1') : localStorage.removeItem(RISK_NOAGAIN_KEY); } catch (e) {}
  }

  function riskCfg() {
    var c = (D.info && D.info.risk) ? D.info.risk : {};
    return {
      enabled: typeof c.enabled === 'boolean' ? c.enabled : RISK_DEFAULT.enabled,
      auto: typeof c.auto === 'boolean' ? c.auto : RISK_DEFAULT.auto,
      entry: (c.entry || '').trim() || RISK_DEFAULT.entry,
      title: (c.title || '').trim() || RISK_DEFAULT.title,
      gate_prefix: (c.gate_prefix || '').trim() || RISK_DEFAULT.gate_prefix,
      gate_link: (c.gate_link || '').trim() || RISK_DEFAULT.gate_link,
      gate_noagain: (c.gate_noagain || '').trim() || RISK_DEFAULT.gate_noagain,
      body: (typeof c.body === 'string' && c.body.trim()) ? c.body : RISK_DEFAULT.body
    };
  }

  // 正文极简标记:空行分段、"## "小标题、"- "无序、"1. "有序
  function riskBodyHtml(text) {
    var lines = String(text || '').split(/\r?\n/);
    var html = '', listTag = null;
    function closeList() { if (listTag) { html += '</' + listTag + '>'; listTag = null; } }
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, ''), m;
      if (!line.trim()) { closeList(); return; }
      if ((m = line.match(/^\s*#{1,6}\s+(.*)$/))) {
        closeList(); html += '<h4>' + esc(m[1]) + '</h4>'; return;
      }
      if ((m = line.match(/^\s*[-*·]\s+(.*)$/))) {
        if (listTag !== 'ul') { closeList(); html += '<ul>'; listTag = 'ul'; }
        html += '<li>' + esc(m[1]) + '</li>'; return;
      }
      if ((m = line.match(/^\s*\d+[.、)]\s+(.*)$/))) {
        if (listTag !== 'ol') { closeList(); html += '<ol>'; listTag = 'ol'; }
        html += '<li>' + esc(m[1]) + '</li>'; return;
      }
      closeList(); html += '<p>' + esc(line) + '</p>';
    });
    closeList();
    return html;
  }

  // 内容指纹:改了标题或正文就算新版本,自动弹窗会再弹一次
  function riskRev(cfg) {
    var s = (cfg.title || '') + '|' + (cfg.body || ''), h = 0;
    for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
    return String(h);
  }

  function renderRiskEntry() {
    var cfg = riskCfg();
    ['#footer-risk', '#page-risk'].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      el.style.display = cfg.enabled ? '' : 'none';
      el.textContent = cfg.entry;
      el.setAttribute('title', cfg.title);
    });
  }

  function closeRiskModal() {
    var mask = $('#risk-mask');
    if (!mask) return;
    mask.parentNode && mask.parentNode.removeChild(mask);
    document.body.style.overflow = '';
  }

  function openRiskModal() {
    var cfg = riskCfg();
    if (!cfg.enabled) return;
    closeRiskModal();
    var mask = document.createElement('div');
    mask.id = 'risk-mask';
    mask.className = 'tp-modal-mask';
    mask.innerHTML =
      '<div class="tp-modal risk-modal" role="dialog" aria-modal="true" aria-label="' + esc(cfg.title) + '">' +
        '<button class="tp-modal-close" id="risk-close" aria-label="关闭"><i class="ri-close-line"></i></button>' +
        '<div class="risk-head"><i class="ri-shield-check-line"></i><h3>' + esc(cfg.title) + '</h3></div>' +
        '<div class="risk-body">' + riskBodyHtml(cfg.body) + '</div>' +
        '<div class="risk-foot">' +
          '<label class="risk-dontshow"><input type="checkbox" id="risk-dontshow" /><span>不再提示</span></label>' +
          '<button type="button" class="risk-ok" id="risk-ok">我已知悉</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(mask);
    document.body.style.overflow = 'hidden';

    var rev = riskRev(cfg);
    function done() {
      var noMore = $('#risk-dontshow');
      if (noMore && noMore.checked) {
        try { localStorage.setItem(RISK_SEEN_KEY, rev); } catch (e) {}
      }
      closeRiskModal();
    }
    $('#risk-ok').addEventListener('click', done);
    $('#risk-close').addEventListener('click', function () {
      // 点关闭也算看过,不然每次刷新都弹
      try { localStorage.setItem(RISK_SEEN_KEY, rev); } catch (e) {}
      closeRiskModal();
    });
    mask.addEventListener('click', function (e) {
      if (e.target === mask) { try { localStorage.setItem(RISK_SEEN_KEY, rev); } catch (e2) {} closeRiskModal(); }
    });
    document.addEventListener('keydown', function esc2(e) {
      if (e.key === 'Escape') { closeRiskModal(); document.removeEventListener('keydown', esc2); }
    });
  }

  // 首次访问自动弹一次(内容改过会重新弹)
  function maybeAutoRisk() {
    var cfg = riskCfg();
    if (!cfg.enabled || !cfg.auto) return;
    var seen = null;
    try { seen = localStorage.getItem(RISK_SEEN_KEY); } catch (e) {}
    if (seen === riskRev(cfg)) return;
    setTimeout(function () { openRiskModal(); }, 700);
  }

  function bindRisk() {
    ['#footer-risk', '#page-risk'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.addEventListener('click', function (e) { e.preventDefault(); openRiskModal(); });
    });
    // 后台预览用:给首页地址加 ?risk=1 就强制打开
    if (/[?&]risk=1\b/.test(location.search)) setTimeout(openRiskModal, 300);
  }

  // ---------- 站点信息(Logo / 标题 / 描述,可后台配置) ----------
  function renderSiteInfo() {
    var info = D.info || {};
    var title = (info.title || '').trim() || 'Web3 导航';
    var desc = typeof info.desc === 'string' ? info.desc : '去中心化应用商店 · 发现优质 DApp';

    ['#site-title', '#nav-site-name'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.textContent = title;
    });

    var descEl = $('#site-desc');
    if (descEl) {
      descEl.textContent = desc;
      descEl.style.display = desc ? '' : 'none'; // 描述清空就整行不占位
    }

    var logo = $('#site-logo-img');
    if (logo) logo.src = info.logo || 'img_logo.jpg';

    // 浏览器标签文字：后台填了就整串照用，没填才拼默认后缀
    var tabTitle = typeof info.tab_title === 'string' ? info.tab_title.trim() : '';
    document.title = tabTitle || (title + ' - DApp 商店');

    // 浏览器标签图标：后台传了就换，没传保持 index.html 里的默认
    var fav = typeof info.favicon === 'string' ? info.favicon.trim() : '';
    if (fav) {
      var link = document.querySelector('link[rel="icon"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = fav;
      link.removeAttribute('type'); // 让浏览器按扩展名自己判断
    }
  }

  // ---------- 侧栏底部后台入口(可后台配置:图标/文字/链接) ----------
  function renderAdminLink() {
    var el = $('#footer-admin');
    if (!el) return;
    var cfg = (D.info && D.info.admin) ? D.info.admin : {};
    var configured = !!(D.info && D.info.admin);
    var text = typeof cfg.text === 'string' ? cfg.text.trim() : '后台管理';

    // 后台显式把文字清空 = 不显示这个入口(但导航栏里的后台照旧能进)
    if (configured && !text) { el.style.display = 'none'; return; }

    var iconEl = $('#footer-admin-icon');
    if (iconEl) {
      var wantImg = !!cfg.icon_img;
      var isImg = iconEl.tagName === 'IMG';
      if (wantImg && !isImg) {
        var img = document.createElement('img');
        img.id = 'footer-admin-icon';
        img.className = 'footer-admin-img';
        img.alt = '';
        img.src = cfg.icon_img;
        iconEl.replaceWith(img);
      } else if (wantImg && isImg) {
        iconEl.src = cfg.icon_img;
      } else if (!wantImg && isImg) {
        var ic = document.createElement('i');
        ic.id = 'footer-admin-icon';
        ic.className = cfg.icon || 'ri-settings-4-fill';
        iconEl.replaceWith(ic);
      } else {
        iconEl.className = cfg.icon || 'ri-settings-4-fill';
      }
    }

    var textEl = $('#footer-admin-text');
    if (textEl) textEl.textContent = text;

    el.style.display = '';
    el.setAttribute('href', cfg.url || 'admin/index.html');
    el.setAttribute('title', cfg.title || text || '管理后台');
    el.setAttribute('target', '_blank');
    el.setAttribute('rel', 'noopener');
  }

  // ---------- 初始化 ----------
  function init() {
    initTheme();
    renderSideNav();
    initNavCollapse();
    renderFiltered();
    renderSiteInfo();
    renderFooterCredit();
    renderAdminLink();
    renderRiskEntry();
    bindRisk();
    maybeAutoRisk();
    bindSideNav();
    bindSearch();
    bindNavCollapse();

    ['#theme-toggle', '#theme-toggle-m'].forEach(function (sel) {
      var b = $(sel);
      if (b) b.addEventListener('click', toggleTheme);
    });

    var showNavBtn = $('.show_nav');
    if (showNavBtn) showNavBtn.addEventListener('click', showNav);

    // 跨标签页实时同步:后台改动 localStorage 后,前台立即重新合并数据并重绘
    window.addEventListener('storage', function (e) {
      if (e.key === OVERRIDE_KEY) {
        D = mergeData(BASE, loadOverrides());
        sectionById = {};
        (D.sections || []).forEach(function (s) { sectionById[String(s.id)] = s; });
        dappById = {};
        (D.dapps || []).forEach(function (d) { dappById[String(d.id)] = d; });
        renderSideNav();
        renderFiltered();
        renderSiteInfo();
        renderFooterCredit();
        renderAdminLink();
        renderRiskEntry();
      }
    });

    // 移动端横向标签条点击
    var mbar = $('#mobile-nav-bar');
    if (mbar) bindMbarDrag(mbar);
    if (mbar) mbar.addEventListener('click', function (e) {
      var it = e.target.closest('.mnav-item');
      if (!it) return;
      currentFilter = it.dataset.mnav;
      currentAISub = '全部';
      selectedNets = [];
      searchQuery = '';
      var si = $('#searchInput'); if (si) si.value = '';
      highlightNav();
      renderFiltered();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }

  // 先取服务端改动再初始化,避免先闪一下旧数据
  function bootstrap() {
    fetchOverrides(function (ov) {
      if (ov) applyOverrides(ov);
      init();
    });
  }
})();

// 移动端导航开关(全局,供 HTML 内联调用)
function ensureNavMask() {
  var m = document.getElementById('nav-mask');
  if (!m) {
    m = document.createElement('div');
    m.id = 'nav-mask';
    m.className = 'nav-mask';
    m.addEventListener('click', hideNav);
    document.body.appendChild(m);
  }
  return m;
}
function showNav() {
  document.getElementById('nav_list').classList.add('active');
  ensureNavMask().classList.add('show');
}
function hideNav() {
  document.getElementById('nav_list').classList.remove('active');
  var m = document.getElementById('nav-mask');
  if (m) m.classList.remove('show');
}