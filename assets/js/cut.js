// The first paper on the Papers page, as a figure. Plain canvas.
//
// Right: a random circuit of CNOTs and single-qubit gates. The single-qubit gates
// never block a cut, so only the CNOTs matter. Simulated annealing reorders its qubits with
// the cost used in the paper (each CNOT pays for every wire it spans, weighted by
// a Gaussian centred on the register), so the CNOTs gather in two clusters and
// leave a corridor between them. Then the maze: every CNOT is a wall, and
// deterministic agents set off from every row of the left edge, stepping right
// when they can and up (or down) when a wall is in the way. The cut kept is the
// one with the lowest score L1 + L2 + 2·L3 (CNOT balance, cell balance, extra
// length), exactly as in the paper's code. Each vertical step crosses a wire:
// that wire is cut.
//
// Left: which cut wins for random circuits of each size, qubits against CNOTs,
// recomputed for this page with the same method at small sizes (200 circuits per
// cell, lightly smoothed, shown for 4–18 qubits and up to 26 CNOTs): a clean straight cut when CNOTs are few, a staircase
// around one CNOT per qubit, no cut at all beyond (the agent is pushed outside
// the circuit). These are the three regimes of Figure 6. Six circuits, two per
// regime, then six new ones. Click for the next. Respects "reduce motion".
(function () {
  var root = document.querySelector("[data-cut]");
  if (!root) return;
  var canvas = root.querySelector("canvas"), ctx = canvas.getContext("2d");
  var out = root.querySelector("[data-readout]");
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // share of random circuits whose best cut is straight (S) or on the boundary (B);
  // rows are qubits q0..q1, columns CNOTs c0..c1 in steps of dc; one symbol per cell
  var MAP = { q0: 4, q1: 18, c0: 2, c1: 26, dc: 2,
    S: "le72100000000mha5210000000qle7421100000vpf8543211000Ash9655432100Cwlb755543211Dzpe744554322EBsg843455433HDvja53455554JGynd64444554KJCrg84333455KKEtia5323455MLGxkb6422334MMIAoe8422223NNKBria522224",
    B: "17mDPVXYZZZZZ03boBLRVXYZZZ0039kwGNTWXYY00039isAJQUWX000138foxGNRT0000127dmvDJN00000136ckszG000000136cjqx0000000138djo00000000248dh000000001248b0000000001247000000000113400000000001220000000000111" };
  var SLOTS = [
    { nq: 14, nc: 4, kind: 0 }, { nq: 16, nc: 6, kind: 0 },
    { nq: 10, nc: 10, kind: 1 }, { nq: 16, nc: 12, kind: 1 },
    { nq: 5, nc: 14, kind: 2 }, { nq: 8, nc: 20, kind: 2 }
  ];
  var LABELS = ["H", "T", "S", "X", "T", "S", "Z", "H"];
  var NAMES = ["clean cut", "staircase", "no cut"];
  var SA_ITERS = 10000;
  var DUR = { in: 0.5, hold0: 0.45, sort: 1.5, hold1: 0.35, cut: 2.0, part: 0.45, drop: 0.7, hold2: 1.8, out: 0.5 };
  var ORDER = ["in", "hold0", "sort", "hold1", "cut", "part", "drop", "hold2", "out"];
  var FONT = "11px 'Schibsted Grotesk', system-ui, sans-serif";

  function rnd(n) { return (Math.random() * n) | 0; }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = rnd(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function ease(x) { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  var ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  var NQ = MAP.q1 - MAP.q0 + 1, NC = (MAP.c1 - MAP.c0) / MAP.dc + 1;
  function decode(s) { var a = []; for (var i = 0; i < s.length; i++) a.push(ALPHABET.indexOf(s.charAt(i)) / 61); return a; }
  var PS = decode(MAP.S), PB = decode(MAP.B);

  // ---- one circuit: random CNOTs, annealed qubit order, best cut ---------------------
  function anneal(nq, pairs) {
    var W = [0], k;
    for (k = 0; k < nq; k++) W.push(W[k] + 1000 * Math.exp(-0.5 * (k - 0.5 * nq) * (k - 0.5 * nq) / nq));
    var perm = [], pos = [];
    for (k = 0; k < nq; k++) { perm.push(k); pos.push(k); }
    var cost = function () {
      var t = 0;
      for (var j = 0; j < pairs.length; j++) {
        var p = pos[pairs[j][0]], q = pos[pairs[j][1]];
        if (p > q) { var s = p; p = q; q = s; }
        t += W[q + 1] - W[p];
      }
      return t;
    };
    var cur = cost(), bestc = cur, best = perm.slice(), T = 100;
    for (var it = 0; it < SA_ITERS; it++) {
      var r1 = rnd(nq), r2 = rnd(nq), q1 = perm[r1], q2 = perm[r2];
      perm[r1] = q2; perm[r2] = q1; pos[q2] = r1; pos[q1] = r2;
      var nw = cost();
      if ((nw < cur ? 1 : Math.exp((cur - nw) / T)) > Math.random()) cur = nw;
      else { perm[r1] = q1; perm[r2] = q2; pos[q1] = r1; pos[q2] = r2; }
      if (cur < bestc) { bestc = cur; best = perm.slice(); }
      T *= 0.99;
    }
    var res = [];
    for (k = 0; k < nq; k++) res[best[k]] = k;
    return res;
  }

  function walk(wall, rows, cols, r, down) {
    var c = 0, path = [[r, 0]];
    while (c < cols - 1) {
      if (!wall[r][c + 1]) c++;
      else if (down && r < rows - 1 && !wall[r + 1][c]) r++;
      else if (!down && r > 0 && !wall[r - 1][c]) r--;
      else break;
      path.push([r, c]);
    }
    return path;
  }

  function score(wall, rows, cols, path) {
    var r, c, k, above = [], cut = [], first = [];
    for (r = 0; r < rows; r++) { above.push(new Uint8Array(cols)); cut.push(new Uint8Array(cols)); }
    for (c = 0; c < cols; c++) first.push(-1);
    for (k = 0; k < path.length; k++) {
      cut[path[k][0]][path[k][1]] = 1;
      if (first[path[k][1]] < 0) first[path[k][1]] = path[k][0];
    }
    for (c = 0; c < cols; c++) {
      if (first[c] >= 0) for (r = 0; r < first[c]; r++) above[r][c] = 1;
      else if (c > 0) for (r = 0; r < rows; r++) above[r][c] = above[r][c - 1];
    }
    var ca = 0, cb = 0, sa = 0, sb = 0;
    for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) { if (above[r][c]) ca++; else if (!cut[r][c]) cb++; }
    for (c = 0; c < cols; c++) {
      r = 0;
      while (r < rows) {
        if (wall[r][c]) {
          var s = r, inA = 0, inB = 0;
          while (r + 1 < rows && wall[r + 1][c]) r++;
          for (var rr = s; rr <= r; rr++) { if (above[rr][c]) inA = 1; else if (!cut[rr][c]) inB = 1; }
          if (inA && !inB) sa++; else if (inB && !inA) sb++;
        }
        r++;
      }
    }
    var boundary = true;
    for (k = 0; k < path.length; k++) if (path[k][0] !== 0 && path[k][0] !== rows - 1) { boundary = false; break; }
    return { cost: 2 * Math.abs(sa - sb) / (cols - 1) + Math.abs(ca - cb) / ((rows - 1) * cols) + 2 * Math.abs(path.length - cols) / (rows - 2),
             v: path.length - cols, boundary: boundary, path: path };
  }

  function bestCut(nq, pairs, pos) {
    var rows = nq + 1, cols = 2 * pairs.length + 1, wall = [], r, j, best = null;
    for (r = 0; r < rows; r++) wall.push(new Uint8Array(cols));
    for (j = 0; j < pairs.length; j++) {
      var p = pos[pairs[j][0]], q = pos[pairs[j][1]];
      if (p > q) { var s = p; p = q; q = s; }
      for (r = p + 1; r <= q; r++) wall[r][2 * j + 1] = 1;
    }
    for (var down = 0; down < 2; down++)                 // "up" agents first, as in the paper's code
      for (var s0 = 0; s0 < rows; s0++) {
        var o = score(wall, rows, cols, walk(wall, rows, cols, s0, down ? 1 : 0));
        if (o.cost < (best ? best.cost : 100)) best = o;
      }
    return best;
  }

  function makeInstance(slot) {
    var inst = null;
    for (var tries = 0; tries < 80; tries++) {
      var pairs = [];
      for (var j = 0; j < slot.nc; j++) { var a = rnd(slot.nq), b; do b = rnd(slot.nq); while (b === a); pairs.push([a, b]); }
      var pos = anneal(slot.nq, pairs), cut = bestCut(slot.nq, pairs, pos), p = cut.path;
      var kind = cut.boundary ? 2 : cut.v === 0 ? 0 : 1;
      inst = { nq: slot.nq, nc: slot.nc, pairs: pairs, pos: pos, cut: cut, kind: kind };
      var inside = p[0][0] > 0 && p[0][0] < slot.nq && p[p.length - 1][0] > 0 && p[p.length - 1][0] < slot.nq;
      if (kind === slot.kind && (kind === 2 || inside) && (kind !== 1 || (cut.v >= 2 && cut.v <= Math.max(3, Math.round(slot.nq * 0.4))))) break;
    }
    addGates(inst);
    return inst;
  }

  // single-qubit gates: a layer of H first, then a few gates in some of the gaps
  // between CNOTs, as many layers as the drawing has room for; never where the cut
  // crosses a wire
  function addGates(inst) {
    var nq = inst.nq, nc = inst.nc, c = G.c, gap = (c.y1 - c.y0) / (nq + 1), j, k, q;
    var b = clamp(gap * 0.62, 8, 14), rt = clamp(gap * 0.3, 3, 6);
    var room = (c.x1 - c.x0) - nc * (2 * rt + 5) - (nc + 1) * 5;
    var L = clamp(Math.floor(room / (b + 1)), 1, nc + 1), others = [];
    inst.layer = [true];
    for (j = 1; j <= nc; j++) { inst.layer.push(false); others.push(j); }
    shuffle(others).slice(0, L - 1).forEach(function (j) { inst.layer[j] = true; });
    var perm = [], path = inst.cut.path, banned = {};
    for (q = 0; q < nq; q++) perm[inst.pos[q]] = q;
    for (k = 1; k < path.length; k++) if (path[k][1] === path[k - 1][1]) {
      var w = Math.min(path[k][0], path[k - 1][0]);
      if (w < nq) banned[perm[w] + ":" + path[k][1]] = 1;
    }
    inst.gates = [];
    for (j = 0; j <= nc; j++) {
      if (!inst.layer[j]) continue;
      var qs = shuffle(perm.slice()), n = j === 0 ? Math.max(1, Math.round(nq * (0.3 + 0.3 * Math.random()))) : 1 + rnd(Math.max(1, Math.round(nq / 3)));
      for (k = 0; k < qs.length && n > 0; k++) {
        if (banned[qs[k] + ":" + 2 * j]) continue;
        inst.gates.push({ q: qs[k], col: 2 * j, label: j === 0 ? "H" : LABELS[rnd(LABELS.length)] });
        n--;
      }
    }
  }

  // ---- colours, layout, the map image -----------------------------------------------
  var W = 0, H = 0, dpr = 1, colors = {}, G = {}, mapImg = null;
  function readColors() {
    var cs = getComputedStyle(document.documentElement), v = function (n, f) { return cs.getPropertyValue(n).trim() || f; };
    colors = { fg: v("--fg", "#17202c"), bg: v("--bg", "#f3f6f9"), muted: v("--muted", "#566272"), faint: v("--faint", "#8792a0"),
               rule: v("--rule", "#d8dfe7"), tint: v("--tint", "#e7edf3"), accent: v("--accent", "#b8475f"), accent2: v("--accent-2", "#2a6a93") };
    var bg = rgb(colors.bg);
    colors.dark = bg[0] + bg[1] + bg[2] < 300;
    colors.gold = colors.dark ? "#d8b15a" : "#c4922a";
    colors.grey = colors.dark ? "#5d6875" : "#a2aab4";
    buildMap();
  }
  function rgb(h) {
    h = h.replace("#", "");
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function regionColors() { return [rgb(colors.accent2), rgb(colors.gold), rgb(colors.grey)]; }
  function strength() { return colors.dark ? 0.6 : 0.62; }
  function swatch(k) {
    var C = regionColors()[k], bg = rgb(colors.bg), s = strength();
    return "rgb(" + [0, 1, 2].map(function (i) { return Math.round(bg[i] * (1 - s) + C[i] * s); }).join(",") + ")";
  }
  function buildMap() {
    var c = document.createElement("canvas"); c.width = NC; c.height = NQ;
    var x = c.getContext("2d"), img = x.createImageData(NC, NQ), bg = rgb(colors.bg), C = regionColors(), s = strength();
    for (var i = 0; i < NQ; i++) for (var j = 0; j < NC; j++) {
      // sharpen towards the regime that wins, so the three regions read as regions
      var k = i * NC + j, pS = Math.pow(PS[k], 2.5), pB = Math.pow(PB[k], 2.5), pT = Math.pow(Math.max(0, 1 - PS[k] - PB[k]), 2.5), sum = pS + pT + pB || 1;
      var o = ((NQ - 1 - i) * NC + j) * 4;
      for (var ch = 0; ch < 3; ch++) img.data[o + ch] = Math.round(bg[ch] * (1 - s) + (pS * C[0][ch] + pT * C[1][ch] + pB * C[2][ch]) / sum * s);
      img.data[o + 3] = 255;
    }
    x.putImageData(img, 0, 0); mapImg = c;
  }
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    G.stacked = H > 400;                                  // the stylesheet stacks the panels on phones
    if (!G.stacked) { G.m = { x0: 30, x1: 232, y0: 20, y1: H - 76 }; G.c = { x0: 262, x1: W - 2, y0: 4, y1: H - 4 }; }
    else { G.m = { x0: 30, x1: W - 6, y0: 20, y1: 196 }; G.c = { x0: 2, x1: W - 2, y0: 284, y1: H - 4 }; }
  }
  function mx(nc) { return G.m.x0 + (nc - MAP.c0 + MAP.dc / 2) / (MAP.c1 - MAP.c0 + MAP.dc) * (G.m.x1 - G.m.x0); }
  function my(nq) { return G.m.y1 - (nq - MAP.q0 + 0.5) / NQ * (G.m.y1 - G.m.y0); }

  // ---- drawing ---------------------------------------------------------------------
  function drawMap(active, dots, cur, drop, ring, fade) {
    var m = G.m, i;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(mapImg, m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0);
    ctx.strokeStyle = colors.rule; ctx.lineWidth = 1; ctx.strokeRect(m.x0 + 0.5, m.y0 + 0.5, m.x1 - m.x0 - 1, m.y1 - m.y0 - 1);
    ctx.font = FONT; ctx.fillStyle = colors.faint; ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    [5, 10, 15].forEach(function (q) { ctx.fillText(q, m.x0 - 5, my(q)); });
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    [5, 10, 15, 20, 25].forEach(function (c) { ctx.fillText(c, mx(c), m.y1 + 5); });
    ctx.fillText("CNOTs", (m.x0 + m.x1) / 2, m.y1 + 21);
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillText("qubits", m.x0, m.y0 - 7);
    // legend
    var lx = m.x0, ly = m.y1 + 50;
    for (i = 0; i < 3; i++) {
      var on = i === active, tw = ctx.measureText(NAMES[i]).width;
      ctx.fillStyle = swatch(i); ctx.fillRect(lx, ly - 4, 9, 9);
      if (on) { ctx.strokeStyle = colors.fg; ctx.lineWidth = 1.2; ctx.strokeRect(lx - 0.5, ly - 4.5, 10, 10); }
      ctx.fillStyle = on ? colors.fg : colors.muted; ctx.textBaseline = "middle";
      ctx.fillText(NAMES[i], lx + 14, ly + 0.5);
      lx += 14 + tw + 14;
    }
    ctx.textBaseline = "alphabetic";
    // circuits already placed, then the current one
    dots.forEach(function (d) {
      ctx.beginPath(); ctx.arc(mx(d.nc), my(d.nq), 3.4, 0, 6.283);
      ctx.fillStyle = colors.fg; ctx.globalAlpha = 0.55 * d.a; ctx.fill(); ctx.globalAlpha = 1;
    });
    if (cur && drop > 0) {
      var x = mx(cur.nc), y = my(cur.nq) - 22 * (1 - ease(drop));
      if (ring > 0 && ring < 1) {
        ctx.beginPath(); ctx.arc(x, y, 5 + 15 * ease(ring), 0, 6.283);
        ctx.strokeStyle = colors.fg; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.6 * (1 - ring) * fade; ctx.stroke(); ctx.globalAlpha = 1;
      }
      ctx.globalAlpha = clamp(drop * 1.6, 0, 1) * fade;
      ctx.beginPath(); ctx.arc(x, y, 5.2, 0, 6.283);
      ctx.fillStyle = colors.fg; ctx.fill(); ctx.strokeStyle = colors.bg; ctx.lineWidth = 2; ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // columns: a CNOT, or a gap between CNOTs that is wider when it holds gates;
  // stretched to the panel (gates keep their size) or squeezed (gates shrink)
  function geom(inst) {
    var c = G.c, key = [c.x0, c.x1, c.y0, c.y1].join();
    if (inst.g && inst.g.key === key) return inst.g;
    var gap = (c.y1 - c.y0) / (inst.nq + 1), b = clamp(gap * 0.62, 8, 14), rt = clamp(gap * 0.3, 3, 6);
    var widths = [], total = 0, col;
    for (col = 0; col <= 2 * inst.nc; col++) {
      var w = col % 2 ? 2 * rt + 5 : inst.layer[col / 2] ? b + 6 : 5;
      widths.push(w); total += w;
    }
    var f = (c.x1 - c.x0) / total, xs = [], x = c.x0;
    if (f < 1) { b *= f; rt *= f; }
    for (col = 0; col < widths.length; col++) { xs.push(x + widths[col] * f / 2); x += widths[col] * f; }
    inst.g = { key: key, gap: gap, b: b, rt: Math.max(2.2, rt), rd: Math.max(1.6, rt * 0.5),
               wy: function (p) { return c.y0 + (p + 1) * gap; }, cx: function (k) { return xs[k]; } };
    return inst.g;
  }
  function box(x, y, s, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + s - r, y); ctx.arcTo(x + s, y, x + s, y + r, r);
    ctx.lineTo(x + s, y + s - r); ctx.arcTo(x + s, y + s, x + s - r, y + s, r);
    ctx.lineTo(x + r, y + s); ctx.arcTo(x, y + s, x, y + s - r, r);
    ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
  }

  // the cut as a polyline, from the left edge to the right edge
  function cutPoints(inst, g) {
    var p = inst.cut.path, pts = [[G.c.x0, g.wy(p[0][0]) - g.gap / 2]], marks = [];
    for (var k = 0; k < p.length; k++) {
      pts.push([g.cx(p[k][1]), g.wy(p[k][0]) - g.gap / 2]);
      if (k && p[k][1] === p[k - 1][1]) marks.push({ at: pts.length - 1, x: g.cx(p[k][1]), y: g.wy(Math.min(p[k][0], p[k - 1][0])) });
    }
    pts.push([G.c.x1, pts[pts.length - 1][1]]);
    var len = [0];
    for (k = 1; k < pts.length; k++) len.push(len[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    return { pts: pts, len: len, marks: marks };
  }

  function drawCircuit(inst, a, sort, cutU, part) {
    var g = geom(inst), c = G.c, q, j, e = ease(sort);
    ctx.globalAlpha = a;
    var ys = [];
    for (q = 0; q < inst.nq; q++) ys.push(lerp(g.wy(q), g.wy(inst.pos[q]), e));
    var cp = cutU > 0 || part > 0 ? cutPoints(inst, g) : null;
    // the two parts, once the cut is through
    if (cp && part > 0) {
      var pts = cp.pts, k;
      ctx.beginPath(); ctx.moveTo(c.x0, c.y0); ctx.lineTo(c.x1, c.y0);
      for (k = pts.length - 1; k >= 0; k--) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.closePath(); ctx.fillStyle = colors.fg; ctx.globalAlpha = a * (colors.dark ? 0.09 : 0.07) * part; ctx.fill();
      ctx.globalAlpha = a;
    }
    // wires
    ctx.strokeStyle = colors.faint; ctx.lineWidth = 1;
    for (q = 0; q < inst.nq; q++) { ctx.beginPath(); ctx.moveTo(c.x0, ys[q]); ctx.lineTo(c.x1, ys[q]); ctx.stroke(); }
    // single-qubit gates
    var bs = g.b;
    ctx.font = "500 " + Math.round(bs * 0.64) + "px 'Schibsted Grotesk', system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineWidth = 1;
    inst.gates.forEach(function (gt) {
      var x = g.cx(gt.col), y = ys[gt.q];
      box(x - bs / 2, y - bs / 2, bs, Math.min(2.5, bs * 0.2));
      ctx.fillStyle = colors.tint; ctx.fill(); ctx.strokeStyle = colors.fg; ctx.stroke();
      if (bs >= 9) { ctx.fillStyle = colors.fg; ctx.fillText(gt.label, x, y + 0.5); }
    });
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    // CNOTs: control dot, target circle
    var rt = g.rt, rd = g.rd;
    ctx.strokeStyle = colors.fg; ctx.fillStyle = colors.fg; ctx.lineWidth = 1.15;
    for (j = 0; j < inst.nc; j++) {
      var x = g.cx(2 * j + 1), ya = ys[inst.pairs[j][0]], yb = ys[inst.pairs[j][1]];
      ctx.beginPath(); ctx.moveTo(x, ya); ctx.lineTo(x, yb + (yb > ya ? rt : -rt)); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, ya, rd, 0, 6.283); ctx.fill();
      ctx.beginPath(); ctx.arc(x, yb, rt, 0, 6.283); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - rt, yb); ctx.lineTo(x + rt, yb); ctx.moveTo(x, yb - rt); ctx.lineTo(x, yb + rt); ctx.stroke();
    }
    // the cut, drawn as the agent walks
    if (cp) {
      var L = cp.len[cp.len.length - 1] * (part > 0 ? 1 : ease(cutU)), P = cp.pts, hx = P[0][0], hy = P[0][1];
      ctx.strokeStyle = colors.accent; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(hx, hy);
      for (k = 1; k < P.length; k++) {
        if (cp.len[k] <= L) { hx = P[k][0]; hy = P[k][1]; ctx.lineTo(hx, hy); continue; }
        var f = (L - cp.len[k - 1]) / (cp.len[k] - cp.len[k - 1]);
        hx = lerp(P[k - 1][0], P[k][0], f); hy = lerp(P[k - 1][1], P[k][1], f); ctx.lineTo(hx, hy);
        break;
      }
      ctx.stroke();
      // a small cross where a wire is cut
      ctx.lineWidth = 1.5;
      cp.marks.forEach(function (mk) {
        if (cp.len[mk.at] > L + 0.5) return;
        ctx.beginPath(); ctx.moveTo(mk.x - 3, mk.y - 3); ctx.lineTo(mk.x + 3, mk.y + 3); ctx.moveTo(mk.x + 3, mk.y - 3); ctx.lineTo(mk.x - 3, mk.y + 3); ctx.stroke();
      });
      if (part === 0 && cutU < 1) { ctx.beginPath(); ctx.arc(hx, hy, 3.6, 0, 6.283); ctx.fillStyle = colors.accent; ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  // ---- the sequence ------------------------------------------------------------------
  var slot = 0, inst = null, phase = "in", phaseT = 0, placed = [];

  function say(result) {
    if (!out || !inst) return;
    var s = inst.nq + " qubits, " + inst.nc + " CNOTs";
    if (!result) { out.textContent = s + "."; return; }
    var v = inst.cut.v;
    out.textContent = s + ": " + (inst.kind === 0 ? "a clean cut, no wire crossed."
      : inst.kind === 1 ? "a staircase cut through " + v + (v === 1 ? " wire." : " wires.")
      : "no cut, the agent is pushed outside the circuit.");
  }
  function start(i) { slot = i; inst = makeInstance(SLOTS[i]); phase = "in"; phaseT = 0; say(false); }
  function next() {
    placed.push({ nq: inst.nq, nc: inst.nc, a: 1 });
    if (slot === SLOTS.length - 1) placed = [];
    start((slot + 1) % SLOTS.length);
  }
  function advance(dt) {
    phaseT += dt;
    if (phaseT < DUR[phase]) return;
    phaseT = 0;
    if (phase === "cut") say(true);
    var k = ORDER.indexOf(phase);
    if (k < ORDER.length - 1) phase = ORDER[k + 1];
    else next();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!inst) return;
    var k = ORDER.indexOf(phase), u = clamp(phaseT / DUR[phase], 0, 1), at = function (p) { return k > ORDER.indexOf(p) ? 1 : k === ORDER.indexOf(p) ? u : 0; };
    var landed = k >= ORDER.indexOf("drop"), last = slot === SLOTS.length - 1;
    var dots = placed.map(function (d) { return { nq: d.nq, nc: d.nc, a: last && phase === "out" ? 1 - u : 1 }; });
    drawMap(landed ? inst.kind : -1, dots, inst, at("drop"), phase === "hold2" ? clamp(phaseT / 0.7, 0, 1) : 0, last && phase === "out" ? 1 - u : 1);
    var a = phase === "in" ? ease(u) : phase === "out" ? 1 - ease(u) : 1;
    drawCircuit(inst, a, at("sort"), at("cut"), at("part"));
  }

  var running = false, raf = 0, last = 0;
  function frame(now) {
    raf = 0;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
    advance(dt); draw();
    if (running) raf = requestAnimationFrame(frame);
  }
  function setRunning(on) {
    if (on && !running && !reduce) { running = true; last = 0; raf = requestAnimationFrame(frame); }
    if (!on && running) { running = false; cancelAnimationFrame(raf); }
  }
  canvas.addEventListener("click", function () {
    if (reduce) return;
    if (ORDER.indexOf(phase) < ORDER.indexOf("drop")) { phase = "drop"; phaseT = 0; say(true); }
    else next();
    draw();
  });

  resize(); readColors();
  if (reduce) {                                          // a still: six circuits placed, a staircase drawn
    var all = SLOTS.map(makeInstance);
    placed = all.filter(function (d, i) { return i !== 2; }).map(function (d) { return { nq: d.nq, nc: d.nc, a: 1 }; });
    inst = all[2]; slot = 2; phase = "hold2"; phaseT = DUR.hold2; say(true);
  } else start(0);
  draw();
  new ResizeObserver(function () { resize(); draw(); }).observe(canvas);
  new IntersectionObserver(function (es) { setRunning(es[0].isIntersecting && !document.hidden); }).observe(canvas);
  document.addEventListener("visibilitychange", function () { setRunning(!document.hidden); });
  new MutationObserver(function () { readColors(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
})();
