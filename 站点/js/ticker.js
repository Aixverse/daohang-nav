/**
 * 首页右侧行情横向轮播
 *
 * 数据源（按优先级自动降级，均无需 API 密钥、均支持跨域）：
 *   1. Binance   https://api.binance.com/api/v3/ticker/24hr
 *   2. OKX       https://www.okx.com/api/v5/market/tickers
 *   3. CoinGecko https://api.coingecko.com/api/v3/simple/price
 *
 * 策略：
 *   - 30 秒轮询；页面切到后台暂停，回来立刻刷一次
 *   - 刷新时只改数字、不重建 DOM，避免滚动动画每 30 秒跳回开头
 *   - localStorage 缓存 5 分钟，首屏直接出数
 *   - 三个源全挂时保留上次数据（半透明），不会开天窗
 */
(function () {
  'use strict';

  var COINS = [
    { base: 'BTC',  sym: 'BTCUSDT',  okx: 'BTC-USDT',  cg: 'bitcoin' },
    { base: 'ETH',  sym: 'ETHUSDT',  okx: 'ETH-USDT',  cg: 'ethereum' },
    { base: 'BNB',  sym: 'BNBUSDT',  okx: 'BNB-USDT',  cg: 'binancecoin' },
    { base: 'SOL',  sym: 'SOLUSDT',  okx: 'SOL-USDT',  cg: 'solana' },
    { base: 'XRP',  sym: 'XRPUSDT',  okx: 'XRP-USDT',  cg: 'ripple' },
    { base: 'DOGE', sym: 'DOGEUSDT', okx: 'DOGE-USDT', cg: 'dogecoin' },
    { base: 'ADA',  sym: 'ADAUSDT',  okx: 'ADA-USDT',  cg: 'cardano' },
    { base: 'AVAX', sym: 'AVAXUSDT', okx: 'AVAX-USDT', cg: 'avalanche-2' },
    { base: 'LINK', sym: 'LINKUSDT', okx: 'LINK-USDT', cg: 'chainlink' },
    { base: 'TON',  sym: 'TONUSDT',  okx: 'TON-USDT',  cg: 'the-open-network' },
    { base: 'TRX',  sym: 'TRXUSDT',  okx: 'TRX-USDT',  cg: 'tron' },
    { base: 'DOT',  sym: 'DOTUSDT',  okx: 'DOT-USDT',  cg: 'polkadot' },
    { base: 'LTC',  sym: 'LTCUSDT',  okx: 'LTC-USDT',  cg: 'litecoin' },
    { base: 'SUI',  sym: 'SUIUSDT',  okx: 'SUI-USDT',  cg: 'sui' }
  ];

  var POLL_MS = 30000;
  var CACHE_KEY = 'nav_ticker_v2';
  var FETCH_TIMEOUT = 8000;

  var root = null;
  var timer = null;
  var lastData = null;

  /* ---------- 数值格式化 ---------- */

  function fmtPrice(n) {
    if (!isFinite(n) || n <= 0) return '--';
    var dec = n >= 1 ? 2 : n >= 0.01 ? 4 : 6;
    return n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function fmtPct(n) {
    if (!isFinite(n)) return '--';
    return (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  /* ---------- 带超时的 fetch ---------- */

  function jget(url) {
    return new Promise(function (resolve, reject) {
      var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var t = setTimeout(function () {
        if (ctl) ctl.abort();
        reject(new Error('timeout'));
      }, FETCH_TIMEOUT);

      fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (j) { clearTimeout(t); resolve(j); })
        .catch(function (e) { clearTimeout(t); reject(e); });
    });
  }

  /* ---------- 三个数据源 ---------- */

  function fromBinance() {
    var syms = COINS.map(function (c) { return c.sym; });
    var url = 'https://api.binance.com/api/v3/ticker/24hr?symbols=' +
      encodeURIComponent(JSON.stringify(syms));
    return jget(url).then(function (arr) {
      var map = {};
      (arr || []).forEach(function (x) { if (x && x.symbol) map[x.symbol] = x; });
      return COINS.map(function (c) {
        var x = map[c.sym];
        if (!x) return null;
        return { base: c.base, price: parseFloat(x.lastPrice), pct: parseFloat(x.priceChangePercent) };
      }).filter(Boolean);
    });
  }

  function fromOkx() {
    return jget('https://www.okx.com/api/v5/market/tickers?instType=SPOT').then(function (j) {
      var map = {};
      ((j && j.data) || []).forEach(function (x) { map[x.instId] = x; });
      return COINS.map(function (c) {
        var x = map[c.okx];
        if (!x) return null;
        var last = parseFloat(x.last);
        var open = parseFloat(x.open24h);
        var pct = open > 0 ? ((last - open) / open) * 100 : 0;
        return { base: c.base, price: last, pct: pct };
      }).filter(Boolean);
    });
  }

  function fromGecko() {
    var ids = COINS.map(function (c) { return c.cg; }).join(',');
    var url = 'https://api.coingecko.com/api/v3/simple/price?ids=' + ids +
      '&vs_currencies=usd&include_24hr_change=true';
    return jget(url).then(function (j) {
      return COINS.map(function (c) {
        var x = j && j[c.cg];
        if (!x || typeof x.usd !== 'number') return null;
        return { base: c.base, price: x.usd, pct: x.usd_24h_change || 0 };
      }).filter(Boolean);
    });
  }

  /* ---------- 缓存 ---------- */

  function saveCache(data) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d: data }));
    } catch (e) { /* 隐私模式忽略 */ }
  }

  function readCache() {
    try {
      var o = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (o && o.d && Date.now() - o.t <= 5 * 60 * 1000) return o.d;
    } catch (e) { /* 忽略 */ }
    return null;
  }

  /* ---------- 渲染 ---------- */

  function rowHtml(d) {
    return '<div class="ticker-row" data-base="' + d.base + '">' +
      '<span class="t-row-name">' + d.base + '</span>' +
      '<span class="t-row-price">--</span>' +
      '<span class="t-row-chg">--</span>' +
    '</div>';
  }

  function render(data, stale) {
    if (!root) return;

    if (!data || !data.length) {
      if (!root.querySelector('.ticker-track')) {
        root.innerHTML = '<div class="ticker-empty">行情加载中…</div>';
      }
      return;
    }

    var rows = root.querySelectorAll('.ticker-row');
    var needRebuild = !root.querySelector('.ticker-track') || rows.length !== data.length * 2;

    if (needRebuild) {
      // 拆成上下两行：上半 vs 下半；每行内容复制两份，配合 translateX(±50%) 无缝循环
      var half = Math.ceil(data.length / 2);
      var top = data.slice(0, half).map(rowHtml).join('');
      var bottom = data.slice(half).map(rowHtml).join('') || top;

      root.innerHTML =
        '<div class="ticker-track ticker-track-a">' + top + top + '</div>' +
        '<div class="ticker-track ticker-track-b">' + bottom + bottom + '</div>';
    }

    var index = {};
    data.forEach(function (d) { index[d.base] = d; });

    Array.prototype.forEach.call(root.querySelectorAll('.ticker-row'), function (row) {
      var d = index[row.dataset.base];
      if (!d) return;
      row.querySelector('.t-row-price').textContent = '$' + fmtPrice(d.price);
      var chg = row.querySelector('.t-row-chg');
      chg.textContent = fmtPct(d.pct);
      chg.className = 't-row-chg ' + (d.pct >= 0 ? 'up' : 'down');
      row.style.opacity = stale ? '.55' : '';
    });
  }

  /* ---------- 主循环 ---------- */

  function load() {
    fromBinance()
      .catch(function () { return fromOkx(); })
      .catch(function () { return fromGecko(); })
      .then(function (data) {
        if (!data || !data.length) throw new Error('empty');
        lastData = data;
        saveCache(data);
        render(data, false);
      })
      .catch(function () {
        if (lastData) { render(lastData, true); return; }
        var c = readCache();
        if (c) { lastData = c; render(c, true); return; }
        if (root && !root.querySelector('.ticker-track')) {
          root.innerHTML = '<div class="ticker-empty">行情暂时拿不到，稍后自动重试</div>';
        }
      });
  }

  function startTimer() {
    if (timer) return;
    timer = setInterval(load, POLL_MS);
  }

  function stopTimer() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  }

  function init() {
    root = document.getElementById('ticker-bar');
    if (!root) return;

    var c = readCache();
    if (c) { lastData = c; render(c, true); }

    load();
    startTimer();

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopTimer();
      } else {
        load();
        startTimer();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
