// Home page background: a snowy alpine range, rendered live in the browser.
//
// The terrain is a heightfield built from gradient-damped fractal noise: each
// octave is scaled by 1 / (1 + |∇h|²), so detail is suppressed on steep slopes
// and the relief looks eroded rather than random. It is drawn by ray marching
// the heightfield from a fixed viewpoint.
//
// What is physical about it:
//   · snow lies only where it can: above a snow line that varies with the
//     terrain, and on slopes gentler than about 40°, steeper than the angle at
//     which snow holds; steeper faces stay bare rock;
//   · sunlight is reddened by the atmosphere it crosses, exp(−k·(m − 1)), with
//     k growing towards blue (Rayleigh scattering) and the air mass m from the
//     Kasten–Young formula, so a low sun turns the snow pink: alpenglow;
//   · shadowed snow is lit by the blue sky alone, which is why it looks blue;
//   · distance fades the range into the colour of the sky behind it (aerial
//     perspective), and at sunset the pink Belt of Venus rises opposite the sun.
// The pointer moves the sun: left and right turn it around the range, up and
// down raise and lower it. In dark mode the sun becomes a low moon and it
// snows. Plain WebGL, no dependencies; respects "reduce motion" and stops
// drawing when the scene is off screen.
(function () {
  var canvas = document.querySelector("canvas.alps");
  if (!canvas) return;
  var snowCanvas = document.querySelector("canvas.snowfall");
  var hero = document.querySelector("[data-hero]") || document.body;
  var gl = canvas.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: "high-performance" });
  if (!gl) { canvas.hidden = true; if (snowCanvas) snowCanvas.hidden = true; return; }
  var reduce = matchMedia("(prefers-reduced-motion: reduce)");

  var VERT = "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";
  var FRAG = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    "uniform vec2 uRes;",
    "uniform vec3 uSun;",      // direction to the sun (or moon)
    "uniform float uNight;",   // 0 = day, 1 = night
    "uniform vec2 uCamXZ;",
    "uniform float uYaw;",
    "uniform float uPitch;",
    "uniform float uFocal;",
    "uniform float uHorizon;", // vertical offset of the optical centre
    "uniform float uCamH;",
    "const mat2 M2 = mat2(0.8, -0.6, 0.6, 0.8);",

    "float hash(vec2 p) {",
    "  p = 50.0 * fract(p * 0.3183099 + vec2(0.71, 0.113));",
    "  return -1.0 + 2.0 * fract(p.x * p.y * (p.x + p.y));",
    "}",
    // value noise with analytic derivatives (quintic interpolation)
    "vec3 noised(vec2 x) {",
    "  vec2 i = floor(x); vec2 f = fract(x);",
    "  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);",
    "  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);",
    "  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));",
    "  float k1 = b - a, k2 = c - a, k4 = a - b - c + d;",
    "  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * (vec2(k1, k2) + k4 * u.yx));",
    "}",
    "float noise(vec2 x) { return noised(x).x; }",

    // heightfield in km; gradient-damped fBm gives an eroded look
    "float terrain(vec2 x, int oct) {",
    "  vec2 p = x * 0.42;",
    "  float a = 0.0, b = 0.5; vec2 d = vec2(0.0);",
    "  for (int i = 0; i < 14; i++) {",
    "    if (i >= oct) break;",
    "    vec3 n = noised(p);",
    "    d += n.yz;",
    "    a += b * n.x / (1.0 + dot(d, d));",
    "    b *= 0.5;",
    "    p = M2 * p * 2.0;",
    "  }",
    "  return 2.6 * a;",
    "}",

    "float march(vec3 ro, vec3 rd, float tmax) {",
    "  float t = 0.02;",
    "  for (int i = 0; i < 240; i++) {",
    "    vec3 p = ro + t * rd;",
    "    float h = p.y - terrain(p.xz, 8);",
    "    if (abs(h) < 0.0015 * t || t > tmax) break;",
    "    t += 0.42 * h;",
    "  }",
    "  return t;",
    "}",

    "vec3 normalAt(vec3 p, float t) {",
    "  float e = 0.0012 * t + 0.0004;",
    "  return normalize(vec3(terrain(p.xz - vec2(e, 0.0), 12) - terrain(p.xz + vec2(e, 0.0), 12), 2.0 * e,",
    "                        terrain(p.xz - vec2(0.0, e), 12) - terrain(p.xz + vec2(0.0, e), 12)));",
    "}",

    "float softShadow(vec3 ro, vec3 rd) {",
    "  float res = 1.0, t = 0.01;",
    "  for (int i = 0; i < 56; i++) {",
    "    vec3 p = ro + t * rd;",
    "    float h = p.y - terrain(p.xz, 5);",
    "    res = min(res, 10.0 * h / t);",
    "    t += clamp(h, 0.015, 0.5);",
    "    if (res < 0.002 || p.y > 2.8) break;",
    "  }",
    "  return clamp(res, 0.0, 1.0);",
    "}",

    // colour of direct light after crossing the atmosphere (Kasten–Young air mass)
    "vec3 lightColor(float s) {",
    "  float alt = degrees(asin(clamp(s, -1.0, 1.0)));",
    "  float m = 1.0 / (max(s, 0.0) + 0.50572 * pow(max(alt, 0.0) + 6.07995, -1.6364));",
    "  vec3 sunC = exp(-vec3(0.025, 0.068, 0.165) * (m - 1.0)) * smoothstep(-0.03, 0.02, s);",
    "  vec3 moonC = vec3(0.50, 0.60, 0.80) * 0.16 * smoothstep(-0.05, 0.05, s);",
    "  return mix(sunC, moonC, uNight);",
    "}",

    "vec3 sky(vec3 rd, vec3 L) {",
    "  float y = max(rd.y, 0.0);",
    "  float mu = dot(rd, L);",
    "  float low = 1.0 - smoothstep(0.0, 0.32, L.y);",
    "  vec3 zen = mix(vec3(0.42, 0.58, 0.82), vec3(0.42, 0.52, 0.76), low);",
    "  vec3 hor = mix(vec3(0.84, 0.89, 0.94), vec3(0.95, 0.86, 0.83), low);",
    "  vec3 c = mix(hor, zen, pow(y, 0.42));",
    "  c += lightColor(L.y) * (0.30 * pow(max(mu, 0.0), 5.0) + 0.9 * pow(max(mu, 0.0), 120.0));",
    // Belt of Venus: a pink band opposite a setting sun, above the blue of Earth's shadow
    "  float belt = exp(-pow((y - 0.16) / 0.08, 2.0)) * smoothstep(0.1, -0.7, mu) * low;",
    "  c = mix(c, vec3(0.96, 0.78, 0.82), 0.55 * belt);",
    "  float shadowBand = exp(-pow((y - 0.03) / 0.04, 2.0)) * smoothstep(0.1, -0.7, mu) * low;",
    "  c = mix(c, vec3(0.62, 0.68, 0.82), 0.35 * shadowBand);",
    "  vec3 n = mix(vec3(0.085, 0.115, 0.17), vec3(0.025, 0.04, 0.075), pow(y, 0.55));",
    "  n += vec3(0.18, 0.22, 0.30) * 0.35 * pow(max(mu, 0.0), 10.0);",
    "  return mix(c, n, uNight);",
    "}",

    "vec3 shade(vec3 p, vec3 n, vec3 rd, float t, vec3 L) {",
    "  float sn = noise(p.xz * 2.7) * 0.6 + noise(p.xz * 8.3) * 0.3;",
    "  float line = -0.02 + 0.26 * sn;",
    "  float snow = smoothstep(line - 0.15, line + 0.15, p.y) * smoothstep(0.56, 0.74, n.y + 0.06 * sn);",
    "  vec3 rock = mix(vec3(0.09, 0.085, 0.08), vec3(0.18, 0.165, 0.15), 0.5 + 0.5 * noise(p.xz * 18.0));",
    "  vec3 alb = mix(rock, vec3(0.86, 0.89, 0.93), snow);",
    "  float dif = clamp(dot(n, L), 0.0, 1.0);",
    "  float sh = dif > 0.001 ? softShadow(p + n * 0.004, L) : 0.0;",
    "  vec3 Lc = lightColor(L.y);",
    "  vec3 skyLight = mix(vec3(0.34, 0.48, 0.74), vec3(0.04, 0.06, 0.11), uNight) * (0.6 + 0.4 * n.y);",
    "  vec3 bounce = vec3(0.30, 0.28, 0.26) * clamp(0.5 - 0.5 * n.y, 0.0, 1.0) * mix(0.25, 0.05, uNight);",
    "  vec3 c = alb * (Lc * dif * sh * mix(3.0, 2.6, uNight) + skyLight * 0.78 + bounce);",
    "  vec3 h = normalize(L - rd);",
    "  c += snow * Lc * sh * 0.25 * pow(clamp(dot(n, h), 0.0, 1.0), 48.0);",
    "  return c;",
    "}",

    "void main() {",
    "  vec2 uv = (2.0 * gl_FragCoord.xy - uRes) / uRes.y;",
    "  uv.y -= uHorizon;",
    "  vec3 fw = vec3(sin(uYaw) * cos(uPitch), sin(uPitch), cos(uYaw) * cos(uPitch));",
    "  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw));",
    "  vec3 up = cross(fw, rt);",
    "  vec3 rd = normalize(uv.x * rt + uv.y * up + uFocal * fw);",
    "  vec3 ro = vec3(uCamXZ.x, 0.0, uCamXZ.y);",
    "  ro.y = terrain(ro.xz, 8) + uCamH;",
    "  vec3 L = normalize(uSun);",
    "  vec3 col;",
    "  float tmax = 70.0;",
    "  float t = rd.y > 0.32 ? tmax + 1.0 : march(ro, rd, tmax);",
    "  if (t > tmax) {",
    "    col = sky(rd, L);",
    "  } else {",
    "    vec3 p = ro + t * rd;",
    "    vec3 n = normalAt(p, t);",
    "    col = shade(p, n, rd, t, L);",
    "    vec3 fogCol = sky(normalize(vec3(rd.x, 0.03, rd.z)), L);",
    "    float fog = 1.0 - exp(-t * mix(0.042, 0.05, uNight));",
    "    fog += (1.0 - fog) * 0.22 * exp(-max(p.y + 0.4, 0.0) * 2.5) * (1.0 - exp(-t * 0.25));",
    "    col = mix(col, fogCol, clamp(fog, 0.0, 1.0));",
    "  }",
    "  col = 1.0 - exp(-col * mix(1.75, 1.8, uNight));",
    "  col = pow(col, vec3(0.92));",
    "  gl_FragColor = vec4(col, 1.0);",
    "}"
  ].join("\n");

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    return s;
  }
  var vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) { canvas.hidden = true; return; }
  var prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); canvas.hidden = true; return; }
  gl.useProgram(prog);
  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  var U = {};
  ["uRes", "uSun", "uNight", "uCamXZ", "uYaw", "uPitch", "uFocal", "uHorizon", "uCamH"].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });

  // viewpoint: chosen so that the range fills the lower half of the screen
  var view = window.ALPS_VIEW || { x: 10, z: 8, yaw: -0.6, pitch: 0.0, focal: 2.6, horizon: -0.5, h: 0.9 };

  // sun from pointer: x turns it around the range, y raises and lowers it
  function sunFrom(px, py) {
    var az = view.yaw + Math.PI + (px - 0.5) * 4.2;      // 0.5 = behind the viewer
    var el = (2 + (1 - py) * 34) * Math.PI / 180;         // 2° at the bottom, 36° at the top
    return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
  }
  var REST = window.ALPS_REST || [0.8, 0.7];               // morning sun low on the right: raking light
  var target = REST.slice(), cur = reduce.matches ? REST.slice() : [0.78, 0.98];   // the page opens at sunrise
  var night = isDark() ? 1 : 0, nightTarget = night;

  function isDark() {
    var t = document.documentElement.dataset.theme;
    if (t === "dark") return true;
    if (t === "light") return false;
    return matchMedia("(prefers-color-scheme: dark)").matches;
  }

  var scale = 0.6, lastW = 0, lastH = 0;
  function size(q) {
    var w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    var budget = q === "draft" ? 230000 : 620000;
    scale = Math.min(1, Math.sqrt(budget / (w * h)));
    var W = Math.max(2, Math.round(w * scale)), H = Math.max(2, Math.round(h * scale));
    if (W !== lastW || H !== lastH) { canvas.width = W; canvas.height = H; lastW = W; lastH = H; }
    gl.viewport(0, 0, W, H);
  }

  function render(q) {
    size(q);
    var s = sunFrom(cur[0], cur[1]);
    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform3f(U.uSun, s[0], s[1], s[2]);
    gl.uniform1f(U.uNight, night);
    gl.uniform2f(U.uCamXZ, view.x, view.z);
    gl.uniform1f(U.uYaw, view.yaw);
    gl.uniform1f(U.uPitch, view.pitch);
    gl.uniform1f(U.uFocal, view.focal);
    var aspect = canvas.width / canvas.height;               // portrait screens: keep the peaks below the text
    gl.uniform1f(U.uHorizon, view.horizon - (aspect < 1 ? (1 - aspect) * 0.6 : 0));
    gl.uniform1f(U.uCamH, view.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---- loop: ease the light towards its target, draft while moving, sharp at rest
  var visible = true, raf = 0, finalTimer = 0, introT = 0, last = 0;
  function step(now) {
    raf = 0;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
    if (introT < 1 && !reduce.matches) { introT = Math.min(1, introT + dt / 5.5); }
    var k = 1 - Math.exp(-dt * (introT < 1 ? 0.9 : 5));
    var moved = false;
    for (var i = 0; i < 2; i++) {
      var d = target[i] - cur[i];
      if (Math.abs(d) > 0.0008) { cur[i] += d * k; moved = true; } else cur[i] = target[i];
    }
    var dn = nightTarget - night;
    if (Math.abs(dn) > 0.004) { night += dn * (1 - Math.exp(-dt * 4)); moved = true; } else night = nightTarget;
    if (moved) {
      render("draft");
      clearTimeout(finalTimer);
      finalTimer = setTimeout(function () { render("final"); }, 180);
      queue();
    }
  }
  function queue() { if (!raf && visible && !document.hidden) raf = requestAnimationFrame(step); }

  function onPointer(e) {
    if (e.pointerType === "touch" && e.type === "pointermove") return;
    var r = hero.getBoundingClientRect();
    if (e.clientY > r.bottom) return;
    target[0] = Math.min(1, Math.max(0, e.clientX / innerWidth));
    target[1] = Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height)));
    queue();
  }
  addEventListener("pointermove", onPointer, { passive: true });
  addEventListener("pointerdown", onPointer, { passive: true });
  document.documentElement.addEventListener("pointerleave", function () { target = REST.slice(); queue(); });

  new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) queue(); }).observe(hero);
  document.addEventListener("visibilitychange", queue);
  function retheme() { nightTarget = isDark() ? 1 : 0; queue(); if (snow) snow.retheme(); }
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  var mq = matchMedia("(prefers-color-scheme: dark)");
  if (mq.addEventListener) mq.addEventListener("change", retheme);
  var rz = 0;
  new ResizeObserver(function () { clearTimeout(rz); rz = setTimeout(function () { render("final"); }, 120); }).observe(canvas);

  render("final");
  canvas.classList.add("is-ready");
  if (!reduce.matches) queue();

  // ---- snowfall (night only): flakes at random depths, larger and faster when near,
  // drifting in a smooth wind field; drawn on a cheap 2D canvas over the terrain
  var snow = null;
  if (snowCanvas) snow = (function () {
    var ctx = snowCanvas.getContext("2d"), flakes = [], running = false, id = 0, prev = 0, W = 0, H = 0, dpr = 1;
    function resize() {
      dpr = Math.min(devicePixelRatio || 1, 2);
      W = snowCanvas.clientWidth; H = snowCanvas.clientHeight;
      snowCanvas.width = Math.round(W * dpr); snowCanvas.height = Math.round(H * dpr);
      var n = Math.round(Math.min(220, W * H / 7000));
      flakes = [];
      for (var i = 0; i < n; i++) flakes.push(spawn(true));
    }
    function spawn(anywhere) {
      var z = 0.25 + Math.random() * 0.75;            // depth: 1 near, 0.25 far
      return { x: Math.random() * W, y: anywhere ? Math.random() * H : -10, z: z, r: (0.6 + Math.random() * 1.1) * z * 1.6, ph: Math.random() * 6.283 };
    }
    function frame(now) {
      id = 0;
      var dt = prev ? Math.min(0.05, (now - prev) / 1000) : 0.016; prev = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      var tt = now / 1000;
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        var wind = 14 * Math.sin(tt * 0.21 + f.y * 0.004) + 9 * Math.sin(tt * 0.53 + f.ph);
        f.x += (wind + 6) * f.z * dt;
        f.y += (26 + 34 * f.z) * f.z * dt;
        if (f.y > H + 8 || f.x > W + 12 || f.x < -12) { flakes[i] = spawn(false); flakes[i].x = Math.random() * W; continue; }
        ctx.globalAlpha = 0.35 + 0.55 * f.z;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fillStyle = "#eef3fa"; ctx.fill();
      }
      if (running) id = requestAnimationFrame(frame);
    }
    function sync() {
      var want = isDark() && visible && !document.hidden && !reduce.matches;
      snowCanvas.style.opacity = isDark() ? "1" : "0";
      if (want && !running) { running = true; prev = 0; id = requestAnimationFrame(frame); }
      if (!want && running) { running = false; cancelAnimationFrame(id); id = 0; }
    }
    resize();
    new ResizeObserver(resize).observe(snowCanvas);
    new IntersectionObserver(function (es) { visible = es[0].isIntersecting; sync(); }).observe(hero);
    document.addEventListener("visibilitychange", sync);
    sync();
    return { retheme: sync };
  })();
})();
