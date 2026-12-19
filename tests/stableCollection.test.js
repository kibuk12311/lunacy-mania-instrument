import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { prepareStable } from "../app/stableCollection.js";
import { createFavHandlers } from "../app/recFavIpc.js";
import { encodeCollectionDb, decodeCollectionDb } from "../src/recommend/collectionDb.js";

const a = "a".repeat(32), b = "b".repeat(32);
const original = { version: 20261118, collections: [{ name: "旧", hashes: [a] }, { name: "Мои", hashes: [a] }] };
async function setup(t) {
    const folder = await fs.mkdtemp(path.join(tmpdir(), "osu-stable-test-"));
    t.after(() => fs.rm(folder, { recursive: true, force: true }));
    await fs.writeFile(path.join(folder, "osu!.exe"), "");
    await fs.mkdir(path.join(folder, "Songs"));
    const file = path.join(folder, "collection.db");
    return { folder, file, prepare: (running = async () => false) => prepareStable({ folder, running }) };
}

test("stable: preserve version and maps, merge, back up once per change", async t => {
    const { file, prepare } = await setup(t);
    const old = encodeCollectionDb(original);
    await fs.writeFile(file, old);
    const add = await prepare();
    const r = await add("Мои", [a.toUpperCase(), b, b]);
    assert.equal(r.added, 1);
    assert.deepEqual(await fs.readFile(r.backup), old);
    const bytes = await fs.readFile(file);
    assert.deepEqual(decodeCollectionDb(bytes), { version: original.version, collections: [original.collections[0], { name: "Мои", hashes: [a, b] }] });
    const same = await (await prepare())("Мои", [a, b]);
    assert.equal(same.added, 0);
    assert.equal(same.backup, null);
    const next = await (await prepare())("New", [a]);
    assert.deepEqual(await fs.readFile(next.backup), bytes);
    assert.deepEqual(await fs.readFile(r.backup), old);
});

test("stable: refuse running game, unreadable data and a concurrent change", async t => {
    const { file, prepare } = await setup(t);
    await assert.rejects(prepare(async () => true));
    const old = encodeCollectionDb(original);
    await fs.writeFile(file, old);
    let open = false;
    const add = await prepare(async () => open);
    open = true;
    await assert.rejects(add("Test", [b]));
    assert.deepEqual(await fs.readFile(file), old);
    const add2 = await prepare();
    await fs.writeFile(file, "changed");
    await assert.rejects(add2("Test", [b]));
    await assert.rejects(prepare());
    assert.equal(await fs.readFile(file, "utf8"), "changed");
});

test("favourites: explicit direct import creates a missing database, no Documents export", async t => {
    const { file, prepare } = await setup(t);
    const fav = createFavHandlers({ prepareDirect: prepare, store: { favourites: { list: async () => [{ md5: a }] } } });
    const out = await fav.exportDb({ name: "Test", direct: true });
    assert.equal(out.ok, true, out.message);
    assert.equal(out.backup, null);
    assert.deepEqual(decodeCollectionDb(await fs.readFile(file)).collections, [{ name: "Test", hashes: [a] }]);
});
