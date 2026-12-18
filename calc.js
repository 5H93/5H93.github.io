/* 호치민 생활노트 — 계산기
   환율(VND↔KRW) · 여행 경비 · 소싱 원가/마진
   입력값은 브라우저 localStorage에만 저장됩니다. 서버 전송·쿠키 없음. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var nf = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
  var nf4 = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  var won = function (n) { return nf.format(Math.round(n)) + "원"; };
  var dong = function (n) { return nf.format(Math.round(n)) + "동"; };

  var STORE = "hcmc-calc-v1";
  var INPUTS = [
    "ratePer100", "vndIn", "krwIn", "ppl", "days", "roomRate", "rooms",
    "foodDay", "moveDay", "actPpl", "shopTotal", "srcPrice", "srcQty",
    "srcShip", "srcUsdKrw", "srcTariffRate", "srcVat", "srcFee", "srcSell"
  ];

  var srcCur = "VND";
  var syncing = false;

  /* ---------- 값 읽기 ---------- */
  function num(id, fallback) {
    var el = $(id);
    if (!el) return fallback || 0;
    var v = parseFloat(String(el.value).replace(/,/g, ""));
    return isFinite(v) ? v : (fallback || 0);
  }
  function rate() {
    var r = num("ratePer100", 0);
    return r > 0 ? r : 5.15;
  }

  /* ---------- 환율 ---------- */
  function renderRate(source) {
    var r = rate();
    var vnd = num("vndIn", 0);
    var krw = num("krwIn", 0);

    if (!syncing) {
      syncing = true;
      if (source === "krw") {
        vnd = krw * 100 / r;
        $("vndIn").value = Math.round(vnd);
      } else {
        krw = vnd * r / 100;
        $("krwIn").value = Math.round(krw);
      }
      syncing = false;
    }

    $("rateBig").textContent = won(krw);
    $("rateSub").textContent = dong(vnd) + " = " + won(krw);
    $("perDong").textContent = nf4.format(r / 100) + "원";
    $("perThousand").textContent = dong(1000 * 100 / r);
    $("perTenThousand").textContent = dong(10000 * 100 / r);

    var notes = [10000, 20000, 50000, 100000, 200000, 500000];
    var html = "";
    for (var i = 0; i < notes.length; i++) {
      html += "<tr><td>" + dong(notes[i]) + "</td><td class=\"num\">" + won(notes[i] * r / 100) + "</td></tr>";
    }
    $("noteBody").innerHTML = html;
  }

  /* ---------- 여행 경비 ---------- */
  function renderTrip() {
    var r = rate();
    var ppl = Math.max(1, Math.round(num("ppl", 1)));
    var days = Math.max(1, Math.round(num("days", 1)));
    var rooms = Math.max(1, Math.round(num("rooms", 1)));
    var nights = Math.max(0, days - 1);

    var stay = num("roomRate", 0) * rooms * nights;
    var food = num("foodDay", 0) * ppl * days;
    var move = num("moveDay", 0) * ppl * days;
    var act = num("actPpl", 0) * ppl;
    var shop = num("shopTotal", 0);

    var totalVnd = stay + food + move + act + shop;
    var totalKrw = totalVnd * r / 100;
    var perPerson = totalKrw / ppl;
    var perDay = perPerson / days;
    var toKrw = function (v) { return v * r / 100; };

    $("tripTotal").textContent = won(totalKrw);
    $("tripVnd").textContent = dong(totalVnd);
    $("tripPerPerson").textContent = won(perPerson);
    $("tripPerDay").textContent = won(perDay);
    $("tripNights").textContent = nights + "박";

    $("bStay").textContent = won(toKrw(stay));
    $("bFood").textContent = won(toKrw(food));
    $("bMove").textContent = won(toKrw(move));
    $("bAct").textContent = won(toKrw(act));
    $("bShop").textContent = won(toKrw(shop));
    $("bTripTotal").textContent = won(totalKrw);
  }

  /* ---------- 소싱 원가 ---------- */
  function renderSrc() {
    var r = rate();
    var price = num("srcPrice", 0);
    var qty = Math.max(1, Math.round(num("srcQty", 1)));
    var ship = num("srcShip", 0);
    var usdKrw = num("srcUsdKrw", 1343) > 0 ? num("srcUsdKrw", 1343) : 1343;
    var tariffRate = num("srcTariffRate", 0) / 100;
    var vatRate = num("srcVat", 0) / 100;
    var sell = num("srcSell", 0);
    var feeRate = num("srcFee", 0) / 100;

    var unitKrw = srcCur === "VND" ? price * r / 100 : price * usdKrw;
    var goods = unitKrw * qty;
    var cif = goods + ship;
    var tariff = cif * tariffRate;
    var vat = (cif + tariff) * vatRate;
    var landed = cif + tariff + vat;
    var unitLanded = landed / qty;
    var fee = sell * feeRate;
    var unitProfit = sell - fee - unitLanded;
    var margin = sell > 0 ? (unitProfit / sell) * 100 : 0;
    var totalProfit = unitProfit * qty;

    $("unitLanded").textContent = won(unitLanded);
    $("unitLandedSub").textContent = dong(price) + " 사입 · " + qty + "개 기준";

    var p = $("unitProfit");
    p.textContent = won(unitProfit);
    p.className = "v " + (unitProfit > 0 ? "pos" : unitProfit < 0 ? "neg" : "");

    var m = $("marginRate");
    m.textContent = margin.toFixed(1) + "%";
    m.className = "v " + (margin > 0 ? "pos" : margin < 0 ? "neg" : "");

    $("totalInvest").textContent = won(landed);
    $("totalProfit").textContent = won(totalProfit);

    $("bGoods").textContent = won(goods);
    $("bSrcShip").textContent = won(ship);
    $("bTariff").textContent = won(tariff);
    $("bVat").textContent = won(vat);
    $("bLanded").textContent = won(landed);
  }

  function recalcAll() {
    renderRate("vnd");
    renderTrip();
    renderSrc();
  }

  /* ---------- 저장/복원 ---------- */
  function save() {
    try {
      var data = {};
      for (var i = 0; i < INPUTS.length; i++) {
        var el = $(INPUTS[i]);
        if (el) data[INPUTS[i]] = el.value;
      }
      data.srcCur = srcCur;
      localStorage.setItem(STORE, JSON.stringify(data));
    } catch (e) { /* 저장 공간을 못 쓰면 그냥 계산만 합니다 */ }
  }

  function restore() {
    try {
      var raw = localStorage.getItem(STORE);
      if (!raw) return;
      var data = JSON.parse(raw);
      for (var i = 0; i < INPUTS.length; i++) {
        var k = INPUTS[i];
        if (data[k] !== undefined && $(k)) $(k).value = data[k];
      }
      if (data.srcCur === "USD" || data.srcCur === "VND") setCurrency(data.srcCur, false);
    } catch (e) { /* 깨진 값은 무시하고 기본값으로 */ }
  }

  /* ---------- 통화 전환 ---------- */
  function setCurrency(cur, resetValues) {
    srcCur = cur;
    var chips = $("srcCurChips").querySelectorAll(".chip");
    for (var i = 0; i < chips.length; i++) {
      chips[i].setAttribute("aria-pressed", chips[i].getAttribute("data-cur") === cur ? "true" : "false");
    }
    $("srcPriceLabel").textContent = cur === "VND" ? "개당 단가 (VND)" : "개당 단가 (USD)";
    $("usdField").hidden = cur !== "USD";
    if (resetValues) {
      $("srcPrice").value = cur === "VND" ? 120000 : 6.5;
    }
  }

  /* ---------- 탭 ---------- */
  function initTabs() {
    var tabs = document.querySelectorAll(".tab");
    var panels = {
      rate: $("panel-rate"),
      trip: $("panel-trip"),
      src: $("panel-src")
    };
    function select(name, focus) {
      for (var i = 0; i < tabs.length; i++) {
        var on = tabs[i].getAttribute("data-tab") === name;
        tabs[i].setAttribute("aria-selected", on ? "true" : "false");
        tabs[i].tabIndex = on ? 0 : -1;
        if (on && focus) tabs[i].focus();
      }
      for (var k in panels) {
        if (!Object.prototype.hasOwnProperty.call(panels, k)) continue;
        panels[k].hidden = k !== name;
      }
    }
    for (var i = 0; i < tabs.length; i++) {
      (function (btn) {
        btn.addEventListener("click", function () { select(btn.getAttribute("data-tab"), false); });
        btn.addEventListener("keydown", function (e) {
          var pos = Array.prototype.indexOf.call(tabs, btn);
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            var next = e.key === "ArrowRight" ? (pos + 1) % tabs.length : (pos - 1 + tabs.length) % tabs.length;
            select(tabs[next].getAttribute("data-tab"), true);
          }
        });
      })(tabs[i]);
    }
  }

  /* ---------- 프리셋 ---------- */
  var PRESETS = {
    budget: { roomRate: 700000, foodDay: 150000, moveDay: 60000, actPpl: 100000, shopTotal: 300000 },
    normal: { roomRate: 1500000, foodDay: 250000, moveDay: 80000, actPpl: 200000, shopTotal: 800000 },
    easy: { roomRate: 3000000, foodDay: 450000, moveDay: 150000, actPpl: 400000, shopTotal: 2000000 }
  };

  function applyPreset(key) {
    var p = PRESETS[key];
    if (!p) return;
    for (var k in p) {
      if (Object.prototype.hasOwnProperty.call(p, k) && $(k)) $(k).value = p[k];
    }
    var chips = document.querySelectorAll("[data-preset]");
    for (var i = 0; i < chips.length; i++) {
      chips[i].setAttribute("aria-pressed", chips[i].getAttribute("data-preset") === key ? "true" : "false");
    }
    renderTrip();
    save();
  }

  /* ---------- 이벤트 묶기 ---------- */
  function bind() {
    for (var i = 0; i < INPUTS.length; i++) {
      (function (id) {
        var el = $(id);
        if (!el) return;
        el.addEventListener("input", function () {
          if (id === "vndIn") renderRate("vnd");
          else if (id === "krwIn") renderRate("krw");
          else if (id === "ratePer100") recalcAll();
          else if (id.indexOf("src") === 0) renderSrc();
          else renderTrip();
          save();
        });
      })(INPUTS[i]);
    }

    var vndChips = document.querySelectorAll("[data-vnd]");
    for (var j = 0; j < vndChips.length; j++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          $("vndIn").value = btn.getAttribute("data-vnd");
          renderRate("vnd");
          save();
        });
      })(vndChips[j]);
    }

    var presetChips = document.querySelectorAll("[data-preset]");
    for (var m = 0; m < presetChips.length; m++) {
      (function (btn) {
        btn.addEventListener("click", function () { applyPreset(btn.getAttribute("data-preset")); });
      })(presetChips[m]);
    }

    var curChips = $("srcCurChips").querySelectorAll(".chip");
    for (var n = 0; n < curChips.length; n++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          setCurrency(btn.getAttribute("data-cur"), true);
          renderSrc();
          save();
        });
      })(curChips[n]);
    }

    var tariffChips = $("tariffChips").querySelectorAll(".chip");
    for (var t = 0; t < tariffChips.length; t++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          $("srcTariffRate").value = btn.getAttribute("data-rate");
          for (var x = 0; x < tariffChips.length; x++) {
            tariffChips[x].setAttribute("aria-pressed", tariffChips[x] === btn ? "true" : "false");
          }
          renderSrc();
          save();
        });
      })(tariffChips[t]);
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (!$("panel-rate")) return;
    setCurrency("VND", false);
    initTabs();
    restore();
    bind();
    recalcAll();
  });
})();
