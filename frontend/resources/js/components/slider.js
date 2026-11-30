// Sliders are yellow up to the knob. Firefox draws that part itself (::-moz-range-progress), Chrome and Safari
// get the share as the variable --fill, also for sliders that windows add later or whose value is set by code.

const SLIDERS = 'input[type="range"]';

function fill(slider) {
    const min = Number(slider.min || 0);
    const max = Number(slider.max || 100);
    const share = max > min ? (Number(slider.value) - min) / (max - min) : 0;
    const value = `${Math.min(Math.max(share, 0), 1) * 100}%`;
    // the game changes the page all the time, only touch the style when the share changed
    if (slider.style.getPropertyValue("--fill") !== value) slider.style.setProperty("--fill", value);
}

function fillAll() {
    document.querySelectorAll(SLIDERS).forEach(fill);
}

document.addEventListener("input", (e) => {
    if (e.target.matches?.(SLIDERS)) fill(e.target);
});
// windows build their sliders when they open
document.addEventListener("panel-open", fillAll);
new MutationObserver(fillAll).observe(document.documentElement, {childList: true, subtree: true});
fillAll();
