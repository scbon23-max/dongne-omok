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

async function lobby(t, { offline = false, manualEntry = false } = {}) {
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
  await page.addStyleTag({ path: path.join(root, "rank-hub.css") });
  await page.evaluate(({ offline, manualEntry }) => {
    if (!manualEntry) localStorage.setItem("omok_auth", JSON.stringify({ nick: "산들", h: "fixture" }));
    window.OMOK_CONFIG = {};
    window.Db = {
      login: async () => ({ ok: true, account: { is_admin: false } }),
      hashPw: async () => "fixture",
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
  }, { offline, manualEntry });
  for (const file of ["renju.js", "game-catalog.js", "food-hunt/core.js", "food-hunt/game.js",
    "animal-pang/core.js", "animal-pang/game.js", "rank-hub.js", "game.js"]) {
    await page.addScriptTag({ path: path.join(root, file) });
  }
  if (manualEntry) {
    await page.waitForSelector("#entry:not(.hidden)");
    await page.evaluate(() => document.fonts.ready);
    return page;
  }
  await page.waitForSelector("#lobby:not(.hidden)");
  await page.evaluate(() => {
    lobbyCallbacks.onStatus("SUBSCRIBED");
    lobbyCallbacks.onPresence([{ nick: "산들" }, { nick: "가을" }]);
  });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

test("compact entry keeps the full-size login controls within reach and opens the lobby", async t => {
  const page = await lobby(t, { manualEntry: true });
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [428, 926], [1024, 768], [844, 390], [375, 380]]) {
    await page.setViewportSize({ width, height });
    const form = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      return {
        firstInput: rect("#nick").top,
        heights: ["#nick", "#pw", "#enter-btn"].map(selector => rect(selector).height),
        end: rect("#enter-btn").bottom,
        overflow: document.documentElement.scrollWidth > innerWidth,
        titleHeight: rect("#entry-title").height,
        posterWidth: document.querySelector("#entry use[href='#dn-poster']").getBBox().width,
      };
    });
    const size = width + "x" + height;
    assert.ok(form.firstInput < 235 && form.end <= height, size);
    assert.deepEqual(form.heights, [52, 52, 52], size);
    assert.ok(!form.overflow && form.titleHeight < 43 && form.posterWidth > 0, size);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.tap("#enter-btn");
  assert.ok(await page.isVisible("#nick:focus"));
  await page.fill("#nick", "산들");
  await page.press("#nick", "Enter");
  assert.ok(await page.isVisible("#pw:focus"));
  await page.press("#pw", "Enter");
  assert.match(await page.innerText("#login-msg"), /비밀번호/);
  assert.ok(await page.isChecked("#remember-me"));
  await page.tap(".remember-row span");
  assert.equal(await page.isChecked("#remember-me"), false);
  await page.fill("#pw", "fixture");
  await page.press("#pw", "Enter");
  await page.waitForSelector("#lobby:not(.hidden)");
  assert.ok(await page.isHidden("#entry"));
  assert.equal(await page.evaluate(() => localStorage.getItem("omok_auth")), null);
});

test("the lobby opens the same snack guide without starting a daily run", async t => {
  const page = await lobby(t);
  await page.evaluate(() => {
    window.guideCalls = [];
    const rpc = window.SB.rpc;
    window.SB.rpc = (name, args) => {
      if (name === "food_hunt_daily" || name === "food_hunt_share") guideCalls.push(name);
      return rpc(name, args);
    };
  });
  await page.tap("#lobby-menu-btn");
  await page.tap("#menu-rules-btn");
  await page.tap('[data-rules="food"]');
  await page.waitForSelector("#snack-guide[open]");
  assert.ok(await page.isHidden("#foodgame"));
  assert.ok(await page.isHidden("#rules-modal"));
  await page.selectOption(".guide-menu select", "4");
  await page.locator(".guide-practice .guide-cell").nth(1).tap();
  assert.match(await page.innerText(".guide-answer"), /정답/);
  await page.selectOption(".guide-menu select", "7");
  assert.equal(await page.innerText(".guide-next"), "로비로");
  await page.tap(".guide-next");
  await page.waitForSelector("#snack-guide", { state: "detached" });
  assert.ok(await page.isVisible("#lobby"));
  assert.deepEqual(await page.evaluate(() => window.guideCalls), []);
});

