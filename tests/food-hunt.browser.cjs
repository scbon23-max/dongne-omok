"use strict";

// Run with node --test tests/food-hunt.browser.cjs and playwright-core + Chrome.
// Only local files and synthetic replies. No real RPCs, chat requests or account.
const { chromium } = require("playwright-core");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const dir = path.join(__dirname, "..");
const index = fs.readFileSync(path.join(dir, "index.html"), "utf8");
const markup = index.match(/<section id="foodgame"[\s\S]*?<\/template>/)[0];
const scripts = [...index.matchAll(/\{ src: "(food-hunt\/[^"]+\.js)" \}/g)].map((m) => m[1]);
let browser;
test.before(async () => {
  browser = await chromium.launch({ channel: "chrome", headless: true });
});
test.after(async () => browser?.close());

async function room(t, finished = false, canTest = true) {
  const p = await browser.newPage({ viewport: { width: 360, height: 720 } });
  t.after(() => p.close());
  p.setDefaultTimeout(3000);
  await p.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin === "https://offline.test" && /^\/food-hunt\/[\w.-]+$/.test(u.pathname))
      return route.fulfill({ path: path.join(dir, u.pathname.slice(1)) });
    return route.abort();
  });
  await p.setContent('<!doctype html><base href="https://offline.test/">' + markup + index.match(/<dialog id="dng-rank"[\s\S]*?<\/dialog>/)[0]);
  await p.addStyleTag({path: path.join(dir, "rank-hub.css")});
  for (const script of [...scripts, "rank-hub.js"]) await p.addScriptTag({ path: path.join(dir, script) });
  await p.evaluate(
    ({ done, canTest }) => {
      const day = "2026-12-21",
        nickname = "A";
      const board = {
        day,
        nickname,
        done,
        stats: { count: done ? 1 : 0, best: done ? 3 : null, avg: done ? 3 : null },
        history: done ? [{day,score:3}] : [],
        opened: done ? [53, 63, 72].map((snack, i) => ({ i, food: i, snack })) : []
      };
      const calls = [],
        sends = [];
      const api = {
        canTest,
        assetUrl: (file) => file,
        leave() {},
        play: async (d, i) => {
          if (i !== null) {
            calls.push([d, i]);
            if (!board.opened.some((c) => c.i === i)) board.opened.push({ i, d: 1 });
          } else if (window.hold) await new Promise((resolve) => (window.release = resolve));
          return structuredClone(board);
        },
        trial: async () => ({
          day,
          layouts: [
            [7, 15, 22],
            [0, 8, 16]
          ]
        }),
        collection: async () => ({ items: [{ id: 72, total: 2, best: 1, first_day: day, last_day: day }] }),
        openRank: options => RankHub.open("food", {
          nick:nickname, visible: () => true,
          daily: (_,date) => api.standings(date),
          foodHistory: () => options.food,
          mayShare: options.canShare,
          share: (b,send) => api.share(b.day,send)
        },options.day),
        standings: async () => ({ today: day, day, first: day, people: [] }),
        share: async (d, send) => {
          if (send) sends.push(d);
          return { status: sends.length ? "queued" : "ready", place: 1, tries: 3, tied: true };
        }
      };
      const screen = document.querySelector("#foodgame");
      Object.assign(window, { board, api, calls, sends, screenNode: screen });
      window.FoodHunt.enter(screen, api);
    },
    { done: finished, canTest }
  );
  await p.waitForFunction(() => !screenNode.shadowRoot.getElementById("open-book").disabled);
  await p.waitForFunction(() => screenNode.shadowRoot.querySelector("link").sheet !== null);
  return p;
}
test("one tap during a passive refresh survives, rapid extra taps do not", async (t) => {
  const p = await room(t);
  await p.evaluate(() => {
    window.hold = true;
    dispatchEvent(new Event("online"));
    const tiles = screenNode.shadowRoot.querySelectorAll(".tile");
    tiles[0].click();
    tiles[1].click();
    release();
  });
  await p.locator("#tries").filter({ hasText: "1회" }).waitFor();
  assert.deepEqual(await p.evaluate(() => calls), [["2026-12-21", 0]]);
});
test("an old tap cannot spend a turn after a midnight refresh", async (t) => {
  const p = await room(t);
  await p.evaluate(() => {
    window.hold = true;
    dispatchEvent(new Event("online"));
    screenNode.shadowRoot.querySelector(".tile").click();
    board.day = "2026-12-22";
    release();
  });
  await p.locator("#date").filter({ hasText: "22일" }).waitFor();
  assert.deepEqual(await p.evaluate(() => calls), []);
});
test("a same-day reset closes the old result and invalidates share state", async (t) => {
  const p = await room(t, true);
  await p.click("#result");
  await p.evaluate(() => {
    board.done = false;
    board.opened = [];
    dispatchEvent(new Event("online"));
  });
  await p.locator("#result").waitFor({ state: "hidden" });
  assert.equal(await p.isVisible("#popup"), false);
  assert.deepEqual(await p.evaluate(() => sends), []);
});
test("preview never sends, repeated share taps enqueue once, trial is isolated", async (t) => {
  const p = await room(t, true);
  await p.click("#result");
  assert.deepEqual(await p.evaluate(() => sends), []);
  await p.evaluate(() => {
    const button = screenNode.shadowRoot.getElementById("club-share");
    button.click();
    button.click();
  });
  assert.deepEqual(await p.evaluate(() => sends), ["2026-12-21"]);
  assert.equal(await p.locator("#finish .trial-start").count(), 0);
  await p.click("#close");
  await p.click("#game-title");
  await p.click("#trial-panel .trial-start");
  for (const i of [7, 15, 22]) {
    await p.locator(".tile").nth(i).click();
    await p.click("#celebrate");
  }
  assert.equal(await p.isVisible("#club-share"), false);
  assert.equal(await p.isVisible("#result-book"), false);
  assert.deepEqual(await p.evaluate(() => calls), []);
  await p.click("#close");
  await p.click("#game-title");
  await p.click("#trial-return");
  await p.locator("#result").waitFor();
  assert.equal(await p.locator(".tile.hit").count(), 3);
});
test("collection shows all 73 stickers and filters, with no missing images", async (t) => {
  const p = await room(t);
  await p.click("#open-book");
  await p.waitForFunction(() => screenNode.shadowRoot.querySelectorAll(".sticker .art.ready").length === 73);
  assert.equal(await p.locator(".locked").count(), 72);
  await p.click("#book-owned");
  assert.equal(await p.locator(".sticker:visible").count(), 1);
  await p.click(".sticker:visible");
  assert.equal(await p.textContent("#book-name"), "쌍쌍바");
  assert.equal(await p.textContent("#book-times"), "2회 발견");
});
test("slow rank replies cannot overwrite a newer date", async (t) => {
  const p = await room(t);
  await p.evaluate(() => {
    api.standings = (day) =>
      day === "2026-12-20"
        ? new Promise(resolve => { window.release = () => resolve({ today: board.day, day, first: day, people: [] }); })
        : Promise.resolve({ today: board.day, day: day || board.day, first: "2026-12-19", people: [] });
  });
  await p.click("#history");
  await p.click("[data-act=dates]");
  await p.locator(".rg-dateinput").fill("2026-12-20");
  await p.waitForFunction(() => !!window.release);
  await p.click("[data-act=now]");
  await p.evaluate(() => release());
  await p.locator(".rg-current").filter({hasText:"12월 21일"}).waitFor();
  await p.click("[data-act=dates]");
  assert.equal(await p.inputValue(".rg-dateinput"), "2026-12-21");
});
test("an explicit share survives closing and reopening, a status retry never sends", async (t) => {
  const p = await room(t, true);
  await p.evaluate(() => {
    window.reads = 0;
    api.share = async (day, send, signal) => {
      if (!send && ++reads === 1) throw Error("network");
      if (send) {
        sends.push(day);
        window.writeSignal = signal;
        await new Promise((resolve) => (window.release = resolve));
      }
      return { status: sends.length ? "sent" : "ready", tries: 3, place: 1 };
    };
  });
  await p.click("#result");
  await p.getByText("공유 상태 다시 확인").click();
  assert.deepEqual(await p.evaluate(() => sends), []);
  await p.click("#club-share");
  await p.click("#close");
  await p.click("#result");
  assert.equal(await p.evaluate(() => writeSignal.aborted), false);
  await p.evaluate(() => release());
  await p.getByText(/공유 완료/).waitFor();
  assert.equal(await p.evaluate(() => sends.length), 1);
});
test("lost move acknowledgement retries the same cell and does not add a turn", async (t) => {
  const p = await room(t);
  await p.evaluate(() => {
    const move = api.play;
    api.play = async (...args) => {
      const saved = await move(...args);
      if (calls.length === 1) throw new Error("lost reply");
      return saved;
    };
  });
  await p.locator(".tile").nth(10).click();
  await p.locator(".tile").nth(11).click();
  await p.evaluate(() => dispatchEvent(new Event("online")));
  await p.locator("#tries").filter({ hasText: "1회" }).waitFor();
  assert.deepEqual(await p.evaluate(() => calls), [
    ["2026-12-21", 10],
    ["2026-12-21", 10]
  ]);
  assert.equal(await p.locator(".tile.waiting").count(), 0);
});
test("offline practice does not leak moves or replace ongoing play on reconnect", async (t) => {
  const p = await room(t);
  await p.click("#back");
  await p.evaluate(() => {
    const online = api.play;
    api.play = async () => {
      throw new Error("offline");
    };
    window.FoodHunt.enter(screenNode, api);
    api.play = online;
  });
  await p.locator("#date").filter({ hasText: "연습판" }).waitFor();
  await p.locator(".tile").nth(0).click();
  await p.evaluate(() => {
    const prize = screenNode.shadowRoot.getElementById("celebrate");
    if (!prize.hidden) prize.click();
    dispatchEvent(new Event("online"));
  });
  await p.getByText("오늘의 판으로").waitFor();
  assert.equal(await p.textContent("#tries"), "1회");
  await p.click("#retry");
  await p.locator("#tries").filter({ hasText: "0회" }).waitFor();
  assert.deepEqual(await p.evaluate(() => calls), []);
});
test("a failed trial cannot accidentally play the official board", async (t) => {
  const p = await room(t);
  await p.evaluate(() => {
    api.trial = async () => ({ layouts: [[0, 1, 63]] });
  });
  await p.click("#game-title");
  await p.click("#trial-panel .trial-start");
  await p.getByText(/테스트 판을 열지 못했어요/).waitFor();
  assert(await p.locator("#trial-panel").isVisible());
  await p.evaluate(() => screenNode.shadowRoot.querySelectorAll(".tile")[7].click());
  assert.deepEqual(await p.evaluate(() => calls), []);
  await p.click("#close");
  await p.locator(".tile").nth(7).click();
  assert.equal(await p.evaluate(() => calls.length), 1);
});

