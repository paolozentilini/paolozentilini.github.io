// Hedging a sold option when every trade costs money. Plain canvas.
//
// Prices follow geometric Brownian motion, dS = σ S dW, with σ = 20% a year,
// over three months of daily steps. Having sold an at-the-money call at its
// Black–Scholes price, the seller holds shares to offset the risk, and pays a
// fee of 0.4% of the value of every trade.
//   · Grey: re-hedge every day to the Black–Scholes delta Δ = N(d₁).
//   · Blue: trade only when the position leaves a band around Δ, and then only
//     back to its edge. The half-width is the Whalley–Wilmott asymptotic
//     band, (3 κ S Γ² / 2γ)^(1/3), where κ is the fee, Γ the option's gamma
//     and γ the seller's risk aversion.
// The histograms collect the final profit and loss of each strategy over the
// latest 1,500 simulated paths. The pointer sets the risk aversion: a more
// risk-averse seller trades more, pays more in fees and takes less risk.
(function () {
  var root = document.querySelector("[data-hedging]");
  if (!root) return;
  var canvas = root.querySelector("canvas"), ctx = canvas.getContext("2d");
  var out = root.querySelector("[data-readout]");
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  var S0 = 100, K = 100, SIG = 0.2, T = 0.25, N = 63, DT = T / N, FEE = 0.004, KEEP = 1500;
  var gamma = 1, gammaTarget = 1, pointerAt = -1, idle = 0;

  function ncdf(x) {
    var t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804 * Math.exp(-x * x / 2);
    var p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x > 0 ? 1 - p : p;
  }
  function greeks(S, tau) {
    var v = SIG * Math.sqrt(tau), d1 = (Math.log(S / K) + 0.5 * v * v) / v;
    return { delta: ncdf(d1), gamma: Math.exp(-d1 * d1 / 2) / (2.5066282746 * S * v), d1: d1, v: v };
  }
  var C0 = (function () { var g = greeks(S0, T); return S0 * g.delta - K * ncdf(g.d1 - g.v); })();
  function gauss() { var u = 1 - Math.random(), w = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * w); }

  // one path, both strategies; returns the path and the two final P&Ls
  function simulate(g, keepPath) {
    var S = S0, pathS = keepPath ? [S] : null;
    var hD = 0, hB = 0, pnlD = C0, pnlB = C0;
    for (var k = 0; k < N; k++) {
      var gr = greeks(S, T - k * DT);
      var tD = gr.delta - hD; pnlD -= FEE * Math.abs(tD) * S; hD = gr.delta;
      var half = Math.cbrt(1.5 * FEE * S * gr.gamma * gr.gamma / g);
      var lo = gr.delta - half, hi = gr.delta + half, nb = hB < lo ? lo : (hB > hi ? hi : hB);
      pnlB -= FEE * Math.abs(nb - hB) * S; hB = nb;
      var S1 = S * Math.exp(-0.5 * SIG * SIG * DT + SIG * Math.sqrt(DT) * gauss());
      pnlD += hD * (S1 - S); pnlB += hB * (S1 - S);
      S = S1; if (keepPath) pathS.push(S);
    }
    var pay = Math.max(S - K, 0);
    return { path: pathS, d: pnlD - pay, b: pnlB - pay };
  }

  var resD = [], resB = [];
  function refill(g) { resD = []; resB = []; for (var i = 0; i < KEEP; i++) { var r = simulate(g, false); resD.push(r.d); resB.push(r.b); } }

  var colors = {};
  function readColors() {
    var cs = getComputedStyle(document.documentElement), gc = function (n, f) { return cs.getPropertyValue(n).trim() || f; };
    colors = { fg: gc("--fg", "#17202c"), muted: gc("--muted", "#566272"), faint: gc("--faint", "#8792a0"), rule: gc("--rule", "#d8dfe7"),
               accent2: gc("--accent-2", "#2a6a93") };
  }

  var W = 0, H = 0, dpr = 1, paths = [], live = null, liveK = 0;
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    draw();
  }
  function stats(a) { var m = 0, s = 0; for (var i = 0; i < a.length; i++) m += a[i]; m /= a.length; for (i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return { m: m, sd: Math.sqrt(s / a.length) }; }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var narrow = W < 520;
    var pw = narrow ? W : W * 0.54, top = 10, bottom = narrow ? H * 0.5 - 10 : H - 22;
    var yS = function (S) { return bottom - (S - 77) / (125 - 77) * (bottom - top); };
    var xT = function (k) { return k / N * (pw - 8); };
    // strike
    ctx.strokeStyle = colors.rule; ctx.setLineDash([3, 4]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, yS(K)); ctx.lineTo(pw - 8, yS(K)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = colors.faint; ctx.font = "11px " + getComputedStyle(document.body).fontFamily;
    ctx.fillText("strike", 2, yS(K) - 5);
    // finished paths, fading
    for (var p = 0; p < paths.length; p++) {
      ctx.globalAlpha = 0.08 + 0.22 * (p / paths.length);
      ctx.strokeStyle = colors.muted; ctx.lineWidth = 1;
      ctx.beginPath();
      for (var k = 0; k <= N; k++) { var x = xT(k), y = yS(paths[p][k]); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (live) {
      ctx.strokeStyle = colors.accent2; ctx.lineWidth = 1.8; ctx.beginPath();
      for (k = 0; k <= liveK; k++) { x = xT(k); y = yS(live[k]); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke();
    }
    // histograms of final P&L
    if (!resD.length) return;
    var hx0 = narrow ? 0 : W * 0.6, hx1 = W - 4, hTop = narrow ? H * 0.5 + 12 : top, hBot = H - 22;
    var lo = -4.2, hi = 3.4, B = 52, cD = new Float32Array(B), cB = new Float32Array(B);
    resD.forEach(function (v) { var b = Math.floor((v - lo) / (hi - lo) * B); if (b >= 0 && b < B) cD[b]++; });
    resB.forEach(function (v) { var b = Math.floor((v - lo) / (hi - lo) * B); if (b >= 0 && b < B) cB[b]++; });
    var mx = 1; for (var i = 0; i < B; i++) mx = Math.max(mx, cD[i], cB[i]);
    var bx = function (b) { return hx0 + b / B * (hx1 - hx0); }, by = function (c) { return hBot - c / mx * (hBot - hTop - 6); };
    ctx.strokeStyle = colors.rule; ctx.beginPath(); ctx.moveTo(hx0, hBot + 0.5); ctx.lineTo(hx1, hBot + 0.5); ctx.stroke();
    var zx = hx0 + (0 - lo) / (hi - lo) * (hx1 - hx0);
    ctx.beginPath(); ctx.moveTo(zx, hTop); ctx.lineTo(zx, hBot); ctx.stroke();
    ctx.fillStyle = colors.faint;
    ctx.fillText("loss", hx0, H - 6); ctx.fillText("0", zx - 3, H - 6); ctx.fillText("profit", hx1 - 34, H - 6);
    function hist(c, stroke, fill) {
      ctx.beginPath(); ctx.moveTo(bx(0), hBot);
      for (var b = 0; b < B; b++) { ctx.lineTo(bx(b), by(c[b])); ctx.lineTo(bx(b + 1), by(c[b])); }
      ctx.lineTo(bx(B), hBot);
      if (fill) { ctx.globalAlpha = 0.16; ctx.fillStyle = fill; ctx.fill(); ctx.globalAlpha = 1; }
      ctx.strokeStyle = stroke; ctx.lineWidth = 1.4; ctx.stroke();
    }
    hist(cD, colors.faint, null);
    hist(cB, colors.accent2, colors.accent2);
    var sD = stats(resD), sB = stats(resB);
    var f = function (x) { return (x < 0 ? "\u2212" : "") + Math.abs(x).toFixed(2); };
    if (out) out.textContent = "Daily: mean " + f(sD.m) + ", spread " + f(sD.sd) +
      ". Band at risk aversion " + f(gamma) + ": mean " + f(sB.m) + ", spread " + f(sB.sd) + ".";
  }

  var running = false, raf = 0, last = 0, acc = 0, refillTimer = 0;
  function frame(now) {
    raf = 0;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
    if (pointerAt < 0) { idle += dt; gammaTarget = Math.pow(10, 0.9 * Math.sin(idle * 0.18)); }
    var ng = gamma * Math.pow(gammaTarget / gamma, 1 - Math.exp(-dt * 2.5));
    if (Math.abs(Math.log(ng / gamma)) > 0.002) {
      gamma = ng;
      // under the pointer, resample at once; when idle the rolling window catches up by itself
      if (pointerAt >= 0) { clearTimeout(refillTimer); refillTimer = setTimeout(function () { refill(gamma); }, 60); }
    }
    // the drawn path advances a few days per frame; the histograms keep sampling
    acc += dt * 60;
    if (!live) { var r = simulate(gamma, true); live = r.path; liveK = 0; }
    liveK = Math.min(N, liveK + Math.max(1, Math.round(acc / 2))); acc = 0;
    if (liveK >= N) { paths.push(live); if (paths.length > 36) paths.shift(); live = null; }
    for (var i = 0; i < 6; i++) { var s = simulate(gamma, false); resD.push(s.d); resB.push(s.b); }
    while (resD.length > KEEP) { resD.shift(); resB.shift(); }
    draw();
    if (running) raf = requestAnimationFrame(frame);
  }
  function setRunning(on) {
    if (on && !running && !reduce) { running = true; last = 0; raf = requestAnimationFrame(frame); }
    if (!on && running) { running = false; cancelAnimationFrame(raf); }
  }
  canvas.addEventListener("pointermove", function (e) {
    var rc = canvas.getBoundingClientRect();
    pointerAt = Math.min(1, Math.max(0, (e.clientX - rc.left) / rc.width));
    gammaTarget = Math.pow(10, -1.2 + 2.4 * pointerAt);
    if (reduce) { gamma = gammaTarget; refill(gamma); draw(); }
  });
  canvas.addEventListener("pointerleave", function () { pointerAt = -1; });

  readColors();
  refill(gamma);
  for (var i = 0; i < 24; i++) paths.push(simulate(gamma, true).path);
  resize();
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(function (es) { setRunning(es[0].isIntersecting && !document.hidden); }).observe(canvas);
  document.addEventListener("visibilitychange", function () { setRunning(!document.hidden); });
  new MutationObserver(function () { readColors(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
})();
