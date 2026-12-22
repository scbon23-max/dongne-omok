"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { create, restore, dailyPets, species, board } = require("../animal-pang/core.js");

test("the original animals stay in order through December 22 in Korea", () => {
  const original = [0, 1, 2, 3, 4, 5];
  assert.deepEqual(dailyPets(20261221), original);
  assert.deepEqual(dailyPets(20261222), original);
  assert.ok(dailyPets(20261223).some((pet) => pet >= original.length));
});

test("20 distinct animals rotate in six visually distinct slots on Korean calendar days", () => {
  assert.equal(species.length, 20);
  assert.equal(new Set(species).size, 20);
  assert.equal(board.K, 6);
  const all = new Set(), lineups = [];
  // Covers month/year boundaries and the leap day of 2028.
  for (let day = Date.UTC(2026,11,23); day < Date.UTC(2030,0,1); day += 86400000) {
    const seed = Number(new Date(day).toISOString().slice(0,10).replaceAll("-", ""));
    const picks = dailyPets(seed);
    assert.equal(picks.length, 6);
    assert.equal(new Set(picks).size, 6);
    assert.deepEqual(dailyPets(seed), picks);
    assert.notDeepEqual(picks, lineups.at(-1));
    for (const id of picks) {
      assert.ok(species[id]);
      all.add(id);
    }
    lineups.push(picks);
    if (lineups.length >= 7) assert.equal(new Set(lineups.slice(-7).flat()).size, 20);
  }
  assert.equal(all.size, 20);
});

test("appearance draws, reopening and replay do not affect the seeded board or score", () => {
  for (const day of [20261222, 20261223, 20261231, 20270101, 20280229]) {
    const expected = create(day);
    let current = create(day);
    const moves = [];
    const cast = dailyPets(day);
    while (current.game.left) {
      const [a,b] = expected.hint();
      const step = [a,b,false];
      moves.push(step);
      dailyPets(20271201);
      assert.deepEqual(dailyPets(day),cast);
      assert.deepEqual(current.play(...step),expected.play(...step));
      if (current.game.left === 10) current = restore(day,moves);
      assert.deepEqual(current.game,expected.game);
    }
  }
});
