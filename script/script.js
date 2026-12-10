(() => {
'use strict';

/* ================= Helfer ================= */
const root = document.documentElement;
root.classList.add('js');
const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = n => n.toLocaleString('de-DE');
const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* egal */ } }
};
const seen = (el, cb, threshold = 0.01) => {
    const io = new IntersectionObserver(es => es.forEach(e => cb(e.isIntersecting)), { threshold });
    io.observe(el);
    return io;
};
// Canvas mit scharfer Auflösung, passt sich automatisch an
function fit(c) {
    const s = { ctx: c.getContext('2d'), w: 0, h: 0 };
    new ResizeObserver(() => {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        s.w = c.clientWidth; s.h = c.clientHeight;
        c.width = Math.max(1, Math.round(s.w * dpr));
        c.height = Math.max(1, Math.round(s.h * dpr));
        s.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }).observe(c);
    return s;
}
// 3D: erst um Y, dann um X drehen
function rot(p, rx, ry) {
    let [x, y, z] = p;
    let c = Math.cos(ry), s = Math.sin(ry);
    const x1 = x * c + z * s, z1 = -x * s + z * c;
    c = Math.cos(rx); s = Math.sin(rx);
    return [x1, y * c - z1 * s, y * s + z1 * c];
}
// Ziehen zum Drehen (Maus und Finger)
function dragRotate(el, st, onClick, limitX = true) {
    let lx = 0, ly = 0, moved = 0;
    el.addEventListener('pointerdown', e => {
        st.drag = true; moved = 0; lx = e.clientX; ly = e.clientY;
        try { el.setPointerCapture(e.pointerId); } catch { /* egal */ }
    });
    el.addEventListener('pointermove', e => {
        if (!st.drag) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
        st.ry += dx * 0.01;
        st.rx = limitX ? clamp(st.rx + dy * 0.01, -1.2, 1.2) : st.rx + dy * 0.01;
        st.vy = dx * 0.01; st.vx = dy * 0.01;
    });
    const end = () => { if (st.drag && moved < 6 && onClick) onClick(); st.drag = false; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', () => { st.drag = false; });
}

/* ================= Hinweis-Toast ================= */
const toastEl = $('#toast');
let toastTimer;
function say(text, ms = 6500) {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

/* ================= Klang: Web Audio, alles live erzeugt =================
   Kein Download nötig. Start: mystisch und chemisch (Pad, Glocken, Bläschen).
   Danach natürlich: Meer, Bach, Regen, Wind, Vögel. */
const snd = (() => {
    let ctx = null, master = null, rev = null, noiseBuf = null;
    let on = false, scene = 'mystic', dry = 0, chordAt = 0, chordI = 0;
    const L = {}, pads = [], next = {};
    const CHORDS = {
        mystic: [[146.83, 220, 261.63, 329.63], [116.54, 174.61, 220, 293.66], [98, 146.83, 174.61, 220], [110, 164.81, 196, 246.94]],
        bright: [[130.81, 196, 261.63, 329.63], [110, 164.81, 220, 277.18], [87.31, 130.81, 174.61, 261.63], [98, 146.83, 196, 293.66]]
    };
    const SCALE = [293.66, 349.23, 392, 440, 523.25, 587.33, 698.46, 880];
    // Welche Ebenen laufen in welchem Kapitel (0 bis 1)
    const SCENES = {
        mystic: { pad: 0.9, fizz: 0.6, bells: 1, bubbles: 1 },
        city:   { birds: 1, plops: 1 },
        ocean:  { ocean: 0.95 },
        stream: { stream: 0.75, plops: 1 },
        rain:   { rain: 0.85 },
        forest: { stream: 0.4, wind: 0.12, birds: 1, plops: 1 },
        ai:     { stream: 0.3, drone: 0.25, pulse: 1 },
        finale: { ocean: 0.5, pad: 0.6, bells: 0.6, birds: 1 }
    };

    const src = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(0, Math.random() * 3); return s; };
    const filt = (type, f, q = 0.7) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; };
    const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const lfo = (hz, depth, param) => { const o = ctx.createOscillator(); o.frequency.value = hz; const g = gain(depth); o.connect(g); g.connect(param); o.start(); };
    const layer = name => { const g = gain(0); g.connect(master); L[name] = g; return g; };

    function init() {
        if (ctx) return true;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        try { ctx = new AC(); } catch { return false; }
        master = gain(0);
        const comp = ctx.createDynamicsCompressor();
        master.connect(comp); comp.connect(ctx.destination);

        // Hall
        const len = Math.floor(ctx.sampleRate * 3), ir = ctx.createBuffer(2, len, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
            const d = ir.getChannelData(c);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
        }
        const conv = ctx.createConvolver(); conv.buffer = ir;
        rev = gain(0.6); rev.connect(conv); conv.connect(master);

        // Rauschen (weich, braun gemischt)
        const n = ctx.sampleRate * 4; noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
        const nd = noiseBuf.getChannelData(0); let b = 0;
        for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; nd[i] = clamp(w * 0.3 + b * 3, -1, 1); }

        // Meer
        { const out = layer('ocean'), lp = filt('lowpass', 520), g = gain(0.55);
          lfo(0.11, 260, lp.frequency); lfo(0.09, 0.4, g.gain);
          src().connect(lp); lp.connect(g); g.connect(out);
          const hi = filt('bandpass', 1800, 0.6), g2 = gain(0.06); lfo(0.09, 0.05, g2.gain);
          src().connect(hi); hi.connect(g2); g2.connect(out); }
        // Regen
        { const out = layer('rain'), hp = filt('highpass', 1000), lp = filt('lowpass', 9000), g = gain(0.3);
          src().connect(hp); hp.connect(lp); lp.connect(g); g.connect(out);
          const bp = filt('bandpass', 3500, 0.7), g2 = gain(0.12); src().connect(bp); bp.connect(g2); g2.connect(out); }
        // Bach
        { const out = layer('stream'), bp = filt('bandpass', 900, 0.8), g = gain(0.5);
          lfo(0.4, 300, bp.frequency); src().connect(bp); bp.connect(g); g.connect(out);
          const bp2 = filt('bandpass', 2400, 2), g2 = gain(0.16); lfo(0.83, 800, bp2.frequency);
          src().connect(bp2); bp2.connect(g2); g2.connect(out); }
        // Wind
        { const out = layer('wind'), bp = filt('bandpass', 380, 0.9), g = gain(0.5);
          lfo(0.07, 160, bp.frequency); lfo(0.13, 0.3, g.gain);
          src().connect(bp); bp.connect(g); g.connect(out); }
        // tiefes Brummen (Trockenheit, Technik)
        { const out = layer('drone');
          [73.42, 110].forEach((f, i) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
              const g = gain(0.22 - i * 0.06); lfo(0.17 + i * 0.05, 0.07, g.gain); o.connect(g); g.connect(out); o.start(); }); }
        // Labor-Zischen
        { const out = layer('fizz'), hp = filt('highpass', 6000), g = gain(0.05);
          lfo(0.3, 0.03, g.gain); src().connect(hp); hp.connect(g); g.connect(out); }
        // mystisches Pad
        { const out = layer('pad'), lp = filt('lowpass', 800, 0.5); lfo(0.05, 380, lp.frequency); lp.connect(out);
          const w = gain(0.5); out.connect(w); w.connect(rev);
          CHORDS.mystic[0].forEach(f => {
              const a = ctx.createOscillator(), c = ctx.createOscillator();
              a.type = 'sawtooth'; c.type = 'triangle'; a.frequency.value = f; c.frequency.value = f; a.detune.value = -7; c.detune.value = 6;
              const g = gain(0.045); a.connect(g); c.connect(g); g.connect(lp); a.start(); c.start(); pads.push([a, c]);
          }); }
        setInterval(tick, 120);
        document.addEventListener('visibilitychange', () => {
            if (!ctx) return;
            if (document.hidden) ctx.suspend(); else if (on) ctx.resume();
        });
        return true;
    }

    // Einzelner Ton mit Hüllkurve, optional gleitend
    function tone(f, dur, vol, type = 'sine', wet = 0.5, at = 0, f2 = null) {
        const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.setValueAtTime(f, t);
        if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur * 0.8);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(master);
        if (wet) { const w = gain(wet); g.connect(w); w.connect(rev); }
        o.start(t); o.stop(t + dur + 0.05);
    }
    // Rauschen mit gleitendem Filter (Wasserrauschen, Welle)
    function swoosh(dur, f0, f1, vol) {
        const t = ctx.currentTime, s = src(), bp = filt('bandpass', f0, 1.1), g = gain(0.0001);
        bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        s.connect(bp); bp.connect(g); g.connect(master);
        const w = gain(0.4); g.connect(w); w.connect(rev);
        s.stop(t + dur + 0.1);
    }

    // zufällige Ereignisse
    const bell = () => { const f = pick(SCALE); tone(f, 3.2, 0.1, 'sine', 0.8); tone(f * 2.01, 2.2, 0.035, 'sine', 0.8); tone(f * 3, 1.2, 0.015, 'sine', 0.8); };
    const bubble = () => { const f = 220 + Math.random() * 260; tone(f, 0.11, 0.05, 'sine', 0.3, 0, f * 2); if (Math.random() < 0.25) tone(1760 + Math.random() * 600, 0.6, 0.025, 'sine', 0.7); };
    const plop = () => { const f = 500 + Math.random() * 500; tone(f, 0.12, 0.06, 'sine', 0.4, 0, f * 0.45); };
    const bird = () => { const f = 2200 + Math.random() * 1400, n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) tone(f, 0.09, 0.035, 'sine', 0.25, i * 0.11, f * (i % 2 ? 0.8 : 1.35)); };
    const pulse = () => tone(pick([330, 392, 494, 587, 659]), 0.18, 0.04, 'triangle', 0.35);

    function changeChord() {
        const set = CHORDS[scene === 'finale' ? 'bright' : 'mystic'];
        chordI = (chordI + 1) % set.length;
        pads.forEach(([a, c], i) => { const f = set[chordI][i]; a.frequency.setTargetAtTime(f, ctx.currentTime, 1.4); c.frequency.setTargetAtTime(f, ctx.currentTime, 1.4); });
    }
    function tick() {
        if (!on || !ctx || ctx.state !== 'running') return;
        const sc = SCENES[scene] || {}, now = performance.now();
        const due = (k, a, b) => { if (now < (next[k] || 0)) return false; next[k] = now + a + Math.random() * (b - a); return true; };
        if (now > chordAt) { chordAt = now + 9000; changeChord(); }
        if (sc.bells && due('bell', 1800, 5200)) bell();
        if (sc.bubbles && due('bubble', 350, 1500)) bubble();
        if (sc.plops && dry < 0.6 && due('plop', 900, 3200)) plop();
        if (sc.birds && dry < 0.35 && due('bird', 2500, 7000)) bird();
        if (sc.pulse && due('pulse', 260, 520)) pulse();
    }
    function apply() {
        if (!ctx) return;
        const sc = SCENES[scene] || {}, t = ctx.currentTime;
        const g = { ocean: sc.ocean || 0, rain: sc.rain || 0, stream: sc.stream || 0, wind: sc.wind || 0, drone: sc.drone || 0, pad: sc.pad || 0, fizz: sc.fizz || 0 };
        if (scene === 'city') { g.stream = 0.45 * (1 - dry); g.wind = 0.15 + 0.85 * dry; g.drone = 0.7 * Math.max(0, dry - 0.35); }
        Object.keys(L).forEach(k => L[k].gain.setTargetAtTime(g[k], t, 0.9));
    }

    // Effekte bei Aktionen
    const FX = {
        tick: () => tone(880, 0.07, 0.05, 'triangle', 0.2),
        flip: () => { swoosh(0.18, 900, 2500, 0.05); tone(620, 0.08, 0.04, 'sine', 0.2, 0.06); },
        bell: () => [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 1.6, 0.07, 'sine', 0.7, i * 0.12)),
        found: () => [659.25, 783.99, 987.77, 1318.5].forEach((f, i) => tone(f, 1.4, 0.07, 'sine', 0.8, i * 0.09)),
        pop: n => { const k = Math.min(n || 0, 12); tone(520 + k * 45, 0.14, 0.09, 'sine', 0.35, 0, 900 + k * 70); },
        bad: () => tone(180, 0.35, 0.12, 'sawtooth', 0.1, 0, 70),
        wave: lvl => { swoosh(2 + (lvl || 1) * 0.4, 300, 2600, 0.22); [392, 523.25, 659.25, 783.99].forEach((f, i) => tone(f, 1.8, 0.07, 'sine', 0.8, 0.25 + i * 0.14)); },
        right: () => { tone(659.25, 0.5, 0.09, 'sine', 0.5); tone(880, 0.7, 0.09, 'sine', 0.5, 0.1); },
        wrong: () => tone(220, 0.5, 0.1, 'triangle', 0.3, 0, 150),
        drip: () => { tone(900, 0.12, 0.08, 'sine', 0.5, 0, 420); tone(1400, 0.25, 0.05, 'sine', 0.6, 0.12); },
        scan: () => tone(300, 1.6, 0.06, 'sawtooth', 0.4, 0, 1400),
        end: r => [392, 494, 587, 784].slice(0, 2 + (r || 0)).forEach((f, i) => tone(f, 1.2, 0.07, 'sine', 0.7, i * 0.13))
    };

    return {
        get on() { return on; },
        enable() {
            if (!init()) return false;
            on = true; ctx.resume(); apply();
            master.gain.setTargetAtTime(0.75, ctx.currentTime, 0.5);
            return true;
        },
        disable() {
            on = false;
            if (!ctx) return;
            master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
            setTimeout(() => { if (!on && ctx.state === 'running') ctx.suspend(); }, 900);
        },
        toggle() { if (on) this.disable(); else this.enable(); return on; },
        scene(n) { if (n === scene) return; scene = n; apply(); },
        setDry(v) { dry = v; apply(); },
        fx(name, a) {
            if (!on || !ctx || ctx.state !== 'running' || !FX[name]) return;
            try { FX[name](a); } catch { /* Ton ist nie wichtiger als die Seite */ }
        }
    };
})();