test("six direct choices fit on mobile, with read-only previews and one shared ranking hub", async t => {
  const page = await lobby(t);
  assert.deepEqual(await page.locator("#lobby [data-game]").evaluateAll(nodes => nodes.map(n => n.dataset.game)),
    ["animal", "food", "omok", "alk", "catchmind", "holdem"]);
  assert.equal(await page.locator("#create-room-btn, #lobby-chat-input, #lobby-chat-log").count(), 0);
  await page.evaluate(() => lobbyCallbacks.onMessage({
    t: "room_open", room: { id: "retired", game: "territory", name: "이전 버전 방", count: 1, ts: Date.now() }
  }));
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
  await page.waitForSelector(".rg-row");
  assert.equal(await page.locator(".rg-row").count(), 2);
  assert.equal(await page.locator(".rg-games [aria-pressed=true]").getAttribute("data-val"), "animal");
  await page.tap(".rg-games [data-val=food]");
  await page.waitForSelector(".rg-value.pending");
  assert.equal(await page.locator(".rg-row").count(), 2);
  assert.equal(await page.locator(".rg-value.pending").textContent(), "진행 중");
  await page.tap(".rg-exit");
  await page.tap("#lobby-online-btn");
  assert.equal(await page.locator("#lobby-online-list .online-item").count(), 2);
  await page.tap("#lobby-online-modal .modal-close");
  await page.tap("#lobby-menu-btn");
  await page.tap("#lobby-feedback-btn");
  assert.ok(await page.locator("#feedback-modal").isVisible());
  assert.deepEqual(await page.evaluate(() => calls), [
    ["animal_pang", "board"], ["food_hunt_standings", null], ["animal_pang", "board"], ["food_hunt_standings", null]
  ]);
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
    ["#dng-rank .rg-phone", background, paper],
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
  const page = await lobby(t, { offline: true });
  assert.ok(await page.locator("#lobby-scores").isHidden());
  for (const game of ["omok", "alk", "catchmind", "holdem"]) {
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

test("Animal Pang shows live lobby attendance and opens the shared roster without leaving the board", async t => {
  const page = await lobby(t);
  await page.evaluate(() => {
    const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    SB.rpc = async () => ({ data: { day: today, today, seed: Number(today.replaceAll("-", "")),
      people: [], mine: null, history: [], status: "unavailable" } });
  });
  await page.tap("#lobby [data-game=animal]");
  const online = page.locator("#animal-online-btn");
  const board = page.locator("#animalgame .tile");
  const state = () => board.evaluateAll(tiles => tiles.map(tile => tile.dataset.ball));
  await board.first().waitFor();
  const initial = await state();
  assert.equal(initial.length, 63);
  const game = page.locator("#animalgame");
  assert.match(await game.locator(".club-date time").getAttribute("datetime"), /^\d{4}-\d{2}-\d{2}$/);
  for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    const fits = await game.evaluate(host => {
      const rect = selector => host.shadowRoot.querySelector(selector).getBoundingClientRect();
      const title = rect(".day-title");
      return rect(".return").right <= title.left && title.right <= rect(".ranks").left &&
        rect(".bottom").bottom <= innerHeight + 1 && host.scrollWidth <= host.clientWidth;
    });
    assert.ok(fits, width + "×" + height);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await online.innerText(), "접속자 2명");
  await online.tap();
  const names = page.locator("#lobby-online-list .online-item");
  assert.deepEqual(await names.allTextContents(), ["산들 (나)", "가을"]);
  await page.evaluate(() => lobbyCallbacks.onPresence([{ nick: "산들" }, { nick: "보리" }, { nick: "별" }]));
  assert.deepEqual(await names.allTextContents(), ["산들 (나)", "보리", "별"]);
  await page.tap("#lobby-online-modal .modal-close");
  assert.equal(await online.innerText(), "접속자 3명");
  await page.evaluate(() => lobbyCallbacks.onStatus("TIMED_OUT"));
  assert.equal(await online.innerText(), "접속자 3명 · 확인 중");
  assert.equal(await page.locator("#lobby-online-count").textContent(), "온라인 3명 · 확인 중");
  await page.evaluate(() => lobbyCallbacks.onPresence([{ nick: "산들" }]));
  assert.equal(await online.innerText(), "접속자 1명");
  assert.deepEqual(await state(), initial);
});

test("one hub keeps play intact, switches every leaderboard and loads the full avatar sets", async t => {
  const page = await lobby(t);
  page.setDefaultTimeout(9000);
  await page.evaluate(() => {
    const members = ["산들", ...Array.from({length:19},(_,i) => "참가자" + (i+1))];
    const matches = members.flatMap((black,i) => Array.from({length:3},(_,j) => ({
      id: i*3+j+1, black, white:members[(i+1)%20], winner:"black", created_at:new Date().toISOString()
    })));
    Object.assign(Db, {
      listAccounts:async () => members.map(nickname => ({nickname})),
      getGamesByType:async game => matches.map(x => ({...x,game})),
      getHoldemAssetRanking:async () => ({ok:true,ranking:{rows:members.map((nickname,i) => ({
        nickname,rank:i+1,totalAssets:350000-i*3500,todayNet:1000-i*150
      }))}}),
      getHoldemAssetRankingDetail:async (_,nickname) => ({ok:true,detail:{
        nickname,rank:1,totalAssets:350000,handCount:52,totalNet:1800,
        sessions:[{date:"2026-12-21",handCount:9,netAmount:1800}]
      }})
    });
    window.actions = [];
    SB.rpc = async (name,args) => {
      actions.push([name,args.p_action,args.p_cell,args.p_send]);
      // The first day with the new red panda and other atlas-based pets.
      const today = "2026-12-25";
      if (name === "food_hunt_daily") return {data:{
        nickname:"산들",day:today,done:false,opened:[],history:[{day:"2026-12-21",score:6}],
        stats:{count:1,best:6,avg:6}
      }};
      const people = members.map((nickname,i) => ({nickname,tries:i+4,place:i+1,best:24000-200*i}));
      return {data:{people,day:args.p_day || today,today,first:"2026-12-20",seed:Number(today.replaceAll("-", "")),
        history:[],mine:people[0],status:"ready"}};
    };
  });
  const active = () => page.getAttribute(".rg-games [aria-pressed=true]", "data-val");
  const launch = async id => {
    await page.tap("#lobby [data-game=" + id + "]");
    await page.tap(id === "food" ? "#foodgame #history" : "#animalgame .ranks");
    await page.waitForSelector(".rg-row");
    assert.equal(await active(), id);
    assert.equal(await page.locator("dialog[open]#dng-rank").count(),1);
  };
  await launch("food");
  await page.tap(".rg-tabs [data-act=mine]");
  await page.tap(".rg-list [data-act=history]");
  await page.locator(".rg-current").filter({hasText:"12월 21일"}).waitFor();
  await page.tap(".rg-exit");
  await page.tap("#foodgame #back");
  await launch("animal");
  const board = () => page.locator("#animalgame .tile").evaluateAll(tiles =>
    tiles.map(t => [t.dataset.ball,t.firstChild.innerHTML,t.getAttribute("aria-label")]));
  const initial = await board();
  assert.equal(initial.length,63);
  const pets = await page.locator("#animalgame .tile .pet").evaluateAll(els => new Set(els.map(el=>el.className)).size);
  assert.equal(pets,6);
  const faces = await page.locator("#animalgame .tile .friend").evaluateAll(els => els.map(el => {
    const tile = el.closest(".tile");
    const normal = getComputedStyle(el).backgroundPositionY;
    tile.classList.add("reacting");
    const reaction = getComputedStyle(el).backgroundPositionY;
    tile.classList.remove("reacting");
    return [normal,reaction];
  }));
  assert.ok(faces.length && faces.every(([a,b])=>a !== b));
  const panda = await page.locator("#animalgame .tile .p14").first().evaluate(async el => {
    const tile = el.closest(".tile");
    const frame = () => {
      const css = getComputedStyle(el);
      return [css.backgroundImage, css.backgroundPosition, css.backgroundSize];
    };
    const normal = frame();
    tile.classList.add("reacting");
    const reaction = frame();
    tile.classList.remove("reacting");
    const img = new Image();
    img.src = "animal-pang/red-panda.webp";
    await img.decode();
    return {normal, reaction, shape: img.width / img.height};
  });
  assert.equal(panda.shape, 2);
  assert.match(panda.normal[0], /red-panda\.webp/);
  assert.equal(panda.reaction[0], panda.normal[0]);
  assert.notEqual(panda.normal[1], panda.reaction[1]);
  const avatar = await page.locator(".rg-row .rg-pet14").first().evaluate(el => {
    const css = getComputedStyle(el);
    return [css.backgroundImage, css.backgroundPosition, css.backgroundSize];
  });
  assert.deepEqual(avatar, panda.normal);
  for (const id of ["omok","alk","holdem"]) {
    await page.tap(".rg-games [data-val=" + id + "]");
    await page.waitForSelector(".rg-portrait." + id);
    assert.equal(await active(),id);
    const avatars = await page.locator(".rg-row .rg-portrait").evaluateAll(els => els.map(el => getComputedStyle(el).backgroundPosition));
    assert.equal(new Set(avatars).size,20);
    await page.tap(".rg-row.me button");
    await page.waitForSelector(id === "holdem" ? ".holdem-asset-ranking-session" : "#rank-detail .drow");
    await page.keyboard.press("Escape");
    await page.tap(".rg-tabs [data-act=mine]");
    await page.waitForSelector(".rg-attempt");
    await page.tap(".rg-tabs [data-act=group]");
  }
  await page.tap(".rg-over");
  await page.locator(".rg-jump .rg-value").nth(4).waitFor();
  assert.equal(await page.locator(".rg-jump").count(),5);
  await page.tap(".rg-jump[data-val=food]");
  assert.equal(await active(),"food");
  await page.keyboard.press("Escape");
  assert.deepEqual(await board(),initial);
  assert.ok(await page.locator("#animalgame .board").isVisible());
  const actions = await page.evaluate(() => actions);
  assert.equal(actions.filter(([n])=>n==="food_hunt_daily").length,1);
  assert.ok(actions.every(([,a,c,s]) => (!a || a === "board") && c == null && !s));
  // Decode every packed frame. All have opaque content in the centre and a transparent border.
  const dimensions = await page.evaluate(async () => {
    return Promise.all(["assets/rank-omok.webp","assets/rank-alk.webp","assets/rank-holdem.webp","animal-pang/friends.webp"].map(async src => {
      const im = new Image();
      im.src = src;
      await im.decode();
      const cols = src.includes("friends") ? 7 : 5, tile = im.width / cols;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = tile;
      const ctx = canvas.getContext("2d",{willReadFrequently:true});
      for (let i=0;i<cols*4;i++) {
        ctx.clearRect(0,0,tile,tile);
        ctx.drawImage(im,i%cols*tile,Math.floor(i/cols)*tile,tile,tile,0,0,tile,tile);
        const bytes = ctx.getImageData(0,0,tile,tile).data;
        if (bytes[4*(tile*tile/2+tile/2)+3] < 240) return -1;
        for(let j=0;j<tile;j++) {
          if ([j,tile*(tile-1)+j,tile*j,tile*j+tile-1].some(k=>bytes[k*4+3])) return -2;
        }
      }
      return im.height / tile * cols;
    }));
  });
  assert.deepEqual(dimensions,[20,20,20,28]);
  await page.tap("#animalgame .return");
  // Exercise the real room actions without joining a networked match.
  for (const [button,game] of [["rank-btn","omok"],["alk-rank-btn","alk"],["omok-win-rank","omok"]]) {
    await page.evaluate(id => document.getElementById(id).click(),button);
    await page.waitForSelector(".rg-portrait." + game);
    assert.equal(await active(),game);
    await page.tap(".rg-exit");
  }
});
