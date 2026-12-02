(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const darkMQ = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const isDark = () => true;   // this page is always dark
  const bgRGB = () => getComputedStyle(root).getPropertyValue('--background-deep').split(',').map(n => +n / 255);

  /* ---------- one frame loop + Lenis (same pattern as home) ---------- */
  const frameEffects = new Set();
  let revealStart = () => {};
  let snap = { scrollTop: 0, velocity: 0 };
  const scroller = document.getElementById('scroller');
  const lenis = window.Lenis && !reduce ? new Lenis({ wrapper: scroller, content: scroller.firstElementChild, lerp: 0.1, smoothWheel: true, autoRaf: false }) : null;
  if (lenis) lenis.on('scroll', ({ scroll, velocity }) => snap = { scrollTop: scroll, velocity });
  else scroller.addEventListener('scroll', () => snap = { scrollTop: scroller.scrollTop, velocity: 0 }, { passive: true });
  let lastT = performance.now(), frameNo = 0;
  (function frame(t) {
    lenis?.raf(t);
    const dt = Math.min(0.1, Math.max(1 / 240, (t - lastT) / 1000)); lastT = t;
    for (const fx of frameEffects) fx(t, dt, snap, frameNo);
    frameNo++; requestAnimationFrame(frame);
  })(lastT);
  const scrollTo = sel => {
    const el = document.querySelector(sel);
    if (lenis) lenis.scrollTo(el, { offset: -100 }); else el.scrollIntoView({ behavior: 'smooth' });
  };
  document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => scrollTo(b.dataset.goto)));

  /* ---------- scramble (shared 40ms ticker) ---------- */
  const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*+-=?/<>[]{}';
  const cssVar = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
  const PAL = [cssVar('--accent', '#49E0F5'), cssVar('--accent-soft', '#B8F4FC')];
  const PALETTE = { light: PAL, dark: PAL };
  const rand = () => CHARS[Math.floor(Math.random() * CHARS.length)];
  const tickSubs = new Set(); let ticker = null;
  const tickSubscribe = fn => {
    tickSubs.add(fn);
    if (ticker === null) ticker = setInterval(() => { const t = performance.now(); for (const f of tickSubs) f(t); }, 40);
    return () => { tickSubs.delete(fn); if (!tickSubs.size && ticker !== null) { clearInterval(ticker); ticker = null; } };
  };
  let allowScramble = false;
  const instances = new Set();
  const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { e.target.__scr.entered = true; e.target.__scr.maybeStart(); } }, { threshold: 0.1 });
  class Scramble {
    constructor(el) {
      el.__scr = this; this.el = el;
      this.start = +(el.dataset.start ?? 0); this.letter = +(el.dataset.letter ?? 80);
      this.colors = el.dataset.colors !== '0';
      this.entered = false; this.running = false; this.done = false;
      this.split(); instances.add(this); io.observe(el);
    }
    split() {
      this.chars = [];
      const w = document.createTreeWalker(this.el, NodeFilter.SHOW_TEXT); const nodes = [];
      while (w.nextNode()) nodes.push(w.currentNode);
      for (const node of nodes) {
        const frag = document.createDocumentFragment();
        for (const ch of node.textContent) { const s = document.createElement('span'); s.textContent = ch; this.chars.push({ span: s, ch }); frag.appendChild(s); }
        node.replaceWith(frag);
      }
    }
    get total() { return this.start + Math.max(0, this.chars.length - 1) * this.letter + 4 * this.letter; }
    maybeStart() {
      if (this.done || this.running || !this.entered || !allowScramble) return;
      if (reduce) return this.finish();
      this.running = true; this.t0 = performance.now();
      this.unsub = tickSubscribe(t => this.render(t)); this.render(this.t0);
    }
    render(t) {
      const V = t - (this.t0 + this.start); if (V < 0) return;
      this.el.style.opacity = 1;
      const L = this.letter, half = 2 * L, win = 4 * L;
      const pal = this.colors ? PALETTE[isDark() ? 'dark' : 'light'] : null;
      this.chars.forEach((c, i) => {
        const s = c.span;
        if (c.ch === ' ') { s.textContent = ' '; s.style.opacity = ''; return; }
        const n = i * L;
        if (V < n) { s.textContent = c.ch; s.style.opacity = 0; s.style.color = ''; }
        else if (V < n + win) { s.textContent = rand(); s.style.opacity = ''; s.style.color = pal ? pal[Math.min(1, Math.floor((V - n) / half))] : ''; }
        else { s.textContent = c.ch; s.style.opacity = ''; s.style.color = ''; }
      });
      if (t - this.t0 >= this.total) this.finish();
    }
    finish() {
      this.unsub?.(); this.unsub = null; this.running = false; this.done = true; this.el.style.opacity = 1;
      for (const c of this.chars) { c.span.textContent = c.ch; c.span.style.opacity = ''; c.span.style.color = ''; }
    }
    play(text, { letter = this.letter } = {}) {
      this.unsub?.(); this.running = false; this.done = false;
      this.el.textContent = text; this.split(); this.start = 0; this.letter = letter; this.maybeStart();
    }
  }

  document.querySelectorAll('[data-scramble]').forEach(el => new Scramble(el));

  /* ---------- scroll reveal ----------
     Every text line / figure / stat is its own reveal target. Things that
     enter together are staggered top-to-bottom so a block reads in order. */
  {
    let targets = [...document.querySelectorAll('.backbtn, .block > *, .stats > .stat, .more-h, .more-card')];
    // figures: the caption rises in like text; the picture itself gets the square reveal below
    targets = targets.flatMap(el => el.tagName === 'FIGURE' ? [...el.querySelectorAll('figcaption')] : [el]);
    targets.forEach(el => el.classList.add('rv'));
    let batch = [], queued = false;
    const flush = () => {
      queued = false;
      batch.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      batch.forEach((el, i) => { el.style.setProperty('--d', Math.min(i * 120, 600) + 'ms'); el.classList.add('in'); });
      batch = [];
    };
    const revealIO = new IntersectionObserver(es => {
      for (const e of es) if (e.isIntersecting) { batch.push(e.target); revealIO.unobserve(e.target); }
      if (batch.length && !queued) { queued = true; requestAnimationFrame(flush); }
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    if (reduce) targets.forEach(el => el.classList.add('in'));
    else revealStart = () => targets.forEach(el => revealIO.observe(el));
  }
  /* ---------- square reveal for every picture / video / diagram ---------- */
  {
    const frames = [...document.querySelectorAll('.frame')];
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const easeIO = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    const DUR = 1150, live = new Map();
    const build = (el, p) => {
      const w = el.clientWidth, h = el.clientHeight, CELL = w > 620 ? 26 : 18;
      const cols = Math.ceil(w / CELL), rows = Math.ceil(h / CELL);
      const ox = (w - cols * CELL) / 2, oy = (h - rows * CELL) / 2;
      const maxD = Math.hypot(w, h) / 2, band = .42, radius = p * (1 + band);
      let d = '';
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        const cx = ox + (q + .5) * CELL, cy = oy + (r + .5) * CELL;
        const g = 1 - ss(radius - band, radius, Math.hypot(cx - w / 2, cy - h / 2) / maxD);
        if (g <= .03) continue;
        const sz = (CELL + 1) * g;
        d += `M${(cx - sz / 2).toFixed(1)} ${(cy - sz / 2).toFixed(1)}h${sz.toFixed(1)}v${sz.toFixed(1)}h${(-sz).toFixed(1)}z`;
      }
      return d || 'M0 0';
    };
    if (reduce) frames.forEach(f => f.classList.add('done'));
    else {
      frames.forEach(f => f.classList.add('sq'));
      // observe the wrapper: a fully clipped element never counts as "intersecting"
      const byWrap = new Map();
      frames.forEach(f => { const w = f.parentElement; byWrap.set(w, [...(byWrap.get(w) || []), f]); });
      const sqIO = new IntersectionObserver(es => {
        for (const e of es) if (e.isIntersecting) {
          sqIO.unobserve(e.target);
          byWrap.get(e.target).forEach((f, i) => setTimeout(() => { live.set(f, null); f.classList.add('go'); }, i * 160));
        }
      }, { threshold: 0.15 });
      const prev = revealStart;
      revealStart = () => { prev(); byWrap.forEach((v, w) => sqIO.observe(w)); };
      frameEffects.add(t => {
        for (const [el, t0] of live) {
          if (t0 === null) { live.set(el, t); continue; }
          const p = Math.min(1, (t - t0) / DUR);
          if (p >= 1) { el.style.clipPath = ''; el.classList.add('done'); live.delete(el); continue; }
          el.style.clipPath = `path("${build(el, easeIO(p))}")`;
        }
      });
    }
  }
  const staggerIO = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); staggerIO.unobserve(e.target); } }, { threshold: 0.3 });
  document.querySelectorAll('.stagger').forEach(s => staggerIO.observe(s));

  const videoIO = new IntersectionObserver(es => {
    for (const e of es) {
      const v = e.target;
      if (e.isIntersecting) {
        if (!v.src && v.dataset.src) { v.src = v.dataset.src; v.muted = true; }
        v.play().catch(() => {});
      } else if (v.src) v.pause();
    }
  }, { rootMargin: '200px 0px' });
  document.querySelectorAll('video[data-src]').forEach(v => { v.muted = true; v.setAttribute('muted', ''); videoIO.observe(v); });

  /* ---------- Fig. 01: the marketing loop ---------- */
  {
    const el = document.getElementById('loop');
    if (el) {
    const STEPS = [
      ['Strategy', 'Plans from brand context'],
      ['Campaign', 'Turns the plan into launches'],
      ['Creative', 'On-brand assets, fitted per platform'],
      ['Performance', 'Reads what actually worked'],
      ['Learn', 'Results become new context'],
    ];
    const W = 960, H = 540, cx = W / 2, cy = H / 2, R = 200;
    const pt = i => { const a = -Math.PI / 2 + i * 2 * Math.PI / STEPS.length; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; };
    const svgNS = 'http://www.w3.org/2000/svg';
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Marketing loop">
      <circle class="ring" cx="${cx}" cy="${cy}" r="${R}"/>
      <path class="arc" id="arc" d=""/>
      ${STEPS.map((s, i) => { const [x, y] = pt(i); const left = x < cx - 10, right = x > cx + 10;
        const tx = left ? x - 22 : right ? x + 22 : x, ty = y < cy ? y - 24 : y + 34, anchor = left ? 'end' : right ? 'start' : 'middle';
        return `<g class="node" data-i="${i}"><circle cx="${x}" cy="${y}" r="9"/><text x="${tx}" y="${i === 0 ? y - 22 : ty}" text-anchor="${anchor}">0${i + 1} ${s[0]}</text></g>`; }).join('')}
      <text class="core-k" x="${cx}" y="${cy - 30}" text-anchor="middle">One shared context</text>
      <text class="core-v" x="${cx}" y="${cy + 12}" text-anchor="middle" id="coreV">Strategy</text>
      <text class="core-d" x="${cx}" y="${cy + 40}" text-anchor="middle" id="coreD">${STEPS[0][1]}</text>
    </svg>`;
    const nodes = [...el.querySelectorAll('.node')], arc = el.querySelector('#arc');
    const coreV = el.querySelector('#coreV'), coreD = el.querySelector('#coreD');
    let i = 0, p = 0, from = 0;
    const setStep = k => {
      nodes.forEach((n, j) => n.classList.toggle('on', j === k));
      // scramble the centre word
      const word = STEPS[k][0]; let n = 0;
      const id = setInterval(() => {
        n++; coreV.textContent = [...word].map((c, j) => j < n - 3 ? c : rand()).join('');
        if (n > word.length + 3) { clearInterval(id); coreV.textContent = word; }
      }, 40);
      coreD.textContent = STEPS[k][1];
    };
    setStep(0);
    let visible = false;
    new IntersectionObserver(([e]) => visible = e.isIntersecting).observe(el);
    let acc = 0;
    frameEffects.add((t, dt) => {
      if (!visible) return;
      acc += reduce ? 0 : dt;
      const STEP_T = 1.6;
      if (acc > STEP_T) { acc = 0; from = i; i = (i + 1) % STEPS.length; setStep(i); }
      // arc travels from the previous node to the current one
      const k = Math.min(1, acc / .6), e = 1 - Math.pow(1 - k, 3);
      const a0 = -Math.PI / 2 + from * 2 * Math.PI / STEPS.length;
      const span = ((i - from + STEPS.length) % STEPS.length || STEPS.length) * 2 * Math.PI / STEPS.length;
      const a1 = a0 + span * (i === from ? 0 : e);
      const tail = Math.max(a0, a1 - .9);
      const P = a => `${cx + R * Math.cos(a)} ${cy + R * Math.sin(a)}`;
      arc.setAttribute('d', a1 - tail > .001 ? `M ${P(tail)} A ${R} ${R} 0 0 1 ${P(a1)}` : '');
    });
    }
  }

  /* ---------- before / after slider ---------- */
  document.querySelectorAll('.ba').forEach(ba => {
    let dragging = false;
    const set = e => { const r = ba.getBoundingClientRect(); ba.style.setProperty('--x', Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)) + '%'); };
    ba.addEventListener('pointerdown', e => { dragging = true; ba.setPointerCapture(e.pointerId); set(e); });
    ba.addEventListener('pointermove', e => { if (dragging || e.pointerType === 'mouse') set(e); });
    ba.addEventListener('pointerup', () => dragging = false);
  });

  /* ---------- sidebar (active item grows) + tick progress on the right ---------- */
  {
    const btns = [...document.querySelectorAll('.rail button')];
    const secs = btns.map(b => document.querySelector(b.dataset.goto));
    const ticksEl = document.getElementById('ticks');
    for (let i = 0; i < btns.length * 4; i++) ticksEl.appendChild(document.createElement('i'));
    const ticks = [...ticksEl.children];
    frameEffects.add((t, dt, s, f) => {
      if (f % 4) return;
      const mid = innerHeight * .4;
      let on = 0;
      secs.forEach((sec, i) => { if (sec.getBoundingClientRect().top < mid) on = i; });
      btns.forEach((b, i) => b.classList.toggle('on', i === on));
      const max = scroller.scrollHeight - innerHeight;
      const act = Math.min(ticks.length - 1, Math.floor((max > 0 ? Math.min(1, scroller.scrollTop / max) : 0) * ticks.length));
      ticks.forEach((el, i) => el.classList.toggle('on', i <= act));
    });
  }

  /* ---------- entry: dot-matrix radial reveal, then scramble ---------- */
  function runReveal() {
    const canvas = document.getElementById('reveal');
    const g = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true });
    if (!g || reduce) { canvas.remove(); return; }
    g.getExtension('OES_standard_derivatives');
    const sh = (t, s) => { const o = g.createShader(t); g.shaderSource(o, s); g.compileShader(o); return o; };
    const prog = g.createProgram();
    g.attachShader(prog, sh(g.VERTEX_SHADER, `attribute vec2 p; varying vec2 vUv; void main(){ vUv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`));
    g.attachShader(prog, sh(g.FRAGMENT_SHADER, `#extension GL_OES_standard_derivatives : enable
      precision highp float; varying vec2 vUv;
      uniform vec2 res; uniform float pixelSize, uAspect, uHole; uniform vec3 uColor;
      void main(){
        vec2 cell = pixelSize / res; vec2 id = floor(vUv / cell);
        vec2 p = ((id + .5) * cell) * 2. - 1.;
        if (uAspect > 1.) p.x *= uAspect; else p.y /= max(uAspect, .0001);
        float a = smoothstep(uHole, uHole + max(.5, uHole * .12), length(p));
        float r = .8 * a; float dist = distance(fract(vUv / cell), vec2(.5));
        float m = smoothstep(r, r - fwidth(dist) * 1.5, dist);
        gl_FragColor = vec4(uColor * m, m);
      }`));
    g.linkProgram(prog);
    if (!g.getProgramParameter(prog, g.LINK_STATUS)) { canvas.remove(); return; }
    g.useProgram(prog);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const loc = g.getAttribLocation(prog, 'p'); g.enableVertexAttribArray(loc); g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
    const U = n => g.getUniformLocation(prog, n);
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const draw = progress => {
      const w = innerWidth, h = innerHeight;
      if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      g.viewport(0, 0, canvas.width, canvas.height);
      const aspect = w / h, maxR = Math.hypot(Math.max(aspect, 1), Math.max(1 / aspect, 1));
      const eased = 1 - Math.pow(1 - progress, 3);
      g.uniform2f(U('res'), canvas.width, canvas.height); g.uniform1f(U('pixelSize'), 16 * dpr);
      g.uniform1f(U('uAspect'), aspect); g.uniform1f(U('uHole'), -.5 + eased * (maxR + 1.2));
      g.uniform3fv(U('uColor'), bgRGB());
      g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.drawArrays(g.TRIANGLES, 0, 3);
    };
    draw(0);
    let t0 = null;
    const fx = t => { t0 ??= t; const p = Math.min(1, (t - t0) / 800); draw(p); if (p >= 1) { frameEffects.delete(fx); canvas.remove(); } };
    frameEffects.add(fx);
    setTimeout(() => { if (canvas.isConnected) { frameEffects.delete(fx); canvas.remove(); } }, 1600);
  }
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    runReveal();
    setTimeout(() => { allowScramble = true; instances.forEach(s => s.maybeStart()); revealStart(); }, 150);
  });
})();
