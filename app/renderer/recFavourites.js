// "Избранное": the maps marked ☆ (main keeps them in favourites.json), as compact cards with ✕ and «Похожие»,
// and their export as an osu!stable collection.db into the app's documents folder.
import { directResult } from "./directCollection.js";
import { t, plural as pluralOf } from "../../src/i18n/i18n.js";
import { el, button, call, failText, compactCard, favourites, onFavourites, loadFavourites, removeFavourite } from "./recCard.js";
import { toggleSimilar } from "./recSimilar.js";
import { exportButton } from "./interlude.js";

export const DEFAULT_COLLECTION_NAME = "Lunacy mania picks";

const mapsWord = (n) => pluralOf(n, {
    ru: [t("recommend.plan.map.one"), t("recommend.plan.map.few"), t("recommend.plan.map.many")],
    en: [t("recommend.plan.map.one"), t("recommend.plan.map.many")],
});

// "Готово: 42 карты, пропущено 1" — or without the skipped part when none was.
export function exportDoneText(r) {
    const count = Number(r?.count) || 0;
    const skipped = Number(r?.skipped) || 0;
    return skipped
        ? t("recommend.fav.doneSkipped", { n: count, maps: mapsWord(count), skipped })
        : t("recommend.fav.done", { n: count, maps: mapsWord(count) });
}

export const exportProgressText = (p) => t("recommend.fav.exportingN", { done: Number(p?.done) || 0, total: Number(p?.total) || 0 });

const $ = (id) => document.getElementById(id);
let shared = null; // { view(), saveView(patch), similarOptions() }
let exporting = false;
let activeButton = null;

const status = (text) => { $("rec-fav-status").textContent = text; };
const visible = () => !$("rec-fav-pane").hidden;

function render(items) {
    if (!visible()) return;
    const list = Array.isArray(items) ? items : [];
    $("rec-fav-list").replaceChildren(...list.map((f) => compactCard(f, {
        status,
        onRemove: async (card) => {
            const r = await removeFavourite(card.beatmapId);
            if (!r?.ok) status(failText(r));
        },
        onSimilar: toggleSimilar,
        similarOptions: shared.similarOptions,
    })));
    if (!list.length) status(t("recommend.fav.empty"));
    else if ($("rec-fav-status").textContent === t("recommend.fav.empty")) status("");
    $("rec-fav-direct").disabled = $("rec-fav-export").disabled = exporting || !list.length;
}

async function exportNow(direct = false) {
    if (exporting) return;
    exporting = true;
    const go = $(direct ? "rec-fav-direct" : "rec-fav-export");
    activeButton = go;
    $("rec-fav-direct").disabled = $("rec-fav-export").disabled = true;
    go.textContent = t("recommend.fav.exporting");
    const box = $("rec-fav-result");
    box.hidden = true;
    const name = $("rec-fav-name").value;
    shared.saveView({ favName: name });
    const r = await call(() => window.danApi.recFavExport(name, direct));
    exporting = false;
    activeButton = null;
    go.textContent = t(direct ? "session.html.directButton" : "recommend.html.favExport");
    $("rec-fav-direct").disabled = $("rec-fav-export").disabled = !favourites().length;
    if (!r?.ok) {
        box.replaceChildren(el("div", "bad", failText(r)));
    } else if (r.direct) {
        box.replaceChildren(el("div", "ok", directResult(r)));
    } else {
        const links = el("div", "links");
        links.append(button(t("recommend.download.show"), t("recommend.fav.showTitle"), () => window.danApi.recShow(r.file)));
        // osu! lazer cannot take a collection.db: say so, and point at the list written for it
        const lazer = r.client === "lazer" ? [el("div", "muted", t("recommend.fav.lazerNote", { list: r.list ?? "" }))] : [];
        box.replaceChildren(el("div", "ok", exportDoneText(r)), ...lazer, links);
    }
    box.hidden = false;
}

export function initFavourites(s) {
    shared = s;
    $("rec-fav-name").value = s.view().favName;
    $("rec-fav-name").addEventListener("change", () => s.saveView({ favName: $("rec-fav-name").value }));
    $("rec-fav-export").addEventListener("click", () => exportNow());
    $("rec-fav-direct").addEventListener("click", () => exportNow(true));
    // Interlude: the favourites as a playlist in its collections.json (the maps it has in its library)
    $("rec-fav-interlude").replaceChildren(exportButton(() => ({
        name: $("rec-fav-name").value.trim() || "Lunacy mania picks",
        items: favourites().map((f) => ({ beatmapId: f.beatmapId, md5: f.md5, label: `${f.artist} - ${f.title} [${f.version}]` })),
    })));
    window.danApi.onRecFavExportProgress?.((p) => { if (activeButton) activeButton.textContent = exportProgressText(p); });
    onFavourites(render);
}

// The pane came into view: what is known now, then a fresh list from main.
export function showFavourites() {
    render(favourites());
    return loadFavourites();
}