test("all nine rows and the action buttons fit compact portrait screens", async (t) => {
  const p = await room(t);
  await p.addStyleTag({ content: "body{margin:0}#foodgame{height:100dvh;overflow:auto}" });
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [375, 667],
    [390, 844],
    [430, 932]
  ]) {
    await p.setViewportSize({ width, height });
    const layout = await p.evaluate(() => {
      const root = screenNode.shadowRoot;
      const box = (selector) => root.querySelector(selector).getBoundingClientRect();
      return {
        fits: box(".tile:last-child").bottom <= innerHeight && box("#rules").bottom <= innerHeight,
        width: screenNode.scrollWidth <= innerWidth,
        noOverlap: box("#grid").bottom <= box("#open-book").top,
        hint: box("#food-status").height > 0,
        cell: Math.floor(box(".tile").height)
      };
    });
    assert(
      layout.fits && layout.width && layout.noOverlap && layout.hint && layout.cell >= 29,
      JSON.stringify({ width, height, ...layout })
    );
  }
});
test("guide teaches distance with no turns, shares or access to daily targets", async (t) => {
  const p = await room(t, false, false);
  await p.click(".tile");
  await p.waitForFunction(() => screenNode.shadowRoot.getElementById("tries").textContent === "1회");
  const state = () => p.evaluate(() => ({
    calls, sends, board, tries: screenNode.shadowRoot.getElementById("tries").textContent,
    cells: [...screenNode.shadowRoot.querySelectorAll(".tile")].map(el => el.getAttribute("aria-label")),
  }));
  const before = await state();
  await p.click("#rules");
  assert.ok(await p.isVisible("#snack-guide[open]"));
  assert.equal(await p.locator(".guide-menu option").count(), 8);
  assert.ok(await p.isHidden(".guide-prev"));
  await p.keyboard.press("ArrowRight");
  assert.deepEqual(await p.locator(".guide-grid").evaluateAll(grids =>
    grids.map(grid => grid.querySelectorAll(".marked").length)), [4, 8]);
  await p.click(".guide-next");
  await p.waitForSelector(".guide-path.turn .checked .art.f2.ready");
  await p.click(".guide-next");
  assert.deepEqual(await p.locator(".guide-example .open").allTextContents(), ["1", "2"]);
  await p.click(".guide-next");
  const keys = p.locator(".guide-practice button.guide-cell");
  assert.equal(await keys.count(), 9);
  await keys.nth(6).click();
  assert.equal(await keys.nth(6).textContent(), "3");
  await keys.nth(1).click();
  assert.match(await p.textContent(".guide-answer"), /정답/);
  assert.equal(await p.locator(".guide-grid [aria-disabled=true]").count(), 9);
  await p.click(".guide-retry");
  assert.equal(await p.locator(".guide-grid .closed").count(), 7);
  await p.selectOption(".guide-menu select", "7");
  assert.equal(await p.textContent(".guide-next"), "게임으로");
  await p.click(".guide-next");
  assert.ok(await p.isHidden("#snack-guide"));
  assert.deepEqual(await state(), before);
  await p.click("#rules");
  assert.equal(await p.textContent(".guide-count"), "1 / 8");
  await p.keyboard.press("Escape");
  await p.waitForSelector("#snack-guide", { state: "hidden" });
  assert.ok(await p.isVisible("#rules"));
  assert.deepEqual(await state(), before);
});

