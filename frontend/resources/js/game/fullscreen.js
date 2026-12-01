// On phones and tablets the game fills the whole screen. Browsers only allow that after a tap, so every tap tries
// again while the game is not in fullscreen, also after the player left it with the back gesture.
// iPhones have no fullscreen for pages, there the game gets it when it is added to the home screen
// (manifest.webmanifest).

const TOUCH = matchMedia("(pointer: coarse)");

function enter() {
    if (!TOUCH.matches) return;
    if (document.fullscreenElement != null || document.webkitFullscreenElement != null) return;
    const root = document.documentElement;
    const request = root.requestFullscreen ?? root.webkitRequestFullscreen;
    if (request == null) return;
    // an older Safari answers without a promise
    Promise.resolve(request.call(root, {navigationUI: "hide"})).catch(() => {});
}

export function keepFullscreen() {
    addEventListener("touchend", enter, {passive: true});
}
