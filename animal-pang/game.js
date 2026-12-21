window.AnimalPang = (() => {
  "use strict";
  // One drawing and one description per power, shared by the board and the guide.
  const skills = [
    null,
    { name: "가로", rule: "가로 4마리", effect: "가로 한 줄", color: "#ed5821", glow: "#ff9a56" },
    { name: "세로", rule: "세로 4마리", effect: "세로 한 줄", color: "#007a82", glow: "#42ecdb" },
    { name: "폭탄", rule: "ㄱ·ㅗ 모양", effect: "주변 3×3칸", color: "#7434c2", glow: "#cb95ff" },
    { name: "무지개", rule: "한 줄 5마리", effect: "바꾼 동물 전부", color: "#14354b", glow: "#ffda50" },
  ];
  function badge(k) {
    if (!k) return "";
    const arrow =
      '<path d="M4 16l8-9v6h8V7l8 9-8 9v-6h-8v6z" fill="#fffdf1" stroke="#fffdf1" stroke-width="1.2" stroke-linejoin="round"/>';
    const drawing =
      k <= 2
        ? '<g transform="rotate(' + (k === 2 ? 90 : 0) + ' 16 16)">' + arrow + "</g>"
        : k === 3
          ? Array.from(
              { length: 9 },
              (_, i) =>
                '<rect x="' +
                (6 + (i % 3) * 7) +
                '" y="' +
                (6 + Math.floor(i / 3) * 7) +
                '" width="5.7" height="5.7" rx="1.6" fill="' +
                (i === 4 ? "#ffdf52" : "white") +
                '"/>',
            ).join("")
          : '<circle cx="16" cy="16" r="10.7" fill="none" stroke-width="4.5" stroke-dasharray="11.3 56" stroke="#ff5866"/>' +
            ["#ff9841", "#ffdc44", "#59ed94", "#58cdff", "#c481ff"]
              .map(
                (c, i) =>
                  '<circle cx="16" cy="16" r="10.7" fill="none" stroke-width="4.5" stroke-dasharray="11.3 56" stroke="' +
                  c +
                  '" transform="rotate(' +
                  60 * (i + 1) +
                  ' 16 16)"/>',
              )
              .join("") +
            '<path d="M16 7Q17 15 25 16Q17 17 16 25Q15 17 7 16Q15 15 16 7Z" fill="white"/>';
    return (
      '<svg class="badge" data-skill="' +
      k +
      '" viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="10" fill="' +
      skills[k].color +
      '" stroke="#0e2a3a" stroke-width="2"/><rect x="2.5" y="2.5" width="27" height="27" rx="8.5" fill="none" stroke="#fff8ef" stroke-width="1.7"/>' +
      drawing +
      "</svg>"
    );
  }
  const skillHint = (k) =>
    k === 4 ? "옆 동물과 바꾸면 그 동물이 모두 터져요" : "같이 맞추면 " + skills[k].effect + "이 터져요";
  const skillRows = skills
    .slice(1)
    .map((s, j) => "<li>" + badge(j + 1) + "<b>" + s.rule + "</b><span>" + s.effect + "</span></li>")
    .join("");
  const markup = `<div id="pang-day">
<div class="mast">
<button class="return" type="button" aria-label="대기실로 돌아가기">‹ 대기실</button>
<h2>동물<span>팡</span></h2>
<button class="sound " type="button" id="pd-sound" aria-label="효과음" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9H7L13 4V20L7 15H3Z"/><path id="pd-wave" d="M17 10L22 15M17 15L22 10"/></svg></button>
</div>
<div class="recordbar"><span class="daily">오늘의 기록</span><button class="ranks" type="button">기록·순위 ›</button></div>
<div class="dash">
<div><span>남은 이동</span><b id="pd-left">20</b></div>
<div><span>점수</span><b id="pd-score">0</b></div>
<div><span>최대 콤보</span><b id="pd-combo">0</b></div>
</div>
<div class="arena">
<div class="power-tip" role="status" hidden></div>
<div class="status">
<div class="goal"><span class="coin" aria-hidden="true">✦</span><span class="stage">황금칸 1단계</span><b>0 / 6</b></div>
<div class="fever"><span>피버</span><div class="gauge" role="progressbar" aria-label="피버 충전" aria-valuemin="0" aria-valuemax="30" aria-valuenow="0"><i></i></div></div>
</div>
<div class="court"><div class="board" role="group" aria-label="동물 맞추기 7열 9행"></div><div class="fx" aria-hidden="true"></div></div>
<div class="cover" hidden><section class="finish" role="dialog" aria-label="한 판 결과">
<div class="result-art" aria-hidden="true"></div>
<h3>경기 종료!</h3><strong></strong><p></p><div class="standings" role="status"></div>
<div class="actions"><button class="history" type="button">기록·순위</button><button class="share" type="button" disabled>카톡 공유</button></div>
<button type="button" class="again">한 판 더</button>
</section></div>
<div class="manual" hidden><section class="helpbox" role="dialog" aria-label="동물팡 놀이 방법">
<h3>동물팡 하는 법</h3>
<p class="intro">옆 동물과 바꿔 가로·세로 3마리를 맞춰요.</p>
<section class="skillguide">
<h4><span>만드는 법</span><span>터지는 범위</span></h4>
<ul>${skillRows}</ul>
<p class="exception">표시가 붙은 동물을 함께 맞춰요.<br>무지개는 옆 동물과 바꾸면 돼요.</p>
</section>
<ul class="extras">
<li><b>네모 2×2</b><span>황금칸부터 2칸 더 터져요.</span></li>
<li><b>황금칸</b><span>6칸을 깨면 단계별 보너스!</span></li>
<li><b>피버</b><span>30마리 터뜨리면 다음 3번은 2배!</span></li>
<li><b>냥펀치</b><span>원하는 곳 3×3칸을 한 판에 한 번!</span></li>
</ul>
<button type="button" class="got">알겠어요</button>
</section></div>
</div>
<div class="bottom">
<button class="punch" type="button" aria-pressed="false" aria-label="냥펀치 한 번, 원하는 곳을 중심으로 3칸씩 폭발"><span><svg viewBox="0 0 32 30" aria-hidden="true"><ellipse cx="5" cy="12" rx="4" ry="5" transform="rotate(-20 5 12)"/><ellipse cx="12" cy="6" rx="4" ry="5"/><ellipse cx="21" cy="6" rx="4" ry="5"/><ellipse cx="28" cy="12" rx="3.6" ry="5" transform="rotate(22 28 12)"/><path d="M5 24Q5 20 11 16C14 10 19 10 22 16Q28 20 28 24Q28 31 19 28L15 27Q5 31 5 24"/></svg><b>냥펀치</b></span></button>
<div class="msg" role="status" aria-live="polite">밀어서 같은 동물 3마리!</div>
<button class="tip" type="button" id="pd-hint" aria-label="힌트"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#ffd557" d="M9 17C9 14 5 14 5 9A7 7 0 1 1 19 9C19 14 15 14 15 17Z"/><path d="M10 21H14M12 16V11M10 9L12 11L14 9"/></svg></button>
<button class="guide" type="button" aria-label="놀이 방법"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9 9a3 3 0 1 1 4 3q-1 .35-1 2M12 17h.01"/></svg></button>
</div>
</div>
<dialog class="ranking" aria-label="동물팡 기록과 순위">
<div class="rank-head"><b>기록과 순위</b><button class="close" aria-label="닫기">✕</button></div>
<div class="days"><button class="prev" aria-label="전날">‹</button><input type="date" aria-label="기록 날짜"><button class="next" aria-label="다음 날">›</button></div>
<p class="rank-status" role="status"></p>
<h3>최고점 순위</h3><div class="scores"></div>
<h3>내 도전 기록 <small>최근 20판</small></h3><div class="mine"></div>
<button class="share">카톡 공유</button>
</dialog>
<div class="loading"><span role="status">오늘의 동물팡을 준비하고 있어요.</span><button class="retry" hidden>다시 연결</button><button class="exit">대기실</button></div>`;
  const formatDay = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const number = (n) => n.toLocaleString("ko-KR");
  const place = (row) => (!row?.place ? "기록 없음" : (row.tied ? "공동 " : "") + row.place + "위");
  const summary = (mine) =>
    mine
      ? mine.tries + "회 도전 · " + (mine.best ? "최고 " + number(mine.best) + "점" : "첫 완주 도전 중")
      : "오늘 첫 도전 · 20번 이동";
  const waitStates = ["queued", "claimed"];
  const copy = {
    ready: "카톡 공유",
    sent: "공유 완료",
    claimed: "전송 중",
    queued: "공유 대기",
    unknown: "전송 확인 중",
    expired: "다시 공유",
    unavailable: "기록 없음",
  };
  function enter(screen, api) {
    const host = screen.shadowRoot || screen.attachShadow({ mode: "open" });
    const root = document.createElement("div"),
      sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = api.assetUrl("animal-pang/style.css");
    root.innerHTML = markup;
    host.replaceChildren(sheet, root);
    const $ = (s) => root.querySelector(s);
    const field = $("#pang-day"),
      loading = $(".loading"),
      dialog = $(".ranking"),
      date = $(".days input");
    field.hidden = true;
    const key = "animal-pang-v1:" + api.nickname;
    let closed = false,
      server,
      run,
      engine,
      game,
      clock,
      stopTimer,
      pollTimer,
      polling = false;
    let locked = false,
      selected = -1,
      press = null,
      audio = null,
      enabled = false,
      armed = false;
    let saved = false,
      pending = false,
      sharing = false,
      failed = false,
      view = 0,
      revision = 0,
      loadId = 0;
    const lifetime = new AbortController();
    const valid = () => !closed && root.isConnected;
    const exit = () => {
      closed = true;
      clearInterval(stopTimer);
      clearTimeout(pollTimer);
      lifetime.abort();
      if (dialog.open) dialog.close();
      if (audio) audio.close().catch(() => {});
      host.replaceChildren();
      api.leave();
    };
    $(".return").onclick = $(".exit").onclick = exit;
    function read() {
      try {
        return JSON.parse(localStorage.getItem(key));
      } catch {
        return null;
      }
    }
    function persist() {
      try {
        localStorage.setItem(key, JSON.stringify(run));
      } catch {}
    }
    function request(action = "board", day = null, id = null, stats = null) {
      const signal = AbortSignal.timeout ? AbortSignal.timeout(11000) : lifetime.signal;
      return api.request(action, day, id, stats, signal);
    }
    function begin(seed, previous) {
      engine = window.AnimalPangCore.create(seed);
      game = engine.game;
      run = { id: crypto.randomUUID(), day: server.today, moves: [] };
      if (
        previous?.day === run.day &&
        typeof previous.id === "string" &&
        Array.isArray(previous.moves) &&
        previous.moves.length <= 21
      ) {
        try {
          for (const [a, b, stamp] of previous.moves) {
            if (
              !Number.isInteger(a) ||
              !Number.isInteger(b) ||
              typeof stamp !== "boolean" ||
              !engine.play(a, b, stamp)
            )
              throw Error("move");
          }
          run = previous;
        } catch {
          begin(seed, null);
          return;
        }
      }
      saved = false;
      failed = false;
      pending = false;
      sharing = false;
      persist();
      reset();
      renderSummary();
    }
    function needsNewDay() {
      if (formatDay() === clock) return false;
      if (!locked && loading.hidden) load();
      return true;
    }
    async function load() {
      const n = ++loadId;
      revision++;
      view++;
      clearTimeout(pollTimer);
      clearInterval(stopTimer);
      field.hidden = true;
      loading.hidden = false;
      $(".retry").hidden = true;
      if (dialog.open) dialog.close();
      $(".loading span").textContent = "오늘의 동물팡을 준비하고 있어요.";
      try {
        const data = await request();
        if (!valid() || n !== loadId) return;
        server = data;
        clock = formatDay();
        if (data.day !== data.today || data.seed !== Number(data.day.replaceAll("-", "")))
          throw Error("seed");
        begin(data.seed, read());
        field.hidden = false;
        loading.hidden = true;
        manual.hidden = true;
        $(".bottom").inert = false;
        if (run.moves.length) syncRun();
        else scheduleStatus();
        stopTimer = setInterval(() => {
          if (valid() && !locked && !document.hidden) needsNewDay();
        }, 15000);
      } catch (e) {
        if (!valid() || n !== loadId) return;
        $(".loading span").textContent =
          e.message === "account" ? "현재 구나님만 이용할 수 있어요." : "오늘의 판을 불러오지 못했어요.";
        $(".retry").hidden = false;
      }
    }
    $(".retry").onclick = load;
    function row(container, values, self = false) {
      const el = document.createElement("div");
      el.className = "score-row" + (self ? " self" : "");
      for (const v of values) {
        const cell = document.createElement("span");
        cell.textContent = v;
        el.append(cell);
      }
      container.append(el);
    }
    function drawRank(data) {
      date.max = data.today;
      date.min = data.first;
      date.value = data.day;
      $(".prev").disabled = data.day <= date.min;
      $(".next").disabled = data.day >= date.max;
      $(".scores").replaceChildren();
      $(".mine").replaceChildren();
      for (const entry of data.people) {
        row(
          $(".scores"),
          [
            entry.place ? place(entry) : "진행 중",
            entry.nickname,
            entry.tries + "회",
            entry.best ? number(entry.best) + "점" : "—",
          ],
          entry.nickname === api.nickname,
        );
      }
      for (const item of data.history)
        row($(".mine"), [
          item.attempt + "번째",
          item.score ? item.combo + "콤보" : "미완료",
          item.score ? number(item.score) + "점" : "—",
        ]);
      $(".rank-status").textContent = data.mine ? summary(data.mine) : "이날은 도전 기록이 없어요.";
      $(".ranking .share").hidden = data.day !== server.today || !data.mine?.best;
      renderSummary();
    }
    function renderSummary() {
      const mine = server.mine;
      $(".daily").textContent = failed ? "기록 저장 대기 중" : summary(mine);
      $(".standings").textContent = failed
        ? "저장하지 못했어요. 다시 저장을 눌러 주세요."
        : !saved
          ? "기록을 저장하고 있어요…"
          : summary(mine) + " · " + place(mine);
      $(".again").textContent = failed ? "다시 저장" : "한 판 더";
      $(".again").disabled = !saved && !failed;
      for (const b of root.querySelectorAll(".share")) {
        b.disabled = sharing || pending || failed || !["ready", "expired"].includes(server.status);
        b.textContent = sharing
          ? "요청 중"
          : !game.left && !saved
            ? "저장 대기"
            : copy[server.status] || "카톡 공유";
      }
    }
    function accept(data) {
      if (data.day !== server.today || data.today !== server.today) {
        if (!locked) load();
        return;
      }
      server = data;
      renderSummary();
      if (dialog.open && date.value === server.today) drawRank(data);
      scheduleStatus();
    }
    function scheduleStatus() {
      clearTimeout(pollTimer);
      if (!valid() || !waitStates.includes(server.status)) return;
      pollTimer = setTimeout(async () => {
        if (!valid()) return;
        if (pending || sharing || polling) {
          scheduleStatus();
          return;
        }
        const token = revision;
        polling = true;
        try {
          const data = await request();
          if (valid() && token === revision) accept(data);
        } catch {
          if (valid()) scheduleStatus();
        } finally {
          polling = false;
        }
      }, 3500);
    }
    async function records(d) {
      const n = ++view,
        token = revision;
      if (!dialog.open) dialog.showModal();
      date.value = d;
      $(".scores").replaceChildren();
      $(".mine").replaceChildren();
      $(".rank-status").textContent = "기록 확인 중…";
      $(".ranking .share").hidden = true;
      try {
        const data = await request("board", d);
        if (!valid() || n !== view || !dialog.open) return;
        if (data.today !== server.today) {
          load();
          return;
        }
        if (d === server.today) {
          if (token === revision && !pending && !sharing) accept(data);
          drawRank(server);
        } else drawRank(data);
      } catch {
        if (n === view && valid()) $(".rank-status").textContent = "기록을 가져오지 못했어요.";
      }
    }
    $(".ranks").onclick = $(".history").onclick = () => {
      if (!locked && !needsNewDay()) records(server.today);
    };
    $(".close").onclick = () => dialog.close();
    dialog.onclose = () => {
      view++;
    };
    date.onchange = () => {
      if (date.value && date.checkValidity()) records(date.value);
    };
    for (const [selector, direction] of [
      [".prev", -1],
      [".next", 1],
    ]) {
      $(selector).onclick = () => {
        date.stepUp(direction);
        records(date.value);
      };
    }
    async function share() {
      if (
        sharing ||
        pending ||
        failed ||
        needsNewDay() ||
        !["ready", "expired"].includes(server.status) ||
        !server.mine?.best
      )
        return;
      const token = ++revision,
        stats = { tries: server.mine.tries, best: server.mine.best };
      sharing = true;
      renderSummary();
      try {
        const data = await request("share", server.today, null, stats);
        if (!valid() || token !== revision) return;
        accept(data);
      } catch (e) {
        if (!valid() || token !== revision) return;
        if (e.message === "day") {
          load();
          return;
        }
        try {
          const data = await request();
          if (valid() && token === revision) accept(data);
        } catch {}
        if (valid() && token === revision && ["ready", "expired"].includes(server.status)) {
          $(dialog.open ? ".rank-status" : ".msg").textContent =
            e.message === "stale"
              ? "기록이 바뀌었어요. 다시 확인해 주세요."
              : "연결 확인 후 다시 눌러 주세요.";
        }
      } finally {
        if (valid()) {
          sharing = false;
          renderSummary();
        }
      }
    }
    for (const btn of root.querySelectorAll(".share")) btn.onclick = share;
    async function syncRun() {
      const done = game.left === 0,
        token = ++revision;
      const stats = done
        ? {
            moves: 20,
            score: game.score,
            combo: game.combo,
            fevers: game.bursts,
            cleared: game.cleared,
            gold: 6 * game.stage + (game.gold.length ? 6 - game.gold.length : 0),
          }
        : null;
      pending = true;
      failed = false;
      renderSummary();
      try {
        const data = await request(done ? "finish" : "start", server.today, run.id, stats);
        if (!valid() || token !== revision) return;
        saved = done;
        pending = false;
        accept(data);
      } catch (e) {
        if (!valid() || token !== revision) return;
        pending = false;
        failed = true;
        renderSummary();
        if (e.message === "day" && !locked) load();
      }
    }
    function recordMove(i, j, stamp) {
      run.moves.push([i, j, stamp]);
      persist();
      if (run.moves.length === 1 || !game.left || failed) syncRun();
    }
    document.addEventListener(
      "visibilitychange",
      () => {
        if (!document.hidden && valid() && loading.hidden && !locked && !needsNewDay() && failed) syncRun();
      },
      { signal: lifetime.signal },
    );
    window.addEventListener(
      "online",
      () => {
        if (valid() && failed && !pending && loading.hidden) syncRun();
      },
      { signal: lifetime.signal },
    );
    const { W, H, ids, x, y, skill, type, FILL, exchange, adjacent } = window.AnimalPangCore.create(20000101);
    const hint = () => engine.hint(),
      play = (...args) => engine.play(...args),
      num = number;
    const board = $(".board"),
      msg = $(".msg"),
      fx = $(".fx"),
      cover = $(".cover"),
      arena = $(".arena"),
      manual = $(".manual"),
      punch = $(".punch");
    const names = ["고양이", "토끼", "개구리", "코끼리", "병아리", "판다"];
    const art = (t) => '<i class="pet p' + t + '" aria-hidden="true"></i>';
    $(".result-art").innerHTML = art(0) + art(5) + art(1);

    const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delay = (ms) => new Promise((r) => setTimeout(r, reduced() ? 0 : ms));
    function animate(el, keys, time, options = {}) {
      if (!el.animate || reduced()) return;
      return el.animate(keys, { duration: time, easing: "ease-out", ...options });
    }
    function unlockSound() {
      if (!enabled) return;
      try {
        audio ??= new (window.AudioContext || window.webkitAudioContext)();
        if (audio.state === "suspended") audio.resume().catch(() => {});
      } catch {
        enabled = false;
      }
    }
    function ping(freq, after = 0, length = 0.16) {
      if (!enabled || !audio || closed) return;
      const a = audio.currentTime + after,
        o = audio.createOscillator(),
        g = audio.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(freq * 0.75, a);
      o.frequency.exponentialRampToValueAtTime(freq, a + 0.035);
      g.gain.setValueAtTime(0.0001, a);
      g.gain.exponentialRampToValueAtTime(0.085, a + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, a + length);
      o.connect(g);
      g.connect(audio.destination);
      o.start(a);
      o.stop(a + length + 0.01);
    }

    const help = "밀어서 같은 동물 3마리!";
    const tip = $(".power-tip");
    const reactionSheet = new Image();
    reactionSheet.onload = async () => {
      // Warm the sprite before the first match without holding up a round on slow networks.
      if (reactionSheet.decode) await reactionSheet.decode().catch(() => {});
      if (!valid()) return;
      field.style.setProperty("--reaction-sheet", "url(" + JSON.stringify(reactionSheet.src) + ")");
      field.classList.add("with-reactions");
    };
    reactionSheet.src = api.assetUrl("animal-pang/reactions.webp");
    function describe(k) {
      tip.hidden = !k;
      tip.innerHTML = k ? badge(k) + "<span>" + skillHint(k) + "</span>" : "";
    }
    const tiles = ids.map((i) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "tile ";
      el.dataset.at = i;
      el.innerHTML = '<span class="ball"></span>';
      board.append(el);
      return el;
    });
    const balls = tiles.map((el) => el.firstChild);
    function paint(b, gold = game.gold) {
      b.forEach((v, i) => {
        const el = tiles[i],
          k = skill(v),
          marked = gold.includes(i);
        if (el.dataset.ball === String(v) && el.classList.contains("gold") === marked) return;
        el.dataset.ball = v;
        el.classList.toggle("power", k !== 0);
        if (k) el.style.setProperty("--aura", skills[k].glow);
        else el.style.removeProperty("--aura");
        el.classList.toggle("gold", marked);
        el.setAttribute(
          "aria-label",
          y(i) +
            1 +
            "행 " +
            (x(i) + 1) +
            "열 " +
            (marked ? "황금칸 " : "") +
            names[type(v)] +
            " " +
            (k ? skills[k].name + " " + skillHint(k) : ""),
        );
        balls[i].innerHTML = art(type(v)) + badge(k);
      });
    }
    function choose(i = -1) {
      selected = i;
      const k = i < 0 ? 0 : skill(game.b[i]);
      describe(k);
      tiles.forEach((el, j) => {
        el.setAttribute("aria-pressed", String(i === j));
        el.classList.remove("suggest");
        const aim =
          k === 1
            ? y(j) === y(i)
            : k === 2
              ? x(j) === x(i)
              : k === 3
                ? Math.max(Math.abs(y(j) - y(i)), Math.abs(x(j) - x(i))) <= 1
                : k === 4 && adjacent(i, j);
        el.classList.toggle("aim", aim && j !== i);
        if (aim) el.style.setProperty("--range", skills[k].glow);
      });
    }
    function arm(v) {
      armed = v;
      punch.setAttribute("aria-pressed", String(v));
      $(".punch b").textContent = v ? "취소" : game.used ? "사용 완료" : "냥펀치";
      board.classList.toggle("punching", v);
    }
    function metrics(
      left = game.left,
      score = game.score,
      combo = game.combo,
      gold = game.gold,
      heat = game.heat,
      fever = game.fever,
      stage = game.stage,
    ) {
      $("#pd-left").textContent = left;
      $("#pd-score").textContent = num(score);
      $("#pd-combo").textContent = combo;
      $(".stage").textContent = "황금칸 " + Math.min(3, stage + 1) + "단계";
      $(".goal b").textContent = gold.length ? 6 - gold.length + " / 6" : "완료!";
      arena.classList.toggle("hot", fever > 0);
      $(".fever span").textContent = fever ? "피버 ×2 · " + fever + "회" : "피버";
      const pct = fever ? fever / 3 : heat / FILL;
      $(".gauge i").style.width = pct * 100 + "%";
      $(".gauge").setAttribute("aria-label", fever ? "피버 남은 횟수" : "피버 충전");
      $(".gauge").setAttribute("aria-valuemax", fever ? 3 : FILL);
      $(".gauge").setAttribute("aria-valuenow", fever || heat);
    }
    function result() {
      const done = game.left === 0;
      cover.hidden = !done;
      board.inert = done;
      $("#pd-hint").disabled = done;
      punch.disabled = game.used || done;
      $(".guide").disabled = done;
      arm(false);
      if (!done) return;
      $(".finish h3").textContent = "경기 종료!";
      $(".finish strong").textContent = num(game.score) + "점";
      $(".finish p").textContent =
        "최대 " +
        game.combo +
        "콤보 · 피버 " +
        game.bursts +
        "회 · 황금칸 " +
        (game.stage * 6 + (game.gold.length ? 6 - game.gold.length : 0)) +
        "개";
      msg.textContent = "오늘도 수고했어요!";
      renderSummary();
    }
    function reset() {
      press = null;
      choose();
      paint(game.b);
      metrics();
      msg.textContent = help;
      result();
    }
    // Positions are board coordinates, so the effects stay aligned after a viewport resize.
    const popWindow = 296;
    function effectAt(index, cls, frames, duration, wait = 0, tint = "white") {
      const p = document.createElement("i");
      p.className = "hit-fx " + cls;
      p.style.left = ((x(index) + 0.5) * 100) / W + "%";
      p.style.top = ((y(index) + 0.5) * 100) / H + "%";
      p.style.color = tint;
      fx.append(p);
      const a = animate(p, frames, duration, { delay: wait, fill: "both" });
      if (a) a.onfinish = a.oncancel = () => p.remove();
      else p.remove();
    }
    function powerFx(i, k) {
      const glow = skills[k].glow;
      if (k < 3) {
        const dir = k === 1 ? "X" : "Y";
        effectAt(
          i,
          k === 1 ? "beam across" : "beam down",
          [
            { transform: "scale" + dir + "(.015)", opacity: 0 },
            { transform: "scale" + dir + "(.08)", opacity: 1, offset: 0.13 },
            { transform: "scale" + dir + "(1)", opacity: 1, offset: 0.52 },
            { transform: "scale" + dir + "(1)", opacity: 0 },
          ],
          335,
          120,
          glow,
        );
      } else {
        effectAt(
          i,
          k === 3 ? "nova" : "nova prism",
          [
            { transform: "scale(.12)", opacity: 0 },
            { transform: "scale(.4)", opacity: 1, offset: 0.23 },
            { transform: "scale(" + (k === 3 ? 1 : 2.8) + ")", opacity: 0 },
          ],
          405,
          115,
          glow,
        );
      }
    }
    function burst(step) {
      // Switch atlas before the flash. Keep the expression visible even at low frame rates.
      for (const i of step.hit) tiles[i].classList.add("reacting");
      if (reduced()) return;
      const size = board.clientWidth / W;
      const large = step.n >= 3 || step.hit.length >= 7;
      const count = step.hit.length > 16 ? 2 : 4;
      let detonations = 0;
      for (const i of step.hit) {
        const v = Number(tiles[i].dataset.ball),
          k = skill(v);
        const tint =
          step.hot || step.coins.includes(i)
            ? "#ffda52"
            : ["#ff9d53", "#ff8ebf", "#b2ef41", "#75d4ff", "#ffda52", "#fff7e4"][type(v)];
        if (k) {
          powerFx(i, k);
          detonations++;
        }
        const turn = (i % 2 ? 1 : -1) * 7;
        animate(
          balls[i],
          [
            { transform: "scale(1)" },
            { transform: "scale(1.12,.91)", offset: 0.17 },
            { transform: "scale(1.2) rotate(" + turn + "deg)", offset: 0.44 },
            { transform: "scale(1.18) rotate(" + turn + "deg)", filter: "brightness(1)", offset: 0.69 },
            { transform: "scale(1.26)", filter: "brightness(1.4)", opacity: 1, offset: 0.79 },
            { transform: "scale(.1)", opacity: 0 },
          ],
          popWindow,
          { fill: "forwards" },
        );
        effectAt(
          i,
          "ripple",
          [
            { transform: "scale(.45)", opacity: 0 },
            { transform: "scale(1)", opacity: 1, offset: 0.29 },
            { transform: "scale(1.62)", opacity: 0 },
          ],
          246,
          169,
          tint,
        );
        for (let j = 0; j < count; j++) {
          const a = (Math.PI * 2 * j) / count + i * 2.37,
            dist = size * (0.65 + ((i + j) % 4) * 0.14);
          const tx = Math.round(Math.cos(a) * dist),
            ty = Math.round(Math.sin(a) * dist);
          effectAt(
            i,
            j % 2 ? "shard" : "glint",
            [
              { transform: "scale(0)", opacity: 0 },
              {
                transform: "translate(" + tx * 0.56 + "px," + ty * 0.56 + "px) scale(1.05) rotate(40deg)",
                opacity: 1,
                offset: 0.35,
              },
              {
                transform: "translate(" + tx + "px," + (ty + 5) + "px) scale(.25) rotate(125deg)",
                opacity: 0,
              },
            ],
            290 + j * 17,
            188,
            j % 2 ? tint : "#fffbea",
          );
        }
      }
      if (large || detonations) {
        animate(
          $(".court"),
          [
            { transform: "translateY(0)" },
            { transform: "translateY(2px)" },
            { transform: "translateY(-2px)" },
            { transform: "translateY(0)" },
          ],
          138,
          { delay: 206 },
        );
        ping(detonations ? 224 : 288, 0.18, 0.2);
      }
      const f = document.createElement("span");
      f.className = "flash" + (step.hot ? " boosted" : "");
      f.textContent =
        (step.n > 1 ? step.n + "콤보  " : step.shots.length ? "네모팡! " : step.hot ? "×2 " : "") +
        "+" +
        num(step.gain);
      // Offset the score so it does not cover the reactions.
      const center = ((step.hit.reduce((a, i) => a + y(i) + 0.5, 0) / step.hit.length) * 100) / H;
      f.style.top = (center < 27 ? center + 18 : center - 6) + "%";
      fx.append(f);
      animate(
        f,
        [
          { transform: "translate(-50%,0) scale(.45)", opacity: 0 },
          { transform: "translate(-50%,-60%) rotate(-5deg) scale(1.08)", offset: 0.25, opacity: 1 },
          { transform: "translate(-50%,-90%) rotate(-4deg)", offset: 0.72, opacity: 1 },
          { transform: "translate(-50%,-140%)", opacity: 0 },
        ],
        388,
        { delay: 176, fill: "both" },
      );
      setTimeout(() => f.remove(), 570);
    }
    async function cheer(t, label) {
      if (reduced()) return;
      const effect = document.createElement("div");
      effect.className = "splash";
      effect.setAttribute("aria-hidden", "true");
      effect.classList.add("celebrating");
      effect.innerHTML = art(t) + "<b>" + label + "</b>";
      fx.append(effect);
      animate(
        effect,
        [
          { transform: "translate(-50%,-50%) scale(.18) rotate(-14deg)" },
          { transform: "translate(-50%,-50%) scale(1.1) rotate(4deg)", offset: 0.25 },
          { transform: "translate(-50%,-50%) scale(1)", offset: 0.77 },
          { transform: "translate(-50%,-70%) scale(1.15)", opacity: 0 },
        ],
        750,
      );
      [523, 784, 1047].forEach((v, n) => ping(v, n * 0.07, 0.23));
      await delay(750);
      effect.remove();
    }
    function sendStars(step) {
      const first = step.hit[0],
        w = board.clientWidth / W;
      for (const i of step.shots) {
        const p = document.createElement("span");
        p.className = "spark";
        p.innerHTML =
          '<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path fill="#ffce41" stroke="#fffce0" stroke-width="2" stroke-linejoin="round" d="M16 2L20 11L30 12L23 19L25 29L16 24L7 29L9 19L2 12L12 11Z"/></svg>';
        p.style.cssText =
          "top:" +
          ((y(first) + 0.5) * 100) / H +
          "%;left:" +
          ((x(first) + 0.5) * 100) / W +
          "%;font-size:7cqw;filter:drop-shadow(0 0 5px #ff8f16)";
        fx.append(p);
        const dx = (x(i) - x(first)) * w,
          dy = (y(i) - y(first)) * w;
        animate(
          p,
          [
            { transform: "translate(-50%,-50%) scale(.3)" },
            { transform: "translate(" + dx / 2 + "px," + (dy / 2 - w) + "px) rotate(120deg)", offset: 0.52 },
            {
              transform:
                "translate(calc(-50% + " + dx + "px),calc(-50% + " + dy + "px)) rotate(240deg) scale(1.3)",
            },
          ],
          288,
        );
        setTimeout(() => p.remove(), 290);
      }
    }
    async function swap(i, j, stamp = false) {
      if (
        locked ||
        !game.left ||
        !manual.hidden ||
        !valid() ||
        needsNewDay() ||
        (!stamp && !adjacent(i, j)) ||
        (stamp && game.used)
      )
        return;
      locked = true;
      press = null;
      choose();
      arm(false);
      unlockSound();
      balls.forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
      const before = game.b,
        old = game.combo,
        marks = game.gold,
        heat = game.heat,
        fever = game.fever,
        stage = game.stage;
      let total = game.score;
      try {
        const turn = play(i, j, stamp);
        if (turn) recordMove(i, j, stamp);
        if (stamp) {
          punch.disabled = true;
          arm(false);
          const paw = document.createElement("div");
          paw.className = "spark";
          paw.style.cssText =
            "left:" +
            ((x(i) + 0.5) * 100) / W +
            "%;top:" +
            ((y(i) + 0.5) * 100) / H +
            "%;width:32%;fill:#f3612a;filter:drop-shadow(0 3px 3px #401d0f88)";
          paw.append($(".punch svg").cloneNode(true));
          fx.append(paw);
          animate(
            paw,
            [
              { transform: "translate(-50%,-50%) scale(2) rotate(-20deg)", opacity: 0.3 },
              { transform: "translate(-50%,-50%) scale(.88) rotate(12deg)", offset: 0.75 },
              { transform: "translate(-50%,-50%)" },
            ],
            222,
          );
          ping(175);
          await delay(228);
          paw.remove();
        } else {
          for (const [a, b] of [
            [i, j],
            [j, i],
          ]) {
            const t = "translate(" + (x(b) - x(a)) * 100 + "%," + (y(b) - y(a)) * 100 + "%)";
            tiles[a].style.zIndex = "4";
            animate(balls[a], [{ transform: "translate(0,0)" }, { transform: t }], 135, {
              easing: "ease-in-out",
              iterations: turn ? 1 : 2,
              direction: "alternate",
              fill: "forwards",
            });
          }
          await delay(turn ? 137 : 275);
          for (const a of [i, j]) {
            tiles[a].style.zIndex = "";
            balls[a].getAnimations().forEach((v) => v.cancel());
          }
          if (!turn) {
            msg.textContent = "다시 해봐요. 횟수는 그대로!";
            ping(195);
            return;
          }
          paint(exchange(before, i, j), marks);
        }
        metrics(game.left, total, old, marks, heat, fever, stage);
        let special = 0,
          complete = false,
          squares = false;
        for (const step of turn.steps) {
          special = Math.max(special, ...step.special);
          if (step.shots.length) {
            squares = true;
            if (!reduced()) {
              sendStars(step);
              ping(920);
              await delay(288);
            }
          }
          if (step.coins.length) {
            animate($(".goal"), [{ transform: "scale(1.12)" }, { transform: "scale(1)" }], 255);
          }
          if (step.finish) complete = true;
          const pitch = 370 * 1.12246 ** Math.min(10, step.n);
          ping(pitch);
          ping(pitch * 1.5, 0.055);
          if (step.n > 1) ping(pitch * 2, 0.11);
          burst(step);
          total += step.gain;
          metrics(game.left, total, Math.max(old, step.n), step.gold, step.heat, fever, stage);
          animate($("#pd-score"), [{ transform: "scale(1.15)" }, { transform: "scale(1)" }], 210);
          await delay(popWindow);
          for (const index of step.hit) tiles[index].classList.remove("reacting");
          balls.forEach((el) => el.getAnimations().forEach((v) => v.cancel()));
          paint(step.next, step.gold);
          const duration = 165 + Math.max(...step.drop) * 17;
          step.drop.forEach((d, n) => {
            if (!d) return;
            animate(
              balls[n],
              [
                { transform: "translateY(" + -100 * d + "%)" },
                { transform: "translateY(6%) scale(1.05,.94)", offset: 0.82 },
                { transform: "translateY(0)" },
              ],
              duration,
              { easing: "cubic-bezier(.42,0,.6,1)" },
            );
          });
          await delay(duration + 12);
          if (step.special.length) {
            for (const el of board.querySelectorAll(".badge")) {
              const parent = el.closest(".tile");
              if (!step.special.includes(skill(Number(parent.dataset.ball)))) continue;
              animate(
                el,
                [
                  { transform: "scale(.42)" },
                  { transform: "scale(1.35)", offset: 0.55 },
                  { transform: "scale(1)" },
                ],
                255,
              );
            }
          }
        }
        metrics();
        const cnt = turn.steps.length;
        if (complete) await cheer(4, game.stage + "단계 +" + num(turn.won));
        if (turn.start && !complete) await cheer(0, "피버! 점수 2배");
        else if (cnt >= 4 && !complete) await cheer(2, cnt + "콤보 대성공!");
        msg.textContent = turn.shuffled
          ? "동물을 다시 섞었어요!"
          : game.fever
            ? "다음 " + game.fever + "번은 점수 2배!"
            : complete
              ? game.stage === 3
                ? "세 단계 모두 성공!"
                : "황금칸 " + (game.stage + 1) + "단계 시작!"
              : special && game.b.some((v) => skill(v) === special)
                ? skills[special].name + " 탄생! 눌러 보세요"
                : cnt > 1
                  ? cnt + "콤보! +" + num(turn.steps.reduce((sum, w) => sum + w.gain, 0)) + "점"
                  : squares
                    ? "네모팡! 두 칸 추가!"
                    : game.gold.length
                      ? "황금칸 위에서 터뜨려요!"
                      : help;
        if (!game.left) {
          await delay(330);
          [523, 659, 784, 1047].forEach((v, n) => ping(v, n * 0.095, 0.28));
          animate(
            $(".finish"),
            [
              { transform: "scale(.6) rotate(-9deg)" },
              { transform: "scale(1.05)", offset: 0.72 },
              { transform: "scale(1) rotate(-1deg)" },
            ],
            360,
          );
        }
      } finally {
        paint(game.b);
        metrics();
        result();
        locked = false;
        if (valid() && !game.left) $(".again").focus({ preventScroll: true });
      }
    }
    function tap(i) {
      if (locked || !game.left || !manual.hidden) return;
      if (armed) return swap(i, i, true);
      if (selected >= 0 && adjacent(selected, i)) return swap(selected, i);
      choose(selected === i ? -1 : i);
      msg.textContent =
        selected === -1
          ? help
          : skill(game.b[i])
            ? skill(game.b[i]) === 4
              ? "옆 동물을 골라요"
              : "같은 동물과 맞춰요"
            : "옆이나 위아래를 눌러요";
    }

    const target = (e) => e.target.closest(".tile");
    board.addEventListener("pointerdown", (e) => {
      const t = target(e);
      if (!t || locked || !game.left || !e.isPrimary || e.button !== 0) return;
      press = { i: +t.dataset.at, x: e.clientX, y: e.clientY, id: e.pointerId };
      t.setPointerCapture?.(e.pointerId);
      unlockSound();
    });
    board.addEventListener("pointercancel", () => (press = null));
    board.addEventListener("pointerup", (e) => {
      if (!press || press.id !== e.pointerId) return;
      const { i, x: a, y: b } = press;
      press = null;
      if (armed) return tap(i);
      const dx = e.clientX - a,
        dy = e.clientY - b;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < board.clientWidth / 24) return tap(i);
      const j = i + (Math.abs(dx) > Math.abs(dy) ? Math.sign(dx) : W * Math.sign(dy));
      if (adjacent(i, j)) swap(i, j);
    });
    board.addEventListener("click", (e) => {
      if (!e.detail && target(e)) tap(+target(e).dataset.at);
    });
    board.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        arm(false);
        choose();
        msg.textContent = help;
        return;
      }
      const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -W, ArrowDown: W }[e.key];
      if (!d || !target(e)) return;
      e.preventDefault();
      const i = +target(e).dataset.at;
      if (!locked && adjacent(i, i + d)) {
        if (selected === i) swap(i, i + d);
        else tiles[i + d].focus({ preventScroll: true });
      }
    });
    $("#pd-hint").onclick = () => {
      if (locked || !game.left) return;
      arm(false);
      choose();
      const move = hint(game.b);
      if (!move) return;
      for (const i of move) {
        tiles[i].classList.add("suggest");
        const other = move.find((v) => v !== i);
        animate(
          balls[i],
          [
            { transform: "translate(0,0)" },
            { transform: "translate(" + (x(other) - x(i)) * 16 + "%," + (y(other) - y(i)) * 16 + "%)" },
            { transform: "translate(0,0)" },
          ],
          480,
          { iterations: 3 },
        );
      }
      msg.textContent = "흰 테두리 둘을 바꿔요!";
    };
    $("#pd-sound").onclick = () => {
      enabled = !enabled;
      unlockSound();
      $("#pd-sound").setAttribute("aria-pressed", String(enabled));
      $("#pd-wave").setAttribute(
        "d",
        enabled ? "M16 8Q20 12 16 16M19 5Q26 12 19 19" : "M17 10L22 15M17 15L22 10",
      );
      ping(660);
    };
    $(".again").onclick = () => {
      if (locked || game.left) return;
      if (needsNewDay() || pending || sharing) return;
      if (failed) {
        syncRun();
        return;
      }
      if (saved) begin(server.seed, null);
    };
    punch.onclick = () => {
      if (locked || !game.left || game.used || !manual.hidden) return;
      choose();
      arm(!armed);
      msg.textContent = armed ? "터뜨릴 곳을 눌러요!" : help;
    };
    function showHelp(on) {
      if (locked || !game.left) return;
      choose();
      arm(false);
      press = null;
      manual.hidden = !on;
      board.inert = on;
      $(".bottom").inert = on;
      if (on) $(".got").focus({ preventScroll: true });
      else {
        $(".guide").focus({ preventScroll: true });
        msg.textContent = help;
      }
    }
    $(".guide").onclick = () => showHelp(true);
    $(".got").onclick = () => showHelp(false);
    manual.onclick = (e) => {
      if (e.target === manual) showHelp(false);
    };
    manual.onkeydown = (e) => {
      if (e.key === "Escape") showHelp(false);
    };

    load();
  }
  return { enter };
})();