/* ================= Horizontales Scrollen ================= */
const track = $('#track');
const space = $('#space');
const panels = $$('.panel');
const navLinks = $$('#nav a');
const bgshift = $('.bgshift');
const chapNow = $('#chapNow');
const par = $$('[data-speed]');
let maxX = 0, cur = 0, lastCur = -1, offs = [], idx = -1;

function measure() {
    const vw = root.clientWidth;
    root.style.setProperty('--vw', (vw / 100) + 'px');
    maxX = Math.max(0, track.scrollWidth - vw);
    space.style.height = (maxX + window.innerHeight) + 'px';
    offs = panels.map(p => p.offsetLeft);
    lastCur = -1;
}
function onPanel(p) {
    const key = p.dataset.nav || p.id;
    navLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + key));
    panels.forEach(q => q.classList.toggle('cur', q === p));
    chapNow.textContent = p.dataset.chap || '';
    snd.scene(p.dataset.scene || 'ocean');
    snd.setDry(+p.dataset.dry || 0);
}
function frame() {
    requestAnimationFrame(frame);
    const tgt = clamp(window.scrollY, 0, maxX);
    cur = reduce ? tgt : lerp(cur, tgt, 0.11);
    if (Math.abs(tgt - cur) < 0.1) cur = tgt;
    if (cur === lastCur) return;
    lastCur = cur;
    track.style.transform = `translate3d(${-cur}px,0,0)`;
    root.style.setProperty('--wl', (maxX ? cur / maxX : 0).toFixed(4));
    bgshift.style.backgroundPositionX = `${-cur * 0.25}px`;
    if (!reduce) par.forEach(el => { el.style.translate = `${cur * parseFloat(el.dataset.speed)}px 0`; });
    let i = 0;
    offs.forEach((o, k) => { if (o <= cur + root.clientWidth * 0.5) i = k; });
    if (i !== idx) { idx = i; onPanel(panels[i]); }
}
function scrollToPanel(el, smooth = true) {
    window.scrollTo({ top: Math.min(el.offsetLeft, maxX), behavior: smooth ? 'smooth' : 'auto' });
}
measure();
new ResizeObserver(measure).observe(track);
window.addEventListener('resize', measure);
window.addEventListener('load', measure);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
cur = clamp(window.scrollY, 0, maxX);
requestAnimationFrame(frame);

