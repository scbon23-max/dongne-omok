// Exercise the actual lobby in Chrome. No server, account or network access.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8")
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
  .replace(/<link\b[^>]*>/gi, "");

async function lobby(t, offline = false) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce"
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  page.setDefaultTimeout(6000);
  await page.route("**/*", request => {
    const url = new URL(request.request().url());
    if (url.origin !== "https://offline.test") return request.abort();
    if (url.pathname === "/") return request.fulfill({ contentType: "text/html", body: html });
    if (/^\/(assets\/|animal-pang\/|food-hunt\/|styles.css)/.test(url.pathname))
      return request.fulfill({ path: path.join(root, url.pathname.slice(1)) });
    return request.abort();
  });
  await page.goto("https://offline.test/");
  await page.addStyleTag({ path: path.join(root, "styles.css") });
  await page.evaluate(offline => {
    localStorage.setItem("omok_auth", JSON.stringify({ nick: "산들", h: "fixture" }));
    window.OMOK_CONFIG = {};
    window.Db = {
      loginHash: async () => ({ ok: true, account: { is_admin: false } }),
      ensureAdmin: async () => {},
      claimRoomLease: async (_, lease) => {
        window.claim = lease;
        return { ok: false, reason: "network" };
      }
    };
    window.Net = {
      initLobby: (_, callbacks) => { window.lobbyCallbacks = callbacks; return true; },
      sendLobby() {},
      init: id => { window.joined = id; return true; },
      trackLobby() {}
    };
    window.calls = [];
    window.SB = {
      rpc: async (name, p) => {
        calls.push([name, p.p_action || null]);
        if (offline) throw Error("offline");
        const people = name === "animal_pang"
          ? [{ nickname: "가을", best: 0, place: 1 }, { nickname: "산들", best: 0, place: 1 }]
          : [{ nickname: "두부", tries: 6, place: 1 }, { nickname: "산들", tries: 2, found: 1, place: null }];
        return { data: { people } };
      }
    };
  }, offline);
  for (const file of ["renju.js", "game-catalog.js", "food-hunt/core.js", "food-hunt/game.js",
    "animal-pang/core.js", "animal-pang/game.js", "game.js"]) {
    await page.addScriptTag({ path: path.join(root, file) });
  }
  await page.waitForSelector("#lobby:not(.hidden)");
  await page.evaluate(() => {
    lobbyCallbacks.onStatus("SUBSCRIBED");
    lobbyCallbacks.onPresence([{ nick: "산들" }, { nick: "가을" }]);
  });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