test("the illustrated guide fits small phones and landscape without clipping the controls", async (t) => {
  const p = await room(t);
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.click("#rules");
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932], [568, 320], [844, 390]]) {
    await p.setViewportSize({ width, height });
    const errors = await p.evaluate(() => {
      const dialog = screenNode.shadowRoot.getElementById("snack-guide");
      const menu = dialog.querySelector("select");
      const content = dialog.querySelector(".guide-content");
      const problems = [];
      for (let pos = 0; pos < menu.options.length; pos++) {
        menu.selectedIndex = pos;
        menu.dispatchEvent(new Event("change"));
        if (content.scrollWidth > content.clientWidth || content.scrollHeight > content.clientHeight + 1)
          problems.push([pos + 1, "overflow", content.scrollHeight - content.clientHeight]);
        for (const control of dialog.querySelectorAll("button:not([hidden]), select")) {
          const r = control.getBoundingClientRect();
          if (r.top < 0 || r.bottom > innerHeight || r.height < 44 || r.width < 44)
            problems.push([pos + 1, control.className]);
        }
      }
      return problems;
    });
    assert.deepEqual(errors, [], width + "x" + height);
  }
});

test("arrow keys move without playing, Enter reveals the hinted distance", async (t) => {
  const p = await room(t);
  await p.locator(".tile").first().focus();
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowDown"]) await p.keyboard.press(key);
  assert.deepEqual(await p.evaluate(() => calls), []);
  await p.keyboard.press("Enter");
  await p.locator("#hint-mark").filter({ hasText: "1" }).waitFor();
  assert.deepEqual(await p.evaluate(() => calls), [["2026-12-21", 8]]);
  assert.equal(await p.locator('.tile[tabindex="0"]').count(), 1);
  await p.keyboard.press("Tab");
  assert(await p.locator("#open-book").evaluate((el) => el.matches(":focus")));
});
test("result, share preview, album filters and personal records never send on navigation", async (t) => {
  const p = await room(t, true);
  await p.click("#result");
  await p.locator("#my-place").filter({ hasText: "공동 1위" }).waitFor();
  await p.click("#preview summary");
  assert(await p.isVisible("#share"));
  await p.click("#result-book");
  await p.locator("#book-missing").click();
  assert.equal(await p.locator(".sticker:visible").count(), 72);
  await p.click("#book-all");
  assert.equal(await p.locator(".sticker:visible").count(), 73);
  assert(await p.locator(".sticker .art").evaluateAll((icons) => icons.every((i) => i.offsetHeight > 20)));
  await p.click("#panel-back");
  await p.click("#result-rank");
  await p.click("[data-act=mine]");
  await p.locator(".rg-histtitle").filter({hasText:"완주 1판"}).waitFor();
  assert.equal(await p.locator(".rg-row").count(), 0);
  await p.click("[data-act=group]");
  assert(await p.isVisible(".rg-list"));
  await p.click(".rg-exit");
  assert(await p.isVisible("#score"));
  assert.deepEqual(await p.evaluate(() => sends), []);
});

