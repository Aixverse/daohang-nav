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

  // ---------- 常量 ----------
  var OVERRIDE_KEY = 'nav_overrides';
  var THEME_KEY = 'web3nav_theme';
  var BASE = window.NAV_DATA || { sections: [], dapps: [], blockchains: [], banners: [], news: [], info: {} };

  var chainMap = {};
  (BASE.blockchains || []).forEach(function (b) { chainMap[String(b.id)] = b; });

  // ---------- 数据层(与前端一致) ----------
  function loadOverrides() {
    try { return JSON.parse(localStorage.getItem(OVERRIDE_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveOverrides(ov) {
    try { localStorage.setItem(OVERRIDE_KEY, JSON.stringify(ov)); } catch (e) { }
  }
  // 合并基线+覆盖 → 完整数据(供后台展示/导出)
  function mergedData() {
    var ov = loadOverrides();
    var out = JSON.parse(JSON.stringify(BASE));
    if (Array.isArray(ov.sections)) out.sections = JSON.parse(JSON.stringify(ov.sections));
    if (ov.dapps) {
      var dm = {};
      out.dapps.forEach(function (d) { dm[d.id] = d; });
      Object.keys(ov.dapps).forEach(function (id) {
        var p = ov.dapps[id];
        if (p === null) delete dm[id];
        else if (dm[id]) Object.assign(dm[id], p);
        else dm[id] = p;
      });
      out.dapps = Object.keys(dm).map(function (k) { return dm[k]; });
    }
    if (Array.isArray(ov.banners)) out.banners = ov.banners;
    if (Array.isArray(ov.news)) out.news = ov.news;
    if (ov.info) out.info = ov.info;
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
    applyTheme(saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  // ---------- 视图切换 ----------
  var VIEW_TITLES = { dashboard: '概览', sections: '板块管理', dapps: '网址管理', add: '添加 / 编辑', banners: 'Banner 管理', publish: '导出发布' };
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
      var isFixed = s.id === 'collect';
      var typeBadge = s.type === 'blockchain'
        ? '<span class="badge chain">区块链</span>'
        : '<span class="badge ai">非区块链</span>';
      var riskBadge = s.risk === 'on' ? '<span class="badge warn">风险on</span>' : '<span class="badge">风险off</span>';
      var subl = (s.sublabels || []).length ? '<div class="t-sub">二级标签:' + (s.sublabels || []).map(esc).join(' / ') + '</div>' : '';
      var drag = isFixed ? '' : '<span class="drag-handle" draggable="true" data-drag="' + esc(s.id) + '" title="拖动排序"><i class="ri-draggable"></i></span>';
      // 计数:普通板块按 dapp.sections 归属计数;「热门」板块内容来自 home_sections(disp=7),单独统计
      var count;
      if (s.id === 'hot') {
        var hotSec = (D.home_sections || []).find(function (x) { return x.disp === 7; });
        count = hotSec ? (hotSec.dapps || []).length : 0;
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
    var list = (D.dapps || []).filter(function (d) {
      if (sec && !(d.sections || []).some(function (x) { return String(x) === String(sec); })) return false;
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
    $('#dapp-tbody').innerHTML = shown.map(function (d, i) {
      var secs = (d.sections || []).slice(0, 3).map(function (id) {
        return '<span class="badge">' + esc(sectionTitle(id)) + '</span>';
      }).join('');
      var chains = chainNames(d).map(function (n) { return '<span class="badge chain">' + esc(n) + '</span>'; }).join('');
      var risk = d.risk === 'on' ? '<span class="badge warn">风险</span>'
        : d.risk === 'off' ? '<span class="badge">无风险</span>'
        : '<span class="badge">跟随板块</span>';
      var icon = d.icon || 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(d.url) + '&sz=64';
      return '<tr>' +
        '<td class="t-idx">' + (i + 1) + '</td>' +
        '<td><img class="t-logo" src="' + esc(icon) + '" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'"/></td>' +
        '<td><div class="t-title">' + esc(d.title) + '</div><div class="t-sub">' + esc((d.desc || '').slice(0, 40)) + '</div></td>' +
        '<td class="t-sub">' + esc(d.url) + '</td>' +
        '<td>' + secs + '</td>' +
        '<td>' + chains + '</td>' +
        '<td>' + risk + '</td>' +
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
    var ov = loadOverrides();
    if (!ov.dapps) ov.dapps = {};
    ov.dapps[String(id)] = null; // null 表示从基线删除
    saveOverrides(ov);
    refresh(); rebuildIndex();
    renderDapps(); renderSections();
    toast('已删除');
  }

  // ---------- Banner ----------
  function renderBanners() {
    var bs = D.banners || [];
    $('#banner-count').textContent = '共 ' + bs.length + ' 张';
    $('#banner-tbody').innerHTML = bs.map(function (b) {
      var slotLabel = b.slot === 'right' ? '右' : '左';
      return '<tr>' +
        '<td><img class="t-logo" style="width:120px;height:50px;object-fit:cover" src="' + esc(b.img) + '" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'"/></td>' +
        '<td class="t-sub">' + esc(b.img) + '</td>' +
        '<td><span class="badge">' + slotLabel + '框</span></td>' +
        '<td class="t-sub">' + (b.url ? '<a href="' + esc(b.url) + '" target="_blank" rel="noopener">' + esc(b.url) + '</a>' : '<span class="badge">不跳转</span>') + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="icon-btn" data-bedit="' + esc(b.id) + '"><i class="ri-edit-line"></i></button>' +
          '<button class="icon-btn danger" data-bdel="' + esc(b.id) + '"><i class="ri-delete-bin-line"></i></button>' +
        '</div></td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="5" class="t-sub">暂无 banner</td></tr>';
  }
  function resetBannerForm() { $('#b-id').value = ''; $('#b-img').value = ''; $('#b-url').value = ''; $('#b-slot').value = 'left'; }
  function submitBanner() {
    var img = $('#b-img').value.trim();
    if (!img) { toast('请填写图片地址'); return; }
    var slot = $('#b-slot').value === 'right' ? 'right' : 'left';
    var ov = loadOverrides();
    var bs = (D.banners || []).slice();
    var id = $('#b-id').value;
    if (id) {
      var idx = bs.findIndex(function (x) { return String(x.id) === String(id); });
      if (idx >= 0) { bs[idx].img = img; bs[idx].url = $('#b-url').value.trim(); bs[idx].slot = slot; }
    } else {
      bs.push({ id: 'b' + Date.now(), img: img, url: $('#b-url').value.trim(), slot: slot });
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
    var ov = loadOverrides();
    if (!ov.info) ov.info = {};
    ov.info.footer = {
      icon: $('#ft-icon').value.trim(),
      text: $('#ft-text').value.trim(),
      url: $('#ft-url').value.trim(),
      title: $('#ft-title').value.trim()
    };
    saveOverrides(ov);
    refresh();
    toast('页脚已保存');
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
    exportDataJs();
    // 弹出发布成功提示
    openPublishModal();
  }
  function openPublishModal() {
    var m = $('.publish-modal');
    if (!m) return;
    m.style.display = 'flex';
  }
  function closePublishModal() {
    var m = $('.publish-modal');
    if (m) m.style.display = 'none';
  }
  function resetAll() {
    if (!confirm('确认清空所有改动?将恢复到抓取快照的初始状态,此操作不可撤销!')) return;
    localStorage.removeItem(OVERRIDE_KEY);
    refresh(); rebuildIndex(); rebuildSectionIndex();
    renderDashboard(); renderSections(); renderDapps(); renderBanners(); renderSectionFilter();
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
          if (data.info) ov.info = data.info;
        } else {
          ov = data;
        }
        saveOverrides(ov);
        refresh(); rebuildIndex(); rebuildSectionIndex();
        renderDashboard(); renderSections(); renderDapps(); renderBanners(); renderSectionFilter();
        toast('已导入');
      } catch (err) {
        toast('导入失败: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  // ---------- 图片拖拽上传 ----------
  function bindImageDrop() {
    $$('.img-drop').forEach(function (input) {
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
    var reader = new FileReader();
    reader.onload = function () {
      var url = reader.result;
      if (urlInput.tagName === 'INPUT' || urlInput.tagName === 'TEXTAREA') urlInput.value = url;
      toast('图片已载入(转为内嵌 dataURL)');
    };
    reader.readAsDataURL(file);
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
    $('#dapp-form').addEventListener('submit', function (e) { e.preventDefault(); submitDapp(); });
    $('#f-reset').addEventListener('click', resetForm);

    // Banner
    $('#banner-form').addEventListener('submit', function (e) { e.preventDefault(); submitBanner(); });
    $('#b-reset').addEventListener('click', resetBannerForm);
    $('#banner-tbody').addEventListener('click', function (e) {
      var eb = e.target.closest('[data-bedit]');
      var db = e.target.closest('[data-bdel]');
      if (eb) {
        var b = (D.banners || []).find(function (x) { return String(x.id) === String(eb.dataset.bedit); });
        if (b) { $('#b-id').value = b.id; $('#b-img').value = b.img || ''; $('#b-url').value = b.url || ''; $('#b-slot').value = b.slot === 'right' ? 'right' : 'left'; }
      }
      if (db) deleteBanner(db.dataset.bdel);
    });

    // 页脚
    $('#footer-form').addEventListener('submit', function (e) { e.preventDefault(); submitFooter(); });

    // 导出
    $('#btn-export-data').addEventListener('click', exportDataJs);
    $('#btn-export-json').addEventListener('click', exportJson);
    $('#btn-publish').addEventListener('click', publish);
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

  // ---------- 初始化 ----------
  function init() {
    initTheme();
    refresh(); rebuildIndex(); rebuildSectionIndex();
    renderDashboard();
    renderSections();
    renderSectionFilter();
    renderDapps();
    renderBanners();
    renderFooterForm();
    resetForm();
    bind();
    switchView('dashboard');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();