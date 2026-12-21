"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const core = require("../food-hunt/core.js");

test("73 catalog IDs match the server and point to unique, available art", () => {
  const dir = path.join(__dirname, "..", "supabase", "migrations");
  const migration = fs
    .readdirSync(dir)
    .sort()
    .reverse()
    .map((f) => path.join(dir, f))
    .find(
      (f) =>
        f.endsWith(".sql") &&
        f.includes("food_hunt") &&
        /create (or replace )?view food_hunt_private\.catalog/i.test(fs.readFileSync(f, "utf8"))
    );
  const sql = fs.readFileSync(migration, "utf8");
  const ids = [...sql.matchAll(/\((\d+),'([^']+)'\)/g)];
  assert.equal(core.names.length, 73);
  assert.equal(ids.length, core.names.length);
  const tiles = new Set();
  for (const [, id, name] of ids) {
    assert.equal(core.names[Number(id)], name);
    const sprite = core.sticker(Number(id));
    assert(fs.existsSync(path.join(__dirname, "..", sprite.path)));
    tiles.add(sprite.path + ":" + (sprite.transform ?? id));
  }
  assert.equal(tiles.size, core.names.length);
  assert.throws(() => core.sticker(-1));
  assert.throws(() => core.sticker(core.names.length));
});
test("daily results use stable IDs, not the board slot; normalization is pure", () => {
  const hit = Object.freeze({ i: 0, food: 1, snack: 72 });
  const board = { day: "2026-12-21", nickname: "A", opened: [hit, { i: 4, d: 3 }], done: false };
  const normalized = core.dailyBoard(board);
  assert.deepEqual(normalized.opened, [
    { i: 0, food: 72 },
    { i: 4, d: 3 }
  ]);
  assert(core.sameRun(normalized, core.dailyBoard(board)));
  assert(!core.sameRun(normalized, { ...normalized, opened: [] }));
  assert(!core.sameRun(normalized, { ...normalized, day: "2026-12-22" }));
  assert(!core.sameRun(normalized, { ...normalized, nickname: "B" }));
  assert.equal(core.dailyBoard({ ...board, opened: [{ i: 2, food: 0 }] }).opened[0].food, 0);
  for (const bad of [
    { i: 0, d: 1 },
    { i: 63, d: 1 },
    { i: 6, d: 0 },
    { i: 7, food: 72 },
    { i: 7, snack: 73 }
  ]) {
    assert.throws(() => core.dailyBoard({ ...board, opened: [hit, bad] }));
  }
  assert.throws(() => core.dailyBoard({ ...board, done: true }));
});
test("practice counts only distinct moves and recalculates every clue after a find", () => {
  const play = core.practiceBoard([0, 8, 62], [53, 63, 72]);
  assert.equal(play(1).opened[0].d, 1);
  assert.equal(play(1).opened.length, 1);
  assert.equal(play(0).opened[1].food, 53);
  assert.equal(play(8).opened[0].d, 13);
  const final = play(62);
  assert.equal(final.done, true);
  assert.equal(final.opened[0].d, 13);
  assert.deepEqual(play(7), final);
  for (const layout of [[0, 0, 2], [0, 10, 63], [], [-1, 1, 2]])
    assert.throws(() => core.practiceBoard(layout));
});
test("every cell on the 7 by 9 board uses orthogonal distance", () => {
  const play = core.practiceBoard([0, 6, 62]);
  for (let i = 1; i < 62; i++) {
    if (i === 6) continue;
    const cell = play(i).opened.at(-1);
    const x = i % 7,
      y = Math.floor(i / 7);
    assert.equal(cell.d, Math.min(x + y, 6 - x + y, 6 - x + 8 - y));
  }
  play(0);
  play(6);
  const final = play(62);
  assert.equal(final.opened.length, 63);
  assert(core.dailyBoard({ ...final, day: "2026-12-21" }).done);
});
test("requests settle even if a stalled transport ignores cancellation", async () => {
  const slot = core.requestSlot();
  const stall = () => new Promise(() => {});
  let signal;
  const pending = slot.run(1000, (s) => {
    signal = s;
    return stall();
  });
  const current = slot.run(1000, async () => 42);
  assert.equal(signal.aborted, true);
  assert.deepEqual(await pending, { cancelled: true });
  assert.deepEqual(await current, { result: 42 });
  assert.equal((await slot.run(5, stall)).error.message, "timeout");
  const failure = await slot.run(1000, () => {
    throw new Error("account");
  });
  assert.equal(failure.error.message, "account");
});

test("guide example: count through a found cake, then turn down for the second step", () => {
  // A1 -> B1 (found cake) -> B2 (hidden snack). The third snack is far away.
  const play = core.practiceBoard([1, 8, 62], [2, 3, 4]);
  assert.equal(play(0).opened[0].d, 1);
  const afterCake = play(1);
  assert.equal(afterCake.opened[1].food, 2);
  assert.equal(afterCake.opened[0].d, 2);
  const next = play(8);
  assert.equal(next.opened[2].food, 3);
  assert.equal(next.opened[0].d, 14);
  assert.equal(next.opened.length, 3);
});