// The receiver is only a loopback test double for POST/OPTIONS. No page, account,
// external request or live chat message. A slow preflight forces delivery after close.
test("one click survives immediate tab close, including a slow cross-origin preflight", async (t) => {
  const http = require("node:http");
  const received = [];
  let origin;
  let finish,
    closed = false,
    release;
  const arrival = new Promise((resolve) => {
    finish = resolve;
  });
  const closedTab = new Promise((resolve) => {
    release = resolve;
  });
  const receiver = http.createServer(async (req, res) => {
    if (req.url === "/" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html>");
      return;
    }
    if (req.url !== "/rest/v1/rpc/food_hunt_share" || (req.headers.apikey && req.headers.apikey !== "fake")) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "apikey, content-type");
    res.setHeader("Access-Control-Max-Age", "0");
    if (req.method === "OPTIONS") {
      if (received.length) await closedTab;
      res.writeHead(204).end();
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const args = JSON.parse(body);
    received.push({ args, closed });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ status: args.p_send ? "queued" : "ready", tries: 3, place: 1, tied: false }));
    if (args.p_send) finish();
  });
  await new Promise((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  const context = await browser.newContext();
  t.after(async () => {
    release();
    await context.close();
    receiver.closeAllConnections();
    receiver.close();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  const url = "http://127.0.0.1:" + receiver.address().port;
  origin = "http://localhost:" + receiver.address().port;
  const pageHTML = index
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*>|<img\b[^>]*>/gi, "");
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== origin) return r.abort();
    if (u.pathname === "/") return r.continue();
    if (/^\/food-hunt\/[\w.-]+$/.test(u.pathname))
      return r.fulfill({ path: path.join(dir, u.pathname.slice(1)) });
    return r.abort();
  });
  await page.goto(origin);
  await page.setContent(pageHTML);
  await page.evaluate((url) => {
    localStorage.setItem("omok_auth", JSON.stringify({ nick: "A", h: "fixture" }));
    window.OMOK_CONFIG = { SUPABASE_URL: url, SUPABASE_ANON_KEY: "fake" };
    window.Db = {
      loginHash: async () => ({ ok: true, account: { is_admin: false } }),
      ensureAdmin: async () => {}
    };
    window.SB = {
      rpc: async (name) => {
        if (name === "food_hunt_standings") return { data: { people: [] } };
        if (name !== "food_hunt_daily") throw Error("unexpected RPC");
        return {
          data: {
            day: "2026-12-21",
            nickname: "A",
            done: true,
            opened: [0, 1, 2].map((i) => ({ i, food: i })),
            stats: { count: 1, best: 3, avg: 3 },
            history: []
          }
        };
      }
    };
  }, url);
  for (const file of ["renju.js", "game-catalog.js", ...scripts, "game.js"])
    await page.addScriptTag({ path: path.join(dir, file) });
  await page.evaluate(() => {
    document.querySelector('#lobby [data-game="food"]').click();
  });
  await page.waitForFunction(
    () => !document.querySelector("#foodgame").shadowRoot.getElementById("result").hidden
  );
  await page.evaluate(() =>
    Promise.all(
      [...document.querySelector("#foodgame").shadowRoot.querySelectorAll("img")].map((img) => img.decode())
    )
  );
  // Do not route the browser's actual network request through Playwright.
  await page.unrouteAll({ behavior: "wait" });
  await page.evaluate(() => document.querySelector("#foodgame").shadowRoot.getElementById("result").click());
  await page.waitForFunction(
    () =>
      document.querySelector("#foodgame").shadowRoot.getElementById("club-share").textContent ===
      "운동회 톡방에 공유"
  );
  assert.deepEqual(
    received.map((r) => r.args.p_send),
    [false]
  );
  await page.evaluate(() => {
    const b = document.querySelector("#foodgame").shadowRoot.getElementById("club-share");
    b.click();
    b.click();
  });
  await page.close();
  closed = true;
  release();
  const timeout = setTimeout(finish, 4000);
  await arrival;
  clearTimeout(timeout);
  assert.deepEqual(received.slice(1), [
    { closed: true, args: { p_nick: "A", p_hash: "fixture", p_day: "2026-12-21", p_send: true } }
  ]);
});