// Der Browser darf den ausgeblendeten Bereich nicht selbst verschieben (z. B. bei Tab oder Klick auf versteckte Elemente)
const hwrap = $('.hwrap');
hwrap.addEventListener('scroll', () => { hwrap.scrollLeft = 0; hwrap.scrollTop = 0; });
document.addEventListener('focusin', e => {
    hwrap.scrollLeft = 0; hwrap.scrollTop = 0;
    if (!e.target.getBoundingClientRect || !e.target.closest('.panel')) return;
    const r = e.target.getBoundingClientRect(), vw = root.clientWidth;
    // Fokussiertes Element liegt außerhalb des Bildes: Seite dorthin scrollen
    if (r.left > vw - 24 || r.right < 24) window.scrollTo({ top: clamp(cur + r.left - vw * 0.15, 0, maxX), behavior: 'smooth' });
});
// Seitliches Scrollen (Trackpad) und Pfeiltasten
window.addEventListener('wheel', e => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); window.scrollBy(0, e.deltaX); }
}, { passive: false });
let keyBuf = '';
window.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag !== 'input' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        window.scrollBy({ top: (e.key === 'ArrowRight' ? 1 : -1) * root.clientWidth * 0.6, behavior: 'smooth' });
    }
    if (e.key.length === 1) {
        keyBuf = (keyBuf + e.key.toLowerCase()).slice(-5);
        if (keyBuf === 'regen') rain();
    }
});
// Navigation
$$('a[href^="#"]').forEach(a => a.addEventListener('click', e => {
    const t = $(a.getAttribute('href'));
    if (t && panels.includes(t)) {
        e.preventDefault();
        scrollToPanel(t);
        history.replaceState(null, '', a.getAttribute('href'));
    }
}));
if (location.hash) {
    const p = $(location.hash);
    if (p && panels.includes(p)) setTimeout(() => { scrollToPanel(p, false); cur = clamp(window.scrollY, 0, maxX); }, 80);
}

/* ================= Ton-Knopf ================= */
(function soundUI() {
    const btn = $('#sndBtn'), hero = $('#sndHero'), label = $('#sndLabel');
    function paint() {
        document.body.classList.toggle('snd-on', snd.on);
        btn.setAttribute('aria-pressed', snd.on);
        label.textContent = snd.on ? 'Ton an' : 'Ton aus';
        hero.textContent = snd.on ? 'Ton ausschalten' : 'Ton einschalten';
    }
    [btn, hero].forEach(b => b.addEventListener('click', () => {
        const ok = snd.toggle();
        paint();
        if (ok) snd.fx('tick');
    }));
    paint();
})();
// leises Klicken bei Knöpfen mit Auswahl
document.addEventListener('click', e => { if (e.target.closest('.chip')) snd.fx('tick'); });

/* ================= Blasen, Wellen, Einblenden, Zählen ================= */
(function bubbles() {
    const box = $('#bubbles');
    for (let i = 0; i < 14; i++) {
        const s = document.createElement('span');
        const size = 8 + Math.random() * 34;
        s.style.cssText = `left:${Math.random() * 100}%;width:${size}px;height:${size}px;animation-duration:${14 + Math.random() * 18}s;animation-delay:${-Math.random() * 30}s;opacity:${0.25 + Math.random() * 0.4}`;
        box.appendChild(s);
    }
})();
document.addEventListener('pointerdown', e => {
    if (reduce) return;
    const r = document.createElement('span');
    r.className = 'ripple';
    r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 850);
});
$$('.rv').forEach(el => {
    const io = seen(el, v => { if (v) { el.classList.add('in'); io.unobserve(el); } }, 0.15);
});
$$('.num[data-count]').forEach(el => {
    let done = false;
    seen(el, v => {
        if (!v || done) return;
        done = true;
        const end = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), suf = el.dataset.suffix || '';
        const t0 = performance.now();
        (function step(t) {
            const k = clamp((t - t0) / 1600), e = 1 - Math.pow(1 - k, 3);
            el.textContent = (end * e).toLocaleString('de-DE', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + suf;
            if (k < 1) requestAnimationFrame(step);
        })(t0);
    }, 0.3);
});
// 3D-Neigung bei Mausbewegung
$$('.tilt').forEach(el => {
    el.addEventListener('pointermove', e => {
        if (e.pointerType === 'touch') return;
        const r = el.getBoundingClientRect();
        el.style.setProperty('--ry', ((e.clientX - r.left) / r.width - 0.5) * 18 + 'deg');
        el.style.setProperty('--rx', -((e.clientY - r.top) / r.height - 0.5) * 18 + 'deg');
    });
    el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
});
// Flip-Karten
$$('.flip').forEach(el => {
    const toggle = () => { el.classList.toggle('on'); el.setAttribute('aria-pressed', el.classList.contains('on')); snd.fx('flip'); };
    el.addEventListener('click', toggle);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
});

/* ================= Prolog: 3D-Wassermolekül ================= */
(function molecule() {
    const c = $('#mol'); if (!c) return;
    const S = fit(c), cap = $('#molCap');
    const D = 120, half = 52.25 * Math.PI / 180;
    const atoms = [
        { p: [0, -30, 0], r: 46, c: [255, 107, 107] },
        { p: [Math.sin(half) * D, Math.cos(half) * D - 30, 0], r: 30, c: [236, 247, 255] },
        { p: [-Math.sin(half) * D, Math.cos(half) * D - 30, 0], r: 30, c: [236, 247, 255] }
    ];
    const facts = [
        'Das Molekül ist gewinkelt: Zwischen den beiden Wasserstoffatomen liegen etwa 104,5°.',
        'Wegen der Winkelform ist Wasser ein Dipol. Darum löst es so viele Stoffe.',
        'In einem einzigen Tropfen stecken mehr als 10²¹ Wassermoleküle.',
        'Zwei Wasserstoffatome und ein Sauerstoffatom ergeben H₂O.'
    ];
    let fi = -1, vis = false, pulse = 0;
    const st = { rx: 0.25, ry: 0.6, vx: 0, vy: 0.008, drag: false };
    seen(c, v => { vis = v; });
    dragRotate(c, st, () => { pulse = 1; fi = (fi + 1) % facts.length; cap.textContent = facts[fi]; snd.fx('bell'); });
    (function loop(t) {
        requestAnimationFrame(loop);
        if (!vis || !S.w) return;
        if (!st.drag) {
            st.ry += st.vy; st.vy = lerp(st.vy, 0.008, 0.04);
            st.rx += st.vx; st.vx *= 0.9; st.rx = lerp(st.rx, 0.25, 0.02);
        }
        pulse *= 0.92;
        const { ctx, w, h } = S, k = Math.min(w, h) / 420;
        ctx.clearRect(0, 0, w, h);
        const bob = Math.sin(t / 700) * 6;
        const P = atoms.map(a => {
            const [x, y, z] = rot(a.p, st.rx, st.ry), f = 600 / (600 - z);
            return { x: w / 2 + x * f * k, y: h / 2 + (y + bob) * f * k, z, r: a.r * f * k * (1 + pulse * 0.15), f, c: a.c };
        });
        const items = [];
        [1, 2].forEach(i => items.push({ z: (P[0].z + P[i].z) / 2 - 1, bond: [P[0], P[i]] }));
        P.forEach(p => items.push({ z: p.z, atom: p }));
        items.sort((a, b) => a.z - b.z);
        items.forEach(it => {
            if (it.bond) {
                const [a, b] = it.bond;
                ctx.strokeStyle = 'rgba(190,225,240,.85)'; ctx.lineCap = 'round';
                ctx.lineWidth = 12 * k * ((a.f + b.f) / 2);
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            } else {
                const a = it.atom, [r, g, b] = a.c;
                const gr = ctx.createRadialGradient(a.x - a.r * 0.35, a.y - a.r * 0.35, a.r * 0.1, a.x, a.y, a.r);
                gr.addColorStop(0, `rgb(${Math.min(255, r + 70)},${Math.min(255, g + 70)},${Math.min(255, b + 70)})`);
                gr.addColorStop(0.55, `rgb(${r},${g},${b})`);
                gr.addColorStop(1, `rgb(${r * 0.45 | 0},${g * 0.45 | 0},${b * 0.5 | 0})`);
                ctx.fillStyle = gr;
                ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2); ctx.fill();
            }
        });
    })(0);
})();