test("seven direct choices fit on mobile, with read-only previews and separate daily standings", async t => {
  const page = await lobby(t);
  assert.deepEqual(await page.locator("#lobby [data-game]").evaluateAll(nodes => nodes.map(n => n.dataset.game)),
    ["animal", "food", "omok", "alk", "territory", "catchmind", "holdem"]);
  assert.equal(await page.locator("#create-room-btn, #lobby-chat-input, #lobby-chat-log").count(), 0);
  assert.ok(await page.locator("#lobby-rooms").isHidden());
  assert.equal(await page.locator("#daily-animal-status").textContent(), "내 최고 0점");
  assert.equal(await page.locator("#daily-food-status").textContent(), "1/3개 찾음");
  assert.match(await page.locator("#daily-leaders").textContent(), /공동1위/);
  for (const [width, height] of [[320, 640], [375, 667], [390, 844], [430, 932], [768, 1024], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    const fits = await page.locator("#lobby").evaluate(el => {
      const box = el.querySelector(".dn-scroll");
      return box.scrollWidth <= box.clientWidth && [...el.querySelectorAll("[data-game]")].every(button => {
        const rect = button.getBoundingClientRect();
        return rect.x >= 0 && rect.right <= box.clientWidth && rect.height >= 44;
      });
    });
    assert.ok(fits, String(width));
  }
  await page.tap("#daily-leaders [data-daily=animal]");
  assert.equal(await page.locator(".dn-result").count(), 2);
  await page.tap("#daily-tabs [data-daily=food]");
  assert.equal(await page.locator(".dn-result").count(), 1);
  await page.tap("#daily-modal .modal-close");
  await page.tap("#lobby-online-btn");
  assert.equal(await page.locator("#lobby-online-list .online-item").count(), 2);
  await page.tap("#lobby-online-modal .modal-close");
  await page.tap("#lobby-menu-btn");
  await page.tap("#lobby-feedback-btn");
  assert.ok(await page.locator("#feedback-modal").isVisible());
  assert.deepEqual(await page.evaluate(() => calls), [["animal_pang", "board"], ["food_hunt_standings", null]]);
});

test("the approved dark lobby palette stays the same on light and dark devices", async t => {
  const page = await lobby(t);
  await page.evaluate(() => {
    ["대기중", "게임중"].forEach((status, i) => lobbyCallbacks.onMessage({
      t: "room_open", room: { game: "omok", id: String(i), name: "테스트", count: 2, status }
    }));
  });
  const paper = "rgb(255, 248, 239)", navy = "rgb(14, 42, 58)";
  const background = "rgb(21, 46, 58)", surface = "rgb(33, 63, 80)";
  const checks = [
    ["#entry", background, paper],
    ["#lobby", background, paper],
    [".dn-list", surface, paper],
    ["#daily-leaders", surface, paper],
    [".dn-dock", surface, paper],
    [".dn-ticket", paper, navy],
    [".dn-animal", "rgb(218, 243, 233)", navy],
    [".dn-food", "rgb(255, 228, 206)", navy],
    ["#daily-modal .modal", background, paper],
    ["#create-modal .modal", background, paper],
    ["#menu-modal .modal", background, paper]
  ];
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    const colors = await page.evaluate(selectors => selectors.map(selector => {
      const style = getComputedStyle(document.querySelector(selector));
      return [selector, style.backgroundColor, style.color];
    }), checks.map(([selector]) => selector));
    assert.deepEqual(colors, checks, colorScheme);
    assert.deepEqual(await page.locator(".dn-room small b").evaluateAll(nodes =>
      nodes.map(node => getComputedStyle(node).color)), ["rgb(121, 235, 205)", "rgb(255, 179, 137)"]);
  }
});

test("room announcements expand, collapse, hide private rooms and join the selected room", async t => {
  const page = await lobby(t);
  await page.evaluate(() => {
    ["omok", "catchmind", "holdem_ring", "holdem_turbo"].forEach((game, i) => {
      const room = { game, id: String(i), name: "공개방 " + i, count: 2, status: i ? "게임중" : "대기중", ts: i };
      lobbyCallbacks.onMessage({ t: "room_open", room });
    });
  });
  assert.equal(await page.locator("#lobby-room-count").textContent(), "3");
  assert.deepEqual(await page.locator(".dn-join").allTextContents(), ["입장", "관전"]);
  await page.tap("#lobby-expand");
  assert.equal(await page.locator(".dn-room").count(), 3);
  assert.equal(await page.locator(".dn-room .toy-holdem").count(), 1);
  await page.tap("#lobby-expand");
  await page.evaluate(() => ["0", "1", "2"].forEach(id => lobbyCallbacks.onMessage({ t: "room_close", id })));
  assert.ok(await page.locator("#lobby-rooms").isHidden());
  await page.evaluate(() => lobbyCallbacks.onMessage({
    t: "room_open", room: { game: "omok", id: "solo", name: "오목 한 판", count: 1, status: "대기중" }
  }));
  await page.tap(".dn-room");
  assert.equal(await page.evaluate(() => window.joined), "solo");
  assert.ok(await page.locator("#game").isVisible());
});

test("failed daily previews leave multiplayer creation available, including the Hold'em buy-in screen", async t => {
  const page = await lobby(t, true);
  assert.ok(await page.locator("#lobby-scores").isHidden());
  for (const game of ["omok", "alk", "territory", "catchmind", "holdem"]) {
    await page.tap(".dn-game[data-game=" + game + "]");
    assert.ok(await page.locator("#create-heading .toy-" + game).isVisible());
    if (game === "holdem") {
      await page.tap("#create-confirm");
      assert.ok(await page.locator("#create-holdem-mode-step").isVisible());
      await page.tap("#create-holdem-step-back");
    }
    await page.tap("#create-game-step .modal-close");
  }
  await page.tap(".dn-game[data-game=omok]");
  await page.fill("#create-name", "한 판");
  await page.tap("#create-confirm");
  assert.equal(await page.evaluate(() => window.claim.game), "omok");
  assert.equal(await page.evaluate(() => window.claim.roomName), "한 판");
});
