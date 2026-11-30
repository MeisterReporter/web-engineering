import {api} from "../api.js";
import {formatNumber, language, t} from "../i18n.js";

function row(...cells) {
    const tr = document.createElement("tr");
    for (const cell of cells) {
        const td = document.createElement("td");
        if (cell instanceof Node) td.appendChild(cell);
        else td.textContent = cell;
        tr.appendChild(td);
    }
    return tr;
}

/**
 * Loads and shows the attacks on the own city.
 */
export async function showAttackLog(panel) {
    const attacks = await api("GET", "/pvp/log");
    const body = panel.querySelector("tbody");
    body.replaceChildren();
    panel.querySelector(".empty").classList.toggle("hidden", attacks.length > 0);
    for (const attack of attacks) {
        const result = document.createElement("span");
        result.textContent = attack.defended ? t("log.defended") : t("log.lost");
        result.classList.add(attack.defended ? "text-win" : "text-lose");
        const date = new Date(attack.date).toLocaleString(language(), {dateStyle: "short", timeStyle: "short"});
        const attacker = attack.attacker == null ? t("log.deleted") : (attack.company ?? attack.attacker);
        body.appendChild(row(attacker, date, result, formatNumber(attack.money)));
    }
}

/**
 * Loads and shows the leaderboard, the own row is highlighted.
 */
export async function showLeaderboard(panel) {
    const board = await api("GET", "/leaderboard");
    const body = panel.querySelector("tbody");
    body.replaceChildren();
    for (const player of board.top) {
        const name = player.company == null ? player.username : `${player.company} (${player.username})`;
        const tr = row(t("leaderboard.place", {rank: player.rank}), name, formatNumber(player.rating));
        tr.classList.toggle("own", player.own);
        body.appendChild(tr);
    }
    if (!board.top.some((player) => player.own)) {
        const tr = row(
            t("leaderboard.place", {rank: board.own.rank}),
            board.own.username,
            formatNumber(board.own.rating),
        );
        tr.classList.add("own");
        body.appendChild(tr);
    }
}
