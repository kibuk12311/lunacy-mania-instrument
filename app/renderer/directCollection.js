import { t } from "../../src/i18n/i18n.js";

export function directResult(r) {
    const message = t(r.added ? "session.direct.done" : "session.direct.same", { name: r.name, n: r.added });
    const skipped = Array.isArray(r.skipped) ? r.skipped.length : r.skipped;
    return [message, skipped ? t("session.direct.skipped", { n: skipped }) : "",
        r.made ? t("session.direct.rate") : "", r.backup ? t("session.direct.backup", { path: r.backup }) : ""]
        .filter(Boolean).join(" ");
}