/* ================= Kapitel 1: Linz, Tokio, Paris (je ein Slide) ================= */
(function staedte() {
    const up = s => s.charAt(0).toUpperCase() + s.slice(1);

    // Skylines: fester Startwert, damit sie bei jedem Laden gleich aussehen
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    function skyline(sel, s, x0, x1, make) {
        const el = $(sel); if (!el) return;
        seed = s;
        let x = x0, html = '';
        while (x < x1) { const b = make(x); html += b.html; x += b.w + 2 + rnd() * 3; }
        el.innerHTML = html;
    }
    skyline('#skyL', 7, 440, 1040, x => {
        const w = 20 + rnd() * 26, h = 40 + rnd() * 65;
        return { w, html: `<rect class="bld" x="${x.toFixed(1)}" y="${(420 - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>` };
    });
    skyline('#skyT', 11, 330, 1150, x => {
        const w = 14 + rnd() * 20, tall = rnd() < 0.3, h = 45 + rnd() * (tall ? 120 : 65), y = 420 - h;
        let html = `<rect class="bld" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`;
        if (h > 110) html += `<rect class="bld" x="${(x + w / 2 - 1).toFixed(1)}" y="${(y - 14).toFixed(1)}" width="2" height="14"/>`;
        return { w, html };
    });
    skyline('#skyP', 23, 0, 1200, x => {
        const w = 30 + rnd() * 22, h = 38 + rnd() * 26, y = 420 - h;
        return {
            w,
            html: `<rect style="fill:var(--wall)" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>` +
                `<rect style="fill:#5c6975" x="${(x + 2).toFixed(1)}" y="${(y - 7).toFixed(1)}" width="${(w - 4).toFixed(1)}" height="7"/>` +
                `<rect fill="rgba(0,0,0,.13)" x="${(x + 4).toFixed(1)}" y="${(y + h * 0.4).toFixed(1)}" width="${(w - 8).toFixed(1)}" height="3"/>`
        };
    });

    const CITY = {
        linz: {
            name: 'Linz', riv: 'die Donau', base: {},
            hint: 'Pöstlingberg, Dom, Brücke, Lentos, Ars Electronica Center und das Stahlwerk verraten dir, was Wasser für Linz bedeutet.',
            t14: 'Tag 14: Fabriken und Kraftwerke stehen still, denn sie brauchen Wasser zum Kühlen. Die Stadt leert sich.'
        },
        tokyo: {
            name: 'Tokio', riv: 'der Sumida',
            base: { sky1: [96, 86, 170], sky2: [255, 190, 170], sunc: [255, 105, 90], hill2: [70, 92, 130] },
            hint: 'Fuji, Tokyo Tower, Skytree, die Pagode von Sensō-ji und die Rainbow Bridge erzählen, was Wasser für Tokio bedeutet.',
            t14: 'Tag 14: Im Großraum Tokio leben mehr als 30 Millionen Menschen. Ohne Wasser stehen Züge, Fabriken und Kraftwerke still, und die Stadt leert sich.'
        },
        paris: {
            name: 'Paris', riv: 'die Seine',
            base: { sky1: [74, 112, 176], sky2: [255, 214, 150], sunc: [255, 226, 150] },
            hint: 'Eiffelturm, Notre-Dame, Arc de Triomphe, Louvre und die Seine-Brücken verraten dir, was Wasser für Paris bedeutet.',
            t14: 'Tag 14: Im Großraum Paris leben über 12 Millionen Menschen. Metro, Fabriken und Kraftwerke stehen still, und die Stadt leert sich.'
        }
    };
    const STAGES = [
        [0, c => `Logbuch · Alles normal in ${c.name}: Der Hahn läuft, ${c.riv} fließt. Was passiert, wenn das Wasser verschwindet?`],
        [1, () => 'Logbuch · Tag 1: Die Leitungen sind leer. Kein Kaffee, keine Dusche, keine Toilettenspülung. Getränkeregale leeren sich in Stunden.'],
        [3, () => 'Logbuch · Tag 3: Ohne Trinkwasser hält ein Mensch nur etwa drei Tage durch. Krankenhäuser können nichts mehr sterilisieren, die Feuerwehr nichts mehr löschen.'],
        [7, () => 'Logbuch · Tag 7: Felder und Gärten vertrocknen, Pflanzen welken. Höfe haben kein Wasser mehr für ihre Tiere.'],
        [14, c => 'Logbuch · ' + c.t14],
        [21, c => `Logbuch · Tag 21: ${up(c.riv)} ist ein Bett aus rissigem Boden. Die Bäume sind kahl, Staub liegt in den Gassen.`],
        [30, () => 'Logbuch · Tag 30: Stille. Das ist ein Gedankenspiel, aber für Menschen in Dürregebieten ist Wassermangel schon heute Alltag.']
    ];
    const LM = {
        // Linz
        post: ['Pöstlingbergkirche', 'Die Wallfahrtsbasilika thront auf dem Pöstlingberg und ist ein Wahrzeichen von Linz.', 'Der grüne Hang davor wird braun und staubig.'],
        dom: ['Neuer Dom', 'Mit Platz für rund 20.000 Menschen ist er die größte Kirche Österreichs.', 'Rund um den Dom ist es still: kein Brunnen, kein Café, kein Markt.'],
        lentos: ['Lentos Kunstmuseum', 'Das Museum liegt direkt an der Donau.', 'Statt Wasser sieht es jetzt auf rissigen Schlamm.'],
        ars: ['Ars Electronica Center', 'Das „Museum der Zukunft“ leuchtet abends in wechselnden Farben.', 'Auch Computer brauchen Wasser: Rechenzentren und Kraftwerke werden damit gekühlt. Das Licht erlischt.'],
        bruecke: ['Nibelungenbrücke', 'Sie verbindet die Linzer Innenstadt mit Urfahr.', 'Sie führt jetzt über ein leeres Flussbett.'],
        voest: ['voestalpine-Stahlwerk', 'Stahlproduktion braucht große Mengen Wasser, vor allem zum Kühlen.', 'Die Schlote rauchen nicht mehr: Ohne Kühlwasser steht die Produktion still.'],
        // Tokio
        fuji: ['Fuji', 'Mit 3.776 Metern ist der Fuji der höchste Berg Japans. Schmelzwasser und Regen speisen Quellen und Seen an seinem Fuß.', 'Der Schnee auf dem Gipfel ist weg. Ohne Schmelzwasser versiegen die Quellen am Fuß des Bergs.'],
        ttower: ['Tokyo Tower', 'Der 333 Meter hohe Turm wurde 1958 eröffnet. Er ist dem Eiffelturm nachempfunden und etwas höher als dieser.', 'Wo sonst Menschenmassen unter dem Turm flanieren, ist es still. Ohne Wasser kann in der Stadt kaum noch jemand arbeiten.'],
        skytree: ['Tokyo Skytree', 'Mit 634 Metern ist er der höchste Fernsehturm der Welt.', 'Der Fluss zu seinen Füßen ist ausgetrocknet. Der Turm ragt über ein leeres Flussbett.'],
        senso: ['Sensō-ji', 'Der älteste Tempel Tokios steht im Stadtteil Asakusa. Besucher reinigen sich vor dem Eintreten mit Wasser, ein altes Ritual.', 'Das Wasserbecken am Eingang ist leer. Das Ritual der Reinigung ist nicht mehr möglich.'],
        rainbow: ['Rainbow Bridge', 'Die Hängebrücke über die Bucht von Tokio verbindet Shibaura mit der Insel Odaiba und wird nachts beleuchtet.', 'Unter der Brücke liegt nun trockener Meeresboden.'],
        // Paris
        eiffel: ['Eiffelturm', 'Der etwa 330 Meter hohe Turm wurde 1889 für die Weltausstellung gebaut und steht direkt an der Seine.', 'Zu seinen Füßen liegt nur noch ein trockenes Flussbett. Die Touristen bleiben weg.'],
        notre: ['Notre-Dame', 'Die gotische Kathedrale steht auf der Île de la Cité mitten in der Seine. Nach dem Brand 2019 wurde sie wieder aufgebaut.', 'Die Insel liegt auf trockenem Grund. Ohne Wasser wäre ein Brand wie 2019 kaum zu löschen.'],
        arc: ['Arc de Triomphe', 'Der Triumphbogen ist rund 50 Meter hoch. Napoleon gab ihn 1806 in Auftrag, 1836 war er fertig. Zwölf Straßen laufen sternförmig auf ihn zu.', 'Der Kreisverkehr ist leer, die Stadt wirkt wie ausgestorben.'],
        louvre: ['Louvre', 'Das meistbesuchte Museum der Welt. Die Glaspyramide im Hof wurde 1989 eröffnet.', 'Die Wasserbecken rund um die Pyramide sind leer, und auch das größte Museum braucht Wasser für Klimaanlage und Brandschutz.'],
        pont: ['Pariser Brücken', 'Mehr als 30 Brücken queren die Seine in Paris.', 'Unter ihnen liegt trockener Boden. Die Ausflugsschiffe kommen nicht mehr durch.']
    };
    const BASE = {
        sky1: [42, 127, 176], sky2: [191, 233, 239], hill: [58, 130, 84], hill2: [40, 100, 110],
        grass: [72, 150, 86], leaf: [56, 140, 70], bed: [60, 78, 70], wall: [236, 226, 205],
        wall2: [176, 182, 188], bld: [124, 140, 150], sunc: [255, 244, 176], fuji: [96, 112, 160]
    };
    const DRYC = {
        sky1: [96, 52, 22], sky2: [222, 160, 92], hill: [112, 84, 52], hill2: [90, 70, 56],
        grass: [133, 96, 58], leaf: [120, 86, 50], bed: [100, 72, 48], wall: [205, 180, 145],
        wall2: [150, 128, 104], bld: [116, 90, 66], sunc: [255, 140, 50], fuji: [128, 96, 72]
    };

    function initCity(panel) {
        const cfg = CITY[panel.dataset.city]; if (!cfg) return;
        const scene = $('.scene', panel), slider = $('.days', panel), out = $('.daysOut', panel);
        const stage = $('.stage', panel), info = $('.lm-info', panel), play = $('.play', panel);
        const base = Object.assign({}, BASE, cfg.base);
        let curLM = null, dry = 0, raf = 0;

        function setInfo(title, text, dryNote) {
            info.innerHTML = '';
            const t = document.createElement('strong'); t.textContent = title; info.appendChild(t);
            const a = document.createElement('span'); a.textContent = text; info.appendChild(a);
            if (dryNote) { const b = document.createElement('span'); b.className = 'dry'; b.textContent = dryNote; info.appendChild(b); }
        }
        function showLM() {
            if (!curLM) { setInfo('Tippe auf Wahrzeichen', cfg.hint); return; }
            const d = LM[curLM];
            setInfo(d[0], d[1], dry > 0.5 ? d[2] : '');
        }
        function update(v = +slider.value) {
            dry = clamp(v / 30);
            const d = Math.round(v);
            out.textContent = d === 0 ? 'Heute' : (d === 1 ? '1 Tag' : d + ' Tagen');
            let s = STAGES[0];
            STAGES.forEach(st => { if (d >= st[0]) s = st; });
            stage.textContent = s[1](cfg);
            scene.style.setProperty('--dry', dry.toFixed(3));
            scene.style.setProperty('--glow', clamp(1 - dry * 2).toFixed(3));
            scene.style.setProperty('--smoke', clamp(1 - dry * 1.6).toFixed(3));
            Object.keys(BASE).forEach(k => {
                scene.style.setProperty('--' + k, `rgb(${base[k].map((x, i) => Math.round(lerp(x, DRYC[k][i], dry))).join(',')})`);
            });
            panel.dataset.dry = dry.toFixed(3);
            if (panel.classList.contains('cur')) snd.setDry(dry);
            showLM();
        }
        function stopPlay() {
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
            play.textContent = +slider.value >= 30 ? 'Nochmal von vorn' : 'Zeit vorspulen';
        }
        play.addEventListener('click', () => {
            if (raf) { stopPlay(); return; }
            if (+slider.value >= 30) { slider.value = 0; update(0); }
            const v0 = +slider.value, t0 = performance.now();
            play.textContent = 'Pause';
            (function step(t) {
                const v = Math.min(30, v0 + (t - t0) / 1000 * 2.4);
                slider.value = Math.round(v);
                update(v);
                if (v < 30) raf = requestAnimationFrame(step); else { raf = 0; stopPlay(); }
            })(t0);
        });
        slider.addEventListener('input', () => { if (raf) stopPlay(); update(); });
        $$('.lm', scene).forEach(g => {
            const choose = () => { curLM = g.dataset.lm; showLM(); snd.fx('tick'); };
            g.addEventListener('click', choose);
            g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
        });
        update();
    }
    $$('.panel.ohne').forEach(initCity);
})();

