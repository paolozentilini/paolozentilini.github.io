// Four glaciers of Lombardy, 2003 → 2012, from my bachelor's thesis. Plain canvas.
//
// Each outline is the output of the polygon-morphing algorithm I wrote for the
// thesis: it starts from the glacier mapped in the 2003 regional inventory and
// ends on the one mapped in 2012; the shapes in between are the algorithm's
// interpolation, not observations. The outlines were traced from the thesis
// animations and calibrated in metres on both axes (the original plots were
// not drawn at equal aspect), and the browser interpolates between frames.
//
// Rose: ice lost since 2003. Blue: ground the glacier gained. Dashed: the
// 2003 margin. Respects "reduce motion" (shows 2012) and pauses off screen.
(function () {
  var root = document.querySelector("[data-glaciers]");
  if (!root) return;
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var marker = root.querySelector("[data-timeline-marker]");
  var HOLD0 = 1.2, MORPH = 5.5, HOLD1 = 2.6, FADE = 0.8, CYCLE = HOLD0 + MORPH + HOLD1 + FADE;

  function start(data) {
    var panels = Array.prototype.map.call(root.querySelectorAll("canvas[data-i]"), function (cv) {
      var g = data[+cv.getAttribute("data-i")];
      return { cv: cv, ctx: cv.getContext("2d"), g: g, W: 0, H: 0, dpr: 1 };
    });
    var colors = {};
    function readColors() {
      var cs = getComputedStyle(document.documentElement), v = function (n, f) { return cs.getPropertyValue(n).trim() || f; };
      colors = { fg: v("--fg", "#17202c"), faint: v("--faint", "#8792a0"), muted: v("--muted", "#566272"),
                 ice: v("--ice", "#dbe7f1"), lost: v("--lost", "#efc9d2"), gain: v("--gain", "#2a6a93") };
    }
    function resize() {
      panels.forEach(function (p) {
        p.dpr = Math.min(devicePixelRatio || 1, 2);
        p.W = p.cv.clientWidth; p.H = p.cv.clientHeight;
        p.cv.width = Math.round(p.W * p.dpr); p.cv.height = Math.round(p.H * p.dpr);
      });
    }

    function shapeAt(g, s) {                 // s in [0, 1]: 0 = 2003, 1 = 2012
      var F = g.frames, u = s * (F.length - 1), i = Math.min(F.length - 2, Math.floor(u)), w = u - i;
      var a = F[i], b = F[i + 1], out = new Array(a.length);
      for (var k = 0; k < a.length; k++) out[k] = [a[k][0] + (b[k][0] - a[k][0]) * w, a[k][1] + (b[k][1] - a[k][1]) * w];
      return out;
    }
    function trace(ctx, pts, T) {
      ctx.moveTo(T.x(pts[0][0]), T.y(pts[0][1]));
      for (var k = 1; k < pts.length; k++) ctx.lineTo(T.x(pts[k][0]), T.y(pts[k][1]));
      ctx.closePath();
    }
    function niceBar(ext) {
      var opts = [10, 20, 50, 100, 200, 250, 500, 1000], best = opts[0];
      for (var i = 0; i < opts.length; i++) if (opts[i] <= ext * 0.32) best = opts[i];
      return best;
    }

    function drawPanel(p, s, fade) {
      var ctx = p.ctx, g = p.g;
      ctx.setTransform(p.dpr, 0, 0, p.dpr, 0, 0);
      ctx.clearRect(0, 0, p.W, p.H);
      var pad = 14, ex = g.extent[0], ey = g.extent[1];
      var k = Math.min((p.W - 2 * pad) / ex, (p.H - 2 * pad - 18) / ey);
      var ox = (p.W - ex * k) / 2, oy = (p.H - 18 - ey * k) / 2 + ey * k;
      var T = { x: function (x) { return ox + x * k; }, y: function (y) { return oy - y * k; } };
      var first = g.frames[0], cur = shapeAt(g, s);

      ctx.globalAlpha = fade;
      // ice lost since 2003
      ctx.beginPath(); trace(ctx, first, T); ctx.fillStyle = colors.lost; ctx.fill();
      // the glacier now
      ctx.beginPath(); trace(ctx, cur, T); ctx.fillStyle = colors.ice; ctx.fill();
      // ground gained: the current glacier outside the 2003 margin
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, p.W, p.H); trace(ctx, first, T); ctx.clip("evenodd");
      ctx.beginPath(); trace(ctx, cur, T); ctx.globalAlpha = 0.55 * fade; ctx.fillStyle = colors.gain; ctx.fill();
      ctx.restore();
      ctx.globalAlpha = fade;
      ctx.beginPath(); trace(ctx, cur, T); ctx.strokeStyle = colors.fg; ctx.lineWidth = 1.1; ctx.lineJoin = "round"; ctx.stroke();
      // 2003 margin
      ctx.setLineDash([3, 3]); ctx.beginPath(); trace(ctx, first, T); ctx.strokeStyle = colors.faint; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // scale bar
      var bar = niceBar(ex), bx = 8, by = p.H - 6;
      ctx.strokeStyle = colors.muted; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(bx, by - 4); ctx.lineTo(bx, by); ctx.lineTo(bx + bar * k, by); ctx.lineTo(bx + bar * k, by - 4); ctx.stroke();
      ctx.fillStyle = colors.muted; ctx.font = "11px " + getComputedStyle(document.body).fontFamily;
      ctx.fillText(bar + " m", bx + bar * k + 6, by);
    }

    function stateAt(t) {                     // time in the loop → (progress, opacity)
      t = t % CYCLE;
      if (t < HOLD0) return [0, 1];
      t -= HOLD0;
      if (t < MORPH) { var x = t / MORPH; return [x * x * (3 - 2 * x), 1]; }
      t -= MORPH;
      if (t < HOLD1) return [1, 1];
      t -= HOLD1;
      var f = t / FADE;                        // fade the 2012 shape out, then restart at 2003
      return f < 0.5 ? [1, 1 - 2 * f] : [0, 2 * f - 1];
    }
    function draw(t) {
      var st = reduce ? [1, 1] : stateAt(t);
      panels.forEach(function (p) { drawPanel(p, st[0], st[1]); });
      if (marker) marker.style.left = (st[0] * 100).toFixed(2) + "%";
    }

    var running = false, raf = 0, t0 = 0, clock = 0, last = 0;
    function frame(now) {
      raf = 0;
      clock += last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
      draw(clock);
      if (running) raf = requestAnimationFrame(frame);
    }
    function setRunning(on) {
      if (on && !running && !reduce) { running = true; last = 0; raf = requestAnimationFrame(frame); }
      if (!on && running) { running = false; cancelAnimationFrame(raf); }
    }
    readColors(); resize(); draw(0);
    new ResizeObserver(function () { resize(); draw(clock); }).observe(root);
    new IntersectionObserver(function (es) { setRunning(es[0].isIntersecting && !document.hidden); }).observe(root);
    document.addEventListener("visibilitychange", function () { setRunning(!document.hidden); });
    new MutationObserver(function () { readColors(); draw(clock); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  if (window.GLACIER_DATA) start(window.GLACIER_DATA);
  else fetch(root.getAttribute("data-src")).then(function (r) { return r.json(); }).then(start);
})();
