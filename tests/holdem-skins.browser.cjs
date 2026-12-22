// Run from the repository root with node --test tests/holdem-skins.browser.cjs.
// This uses a local Chrome installation, an isolated browser context, and no server or account.
const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");

async function openTable(browser, saved = {}, offline = false) {
  const page = await browser.newPage({
    viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true,
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const index = fs.readFileSync("index.html", "utf8");
  const screen = index.slice(index.indexOf('<section id="holdemgame"'), index.indexOf("<!-- 캐치마인드 MVP 선택 -->"));
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="holdem-skins.css">
    <body>${screen}<script>window.__HOLDEM_TEST__=true</script>
    <script src="holdem-engine.js"></script><script src="holdem.js"></script></body></html>`;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://holdem.test") return route.abort();
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html;charset=utf-8", body: html });
    if (offline && url.pathname.endsWith("/suit-sports.webp")) return route.abort();
    const file = path.resolve(decodeURIComponent(url.pathname.slice(1)));
    if (!file.startsWith(process.cwd() + path.sep) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ path: file });
  });
  page.setDefaultTimeout(6000);
  await page.goto("https://holdem.test/");
  await page.evaluate(saved => {
    localStorage.setItem("dongne_holdem_settings:" + encodeURIComponent("구나"), JSON.stringify(saved));
  }, saved);
  await boot(page);
  return { page, errors };
}

async function boot(page) {
  await page.evaluate(async () => {
    const ctrl = window.TexasHoldem;
    const api = ctrl._test;
    const root = document.getElementById("holdemgame");
    root.classList.remove("hidden");
    root.dataset.holdemDemo = "true";
    window.buy = 20000;
    window.opened = [];
    const tick = window.setInterval;
    window.setInterval = () => 0;
    ctrl.enter({
      me: () => ({ nick: "구나" }), roomId: () => "demo", roomName: () => "동네운동회",
      roomGame: () => "holdem_ring", holdemBuyIn: () => window.buy, isHost: () => false,
      roster: () => [], openHoldemHands: () => opened.push("hands"), openHoldemRank: () => opened.push("rank"),
      send: () => {}, toast: () => {}, isMuted: () => true,
    });
    window.setInterval = tick;
    await new Promise(resolve => setTimeout(resolve, 100));
    document.getElementById("holdem-buyin-cancel").click();
    window.stageDemo = (opt = {}) => {
      const seats = ["구나", "두부", "우주", "하늘", "모모", "보리", "다온", "라임"].map((nick, seat) => ({
        nick, seat, stack: 18400, inHand: true, cardCount: 2, folded: seat === 3 || seat === 7,
        lastAction: ({ 4: "bet", 5: "call", 3: "fold", 7: "fold" })[seat],
        roundBet: seat === 4 || seat === 5 ? 1200 : 0,
      }));
      const state = api.normalizeSnapshot({
        mode: "ring", handNumber: 12, version: 9, phase: "river", seats, heroSeat: 0, actingSeat: 0,
        dealerSeat: 1, heroCards: ["As", "Tc"], board: ["Jh", "Qd", "7c", "2s", "Kh"],
        bigBlind: 200, smallBlind: 100, pot: 7200, deadlineAt: Date.now() + 19500,
        legalActions: { fold: true, call: { amount: 1200 }, raise: { min: 2400, max: 18400 }, allin: true },
        ...opt,
      });
      api.setState(state);
      api.setHasSnapshot(true);
      ctrl.render();
    };
    stageDemo();
    await document.fonts.ready;
  });
  // Community-card reveals deliberately lock the betting buttons until the deal finishes.
  await page.waitForFunction(() => {
    TexasHoldem.render();
    return document.querySelectorAll("#holdem-board [data-suit]").length === 5 &&
      document.getElementById("holdem-raise-btn").offsetHeight > 0;
  }, null, { polling: 150 });
}

const skins = page => page.locator("#holdemgame").evaluate(el =>
  [el.dataset.tableSkin, el.dataset.cardFrontSkin, el.dataset.cardBackSkin]);
const tap = (page, id) => page.tap("#holdem-" + id);

async function checkTable(page) {
  const problems = await page.evaluate(() => {
    const problems = [];
    const board = document.querySelector("#holdem-board").getBoundingClientRect();
    const seats = document.querySelectorAll(".holdem-seat");
    if (seats.length !== 8) problems.push("seats");
    for (const seat of seats) {
      for (const node of seat.querySelectorAll(".holdem-seat-stack,.holdem-seat-avatar,.holdem-card")) {
        const r = node.getBoundingClientRect();
        if (r.left < -1 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight ||
            (r.right > board.left && r.left < board.right && r.top < board.bottom && r.bottom > board.top)) {
          problems.push(seat.dataset.relativeSeat + " " + node.className);
        }
      }
    }
    for (const id of ["settings-btn", "tools-toggle", "chat-toggle", "emoji-toggle", "fold-btn", "call-btn", "raise-btn"]) {
      const el = document.getElementById("holdem-" + id);
      const box = el.getBoundingClientRect();
      if (!el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) problems.push(id);
    }
    return problems;
  });
  assert.deepEqual(problems, [], JSON.stringify(page.viewportSize()));
}

test("holdem themes", async t => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  await t.test("legacy settings, all card combinations, persistence, presets and utilities", async () => {
    const { page, errors } = await openTable(browser, {
      moneyUnitMode: "bb", cardFrontSkin: "four-color", cardBackSkin: "moon-chip", anyCallEventEnabled: true,
    });
    assert.deepEqual(await skins(page), ["classic", "four-color", "moon-chip"]);
    assert.ok(await page.isVisible("#holdem-history-btn"));
    const hand = () => page.locator("#holdem-board .holdem-card,.is-me .holdem-card").evaluateAll(
      cards => cards.map(card => [card.dataset.rank, card.dataset.suit]));
    const before = await hand();
    await tap(page, "settings-btn");
    await page.tap("[data-holdem-theme=sports]");
    assert.deepEqual(await skins(page), ["sports", "sports", "sports"]);
    await page.waitForSelector("#holdemgame.has-sports-suits");
    await page.tap("#holdem-card-catalog summary");
    for (const suit of "shdc") {
      await page.tap("[data-holdem-suit=" + suit + "]");
      const ranks = await page.locator("#holdem-suit-preview [data-suit=" + suit + "]").evaluateAll(cards =>
        cards.map(card => getComputedStyle(card.querySelector(".rank"), "::before").content.replaceAll('"', "")));
      assert.equal(ranks.join(" "), "A K Q J 10 9 8 7 6 5 4 3 2");
    }
    await page.tap("#holdem-card-catalog summary");
    await page.tap("#holdem-card-options summary");
    for (const side of ["front", "back"]) {
      const choices = page.locator("button[data-card-" + side + "-skin]");
      assert.equal(await choices.count(), side === "front" ? 3 : 7);
      for (const button of await choices.all()) {
        const old = await skins(page);
        await button.tap();
        old[side === "front" ? 1 : 2] = await button.getAttribute("data-card-" + side + "-skin");
        assert.deepEqual(await skins(page), old);
      }
    }
    await page.tap("button[data-card-front-skin=sports]");
    await tap(page, "settings-close");
    assert.deepEqual(await hand(), before);
    await page.reload();
    await boot(page);
    assert.deepEqual(await skins(page), ["sports", "sports", "midnight-gold"]);
    assert.match(await page.innerText("#holdem-pot-amount"), /BB/);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(
      "dongne_holdem_settings:" + encodeURIComponent("구나"))).anyCallEventEnabled), true);
    for (const id of ["hands-btn", "rank-btn", "history-btn"]) {
      await tap(page, "tools-toggle");
      await tap(page, id);
    }
    assert.deepEqual(await page.evaluate(() => opened), ["hands", "rank"]);
    assert.ok(await page.isVisible("#holdem-history-panel"));
    await tap(page, "history-close");
    await tap(page, "settings-btn");
    await page.tap("[data-holdem-theme=classic]");
    assert.deepEqual(await skins(page), ["classic", "classic", "lucky-clover"]);
    await page.tap("#holdem-card-options summary");
    await page.tap("button[data-card-back-skin=sports]");
    assert.deepEqual(await skins(page), ["classic", "classic", "sports"]);
    assert.deepEqual(errors, []);
    await page.close();
  });
  await t.test("stake tiers, full table, touch controls and raise panel", async () => {
    const { page, errors } = await openTable(browser, {
      tableSkin: "sports", cardFrontSkin: "sports", cardBackSkin: "sports",
    });
    const colors = new Set();
    for (const [buy, tier] of [[20000, "light"], [30000, "standard"], [75000, "highroller"]]) {
      await page.evaluate(buy => { window.buy = buy; stageDemo(); }, buy);
      assert.equal(await page.getAttribute("#holdemgame", "data-table-tier"), tier);
      colors.add(await page.locator("#holdem-table").evaluate(table => getComputedStyle(table).backgroundImage));
    }
    assert.equal(colors.size, 3);
    for (const [width, height] of [[320,568], [375,667], [390,844], [430,932], [844,390], [1280,800]]) {
      await page.setViewportSize({ width, height });
      await checkTable(page);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await tap(page, "chat-toggle");
    assert.ok(await page.isVisible("#holdem-chat-input"));
    await tap(page, "chat-toggle");
    await tap(page, "raise-btn");
    assert.ok(await page.isVisible("#holdem-raise-slider"));
    assert.ok(await page.isVisible("#holdem-raise-custom-btn"));
    assert.deepEqual(errors, []);
    await page.close();
  });
  await t.test("SVG suit stays visible when the sports image fails", async () => {
    const { page, errors } = await openTable(browser, { cardFrontSkin: "sports" }, true);
    assert.ok(await page.isVisible("#holdem-board .mark svg"));
    assert.deepEqual(errors, []);
    await page.close();
  });
});
