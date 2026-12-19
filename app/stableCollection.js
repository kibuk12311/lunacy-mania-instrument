// Direct imports use only the stable installation known to the main process.
import * as fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { gameFolderOf, osuAssociation } from "./osuFolder.js";
import { encodeCollectionDb, decodeCollectionDb, COLLECTION_DB_VERSION } from "../src/recommend/collectionDb.js";
import { t } from "../src/i18n/i18n.js";

const run = promisify(execFile);
const error = (key) => new Error(t(`session.direct.${key}`));

export async function stableRunning() {
    try {
        const win = process.platform === "win32";
        const [cmd, args] = win
            ? [path.join(process.env.SystemRoot, "System32", "tasklist.exe"), ["/FI", "IMAGENAME eq osu!.exe", "/FO", "CSV", "/NH"]]
            : ["/usr/bin/ps", ["-A", "-o", "comm="]];
        const { stdout } = await run(cmd, args, { windowsHide: true, timeout: 5000 });
        if (!stdout.trim()) throw error("check");
        return /^\s*"?osu!\.exe"?(?:,|\s*$)/im.test(stdout);
    } catch { throw error("check"); }
}

async function read(file) {
    try {
        const stat = await fs.lstat(file);
        if (!stat.isFile()) throw error("unsafe");
        return await fs.readFile(file);
    } catch (e) {
        if (e.code === "ENOENT") return null;
        throw e;
    }
}

function parse(bytes) {
    if (!bytes) return { version: COLLECTION_DB_VERSION, collections: [] };
    const db = decodeCollectionDb(bytes);
    if (db.version <= 0 || !encodeCollectionDb(db).equals(bytes)) throw error("unsafe");
    return db;
}

// Check before creating rate copies. The commit checks again after any slow work.
export async function prepareStable({ folder, running = stableRunning } = {}) {
    if (await running()) throw error("close");
    const root = await gameFolderOf(folder || await osuAssociation() || (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "osu!")));
    if (!root || !(await fs.stat(path.join(root, "osu!.exe")).catch(() => null))?.isFile()) throw error("folder");
    const file = path.join(root, "collection.db");
    const before = await read(file);
    const db = parse(before);
    return async (name, hashes) => {
        if (!name || !hashes.length || hashes.some(h => !/^[0-9a-f]{32}$/i.test(h))) throw error("unsafe");
        const group = db.collections.find(c => c.name === name);
        const known = new Set((group?.hashes ?? []).map(h => h.toLowerCase()));
        const extra = [...new Set(hashes.map(h => h.toLowerCase()))].filter(h => !known.has(h));
        const result = { ok: true, direct: true, file, name, added: extra.length, backup: null };
        if (!extra.length) return result;
        if (group) group.hashes = group.hashes.concat(extra);
        else db.collections.push({ name, hashes: extra });
        const bytes = encodeCollectionDb(db);
        parse(bytes);
        const id = Date.now() + "-" + randomUUID();
        const tmp = file + "." + id + ".tmp";
        const lock = file + ".lunacy.lock";
        const handle = await fs.open(lock, "wx").catch(e => {
            if (e.code === "EEXIST") throw error("busy");
            throw e;
        });
        try {
            await fs.writeFile(tmp, bytes, { flag: "wx", mode: 0o600, flush: true });
            if (!(await fs.readFile(tmp)).equals(bytes)) throw error("unsafe");
            if (before) {
                result.backup = file + "." + id + ".bak";
                await fs.writeFile(result.backup, before, { flag: "wx", mode: 0o600, flush: true });
                if (!(await fs.readFile(result.backup)).equals(before)) throw error("unsafe");
            }
            if (await running()) throw error("close");
            const latest = await read(file);
            if (before ? !latest?.equals(before) : latest !== null) throw error("changed");
            await fs.rename(tmp, file);
            return result;
        } finally {
            await handle.close().catch(() => {});
            await fs.unlink(lock).catch(() => {});
            await fs.unlink(tmp).catch(() => {});
        }
    };
}
