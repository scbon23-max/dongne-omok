// All entropy comes from the server's KST date. No nickname, clock or run identifier.
(function (scope) {
  "use strict";
  const MOVES = 20,
    STAGE_SIZE = 6;
  const rewards = [3000, 5000, 8000];
  const W = 7,
    H = 9,
    N = W * H,
    K = 6,
    FILL = 30,
    ids = Array.from({ length: N }, (_, i) => i),
    x = (i) => i % W,
    y = (i) => Math.floor(i / W),
    type = (n) => n % K,
    skill = (n) => Math.floor(n / K);
  function lines(b) {
    const groups = [];
    for (const d of [1, W]) {
      const len = d === 1 ? W : H;
      for (let j = 0; j < N / len; j++) {
        const start = d === 1 ? j * W : j;
        for (let p = 0, q; p < len; p = q) {
          const a = start + p * d;
          for (q = p + 1; q < len && type(b[start + q * d]) === type(b[a]); q++) {}
          if (q - p < 3) continue;
          const cells = Array.from({ length: q - p }, (_, k) => a + k * d);
          const g = { cells: new Set(cells), long: q - p, dir: d };
          for (let m = groups.length - 1; m >= 0; m--)
            if (cells.some((i) => groups[m].cells.has(i))) {
              const old = groups.splice(m, 1)[0];
              old.cells.forEach((i) => g.cells.add(i));
              g.dir = 0;
              g.long = Math.max(g.long, old.long);
            }
          groups.push(g);
        }
      }
    }
    for (let a = 0; a < N - W; a++) {
      if (x(a) === W - 1) continue;
      const t = type(b[a]);
      if (type(b[a + 1]) === t && type(b[a + W]) === t && type(b[a + W + 1]) === t)
        groups.push({ cells: new Set([a, a + 1, a + W, a + W + 1]), square: true });
    }
    return groups;
  }
  const adjacent = (a, b) =>
    a >= 0 && b >= 0 && a < N && b < N && Math.abs(x(a) - x(b)) + Math.abs(y(a) - y(b)) === 1;
  const exchange = (b, a, c) => {
    const copy = b.slice();
    [copy[a], copy[c]] = [copy[c], copy[a]];
    return copy;
  };
  const pair = (b, a, c) => skill(b[a]) === 4 || skill(b[c]) === 4 || !!(skill(b[a]) && skill(b[c]));
  const board = Object.freeze({
    W,
    H,
    K,
    FILL,
    ids: Object.freeze(ids),
    x,
    y,
    type,
    skill,
    adjacent,
    exchange,
  });
  function create(seed) {
    if (!Number.isInteger(seed) || seed < 20000101 || seed > 99991231) throw Error("seed");
    let game;
    function random(limit = K) {
      game.seed = (Math.imul(1664525, game.seed) + 1013904223) >>> 0;
      return Math.floor((game.seed * limit) / 4294967296);
    }
    function hint(b) {
      let best = null,
        max = 0;
      for (const i of ids)
        for (const j of [i + 1, i + W]) {
          if (!adjacent(i, j)) continue;
          const val = pair(b, i, j)
            ? 10
            : type(b[i]) === type(b[j])
              ? 0
              : lines(exchange(b, i, j)).reduce(
                  (n, g) =>
                    n +
                    g.cells.size +
                    (g.square ? 2 : 0) +
                    game.gold.filter((t) => g.cells.has(t)).length * 2,
                  0,
                );
          if (val && game.left < MOVES) return [i, j];
          if (val > max) {
            max = val;
            best = [i, j];
          }
        }
      return best;
    }
    function build(stock = []) {
      let b;
      do {
        b = [];
        for (let i = 0; i < N; i++) {
          let t;
          do {
            t = random();
          } while (
            (x(i) > 1 && t === b[i - 1] && t === b[i - 2]) ||
            (y(i) > 1 && t === b[i - W] && t === b[i - 2 * W]) ||
            (x(i) > 0 && y(i) > 0 && t === b[i - 1] && t === b[i - W] && t === b[i - W - 1])
          );
          b.push(t);
        }
        stock.forEach((s, k) => {
          const at = (k * 23 + 31) % N;
          b[at] += s * K;
        });
      } while (!hint(b));
      return b;
    }
    function fresh() {
      const today = seed;
      game = {
        v: "pets1",
        day: today,
        seed: today,
        left: MOVES,
        score: 0,
        combo: 0,
        gold: [],
        stage: 0,
        heat: 0,
        fever: 0,
        used: false,
        cleared: 0,
        bursts: 0,
      };
      for (let row = 0; row < 3; row++)
        for (let col = 0; col < 2; col++) {
          game.gold.push((row * 3 + random(2) + Number(row === 0)) * W + 1 + col * 3 + random(2));
        }
      game.b = build();
    }
    function wave(b, groups, order, forced, n, stamp, hot) {
      const hit = new Set(),
        born = new Map(),
        preferred = new Map(),
        shots = [];
      let squares = 0;
      for (const { cells, long, dir, square } of groups) {
        cells.forEach((i) => hit.add(i));
        if (square) {
          squares++;
          continue;
        }
        if (cells.size < 4) continue;
        const all = [...cells],
          center = all.find(
            (i) =>
              [i - W, i + W].some((j) => cells.has(j)) &&
              [i - 1, i + 1].some((j) => adjacent(i, j) && cells.has(j)),
          );
        const at = [...order, center, all[Math.floor(all.length / 2)], ...all].find(
          (i) => cells.has(i) && !skill(b[i]),
        );
        if (at != null) born.set(at, type(b[at]) + K * (long >= 5 ? 4 : dir === 0 ? 3 : dir === 1 ? 1 : 2));
      }
      const area = (i, r) =>
        ids.forEach((j) => {
          if (Math.max(Math.abs(x(i) - x(j)), Math.abs(y(i) - y(j))) <= r) hit.add(j);
        });
      if (stamp >= 0)
        area(Math.min(H - 2, Math.max(1, y(stamp))) * W + Math.min(W - 2, Math.max(1, x(stamp))), 1);
      if (forced) {
        const [l, r] = order;
        hit.add(l);
        hit.add(r);
        if (skill(b[l]) === 4 && skill(b[r]) === 4) ids.forEach((j) => hit.add(j));
        else if (skill(b[l]) === 4 || skill(b[r]) === 4) {
          preferred.set(l, type(b[r]));
          preferred.set(r, type(b[l]));
        } else area(l, 2);
      }
      for (let z = 0; z < 2 * squares && hit.size < N; z++) {
        const rest = game.gold.filter((i) => !hit.has(i));
        const opts = rest.length ? rest : ids.filter((i) => !hit.has(i));
        const target = opts[random(opts.length)];
        shots.push(target);
        hit.add(target);
      }
      for (const i of hit) {
        const k = skill(b[i]);
        if (k === 1 || k === 2)
          ids.forEach((j) => {
            if (k === 1 ? y(j) === y(i) : x(j) === x(i)) hit.add(j);
          });
        if (k === 3) area(i, 1);
        if (k === 4)
          ids.forEach((j) => {
            if (type(b[j]) === (preferred.get(i) ?? type(b[i]))) hit.add(j);
          });
      }
      const next = [],
        drop = [];
      for (let col = 0; col < W; col++) {
        let w = col + (H - 1) * W;
        for (let src = w; src >= 0; src -= W) {
          if (hit.has(src) && !born.has(src)) continue;
          next[w] = born.get(src) ?? b[src];
          drop[w] = (w - src) / W;
          w -= W;
        }
        const count = 1 + y(w);
        for (; w >= 0; w -= W) {
          next[w] = random();
          drop[w] = count;
        }
      }
      const coins = game.gold.filter((i) => hit.has(i));
      game.gold = game.gold.filter((i) => !hit.has(i));
      const finish = coins.length > 0 && !game.gold.length;
      const gain =
        (hit.size * 100 + born.size * 150) * n * (hot ? 2 : 1) + (finish ? rewards[game.stage] : 0);
      game.cleared += hit.size;
      if (!hot) game.heat = Math.min(FILL, game.heat + hit.size);
      return {
        hit: [...hit],
        next,
        drop,
        gain,
        special: [...born.values()].map(skill),
        n,
        shots,
        coins,
        gold: game.gold.slice(),
        heat: game.heat,
        finish,
        hot,
      };
    }
    function play(i, j, stamp = false) {
      if (!game.left || (stamp ? game.used || !ids.includes(i) : !adjacent(i, j))) return null;
      let b = stamp ? game.b : exchange(game.b, i, j),
        groups = lines(b),
        forced = !stamp && pair(b, i, j),
        steps = [];
      if (!groups.length && !forced && !stamp) return null;
      if (stamp) game.used = true;
      else game.left--;
      const hot = game.fever > 0;
      do {
        const step = wave(
          b,
          groups,
          steps.length ? [] : [j, i],
          forced,
          steps.length + 1,
          stamp && !steps.length ? i : -1,
          hot,
        );
        game.score += step.gain;
        b = step.next;
        steps.push(step);
        forced = false;
        groups = lines(b);
      } while (groups.length);
      const won = !game.gold.length && game.stage < 3 ? rewards[game.stage++] : 0;
      if (won && game.stage < 3 && game.left) {
        const pattern = game.stage === 1 ? [2, 12, 21, 34, 50, 60] : [0, 6, 24, 38, 56, 62];
        game.gold = pattern.map((cell) => (game.day % 2 ? cell : W * y(cell) + W - 1 - x(cell)));
      }
      const shuffled = game.left > 0 && !hint(b);
      game.b = shuffled ? build(b.map(skill).filter(Boolean)) : b;
      game.combo = Math.max(game.combo, steps.length);
      if (hot && !stamp) game.fever--;
      const start = !hot && game.heat >= FILL && game.left > 0;
      if (start) {
        game.fever = Math.min(3, game.left);
        game.heat = 0;
        game.bursts++;
      }

      return { steps, shuffled, start, won };
    }

    fresh();
    return {
      get game() {
        return game;
      },
      play,
      hint: () => hint(game.b),
      lines,
      ...board,
    };
  }

  // Restore only complete, legal moves. A damaged journal must never leave a
  // partially replayed board or attach unrelated moves to the previous run.
  function restore(seed, moves) {
    if (!Array.isArray(moves) || moves.length > MOVES + 1) return null;
    const engine = create(seed);
    for (const move of moves) {
      if (!Array.isArray(move) || move.length !== 3) return null;
      const [a, b, stamp] = move;
      if (
        !Number.isInteger(a) ||
        !Number.isInteger(b) ||
        typeof stamp !== "boolean" ||
        (stamp && a !== b) ||
        !engine.play(a, b, stamp)
      )
        return null;
    }
    return engine;
  }

  function stats(game) {
    return {
      moves: MOVES - game.left,
      score: game.score,
      combo: game.combo,
      fevers: game.bursts,
      cleared: game.cleared,
      gold: STAGE_SIZE * game.stage + (game.gold.length ? STAGE_SIZE - game.gold.length : 0),
    };
  }
  // Appearance only. Keep six logical tile types and never consume gameplay RNG.
  const species = [
    "고양이", "토끼", "개구리", "코끼리", "병아리", "판다",
    "여우", "돼지", "거북이", "펭귄", "사자", "양", "코알라", "곰",
    "레서판다", "공룡", "고래", "기린", "강아지", "물범",
  ];
  const petRotationStart = 20261223;
  const {
    고양이, 여우, 레서판다, 강아지, 병아리, 곰, 사자, 기린, 판다, 양, 물범,
    펭귄, 코끼리, 고래, 코알라, 토끼, 돼지, 개구리, 거북이, 공룡,
  } = Object.fromEntries(species.map((name, id) => [name, id]));

  function petShuffle(items, block, salt) {
    const pool = items.slice();
    let n = Math.imul(block + 1, 0x9e3779b1) + Math.imul(salt, 0x85ebca6b);
    for (let j = pool.length - 1; j > 0; j--) {
      n ^= n << 13;
      n ^= n >>> 17;
      n ^= n << 5;
      const k = Math.floor(((n >>> 0) * (j + 1)) / 4294967296);
      [pool[j], pool[k]] = [pool[k], pool[j]];
    }
    return pool;
  }

  // Each trio has one extra appearance per four days, shared equally over 12 days.
  // Only the first pet can clash with the preceding column. Repeated pets occupy
  // alternating days, so even two repeats can always fit on opposite days.
  function trio(block, salt, pets, previous, avoid) {
    const extra = petShuffle(pets, Math.floor(block / 3), salt)[block % 3];
    const [a, b] = pets.filter((p) => p !== extra);
    const orders = [
      [extra, a, extra, b], [extra, b, extra, a],
      [a, extra, b, extra], [b, extra, a, extra],
    ];
    return petShuffle(orders, block, salt + 10).find((order) =>
      !previous || order.every((pet, day) => pet !== pets[0] || previous[day] !== avoid)
    );
  }

  function petBlock(block) {
    // Dog replaces an orange pet. Cat/fox can only take chick/bear, leaving
    // lion/giraffe for red panda/dog and keeping both away from bear.
    const warm = [고양이, 여우, 레서판다, 강아지];
    const accent = [...petShuffle([병아리, 곰], block, 1), ...petShuffle([사자, 기린], block, 2)];
    const order = petShuffle([0, 1, 2, 3], block, 3);
    const orange = order.map((i) => warm[i]);
    const neutral = trio(block, 4, [판다, 양, 물범], orange, 강아지);
    const blue = trio(block, 5, [펭귄, 코끼리, 고래], neutral, 판다);
    const pink = trio(block, 6, [코알라, 토끼, 돼지], blue, 펭귄);
    const green = trio(block, 7, [개구리, 거북이, 공룡]);
    return order.map((i, d) => [orange[d], pink[d], green[d], blue[d], accent[i], neutral[d]]);
  }

  function dailyPets(seed) {
    // Freeze the two published rotations, including games resumed after midnight.
    if (seed < petRotationStart) return [0, 1, 2, 3, 4, 5];
    if (seed === 20261223) return [6, 7, 15, 16, 10, 11];
    if (seed === 20261224) return [6, 12, 2, 9, 4, 13];
    const date = Date.UTC(Math.floor(seed / 10000), Math.floor(seed / 100) % 100 - 1, seed % 100);
    const offset = (date - Date.UTC(2026, 11, 25)) / 86400000;
    const block = Math.floor(offset / 4);
    const days = petBlock(block);
    // Compare only with the previous block's fixed last day. Never replay history.
    if (block > 0 && offset % 4 < 2) {
      const last = petBlock(block - 1)[3];
      if (days[0].filter((pet, i) => pet === last[i]).length >= 4)
        [days[0], days[1]] = [days[1], days[0]];
    }
    return days[offset % 4];
  }
  const core = { create, restore, stats, board, species, dailyPets, petRotationStart };
  if (typeof module !== "undefined" && module.exports) module.exports = core;
  else scope.AnimalPangCore = core;
})(globalThis);
