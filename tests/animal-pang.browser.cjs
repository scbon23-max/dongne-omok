const { chromium } = require("playwright-core");
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const { create, restore, stats, dailyPets } = require("../animal-pang/core.js");
const base = path.join(__dirname, "..");
const index = fs
  .readFileSync(path.join(base, "index.html"), "utf8")
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
  .replace(/<link\b[^>]*>/gi, "");
const seed = 20261221;
test("Daily board and identical input replay with a single free punch", () => {
  const main = create(seed),
    replay = create(seed);
  assert.notDeepEqual(main.game.b, create(seed + 1).game.b);
  for (let turn = 0; turn < 20; turn++) {
    if (turn === 5) {
      assert.deepEqual(main.play(0, 0, true), replay.play(0, 0, true));
      assert.equal(main.play(0, 0, true), null);
    }
    assert.deepEqual(main.game, replay.game);
    const move = main.hint();
    assert.deepEqual(main.play(...move), replay.play(...move));
  }
  assert.equal(main.game.left, 0);
  assert.deepEqual(main.game, replay.game);
});
test("Daily square targets and refills follow earlier moves, unaffected by hints or missed swaps", () => {
  const first = create(seed),
    replay = create(seed),
    alternate = create(seed);
  replay.hint();
  assert.equal(replay.play(0, 1), null);
  const original = first.play(4, 11);
  assert.deepEqual(replay.play(4, 11), original);
  assert.deepEqual(replay.game, first.game);
  assert.ok(alternate.play(7, 14));
  const later = alternate.play(4, 11).steps[0];
  const square = (step) => step.hit.filter((cell) => !step.shots.includes(cell));
  assert.deepEqual(square(later), square(original.steps[0]));
  assert.notDeepEqual(later.shots, original.steps[0].shots);
  assert.deepEqual(
    restore(seed, [
      [7, 14, false],
      [4, 11, false],
    ]).game,
    alternate.game,
  );
});
test("Special swaps cover the illustrated area plus each effect, matching pets or the entire board", () => {
  for (const [left, right] of [
    [1, 3],
    [4, 1],
    [4, 4],
  ]) {
    const e = create(seed);
    const b = e.game.b;
    b[30] += left * e.K;
    b[31] += right * e.K;
    const expected = e.ids.filter((i) => {
      if (right === 4 || e.y(i) === 4) return true;
      if (left === 4) return e.type(b[i]) === e.type(b[31]);
      return Math.abs(e.x(i) - 3) <= 2 && Math.abs(e.y(i) - 4) <= 2;
    });
    assert.deepEqual(new Set(e.play(30, 31).steps[0].hit), new Set(expected));
  }
});
test("Resume keeps fever, scores and the free punch, and rejects a broken move history", () => {
  const moves = [
    [22, 23, false],
    [5, 6, false],
    [14, 15, false],
  ];
  const game = restore(seed, moves).game;
  assert.equal(game.fever, 1);
  assert.equal(stats(game).score, 19500);
  assert.equal(stats(game).moves, 3);
  const punched = restore(seed, [...moves, [0, 0, true]]).game;
  assert.equal(punched.fever, 1);
  assert.equal(punched.left, game.left);
  assert.ok(punched.used);
  for (const bad of [
    null,
    [null],
    [...moves, [63, 63, true]],
    [
      [0, 0, true],
      [1, 1, true],
    ],
    [[0, 6, false]],
    [[0, 1, "false"]],
    [[0, 1, true]],
  ]) {
    assert.equal(restore(seed, bad), null);
  }
  assert.deepEqual(restore(seed, moves).game, game);
});
test("Clearing all three gold stages awards each bonus once and reports all 18 tiles", () => {
  const e = create(seed),
    g = e.game;
  for (const [i, bonus] of [3000, 5000, 8000, 0].entries()) {
    // A rainbow pair clears every tile, regardless of the day's layout.
    for (const idx of [0, 1]) g.b[idx] = e.type(g.b[idx]) + 4 * e.K;
    const turn = e.play(0, 1);
    assert.equal(turn.won, bonus);
    assert.equal(stats(g).gold, 6 * Math.min(i + 1, 3));
    assert.equal(g.stage, Math.min(i + 1, 3));
  }
});
test("Menu visibility, account sessions, ranked results and one-click sharing", async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  for (const [nickname, admin] of [
    ["일반", false],
    ["다른운영자", true],
    ["구나", true],
  ]) {
    const page = await browser.newPage({
      viewport: { width: 360, height: 740 },
      hasTouch: true,
      reducedMotion: "reduce",
    });
    const errors = [],
      calls = [],
      runs = new Map();
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(4600);
    let sent = false;
    await page.route("**/*", async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.origin !== "https://offline.test") return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: index });
      if (url.pathname === "/rest/v1/rpc/animal_pang") {
        const body = request.postDataJSON();
        calls.push(body);
        const { p_action: act, p_run: run, p_day: d, p_stats: stats } = body;
        if (act === "start" && !runs.has(run)) runs.set(run, null);
        if (act === "finish") runs.set(run, stats.score);
        if (act === "share") sent = true;
        const day = d || "2026-12-21",
          best = Math.max(0, ...runs.values()),
          mine =
            day === "2026-12-21" && runs.size
              ? { nickname, tries: runs.size, best: best || null, place: best ? 1 : null }
              : null;
        return route.fulfill({
          json: {
            day,
            today: "2026-12-21",
            first: "2026-12-20",
            mine,
            seed,
            people: mine ? [mine] : [],
            history: [],
            status: sent ? "queued" : best ? "ready" : "unavailable",
          },
        });
      }
      if (/^\/(animal-pang\/|assets\/|styles.css)/.test(url.pathname))
        return route.fulfill({ path: path.join(base, url.pathname.slice(1)) });
      return route.abort();
    });
    await page.goto("https://offline.test/");
    await page.addStyleTag({ path: path.join(base, "styles.css") });
    await page.addStyleTag({ path: path.join(base, "rank-hub.css") });
    await page.evaluate(
      ({ nickname, admin }) => {
        localStorage.setItem("omok_auth", JSON.stringify({ nick: nickname, h: "fixture" }));
        window.OMOK_CONFIG = { SUPABASE_URL: "https://offline.test", SUPABASE_ANON_KEY: "fake" };
        window.Db = {
          loginHash: async () => ({ ok: true, account: { is_admin: admin } }),
          ensureAdmin: async () => {},
        };
        window.SB = {};
      },
      { nickname, admin },
    );
    for (const file of [
      "renju.js",
      "game-catalog.js",
      "food-hunt/core.js",
      "food-hunt/game.js",
      "animal-pang/core.js",
      "animal-pang/game.js",
      "rank-hub.js",
      "game.js",
    ])
      await page.addScriptTag({ path: path.join(base, file) });
    const menu = () => page.locator("#lobby").waitFor({ state: "visible" });
    await menu();
    assert.equal(await page.locator("#lobby [data-game=animal]").count(), 1);
    assert.equal(await page.locator("#lobby [data-game=food]").count(), 1);
    assert.equal(calls.length, 0);
    const lobbyLoopPaused = () => page.locator("#silence-el").evaluate((el) => el.paused);
    // A returning member can tap a game as their very first gesture. Also exercise
    // the case where a previous lobby gesture has already unlocked the media loop.
    if (!admin) {
      await page.tap("#lobby-online-btn");
      await page.tap("#lobby-online-modal .modal-close");
    }
    const wasPaused = !admin && await lobbyLoopPaused();
    const field = page.locator("#animalgame"),
      tiles = field.locator(".tile");
    const launch = async () => {
      await page.tap("#lobby [data-game=animal]");
      await tiles.first().waitFor({ state: "visible" });
    };
    await launch();
    assert.equal(await tiles.count(), 63);
    assert.equal(await lobbyLoopPaused(), true);
    assert.equal(calls[0].p_nick, nickname);
    assert.equal(calls[0].p_action, "board");
    if (admin) {
      assert.deepEqual(errors, []);
      await page.close();
      continue;
    }
    const restart = field.locator(".restart");
    assert.ok(await restart.isDisabled());
    assert.equal(await field.locator("#pd-vibration").getAttribute("aria-pressed"), "false");
    const engine = create(seed);
    const initial = JSON.stringify(engine.game.b);
    async function step() {
      const [a, b] = engine.hint();
      engine.play(a, b);
      await tiles.nth(a).tap();
      await tiles.nth(b).tap();
      await page.waitForFunction(
        (left) =>
          document.querySelector("#animalgame").shadowRoot?.querySelector("#pd-left")?.textContent ===
          String(left),
        engine.game.left,
      );
      await page.waitForTimeout(65);
    }
    await step();
    const sound = field.locator("#pd-sound");
    const replay = field.locator(".score-replay");
    const popup = field.locator(".payoff");
    assert.equal(await sound.getAttribute("aria-pressed"), "true");
    await sound.tap();
    assert.equal(await sound.getAttribute("aria-pressed"), "false");
    assert.equal(await field.locator(".payoff:visible").count(), 1);
    assert.equal(
      await field.locator(".pay-points").textContent(),
      "+" + engine.game.score.toLocaleString("ko-KR") + "점",
    );
    assert.match(await field.locator(".pay-detail").textContent(), /보너스 3,000점 포함/);
    await popup.waitFor({ state: "hidden", timeout: 5200 });
    await replay.tap();
    const scores = await field.locator(".pay-list div span:last-child").allTextContents();
    assert.equal(scores.length, 6);
    assert.match(await field.locator(".pay-name").textContent(), /네모팡 \+12칸/);
    const causes = await field.locator(".pay-list div span:nth-child(2)").allTextContents();
    assert.deepEqual(
      causes.map((s) => Number(s.match(/네모팡 \+(\d+)칸/)?.[1] || 0)),
      [2, 4, 4, 0, 2, 0],
    );
    assert.equal(
      scores.reduce((total, s) => total + Number(s.replace(/\D/g, "")), 0),
      engine.game.score,
    );
    await field.locator(".dismiss").tap();
    assert.equal(await popup.isVisible(), false);
    await field.locator(".return").tap();
    assert.equal(await lobbyLoopPaused(), wasPaused);
    await menu();
    await launch();
    assert.equal(await sound.getAttribute("aria-pressed"), "false");
    await sound.tap();
    assert.equal(await sound.getAttribute("aria-pressed"), "true");
    assert.equal(await field.locator("#pd-left").textContent(), "19");
    for (let i = 1; i < 20; i++) await step();
    await field.locator(".actions .share:enabled").waitFor();
    assert.ok(await restart.isHidden());
    assert.equal(runs.size, 1);
    assert.equal([...runs.values()][0], engine.game.score);
    await field.locator(".history").tap();
    await page.locator(".rg-games [data-val=animal][aria-pressed=true]").waitFor();
    await page.locator(".rg-period [data-act=prev]:enabled").tap();
    await page.locator(".rg-period").filter({ hasText: "12월 20일" }).waitFor();
    await page.locator(".rg-exit").tap();
    await field.locator(".actions .share").tap();
    await page.waitForFunction(
      () =>
        document.querySelector("#animalgame").shadowRoot.querySelector(".actions .share").textContent ===
        "공유 대기",
    );
    assert.equal(calls.filter((b) => b.p_action === "share").length, 1);
    assert.deepEqual(calls.find((b) => b.p_action === "share").p_stats, {
      tries: 1,
      best: engine.game.score,
    });
    await field.locator(".again").tap();
    assert.equal(
      JSON.stringify(await tiles.evaluateAll((ns) => ns.map((n) => Number(n.dataset.ball)))),
      initial,
    );
    await field.locator(".punch").tap();
    await tiles.nth(20).tap();
    await field.locator(".restart:enabled").waitFor();
    await field.locator(".daily").filter({ hasText: "2회 도전" }).waitFor();
    assert.equal(runs.size, 2);
    const daily = await field.locator(".daily").textContent();
    const partial = await field.locator("#pd-score").textContent();
    assert.notEqual(partial, "0");
    await restart.tap();
    await field.locator(".resume").tap();
    assert.equal(await field.locator("#pd-score").textContent(), partial);
    assert.ok(await field.locator(".punch").isDisabled());
    await restart.tap();
    await field.locator(".confirm-restart").tap();
    assert.equal(await field.locator("#pd-score").textContent(), "0");
    assert.equal(await field.locator("#pd-combo").textContent(), "0");
    assert.equal(await field.locator("#pd-left").textContent(), "20");
    assert.equal(await field.locator(".daily").textContent(), daily);
    assert.ok(await field.locator(".punch").isEnabled());
    assert.ok(await replay.isDisabled());
    assert.ok(await restart.isDisabled());
    assert.equal(runs.size, 2);
    await field.locator(".return").tap();
    await menu();
    await launch();
    assert.equal(
      JSON.stringify(await tiles.evaluateAll((ns) => ns.map((n) => Number(n.dataset.ball)))),
      initial,
    );
    assert.ok(await restart.isDisabled());
    await tiles.nth(3).tap();
    await tiles.nth(4).tap();
    await field.locator(".daily").filter({ hasText: "3회 도전" }).waitFor();
    assert.equal(runs.size, 3);
    assert.deepEqual([...runs.values()], [engine.game.score, null, null]);
    assert.equal(calls.filter((b) => b.p_action === "finish").length, 1);
    assert.equal(calls.filter((b) => b.p_action === "share").length, 1);
    assert.equal(
      calls.every((b) => b.p_nick === nickname && b.p_hash === "fixture"),
      true,
    );
    assert.deepEqual(errors, []);
    await page.close();
  }
});
const allBadges = [
  [15, 1],
  [19, 2],
  [37, 3],
  [40, 4],
];
async function phone(t, powers = [], iphone = false) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 320, height: 610 },
    ...(iphone
      ? { isMobile: true, userAgent: require("playwright-core").devices["iPhone 13"].userAgent }
      : {}),
    hasTouch: true,
    reducedMotion: "no-preference",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://offline.test") return route.abort();
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><body style="margin:0"><main id="animalgame"></main>' + index.match(/<dialog id="dng-rank"[\s\S]*?<\/dialog>/)[0],
      });
    if (/^\/(animal-pang\/|assets\/|styles.css)/.test(url.pathname))
      return route.fulfill({ path: path.join(base, url.pathname.slice(1)) });
    return route.abort();
  });
  await page.goto("https://offline.test/");
  await page.addStyleTag({ path: path.join(base, "styles.css") });
  await page.addStyleTag({ path: path.join(base, "rank-hub.css") });
  for (const file of ["animal-pang/core.js", "animal-pang/game.js", "rank-hub.js"])
    await page.addScriptTag({ path: path.join(base, file) });
  await page.evaluate(
    ({ seed, powers }) => {
      window.pulses = [];
      Object.defineProperty(navigator, "vibrate", {
        configurable: true,
        value: (pattern) => {
          window.pulses.push(pattern);
          return true;
        },
      });
      const create = AnimalPangCore.create;
      AnimalPangCore.create = (day) => {
        const engine = create(day);
        if (day === seed) for (const [index, power] of powers) engine.game.b[index] += engine.K * power;
        return engine;
      };
      const data = {
        day: "2026-12-21",
        today: "2026-12-21",
        seed,
        mine: null,
        people: [],
        history: [],
        status: "unavailable",
      };
      window.gameRequest = async () => data;
      window.startRound = () =>
        AnimalPang.enter(document.querySelector("main"), {
          assetUrl: (path) => path,
          nickname: "fixture",
          leave() {},
          request: (...args) => window.gameRequest(...args),
          openRank: options => RankHub.open("animal", {
            nick: "fixture",
            visible: () => true,
            daily: (_,day) => window.gameRequest("board",day || options.day),
            mayShare: options.canShare,
            share: (b,send) => window.gameRequest(send ? "share" : "board",b.day,null,{tries:b.self.tries,best:b.self.score})
          }, options.day),
        });
      window.startRound();
    },
    { seed, powers },
  );
  const game = page.locator("main"),
    tiles = game.locator(".tile");
  await game.locator(".with-reactions").waitFor();
  return { page, game, tiles, errors };
}
async function limitedPhone(t, tries, failure) {
  const ui = await phone(t);
  await ui.page.emulateMedia({ reducedMotion: "reduce" });
  await ui.game.locator(".return").tap();
  await ui.page.evaluate(({ tries, failure }) => {
    localStorage.clear();
    const firstDay = window.today = "2027-01-01";
    Date.now = () => Date.parse(window.today + "T12:00:00+09:00");
    window.starts = [];
    const runs = new Set();
    window.gameRequest = async (action, day, id, stats) => {
      const d = day || window.today;
      if (action === "start") {
        window.starts.push(id);
        if (failure === "other-device") tries = 10;
        if (!runs.has(id) && tries >= 10) throw Error("attempt_limit");
        if (!runs.has(id)) tries++;
        runs.add(id);
        if (failure === "lost-receipt" && window.starts.length === 1) throw Error("timeout");
      }
      const played = d === firstDay && tries > 0;
      return {
        day:d, today:window.today, seed:Number(d.replaceAll("-","")), attempt_limit:10,
        mine:played ? {tries,best:Math.max(12000,stats?.score || 0),place:1} : null,
        status:played ? "ready" : "unavailable", people:[], history:[],
      };
    };
    window.startRound();
  }, { tries, failure });
  await ui.game.locator(".daily").filter({hasText:"/10회 남음"}).waitFor();
  return ui;
}
test("Daily limit: first move, restart, final attempt, resume and the next midnight", async t => {
  const { page, game, tiles, errors } = await limitedPhone(t,8);
  const text = () => game.locator(".daily").innerText();
  assert.match(await text(),/2\/10회 남음/);
  assert.deepEqual(await page.evaluate(()=>window.starts),[]);
  await game.locator(".punch").tap();
  await tiles.first().tap();
  await game.locator(".restart:enabled").waitFor();
  assert.match(await text(),/1\/10회 남음/);
  await game.locator(".restart").tap();
  assert.match(await game.locator("#restart-note").innerText(),/남은 도전 1회/);
  await game.locator(".confirm-restart").tap();
  const engine = create(20270101);
  const move = async () => {
    const [a,b] = engine.hint();
    engine.play(a,b);
    await tiles.nth(a).tap();
    await tiles.nth(b).tap();
    await game.locator(engine.game.left ? ".score-replay:enabled" : ".cover:not([hidden])").waitFor();
  };
  await move();
  assert.match(await text(),/마지막 도전 중/);
  assert.ok(await game.locator(".restart").isDisabled());
  await game.locator(".return").tap();
  await page.evaluate(()=>window.startRound());
  await game.locator(".daily").filter({hasText:"마지막 도전 중"}).waitFor();
  assert.equal(await game.locator("#pd-left").textContent(),"19");
  while (engine.game.left) await move();
  const starts = await page.evaluate(()=>window.starts);
  assert.equal(new Set(starts).size,2);
  assert.equal(starts[1],starts[2]);
  assert.equal(await game.locator(".again").textContent(),"오늘 도전 완료");
  assert.ok(await game.locator(".again").isDisabled());
  assert.ok(await game.locator(".history").isEnabled());
  assert.ok(await game.locator(".finish .share").isEnabled());
  await page.evaluate(()=>{
    window.today="2027-01-02";
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await game.locator(".daily").filter({hasText:"오늘 10/10회 남음"}).waitFor();
  assert.ok(await game.locator(".cover").isHidden());
  assert.deepEqual(errors,[]);
});
test("Daily limit: tenth attempt retries with the same ID after a lost receipt", async t => {
  const {page,game,tiles,errors} = await limitedPhone(t,9,"lost-receipt");
  await game.locator(".punch").tap();
  await tiles.first().tap();
  await game.locator(".retry").tap();
  await game.locator(".daily").filter({hasText:"마지막 도전 중"}).waitFor();
  const starts = await page.evaluate(()=>window.starts);
  assert.equal(starts.length,2);
  assert.equal(starts[0],starts[1]);
  assert.ok(await game.locator(".restart").isDisabled());
  assert.ok(await game.locator(".punch").isDisabled());
  assert.deepEqual(errors,[]);
});
test("Daily limit: last attempt already used on another device cannot start a playable round", async t => {
  const {page,game,tiles,errors} = await limitedPhone(t,9,"other-device");
  await game.locator(".punch").tap();
  await tiles.first().tap();
  await game.locator(".finish h3").filter({hasText:"오늘의 도전 끝"}).waitFor();
  assert.ok(await game.locator(".again").isDisabled());
  assert.ok(await game.locator(".restart").isDisabled());
  assert.equal(await game.locator(".board").getAttribute("inert"),"");
  assert.ok(await game.locator(".history").isEnabled());
  await game.locator(".return").tap();
  await page.evaluate(()=>window.startRound());
  await game.locator(".finish h3").filter({hasText:"오늘의 도전 끝"}).waitFor();
  assert.equal(await page.evaluate(()=>window.starts.length),1);
  assert.deepEqual(errors,[]);
});
test("Idle gestures pick 5–10 different tiles every 5–10 seconds without changing the round", async (t) => {
  const { page, game, tiles, errors } = await phone(t, allBadges);
  await game.locator(".return").tap();
  const time = new Date("2026-12-21T03:00:00Z");
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 10000));
  await page.evaluate(() => {
    Math.random = () => 0;
    window.startRound();
  });
  await game.locator(".with-reactions").waitFor();
  const idle = game.locator(".idling");
  const state = () =>
    game.evaluate((host) => [
      host.shadowRoot.querySelector(".board").innerHTML,
      localStorage.getItem("animal-pang-v1:fixture"),
      window.pulses,
    ]);
  const before = await state();
  const names = ["cat-blink", "bunny-ear", "frog-hop", "trunk-sway", "chick-tuft", "panda-peek"];
  let untilNext = 5000;
  let previous = [];
  for (const [species, name] of names.entries()) {
    const count = 5 + species;
    const delay = species % 2 === 0 ? 10000 : 5000;
    // Force both timing boundaries and each group size, aiming the first draw at each species.
    await game.evaluate(
      (host, { species, count, delay, previous }) => {
        const choices = [...host.shadowRoot.querySelectorAll(".tile:not(.gold, .power)")].filter(
          (t) => !previous.includes(t.dataset.at),
        );
        const index = choices.findIndex((t) => +t.dataset.ball === species);
        if (index < 0) throw new Error("Species missing from fixture");
        const draws = [(species + 0.5) / 6, (index + 0.5) / choices.length, ...Array(count - 1).fill(0)];
        Math.random = () => draws.shift() ?? (delay === 10000 ? 0.99999 : 0);
      },
      { species, count, delay, previous },
    );
    await page.clock.runFor(untilNext - 1);
    assert.equal(await idle.count(), 0);
    await page.clock.runFor(1);
    assert.equal(await idle.count(), count);
    assert.equal(await game.locator(".tile:is(.gold, .power) .idling").count(), 0);
    const indices = await idle.evaluateAll((pets) => pets.map((pet) => pet.closest(".tile").dataset.at));
    assert.ok(indices.every((i) => !previous.includes(i)));
    previous = indices;
    const animations = await idle.evaluateAll((pets) =>
      pets.flatMap((pet) =>
        [null, "::before", "::after"].map((part) => getComputedStyle(pet, part).animationName),
      ),
    );
    assert.ok(animations.includes(name), animations.join(", "));
    await page.clock.runFor(800);
    assert.equal(await idle.count(), 0);
    untilNext = delay - 800;
  }
  assert.deepEqual(await state(), before);
  await page.evaluate(() => {
    Math.random = () => 0.99;
  });
  await page.clock.runFor(untilNext);
  assert.equal(await idle.count(), 10);
  await tiles.first().tap();
  assert.equal(await idle.count(), 0);
  const staysStill = async () => {
    await page.clock.fastForward(10000);
    assert.equal(await idle.count(), 0);
  };
  await staysStill();
  await game.locator("#pd-hint").tap();
  await staysStill();
  await game.locator(".punch").tap();
  await staysStill();
  await game.locator(".punch").tap();
  await game.locator(".guide").tap();
  await staysStill();
  await game.locator(".got").tap();
  await page.clock.fastForward(10000);
  assert.equal(await idle.count(), 10);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  assert.equal(await idle.count(), 0);
  await staysStill();
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await page.clock.fastForward(10000);
  assert.equal(await idle.count(), 10);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await idle.first().waitFor({ state: "detached" });
  await staysStill();
  assert.deepEqual(errors, []);
});
test("Idle gestures stay off throughout a resumed fever round", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tiles.nth(22).tap();
  await tiles.nth(23).tap();
  await game.locator(".score-replay:enabled").waitFor();
  await game.locator(".return").tap();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install();
  await page.evaluate(() => window.startRound());
  await game.locator(".fever-heading").waitFor();
  for (let i = 0; i < 3; i++) {
    await page.clock.fastForward(10000);
    assert.equal(await game.locator(".idling").count(), 0);
  }
  assert.deepEqual(errors, []);
});
test("Short phones keep the board, hint, punch and help within reach in both orientations", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tiles.nth(22).tap();
  await tiles.nth(23).tap();
  await game.locator(".score-replay:enabled").waitFor();
  await tiles.nth(0).tap();
  for (const [width, height] of [
    [320, 568],
    [375, 553],
    [345, 540],
    [360, 610],
    [390, 664],
    [393, 852],
    [667, 375],
    [844, 390],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height });
    const outside = await game.evaluate((main) => {
      const find = (s) => main.shadowRoot.querySelector(s).getBoundingClientRect();
      const rects = [
        ".mast",
        ".fever-heading",
        ".recordbar",
        ".dash",
        ".board",
        ".punch",
        ".guide",
        ".tip",
        ".fever",
      ];
      const bad = rects.filter((s) => {
        const r = find(s);
        return r.top < -1 || r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
      });
      if (find(".fever-heading").right > find(".feedback-controls").left) bad.push("title");
      if (Math.abs(find(".board").width / 7 - find(".board").height / 9) > 0.1) bad.push("grid");
      return bad;
    });
    assert.deepEqual(outside, [], width + "x" + height);
  }
  assert.deepEqual(errors, []);
});
test("A stalled attempt unlocks restart, retries the same ID and ignores a late reply", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    const original = window.gameRequest,
      timer = window.setTimeout;
    window.setTimeout = (f, ms, ...args) => timer(f, ms === 11000 ? 140 : ms, ...args);
    window.ids = [];
    window.gameRequest = async (action, day, id) => {
      const data = await original();
      if (action !== "start") return data;
      window.ids.push(id);
      if (window.ids.length === 1)
        return new Promise((resolve) => {
          window.late = () => resolve(data);
        });
      return { ...data, mine: { tries: 1, best: null } };
    };
  });
  await tiles.nth(3).tap();
  await tiles.nth(4).tap();
  await game.locator(".restart:enabled").tap();
  await game.locator(".restart-box .confirm-restart:enabled").waitFor({ timeout: 2000 });
  assert.equal(await game.locator(".confirm-restart").innerText(), "저장 후 다시하기");
  await game.locator(".confirm-restart").tap();
  await page.evaluate(() => window.late());
  const ids = await page.evaluate(() => window.ids);
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  assert.match(await game.locator(".daily").textContent(), /1회 도전/);
  assert.equal(await game.locator("#pd-left").textContent(), "20");
  assert.deepEqual(errors, []);
});
test("A lost finish receipt can be recovered and a delayed share is checked without sending twice", async (t) => {
  const { page, game, errors } = await phone(t);
  const engine = create(seed),
    moves = [];
  while (engine.game.left) {
    const [a, b] = engine.hint();
    engine.play(a, b);
    moves.push([a, b, false]);
  }
  await game.locator(".return").tap();
  await page.evaluate(async (moves) => {
    const id = crypto.randomUUID(),
      base = await window.gameRequest(),
      timer = window.setTimeout;
    localStorage.setItem("animal-pang-v1:fixture", JSON.stringify({ id, day: base.day, moves }));
    window.setTimeout = (f, ms, ...args) => timer(f, ms === 11000 ? 180 : ms, ...args);
    window.writes = [];
    window.reads = 0;
    window.gameRequest = async (action, day, key, stats) => {
      if (action === "board") {
        window.reads++;
        return structuredClone(base);
      }
      window.writes.push([action, key, stats]);
      if (action === "finish") {
        if (window.writes.length === 1) return new Promise(() => {});
        base.mine = { tries: 1, best: stats.score, place: 1 };
        base.status = "ready";
        return structuredClone(base);
      }
      if (action === "share") {
        base.status = "queued";
        return new Promise(() => {});
      }
      throw Error(action);
    };
    window.startRound();
  }, moves);
  await game.locator(".again:enabled").waitFor({ timeout: 2200 });
  assert.equal(await game.locator(".again").innerText(), "다시 저장");
  await game.locator(".again").tap();
  await game.locator(".actions .share:enabled").tap();
  await game.locator(".actions .share").filter({ hasText: "공유 대기" }).waitFor({ timeout: 2200 });
  const writes = await page.evaluate(() => window.writes);
  assert.equal(await page.evaluate(() => window.reads), 2);
  assert.deepEqual(
    writes.map((w) => w[0]),
    ["finish", "finish", "share"],
  );
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(writes[0][2].score, engine.game.score);
  assert.deepEqual(errors, []);
});
test("Restart preserves the current run if saving fails or the player cancels a delayed retry", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  await page.evaluate(() => {
    const request = window.gameRequest;
    window.ids = [];
    window.gameRequest = async (action, day, id) => {
      if (action === "start") {
        window.ids.push(id);
        if (window.ids.length < 3) throw new Error("offline");
        await new Promise((resolve) => {
          window.unblock = resolve;
        });
      }
      return request();
    };
  });
  const restart = game.locator(".restart");
  const confirm = game.locator(".confirm-restart");
  const box = game.locator(".restart-box");
  await tiles.nth(3).tap();
  await tiles.nth(4).tap();
  await game.locator(".restart:enabled").waitFor();
  await restart.tap();
  await confirm.tap();
  assert.ok(await box.isVisible());
  assert.equal(await game.locator("#pd-left").textContent(), "19");
  await confirm.tap();
  assert.ok(await confirm.isDisabled());
  await game.locator(".resume").tap();
  await restart.tap();
  await page.evaluate(() => window.unblock());
  await game.locator(".confirm-restart:enabled").waitFor();
  assert.ok(await box.isVisible());
  assert.equal(await game.locator("#pd-left").textContent(), "19");
  await confirm.tap();
  assert.equal(await game.locator("#pd-left").textContent(), "20");
  assert.equal(await game.locator("#pd-score").textContent(), "0");
  const ids = await page.evaluate(() => window.ids);
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 1);
  assert.deepEqual(errors, []);
});
test("Mobile vibration follows impacts, respects independent settings and handles unsupported devices", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  const vibration = game.locator("#pd-vibration");
  const sound = game.locator("#pd-sound");
  const pulses = () => page.evaluate(() => window.pulses);
  const swap = async (a, b) => {
    await tiles.nth(a).tap();
    await tiles.nth(b).tap();
  };
  const settled = () => game.locator(".score-replay:enabled").waitFor({ timeout: 15000 });
  await sound.tap();
  assert.equal(await sound.getAttribute("aria-pressed"), "false");
  assert.equal(await vibration.getAttribute("aria-pressed"), "true");
  await swap(0, 1);
  await game.locator(".msg").filter({ hasText: "다시 해봐요" }).waitFor();
  assert.deepEqual(await pulses(), []);
  await swap(...create(seed).hint());
  await settled();
  assert.deepEqual(await pulses(), [26, 20, [18, 48, 26]]);
  await swap(5, 6);
  await settled();
  assert.deepEqual(await pulses(), [26, 20, [18, 48, 26], 13]);
  await vibration.tap();
  await game.locator(".return").tap();
  await page.evaluate(() => window.startRound());
  await tiles.first().waitFor();
  assert.equal(await vibration.getAttribute("aria-pressed"), "false");
  await game.locator(".punch").tap();
  await tiles.nth(10).tap();
  await settled();
  assert.equal((await pulses()).length, 4);
  await vibration.tap();
  assert.equal((await pulses()).at(-1), 14);
  assert.equal(await sound.getAttribute("aria-pressed"), "false");
  await game.locator(".return").tap();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "vibrate", { value: undefined });
    window.startRound();
  });
  await tiles.first().waitFor();
  assert.equal(await vibration.isVisible(), false);
  assert.equal(await sound.isVisible(), true);
  assert.deepEqual(errors, []);
});
test("Leaving the page suppresses upcoming vibrations, and a blocked API never stops a move", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  await tiles.nth(3).tap();
  await page.evaluate(() => {
    window.addEventListener("pointerup", () => window.dispatchEvent(new Event("pagehide")), { once: true });
  });
  await tiles.nth(4).tap();
  await game.locator(".score-replay:enabled").waitFor();
  assert.deepEqual(await page.evaluate(() => window.pulses), []);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "vibrate", {
      value: () => {
        window.blocked = true;
        throw new Error("Vibration blocked");
      },
    });
  });
  await game.locator(".punch").tap();
  await tiles.nth(20).tap();
  await page.waitForFunction(() => window.blocked);
  await game.locator(".score-replay:enabled").waitFor({ timeout: 15000 });
  assert.deepEqual(errors, []);
});
test("Full-board pops stagger within the original beat, cap particles and precede the score", async (t) => {
  const { page, game, tiles, errors } = await phone(t, [
    [30, 4],
    [31, 4],
  ]);
  await game.evaluate((host) => {
    const root = host.shadowRoot;
    const fx = root.querySelector(".fx");
    const observer = new MutationObserver(() => {
      if (!fx.querySelector(".pop-core")) return;
      const animations = [...root.querySelectorAll(".reacting .ball")].map((ball) =>
        ball.getAnimations()[0].effect.getTiming(),
      );
      window.firstPop = {
        hits: animations.length,
        maxTime: Math.max(...animations.map((a) => a.delay + a.duration)),
        stages: new Set(animations.map((a) => a.delay)).size,
        cores: fx.querySelectorAll(".pop-core").length,
        pieces: fx.querySelectorAll(".shard,.glint").length,
        hidden: root.querySelector(".payoff").hidden,
      };
      observer.disconnect();
    });
    observer.observe(fx, { childList: true });
  });
  await tiles.nth(30).tap();
  await tiles.nth(31).tap();
  await page.waitForFunction(() => window.firstPop);
  const pop = await page.evaluate(() => window.firstPop);
  assert.equal(pop.hits, 63);
  assert.ok(pop.stages >= 3);
  assert.ok(pop.maxTime <= 296.01);
  assert.ok(pop.cores <= 24 && pop.pieces > 0 && pop.pieces <= 36);
  assert.ok(pop.hidden);
  await game.locator(".payoff:visible").waitFor();
  await game.locator(".score-replay:enabled").waitFor({ timeout: 15000 });
  await game.locator(".hit-fx").first().waitFor({ state: "detached" });
  assert.equal(await game.locator(".reacting").count(), 0);
  assert.deepEqual(errors, []);
});
test("Power badges, range previews, reaction sprites and guide fit a small phone", async (t) => {
  const { page, game, tiles, errors } = await phone(t, allBadges);
  assert.equal(await game.locator("h2").innerText(), "동물팡");
  assert.match(await game.locator("h2").evaluate((el) => getComputedStyle(el).fontFamily), /DongnePoster/);
  assert.equal(await game.locator(".board svg.badge").count(), 4);
  for (const [index, size, label] of [
    [15, 6, "가로 한 줄"],
    [19, 8, "세로 한 줄"],
    [37, 8, "3×3칸"],
    [40, 4, "옆 동물"],
  ]) {
    await tiles.nth(index).tap();
    assert.equal(await game.locator(".tile.aim").count(), size);
    assert.ok((await game.locator(".power-tip").textContent()).includes(label));
    await tiles.nth(index).tap();
    assert.equal(await game.locator(".tile.aim").count(), 0);
  }
  await game.locator(".guide").tap();
  assert.ok(await game.locator(".manual:modal").isVisible());
  assert.equal(await game.locator(".diagram .pet").count(), 12);
  await game.locator(".got").tap();
  await page.evaluate(() => {
    const field = document.querySelector("main").shadowRoot;
    window.sawReaction = false;
    // Count from the actual end of the move, before Playwright's next polling cycle.
    const replay = field.querySelector(".score-replay");
    const award = field.querySelector(".payoff");
    let settledAt;
    const popup = new MutationObserver(() => {
      if (replay.disabled) return;
      if (settledAt == null && !award.hidden) {
        settledAt = performance.now();
        window.awardFits = award.clientWidth > 0 && award.scrollWidth <= award.clientWidth + 1;
      } else if (settledAt != null && award.hidden) {
        window.awardDuration = performance.now() - settledAt;
        popup.disconnect();
      }
    });
    popup.observe(replay, { attributes: true, attributeFilter: ["disabled"] });
    popup.observe(award, { attributes: true, attributeFilter: ["hidden"] });
    new MutationObserver(() => {
      const face = field.querySelector(".reacting .pet");
      if (face && getComputedStyle(face).backgroundImage.includes("reactions.webp"))
        window.sawReaction = true;
    }).observe(field, { attributes: true, subtree: true, attributeFilter: ["class"] });
  });
  await game.locator(".punch").tap();
  await tiles.nth(23).tap();
  await page.waitForFunction(() => window.sawReaction);
  await page.waitForFunction(() => document.querySelector("main").shadowRoot.querySelector(".beam"));
  await page.waitForFunction(() => !document.querySelector("main").shadowRoot.querySelector(".reacting"));
  await game.locator(".score-replay:enabled").waitFor({ timeout: 15000 });
  assert.equal(await page.evaluate(() => window.pulses[0]), 30);
  await page.waitForFunction(() => window.awardDuration != null);
  assert.ok(await page.evaluate(() => window.awardDuration >= 1200));
  assert.ok(await page.evaluate(() => window.awardFits));
  assert.deepEqual(errors, []);
});
// Observe the real Web Audio output from Animal Pang in headless Chrome. Do not touch device volume.
async function soundPhone(t, iphone = false) {
  const phoneGame = await phone(t, [], iphone);
  const { page, game } = phoneGame;
  await page.evaluate((iphone) => {
    if (iphone)
      Object.defineProperty(navigator, "audioSession", { configurable: true, value: { type: "auto" } });
    const Native = window.AudioContext;
    window.contexts = [];
    window.toneCount = 0;
    window.primes = [];
    window.tracks = [];
    window.liveTracks = () =>
      window.tracks.filter((node) => !node.finished && node.context.state !== "closed");
    window.AudioContext = class extends Native {
      constructor(options) {
        super(options);
        window.contexts.push(this);
      }
      createBufferSource() {
        const node = super.createBufferSource();
        const start = node.start.bind(node);
        node.start = (...args) => {
          if (node.buffer?.length === 1) window.primes.push(navigator.userActivation.isActive);
          if (node.loop) {
            window.tracks.push(node);
            node.addEventListener("ended", () => {
              node.finished = true;
            });
          }
          return start(...args);
        };
        return node;
      }
      createOscillator() {
        window.toneCount++;
        return super.createOscillator();
      }
      createGain() {
        const node = super.createGain();
        // createMix starts with the master gain. Tap it without rerouting the destination.
        if (!this.meter) {
          this.meter = this.createAnalyser();
          this.meter.fftSize = 8192;
          node.connect(this.meter);
        }
        return node;
      }
    };
    window.hasSignal = () => {
      const ctx = window.contexts.at(-1);
      if (!ctx?.meter || ctx.state !== "running") return false;
      const pcm = new Float32Array(ctx.meter.fftSize);
      ctx.meter.getFloatTimeDomainData(pcm);
      return pcm.some((v) => Math.abs(v) > 0.002);
    };
  }, iphone);
  const signal = () => page.waitForFunction(() => window.hasSignal(), null, { timeout: 2500 });
  const sound = game.locator("#pd-sound"),
    hint = game.locator("#pd-hint");
  // Start metering before the tap. A short cue may have finished by the time
  // an overloaded browser returns control to the Playwright process.
  await Promise.all([
    page.waitForFunction(() => window.hasSignal(), null, { polling: 16, timeout: 7500 }),
    hint.tap(),
  ]);
  return { ...phoneGame, signal, sound, hint };
}
async function enterFever(t) {
  const phoneGame = await soundPhone(t, true);
  const { page, game, tiles } = phoneGame;
  await page.emulateMedia({ reducedMotion: "reduce" });
  const bounds = await game.locator(".board").boundingBox();
  const move = async (a, b) => {
    await tiles.nth(a).tap();
    await tiles.nth(b).tap();
    await game.locator(".score-replay:enabled").waitFor();
  };
  assert.equal(await page.evaluate(() => window.tracks.length), 0);
  await move(22, 23);
  assert.equal(await game.locator(".ignition .fever-alert span").innerText(), "다음 3번은 점수 2배!");
  assert.deepEqual(await game.locator(".board").boundingBox(), bounds);
  await page.waitForFunction(() => window.liveTracks().length === 1);
  return { ...phoneGame, move };
}
test("Fever plays the local Magical Sun loop at its original speed on all three moves", async (t) => {
  const { page, game, move, signal, errors } = await enterFever(t);
  const lit = game.locator(".flames .flame:not(.spent)");
  assert.equal(await lit.count(), 3);
  assert.ok(await game.locator(".fever-heading").isVisible());
  assert.ok(await game.locator(".multiplier").isVisible());
  await page.waitForTimeout(1300);
  await signal();
  assert.ok(Math.abs((await page.evaluate(() => window.tracks[0].buffer.duration)) - 15.36) < 0.001);
  const checkSpeed = async () => {
    await page.waitForTimeout(180);
    assert.deepEqual(
      await page.evaluate(() => window.liveTracks().map((t) => [t.playbackRate.value, t.detune.value])),
      [[1, 0]],
    );
  };
  await checkSpeed();
  await move(5, 6);
  assert.equal(await lit.count(), 2);
  await checkSpeed();
  await move(14, 15);
  assert.equal(await lit.count(), 1);
  assert.equal(await game.locator(".fever span").innerText(), "마지막 1번!");
  await checkSpeed();
  await move(14, 21);
  await page.waitForFunction(() => window.liveTracks().length === 0);
  assert.equal(await page.evaluate(() => window.tracks.length), 1);
  assert.ok(await game.locator(".gauge").isVisible());
  assert.ok(await game.locator(".multiplier").isHidden());
  assert.ok(await game.locator(".fever-heading").isHidden());
  assert.deepEqual(errors, []);
});
test("Fever works when the music file is unavailable and never substitutes a generated track", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  let requests = 0;
  await page.route("**/animal-pang/magical-sun.wav*", (route) => {
    requests++;
    return route.abort();
  });
  await page.evaluate(() => {
    window.loops = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop) window.loops++;
      return start.apply(this, args);
    };
  });
  await tiles.nth(22).tap();
  await tiles.nth(23).tap();
  await game.locator(".score-replay:enabled").waitFor();
  await page.waitForTimeout(400);
  assert.equal(requests, 1);
  assert.equal(await page.evaluate(() => window.loops), 0);
  assert.equal(await game.locator("#pd-score").innerText(), "18,300");
  assert.ok(await game.locator(".fever-heading").isVisible());
  assert.ok(await game.locator("#pd-sound").evaluate((el) => !el.classList.contains("waiting")));
  assert.deepEqual(errors, []);
});
test("Fever music respects dialogs, mute, iPhone app switches and restart", async (t) => {
  const { page, game, hint, sound, errors } = await enterFever(t);
  const stopped = () => page.waitForFunction(() => window.liveTracks().length === 0);
  const playing = () => page.waitForFunction(() => window.liveTracks().length === 1);
  await game.locator(".guide").tap();
  await stopped();
  await game.locator(".got").tap();
  await playing();
  await game.locator(".ranks").tap();
  await stopped();
  await page.locator("#dng-rank .rg-exit").tap();
  await playing();
  await sound.tap();
  await stopped();
  await hint.tap();
  assert.equal(await page.evaluate(() => window.tracks.length), 3);
  await sound.tap();
  await playing();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pageshow"));
    window.dispatchEvent(new Event("focus"));
  });
  await stopped();
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => window.tracks.length), 4);
  await hint.tap();
  await playing();
  await game.locator(".restart").tap();
  await stopped();
  await game.locator(".confirm-restart").tap();
  await game.locator(".gauge").waitFor();
  await hint.tap();
  assert.equal(await page.evaluate(() => window.tracks.length), 5);
  assert.deepEqual(errors, []);
});
test("Sound warning retries on one speaker tap and the next normal tap mutes", async (t) => {
  const { page, sound, signal, errors } = await soundPhone(t, true);
  await sound.tap();
  await page.evaluate(() => {
    window.realOutput = window.AudioContext;
    window.AudioContext = class {
      constructor() {
        throw new Error("device busy");
      }
    };
  });
  await sound.tap();
  assert.ok(await sound.evaluate((el) => el.classList.contains("waiting")));
  await page.evaluate(() => {
    window.AudioContext = window.realOutput;
  });
  await sound.tap();
  assert.equal(await sound.getAttribute("aria-pressed"), "true");
  await signal();
  assert.ok(await sound.evaluate((el) => !el.classList.contains("waiting")));
  assert.equal(await page.evaluate(() => localStorage.getItem("animal-pang-sound:fixture")), "on");
  await sound.tap();
  assert.equal(await sound.getAttribute("aria-pressed"), "false");
  assert.deepEqual(errors, []);
});
test("Sound keeps the iPhone output through blur and restores an explicit ON only on a game touch", async (t) => {
  const { page, game, hint, signal, sound, errors } = await soundPhone(t, true);
  await sound.tap();
  await sound.tap();
  await signal();
  const before = await page.evaluate(() => window.contexts.length);
  for (const event of ["blur", "visibilitychange"]) {
    await page.evaluate((event) => {
      if (event === "blur") {
        window.dispatchEvent(new Event("blur"));
        window.dispatchEvent(new Event("focus"));
      } else {
        for (const hidden of [true, false]) {
          Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
          document.dispatchEvent(new Event("visibilitychange"));
        }
      }
    }, event);
    await page.waitForTimeout(180);
    assert.equal(await page.evaluate(() => navigator.audioSession.type), "auto");
    assert.equal(await page.evaluate(() => window.contexts.at(-1).state), "suspended");
    await hint.tap();
    await signal();
    assert.equal(await page.evaluate(() => navigator.audioSession.type), "playback");
    assert.equal(await page.evaluate(() => window.contexts.length), before);
  }
  await game.locator(".return").tap();
  await page.evaluate(() => window.startRound());
  await game.locator(".with-reactions").waitFor();
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "auto");
  await hint.tap();
  await signal();
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "playback");
  await sound.tap();
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "auto");
  assert.deepEqual(errors, []);
});
test("Sound plays the first animal tap after the iPhone output clock freezes", async (t) => {
  const { page, tiles, errors } = await soundPhone(t, true);
  await page.waitForTimeout(900);
  await page.evaluate(async () => {
    const ctx = window.contexts[0],
      resume = ctx.resume.bind(ctx);
    await ctx.suspend();
    Object.defineProperty(ctx, "state", { value: "running", configurable: true });
    ctx.resume = () => {
      delete ctx.state;
      return resume();
    };
  });
  await Promise.all([
    page.waitForFunction(() => window.hasSignal(), null, { polling: 16, timeout: 2600 }),
    tiles.nth(0).tap(),
  ]);
  assert.equal(await page.evaluate(() => window.contexts.length), 1);
  assert.deepEqual(errors, []);
});
test("Sound restarts a stuck iPhone interruption on the next touch without replacing the device", async (t) => {
  const { page, hint, sound, signal, errors } = await soundPhone(t, true);
  await page.waitForTimeout(750);
  await page.evaluate(async () => {
    const ctx = window.contexts[0],
      suspend = ctx.suspend.bind(ctx),
      resume = ctx.resume.bind(ctx);
    await suspend();
    Object.defineProperty(ctx, "state", { value: "interrupted", configurable: true });
    ctx.suspend = () => {
      delete ctx.state;
      return suspend();
    };
    ctx.resume = () => (ctx.state === "interrupted" ? Promise.resolve() : resume());
    ctx.dispatchEvent(new Event("statechange"));
  });
  await hint.tap();
  await signal();
  assert.equal(await page.evaluate(() => window.contexts.length), 1);
  assert.ok(await sound.evaluate((el) => !el.classList.contains("waiting")));
  assert.deepEqual(errors, []);
});
test("Sound isolates a broken effect from active iPhone fever music", async (t) => {
  const { page, hint, sound, errors } = await enterFever(t);
  await page.evaluate(() => {
    const ctx = window.contexts.at(-1);
    const make = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      ctx.createOscillator = make;
      throw new Error("one bad voice");
    };
  });
  await hint.tap();
  assert.ok(await sound.evaluate((el) => !el.classList.contains("waiting")));
  assert.equal(await page.evaluate(() => window.liveTracks().length), 1);
  const count = await page.evaluate(() => window.toneCount);
  await hint.tap();
  assert.ok((await page.evaluate(() => window.toneCount)) > count);
  assert.equal(await page.evaluate(() => window.contexts.length), 1);
  assert.deepEqual(errors, []);
});
test("Sound recovers a frozen iPhone fever clock without another tap or a new context", async (t) => {
  const { page, signal, sound, errors } = await enterFever(t);
  await page.waitForTimeout(950);
  await page.evaluate(async () => {
    const ctx = window.contexts.at(-1),
      resume = ctx.resume.bind(ctx);
    await ctx.suspend();
    Object.defineProperty(ctx, "state", { value: "running", configurable: true });
    window.frozenAt = ctx.currentTime;
    ctx.resume = () => {
      delete ctx.state;
      return resume();
    };
  });
  await page.waitForFunction(() => window.contexts[0].currentTime > window.frozenAt + 0.25, null, {
    timeout: 3600,
  });
  await signal();
  assert.equal(await page.evaluate(() => window.liveTracks().length), 1);
  assert.equal(await page.evaluate(() => window.contexts.length), 1);
  assert.ok(await sound.evaluate((el) => !el.classList.contains("waiting")));
  assert.deepEqual(errors, []);
});
test("Sound keeps the foreground iPhone session across a temporary interruption", async (t) => {
  const { page, sound, hint, signal, errors } = await soundPhone(t, true);
  await sound.tap();
  await sound.tap();
  await signal();
  await page.evaluate(async () => {
    const ctx = window.contexts.at(-1),
      resume = ctx.resume.bind(ctx);
    await ctx.suspend();
    Object.defineProperty(ctx, "state", { value: "interrupted", configurable: true });
    ctx.resume = () => {
      delete ctx.state;
      return resume();
    };
    ctx.dispatchEvent(new Event("statechange"));
  });
  await hint.tap();
  await signal();
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "playback");
  assert.equal(await page.evaluate(() => window.contexts.length), 2);
  await sound.tap();
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "auto");
  assert.deepEqual(errors, []);
});
test("Sound restores suspended foreground music but abandons a pending restart on app switch", async (t) => {
  const { page, hint, signal, sound, errors } = await enterFever(t);
  await page.waitForTimeout(600);
  await page.evaluate(async () => {
    const ctx = window.contexts[0];
    await ctx.suspend();
  });
  await page.waitForFunction(() => window.tracks.length === 2 && window.liveTracks().length === 1);
  await signal();
  await page.waitForTimeout(900);
  await page.evaluate(async () => {
    const ctx = window.contexts[0];
    await ctx.suspend();
    Object.defineProperty(ctx, "state", { value: "running", configurable: true });
    ctx.suspend = () =>
      new Promise((resolve) => {
        window.continueReset = resolve;
      });
    ctx.resume = () => {
      window.unexpectedResume = true;
      return Promise.resolve();
    };
  });
  await page.waitForFunction(() => !!window.continueReset);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
    // Remove the simulated frozen state before checking the native close result.
    delete window.contexts[0].state;
    window.dispatchEvent(new Event("pageshow"));
    window.continueReset();
  });
  await page.waitForTimeout(1350);
  assert.equal(await page.evaluate(() => !!window.unexpectedResume), false);
  assert.equal(await page.evaluate(() => window.contexts[0].state), "closed");
  assert.equal(await page.evaluate(() => window.hasSignal()), false);
  assert.equal(await page.evaluate(() => window.liveTracks().length), 0);
  assert.equal(await page.evaluate(() => window.contexts.length), 1);
  await hint.tap();
  await signal();
  await sound.tap();
  await page.waitForFunction(() => window.liveTracks().length === 0);
  assert.deepEqual(errors, []);
});
test("Sound on a slow mobile output still plays the requested hint when the audio clock starts", async (t) => {
  const { page, hint, signal, errors } = await soundPhone(t, true);
  await page.waitForTimeout(800);
  await page.evaluate(async () => {
    const ctx = window.contexts.at(-1),
      resume = ctx.resume.bind(ctx);
    await ctx.suspend();
    ctx.resume = () => new Promise((resolve) => setTimeout(() => resolve(resume()), 580));
  });
  await hint.tap();
  await signal();
  assert.deepEqual(errors, []);
});
test("Sound on iPhone primes inside a user gesture and scopes explicit media playback to the game", async (t) => {
  const { page, game, sound, signal, errors } = await soundPhone(t, true);
  assert.equal(await page.evaluate(() => window.primes[0]), true);
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "auto");
  await sound.tap();
  await sound.tap();
  await signal();
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "playback");
  await sound.tap();
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "auto");
  await sound.tap();
  await game.locator(".return").tap();
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "auto");
  assert.deepEqual(errors, []);
});
test("Sound on iPhone drops a mid-match burst after switching apps and plays on the next touch", async (t) => {
  const { page, game, tiles, sound, hint, signal, errors } = await soundPhone(t, true);
  await sound.tap();
  await sound.tap();
  await tiles.nth(3).tap();
  await page.evaluate(() => {
    window.addEventListener(
      "pointerup",
      () => {
        window.beforeSwitch = window.toneCount;
        window.dispatchEvent(new Event("pagehide"));
        window.dispatchEvent(new Event("pageshow"));
        window.dispatchEvent(new Event("focus"));
      },
      { once: true },
    );
  });
  await tiles.nth(4).tap();
  await game.locator(".score-replay:enabled").waitFor();
  assert.equal(await page.evaluate(() => window.toneCount - window.beforeSwitch), 0);
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "auto");
  assert.equal(await page.evaluate(() => window.hasSignal()), false);
  assert.equal(await game.locator("#pd-left").textContent(), "19");
  await hint.tap();
  await signal();
  assert.equal(await page.evaluate(() => window.primes.at(-1)), true);
  assert.deepEqual(errors, []);
});
test("Sound replaces a closed output and a failed resume never changes the player's preference", async (t) => {
  const { page, sound, hint, signal, errors } = await soundPhone(t);
  await page.evaluate(() => window.contexts.at(-1).close());
  await hint.tap();
  assert.equal(await page.evaluate(() => window.contexts.length), 2);
  await signal();
  await page.evaluate(async () => {
    const old = window.contexts.at(-1);
    old.resume = () => Promise.reject(new Error("interrupted"));
    await old.suspend();
  });
  await hint.tap();
  await page.waitForTimeout(50);
  assert.equal(await sound.getAttribute("aria-pressed"), "true");
  await hint.tap();
  await signal();
  assert.deepEqual(errors, []);
});
test("Sound recovers after visibility changes and score review, with no playback while muted", async (t) => {
  const { page, game, tiles, sound, hint, signal, errors } = await soundPhone(t);
  await tiles.nth(3).tap();
  await tiles.nth(4).tap();
  await game.locator(".score-replay:enabled").waitFor();
  await page.evaluate(() => {
    window.setHidden = (value) => {
      Object.defineProperty(document, "hidden", { value, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    window.setHidden(true);
  });
  await page.waitForTimeout(350);
  await page.evaluate(() => window.setHidden(false));
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.hasSignal()), false);
  await game.locator(".score-replay").tap();
  await signal();
  await sound.tap();
  const count = await page.evaluate(() => {
    window.setHidden(true);
    window.setHidden(false);
    return window.contexts.length;
  });
  await hint.tap();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.contexts.length), count);
  assert.equal(await page.evaluate(() => window.hasSignal()), false);
  await sound.tap();
  await signal();
  await game.locator(".return").tap();
  await page.waitForFunction(() => window.contexts.every((ctx) => ctx.state === "closed"));
  assert.deepEqual(errors, []);
});
test("Sound retries a stalled interruption once and ignores late callbacks after muting", async (t) => {
  const { page, hint, signal, sound, errors } = await soundPhone(t);
  await page.waitForTimeout(600);
  await page.evaluate(async () => {
    const ctx = window.contexts.at(-1);
    await ctx.suspend();
    Object.defineProperty(ctx, "state", { value: "interrupted", configurable: true });
    ctx.resume = () => new Promise(() => {});
  });
  await hint.tap();
  await page.waitForFunction(() => window.contexts.length === 2, null, { timeout: 3500 });
  await hint.tap();
  await signal();
  await page.evaluate(async () => {
    const ctx = window.contexts.at(-1);
    await ctx.suspend();
    ctx.resume = () =>
      new Promise((_, reject) => {
        window.rejectSound = reject;
      });
  });
  await hint.tap();
  await sound.tap();
  await page.evaluate(() => {
    window.rejectSound(new Error("late"));
    window.dispatchEvent(new Event("pageshow"));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(1350);
  assert.equal(await page.evaluate(() => window.contexts.length), 2);
  assert.equal(await sound.getAttribute("aria-pressed"), "false");
  assert.equal(await page.evaluate(() => localStorage.getItem("animal-pang-sound:fixture")), "off");
  assert.deepEqual(errors, []);
});
test("Sound keeps an explicit ON choice when no output is available, then retries on touch", async (t) => {
  const { page, sound, signal, hint, errors } = await soundPhone(t);
  await sound.tap();
  await page.evaluate(() => {
    window.savedAudio = window.AudioContext;
    window.AudioContext = class {
      constructor() {
        throw new Error("output busy");
      }
    };
  });
  await sound.tap();
  assert.equal(await sound.getAttribute("aria-pressed"), "true");
  assert.equal(await page.evaluate(() => localStorage.getItem("animal-pang-sound:fixture")), "on");
  assert.ok(await sound.evaluate((el) => el.classList.contains("waiting")));
  await page.evaluate(() => {
    window.AudioContext = window.savedAudio;
  });
  await hint.tap();
  await signal();
  assert.ok(await sound.evaluate((el) => !el.classList.contains("waiting")));
  assert.deepEqual(errors, []);
});
test("Sound detects a running output with a frozen playback clock", async (t) => {
  const { page, hint, signal, errors } = await soundPhone(t);
  await page.waitForTimeout(750);
  await page.evaluate(async () => {
    const ctx = window.contexts.at(-1);
    await ctx.suspend();
    Object.defineProperty(ctx, "state", { value: "running", configurable: true });
  });
  await hint.tap();
  await page.waitForFunction(() => window.contexts.length > 1, null, { timeout: 2300 });
  await hint.tap();
  await signal();
  assert.deepEqual(errors, []);
});
test("Daily standings compare actual scores across ties, keep attempts private and share today's best only", async (t) => {
  const { page, game, errors } = await phone(t);
  await page.evaluate(() => {
    const mine = { nickname: "fixture", place: 3, best: 65400, tries: 3, finished: 2 };
    const first = { nickname: "햇살", place: 1, tied: true, best: 66650, tries: 4, finished: 4 };
    const people = [
      first,
      { ...first, nickname: "토끼" },
      mine,
      { nickname: "<b>아주긴이름</b>", tries: 1, place: null, best: null },
    ];
    const history = [
      { attempt: 3, score: 65400, combo: 12, gold: 8, fevers: 2 },
      { attempt: 2, score: null },
      { attempt: 1, score: 51000, combo: 7, gold: 4, fevers: 1 },
    ];
    const today = "2026-12-21";
    window.shares = [];
    window.gameRequest = async (action, day, id, stats) => {
      const base = { day, today, first: "2026-12-18", seed: 20261221, status: "unavailable" };
      if (action === "share") window.shares.push({ day, stats });
      if (day === "2026-12-18") return { ...base, mine: null, people: [], history: [] };
      if (day === "2026-12-19") {
        const winner = { ...mine, place: 1, tied: true };
        return { ...base, mine: winner, people: [winner, { ...first, best: mine.best }], history };
      }
      if (day === "2026-12-20") {
        const winner = { ...mine, place: 1, best: 100000000 };
        return { ...base, mine: winner, people: [winner, { ...first, place: 2, tied: false }], history };
      }
      return { ...base, people, mine, history, status: window.shares.length ? "queued" : "ready" };
    };
  });
  const modal = page.locator("#dng-rank");
  const share = modal.locator(".rg-share");
  await game.locator(".ranks").tap();
  await modal.locator(".rg-row.me").waitFor();
  assert.equal(await modal.locator(".rg-best p").textContent(), "3회 도전 · 1위와 1,250점 차이");
  assert.equal(await modal.locator(".rg-pos[aria-label='1위']").count(), 2);
  assert.equal(await modal.locator(".rg-pos[aria-label='2위']").count(), 0);
  assert.equal(await modal.locator(".me .rg-value").textContent(), "65,400점");
  assert.equal(await modal.locator(".rg-who strong b").count(), 0);
  assert.equal(await modal.locator(".rg-row .pending").count(), 1);
  for (const [width, height] of [
    [320, 568],
    [393, 852],
    [667, 375],
  ]) {
    await page.setViewportSize({ width, height });
    const rect = await modal.boundingBox();
    assert.equal(rect.height, height);
    assert.equal(rect.width, Math.min(438,width));
    assert.ok(await modal.locator(".rg-body").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(await share.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight));
    assert.ok(
      await modal
        .locator(".rg-tabs button")
        .evaluateAll((els) => els.every((el) => el.getBoundingClientRect().height >= 44)),
    );
  }
  await modal.locator("[data-act=mine]").tap();
  assert.equal(await modal.locator(".rg-list .me").count(), 1);
  assert.match(await modal.locator(".rg-list .me").textContent(), /최대 12콤보 · 황금칸 8개 · 피버 2회/);
  assert.equal(await modal.locator(".rg-histtitle").textContent(), "총 3회 도전 · 2회 완주");
  await page.setViewportSize({ width: 320, height: 568 });
  await modal.locator("[data-act=prev]").tap();
  await modal.locator(".rg-crown").waitFor();
  assert.equal(await modal.locator(".rg-best p").textContent(), "2위보다 99,933,350점 앞서요!");
  assert.ok(await modal.locator(".rg-histtitle").isVisible());
  assert.ok(await share.isHidden());
  assert.ok(await modal.locator(".rg-amount").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await modal.locator("[data-act=prev]").tap();
  await modal.locator(".rg-tagline b").filter({ hasText: "공동 1위" }).waitFor();
  assert.match(await modal.locator(".rg-best p").textContent(), /2명이/);
  await modal.locator("[data-act=prev]").tap();
  await modal.locator(".rg-list .rg-note").filter({hasText: "도전 기록이 없어요"}).waitFor();
  assert.ok(await modal.locator("[data-act=prev]").isDisabled());
  await modal.locator("[data-act=group]").tap();
  assert.ok(await modal.locator(".rg-list .rg-note").isVisible());
  await modal.locator("[data-act=now]").tap();
  await share.waitFor();
  assert.deepEqual(await page.evaluate(() => window.shares), []);
  await share.tap();
  await share.filter({ hasText: "전송 대기 중" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.shares), [
    { day: "2026-12-21", stats: { tries: 3, best: 65400 } },
  ]);
  assert.ok(await share.isDisabled());
  await modal.locator(".rg-exit").tap();
  assert.deepEqual(errors, []);
});
test("An old date response cannot overwrite a newer ranking and a failed refresh can be retried", async (t) => {
  const { page, game, errors } = await phone(t);
  await page.evaluate(() => {
    const today = "2026-12-21";
    const mine = { nickname: "fixture", place: 1, best: 7000, tries: 1, finished: 1 };
    window.gameRequest = async (action, day) => {
      const base = { day, today, first: "2026-12-18", seed: 20261221, status: "ready", history: [] };
      if (window.offline) throw Error("offline");
      if (day !== today) {
        await new Promise((resolve) => {
          window.releasePrevious = resolve;
        });
        return { ...base, mine: null, people: [] };
      }
      return { ...base, mine, people: [mine] };
    };
  });
  await game.locator(".ranks").tap();
  const modal = page.locator("#dng-rank");
  await modal.locator(".rg-crown").waitFor();
  await modal.locator("[data-act=prev]").tap();
  await page.waitForFunction(() => !!window.releasePrevious);
  await modal.locator("[data-act=now]").tap();
  await modal.locator(".rg-crown").waitFor();
  await page.evaluate(() => {
    window.releasePrevious();
    window.offline = true;
  });
  assert.equal(await modal.locator(".rg-amount").textContent(), "7,000점");
  await modal.locator(".rg-refresh").tap();
  await modal.locator(".rg-note").filter({ hasText: "불러오지 못했어요" }).waitFor();
  assert.ok(await modal.locator(".rg-share").isHidden());
  await page.evaluate(() => {
    window.offline = false;
  });
  await modal.locator("[data-act=retry]").tap();
  await modal.locator(".rg-crown").waitFor();
  assert.deepEqual(errors, []);
});
test("Square match explains the two extra hits and targets remaining gold before other tiles", async (t) => {
  for (const remaining of [2, 1, 0]) {
    const engine = create(seed);
    const gold = [43, 46].slice(0, remaining);
    engine.game.gold = [...gold];
    const { shots, hit } = engine.play(4, 11).steps[0];
    assert.equal(new Set(shots).size, 2);
    assert.ok(gold.every((cell) => shots.includes(cell)));
    assert.ok(shots.every((cell) => hit.includes(cell)));
    assert.equal(hit.length, 6);
  }
  const { page, game, tiles, errors } = await phone(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tiles.nth(4).tap();
  await tiles.nth(11).tap();
  await game.locator(".score-replay:enabled").waitFor();
  assert.equal(await game.locator(".msg").textContent(), "별 2개가 한 칸씩 팡!");
  assert.equal(await game.locator(".pay-name").textContent(), "네모팡 +2칸");
  const ticket = await game.locator(".payoff").boundingBox();
  for (const index of [10, 11, 17, 18, 43, 46]) {
    const cell = await tiles.nth(index).boundingBox();
    assert.ok(ticket.y + ticket.height <= cell.y || cell.y + cell.height <= ticket.y);
  }
  assert.equal(await game.locator(".hit-fx").count(), 0);
  assert.deepEqual(errors, []);
});
test("Midnight keeps the Dec 24 faces when resuming, saves once and switches to the new Dec 25 palette", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await game.locator(".return").tap();
  await page.evaluate(() => {
    localStorage.removeItem("animal-pang-v1:fixture");
    window.today = "2026-12-24";
    Date.now = () => Date.parse(window.today + "T12:00:00+09:00");
    window.sent = [];
    window.gameRequest = async (action, day, id, stats) => {
      const d = day || window.today;
      if (action !== "board") window.sent.push([action, day, id, stats?.moves ?? null]);
      const registered = window.sent[0]?.[2] === id;
      return {
        day: d,
        today: window.today,
        first: "2026-12-21",
        seed: Number(d.replaceAll("-", "")),
        resumable: registered && action === "board" && d < window.today,
        people: [],
        history: [],
        mine: action === "finish" ? { tries: 1, place: 1, best: stats.score } : null,
        status: "unavailable",
      };
    };
    window.startRound();
  });
  const engine = create(20261224);
  const checkFaces = async (day) => {
    const lineup = dailyPets(day);
    const faces = await tiles.evaluateAll((all) =>
      all.map(el => [Number(el.dataset.ball) % 6, el.querySelector(".pet").className.split(" ")]),
    );
    assert.equal(faces.length, 63);
    for (const [type, classes] of faces) assert.ok(classes.includes("p" + lineup[type]));
  };
  await game.locator(".with-reactions").waitFor();
  await checkFaces(20261224);
  const move = async () => {
    const [a, b] = engine.hint();
    engine.play(a, b);
    await tiles.nth(a).tap();
    await tiles.nth(b).tap();
    await game.locator(engine.game.left ? ".score-replay:enabled" : ".again:enabled").waitFor();
  };
  await move();
  await page.evaluate(() => {
    window.today = "2026-12-25";
    document.dispatchEvent(new Event("visibilitychange"));
  });
  assert.match(await game.locator(".daily").innerText(), /어제/);
  await move();
  assert.equal(await game.locator("#pd-left").textContent(), "18");
  await game.locator(".return").tap();
  await page.evaluate(() => window.startRound());
  await game.locator(".with-reactions").waitFor();
  assert.equal(await game.locator("#pd-left").textContent(), "18");
  await checkFaces(20261224);
  await game.locator(".ranks").tap();
  await page.locator(".rg-current").filter({hasText:"12월 24일"}).waitFor();
  assert.ok(await page.locator(".rg-share").isHidden());
  await page.locator(".rg-exit").tap();
  while (engine.game.left) await move();
  const sent = await page.evaluate(() => window.sent);
  assert.deepEqual(sent, [
    ["start", "2026-12-24", sent[0][2], null],
    ["finish", "2026-12-24", sent[0][2], 20],
  ]);
  assert.match(await game.locator(".standings").innerText(), /어제.*1위/);
  assert.ok(await game.locator(".actions .share").isHidden());
  await game.locator(".again").tap();
  await game.locator(".tile").first().waitFor();
  assert.equal(await game.locator("#pd-left").textContent(), "20");
  await checkFaces(20261225);
  assert.deepEqual(
    await tiles.evaluateAll((all) => all.map((el) => Number(el.dataset.ball))),
    create(20261225).game.b,
  );
  assert.deepEqual(errors, []);
});
test("Illustrated lessons fill the phone, preserve the round and support large touch controls", async (t) => {
  const { page, game, tiles, errors } = await phone(t);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tiles.nth(3).tap();
  await tiles.nth(4).tap();
  await game.locator(".restart:enabled").waitFor();
  const before = await page.evaluate(() => localStorage.getItem("animal-pang-v1:fixture"));
  const guide = game.locator(".guide");
  const modal = game.locator(".manual");
  const next = game.locator(".lesson-next");
  const back = game.locator(".lesson-back");
  const menu = modal.locator(".lesson-menu select");
  const pages = 14;
  for (const [width, height] of [
    [320, 568],
    [393, 852],
    [667, 375],
  ]) {
    await page.setViewportSize({ width, height });
    await guide.tap();
    assert.ok(await back.isHidden());
    assert.equal(
      await modal.locator(".lesson-finger").evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    const seen = [];
    assert.equal(await menu.locator("option").count(), pages);
    for (let n = 1; n <= pages; n++) {
      assert.deepEqual(await modal.boundingBox(), { x: 0, y: 0, width, height });
      assert.equal(await modal.locator(".lesson-count").textContent(), n + " / " + pages);
      assert.equal(await menu.inputValue(), String(n - 1));
      assert.ok(
        await modal
          .locator(".lesson-content")
          .evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth + 1 &&
              el.scrollHeight <= el.clientHeight + 1 &&
              [...el.querySelectorAll(".example p")].every(
                (p) => parseFloat(getComputedStyle(p).fontSize) >= 18,
              ),
          ),
        "Readability on page " + n + " at " + width + "x" + height,
      );
      assert.ok((await modal.locator(".diagram").count()) >= 2);
      assert.ok(
        await modal
          .locator("button:visible")
          .evaluateAll((all) => all.every((el) => el.getBoundingClientRect().height >= 48)),
      );
      seen.push(
        ...(await modal.locator(".badge").evaluateAll((icons) => icons.map((el) => el.dataset.skill))),
      );
      if (n === 2) {
        assert.match(await modal.locator(".lesson-content h3").innerText(), /네모팡/);
        const examples = modal.locator(".example");
        assert.equal(await examples.first().locator(".pop").count(), 4);
        assert.equal(await examples.last().locator(".square-star").count(), 2);
        assert.equal(await examples.last().locator(".gilded").count(), 2);
        assert.match(await examples.last().innerText(), /황금칸부터, 부족하면 다른 칸/);
        assert.equal(
          await modal
            .locator(".square-star")
            .first()
            .evaluate((el) => getComputedStyle(el).animationName),
          "none",
        );
        await back.tap();
        assert.ok(await back.isHidden());
        await next.tap();
      }
      if (n === 7) {
        const footprints = modal.locator(".sample-footprint");
        assert.equal(await footprints.first().locator(".lit, .line").count(), 27);
        assert.equal(await footprints.first().locator(".line").count(), 7);
        assert.equal(await footprints.last().locator(".lit").count(), 63);
      }
      if (n === pages) {
        assert.match(await modal.locator(".lesson-content").innerText(), /Enter/);
        assert.equal(await next.textContent(), "게임으로");
        assert.equal(await game.locator("#pd-wave").count(), 1);
      }
      await next.tap();
    }
    assert.deepEqual([...new Set(seen)], ["1", "2", "3", "4"]);
    assert.ok(await modal.isHidden());
  }
  await guide.tap();
  await page.keyboard.press("ArrowRight");
  assert.equal(await modal.locator(".lesson-count").textContent(), "2 / " + pages);
  await menu.selectOption({ label: "10. 오늘의 판과 별의 위치" });
  assert.equal(await modal.locator(".lesson-count").textContent(), "10 / " + pages);
  assert.match(await modal.locator(".lesson-content").innerText(), /별이 가는 칸과 새 동물도 같아요/);
  await menu.selectOption({ label: "12. 기록·순위와 카톡 공유" });
  assert.match(await modal.locator(".lesson-content").innerText(), /최근 20판/);
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => localStorage.getItem("animal-pang-v1:fixture")), before);
  assert.equal(await game.locator("#pd-left").textContent(), "19");
  assert.ok(await game.locator(".restart").isEnabled());
  await tiles.nth(4).press("Enter");
  assert.equal(await tiles.nth(4).getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape");
  assert.equal(await tiles.nth(4).getAttribute("aria-pressed"), "false");
  await game.locator(".punch").tap();
  await game.locator(".punch").tap();
  assert.equal(await game.locator(".punch").getAttribute("aria-pressed"), "false");
  assert.equal(await page.evaluate(() => localStorage.getItem("animal-pang-v1:fixture")), before);
  assert.deepEqual(errors, []);
});