test("only the owner can open trial controls from the title; the ordinary boards are identical", async (t) => {
  const owner = await room(t);
  const member = await room(t, false, false);
  for (const page of [owner, member]) {
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    assert.equal(await page.locator("main #trial-panel,main .trial-start,main #trial-return").count(), 0);
    assert.equal(await page.isVisible("#trial-panel"), false);
  }
  const raster = async (page) => page.locator("main").screenshot({ animations: "disabled" });
  assert((await raster(owner)).equals(await raster(member)));
  await member.click("#game-title");
  assert.equal(await member.isVisible("#popup"), false);
  assert.equal(await member.locator("#game-title").getAttribute("role"), null);
  await owner.locator("#game-title").press("Enter");
  assert(await owner.isVisible("#trial-panel"));
  await owner.click("#close");
  await owner.click("#game-title em");
  await owner.click(".trial-start");
  await owner.getByText("테스트 · 기록 제외", { exact: true }).waitFor();
  assert.equal(await owner.isVisible("#trial-return"), false);
  await owner.click("#game-title");
  await owner.click("#trial-return");
  assert.equal(await owner.isVisible("#popup"), false);
  assert.equal(await owner.textContent("#date"), "12월 21일");
  assert.deepEqual(await owner.evaluate(() => calls), []);
});

test("closing the title menu cancels a delayed trial without changing the board", async (t) => {
  const p = await room(t);
  await p.evaluate(() => {
    api.trial = () =>
      new Promise((resolve) => {
        window.release = () => resolve({ layouts: [[7, 15, 22]] });
      });
  });
  await p.click("#game-title");
  await p.click(".trial-start");
  await p.keyboard.press("Escape");
  await p.evaluate(() => release());
  await p.locator(".tile").nth(4).click();
  assert.deepEqual(await p.evaluate(() => calls), [["2026-12-21", 4]]);
  assert.equal(await p.textContent("#date"), "12월 21일");
});
