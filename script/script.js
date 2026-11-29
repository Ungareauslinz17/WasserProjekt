const root = document.documentElement;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const drops = document.querySelectorAll("[data-speed]");
const story = document.querySelector(".story");
const steps = document.querySelectorAll(".step");
const storyBig = document.getElementById("storyBig");
const hscroll = document.querySelector(".hscroll");
const track = document.querySelector(".hscroll-track");
let activeStep = -1;

function onScroll() {
    const y = window.scrollY;
    const max = root.scrollHeight - window.innerHeight;
    root.style.setProperty("--wl", clamp(y / max).toFixed(4));

    if (!reduce) drops.forEach(el => {
        el.style.translate = `0 ${y * parseFloat(el.dataset.speed)}px`;
    });

    // Pinned Story: Schritt nach Scroll-Fortschritt
    const s = clamp(-story.getBoundingClientRect().top / (story.offsetHeight - window.innerHeight));
    const idx = Math.min(steps.length - 1, Math.floor(s * steps.length));
    if (idx !== activeStep) {
        activeStep = idx;
        steps.forEach((el, i) => el.classList.toggle("active", i === idx));
        storyBig.textContent = steps[idx].dataset.big;
    }

    // Vertikales Scrollen wird zu horizontaler Bewegung
    const h = clamp(-hscroll.getBoundingClientRect().top / (hscroll.offsetHeight - window.innerHeight));
    track.style.transform = `translateX(${-h * (track.scrollWidth - window.innerWidth * 0.8)}px)`;
}
window.addEventListener("scroll", onScroll, { passive: true });
window.addEventListener("resize", onScroll);
onScroll();

// Einblenden beim Scrollen
const io = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
}, { threshold: 0.2 });
document.querySelectorAll(".reveal").forEach(el => io.observe(el));

// Wasser-Coach (Prototyp, läuft lokal; hier kann später eine echte KI-API angebunden werden)
const $ = id => document.getElementById(id);
function coach() {
    const min = +$("min").value, bath = +$("bath").value, beef = +$("beef").value;
    $("minOut").textContent = min;
    $("bathOut").textContent = bath;
    $("beefOut").textContent = beef;

    const showerWeek = min * 9 * 7;          // ca. 9 Liter pro Minute
    const bathWeek = bath * 150;
    const beefWeek = beef * 0.2 * 15000;     // ca. 200 g pro Mahlzeit
    const direct = Math.round((showerWeek + bathWeek) / 7);
    const saving = Math.round((Math.max(0, min - 5) * 9 * 7 + bath * 100) / 7);

    let tip = "Das ist schon sparsam. Weiter so!";
    if (beefWeek > showerWeek + bathWeek) tip = "Den größten Hebel hast du beim Essen: Rindfleisch kostet virtuell am meisten Wasser.";
    else if (bath > 0) tip = "Ersetze ein Vollbad durch eine Dusche, das spart rund 100 Liter.";
    else if (min > 5) tip = "Kürzer duschen bringt dir am meisten.";

    $("coachResult").textContent =
        `Beim Duschen und Baden verbrauchst du ca. ${direct} L pro Tag. Du könntest rund ${saving} L sparen. ${tip}`;
}
["min", "bath", "beef"].forEach(id => $(id).addEventListener("input", coach));
coach();