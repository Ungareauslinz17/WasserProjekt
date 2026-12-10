(() => {
'use strict';

/* ================= Helfer ================= */
const root = document.documentElement;
root.classList.add('js');
const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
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

/* ================= Horizontales Scrollen ================= */
const track = $('#track');
const space = $('#space');
const panels = $$('.panel');
const navLinks = $$('#nav a');
const bgshift = $('.bgshift');
const par = $$('[data-speed]');
let maxX = 0, cur = 0, lastCur = -1, offs = [];

function measure() {
    const vw = root.clientWidth;
    root.style.setProperty('--vw', (vw / 100) + 'px');
    maxX = Math.max(0, track.scrollWidth - vw);
    space.style.height = (maxX + window.innerHeight) + 'px';
    offs = panels.map(p => p.offsetLeft);
    lastCur = -1;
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
    let idx = 0;
    offs.forEach((o, i) => { if (o <= cur + root.clientWidth * 0.5) idx = i; });
    const id = panels[idx].id;
    navLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + id));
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
    const toggle = () => { el.classList.toggle('on'); el.setAttribute('aria-pressed', el.classList.contains('on')); };
    el.addEventListener('click', toggle);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
});

/* ================= Hero: 3D-Wassermolekül ================= */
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
    dragRotate(c, st, () => { pulse = 1; fi = (fi + 1) % facts.length; cap.textContent = facts[fi]; });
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