/* ================= Kapitel 2: Bedeutung (Chips) ================= */
(function story() {
    const big = $('#storyBig'), txt = $('#storyText'), chips = $$('[data-step]');
    if (!big) return;
    const data = [
        ['71 %', 'der Erdoberfläche', 'sind von Wasser bedeckt. Es reguliert unser Klima, transportiert Nährstoffe und ist Lebensraum für Millionen Arten.'],
        ['60 %', 'des menschlichen Körpers', 'bestehen aus Wasser. Unser Gehirn sogar zu etwa 75 %. Schon 2 % Flüssigkeitsverlust machen müde und unkonzentriert.'],
        ['3 Tage', 'so lange', 'überlebt ein Mensch ohne Wasser. Auch Landwirtschaft, Industrie und Wasserkraft stehen ohne Wasser still.']
    ];
    let i = -1, auto = true, vis = false;
    function set(n) {
        i = n;
        chips.forEach((c, k) => c.classList.toggle('on', k === n));
        big.textContent = data[n][0];
        big.classList.remove('pop'); void big.offsetWidth; big.classList.add('pop');
        txt.innerHTML = '';
        const s = document.createElement('strong'); s.textContent = data[n][1];
        txt.appendChild(s); txt.appendChild(document.createTextNode(data[n][2]));
    }
    chips.forEach((c, k) => c.addEventListener('click', () => { auto = false; set(k); }));
    seen(big, v => { vis = v; });
    set(0);
    setInterval(() => { if (auto && vis) set((i + 1) % data.length); }, 4500);
})();

