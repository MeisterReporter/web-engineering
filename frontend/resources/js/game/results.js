import {HEALTH_THRESHOLD} from "@shared/balancing.js";
import {formatNumber, t} from "../i18n.js";

const CHART_WIDTH = 160;
const CHART_HEIGHT = 60;

function cssColor(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * Draws the health history as pixel chart. The canvas is small and scaled up with image-rendering: pixelated.
 */
export function drawHealthChart(canvas, history) {
    canvas.width = CHART_WIDTH;
    canvas.height = CHART_HEIGHT;
    const context = canvas.getContext("2d");
    context.fillStyle = cssColor("--color-bg");
    context.fillRect(0, 0, CHART_WIDTH, CHART_HEIGHT);

    const yOf = (health) => Math.round((1 - health) * (CHART_HEIGHT - 4)) + 2;
    context.fillStyle = cssColor("--color-lose");
    for (let x = 0; x < CHART_WIDTH; x += 4) {
        context.fillRect(x, yOf(HEALTH_THRESHOLD), 2, 1);
    }

    context.fillStyle = cssColor("--color-win");
    const step = CHART_WIDTH / Math.max(history.length - 1, 1);
    let lastY = null;
    history.forEach((health, index) => {
        const x = Math.round(index * step);
        const y = yOf(health);
        // fill the gap to the last point, so the line has no holes
        const from = lastY == null ? y : Math.min(y, lastY);
        const to = lastY == null ? y : Math.max(y, lastY);
        context.fillRect(x, from, Math.max(Math.ceil(step), 1), to - from + 1);
        lastY = y;
    });
}

/**
 * Shows the result screen after a test.
 *
 * @param {HTMLElement} element
 * @param {Object} options
 * @param {boolean} options.won - From the view of the player.
 * @param {Object} options.result - Result of the server.
 * @param {string} options.mode - "solo" or "pvp".
 */
export function showResult(element, {won, result, mode}) {
    const title = element.querySelector(".title");
    title.textContent = won ? t("result.win") : t("result.lose");
    title.classList.toggle("text-win", won);
    title.classList.toggle("text-lose", !won);
    element.querySelector(".subtitle").textContent = t(`result.${mode}`);
    element.querySelector(".health").textContent = t("result.health", {
        health: formatNumber(result.health * 100, 1),
        seconds: formatNumber(result.history.length),
    });

    const rewards = [];
    if (mode === "solo") {
        rewards.push(t("result.practice"));
    } else {
        if (result.attackerMoney > 0) rewards.push(t("result.money", {money: formatNumber(result.attackerMoney)}));
        const rating = result.attackerRating;
        rewards.push(t("result.rating", {rating: (rating >= 0 ? "+" : "") + formatNumber(rating)}));
    }
    element.querySelector(".reward").textContent = rewards.join(" / ");
    drawHealthChart(element.querySelector("canvas"), result.history);
    element.classList.remove("hidden");
}
