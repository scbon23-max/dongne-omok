"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { create, restore, dailyPets, species, board } = require("../animal-pang/core.js");

test("published Korean days keep their exact animals when resumed after the change", () => {
  const original = [0, 1, 2, 3, 4, 5];
  assert.deepEqual(dailyPets(20261221), original);
  assert.deepEqual(dailyPets(20261222), original);
  assert.deepEqual(dailyPets(20261223), [6, 7, 15, 16, 10, 11]);
  assert.deepEqual(dailyPets(20261224), [6, 12, 2, 9, 4, 13]);
});

const conflicts = [
  ["고양이", "사자"], ["여우", "사자"], ["코알라", "펭귄"],
  ["강아지", "곰"], ["강아지", "판다"], ["강아지", "레서판다"],
  ["고양이", "기린"], ["여우", "기린"], ["강아지", "여우"],
  ["강아지", "고양이"], ["레서판다", "곰"], ["펭귄", "판다"],
];

test("from Dec 25, avoid all 12 pairs and cover all animals in each four-day block", () => {
  const first = Date.UTC(2026, 11, 25);
  let counts, covered;
  for (let i = 0; i < 12 * 305; i++) {
    if (i % 12 === 0) counts = new Array(species.length).fill(0);
    if (i % 4 === 0) covered = new Set();
    const date = new Date(first + i * 86400000).toISOString().slice(0, 10);
    const picks = dailyPets(Number(date.replaceAll("-", "")));
    const names = picks.map(id => species[id]);
    for (const [a, b] of conflicts)
      assert.ok(!names.includes(a) || !names.includes(b), date + " " + a + " / " + b);
    // Keep the existing near-identical faces apart as well.
    for (const group of [
      ["고양이", "여우", "레서판다"], ["토끼", "돼지"], ["개구리", "거북이", "공룡"],
      ["코끼리", "고래", "펭귄"], ["병아리", "사자", "기린"], ["판다", "양", "물범"],
    ]) assert.ok(group.filter(p => names.includes(p)).length <= 1, date);
    for (const id of picks) {
      covered.add(id);
      counts[id]++;
    }
    if (i % 4 === 3) assert.equal(covered.size, 20, date);
    if (i % 12 === 11) assert.ok(counts.every(n => n === 3 || n === 4), date);
  }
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
  for (const day of [20261222, 20261223, 20261224, 20261225, 20261231, 20270101, 20280229]) {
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
