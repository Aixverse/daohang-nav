/**
 * 顶部币价行情条
 *
 * 数据源（按优先级自动降级，均无需 API 密钥、均支持跨域）：
 *   1. Binance  https://api.binance.com/api/v3/ticker/24hr
 *   2. OKX      https://www.okx.com/api/v5/market/tickers
 *   3. CoinGecko https://api.coingecko.com/api/v3/simple/price
 *
 * 策略：
 *   - 30 秒轮询；页面切到后台自动暂停，回来立刻刷一次
 *   - localStorage 缓存 5 分钟，首屏直接出数，避免空白
 *   - 三个源全挂时保留上一次数据（标灰），不会开天窗
 */
(function () {
  'use strict';

  var COINS = [
    { base: 'BTC',  sym: 'BTCUSDT',  okx: 'BTC-USDT',  cg: 'bitcoin' },
    { base: 'ETH',  sym: 'ETHUSDT',  okx: 'ETH-USDT',  cg: 'ethereum' },
    { base: 'BNB',  sym: 'BNBUSDT',  okx: 'BNB-USDT',  cg: 'binancecoin' },
    { base: 'SOL',  sym: 'SOLUSDT',  okx: 'SOL-USDT',  cg: 'solana' },
    { base: 'DOGE', sym: 'DOGEUSDT', okx: 'DOGE-USDT', cg: 'dogecoin' },
    { base: 'XRP',  sym: 'XRPUSDT',  okx: 'XRP-USDT',  cg: 'ripple' }
  ];

  var POLL_MS = 30000;
  var CACHE_KEY = 'nav_ticker_v1';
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
      arr.forEach(function (x) { if (x && x.symbol) map[x.symbol] = x; });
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
    } catch (e) { /* 隐私模式下忽略 */ }
  }

  function readCache() {
    try {
      var o = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (o && o.d && Date.now() - o.t <= 5 * 60 * 1000) return o.d;
    } catch (e) { /* 忽略 */ }
    return null;
  }

  /* ---------- 渲染 ---------- */

  function render(data, stale) {
    if (!root) return;
    if (!data || !data.length) {
      root.innerHTML = '<div class="ticker-empty">行情加载中…</div>';
      return;
    }
    root.innerHTML = data.map(function (d) {
      var up = d.pct >= 0;
      return '<div class="ticker-item' + (stale ? ' stale' : '') + '">' +
        '<span class="ticker-name">' + d.base + '</span>' +
        '<span class="ticker-price">$' + fmtPrice(d.price) + '</span>' +
        '<span class="ticker-chg ' + (up ? 'up' : 'down') + '">' + fmtPct(d.pct) + '</span>' +
      '</div>';
    }).join('');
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
        render(null, true);
        if (root) root.innerHTML = '<div class="ticker-empty">行情暂时拿不到，稍后自动重试</div>';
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