/* ================= Kapitel 3: 3D-Globus ================= */
(function globe() {
    const c = $('#globe'); if (!c) return;
    const S = fit(c), txt = $('#globeText'), chips = $$('[data-mode]');
    const N = 2600, pts = [], vals = [];
    for (let i = 0; i < N; i++) {
        const y = 1 - 2 * (i + 0.5) / N, r = Math.sqrt(1 - y * y), th = i * 2.399963;
        const x = Math.cos(th) * r, z = Math.sin(th) * r;
        const n = Math.sin(x * 2.1 + 1) * Math.cos(y * 2.7) + Math.sin(z * 3.3 + x * 1.7) * 0.7 + Math.cos(y * 4.1 + z * 2.3) * 0.4;
        pts.push([x, y, z]); vals.push(n);
    }
    const sorted = [...vals].sort((a, b) => a - b);
    const thr = sorted[Math.floor(N * 0.71)];         // untere 71 % = Wasser
    const land = vals.map(v => v >= thr);
    let wi = 0;
    const u = pts.map((_, i) => land[i] ? 1 : ((wi++ * 0.6180339887) % 1)); // gleichmäßig verteilte Rangwerte
    const texts = [
        '71 % der Erdoberfläche sind Wasser. Hier siehst du jeden Wasserpunkt.',
        'Nur 2,5 % des Wassers sind Süßwasser, und das meiste davon ist in Eis und Gletschern gebunden.',
        'Nur etwa 0,3 % des gesamten Wassers sind als Trinkwasser leicht zugänglich: die paar leuchtenden Punkte.'
    ];
    let mode = 0, vis = false;
    const st = { rx: 0.35, ry: 0, vx: 0, vy: 0.004, drag: false };
    function setMode(m) {
        mode = m; txt.textContent = texts[m];
        chips.forEach((b, k) => b.classList.toggle('on', k === m));
    }
    chips.forEach((b, k) => b.addEventListener('click', () => setMode(k)));
    setMode(0);
    seen(c, v => { vis = v; });
    dragRotate(c, st, null);
    (function loop() {
        requestAnimationFrame(loop);
        if (!vis || !S.w) return;
        if (!st.drag) {
            st.ry += st.vy; st.vy = lerp(st.vy, 0.004, 0.03);
            st.rx += st.vx; st.vx *= 0.9; st.rx = lerp(st.rx, 0.35, 0.01);
        }
        const { ctx, w, h } = S, R = Math.min(w, h) * 0.42, cx = w / 2, cy = h / 2;
        ctx.clearRect(0, 0, w, h);
        const g = ctx.createRadialGradient(cx, cy, R * 0.8, cx, cy, R * 1.25);
        g.addColorStop(0, 'rgba(95,212,214,.28)'); g.addColorStop(1, 'rgba(95,212,214,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(3,26,43,.55)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

        const lim = mode === 0 ? 2 : (mode === 1 ? 0.025 : 0.003);
        const groups = { back: [], dim: [], water: [], landF: [], hot: [] };
        for (let i = 0; i < N; i++) {
            const [x, y, z] = rot(pts[i], st.rx, st.ry);
            const p = [cx + x * R, cy + y * R, z];
            if (z < 0) { groups.back.push(p); continue; }
            if (land[i]) groups.landF.push(p);
            else if (u[i] < lim) (mode === 0 ? groups.water : groups.hot).push(p);
            else groups.dim.push(p);
        }
        const dots = (arr, color, size, glow) => {
            ctx.fillStyle = color; ctx.beginPath();
            arr.forEach(p => { const s = size * (0.7 + p[2] * 0.5); ctx.moveTo(p[0] + s, p[1]); ctx.arc(p[0], p[1], s, 0, Math.PI * 2); });
            ctx.fill();
            if (glow) { ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); arr.forEach(p => { ctx.moveTo(p[0] + size * 3.2, p[1]); ctx.arc(p[0], p[1], size * 3.2, 0, Math.PI * 2); }); ctx.fill(); }
        };
        const k = R / 200;
        dots(groups.back, 'rgba(95,212,214,.10)', 1.1 * k);
        dots(groups.dim, mode === 0 ? 'rgba(95,212,214,.9)' : 'rgba(95,212,214,.16)', 1.6 * k);
        dots(groups.water, 'rgba(95,212,214,.95)', 1.7 * k);
        dots(groups.landF, mode === 0 ? 'rgba(150,215,130,.95)' : 'rgba(150,215,130,.25)', 1.7 * k);
        dots(groups.hot, '#ffffff', (mode === 2 ? 4.2 : 2.6) * k, true);
    })();
})();

/* ================= Kapitel 5: Regenfang mit Belohnung ================= */
(function game() {
    const c = $('#game'); if (!c) return;
    const S = fit(c);
    const ov = $('#gOverlay'), msg = $('#gMsg'), btn = $('#gStart');
    const elS = $('#gScore'), elT = $('#gTime'), elB = $('#gBest');
    const badgeEls = $$('#badges li');
    const MILESTONES = [12, 28, 45];
    const WAVE_NAMES = ['Kleine Welle', 'Große Welle', 'Flutwelle'];
    const RANKS = ['Regentropfen', 'Bachwächter', 'Flusshüter', 'Ozeanhüter'];
    let best = store.get('wasser.catchBest', 0); elB.textContent = best;
    let rankBest = store.get('wasser.rank', 0);
    let run = false, score = 0, peak = 0, time = 40, drops = [], rings = [], bx = 0.5, spawn = 0, shake = 0, vis = false, last = 0, ms = 0, combo = 0;

    function paintBadges() { badgeEls.forEach((li, i) => li.classList.toggle('got', rankBest >= i + 1)); }
    paintBadges();

    seen(c, v => { vis = v; });
    const move = e => { const r = c.getBoundingClientRect(); bx = clamp((e.clientX - r.left) / r.width); };
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerdown', move);
    function start() {
        run = true; score = 0; peak = 0; time = 40; drops = []; rings = []; spawn = 0; ms = 0; combo = 0;
        ov.classList.add('hide'); elS.textContent = 0; elT.textContent = 40;
        snd.fx('tick');
    }
    function reward(level) {
        waveFX(level + 1);
        snd.fx('wave', level + 1);
        say(`${WAVE_NAMES[level]}! ${MILESTONES[level]} Liter gefangen.`, 3800);
    }
    function end() {
        run = false;
        if (score > best) { best = score; store.set('wasser.catchBest', best); elB.textContent = best; }
        let r = 0;
        MILESTONES.forEach((m, i) => { if (peak >= m) r = i + 1; });
        msg.textContent = `Zeit um! ${score} Liter gefangen. Rang: ${RANKS[r]}.`;
        if (r > rankBest) {
            rankBest = r; store.set('wasser.rank', r); paintBadges();
            setTimeout(() => say(`Neues Abzeichen: ${RANKS[r]}!`, 4500), 600);
        }
        snd.fx('end', r);
        btn.textContent = 'Nochmal';
        ov.classList.remove('hide');
    }
    btn.addEventListener('click', start);
    function drop(ctx, x, y, r, color) {
        ctx.fillStyle = color; ctx.beginPath();
        ctx.moveTo(x, y - r * 1.7);
        ctx.quadraticCurveTo(x + r * 1.2, y + r * 0.1, x, y + r);
        ctx.quadraticCurveTo(x - r * 1.2, y + r * 0.1, x, y - r * 1.7);
        ctx.fill();
    }
    (function loop(t) {
        requestAnimationFrame(loop);
        if (!vis || !S.w) { last = t; return; }
        const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
        const { ctx, w, h } = S;
        const bw = clamp(w * 0.14, 70, 120), bh = 50, by = h - bh - 12, bxp = bx * w;
        if (run) {
            time -= dt; spawn -= dt;
            if (spawn <= 0) {
                spawn = Math.max(0.26, 0.7 - (40 - time) * 0.011);
                drops.push({ x: 20 + Math.random() * (w - 40), y: -20, v: 140 + Math.random() * 90 + (40 - time) * 3, dirty: Math.random() < 0.22, r: 9 + Math.random() * 3 });
            }
            drops = drops.filter(d => {
                d.y += d.v * dt;
                if (d.y + d.r > by && d.y < by + bh * 0.4 && Math.abs(d.x - bxp) < bw / 2 - 2) {
                    if (d.dirty) { score = Math.max(0, score - 3); shake = 0.3; combo = 0; snd.fx('bad'); }
                    else { score++; combo++; snd.fx('pop', combo); }
                    peak = Math.max(peak, score);
                    rings.push({ x: d.x, y: by, r: 4, d });
                    elS.textContent = score;
                    while (ms < MILESTONES.length && score >= MILESTONES[ms]) { reward(ms); ms++; }
                    return false;
                }
                if (d.y >= h + 30) { if (!d.dirty) combo = 0; return false; }
                return true;
            });
            elT.textContent = Math.max(0, Math.ceil(time));
            if (time <= 0) end();
        }
        shake = Math.max(0, shake - dt);
        ctx.clearRect(0, 0, w, h);
        ctx.save();
        if (shake > 0) ctx.translate((Math.random() - 0.5) * 8, 0);
        drops.forEach(d => drop(ctx, d.x, d.y, d.r, d.dirty ? '#8a6a3a' : '#7fd6e6'));
        rings = rings.filter(r => {
            r.r += 90 * dt; const a = 1 - r.r / 40;
            ctx.strokeStyle = r.d.dirty ? `rgba(160,110,60,${a})` : `rgba(127,214,230,${a})`;
            ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.35, 0, 0, Math.PI * 2); ctx.stroke();
            return a > 0;
        });
        // Eimer
        const x0 = bxp - bw / 2, lvl = clamp(score / 45) * (bh - 8);
        ctx.fillStyle = 'rgba(95,212,214,.85)'; ctx.fillRect(x0 + 5, by + bh - 4 - lvl, bw - 10, lvl);
        ctx.strokeStyle = '#e8f6f7'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(x0, by); ctx.lineTo(x0 + 8, by + bh); ctx.lineTo(x0 + bw - 8, by + bh); ctx.lineTo(x0 + bw, by); ctx.stroke();
        ctx.beginPath(); ctx.arc(bxp, by, bw / 2, Math.PI, Math.PI * 2); ctx.globalAlpha = 0.35; ctx.stroke(); ctx.globalAlpha = 1;
        ctx.restore();
    })(0);
})();

