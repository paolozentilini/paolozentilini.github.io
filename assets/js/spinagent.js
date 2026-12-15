// The agent of my master's thesis, at work on a spin glass. Plain canvas.
//
// Twelve spins on a random graph with fourteen bonds, each coupling J = ±1 with
// equal odds, as in the thesis. Energy E = −Σ J s_i s_j. Solid bonds (J = +1)
// want aligned spins, dashed ones (J = −1) opposite spins; a bond that does not
// get what it wants is red and shakes.
//
// Each step the agent reads the graph the way a graph neural network does, by
// passing messages along the bonds (two rounds, the moving dots), scores every
// spin it may still turn (the arcs), moves to the best one and turns it. Each
// spin turns at most once, and the episode ends at the minimum energy, traced
// in the panel on the right. Bonds still red at the end are frustrated: no
// arrangement satisfies them all.
//
// The scores are not a trained network's guesses but the exact action values
// Q*(s, a) the network is trained to approximate, computed by dynamic
// programming over the 2¹² ways of turning spins (reward −(E − E_min) per
// step, a bonus on reaching the minimum, discount 0.95). Click for a new graph.
// Respects "reduce motion" and pauses off screen.
(function () {
  var root = document.querySelector("[data-spinagent]");
  if (!root) return;
  var canvas = root.querySelector("canvas"), ctx = canvas.getContext("2d");
  var out = root.querySelector("[data-readout]");
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  var N = 12, M = 14, GAMMA = 0.95, BONUS = 10, R = 10.5, TAU = 2 * Math.PI;
  var DUR = { read1: 0.42, read2: 0.42, score: 0.6, move: 0.45, flip: 0.5, rest: 0.3, settle: 2.6, fade: 0.6, done: Infinity };
  var NEXT = { read1: "read2", read2: "score", score: "move", move: "flip", flip: "rest" };
  var W = 0, H = 0, dpr = 1, colors = {}, G = null;
  var ep = null, clock = 0, phase = "read1", phaseT = 0, alpha = 1;

  function rnd(n) { return (Math.random() * n) | 0; }
  function ease(x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
  function num(n) { return n < 0 ? "−" + (-n) : String(n); }

  // ---- geometry: the graph on the left, the energy panel on the right ------------
  function geometry() {
    var panel = W >= 480 ? 92 : 60;
    G = { gx0: R + 14, gx1: W - panel - 22 - R, gy0: R + 13, gy1: H - R - 13,
          px0: W - panel + 4, px1: W - 6, py0: 24, py1: H - 28 };
    G.aspect = Math.max(0.6, (G.gx1 - G.gx0) / (G.gy1 - G.gy0));
  }
  function xy(i) { var p = ep.pos[i]; return [G.gx0 + p[0] * (G.gx1 - G.gx0), G.gy0 + p[1] * (G.gy1 - G.gy0)]; }

  // ---- a random instance, its minimum, and the optimal plan ----------------------
  var S = 1 << N, ORDER = [];
  (function () {
    for (var m = 0; m < S; m++) ORDER.push(m);
    var pc = function (x) { var c = 0; while (x) { c += x & 1; x >>= 1; } return c; };
    ORDER.sort(function (x, y) { return pc(y) - pc(x); });
  })();

  function makeEpisode() {
    var m, i, k;
    for (var tries = 0; tries < 400; tries++) {
      var edges = [], has = {}, perm = [];
      for (i = 0; i < N; i++) perm.push(i);
      for (i = N - 1; i > 0; i--) { var j = rnd(i + 1), t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
      var add = function (a, b) {
        var key = a < b ? a + "-" + b : b + "-" + a;
        if (a === b || has[key]) return; has[key] = 1;
        edges.push({ a: a, b: b, J: Math.random() < 0.5 ? 1 : -1 });
      };
      for (i = 1; i < N; i++) add(perm[i], perm[rnd(i)]);        // a spanning tree keeps it connected
      while (edges.length < M) add(rnd(N), rnd(N));
      var s0 = [];
      for (i = 0; i < N; i++) s0.push(Math.random() < 0.5 ? 1 : -1);

      // energy of every turn mask (bit i set = spin i turned from s0)
      var E = new Int16Array(S), emin = 1e9;
      for (m = 0; m < S; m++) {
        var e = 0;
        for (var q = 0; q < M; q++) {
          var ed = edges[q];
          var sa = (m >> ed.a) & 1 ? -s0[ed.a] : s0[ed.a], sb = (m >> ed.b) & 1 ? -s0[ed.b] : s0[ed.b];
          e -= ed.J * sa * sb;
        }
        E[m] = e; if (e < emin) emin = e;
      }
      if (E[0] === emin) continue;

      // exact action values by dynamic programming over masks, supersets first
      var V = new Float32Array(S);
      var Q = function (mask, k) {
        var nm = mask | (1 << k);
        return E[nm] === emin ? BONUS : -(E[nm] - emin) + GAMMA * V[nm];
      };
      for (var oi = 0; oi < S; oi++) {
        m = ORDER[oi];
        if (E[m] === emin) { V[m] = 0; continue; }
        var best = -1e9;
        for (k = 0; k < N; k++) if (!((m >> k) & 1)) best = Math.max(best, Q(m, k));
        V[m] = best === -1e9 ? -100 : best;
      }
      // the agent acts greedily on Q*
      var plan = [], mask = 0;
      while (E[mask] !== emin && plan.length < N) {
        var qs = [], bk = -1, bq = -1e9;
        for (k = 0; k < N; k++) {
          if ((mask >> k) & 1) { qs.push(null); continue; }
          var qv = Q(mask, k); qs.push(qv);
          if (qv > bq) { bq = qv; bk = k; }
        }
        plan.push({ k: bk, q: qs, eAfter: E[mask | (1 << bk)] });
        mask |= 1 << bk;
      }
      if (plan.length < 3 || plan.length > 6) continue;
      var path = [E[0]].concat(plan.map(function (p) { return p.eAfter; }));
      return { edges: edges, s: s0.slice(), angle: s0.map(function (v) { return v > 0 ? 0 : Math.PI; }),
               used: s0.map(function () { return false; }), emin: emin, plan: plan, path: path, step: 0,
               pos: layout(edges, G.aspect), energy: E[0], wiggle: 1, cur: null };
    }
  }

  // ---- layout: force-directed (Fruchterman–Reingold), best of ten by legibility ---
  function forces(edges, A) {
    var p = [], i, j, it, k = 0.85 * Math.sqrt(A / N), T = 0.25 * A;
    for (i = 0; i < N; i++) p.push([Math.random() * A, Math.random()]);
    for (it = 0; it < 300; it++) {
      var d = p.map(function () { return [0, 0]; });
      for (i = 0; i < N; i++) for (j = i + 1; j < N; j++) {
        var dx = p[i][0] - p[j][0], dy = p[i][1] - p[j][1], r = Math.max(1e-3, Math.hypot(dx, dy)), f = k * k / r;
        d[i][0] += dx / r * f; d[i][1] += dy / r * f; d[j][0] -= dx / r * f; d[j][1] -= dy / r * f;
      }
      edges.forEach(function (e) {
        var dx = p[e.a][0] - p[e.b][0], dy = p[e.a][1] - p[e.b][1], r = Math.max(1e-3, Math.hypot(dx, dy)), f = r * r / k;
        d[e.a][0] -= dx / r * f; d[e.a][1] -= dy / r * f; d[e.b][0] += dx / r * f; d[e.b][1] += dy / r * f;
      });
      for (i = 0; i < N; i++) {
        d[i][0] -= (p[i][0] - A / 2) * 0.5; d[i][1] -= (p[i][1] - 0.5) * 0.5;      // gentle gravity
        var L = Math.max(1e-6, Math.hypot(d[i][0], d[i][1])), s = Math.min(L, T);
        p[i][0] = Math.min(A, Math.max(0, p[i][0] + d[i][0] / L * s));
        p[i][1] = Math.min(1, Math.max(0, p[i][1] + d[i][1] / L * s));
      }
      T *= 0.985;
    }
    var xs = p.map(function (q) { return q[0]; }), ys = p.map(function (q) { return q[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    return p.map(function (q) { return [(q[0] - x0) / Math.max(1e-6, x1 - x0), (q[1] - y0) / Math.max(1e-6, y1 - y0)]; });
  }
  function orient(p, q, r) { return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); }
  function segDist(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1);
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function badness(u, edges, A) {          // crossings, spins too close to a bond or to each other
    var P = u.map(function (q) { return [q[0] * A, q[1]]; }), bad = 0, i, j;
    for (i = 0; i < M; i++) for (j = i + 1; j < M; j++) {
      var e = edges[i], f = edges[j];
      if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
      if (orient(P[e.a], P[e.b], P[f.a]) * orient(P[e.a], P[e.b], P[f.b]) < 0 &&
          orient(P[f.a], P[f.b], P[e.a]) * orient(P[f.a], P[f.b], P[e.b]) < 0) bad += 3;
    }
    for (i = 0; i < N; i++) {
      edges.forEach(function (e) { if (e.a !== i && e.b !== i && segDist(P[i], P[e.a], P[e.b]) < 0.1) bad += 5; });
      for (j = i + 1; j < N; j++) if (Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) < 0.17) bad += 4;
    }
    return bad;
  }
  function layout(edges, A) {
    var best = null, bestBad = 1e9;
    for (var t = 0; t < 10 && bestBad > 0; t++) {
      var u = forces(edges, A), b = badness(u, edges, A);
      if (b < bestBad) { bestBad = b; best = u; }
    }
    return best;
  }

  // ---- drawing --------------------------------------------------------------------
  function readColors() {
    var cs = getComputedStyle(document.documentElement), v = function (n, f) { return cs.getPropertyValue(n).trim() || f; };
    colors = { fg: v("--fg", "#17202c"), bg: v("--bg", "#f3f6f9"), faint: v("--faint", "#8792a0"),
               tint: v("--tint", "#e7edf3"), accent: v("--accent", "#b8475f"), accent2: v("--accent-2", "#2a6a93") };
  }
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    geometry();
  }

  function drawBond(e, t) {
    var A = xy(e.a), B = xy(e.b), happy = e.J * ep.s[e.a] * ep.s[e.b] > 0;
    var dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, len = L - 2 * R;
    var x0 = A[0] + ux * R, y0 = A[1] + uy * R;
    ctx.setLineDash(e.J < 0 ? [4, 3.5] : []);
    ctx.beginPath();
    if (happy || len < 4) {
      ctx.moveTo(x0, y0); ctx.lineTo(x0 + ux * len, y0 + uy * len);
      ctx.strokeStyle = colors.faint; ctx.lineWidth = 1.3;
    } else {
      var amp = 2.4 * ep.wiggle, n = Math.max(8, Math.round(len / 3));
      for (var k = 0; k <= n; k++) {
        var u = k / n, off = amp * Math.sin(u * len / 5 + t * 9) * Math.sin(Math.PI * u);
        var x = x0 + ux * len * u - uy * off, y = y0 + uy * len * u + ux * off;
        if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.strokeStyle = colors.accent; ctx.lineWidth = 2;
    }
    ctx.stroke(); ctx.setLineDash([]);
  }

  function drawSpin(i, glow, active) {
    var P = xy(i), a = ep.angle[i];
    ctx.beginPath(); ctx.arc(P[0], P[1], R, 0, TAU);
    ctx.fillStyle = ep.used[i] ? colors.tint : colors.bg; ctx.fill();
    ctx.strokeStyle = active ? colors.accent2 : ep.used[i] ? colors.faint : colors.fg;
    ctx.lineWidth = active ? 2 : 1.2; ctx.stroke();
    if (glow > 0.01) {                               // messages arriving
      ctx.globalAlpha = alpha * glow * 0.8;
      ctx.beginPath(); ctx.arc(P[0], P[1], R + 2.2, 0, TAU);
      ctx.strokeStyle = colors.accent2; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.globalAlpha = alpha;
    }
    // the spin, a compass needle: up (0) or down (π)
    var c = Math.cos(a), s = Math.sin(a), len = R - 3.5;
    var tx = P[0] + s * len, ty = P[1] - c * len;
    ctx.strokeStyle = colors.fg; ctx.lineWidth = 1.6; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(P[0] - s * len, P[1] + c * len); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tx, ty);
    ctx.lineTo(tx - s * 4.2 + c * 3, ty + c * 4.2 + s * 3);
    ctx.lineTo(tx - s * 4.2 - c * 3, ty + c * 4.2 - s * 3);
    ctx.closePath(); ctx.fillStyle = colors.fg; ctx.fill();
  }

  function drawCursor(x, y, rot, a, rad) {          // the agent's hand: a ring with four ticks
    if (a <= 0.01) return;
    ctx.globalAlpha = alpha * a;
    ctx.strokeStyle = colors.accent2; ctx.lineWidth = 1.6; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.stroke();
    for (var q = 0; q < 4; q++) {
      var an = rot + q * Math.PI / 2, c = Math.cos(an), s = Math.sin(an);
      ctx.beginPath(); ctx.moveTo(x + c * (rad + 2), y + s * (rad + 2)); ctx.lineTo(x + c * (rad + 6), y + s * (rad + 6)); ctx.stroke();
    }
    ctx.globalAlpha = alpha;
  }

  function drawEnergy(prog) {
    var path = ep.path, n = path.length - 1, top = Math.max.apply(null, path), bot = ep.emin;
    var X = function (i) { return G.px0 + 6 + (G.px1 - G.px0 - 10) * i / n; };
    var Y = function (e) { return G.py0 + (top - e) / Math.max(1, top - bot) * (G.py1 - G.py0); };
    ctx.font = "11px 'Schibsted Grotesk', system-ui, sans-serif"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = colors.faint;
    ctx.fillText("energy", G.px0, G.py0 - 11);
    ctx.fillText("minimum", G.px0, Y(bot) + 17);
    ctx.setLineDash([3, 3]); ctx.strokeStyle = colors.faint; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(G.px0, Y(bot)); ctx.lineTo(G.px1, Y(bot)); ctx.stroke(); ctx.setLineDash([]);
    var whole = Math.floor(prog), part = prog - whole, i, hx = X(0), hy = Y(path[0]);
    ctx.strokeStyle = colors.fg; ctx.lineWidth = 1.5; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(hx, hy);
    for (i = 1; i <= whole && i <= n; i++) { hx = X(i); hy = Y(path[i]); ctx.lineTo(hx, hy); }
    if (whole < n && part > 0) {
      hx = X(whole) + (X(whole + 1) - X(whole)) * part; hy = Y(path[whole]) + (Y(path[whole + 1]) - Y(path[whole])) * part;
      ctx.lineTo(hx, hy);
    }
    ctx.stroke();
    ctx.fillStyle = colors.fg;
    for (i = 0; i <= whole && i <= n; i++) { ctx.beginPath(); ctx.arc(X(i), Y(path[i]), 2.2, 0, TAU); ctx.fill(); }
    ctx.fillStyle = colors.accent2;
    ctx.beginPath(); ctx.arc(hx, hy, 3.6, 0, TAU); ctx.fill();
  }

  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!ep) return;
    ctx.globalAlpha = alpha;
    ep.edges.forEach(function (e) { drawBond(e, t); });

    var st = ep.plan[ep.step], u = phaseT / DUR[phase], i;
    // message passing: a dot along every bond, both ways, per round
    if (st && (phase === "read1" || phase === "read2")) {
      var v = ease(u);
      ctx.fillStyle = colors.accent2;
      ep.edges.forEach(function (e) {
        var A = xy(e.a), B = xy(e.b);
        for (var dir = 0; dir < 2; dir++) {
          var F = dir ? B : A, T = dir ? A : B, x = F[0] + (T[0] - F[0]) * v, y = F[1] + (T[1] - F[1]) * v;
          var a = alpha * Math.sin(Math.PI * v);
          ctx.globalAlpha = a * 0.18; ctx.beginPath(); ctx.arc(x, y, 5.5, 0, TAU); ctx.fill();
          ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, TAU); ctx.fill();
        }
      });
      ctx.globalAlpha = alpha;
    }
    var glow = 0;
    if (phase === "read1") glow = ease((u - 0.65) / 0.35);
    else if (phase === "read2") glow = Math.max(1 - ease(u / 0.35), ease((u - 0.65) / 0.35));
    else if (phase === "score") glow = 1 - ease(u / 0.4);

    // scores: an arc around every spin that may still turn, longest for the best
    if (st && (phase === "score" || phase === "move")) {
      var qs = st.q.filter(function (q) { return q !== null; });
      var lo = Math.min.apply(null, qs), hi = Math.max.apply(null, qs);
      var grow = phase === "score" ? ease(u / 0.7) : 1, fade = phase === "move" ? 1 - ease(u) : 1;
      for (i = 0; i < N; i++) {
        if (st.q[i] === null) continue;
        var qn = hi > lo ? 0.1 + 0.9 * (st.q[i] - lo) / (hi - lo) : 1, P = xy(i), best = i === st.k;
        ctx.beginPath(); ctx.arc(P[0], P[1], R + 4.5, -Math.PI / 2, -Math.PI / 2 + TAU * qn * grow);
        ctx.strokeStyle = colors.accent2; ctx.globalAlpha = alpha * fade * (best ? 1 : 0.45);
        ctx.lineWidth = best ? 2.6 : 1.8; ctx.lineCap = "butt"; ctx.stroke();
      }
      ctx.globalAlpha = alpha;
    }
    for (i = 0; i < N; i++) drawSpin(i, ep.used[i] ? 0 : glow, st && phase === "flip" && i === st.k);

    // the agent's hand: locks on to the first spin, then glides from spin to spin
    var rad = R + 6, cx = null, cy = null, rot = 0, ca = 1;
    if (st && phase === "move") {
      var to = xy(st.k), m = ease(u);
      if (st.from === null) { cx = to[0]; cy = to[1]; rad += 18 * (1 - m); ca = m; rot = -Math.PI / 2 * (1 - m); }
      else { var fr = xy(st.from); cx = fr[0] + (to[0] - fr[0]) * m; cy = fr[1] + (to[1] - fr[1]) * m; }
    } else if (ep.cur !== null) {
      var C = xy(ep.cur); cx = C[0]; cy = C[1];
      if (st && phase === "flip") rot = Math.PI / 2 * ease(u);
      else if (phase === "settle") ca = 1 - ease(phaseT / 0.6);
      else if (phase === "fade" || phase === "done") ca = 0;
      else if (phase !== "rest") ca = 0.6;
    }
    if (cx !== null) drawCursor(cx, cy, rot, ca, rad);

    var prog = phase === "flip" ? ep.step + ease(u) : phase === "rest" ? ep.step + 1 : ep.step;
    drawEnergy(Math.min(prog, ep.path.length - 1));
    ctx.globalAlpha = 1;
  }

  function say() {
    if (!out || !ep) return;
    out.textContent = ep.step >= ep.plan.length
      ? "Minimum energy reached in " + ep.plan.length + " flips."
      : "Flip " + (ep.step + 1) + ". Energy " + num(ep.energy) + ", minimum " + num(ep.emin) + ".";
  }

  // ---- the loop ---------------------------------------------------------------------
  function advance(dt) {
    phaseT += dt;
    var st = ep.plan[ep.step];
    if (phase === "flip") {
      var f = ease(phaseT / DUR.flip);
      ep.angle[st.k] = st.a0 + Math.PI * f;
      if (f >= 0.5 && !st.done) { st.done = true; ep.s[st.k] = -ep.s[st.k]; ep.used[st.k] = true; ep.energy = st.eAfter; say(); }
    }
    if (phase === "settle") ep.wiggle = Math.max(0, 1 - phaseT / 1.2);
    if (phase === "fade") alpha = Math.max(0, 1 - phaseT / DUR.fade);
    if (phaseT < DUR[phase]) return;
    phaseT = 0;
    if (phase === "move") ep.cur = st.k;
    if (phase === "flip") ep.angle[st.k] = ep.s[st.k] > 0 ? 0 : Math.PI;
    if (phase === "rest") { ep.step++; phase = ep.step < ep.plan.length ? "read1" : "settle"; say(); }
    else if (phase === "settle") phase = "fade";
    else if (phase === "fade") newEpisode();
    else {
      phase = NEXT[phase];
      if (phase === "move") st.from = ep.cur;
      if (phase === "flip") st.a0 = ep.angle[st.k];
    }
  }
  function newEpisode() {
    ep = makeEpisode(); alpha = 1; phase = "read1"; phaseT = 0;
    if (reduce) finishInstantly();
    say();
  }
  function finishInstantly() {                         // reduced motion: show the solved graph
    ep.plan.forEach(function (st) { ep.s[st.k] = -ep.s[st.k]; ep.used[st.k] = true; ep.angle[st.k] = ep.s[st.k] > 0 ? 0 : Math.PI; });
    ep.step = ep.plan.length; ep.energy = ep.emin; ep.wiggle = 0; phase = "done";
  }

  var running = false, raf = 0, last = 0;
  function frame(now) {
    raf = 0;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
    clock += dt; advance(dt); draw(clock);
    if (running) raf = requestAnimationFrame(frame);
  }
  function setRunning(on) {
    if (on && !running && !reduce) { running = true; last = 0; raf = requestAnimationFrame(frame); }
    if (!on && running) { running = false; cancelAnimationFrame(raf); }
  }
  canvas.addEventListener("click", function () { newEpisode(); draw(clock); });

  readColors(); resize(); newEpisode(); draw(0);
  new ResizeObserver(function () { resize(); draw(clock); }).observe(canvas);
  new IntersectionObserver(function (es) { setRunning(es[0].isIntersecting && !document.hidden); }).observe(canvas);
  document.addEventListener("visibilitychange", function () { setRunning(!document.hidden); });
  new MutationObserver(function () { readColors(); draw(clock); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
})();