/* ================= Welt ohne Wasser: Linz, Tokio, Paris ================= */
(function stadt() {
    const scene = $('#scene'); if (!scene) return;
    const slider = $('#days'), out = $('#daysOut'), stage = $('#stageText'), info = $('#lmInfo');
    const intro = $('#ohnePText'), svg = $('svg', scene);
    const tabs = $$('#cityTabs [data-city]'), groups = $$('.cg', scene);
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
    skyline('#city', 7, 440, 1040, x => {
        const w = 20 + rnd() * 26, h = 40 + rnd() * 65;
        return { w, html: `<rect class="bld" x="${x.toFixed(1)}" y="${(420 - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>` };
    });
    skyline('#cityT', 11, 330, 1150, x => {
        const w = 14 + rnd() * 20, tall = rnd() < 0.3, h = 45 + rnd() * (tall ? 120 : 65), y = 420 - h;
        let html = `<rect class="bld" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`;
        if (h > 110) html += `<rect class="bld" x="${(x + w / 2 - 1).toFixed(1)}" y="${(y - 14).toFixed(1)}" width="2" height="14"/>`;
        return { w, html };
    });
    skyline('#cityP', 23, 0, 1200, x => {
        const w = 30 + rnd() * 22, h = 38 + rnd() * 26, y = 420 - h;
        return {
            w,
            html: `<rect style="fill:var(--wall)" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>` +
                `<rect style="fill:#5c6975" x="${(x + 2).toFixed(1)}" y="${(y - 7).toFixed(1)}" width="${(w - 4).toFixed(1)}" height="7"/>` +
                `<rect fill="rgba(0,0,0,.13)" x="${(x + 4).toFixed(1)}" y="${(y + h * 0.4).toFixed(1)}" width="${(w - 8).toFixed(1)}" height="3"/>`
        };
    });

    const CITIES = {
        linz: {
            name: 'Linz', riv: 'die Donau', label: 'Stilisierte Skyline von Linz an der Donau',
            intro: 'Gedankenexperiment: Wie sähe Linz aus, wenn das Wasser verschwindet? Zieh den Regler.',
            hint: 'Pöstlingberg, Dom, Brücke, Lentos, Ars Electronica Center und das Stahlwerk verraten dir, was Wasser für Linz bedeutet.',
            t14: 'Tag 14: Fabriken und Kraftwerke stehen still, denn sie brauchen Wasser zum Kühlen. Die Stadt leert sich.'
        },
        tokyo: {
            name: 'Tokio', riv: 'der Sumida', label: 'Stilisierte Skyline von Tokio mit Fuji, Tokyo Tower und Skytree',
            intro: 'Gedankenexperiment: Wie sähe Tokio, eine der größten Städte der Welt, ohne Wasser aus? Zieh den Regler.',
            hint: 'Fuji, Tokyo Tower, Skytree, die Pagode von Sensō-ji und die Rainbow Bridge erzählen, was Wasser für Tokio bedeutet.',
            t14: 'Tag 14: Im Großraum Tokio leben mehr als 30 Millionen Menschen. Ohne Wasser stehen Züge, Fabriken und Kraftwerke still, und die Stadt leert sich.'
        },
        paris: {
            name: 'Paris', riv: 'die Seine', label: 'Stilisierte Skyline von Paris mit Eiffelturm und Notre-Dame',
            intro: 'Gedankenexperiment: Wie sähe Paris, die Stadt an der Seine, ohne Wasser aus? Zieh den Regler.',
            hint: 'Eiffelturm, Notre-Dame, Arc de Triomphe, Louvre und die Seine-Brücken verraten dir, was Wasser für Paris bedeutet.',
            t14: 'Tag 14: Im Großraum Paris leben über 12 Millionen Menschen. Metro, Fabriken und Kraftwerke stehen still, und die Stadt leert sich.'
        }
    };
    const STAGES = [
        [0, c => `Alles normal in ${c.name}: Der Hahn läuft, ${c.riv} fließt. Was passiert, wenn das Wasser verschwindet?`],
        [1, () => 'Tag 1: Die Leitungen sind leer. Kein Kaffee, keine Dusche, keine Toilettenspülung. Getränkeregale leeren sich in Stunden.'],
        [3, () => 'Tag 3: Ohne Trinkwasser hält ein Mensch nur etwa drei Tage durch. Krankenhäuser können nichts mehr sterilisieren, die Feuerwehr nichts mehr löschen.'],
        [7, () => 'Tag 7: Felder und Gärten vertrocknen, Pflanzen welken. Höfe haben kein Wasser mehr für ihre Tiere.'],
        [14, c => c.t14],
        [21, c => `Tag 21: ${up(c.riv)} ist ein Bett aus rissigem Boden. Die Bäume sind kahl, Staub liegt in den Gassen.`],
        [30, () => 'Tag 30: Stille. Das ist ein Gedankenspiel, aber für Menschen in Dürregebieten ist Wassermangel schon heute Alltag.']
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
    const COLORS = {
        sky1: [[42, 127, 176], [96, 52, 22]], sky2: [[191, 233, 239], [222, 160, 92]],
        hill: [[58, 130, 84], [112, 84, 52]], hill2: [[40, 100, 110], [90, 70, 56]],
        grass: [[72, 150, 86], [133, 96, 58]], leaf: [[56, 140, 70], [120, 86, 50]],
        bed: [[60, 78, 70], [100, 72, 48]], wall: [[236, 226, 205], [205, 180, 145]],
        wall2: [[176, 182, 188], [150, 128, 104]], bld: [[124, 140, 150], [116, 90, 66]],
        sunc: [[255, 244, 176], [255, 140, 50]], fuji: [[96, 112, 160], [128, 96, 72]]
    };
    let city = 'linz', curLM = null, dry = 0;

    function setInfo(title, text, dryNote) {
        info.innerHTML = '';
        const t = document.createElement('strong'); t.textContent = title; info.appendChild(t);
        const a = document.createElement('span'); a.textContent = text; info.appendChild(a);
        if (dryNote) { const b = document.createElement('span'); b.className = 'dry'; b.textContent = dryNote; info.appendChild(b); }
    }
    function showLM() {
        if (!curLM) { setInfo('Tippe auf Wahrzeichen', CITIES[city].hint); return; }
        const d = LM[curLM];
        setInfo(d[0], d[1], dry > 0.5 ? d[2] : '');
    }
    function update() {
        const d = +slider.value;
        dry = d / 30;
        out.textContent = d === 0 ? 'Heute' : (d === 1 ? '1 Tag' : d + ' Tagen');
        let s = STAGES[0];
        STAGES.forEach(st => { if (d >= st[0]) s = st; });
        stage.textContent = s[1](CITIES[city]);
        scene.style.setProperty('--dry', dry.toFixed(3));
        scene.style.setProperty('--glow', clamp(1 - dry * 2).toFixed(3));
        scene.style.setProperty('--smoke', clamp(1 - dry * 1.6).toFixed(3));
        Object.entries(COLORS).forEach(([k, [a, b]]) => {
            scene.style.setProperty('--' + k, `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], dry))).join(',')})`);
        });
        showLM();
    }
    function setCity(id) {
        city = id; curLM = null;
        groups.forEach(g => { g.style.display = g.dataset.city === id ? '' : 'none'; });
        tabs.forEach(t => {
            const on = t.dataset.city === id;
            t.classList.toggle('on', on);
            t.setAttribute('aria-pressed', on);
        });
        svg.setAttribute('aria-label', CITIES[id].label);
        intro.textContent = CITIES[id].intro;
        update();
    }
    tabs.forEach(t => t.addEventListener('click', () => setCity(t.dataset.city)));
    slider.addEventListener('input', update);
    $$('.lm', scene).forEach(g => {
        const pick = () => { curLM = g.dataset.lm; showLM(); };
        g.addEventListener('click', pick);
        g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });
    setCity('linz');
})();

/* ================= Bedeutung (Chips) ================= */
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

/* ================= 3D-Globus ================= */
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

/* ================= Regenfang ================= */
(function game() {
    const c = $('#game'); if (!c) return;
    const S = fit(c);
    const ov = $('#gOverlay'), msg = $('#gMsg'), btn = $('#gStart');
    const elS = $('#gScore'), elT = $('#gTime'), elB = $('#gBest');
    let best = store.get('wasser.catchBest', 0); elB.textContent = best;
    let run = false, score = 0, time = 40, drops = [], rings = [], bx = 0.5, spawn = 0, shake = 0, vis = false, last = 0;
    seen(c, v => { vis = v; });
    const move = e => { const r = c.getBoundingClientRect(); bx = clamp((e.clientX - r.left) / r.width); };
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerdown', move);
    function start() {
        run = true; score = 0; time = 40; drops = []; rings = []; spawn = 0;
        ov.classList.add('hide'); elS.textContent = 0; elT.textContent = 40;
    }
    function end() {
        run = false;
        if (score > best) { best = score; store.set('wasser.catchBest', best); elB.textContent = best; }
        msg.textContent = `Zeit um! Du hast ${score} Liter gefangen.`;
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
                    if (d.dirty) { score = Math.max(0, score - 3); shake = 0.3; }
                    else score++;
                    rings.push({ x: d.x, y: by, r: 4, d });
                    elS.textContent = score;
                    return false;
                }
                return d.y < h + 30;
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

/* ================= Wasserkreislauf ================= */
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
        const pick = () => set(+h.dataset.k);
        h.addEventListener('click', pick);
        h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });
    set(0);
})();