/* ================= Kapitel 6: Wasserkreislauf ================= */
(function cycle() {
    const hs = $$('.hs'); if (!hs.length) return;
    const title = $('#cycleTitle'), text = $('#cycleText');
    const data = [
        ['1 · Verdunstung', 'Die Sonne erwärmt Meere, Seen und Pflanzen. Wasser steigt als unsichtbarer Dampf auf. Pro Jahr verdunsten weltweit rund 500.000 Kubikkilometer.'],
        ['2 · Wolkenbildung', 'In der Höhe kühlt der Dampf ab und kondensiert zu winzigen Tröpfchen. Sie bilden Wolken.'],
        ['3 · Niederschlag', 'Die Tröpfchen wachsen, werden schwer und fallen als Regen, Schnee oder Hagel.'],
        ['4 · Abfluss', 'Das Wasser versickert, speist das Grundwasser und fließt über Bäche und Flüsse zurück ins Meer. Der Kreislauf beginnt von vorn.']
    ];
    function set(k) {
        hs.forEach((h, i) => h.classList.toggle('on', i === k));
        $$('[data-for]').forEach(el => el.classList.toggle('hl', +el.dataset.for === k + 1));
        title.textContent = data[k][0]; text.textContent = data[k][1];
    }
    hs.forEach(h => {
        const choose = () => { set(+h.dataset.k); snd.fx('drip'); };
        h.addEventListener('click', choose);
        h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
    });
    set(0);
})();

/* ================= Kapitel 8: Duell, Karte anklicken ================= */
(function duel() {
    const cardA = $('#dA'), cardB = $('#dB'); if (!cardA) return;
    const items = [
        ['1 Blatt Papier (A4)', 10], ['1 Tomate', 13], ['1 Tasse Tee', 30], ['1 Scheibe Brot', 40],
        ['1 Apfel', 70], ['1 Tasse Kaffee', 140], ['1 Glas Orangensaft', 170], ['1 Ei', 200],
        ['1 kg Kartoffeln', 290], ['1 Liter Milch', 1000], ['1 kg Brot', 1600], ['1 Burger', 2400],
        ['1 kg Reis', 2500], ['1 Baumwoll-T-Shirt', 2700], ['1 kg Käse', 5000], ['1 Jeans', 8000],
        ['1 Smartphone', 12000], ['1 kg Rindfleisch', 15000], ['1 kg Schokolade', 17000]
    ].map(([n, v]) => ({ n, v }));
    const slots = [
        { btn: cardA, name: $('#dAName'), val: $('#dAVal') },
        { btn: cardB, name: $('#dBName'), val: $('#dBVal') }
    ];
    const sEl = $('#dStreak'), bEl = $('#dBest'), mEl = $('#dMsg');
    let pair = [], streak = 0, best = store.get('wasser.duelBest', 0), locked = false, timer = 0;
    bEl.textContent = best;

    function newRound() {
        let a, b, tries = 0;
        do { a = pick(items); b = pick(items); tries++; }
        while ((a === b || Math.max(a.v, b.v) / Math.min(a.v, b.v) < 1.3) && tries < 60);
        pair = [a, b];
        slots.forEach((s, i) => {
            s.name.textContent = pair[i].n; s.val.textContent = '?';
            s.btn.classList.remove('more', 'wrong'); s.btn.disabled = false;
        });
        mEl.textContent = ''; locked = false;
    }
    function countTo(el, to) {
        const t0 = performance.now();
        (function step(t) {
            const k = clamp((t - t0) / 700), e = 1 - Math.pow(1 - k, 3);
            el.textContent = fmt(Math.round(to * e));
            if (k < 1) requestAnimationFrame(step);
        })(t0);
    }
    // Klick auf eine Karte = "diese braucht mehr"
    function choose(i) {
        if (locked) return; locked = true;
        const win = pair[0].v > pair[1].v ? 0 : 1;
        slots.forEach((s, k) => { countTo(s.val, pair[k].v); s.btn.disabled = true; });
        slots[win].btn.classList.add('more');
        if (i === win) {
            streak++;
            if (streak > best) { best = streak; store.set('wasser.duelBest', best); bEl.textContent = best; }
            mEl.textContent = 'Richtig!';
            snd.fx('right');
            timer = setTimeout(newRound, 2000);
        } else {
            slots[i].btn.classList.add('wrong');
            mEl.textContent = `Leider falsch. Deine Serie endet bei ${streak}.`;
            streak = 0;
            snd.fx('wrong');
            timer = setTimeout(newRound, 2800);
        }
        sEl.textContent = streak;
    }
    slots.forEach((s, i) => s.btn.addEventListener('click', () => choose(i)));
    newRound();
})();

/* ================= Kapitel 9: KI, Leck-Detektiv ================= */
(function leaks() {
    const svg = $('#pipes'); if (!svg) return;
    const pipes = ['M60 70H540', 'M140 70V330', 'M300 70V330', 'M460 70V330', 'M140 200H460', 'M60 330H540'];
    const spots = [[220, 70], [140, 150], [460, 130], [380, 200], [300, 280], [500, 330]];
    $('#pipeLayer').innerHTML = pipes.map(d => `<path class="pipe" d="${d}"/>`).join('') + pipes.map(d => `<path class="flowline" d="${d}"/>`).join('');
    $('#leakLayer').innerHTML = spots.map(([x, y]) =>
        `<g class="leak" tabindex="0" role="button" aria-label="Möglicher Leckpunkt" transform="translate(${x},${y})"><circle class="hit" r="22"/><circle class="halo" r="12"/><path class="drip" d="M0 6 q5 8 0 12 q-5 -4 0 -12z"/><path class="ok" d="M-8 0 l6 7 l10 -12"/></g>`).join('');
    const ls = $$('.leak', svg), total = ls.length;
    const scan = $('#scanBtn'), msg = $('#leakMsg'), bar = $('#lossBar'), cnt = $('#leakCnt');
    let fixed = 0;
    function upd() {
        cnt.textContent = `${fixed} / ${total}`;
        bar.style.width = ((total - fixed) / total * 100) + '%';
        if (fixed === total) msg.textContent = 'Netz dicht! Genau so suchen echte KI-Systeme: Sie werten Druck- und Geräuschdaten aus und melden verdächtige Stellen.';
    }
    ls.forEach(l => {
        const fix = () => {
            if (l.classList.contains('fixed')) return;
            l.classList.add('fixed'); fixed++; upd(); snd.fx('drip');
            if (fixed < total) msg.textContent = `Leck repariert! Noch ${total - fixed} offen.`;
        };
        l.addEventListener('click', fix);
        l.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fix(); } });
    });
    scan.addEventListener('click', () => {
        svg.classList.remove('scanning'); void svg.getBoundingClientRect(); svg.classList.add('scanning');
        scan.disabled = true; msg.textContent = 'KI-Scan läuft …'; snd.fx('scan');
        setTimeout(() => {
            svg.classList.remove('scanning'); svg.classList.add('revealed'); scan.disabled = false;
            const left = total - fixed;
            msg.textContent = left ? `Der Scan hat ${left} undichte Stellen markiert. Klicke sie an, um sie zu reparieren.` : 'Alles dicht, nichts zu finden.';
        }, 1800);
    });
    $('#leakReset').addEventListener('click', () => {
        ls.forEach(l => l.classList.remove('fixed'));
        svg.classList.remove('revealed', 'scanning'); fixed = 0; upd();
        msg.textContent = 'Suche tropfende Stellen und klicke sie an.';
    });
    upd();
})();

