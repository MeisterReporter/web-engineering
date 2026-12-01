// The features on the homepage: the clips only play while they are on screen, and the navigation at the edge
// marks the feature that is in the middle of the screen. At the very top of the page it is gone.
// Someone who is still logged in gets a button into the game instead of the login.
import {t} from "./i18n.js";

// the navigation comes when this much of the first screen is scrolled away
const SHOW_AFTER = 0.5;

function setUp() {
    const nav = document.querySelector(".feature-nav");
    const bands = [...document.querySelectorAll(".feature-band")];
    if (nav == null || bands.length === 0) return;
    const links = new Map([...nav.querySelectorAll("a")].map((a) => [a.getAttribute("href").slice(1), a]));
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

    const showNav = () => nav.classList.toggle("visible", scrollY > innerHeight * SHOW_AFTER);
    addEventListener("scroll", showNav, {passive: true});
    showNav();

    // the feature in the middle of what is left of the screen below the header
    const header = document.querySelector("header");
    const headerHeight = () => header?.offsetHeight ?? 0;
    let marked = null;
    const markFeature = () => {
        const middle = (innerHeight + headerHeight()) / 2;
        const band = bands.findLast((b) => b.getBoundingClientRect().top <= middle) ?? bands[0];
        if (band === marked) return;
        marked = band;
        links.forEach((link, id) => link.classList.toggle("active", id === band.id));
    };
    addEventListener("scroll", markFeature, {passive: true});
    addEventListener("resize", markFeature);
    markFeature();

    // the clips play on screen and wait outside of it, with reduced motion they wait for a click
    const clips = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                const video = entry.target;
                if (entry.isIntersecting && !still) video.play().catch(() => {});
                else video.pause();
            }
        },
        {threshold: 0.3},
    );
    for (const video of document.querySelectorAll(".feature-media video")) {
        if (still) video.controls = true;
        clips.observe(video);
    }

    nav.addEventListener("click", (e) => {
        const link = e.target.closest("a");
        if (link == null) return;
        e.preventDefault();
        const band = document.getElementById(link.getAttribute("href").slice(1));
        if (band == null) return;
        // the header stays at the top, the feature starts below it
        const top = band.getBoundingClientRect().top + scrollY - headerHeight();
        scrollTo({top, behavior: still ? "auto" : "smooth"});
    });
}

async function offerGame() {
    const response = await fetch("/api/me", {credentials: "same-origin"}).catch(() => null);
    if (!response?.ok) return;
    const button = document.getElementById("login-button");
    if (button == null) return;
    button.removeAttribute("onclick");
    button.removeAttribute("for");
    button.addEventListener("click", () => (location.href = "/game.html"));
    const label = button.querySelector("span");
    label.dataset.i18n = "landing.toGame";
    label.textContent = t("landing.toGame");
}

function start() {
    setUp();
    offerGame();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
