/* 호치민 생활노트 — 실시간 환율 자동 갱신 (공용)
   계산기 페이지(calculator.html · vnd-calculator.html · budget-calculator.html)가 함께 씁니다.
   - 1차 API: https://open.er-api.com/v6/latest/USD (exchangerate-api.com 무료 시세)
   - 2차 API: https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json
   - USD→KRW, USD→VND에서 100동→원(소수 둘째 자리)과 1달러→원(정수)을 계산
   - localStorage에 6시간 캐시 · 로딩/오프라인/차단 시 최신 fallback 값(2026-12-22 확인)으로 즉시 계산
   - 사용자가 환율 칸을 직접 고치면(신뢰된 input 이벤트) 그 값은 자동 갱신으로 덮어쓰지 않음
   - 입력 금액은 어디로도 보내지 않습니다. */
(function () {
  "use strict";

  var CACHE_KEY = "hcmc-fx-auto-v1";
  var MANUAL_KEY = "hcmc-fx-manual-v1";
  var TTL_MS = 6 * 60 * 60 * 1000;
  var TIMEOUT_MS = 7000;

  // 2026-12-22 open.er-api.com 확인값: USD/KRW 1333.08, USD/VND 26082.43 → 100동 = 5.11원, 1 USD = 1,333원
  var FALLBACK = { per100: 5.11, usdKrw: 1333, date: "2026-12-22", src: "fallback" };

  var API1 = "https://open.er-api.com/v6/latest/USD";
  var API2 = "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json";

  var RATE_INPUTS = ["ratePer100", "vndRatePer100", "budgetRate"];
  // calculator.html은 입력값을 hcmc-calc-v1에 저장하므로, 직접 고친 환율도 값과 함께 기억한다.
  var PERSISTED = { ratePer100: true, srcUsdKrw: true };

  var FX_KEYS = {
    "badge-date": "badgeDate",
    "date": "date",
    "per100": "per100",
    "per-dong": "perDong",
    "per-won": "perWon",
    "usd-krw": "usdKrw",
    "badge-rate-dong": "badgeRateDong",
    "badge-rate-100": "badgeRate100",
    "badge-rate-100-short": "badgeRate100Short",
    "assumption-rate": "assumptionRate",
    "won-million": "wonMillion",
    "vnd-from-50k-krw": "vndFrom50kKrw",
    "gap-pct": "gapPct"
  };

  var applying = false;
  var manualNow = {};
  var state = null;
  var refreshing = null;

  function round2(n) { return Math.round(n * 100) / 100; }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function comma(n) {
    var s = String(Math.round(n));
    var out = "";
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 === 0) out += ",";
      out += s.charAt(i);
    }
    return out;
  }

  function isoFromParts(y, m, d) { return y + "-" + pad2(m) + "-" + pad2(d); }

  function fromIsoDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
    return m ? m[1] + "-" + m[2] + "-" + m[3] : "";
  }

  function fromUtcString(s) {
    var d = new Date(s);
    if (isNaN(d.getTime())) return "";
    return isoFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  function koDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return "";
    return m[1] + "년 " + parseInt(m[2], 10) + "월 " + parseInt(m[3], 10) + "일";
  }

  function normalize(o) {
    if (!o || !(o.per100 > 0) || !(o.usdKrw > 0)) return null;
    return {
      per100: round2(o.per100),
      usdKrw: Math.round(o.usdKrw),
      date: fromIsoDate(o.date),
      src: String(o.src || "")
    };
  }

  function build(usdKrw, usdVnd, dateIso, src) {
    if (!(usdKrw > 0) || !(usdVnd > 0)) return null;
    return normalize({
      per100: round2(usdKrw / usdVnd * 100),
      usdKrw: Math.round(usdKrw),
      date: dateIso,
      src: src
    });
  }

  /* ---------- 캐시 · 직접 입력 기록 ---------- */
  function loadCache() {
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (c && c.per100 > 0 && c.usdKrw > 0 && c.ts) {
        var n = normalize(c);
        if (n) { n.ts = c.ts; return n; }
      }
    } catch (e) { /* 저장 공간을 못 읽으면 무시하고 fallback */ }
    return null;
  }

  function saveCache(st) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        per100: st.per100, usdKrw: st.usdKrw, date: st.date, src: st.src, ts: Date.now()
      }));
    } catch (e) { /* 저장이 막혀 있으면 현재 화면에만 적용 */ }
  }

  function isFresh(c) {
    if (!c || !c.ts) return false;
    var age = Date.now() - c.ts;
    return age >= 0 && age < TTL_MS;
  }

  function readManualStore() {
    try {
      var m = JSON.parse(localStorage.getItem(MANUAL_KEY) || "{}");
      return (m && typeof m === "object") ? m : {};
    } catch (e) { return {}; }
  }

  function writeManualStore(m) {
    try { localStorage.setItem(MANUAL_KEY, JSON.stringify(m)); } catch (e) {}
  }

  function elNum(el) {
    if (!el) return NaN;
    return parseFloat(String(el.value).replace(/,/g, ""));
  }

  function initManual() {
    var stored = readManualStore();
    for (var id in PERSISTED) {
      if (!Object.prototype.hasOwnProperty.call(PERSISTED, id)) continue;
      var el = document.getElementById(id);
      if (!el) continue;
      var v = elNum(el);
      var sv = parseFloat(stored[id]);
      if (isFinite(v) && v > 0 && isFinite(sv) && Math.abs(v - sv) < 0.005) manualNow[id] = true;
    }
  }

  function onManual(e) {
    if (applying) return;
    if (e && e.isTrusted === false) return;
    var el = this;
    var id = el.id;
    var v = elNum(el);
    if (!(isFinite(v) && v > 0)) return;
    manualNow[id] = true;
    if (PERSISTED[id]) {
      var m = readManualStore();
      m[id] = v;
      writeManualStore(m);
    }
    if (state) applyState(state);
  }

  function bindManual() {
    var ids = RATE_INPUTS.concat(["srcUsdKrw"]);
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (!el || el._hcmcFxBound) continue;
      el.addEventListener("input", onManual);
      el._hcmcFxBound = true;
    }
  }

  /* ---------- API 호출 ---------- */
  function fetchJson(url) {
    return new Promise(function (resolve, reject) {
      if (typeof fetch !== "function") { reject(new Error("fetch unavailable")); return; }
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (ctrl) { try { ctrl.abort(); } catch (e) {} }
        reject(new Error("timeout"));
      }, TIMEOUT_MS);
      fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) {
          if (!r.ok) throw new Error("http " + r.status);
          return r.json();
        })
        .then(function (d) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(d);
        })
        .catch(function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err);
        });
    });
  }

  function fetchPrimary() {
    return fetchJson(API1).then(function (d) {
      if (!d || d.result !== "success" || !d.rates) throw new Error("primary shape");
      var st = build(d.rates.KRW, d.rates.VND, fromUtcString(d.time_last_update_utc), "open.er-api.com");
      if (!st) throw new Error("primary rates");
      return st;
    });
  }

  function fetchSecondary() {
    return fetchJson(API2).then(function (d) {
      if (!d || !d.usd) throw new Error("secondary shape");
      var st = build(d.usd.krw, d.usd.vnd, fromIsoDate(d.date), "currency-api");
      if (!st) throw new Error("secondary rates");
      return st;
    });
  }

  function fetchRate() {
    return fetchPrimary().catch(function () { return fetchSecondary(); });
  }

  function refresh() {
    if (refreshing) return refreshing;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return Promise.resolve(state);
    }
    refreshing = fetchRate().then(function (st) {
      saveCache(st);
      state = st;
      applyState(state);
      return st;
    }).catch(function () {
      return state; // 두 API 모두 실패하면 캐시/fallback 값 유지
    }).then(function (v) {
      refreshing = null;
      return v;
    });
    return refreshing;
  }

  /* ---------- 화면 반영 ---------- */
  function texts(st) {
    var per100 = st.per100;
    var perDong = per100 / 100;
    var perWon = 100 / per100;
    var gap = Math.max(0, (per100 / 5 - 1) * 100);
    var dateKo = koDate(st.date) || koDate(FALLBACK.date);
    var p100 = per100.toFixed(2);
    var pDong = perDong.toFixed(4);
    return {
      per100: p100,
      perDong: pDong,
      perWon: perWon.toFixed(1),
      usdKrw: comma(st.usdKrw),
      date: dateKo,
      badgeDate: "오늘 시장 환율 자동 반영 · " + dateKo + " 기준",
      badgeRateDong: "1동 ≈ " + pDong + "원",
      badgeRate100: "100동 ≈ " + p100 + "원 (1동 ≈ " + pDong + "원)",
      badgeRate100Short: "환율 100동 ≈ " + p100 + "원",
      assumptionRate: "100동 ≈ " + p100 + "원",
      wonMillion: comma(Math.round(1000000 * per100 / 100)) + "원",
      vndFrom50kKrw: comma(Math.round(50000 * 100 / per100)) + "동",
      gapPct: gap.toFixed(1) + "%"
    };
  }

  function applyBadges(t) {
    var nodes = document.querySelectorAll("[data-fx]");
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute("data-fx");
      var prop = FX_KEYS[key];
      if (prop && t[prop] !== undefined) nodes[i].textContent = t[prop];
    }
  }

  function setValue(el, val) {
    if (!el) return false;
    var nv = String(val);
    if (String(el.value) === nv) return false;
    applying = true;
    el.value = nv;
    try {
      var ev;
      if (typeof Event === "function") {
        ev = new Event("input", { bubbles: true });
      } else {
        ev = document.createEvent("Event");
        ev.initEvent("input", true, false);
      }
      el.dispatchEvent(ev);
    } catch (e) { /* 이벤트를 못 쏘면 값만 바뀐 채로 둔다 */ }
    applying = false;
    return true;
  }

  function pageRateInput() {
    for (var i = 0; i < RATE_INPUTS.length; i++) {
      var el = document.getElementById(RATE_INPUTS[i]);
      if (el) return el;
    }
    return null;
  }

  function applyState(st) {
    var t = texts(st);
    applyBadges(t);

    var vEl = pageRateInput();
    var manualVnd = !!(vEl && manualNow[vEl.id]);
    var dateText = t.date;

    var rateNote = document.getElementById("rateNote");
    if (rateNote) {
      rateNote.textContent = manualVnd
        ? "직접 입력한 환율을 적용 중입니다(자동 갱신 시장 환율: 100동 ≈ " + t.per100 + "원, " + dateText + " 기준). 직접 고친 값은 자동 갱신으로 덮어쓰지 않습니다."
        : "오늘 시장 환율 자동 반영 (" + dateText + " 기준) · 1동 ≈ " + t.perDong + "원 (1원 ≈ " + t.perWon + "동). 직접 바꿔 넣으면 아래 계산에 바로 반영됩니다.";
    }

    var vndRateNote = document.getElementById("vndRateNote");
    if (vndRateNote) {
      vndRateNote.textContent = manualVnd
        ? "직접 입력한 환율을 적용 중입니다(자동 갱신 시장 환율: 100동 ≈ " + t.per100 + "원, " + dateText + " 기준 · 1원 ≈ " + t.perWon + "동). 직접 고친 값은 자동 갱신으로 덮어쓰지 않습니다."
        : "오늘 시장 환율 자동 반영 (" + dateText + " 기준) · 100동 ≈ " + t.per100 + "원 (1동 ≈ " + t.perDong + "원 · 1원 ≈ " + t.perWon + "동). 은행·카드·환전소 시세를 넣으면 아래 계산에 바로 반영됩니다.";
    }

    var budgetRateNote = document.getElementById("budgetRateNote");
    if (budgetRateNote) {
      budgetRateNote.textContent = manualVnd
        ? "직접 입력한 환율을 적용 중입니다(자동 갱신 시장 환율: 100동 ≈ " + t.per100 + "원, " + dateText + " 기준). 직접 고친 값은 자동 갱신으로 덮어쓰지 않습니다."
        : "오늘 시장 환율 자동 반영 (" + dateText + " 기준) · 100동 ≈ " + t.per100 + "원 (1동 ≈ " + t.perDong + "원). 은행·카드·환전소 시세를 넣으면 동 환산과 식비·교통비 원화가 바로 바뀝니다.";
    }

    var quickCap = document.getElementById("vndQuickCaption");
    if (quickCap) {
      var usedRate = manualVnd ? (elNum(vEl) > 0 ? elNum(vEl).toFixed(2) : t.per100) : t.per100;
      quickCap.textContent = (manualVnd ? "직접 입력한 환율 기준" : "오늘 시장 환율 자동 반영 (" + dateText + " 기준)") +
        " · 100동 ≈ " + usedRate + "원 · 실제 환전 시세에 따라 조금 달라짐";
    }

    if (vEl && !manualVnd) setValue(vEl, t.per100);

    var usdEl = document.getElementById("srcUsdKrw");
    if (usdEl && !manualNow["srcUsdKrw"]) setValue(usdEl, String(Math.round(st.usdKrw)));
  }

  /* ---------- 시작 ---------- */
  function boot() {
    initManual();
    bindManual();
    var cached = loadCache();
    state = cached || normalize(FALLBACK) || FALLBACK;
    applyState(state);
    if (!isFresh(cached)) refresh();
  }

  try {
    window.HcmcFx = {
      getState: function () { return state; },
      refresh: function () { return refresh(); }
    };
  } catch (e) {}

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