/* ================= Kapitel 10: 3D-Würfel ================= */
(function cube() {
    const scene = $('#cubeScene'), cube = $('#cube'); if (!cube) return;
    const st = { rx: -0.35, ry: 0.6, vx: 0, vy: 0.005, drag: false };
    let vis = false;
    seen(scene, v => { vis = v; });
    dragRotate(scene, st, null, false);
    (function loop() {
        requestAnimationFrame(loop);
        if (!vis) return;
        if (!st.drag) { st.ry += st.vy; st.vy = lerp(st.vy, 0.005, 0.03); st.rx += st.vx; st.vx *= 0.92; }
        cube.style.transform = `rotateX(${st.rx}rad) rotateY(${st.ry}rad)`;
    })();
})();

/* ================= Regen-Effekt ================= */
function rain(ms = 6000) {
    if (reduce) return;
    const c = document.createElement('canvas');
    c.className = 'rain';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    c.width = W * dpr; c.height = H * dpr;
    document.body.appendChild(c);
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ds = Array.from({ length: 180 }, () => ({ x: Math.random() * W, y: Math.random() * H, l: 10 + Math.random() * 18, v: 600 + Math.random() * 500 }));
    const t0 = performance.now(); let last = t0;
    (function step(t) {
        const dt = Math.min(0.05, (t - last) / 1000); last = t;
        const k = t - t0;
        ctx.clearRect(0, 0, W, H);
        ctx.strokeStyle = 'rgba(127,214,230,.7)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.globalAlpha = clamp(Math.min(k / 500, (ms - k) / 800));
        ctx.beginPath();
        ds.forEach(d => {
            d.y += d.v * dt; d.x -= d.v * 0.12 * dt;
            if (d.y > H) { d.y = -20; d.x = Math.random() * W; }
            ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + d.l * 0.12, d.y - d.l);
        });
        ctx.stroke();
        if (k < ms) requestAnimationFrame(step); else c.remove();
    })(t0);
}

/* ================= Belohnung: Welle spült über den Bildschirm ================= */
function waveFX(level = 1) {
    if (reduce) return;
    const c = document.createElement('canvas');
    c.className = 'wavefx';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    c.width = W * dpr; c.height = H * dpr;
    document.body.appendChild(c);
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dur = 1900 + level * 450, band = W * (0.55 + level * 0.12), t0 = performance.now();
    const bubs = Array.from({ length: 40 + level * 30 }, () => ({ y: Math.random() * H, o: Math.random(), s: 2 + Math.random() * 6, p: Math.random() * 6 }));
    (function step(t) {
        const k = clamp((t - t0) / dur), e = k * k * (3 - 2 * k);
        const lead = -60 + e * (W + band + 120), tail = lead - band, ph = t / 220;
        ctx.clearRect(0, 0, W, H);
        const edgeL = y => lead + Math.sin(y * 0.018 + ph) * 38 + Math.sin(y * 0.045 - ph * 1.4) * 16;
        const edgeT = y => tail + Math.sin(y * 0.015 - ph * 0.8) * 30 + Math.sin(y * 0.04 + ph) * 12;
        ctx.beginPath();
        for (let y = 0; y <= H + 8; y += 8) { const x = edgeL(y); if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        for (let y = H + 8; y >= 0; y -= 8) ctx.lineTo(edgeT(y), y);
        ctx.closePath();
        const g = ctx.createLinearGradient(tail, 0, lead, 0);
        g.addColorStop(0, 'rgba(95,212,214,0)'); g.addColorStop(0.55, 'rgba(95,212,214,0.5)'); g.addColorStop(1, 'rgba(60,160,210,0.78)');
        ctx.fillStyle = g; ctx.fill();
        // Schaumkante
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        [[8, 0.55], [3, 0.95]].forEach(([lw, a]) => {
            ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = lw; ctx.beginPath();
            for (let y = 0; y <= H + 8; y += 8) { const x = edgeL(y); if (y === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
            ctx.stroke();
        });
        // Bläschen
        ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.5;
        bubs.forEach(b => {
            const x = lerp(tail, lead, b.o), y = b.y + Math.sin(ph + b.p) * 10;
            ctx.beginPath(); ctx.arc(x, y, b.s, 0, Math.PI * 2); ctx.stroke();
        });
        if (k < 1) requestAnimationFrame(step); else c.remove();
    })(t0);
}

/* ================= Versteckte Tropfen ================= */
(function secrets() {
    const FACTS = [
        'Mpemba-Effekt: Unter bestimmten Bedingungen scheint warmes Wasser schneller zu gefrieren als kaltes. Die Forschung diskutiert das noch.',
        'Wasser ist bei etwa 4 °C am dichtesten. Darum schwimmt Eis oben und Seen frieren nicht von unten zu.',
        'Eine einzelne Quellwolke kann mehrere hundert Tonnen Wasser enthalten und schwebt trotzdem.',
        'Das Wasser auf der Erde kreist seit Milliarden Jahren im Kreislauf. Du trinkst im Prinzip dasselbe Wasser wie die Dinosaurier.',
        'Am Tripelpunkt (0,01 °C) kann Wasser gleichzeitig fest, flüssig und gasförmig sein.',
        'Die Donau, an der Linz liegt, fließt durch zehn Länder und mündet ins Schwarze Meer.',
        'Babys bestehen zu rund 75 % aus Wasser, Erwachsene zu etwa 60 %.',
        'Rund 70 % des Süßwassers der Erde sind in Eis und Gletschern gebunden.'
    ];
    const TOTAL = FACTS.length;
    let found = new Set(store.get('wasser.found', []));
    const hud = $('#hudCount'), coll = $('#collection');
    function render() {
        hud.textContent = `${found.size} / ${TOTAL}`;
        coll.innerHTML = '';
        FACTS.forEach((f, i) => {
            const li = document.createElement('li');
            const got = found.has(i + 1);
            li.className = got ? 'got' : 'miss';
            li.textContent = got ? f : `Tropfen ${i + 1}: noch nicht gefunden`;
            coll.appendChild(li);
        });
        document.body.classList.toggle('all', found.size === TOTAL);
        $$('.secret-drop').forEach(b => b.classList.toggle('found', found.has(+b.dataset.id)));
    }
    $$('.secret-drop').forEach(b => b.addEventListener('click', e => {
        e.stopPropagation();
        const id = +b.dataset.id;
        if (found.has(id)) return;
        found.add(id); store.set('wasser.found', [...found]); render();
        snd.fx('found');
        say(`Tropfen ${found.size} von ${TOTAL}: ${FACTS[id - 1]}`);
        if (found.size === TOTAL) setTimeout(() => { say('Alle Tropfen gefunden! Im letzten Kapitel wartet ein Bonus.'); rain(); waveFX(3); snd.fx('wave', 3); }, 7000);
    }));
    $('#resetDrops').addEventListener('click', () => { found = new Set(); store.set('wasser.found', []); render(); say('Alle Tropfen sind wieder versteckt. Viel Spaß beim Suchen!'); });
    $('#backTop').addEventListener('click', () => scrollToPanel(panels[0]));
    // Logo: fünfmal schnell klicken
    let clicks = 0, ct;
    $('#logo').addEventListener('click', () => {
        clicks++; clearTimeout(ct); ct = setTimeout(() => { clicks = 0; }, 1800);
        if (clicks >= 5) { clicks = 0; rain(); say('Du hast den Regen gerufen!'); }
    });
    render();
})();

})();
