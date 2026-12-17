/* ==========================================================================
   Web3 导航 · 管理后台(纯静态版)
   数据源:window.NAV_DATA(../data/data.js,基线)
   编辑覆盖:localStorage『nav_overrides』(与前端 mergeData 完全兼容)
   改动即存覆盖层,前台与后台共享;导出时把覆盖层合并进基线生成数据。
   ========================================================================== */
(function () {
  'use strict';

  function $(sel, c) { return (c || document).querySelector(sel); }
  function $$(sel, c) { return Array.prototype.slice.call((c || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isSafeUrl(u, allowRelative) {
    var s = String(u || '').trim();
    if (!s) return true;
    if (/^https?:\/\//i.test(s)) return true;
    if (allowRelative && (s.charAt(0) === '/' || /^[a-zA-Z0-9._-]+\//.test(s)) && !/^\/\//.test(s)) return true;
    return false;
  }

  // ---------- 常量 ----------
  var OVERRIDE_KEY = 'nav_overrides';
  var THEME_KEY = 'web3nav_theme';
  var BASE = window.NAV_DATA || { sections: [], dapps: [], blockchains: [], banners: [], news: [], info: {} };

  var chainMap = {};
  (BASE.blockchains || []).forEach(function (b) { chainMap[String(b.id)] = b; });

  // ---------- 数据层(与前端一致) ----------
  // 本地服务版：改动写到硬盘上的 数据/overrides.json，不再只存浏览器。
  // 没有服务（直接双击 html 打开）时，自动退回 localStorage，保证还能用。
  var REMOTE_OK = false;
  var memOverrides = null;
  var saveTimer = null;

  function localStorageOverrides() {
    try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY)) || {}; } catch (e) { return {}; }
  }
  function loadOverrides() {
    if (memOverrides) return JSON.parse(JSON.stringify(memOverrides));
    return localStorageOverrides();
  }
  function pushOverridesNow() {
    if (!REMOTE_OK) return Promise.resolve(true);
    return fetch('/api/overrides', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(memOverrides || {}),
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      if (d && d.ok) {
        setSaveState('已保存到硬盘');
        return true;
      }
      setSaveState('保存失败：' + ((d && d.error) || '未知'));
      return false;
    }).catch(function () {
      setSaveState('保存失败，检查后台服务');
      return false;
    });
  }
  function flushOverrides() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      return pushOverridesNow();
    }
    return Promise.resolve(true);
  }
  function saveOverrides(ov) {
    memOverrides = JSON.parse(JSON.stringify(ov));
    try { localStorage.setItem(OVERRIDE_KEY, JSON.stringify(ov)); } catch (e) { }
    if (!REMOTE_OK) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = null;
      pushOverridesNow();
    }, 200);
    setSaveState('保存中…');
  }
  function setSaveState(txt) {
    var el = $('#save-state');
    if (!el) return;
    el.textContent = txt;
    el.className = 'save-state' + (txt.indexOf('失败') >= 0 ? ' err' : '');
  }
  // 启动时从服务拉取已存的改动
  function fetchOverrides() {
    return fetch('/api/overrides', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.ok) {
          REMOTE_OK = true;
          memOverrides = d.overrides || {};
          return true;
        }
        return false;
      })
      .catch(function () { return false; });
  }
  // 合并基线+覆盖 → 完整数据(供后台展示/导出)
  function mergedData() {
    var ov = loadOverrides();
    var out = JSON.parse(JSON.stringify(BASE));
    if (Array.isArray(ov.sections)) out.sections = JSON.parse(JSON.stringify(ov.sections));
    if (ov.dapps && Array.isArray(out.dapps)) {
      // ★ 保留原始顺序:数字 id 若靠对象键重建数组会被强制升序,等于把全站顺序重排
      var pos = {};
      out.dapps.forEach(function (d, i) { pos[String(d.id)] = i; });
      var added = [];
      Object.keys(ov.dapps).forEach(function (id) {
        var p = ov.dapps[id];
        var at = pos[String(id)];
        if (p === null) { if (at != null) out.dapps[at] = null; }
        else if (at != null) Object.assign(out.dapps[at], p);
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

  var D = mergedData();
  function refresh() { D = mergedData(); }

  var dappById = {};
  function rebuildIndex() {
    dappById = {};
    (D.dapps || []).forEach(function (d) { dappById[String(d.id)] = d; });
  }
  var sectionById = {};
  function rebuildSectionIndex() {
    sectionById = {};
    (D.sections || []).forEach(function (s) { sectionById[String(s.id)] = s; });
  }
  function sectionTitle(id) { var s = sectionById[String(id)]; return s ? s.title : String(id); }

  // ---------- 工具 ----------
  function toast(msg) {
    var t = $('#tp-toast');
    t.innerHTML = '<i class="ri-checkbox-circle-fill"></i><span>' + esc(msg) + '</span>';
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }
  function download(name, content, mime) {
    var a = document.createElement('a');
    a.href = 'data:' + (mime || 'application/octet-stream') + ';charset=utf-8,' + encodeURIComponent(content);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  // ---------- 主题 ----------
  function applyTheme(dark) {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var btn = $('#theme-toggle');
    if (btn) btn.innerHTML = dark ? '<i class="ri-sun-line"></i>' : '<i class="ri-moon-line"></i>';
    try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch (e) { }
  }
  function initTheme() {
    var saved = null; try { saved = localStorage.getItem(THEME_KEY); } catch (e) { }
    applyTheme(saved ? saved === 'dark' : true);
  }

  // ---------- 视图切换 ----------
  var VIEW_TITLES = { dashboard: '概览', sections: '板块管理', hotpage: '热门页管理', dapps: '网址管理', add: '添加 / 编辑', siteset: '站点设置', risk: '风险声明', publish: '导出发布' };
  function switchView(name) {
    $$('.view').forEach(function (v) { v.classList.remove('active'); });
    var el = $('#view-' + name);
    if (el) el.classList.add('active');
    $$('.nav-link[data-view]').forEach(function (a) { a.classList.toggle('active', a.dataset.view === name); });
    $('#view-title').textContent = VIEW_TITLES[name] || '概览';
  }

  // ---------- 概览 ----------
  function renderDashboard() {
    $('#stat-total').textContent = (D.dapps || []).length;
    $('#stat-sec').textContent = (D.sections || []).length;
    var ov = loadOverrides();
    var editCount = 0;
    if (ov.dapps) editCount += Object.keys(ov.dapps).length;
    if (Array.isArray(ov.sections)) editCount += ov.sections.length;
    if (Array.isArray(ov.banners)) editCount += ov.banners.length;
    $('#stat-custom').textContent = editCount;
    $('#stat-chains').textContent = (D.blockchains || []).length;
    renderNewsStat();
  }

  // ---------- 资讯新鲜度（只有本地后台有接口，线上静态版会静默跳过） ----------
  function agoText(hours) {
    if (!isFinite(hours)) return '未知';
    if (hours < 1) return Math.max(1, Math.round(hours * 60)) + ' 分钟前';
    if (hours < 24) return String(Math.round(hours * 10) / 10).replace(/\.0$/, '') + ' 小时前';
    return Math.floor(hours / 24) + ' 天前';
  }
  function renderNewsStat() {
    var numEl = $('#stat-news');
    var labEl = $('#stat-news-label');
    if (numEl) numEl.textContent = (D.news || []).length;
    if (labEl) labEl.textContent = '最新资讯';
    if (!window.fetch) return;
    fetch('/api/news/status').then(function (r) { return r.json(); }).then(function (s) {
      if (!s || !s.ok) return;
      var txt = agoText(s.ageHours);
      if (labEl) labEl.textContent = '资讯 · ' + txt;
      var st = $('#news-status');
      if (st) {
        st.textContent = '当前 ' + s.count + ' 条，最后抓取：' + txt
          + (s.isStale ? '（已过期，下次自动更新会补上）' : '')
          + '。后台开着时每 30 分钟自动检查一次，超过 ' + s.maxAgeHours + ' 小时自动抓取并上线。';
      }
    }).catch(function () {});
  }

  // ---------- 板块管理 ----------
  function sortSections() {
    return (D.sections || []).slice().sort(function (a, b) {
      return (a.sort == null ? 1e9 : a.sort) - (b.sort == null ? 1e9 : b.sort);
    });
  }
  function renderSections() {
    var list = sortSections();
    $('#section-list').innerHTML = list.map(function (s, i) {
      var isFixed = s.id === 'collect' || s.id === 'hot';
      var typeBadge = s.type === 'blockchain'
        ? '<span class="badge chain">区块链</span>'
        : '<span class="badge ai">非区块链</span>';
      var riskBadge = s.risk === 'on' ? '<span class="badge warn">风险on</span>' : '<span class="badge">风险off</span>';
      var subl = (s.sublabels || []).length ? '<div class="t-sub">二级标签:' + (s.sublabels || []).map(esc).join(' / ') + '</div>' : '';
      var drag = isFixed ? '' : '<span class="drag-handle" draggable="true" data-drag="' + esc(s.id) + '" title="拖动排序"><i class="ri-draggable"></i></span>';
      // 计数:普通板块按 dapp.sections 归属计数;「热门」板块内容来自 home_sections(disp=7),单独统计
      var count;
      if (s.id === 'hot') {
        // 热门页 = home_sections 所有带 dapps 的分组，去重计数（与网址管理筛选口径一致）
        var hotAll = [];
        (D.home_sections || []).forEach(function (h) {
          (h.dapps || []).forEach(function (x) { hotAll.push(String(x.id || x.hid)); });
        });
        count = hotAll.filter(function (id, i) { return hotAll.indexOf(id) === i; }).length;
      } else if (s.id === 'collect') {
        count = 0; // 收藏是本地行为,后台无法统计
      } else {
        count = (D.dapps || []).filter(function (d) { return (d.sections || []).some(function (x) { return String(x) === String(s.id); }); }).length;
      }
      return '<div class="section-item" data-sid="' + esc(s.id) + '">' +
        drag +
        '<i class="sec-icon ' + esc(s.icon || 'ri-apps-2-line') + '"></i>' +
        '<div class="sec-info">' +
          '<div class="t-title">' + esc(s.title) + ' <span class="t-sub">(' + count + ')</span></div>' +
          '<div class="t-sub"><span class="badge">' + esc(String(s.id)) + '</span>' + typeBadge + riskBadge + '</div>' + subl +
        '</div>' +
        '<div class="row-actions">' +
          '<button class="icon-btn" data-editsec="' + esc(s.id) + '" title="编辑"><i class="ri-edit-line"></i></button>' +
          (isFixed ? '' : '<button class="icon-btn danger" data-delsec="' + esc(s.id) + '" title="删除"><i class="ri-delete-bin-line"></i></button>') +
        '</div>' +
      '</div>';
    }).join('');
  }

  // 板块弹窗
  function openSectionModal(s) {
    $('#s-id').value = s ? s.id : '';
    $('#s-title').value = s ? (s.title || '') : '';
    $('#s-icon').value = s ? (s.icon || 'ri-apps-2-line') : 'ri-apps-2-line';
    $('#s-icon-img').value = s ? (s.icon_img || '') : '';
    $('#s-type').value = s ? (s.type || 'general') : 'general';
    $('#s-risk').value = s ? (s.risk || 'off') : 'off';
    $('#s-sublabels').value = s ? (s.sublabels || []).join(', ') : '';
    $('#section-modal-title').textContent = s ? '编辑板块' : '新增板块';
    $('#section-modal').style.display = 'flex';
  }
  function closeSectionModal() { $('#section-modal').style.display = 'none'; }

  function saveSection() {
    var id = $('#s-id').value;
    var title = $('#s-title').value.trim();
    if (!title) { toast('请填写板块名称'); return; }
    var data = {
      title: title,
      icon: $('#s-icon').value.trim() || 'ri-apps-2-line',
      icon_img: $('#s-icon-img').value.trim(),
      type: $('#s-type').value,
      risk: $('#s-risk').value,
      sublabels: ($('#s-sublabels').value || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean)
    };
    var ov = loadOverrides();
    var secs = D.sections.slice();
    if (id) {
      // 编辑
      var idx = secs.findIndex(function (x) { return String(x.id) === String(id); });
      if (idx >= 0) {
        Object.assign(secs[idx], data);
      }
    } else {
      // 新增:生成 id
      var gid = 'sec-' + Date.now();
      secs.push(Object.assign({ id: gid, key: gid, fixed: false, sort: 1e9 }, data));
    }
    ov.sections = secs;
    saveOverrides(ov);
    refresh(); rebuildSectionIndex();
    renderSections();
    renderSectionFilter();
    renderFormSections($$('#f-sections input:checked').map(function (c) { return c.value; }));
    closeSectionModal();
    toast('板块已保存');
  }
  function deleteSection(id) {
    var s = sectionById[String(id)];
    if (!confirm('确认删除板块「' + (s ? s.title : id) + '」?板块下的网址将失去该归属(网址本身不删除)。')) return;
    var ov = loadOverrides();
    var secs = D.sections.filter(function (x) { return String(x.id) !== String(id); });
    ov.sections = secs;
    // 同时从各 dapp 的 sections 里移除该板块 id
    if (!ov.dapps) ov.dapps = {};
    (D.dapps || []).forEach(function (d) {
      if ((d.sections || []).some(function (x) { return String(x) === String(id); })) {
        ov.dapps[String(d.id)] = Object.assign({}, ov.dapps[String(d.id)] || d, {
          sections: (d.sections || []).filter(function (x) { return String(x) !== String(id); })
        });
      }
    });
    saveOverrides(ov);
    refresh(); rebuildSectionIndex(); rebuildIndex();
    renderSections(); renderSectionFilter();
    toast('已删除板块');
  }

  // 拖动排序
  function bindSectionDrag() {
    var list = $('#section-list');
    var dragEl = null;
    list.addEventListener('dragstart', function (e) {
      var h = e.target.closest('[data-drag]');
      if (!h) return;
      dragEl = h.closest('.section-item');
      dragEl.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragEl.dataset.sid); } catch (err) {}
    });
    list.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      var after = getDragAfterElement(list, e.clientY);
      var item = dragEl;
      if (!item) return;
      if (after == null) list.appendChild(item);
      else list.insertBefore(item, after);
    });
    list.addEventListener('dragend', function () {
      if (dragEl) dragEl.classList.remove('dragging');
      dragEl = null;
      persistSectionOrder();
    });
    list.addEventListener('drop', function (e) { e.preventDefault(); });
  }
  function getDragAfterElement(container, y) {
    var els = $$('.section-item:not(.dragging)', container);
    var closest = null;
    var closestOff = Number.NEGATIVE_INFINITY;
    els.forEach(function (child) {
      var box = child.getBoundingClientRect();
      var off = y - box.top - box.height / 2;
      if (off < 0 && off > closestOff) { closestOff = off; closest = child; }
    });
    return closest;
  }
  function persistSectionOrder() {
    var order = $$('.section-item', $('#section-list')).map(function (el) { return el.dataset.sid; });
    var ov = loadOverrides();
    var secs = D.sections.slice();
    var collectSec = secs.find(function (s) { return s.id === 'collect'; });
    var hotSec = secs.find(function (s) { return s.id === 'hot'; });
    // 收藏固定第一位,hot 固定第二;其余按 order 赋 sort
    order.forEach(function (sid, i) {
      var s = secs.find(function (x) { return String(x.id) === String(sid); });
      if (s && s.id !== 'collect' && s.id !== 'hot') s.sort = i;
    });
    if (collectSec) collectSec.sort = -2;
    if (hotSec) hotSec.sort = -1;
    ov.sections = secs;
    saveOverrides(ov);
    refresh(); rebuildSectionIndex();
    renderSections();
    toast('顺序已保存');
  }

  // ---------- 网址管理 ----------
  function renderSectionFilter() {
    var sel = $('#dapp-section-filter');
    var keep = sel.value;
    sel.innerHTML = '<option value="">全部板块</option>' +
      sortSections().map(function (s) {
        return '<option value="' + esc(s.id) + '">' + esc(s.title) + '</option>';
      }).join('');
    sel.value = keep;
  }

  function chainNames(d) {
    return (d.chains || []).map(function (cid) {
      var c = chainMap[String(cid)];
      return c ? c.symbol || c.name : String(cid);
    }).slice(0, 4);
  }

  function renderDapps() {
    var q = ($('#dapp-search').value || '').toLowerCase();
    var sec = $('#dapp-section-filter').value;
    // 「热门」页 = home_sections 里所有带 dapps 的分组（热门推荐 + 收益专区 + AI热门工具 + …），
    // 不是一个单独的 section，网址也不在 dapp.sections 里。
    // 收集全部分组的 id 并去重，筛选时按 id 匹配（与板块管理里的热门计数口径一致）。
    var hotIds = null;
    if (sec === 'hot') {
      var ids = [];
      (D.home_sections || []).forEach(function (h) {
        (h.dapps || []).forEach(function (x) { ids.push(String(x.id || x.hid)); });
      });
      hotIds = ids.filter(function (id, i) { return ids.indexOf(id) === i; }); // 去重
    }
    var list = (D.dapps || []).filter(function (d) {
      if (sec === 'hot') {
        if (hotIds.indexOf(String(d.id)) < 0) return false;
      } else if (sec && !(d.sections || []).some(function (x) { return String(x) === String(sec); })) return false;
      if (q) {
        var hay = (d.title + ' ' + (d.desc || '') + ' ' + d.url + ' ' + (d.tags || []).join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    // 分页:「全部板块」显示前 400(避免 1671 行卡顿),其余(有筛选)全部显示
    var total = list.length;
    var limit = sec ? 1e9 : 400;
    var shown = list.slice(0, limit);
    $('#dapp-count').textContent = '共 ' + total + ' 个' + (total > limit ? '(显示前 ' + limit + ',请用搜索/筛选缩小范围)' : '');
    // 置顶名次输入框：只有选了具体板块（非全部/热门/收藏）才有明确目标板块
    var canTop = !!sec && sec !== 'hot' && sec !== 'collect';
    var picks = canTop ? (getTopPicks()[sec] || []).map(String) : [];
    $('#th-top').style.display = canTop ? '' : 'none';
    $('#dapp-tbody').innerHTML = shown.map(function (d, i) {
      var secs = (d.sections || []).slice(0, 3).map(function (id) {
        return '<span class="badge">' + esc(sectionTitle(id)) + '</span>';
      }).join('');
      var chains = chainNames(d).map(function (n) { return '<span class="badge chain">' + esc(n) + '</span>'; }).join('');
      var risk = d.risk === 'on' ? '<span class="badge warn">风险</span>'
        : d.risk === 'off' ? '<span class="badge">无风险</span>'
        : '<span class="badge">跟随板块</span>';
      var icon = (d.icon && d.icon.indexOf('google.com/s2/favicons') < 0) ? d.icon : '';
      var rank = picks.indexOf(String(d.id));
      var topCell = canTop
        ? '<td class="t-top"><input type="number" min="1" max="' + MAX_PICKS + '" class="top-rank-input" data-top="' + esc(d.id) + '" placeholder="—" title="填 1~' + MAX_PICKS + ' 置顶，清空取消" value="' + (rank >= 0 ? (rank + 1) : '') + '"/></td>'
        : '<td class="t-top" style="display:none"></td>';
      return '<tr>' +
        '<td class="t-idx">' + (i + 1) + '</td>' +
        '<td><img class="t-logo" src="' + esc(icon) + '" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'"/></td>' +
        '<td><div class="t-title">' + esc(d.title) + '</div><div class="t-sub">' + esc((d.desc || '').slice(0, 40)) + '</div></td>' +
        '<td class="t-sub">' + esc(d.url) + '</td>' +
        '<td>' + secs + '</td>' +
        '<td>' + chains + '</td>' +
        '<td>' + risk + '</td>' +
        topCell +
        '<td><div class="row-actions">' +
          '<button class="icon-btn" data-edit="' + esc(d.id) + '" title="编辑"><i class="ri-edit-line"></i></button>' +
          '<button class="icon-btn danger" data-del="' + esc(d.id) + '" title="删除"><i class="ri-delete-bin-line"></i></button>' +
        '</div></td>' +
      '</tr>';
    }).join('');
  }

  // ---------- 添加/编辑表单 ----------
  function renderFormSections(selected) {
    var el = $('#f-sections');
    el.innerHTML = sortSections().filter(function (s) { return s.id !== 'collect' && s.id !== 'hot'; }).map(function (s) {
      var on = (selected || []).some(function (x) { return String(x) === String(s.id); });
      return '<label class="chk-item"><input type="checkbox" value="' + esc(s.id) + '"' + (on ? ' checked' : '') + '>' + esc(s.title) + '</label>';
    }).join('');
  }
  function renderFormChains(selected) {
    var el = $('#f-chains');
    var chains = (BASE.blockchains || []).slice().sort(function (a, b) { return (a.symbol || '').localeCompare(b.symbol || ''); });
    el.innerHTML = chains.map(function (c) {
      var on = (selected || []).some(function (x) { return String(x) === String(c.id); });
      return '<label class="chk-item"><input type="checkbox" value="' + esc(c.id) + '"' + (on ? ' checked' : '') + '>' + esc(c.symbol || c.name) + '</label>';
    }).join('');
  }
  function resetForm() {
    $('#f-id').value = '';
    $('#f-title').value = '';
    $('#f-url').value = '';
    $('#f-icon').value = '';
    $('#f-desc').value = '';
    $('#f-tags').value = '';
    $('#f-sublabel').value = '';
    $('#f-risk').value = 'inherit';
    renderFormSections([]);
    renderFormChains([]);
  }
  function fillForm(d) {
    $('#f-id').value = d.id;
    $('#f-title').value = d.title || '';
    $('#f-url').value = d.url || '';
    $('#f-icon').value = d.icon || '';
    $('#f-desc').value = d.desc || '';
    $('#f-tags').value = (d.tags || []).join(', ');
    $('#f-sublabel').value = d.sublabel || '';
    $('#f-risk').value = d.risk || 'inherit';
    renderFormSections(d.sections || []);
    renderFormChains(d.chains || []);
  }
  function collectForm() {
    return {
      title: $('#f-title').value.trim(),
      url: $('#f-url').value.trim(),
      icon: $('#f-icon').value.trim(),
      desc: $('#f-desc').value.trim(),
      sections: $$('#f-sections input:checked').map(function (c) { return isNaN(Number(c.value)) ? c.value : Number(c.value); }),
      chains: $$('#f-chains input:checked').map(function (c) { return Number(c.value); }),
      tags: ($('#f-tags').value || '').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean),
      sublabel: $('#f-sublabel').value.trim(),
      risk: $('#f-risk').value
    };
  }
  function submitDapp() {
    var data = collectForm();
    if (!data.title || !data.url) { toast('请填写名称和链接'); return; }
    if (!isSafeUrl(data.url, false)) { toast('链接必须以 http:// 或 https:// 开头'); return; }
    if (data.icon && !isSafeUrl(data.icon, true)) { toast('图标地址格式不安全'); return; }
    var id = $('#f-id').value;
    var ov = loadOverrides();
    if (!ov.dapps) ov.dapps = {};
    if (id) {
      // 编辑:patch 到覆盖层
      ov.dapps[String(id)] = Object.assign({}, ov.dapps[String(id)] || dappById[String(id)] || {}, data);
      toast('已更新「' + data.title + '」');
    } else {
      // 新增:生成 custom id
      var nid = 'custom-' + Date.now();
      var full = Object.assign({
        id: nid, source: 'custom', isAI: false, sort: 1e9, tokens: [], tutorial: []
      }, data);
      ov.dapps[nid] = full;
      toast('已添加「' + data.title + '」');
    }
    saveOverrides(ov);
    refresh(); rebuildIndex();
    resetForm();
    renderDapps();
    renderSections();
  }
  function deleteDapp(id) {
    var d = dappById[String(id)];
    if (!confirm('确认删除网址「' + (d ? d.title : id) + '」?')) return;
    var sid = String(id);
    var ov = loadOverrides();
    if (!ov.dapps) ov.dapps = {};
    ov.dapps[sid] = null; // null 表示从基线删除
    // 级联清理 topPicks
    var tp = JSON.parse(JSON.stringify(ov.topPicks || D.topPicks || {}));
    var tpChanged = false;
    Object.keys(tp).forEach(function (k) {
      if (Array.isArray(tp[k])) {
        var next = tp[k].filter(function (x) { return String(x) !== sid; });
        if (next.length !== tp[k].length) { tp[k] = next; tpChanged = true; }
      }
    });
    if (tpChanged) ov.topPicks = tp;
    // 级联清理 home_sections
    var hs = JSON.parse(JSON.stringify(Array.isArray(ov.home_sections) ? ov.home_sections : (D.home_sections || [])));
    var hsChanged = false;
    hs.forEach(function (h) {
      if (Array.isArray(h.dapps)) {
        var next = h.dapps.filter(function (x) { return String(x.id != null ? x.id : x.hid) !== sid; });
        if (next.length !== h.dapps.length) { h.dapps = next; hsChanged = true; }
      }
    });
    if (hsChanged) ov.home_sections = hs;
    saveOverrides(ov);
    refresh(); rebuildIndex();
    renderDapps(); renderSections(); renderHotGroups();
    toast('已删除并清理关联引用');
  }

  // ---------- Banner ----------
  var BANNER_GAP_DEFAULT = 4;
  function renderBannerCfg() {
    var n = parseInt((D.info && D.info.banner_interval) || BANNER_GAP_DEFAULT, 10);
    $('#bc-interval').value = (isFinite(n) && n >= 1 && n <= 30) ? n : BANNER_GAP_DEFAULT;
  }
  function submitBannerCfg() {
    var n = parseInt($('#bc-interval').value, 10);
    if (!isFinite(n) || n < 1) n = BANNER_GAP_DEFAULT;
    if (n > 30) n = 30;
    var ov = loadOverrides();
    if (!ov.info) ov.info = {};
    ov.info.banner_interval = n;
    saveOverrides(ov);
    refresh();
    renderBannerCfg();
    toast('轮播间隔已设为 ' + n + ' 秒');
  }

  function renderBanners() {
    var bs = D.banners || [];
    $('#banner-count').textContent = '共 ' + bs.length + ' 张';
    if (!bs.length) {
      $('#banner-tbody').innerHTML = '<tr><td colspan="6" class="t-sub">暂无 banner，用上面的表单添加第一张</td></tr>';
      return;
    }
    function slotOf(b) { return b.slot === 'right' ? 'right' : 'left'; }
    var html = '';
    [{ key: 'left', label: '左框' }, { key: 'right', label: '右框' }].forEach(function (g) {
      var items = bs.filter(function (b) { return slotOf(b) === g.key; });
      if (!items.length) return;
      html += '<tr class="banner-group-row"><td colspan="6">' +
        g.label + ' · ' + items.length + ' 张 · ' +
        (items.length > 1 ? '自动轮播，按下面顺序循环' : '只有 1 张，静态显示不轮播') +
        '</td></tr>';
      items.forEach(function (b, i) {
        html += '<tr>' +
          '<td><img class="t-logo" style="width:120px;height:50px;object-fit:cover" src="' + esc(b.img) + '" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'"/></td>' +
          '<td class="t-sub">' + esc(b.img) + '</td>' +
          '<td><span class="badge">' + g.label + '</span></td>' +
          '<td class="t-sub">' + (b.url ? '<a href="' + esc(b.url) + '" target="_blank" rel="noopener">' + esc(b.url) + '</a>' : '<span class="badge">不跳转</span>') + '</td>' +
          '<td class="banner-order"><span>第 ' + (i + 1) + ' 张</span>' +
            '<div class="row-actions">' +
              '<button class="icon-btn"' + (i === 0 ? ' disabled' : '') + ' data-bmove="' + esc(b.id) + '" data-dir="-1" title="往前挪一位"><i class="ri-arrow-up-line"></i></button>' +
              '<button class="icon-btn"' + (i === items.length - 1 ? ' disabled' : '') + ' data-bmove="' + esc(b.id) + '" data-dir="1" title="往后挪一位"><i class="ri-arrow-down-line"></i></button>' +
            '</div>' +
          '</td>' +
          '<td><div class="row-actions">' +
            '<button class="icon-btn" data-bedit="' + esc(b.id) + '"><i class="ri-edit-line"></i></button>' +
            '<button class="icon-btn danger" data-bdel="' + esc(b.id) + '"><i class="ri-delete-bin-line"></i></button>' +
          '</div></td>' +
        '</tr>';
      });
    });
    $('#banner-tbody').innerHTML = html;
  }

  // 调整某张图在同一框内的轮播顺序
  function moveBanner(id, dir) {
    var bs = (D.banners || []).slice();
    var idx = -1;
    bs.forEach(function (b, i) { if (String(b.id) === String(id)) idx = i; });
    if (idx < 0) return;
    var slot = bs[idx].slot === 'right' ? 'right' : 'left';
    var j = idx + dir;
    while (j >= 0 && j < bs.length && ((bs[j].slot === 'right' ? 'right' : 'left') !== slot)) j += dir;
    if (j < 0 || j >= bs.length) return;
    var tmp = bs[idx]; bs[idx] = bs[j]; bs[j] = tmp;
    var ov = loadOverrides();
    ov.banners = bs;
    saveOverrides(ov);
    refresh();
    renderBanners();
  }

  function resetBannerForm() { $('#b-id').value = ''; $('#b-img').value = ''; $('#b-url').value = ''; $('#b-slot').value = 'left'; }
  function submitBanner() {
    var img = $('#b-img').value.trim();
    if (!img) { toast('请填写图片地址'); return; }
    if (!isSafeUrl(img, true)) { toast('图片地址格式不安全'); return; }
    var bUrl = $('#b-url').value.trim();
    if (bUrl && !isSafeUrl(bUrl, false)) { toast('跳转链接必须以 http:// 或 https:// 开头'); return; }
    var slot = $('#b-slot').value === 'right' ? 'right' : 'left';
    var ov = loadOverrides();
    var bs = (D.banners || []).slice();
    var id = $('#b-id').value;
    if (id) {
      var idx = bs.findIndex(function (x) { return String(x.id) === String(id); });
      if (idx >= 0) { bs[idx].img = img; bs[idx].url = bUrl; bs[idx].slot = slot; }
    } else {
      bs.push({ id: 'b' + Date.now(), img: img, url: bUrl, slot: slot });
    }
    ov.banners = bs;
    saveOverrides(ov);
    refresh();
    renderBanners();
    resetBannerForm();
    toast('Banner 已保存');
  }
  function deleteBanner(id) {
    if (!confirm('确认删除该 Banner?')) return;
    var ov = loadOverrides();
    ov.banners = (D.banners || []).filter(function (b) { return String(b.id) !== String(id); });
    saveOverrides(ov);
    refresh();
    renderBanners();
    toast('已删除');
  }

  // ---------- 页脚版权 ----------
  function renderFooterForm() {
    var info = (D.info && D.info.footer) ? D.info.footer : {};
    $('#ft-icon').value = info.icon || '';
    $('#ft-text').value = info.text || '';
    $('#ft-url').value = info.url || '';
    $('#ft-title').value = info.title || '';
  }
  function submitFooter() {
    var ftUrl = $('#ft-url').value.trim();
    if (ftUrl && !isSafeUrl(ftUrl, false)) { toast('页脚链接必须以 http:// 或 https:// 开头'); return; }
    var ov = loadOverrides();
    if (!ov.info) ov.info = {};
    ov.info.footer = {
      icon: $('#ft-icon').value.trim(),
      text: $('#ft-text').value.trim(),
      url: ftUrl,
      title: $('#ft-title').value.trim()
    };
    saveOverrides(ov);
    refresh();
    toast('页脚已保存');
  }

  // ---------- 站点信息(Logo / 标题 / 描述 / 浏览器标签) ----------
  var SITE_DEFAULT = { title: 'CORVOD 导航', desc: '去中心化应用商店 · 发现优质 DApp' };
  function renderSiteForm() {
    var info = D.info || {};
    $('#si-logo').value = info.logo || '';
    $('#si-title').value = info.title || SITE_DEFAULT.title;
    $('#si-desc').value = info.desc || SITE_DEFAULT.desc;
    if ($('#si-tabtitle')) $('#si-tabtitle').value = info.tab_title || '';
    if ($('#si-favicon')) $('#si-favicon').value = info.favicon || '';
  }
  function submitSiteInfo() {
    var ov = loadOverrides();
    if (!ov.info) ov.info = {};
    ov.info.logo = $('#si-logo').value.trim();
    ov.info.title = $('#si-title').value.trim() || SITE_DEFAULT.title;
    ov.info.desc = $('#si-desc').value.trim();
    ov.info.tab_title = $('#si-tabtitle') ? $('#si-tabtitle').value.trim() : '';
    ov.info.favicon = $('#si-favicon') ? $('#si-favicon').value.trim() : '';
    saveOverrides(ov);
    refresh();
    renderSiteForm();
    toast('站点信息已保存（点「一键发布」后浏览器标签才会真的变）');
  }
  function resetSiteInfo() {
    var ov = loadOverrides();
    if (ov.info) {
      delete ov.info.logo; delete ov.info.title; delete ov.info.desc;
      delete ov.info.tab_title; delete ov.info.favicon;
    }
    saveOverrides(ov);
    refresh();
    renderSiteForm();
    toast('已恢复默认');
  }

  // ---------- 侧栏底部后台入口 ----------
  var ADMIN_LINK_DEFAULT = { icon: 'ri-settings-4-fill', text: '后台管理', url: '/admin/' };
  function renderAdminForm() {
    var info = (D.info && D.info.admin) ? D.info.admin : {};
    $('#al-icon').value = info.icon || ADMIN_LINK_DEFAULT.icon;
    $('#al-text').value = (typeof info.text === 'string' && info.text !== '') ? info.text : ADMIN_LINK_DEFAULT.text;
    $('#al-url').value = info.url || ADMIN_LINK_DEFAULT.url;
    $('#al-title').value = info.title || '';
    $('#al-icon-img').value = info.icon_img || '';
  }
  function submitAdminLink() {
    var alUrl = $('#al-url').value.trim() || ADMIN_LINK_DEFAULT.url;
    if (!isSafeUrl(alUrl, true)) { toast('跳转链接格式不安全'); return; }
    var alIconImg = $('#al-icon-img').value.trim();
    if (alIconImg && !isSafeUrl(alIconImg, true)) { toast('图标图片地址格式不安全'); return; }
    var ov = loadOverrides();
    if (!ov.info) ov.info = {};
    var text = $('#al-text').value.trim();
    ov.info.admin = {
      icon: $('#al-icon').value.trim() || ADMIN_LINK_DEFAULT.icon,
      text: text,
      url: alUrl,
      title: $('#al-title').value.trim(),
      icon_img: alIconImg
    };
    saveOverrides(ov);
    refresh();
    renderAdminForm();
    toast(text ? '后台入口已保存' : '已隐藏后台入口（文字留空）');
  }
  function resetAdminLink() {
    var ov = loadOverrides();
    if (ov.info && ov.info.admin) delete ov.info.admin;
    saveOverrides(ov);
    refresh();
    renderAdminForm();
    toast('已恢复默认');
  }

  // ---------- 风险声明(入口文字 / 弹窗标题 / 正文 / 自动弹) ----------
  var RISK_DEFAULT_BODY = [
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
  ].join('\n');
  var RISK_DEFAULTS = {
    enabled: true, auto: true, entry: '风险声明', title: '风险声明',
    gate_prefix: '我已阅读并同意', gate_link: '风险声明', gate_noagain: '不再进行提示',
    body: RISK_DEFAULT_BODY
  };

  function renderRiskForm() {
    var c = (D.info && D.info.risk) ? D.info.risk : {};
    $('#rk-enabled').checked = typeof c.enabled === 'boolean' ? c.enabled : RISK_DEFAULTS.enabled;
    $('#rk-auto').checked = typeof c.auto === 'boolean' ? c.auto : RISK_DEFAULTS.auto;
    $('#rk-entry').value = (c.entry || '').trim() || RISK_DEFAULTS.entry;
    $('#rk-title').value = (c.title || '').trim() || RISK_DEFAULTS.title;
    $('#rk-gate-prefix').value = (c.gate_prefix || '').trim() || RISK_DEFAULTS.gate_prefix;
    $('#rk-gate-link').value = (c.gate_link || '').trim() || RISK_DEFAULTS.gate_link;
    $('#rk-gate-noagain').value = (c.gate_noagain || '').trim() || RISK_DEFAULTS.gate_noagain;
    $('#rk-body').value = (typeof c.body === 'string' && c.body.trim()) ? c.body : RISK_DEFAULTS.body;
  }
  function submitRisk(silent) {
    var body = $('#rk-body').value.trim();
    var ov = loadOverrides();
    if (!ov.info) ov.info = {};
    ov.info.risk = {
      enabled: $('#rk-enabled').checked,
      auto: $('#rk-auto').checked,
      entry: $('#rk-entry').value.trim() || RISK_DEFAULTS.entry,
      title: $('#rk-title').value.trim() || RISK_DEFAULTS.title,
      gate_prefix: $('#rk-gate-prefix').value.trim() || RISK_DEFAULTS.gate_prefix,
      gate_link: $('#rk-gate-link').value.trim() || RISK_DEFAULTS.gate_link,
      gate_noagain: $('#rk-gate-noagain').value.trim() || RISK_DEFAULTS.gate_noagain,
      body: body || RISK_DEFAULTS.body
    };
    saveOverrides(ov);
    refresh();
    if (!silent) toast($('#rk-enabled').checked ? '风险声明已保存' : '已保存，入口已关闭');
  }
  function resetRisk() {
    var ov = loadOverrides();
    if (ov.info && ov.info.risk) delete ov.info.risk;
    saveOverrides(ov);
    refresh();
    renderRiskForm();
    toast('已恢复默认文案');
  }
  function previewRisk() {
    submitRisk(true);
    flushOverrides().then(function () {
      window.open('/?risk=1', '_blank', 'noopener,noreferrer');
      toast('已保存，正在新标签页预览');
    });
  }

  // ---------- 导出 ----------
  function exportDataJs() {
    var data = mergedData();
    var outJs = '/* 统一可编辑数据(后台导出) */\nwindow.NAV_DATA = ' + JSON.stringify(data) + ';\n';
    download('data.js', outJs, 'text/javascript');
    toast('已导出 data.js');
  }
  function exportJson() {
    download('nav_data.json', JSON.stringify(mergedData(), null, 2), 'application/json');
    toast('已导出 JSON');
  }
  function publish() {
    if (!REMOTE_OK) {
      toast('没连上后台服务，只能导出文件');
      exportDataJs();
      openPublishModal('offline');
      return;
    }
    var btn = $('#btn-publish');
    if (btn) { btn.disabled = true; btn.textContent = '发布中…'; }
    flushOverrides().then(function (savedOk) {
      if (!savedOk) {
        if (btn) { btn.disabled = false; btn.textContent = '🚀 一键发布'; }
        openPublishModal('fail', { msg: '发布前保存最新改动失败，请检查本地后台服务' });
        return;
      }
      return fetch('/api/publish', { method: 'POST' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (btn) { btn.disabled = false; btn.textContent = '🚀 一键发布'; }
          if (d && d.ok) {
            if (d.clearedOverrides) {
              BASE = mergedData();
              memOverrides = {};
              try { localStorage.removeItem(OVERRIDE_KEY); } catch (e) {}
              renderAll();
            }
            openPublishModal('ok', d);
          } else {
            openPublishModal('fail', d);
          }
        });
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = '🚀 一键发布'; }
      openPublishModal('fail', { msg: String(e) });
    });
  }
  // 立即更新资讯：抓取 → 有变化就自动发布上线
  function refreshNews() {
    var btn = $('#btn-refresh-news');
    var st = $('#news-status');
    if (!REMOTE_OK) {
      toast('没连上后台服务，抓不了资讯');
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '抓取中…'; }
    if (st) st.textContent = '正在访问链捕手，通常几秒钟…';
    fetch('/api/news/refresh', { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (btn) { btn.disabled = false; btn.textContent = '⟳ 立即更新资讯'; }
        if (d && d.busy) {
          toast('上一轮还没跑完，稍等再看');
        } else if (d && d.ok && d.changed) {
          toast('资讯已更新并上线，约 1 分钟后生效');
        } else if (d && d.ok && d.changed === false) {
          toast('抓到的最新资讯和现在一样，没有变化');
        } else {
          if (st) st.textContent = '更新失败：' + String((d && d.error) || '未知原因');
          toast('更新失败，原因见按钮右边');
        }
        renderNewsStat();
      })
      .catch(function (e) {
        if (btn) { btn.disabled = false; btn.textContent = '⟳ 立即更新资讯'; }
        toast('更新失败：' + String(e));
      });
  }
  function openPublishModal(kind, d) {
    var m = $('#publish-modal');
    if (!m) return;
    var title = m.querySelector('.tp-modal-header h3');
    var msgBox = m.querySelector('#publish-modal-msg') || m.querySelector('.tp-modal-body');
    if (kind === 'ok') {
      var pushed = !!(d && d.pushed);
      var deployed = !!(d && d.deployed);
      var noRemote = !!(d && d.pushMsg && d.pushMsg.indexOf('还没接') >= 0);
      var head = (pushed || deployed) ? '✅ 已发布，线上已更新' : (noRemote ? '✅ 已发布（仅本地）' : '⚠️ 本地已写入，但线上同步未完成');
      if (title) title.textContent = head;
      var mainLine = (d && d.noChange)
        ? '数据没有变化，这次没产生新提交（内容本来就是最新的）。'
        : ('改动已写入 <code>data/data.js</code>'
          + (d && d.commit ? '，并提交到本地仓库（<code>' + esc(d.commit) + '</code>）' : '')
          + '。');
      var tail;
      if (pushed && deployed) {
        tail = '已推到 GitHub，也传到 Cloudflare 了。<b style="color:var(--admin-text)">约 1 分钟后刷新线上就能看到，不用再做别的。</b>';
      } else if (deployed && !pushed) {
        tail = '已传到 Cloudflare，线上约 1 分钟后更新（GitHub 那步没成：' + esc((d && d.pushMsg) || '') + '）';
      } else if (pushed && !deployed) {
        tail = '已推到 GitHub，但传到 Cloudflare 没成功：' + esc((d && d.deployMsg) || '');
      } else if (noRemote) {
        tail = '这次只改了本地，<b style="color:var(--admin-text)">没有上传到线上</b>——因为还没把这个文件夹接到 GitHub 仓库。';
      } else {
        tail = '本地已经生效，但上传到线上没成功：' + esc((d && (d.deployMsg || d.pushMsg || d.msg)) || '未知原因');
      }
      var cleaned = (d && d.deployCleaned) || 0;
      var leftNum = (d && d.deployHistoryLeft) || 0;
      var cleanLine = '';
      if (cleaned > 0) {
        cleanLine = '<p style="margin:10px 0 0;color:var(--admin-sub);font-size:13px">'
          + '顺手清掉了 ' + cleaned + ' 条旧部署记录（Cloudflare 只保留最近 ' + leftNum + ' 条，最新那条永远不动）。</p>';
      } else if (leftNum > 0) {
        cleanLine = '<p style="margin:10px 0 0;color:var(--admin-sub);font-size:13px">'
          + 'Cloudflare 部署历史现有 ' + leftNum + ' 条，没到上限，不用清。</p>';
      }
      if (msgBox) msgBox.innerHTML =
        '<p style="margin:0 0 10px">' + mainLine + '</p>'
        + '<p style="margin:0;color:var(--admin-sub);line-height:1.7">' + tail + '</p>'
        + cleanLine;
    } else if (kind === 'fail') {
      if (title) title.textContent = '⚠️ 发布没成功';
      if (msgBox) msgBox.innerHTML =
        '<p style="margin:0 0 10px">发布过程出现错误，请检查下方原因。</p>'
        + '<p style="margin:0;color:var(--admin-sub);line-height:1.7">原因：' + esc((d && d.error) || (d && d.msg) || '未知') + '</p>';
    } else {
      if (title) title.textContent = '已导出文件';
      if (msgBox) msgBox.innerHTML =
        '<p style="margin:0">当前没有连上本地后台服务，已改为下载 <code>data.js</code>。</p>'
        + '<p style="margin:8px 0 0;color:var(--admin-sub)">双击「启动后台.command」后重试，就能真正发布。</p>';
    }
    m.style.display = 'flex';
  }
  function closePublishModal() {
    var m = $('.publish-modal');
    if (m) m.style.display = 'none';
  }
  function resetAll() {
    if (!confirm('确认清空所有改动?将恢复到 data.js 里的初始状态,此操作不可撤销!')) return;
    try { localStorage.removeItem(OVERRIDE_KEY); } catch (e) {}
    memOverrides = {};
    if (REMOTE_OK) {
      fetch('/api/overrides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }).catch(function () {});
    }
    refresh(); rebuildIndex(); rebuildSectionIndex();
    renderDashboard(); renderSections(); renderDapps(); renderBanners(); renderSectionFilter(); renderHotGroups();
    resetForm();
    toast('已恢复初始状态');
  }
  function importOverrides(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        // 支持两种格式:①完整 NAV_DATA 快照 → 转成覆盖层 ②覆盖层本身
        var ov;
        if (data.dapps && Array.isArray(data.dapps)) {
          // 完整快照:把 dapps 数组转成 id→patch 映射
          ov = loadOverrides();
          var dm = {};
          data.dapps.forEach(function (d) { dm[String(d.id)] = d; });
          ov.dapps = dm;
          if (Array.isArray(data.sections)) ov.sections = data.sections;
          if (Array.isArray(data.banners)) ov.banners = data.banners;
          if (Array.isArray(data.news)) ov.news = data.news;
          if (Array.isArray(data.home_sections)) ov.home_sections = data.home_sections;
          if (data.info) ov.info = data.info;
        } else {
          ov = data;
        }
        saveOverrides(ov);
        refresh(); rebuildIndex(); rebuildSectionIndex();
        renderDashboard(); renderSections(); renderDapps(); renderBanners(); renderSectionFilter(); renderHotGroups();
        toast('已导入');
      } catch (err) {
        toast('导入失败: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  // ---------- 图片：拖入 / 粘贴 / 点按钮上传(所有 .img-drop 通用) ----------
  function buildImgUploadUI(input) {
    if (!input || input.dataset.uploadReady === '1') return;
    input.dataset.uploadReady = '1';

    var row = document.createElement('div');
    row.className = 'img-field-row';
    input.parentNode.insertBefore(row, input);
    row.appendChild(input);

    var pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'btn btn-ghost img-pick';
    pick.innerHTML = '<i class="ri-upload-2-line"></i>上传图片';
    row.appendChild(pick);

    var file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.className = 'img-file';
    row.appendChild(file);

    pick.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      if (file.files && file.files[0]) readImageFile(file.files[0], input);
      file.value = '';
    });
    // 直接粘贴截图
    input.addEventListener('paste', function (e) {
      var files = (e.clipboardData && e.clipboardData.files) || [];
      for (var i = 0; i < files.length; i++) {
        if (/^image\//.test(files[i].type)) {
          e.preventDefault();
          readImageFile(files[i], input);
          return;
        }
      }
    });
  }

  function bindImageDrop() {
    $$('.img-drop').forEach(function (input) {
      buildImgUploadUI(input);
      var target = input.dataset.dropTarget ? $('#' + input.dataset.dropTarget) : input;
      (target || input).addEventListener('dragover', function (e) {
        e.preventDefault(); this.classList.add('drop-active');
      });
      (target || input).addEventListener('dragleave', function () {
        this.classList.remove('drop-active');
      });
      (target || input).addEventListener('drop', function (e) {
        e.preventDefault(); this.classList.remove('drop-active');
        var file = e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) readImageFile(file, input);
      });
      if (input.type === 'file') {
        input.addEventListener('change', function () {
          if (input.files && input.files[0]) readImageFile(input.files[0], target || input);
        });
      }
    });
  }
  function readImageFile(file, urlInput) {
    if (!/^image\//.test(file.type)) { toast('请拖入图片文件'); return; }
    // 有本地服务就传到硬盘（站点/assets/upload/），没有就退回内嵌 dataURL
    if (REMOTE_OK) {
      toast('上传中…');
      fetch('/api/upload', {
        method: 'POST',
        headers: { 'X-Filename': encodeURIComponent(file.name || 'image.png'), 'Content-Type': 'application/octet-stream' },
        body: file,
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok && d.url) {
            urlInput.value = d.url;
            toast('图片已存到本地：' + d.url);
          } else {
            toast('上传失败：' + ((d && d.error) || '未知'));
          }
        })
        .catch(function (e) { toast('上传失败：' + String(e)); });
      return;
    }
    // 线上静态版没有服务端，传上去也存不住（只会变成一大串内嵌字符串塞进浏览器）
    toast('线上版不能上传图片，请在本地后台（127.0.0.1:8900/admin/）上传');
  }

  // ---------- 事件绑定 ----------
  function bind() {
    // 导航
    $$('.nav-link[data-view]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        switchView(a.dataset.view);
      });
    });
    $('#theme-toggle').addEventListener('click', function () {
      applyTheme(document.documentElement.getAttribute('data-theme') !== 'dark');
    });

    // 板块
    $('#section-list').addEventListener('click', function (e) {
      var eb = e.target.closest('[data-editsec]');
      var db = e.target.closest('[data-delsec]');
      if (eb) { openSectionModal(sectionById[String(eb.dataset.editsec)]); }
      if (db) { deleteSection(db.dataset.delsec); }
    });
    $('#btn-section-add').addEventListener('click', function () { openSectionModal(null); });
    bindHotPage();
    $('#section-form').addEventListener('submit', function (e) { e.preventDefault(); saveSection(); });
    $('#s-cancel').addEventListener('click', closeSectionModal);
    $$('#section-modal [data-close]').forEach(function (b) {
      b.addEventListener('click', closeSectionModal);
    });
    $('#section-modal').addEventListener('click', function (e) { if (e.target === this) closeSectionModal(); });
    bindSectionDrag();

    // 网址
    $('#dapp-search').addEventListener('input', renderDapps);
    $('#dapp-section-filter').addEventListener('change', renderDapps);
    $('#dapp-tbody').addEventListener('click', function (e) {
      var eb = e.target.closest('[data-edit]');
      var db = e.target.closest('[data-del]');
      if (eb) {
        var d = dappById[String(eb.dataset.edit)];
        if (d) { fillForm(d); switchView('add'); }
      }
      if (db) deleteDapp(db.dataset.del);
    });
    // 置顶名次输入：填 1~10 置顶到该位置（原位置顺延），清空则取消置顶
    $('#dapp-tbody').addEventListener('change', function (e) {
      var inp = e.target.closest('.top-rank-input');
      if (!inp) return;
      var sid = $('#dapp-section-filter').value;
      if (!sid || sid === 'hot' || sid === 'collect') return;
      var id = String(inp.dataset.top);
      var raw = String(inp.value || '').trim();
      var all = getTopPicks();
      var arr = (all[sid] || []).map(String);
      var at = arr.indexOf(id);
      if (raw === '') {
        if (at >= 0) { arr.splice(at, 1); all[sid] = arr; setTopPicks(all); toast('已取消置顶'); }
        renderDapps();
        return;
      }
      var rank = parseInt(raw, 10);
      if (!isFinite(rank) || rank < 1 || rank > MAX_PICKS) {
        toast('请填 1~' + MAX_PICKS + ' 的数字'); renderDapps(); return;
      }
      // 先移除旧位置，再插到目标名次
      if (at >= 0) arr.splice(at, 1);
      arr.splice(Math.min(rank - 1, arr.length), 0, id);
      // 最多保留前 10
      all[sid] = arr.slice(0, MAX_PICKS);
      setTopPicks(all);
      refresh(); rebuildIndex();
      renderDapps();
      toast('已置顶到 ' + sid + ' 第 ' + rank + ' 位');
    });
    $('#dapp-form').addEventListener('submit', function (e) { e.preventDefault(); submitDapp(); });
    $('#f-reset').addEventListener('click', resetForm);

    // Banner
    $('#banner-form').addEventListener('submit', function (e) { e.preventDefault(); submitBanner(); });
    $('#b-reset').addEventListener('click', resetBannerForm);
    $('#banner-cfg-form').addEventListener('submit', function (e) { e.preventDefault(); submitBannerCfg(); });
    $('#banner-tbody').addEventListener('click', function (e) {
      var eb = e.target.closest('[data-bedit]');
      var db = e.target.closest('[data-bdel]');
      if (eb) {
        var b = (D.banners || []).find(function (x) { return String(x.id) === String(eb.dataset.bedit); });
        if (b) { $('#b-id').value = b.id; $('#b-img').value = b.img || ''; $('#b-url').value = b.url || ''; $('#b-slot').value = b.slot === 'right' ? 'right' : 'left'; }
      }
      var mb = e.target.closest('[data-bmove]');
      if (mb) moveBanner(mb.dataset.bmove, +mb.dataset.dir);
      if (db) deleteBanner(db.dataset.bdel);
    });

    // 页脚
    $('#footer-form').addEventListener('submit', function (e) { e.preventDefault(); submitFooter(); });
    $('#site-form').addEventListener('submit', function (e) { e.preventDefault(); submitSiteInfo(); });
    $('#si-reset').addEventListener('click', resetSiteInfo);
    $('#admin-link-form').addEventListener('submit', function (e) { e.preventDefault(); submitAdminLink(); });
    $('#al-reset').addEventListener('click', resetAdminLink);
    $('#risk-form').addEventListener('submit', function (e) { e.preventDefault(); submitRisk(); });
    $('#rk-preview').addEventListener('click', previewRisk);
    $('#rk-reset').addEventListener('click', resetRisk);

    // 导出
    $('#btn-export-data').addEventListener('click', exportDataJs);
    $('#btn-export-json').addEventListener('click', exportJson);
    $('#btn-publish').addEventListener('click', publish);
    $('#btn-refresh-news').addEventListener('click', refreshNews);
    $('#btn-reset').addEventListener('click', resetAll);
    $('#btn-import').addEventListener('click', function () { $('#file-import').click(); });
    $('#file-import').addEventListener('change', function () {
      if (this.files[0]) { importOverrides(this.files[0]); this.value = ''; }
    });

    // 图片拖拽上传(所有 .img-drop 输入框)
    bindImageDrop();

    // 发布成功弹窗关闭
    $$('#publish-modal [data-close]').forEach(function (b) {
      b.addEventListener('click', closePublishModal);
    });
    $('#publish-modal').addEventListener('click', function (e) {
      if (e.target === this) closePublishModal();
    });

    // 移动端菜单(右上角按钮弹出侧栏)
    bindMobileMenu();
  }

  // 移动端右上角菜单按钮:展开/收起侧栏 + 遮罩
  function bindMobileMenu() {
    var btn = $('#admin-menu-btn');
    var side = $('.admin-side');
    var mask = $('#admin-menu-mask');
    if (!btn || !side) return;
    function close() {
      side.classList.remove('open');
      if (mask) mask.classList.remove('show');
    }
    function open() {
      side.classList.add('open');
      if (!mask) {
        mask = document.createElement('div');
        mask.id = 'admin-menu-mask';
        mask.className = 'admin-menu-mask';
        document.body.appendChild(mask);
      }
      mask.classList.add('show');
    }
    btn.addEventListener('click', function () {
      if (side.classList.contains('open')) close(); else open();
    });
    // 遮罩点击收起(动态创建的遮罩在 open 后再绑定)
    document.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'admin-menu-mask') close();
    });
    // 点击菜单项后自动收起
    $$('.admin-nav .nav-link, .admin-side-foot .nav-link').forEach(function (a) {
      a.addEventListener('click', close);
    });
  }

  // ---------- 置顶管理（每板块前10名） ----------
  var MAX_PICKS = 10;
  function getTopPicks() {
    var ov = loadOverrides();
    return ov.topPicks || {};
  }
  function setTopPicks(tp) {
    var ov = loadOverrides();
    ov.topPicks = tp;
    saveOverrides(ov);
  }

  // ===================================================================
  // 热门页管理（首页 home_sections）
  // 数据存在覆盖层 ov.home_sections；banner(disp=5) 和资讯(disp=1) 块
  // 不在这里改网址（banner 由 Banner 管理管，资讯是自动抓取的）。
  // ===================================================================
  function getHomeSections() {
    var ov = loadOverrides();
    return Array.isArray(ov.home_sections) ? JSON.parse(JSON.stringify(ov.home_sections))
                                           : JSON.parse(JSON.stringify(D.home_sections || []));
  }
  function setHomeSections(list) {
    var ov = loadOverrides();
    ov.home_sections = list;
    saveOverrides(ov);
  }
  function hotGroupLabel(h, i) {
    return h.t || h.title || (h.disp === 7 ? '热门推荐' : h.disp === 5 ? 'Banner' : h.disp === 1 ? '最新资讯' : '分组 ' + (i + 1));
  }
  function renderHotGroups() {
    var box = $('#hot-groups');
    if (!box) return;
    var list = getHomeSections();
    if (!list.length) { box.innerHTML = '<p style="color:var(--admin-sub)">还没有分组，点「新增分组」开始。</p>'; return; }
    var html = '';
    list.forEach(function (h, i) {
      var isBanner = h.disp === 5;
      var isNews = h.disp === 1;
      var dapps = h.dapps || [];
      var tag = isBanner ? '<span class="badge">Banner位</span>' : isNews ? '<span class="badge">资讯(自动抓取)</span>' : '';
      html += '<div class="hot-group" data-gi="' + i + '">' +
        '<div class="hot-group-head">' +
          '<span class="drag-handle" draggable="true" data-hot-drag="' + i + '" title="拖动调整分组顺序"><i class="ri-draggable"></i></span>' +
          '<span class="hot-group-no">' + (i + 1) + '</span>' +
          '<input type="text" class="hot-title" data-gi="' + i + '" value="' + esc(h.t || h.title || '') + '" placeholder="分组标题" ' + (isNews || isBanner ? 'disabled' : '') + '/>' +
          '<input type="text" class="hot-desc" data-gi="' + i + '" value="' + esc(h.c || h.content || '') + '" placeholder="分组简介（可留空）" ' + (isNews || isBanner ? 'disabled' : '') + '/>' +
          tag +
          '<span class="hot-group-ops">' +
            '<button type="button" class="icon-btn" data-hot-move="up" data-gi="' + i + '" title="上移分组"' + (i === 0 ? ' disabled' : '') + '><i class="ri-arrow-up-line"></i></button>' +
            '<button type="button" class="icon-btn" data-hot-move="down" data-gi="' + i + '" title="下移分组"' + (i === list.length - 1 ? ' disabled' : '') + '><i class="ri-arrow-down-line"></i></button>' +
            '<button type="button" class="icon-btn danger" data-hot-delgroup="' + i + '" title="删除分组"><i class="ri-delete-bin-line"></i></button>' +
          '</span>' +
        '</div>';
      if (!isBanner && !isNews) {
        html += '<div class="hot-items">';
        dapps.forEach(function (d, j) {
          var nm = d.title || (dappById[String(d.id || d.hid)] || {}).title || String(d.id || d.hid);
          html += '<div class="hot-item" data-gi="' + i + '" data-dj="' + j + '">' +
            '<span class="hot-item-no">' + (j + 1) + '</span>' +
            '<span class="hot-item-name">' + esc(nm) + '</span>' +
            '<span class="hot-item-ops">' +
              '<button type="button" data-item-move="up" title="上移"' + (j === 0 ? ' disabled' : '') + '><i class="ri-arrow-up-line"></i></button>' +
              '<button type="button" data-item-move="down" title="下移"' + (j === dapps.length - 1 ? ' disabled' : '') + '><i class="ri-arrow-down-line"></i></button>' +
              '<button type="button" data-item-move="del" title="移除"><i class="ri-close-line"></i></button>' +
            '</span></div>';
        });
        html += '<button type="button" class="btn hot-add-item" data-hot-additem="' + i + '"><i class="ri-add-line"></i>添加网址</button></div>';
      }
      html += '</div>';
    });
    box.innerHTML = html;
    bindHotDrag();
  }
  function bindHotDrag() {
    var handles = $$('[data-hot-drag]');
    var dragIdx = null;
    handles.forEach(function (h) {
      h.addEventListener('dragstart', function () { dragIdx = Number(h.dataset.hotDrag); });
    });
    $$('.hot-group').forEach(function (g) {
      g.addEventListener('dragover', function (e) { e.preventDefault(); });
      g.addEventListener('drop', function (e) {
        e.preventDefault();
        if (dragIdx == null) return;
        var to = Number(g.dataset.gi);
        if (to === dragIdx) return;
        var list = getHomeSections();
        var moved = list.splice(dragIdx, 1)[0];
        list.splice(to, 0, moved);
        setHomeSections(list);
        refresh();
        renderHotGroups();
        dragIdx = null;
        toast('分组顺序已调整');
      });
    });
  }
  function openHotPickModal(gi) {
    var list = getHomeSections();
    var h = list[gi];
    if (!h) return;
    var exist = (h.dapps || []).map(function (x) { return String(x.id || x.hid); });
    var cands = (D.dapps || []).filter(function (d) { return exist.indexOf(String(d.id)) < 0; });
    var old = $('.hot-pick-modal');
    if (old) old.remove();
    var m = document.createElement('div');
    m.className = 'tp-modal-mask hot-pick-modal';
    m.innerHTML = '<div class="tp-modal"><button class="tp-modal-close"><i class="ri-close-line"></i></button>' +
      '<div class="tp-modal-header"><h3>添加网址 · ' + esc(hotGroupLabel(h, gi)) + '</h3></div>' +
      '<div class="tp-modal-body"><input type="text" class="top-cand-search" placeholder="搜索网址名称..." />' +
      '<div class="top-cand-list">' + cands.map(function (d) {
        return '<div class="top-cand" data-cand="' + esc(d.id) + '"><span>' + esc(d.title) + '</span><button type="button">添加</button></div>';
      }).join('') + '</div></div></div>';
    document.body.appendChild(m);
    m.querySelector('.tp-modal-close').addEventListener('click', function () { m.remove(); });
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    var si = m.querySelector('.top-cand-search');
    si.addEventListener('input', function () {
      var q = si.value.trim().toLowerCase();
      $$('.top-cand', m).forEach(function (row) { row.style.display = row.textContent.toLowerCase().indexOf(q) >= 0 ? '' : 'none'; });
    });
    $$('.top-cand button', m).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.closest('.top-cand').dataset.cand;
        var d = dappById[String(id)];
        var cur = getHomeSections();
        cur[gi].dapps = cur[gi].dapps || [];
        cur[gi].dapps.push(d ? JSON.parse(JSON.stringify(d)) : { id: id, title: id, url: '' });
        setHomeSections(cur);
        m.remove();
        renderHotGroups();
        toast('已添加网址');
      });
    });
  }
  function bindHotPage() {
    var addG = $('#hot-add-group');
    if (addG) addG.addEventListener('click', function () {
      var list = getHomeSections();
      list.push({ t: '新分组', c: '', dt: 0, disp: 2, dapps: [] });
      setHomeSections(list);
      renderHotGroups();
      toast('已新增分组，改标题后记得发布');
    });
    var reset = $('#hot-reset');
    if (reset) reset.addEventListener('click', function () {
      if (!confirm('恢复热门页到初始状态？你在这一页做的改动会被清掉。')) return;
      var ov = loadOverrides();
      delete ov.home_sections;
      saveOverrides(ov);
      refresh(); rebuildIndex();
      renderHotGroups();
      toast('已恢复默认');
    });
    var box = $('#hot-groups');
    if (!box) return;
    // 标题/简介改动
    box.addEventListener('change', function (e) {
      var inp = e.target.closest('.hot-title, .hot-desc');
      if (!inp) return;
      var gi = Number(inp.dataset.gi);
      var list = getHomeSections();
      var h = list[gi];
      if (!h) return;
      if (inp.classList.contains('hot-title')) { if ('t' in h) h.t = inp.value; else h.title = inp.value; }
      else { if ('c' in h) h.c = inp.value; else h.content = inp.value; }
      setHomeSections(list);
      toast('已保存');
    });
    // 各类按钮
    box.addEventListener('click', function (e) {
      var list = getHomeSections();
      var g = e.target.closest('[data-gi]');
      var b;
      // 删除分组
      b = e.target.closest('[data-hot-delgroup]');
      if (b) {
        var dgi = Number(b.dataset.hotDelgroup != null ? b.dataset.hotDelgroup : b.getAttribute('data-hot-delgroup'));
        if (!isFinite(dgi) || !list[dgi]) return;
        if (!confirm('删除分组「' + hotGroupLabel(list[dgi], dgi) + '」？')) return;
        list.splice(dgi, 1); setHomeSections(list); refresh(); renderHotGroups(); toast('已删除分组'); return;
      }
      // 上移/下移分组
      b = e.target.closest('[data-hot-move]');
      if (b) {
        var gi = Number(b.dataset.gi), op = b.dataset.hotMove;
        if (op === 'up' && gi > 0) { var t = list[gi - 1]; list[gi - 1] = list[gi]; list[gi] = t; }
        else if (op === 'down' && gi < list.length - 1) { var t2 = list[gi + 1]; list[gi + 1] = list[gi]; list[gi] = t2; }
        setHomeSections(list); refresh(); renderHotGroups(); return;
      }
      // 添加网址
      b = e.target.closest('[data-hot-additem]');
      if (b) { openHotPickModal(Number(b.dataset.hotAdditem)); return; }
      // 分组内网址上移/下移/删除
      b = e.target.closest('[data-item-move]');
      if (b) {
        var item = b.closest('.hot-item');
        var igi = Number(item.dataset.gi), dj = Number(item.dataset.dj), op2 = b.dataset.itemMove;
        var arr = list[igi].dapps || [];
        if (op2 === 'del') arr.splice(dj, 1);
        else if (op2 === 'up' && dj > 0) { var x = arr[dj - 1]; arr[dj - 1] = arr[dj]; arr[dj] = x; }
        else if (op2 === 'down' && dj < arr.length - 1) { var y = arr[dj + 1]; arr[dj + 1] = arr[dj]; arr[dj] = y; }
        list[igi].dapps = arr;
        setHomeSections(list); refresh(); renderHotGroups(); return;
      }
    });
  }

  // ---------- 初始化 ----------
  function renderAll() {
    refresh(); rebuildIndex(); rebuildSectionIndex();
    renderDashboard();
    renderSections();
    renderSectionFilter();
    renderHotGroups();
    renderDapps();
    renderBanners();
    renderFooterForm();
    renderAdminForm();
    renderSiteForm();
    renderRiskForm();
    renderBannerCfg();
    resetForm();
  }

  // 线上静态版(没有 node 服务)时,顶部挂一条醒目的提醒,避免改完以为存上了
  function showOfflineBanner() {
    var c = document.querySelector('.admin-content');
    if (!c || document.getElementById('offline-banner')) return;
    var d = document.createElement('div');
    d.id = 'offline-banner';
    d.className = 'offline-banner';
    d.innerHTML = '<i class="ri-cloud-off-line"></i><span>你现在打开的是<b>线上静态版</b>：这里的改动只存在当前浏览器里，不会同步到网站。要改内容请在<b>本地后台</b>（127.0.0.1:8900/admin/）改完点「一键发布」，它会自己上传到线上，约 1 分钟后这里就能看到。</span>';
    c.insertBefore(d, c.firstChild);
    var tip = document.querySelector('.header-tip');
    if (tip) tip.textContent = '线上只读版 · 请在本地后台修改';
  }

  function init() {
    initTheme();
    bind();
    switchView('dashboard');
    // 先从后台服务拉取已保存的改动，再渲染，避免闪一下旧数据
    fetchOverrides().then(function (ok) {
      renderAll();
      if (ok) setSaveState('已连上本地后台');
      else { setSaveState('未连上后台服务（改动只存在浏览器）'); showOfflineBanner(); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();