/* ================= Duell: Mehr oder weniger ================= */
(function duel() {
    const aN = $('#dAName'); if (!aN) return;
    const items = [
        ['1 Blatt Papier (A4)', 10], ['1 Tomate', 13], ['1 Tasse Tee', 30], ['1 Scheibe Brot', 40],
        ['1 Apfel', 70], ['1 Tasse Kaffee', 140], ['1 Glas Orangensaft', 170], ['1 Ei', 200],
        ['1 kg Kartoffeln', 290], ['1 Liter Milch', 1000], ['1 kg Brot', 1600], ['1 Burger', 2400],
        ['1 kg Reis', 2500], ['1 Baumwoll-T-Shirt', 2700], ['1 kg Käse', 5000], ['1 Jeans', 8000],
        ['1 Smartphone', 12000], ['1 kg Rindfleisch', 15000], ['1 kg Schokolade', 17000]
    ].map(([n, v]) => ({ n, v }));
    const bN = $('#dBName'), aV = $('#dAVal'), bV = $('#dBVal'), sEl = $('#dStreak'), bEl = $('#dBest'), mEl = $('#dMsg');
    let A, B, streak = 0, best = store.get('wasser.duelBest', 0), locked = false;
    bEl.textContent = best;
    const pick = ex => { let x; do { x = items[Math.floor(Math.random() * items.length)]; } while (ex && x.v === ex.v); return x; };
    function round(keepB) {
        A = keepB ? B : pick(); B = pick(A);
        aN.textContent = A.n; aV.textContent = fmt(A.v);
        bN.textContent = B.n; bV.textContent = '?';
        mEl.textContent = ''; locked = false;
    }
    function answer(more) {
        if (locked) return; locked = true;
        bV.textContent = fmt(B.v);
        const ok = more ? B.v > A.v : B.v < A.v;
        if (ok) {
            streak++;
            if (streak > best) { best = streak; store.set('wasser.duelBest', best); bEl.textContent = best; }
            mEl.textContent = 'Richtig!';
            setTimeout(() => round(true), 1600);
        } else {
            mEl.textContent = `Leider falsch. Deine Serie endet bei ${streak}.`;
            streak = 0;
            setTimeout(() => round(false), 2400);
        }
        sEl.textContent = streak;
    }
    $('#dMore').addEventListener('click', () => answer(true));
    $('#dLess').addEventListener('click', () => answer(false));
    round(false);
})();

/* ================= KI: Leck-Detektiv ================= */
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
            l.classList.add('fixed'); fixed++; upd();
            if (fixed < total) msg.textContent = `Leck repariert! Noch ${total - fixed} offen.`;
        };
        l.addEventListener('click', fix);
        l.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fix(); } });
    });
    scan.addEventListener('click', () => {
        svg.classList.remove('scanning'); void svg.getBoundingClientRect(); svg.classList.add('scanning');
        scan.disabled = true; msg.textContent = 'KI-Scan läuft …';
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

/* ================= 3D-Würfel ================= */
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
    const hud = $('#hudCount'), coll = $('#collection'), toast = $('#toast');
    let timer;
    function say(t) {
        toast.textContent = t; toast.classList.add('show');
        clearTimeout(timer); timer = setTimeout(() => toast.classList.remove('show'), 6500);
    }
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
        say(`Tropfen ${found.size} von ${TOTAL}: ${FACTS[id - 1]}`);
        if (found.size === TOTAL) setTimeout(() => { say('Alle Tropfen gefunden! Im letzten Kapitel wartet ein Bonus.'); rain(); }, 7000);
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
