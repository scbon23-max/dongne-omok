window.FoodHunt = (function () {
  "use strict";
  const { columns, cellCount, names, sticker, validLayout, practiceBoard, dailyBoard, sameRun, requestSlot } =
    window.FoodHuntCore;

  function makeArt(assetUrl) {
    const urls = new Map();
    return function art(food) {
      const { path, transform } = sticker(food);
      if (!urls.has(path)) urls.set(path, new URL(assetUrl(path), document.baseURI).href);
      const icon = document.createElement("i");
      icon.className = "art f" + food;
      icon.setAttribute("aria-hidden", "true");
      const fallback = document.createElement("span");
      fallback.textContent = ["🍙", "🍗", "🍰"][food] || "🍽️";
      const image = document.createElement("img");
      image.alt = "";
      image.decoding = "async";
      image.draggable = false;
      image.onload = () => {
        if (image.naturalWidth > 0) icon.classList.add("ready");
      };
      image.onerror = () => icon.classList.remove("ready");
      icon.append(fallback, image);
      if (transform) {
        image.className = "sheet";
        image.style.transform = transform;
      }
      image.src = urls.get(path);
      return icon;
    };
  }

  // One popup, one request slot. Never paint a late reply into another panel.
  function dialogs($) {
    const popup = $("popup"),
      slot = requestSlot();
    let poll;
    function cancel() {
      slot.cancel();
      clearTimeout(poll);
    }
    function close() {
      cancel();
      if (popup.open) popup.close();
    }
    function show(id, title) {
      cancel();
      if (id === "finish" || !popup.open) $("panel-back").hidden = true;
      else if (active("finish")) $("panel-back").hidden = false;
      for (const panel of ["book", "records", "help", "finish", "trial-panel"]) $(panel).hidden = panel !== id;
      $("title").textContent = title;
      if (!popup.open) popup.showModal();
      popup.scrollTop = 0;
      $("title").focus({ preventScroll: true });
    }
    function active(id) {
      return popup.open && !$(id).hidden;
    }
    popup.addEventListener("close", () => {
      if (!popup.open) cancel();
    });
    $("close").onclick = close;
    $("rules").onclick = () => show("help", "간식 찾는 법");
    return {
      show,
      close,
      active,
      run: slot.run,
      poll(fn) {
        clearTimeout(poll);
        poll = setTimeout(fn, 4000);
      }
    };
  }

  function setupShare({ $, api, panel, current }) {
    const button = $("club-share");
    const dispatch = requestSlot();
    let status, sending;
    const states = {
      ready: ["운동회 톡방에 공유", "동운이가 메인방에만 보내요 · 하루 한 번"],
      queued: ["전송 대기 중", "접수됐어요. 이제 창을 닫아도 돼요."],
      claimed: ["전송 확인 중", "동운이가 보내고 있어요. 창을 닫아도 돼요."],
      sent: ["✓ 운동회 톡방에 공유 완료", ""],
      expired: ["다시 공유 요청", "동운이가 요청을 받지 못했어요."],
      unknown: ["전송 여부 확인 필요", "중복 방지를 위해 다시 보내지 않아요. 톡방을 확인해 주세요."]
    };
    async function check(send = false) {
      const board = current();
      if (!board?.done || !panel.active("finish") || (send && button.disabled)) return;
      button.disabled = true;
      if (send || !["queued", "claimed"].includes(status))
        button.textContent = send ? "공유 요청 중…" : "확인 중…";
      // Once deliberately requested, delivery must not depend on keeping the modal open.
      // Reopening it during a send waits for that write before checking the receipt.
      if (send && !sending) {
        sending = dispatch
          .run(9000, (signal) => api.share(board.day, true, signal))
          .finally(() => {
            sending = null;
          });
      }
      const {
        result: info,
        error,
        cancelled
      } = await panel.run(10000, async (signal) => {
        const pending = sending;
        if (pending) {
          const receipt = await pending;
          if (signal.aborted) return;
          if (send) {
            if (receipt.error) throw receipt.error;
            return receipt.result;
          }
        }
        return api.share(board.day, false, signal);
      });
      if (cancelled || !panel.active("finish") || !current()?.done || board.day !== current().day) return;
      const state = states[info?.status];
      if (
        !Array.isArray(state) ||
        !Number.isInteger(info.place) ||
        info.place < 1 ||
        info.tries !== board.opened.length
      ) {
        status = null;
        if (!$("my-place").dataset.loaded) $("my-place").textContent = "—";
        const reason = {
          day: "오늘 완주한 기록만 공유할 수 있어요.",
          account: "다시 로그인해 주세요.",
          incomplete: "공식 판을 완주해 주세요.",
          nickname: "공유할 수 없는 닉네임이에요."
        }[error?.message];
        button.disabled = !!reason;
        button.textContent = reason ? "공유 불가" : "공유 상태 다시 확인";
        $("feedback").textContent = reason || "연결을 확인해 주세요. 상태 확인만으로는 메시지를 보내지 않아요.";
        return;
      }
      status = info.status;
      $("my-place").dataset.loaded = "true";
      $("my-place").textContent = (info.tied ? "공동 " : "") + info.place + "위";
      $("preview").hidden = false;
      $("share").textContent =
        "🍪 오늘의 간식 찾기\n" +
        board.nickname +
        "님 · " +
        info.tries +
        "번 만에 완주 · 현재 " +
        (info.tied ? "공동 " : "") +
        info.place +
        "위";
      button.textContent = state[0];
      $("feedback").textContent = state[1];
      button.disabled = !["ready", "expired"].includes(info.status);
      if (status === "queued" || status === "claimed") panel.poll(() => check());
    }
    // Automatic previews and status retries are always read-only.
    button.onclick = () => check(status === "ready" || status === "expired");
    return () => {
      status = null;
      check();
    };
  }

  function setupBook({ $, api, panel, current, art }) {
    let selectedFilter;
    const filters = ["all", "owned", "missing"];
    const list = $("book-grid");
    function detail(id, item, card) {
      const offset = list.scrollTop;
      $("book-index").hidden = true;
      $("book-detail").hidden = false;
      $("book-icon").replaceChildren(art(id));
      $("book-name").textContent = names[id];
      $("book-times").textContent = item.total + "회 발견";
      $("book-first").textContent = item.first_day;
      $("book-last").textContent = item.last_day;
      $("book-best").textContent = item.best + "번째 선택";
      $("book-return").onclick = () => {
        $("book-detail").hidden = true;
        $("book-index").hidden = false;
        list.scrollTop = offset;
        card.focus({ preventScroll: true });
      };
      $("book-return").focus({ preventScroll: true });
    }
    function filter(mode) {
      selectedFilter = mode;
      for (const id of filters) $("book-" + id).setAttribute("aria-pressed", String(id === mode));
      const cards = [...list.children];
      cards.sort(
        (a, b) => (mode === "owned" ? b.dataset.count - a.dataset.count : 0) || a.dataset.id - b.dataset.id
      );
      let shown = 0;
      for (const card of cards) {
        const locked = card.classList.contains("locked");
        card.hidden = mode === "owned" ? locked : mode === "missing" ? !locked : false;
        if (!card.hidden) shown++;
      }
      list.replaceChildren(...cards);
      list.scrollTop = 0;
      $("book-state").textContent = shown
        ? ""
        : mode === "missing"
          ? "모든 간식을 찾았어요!"
          : "공식 판에서 간식을 찾으면 여기에 모여요.";
    }
    function renderBook(collection) {
      const owned = collection.size;
      const total = [...collection.values()].reduce((sum, x) => sum + x.total, 0);
      $("book-count").textContent = owned + " / " + names.length + "종";
      $("book-total").textContent = "누적 " + total + "개";
      $("book-meter").max = names.length;
      $("book-meter").value = owned;
      const cards = document.createDocumentFragment();
      for (const id of names.keys()) {
        const item = collection.get(id);
        const card = document.createElement(item ? "button" : "div");
        card.className = "sticker" + (item ? "" : " locked");
        const name = document.createElement("strong"),
          count = document.createElement("span");
        name.textContent = item ? names[id] : "미발견";
        count.textContent = item ? item.total + "회" : "#" + String(id + 1).padStart(2, "0");
        card.append(art(id), name, count);
        card.dataset.id = id;
        card.dataset.count = item?.total || 0;
        if (item) card.onclick = () => detail(id, item, card);
        cards.appendChild(card);
      }
      list.replaceChildren(cards);
      filter("all");
    }
    for (const mode of filters)
      $("book-" + mode).onclick = () => {
        if (selectedFilter !== mode) filter(mode);
      };
    async function openBook() {
      if (!current()) return;
      $("book-return").onclick = null;
      list.replaceChildren();
      $("book-detail").hidden = $("book-index").hidden = $("book-retry").hidden = true;
      $("book-state").textContent = "도감을 여는 중…";
      panel.show("book", "내 간식 도감");
      const { result, error, cancelled } = await panel.run(8000, (signal) => api.collection(signal));
      if (cancelled || !panel.active("book")) return;
      if (!Array.isArray(result?.items)) {
        $("book-state").textContent =
          error?.message === "account" ? "다시 로그인해 주세요." : "도감을 불러오지 못했어요.";
        $("book-retry").hidden = false;
        return;
      }
      $("book-index").hidden = false;
      renderBook(new Map(result.items.filter((it) => names[it.id]).map((it) => [it.id, it])));
    }
    $("open-book").onclick = $("result-book").onclick = $("book-retry").onclick = openBook;
  }

  function setupRecords({ $, api, panel, current }) {
    let selectedDay, previousDay, nextDay;
    function showRanking(ranking) {
      $("ranking").hidden = !ranking;
      $("personal").hidden = ranking;
      $("rank-tab").setAttribute("aria-pressed", String(ranking));
      $("personal-tab").setAttribute("aria-pressed", String(!ranking));
      $("popup").scrollTop = 0;
    }
    $("rank-tab").onclick = () => showRanking(true);
    $("personal-tab").onclick = () => showRanking(false);
    function renderPlayers(board) {
      const { day, today, people } = board;
      const field = $("rank-day");
      selectedDay = day;
      field.min = board.first;
      field.max = today;
      field.value = day;
      previousDay = board.previous;
      nextDay = board.next || (day < today ? today : null);
      $("prev-day").disabled = !previousDay;
      $("next-day").disabled = !nextDay;
      const completed = people.filter((p) => p.place != null).length;
      $("rank-info").textContent = people.length
        ? "참여 " + people.length + "명 · 완주 " + completed + "명"
        : "참여 기록이 없어요.";
      const list = $("players");
      const ties = new Set(people.filter((p, i) => i && p.place === people[i - 1].place).map((p) => p.place));
      list.replaceChildren();
      for (const p of people) {
        const row = document.createElement("div"),
          name = document.createElement("strong");
        const place = document.createElement("span"),
          score = document.createElement("b");
        const finished = p.place != null;
        const mine = p.nickname === current()?.nickname;
        row.className = "rank-line" + (mine ? " mine" : "") + (p.place === 1 ? " top" : "");
        place.textContent = finished
          ? (ties.has(p.place) ? "공동 " : "") + p.place + "위"
          : day === today
            ? "진행 중"
            : "미완주";
        name.textContent = p.nickname + (mine ? " (나)" : "");
        score.textContent = (finished ? "" : p.found + "/3 · ") + p.tries + "회";
        row.append(place, name, score);
        list.appendChild(row);
      }
    }
    async function loadRank(day) {
      selectedDay = day;
      if (day) $("rank-day").value = day;
      $("players").replaceChildren();
      $("rank-info").textContent = "순위를 불러오는 중…";
      $("prev-day").disabled = $("next-day").disabled = true;
      const { result, error, cancelled } = await panel.run(8000, (signal) => api.standings(day, signal));
      if (cancelled || !panel.active("records")) return;
      if (Array.isArray(result?.people)) renderPlayers(result);
      else
        $("rank-info").textContent =
          error?.message === "account" ? "다시 로그인해 주세요." : "순위를 불러오지 못했어요.";
    }
    $("prev-day").onclick = () => previousDay && loadRank(previousDay);
    $("next-day").onclick = () => nextDay && loadRank(nextDay);
    $("rank-today").onclick = () => loadRank(null);
    $("rank-refresh").onclick = () => loadRank(selectedDay);
    $("rank-day").onchange = () => {
      const input = $("rank-day");
      if (input.value && input.validity.valid) loadRank(input.value);
      else input.value = selectedDay || current()?.day || "";
    };
    $("history").onclick = $("result-rank").onclick = () => {
      const data = current();
      if (!data) return;
      const { stats, history } = data;
      $("metrics").replaceChildren();
      for (const [title, n, unit] of [
        ["완주", stats.count, "판"],
        ["최고", stats.best, "회"],
        ["평균", stats.avg, "회"]
      ]) {
        const stat = document.createElement("span"),
          b = document.createElement("b");
        b.textContent = n === null ? "—" : n + unit;
        stat.append(title, b);
        $("metrics").append(stat);
      }
      $("past").textContent = history.length ? "" : "완주하면 여기에 기록이 남아요.";
      if (history.length) {
        const caption = document.createElement("small");
        caption.textContent = "최근 10판 · 날짜를 누르면 그날의 순위가 열려요.";
        $("past").appendChild(caption);
      }
      for (const score of history) {
        const row = document.createElement("button"),
          b = document.createElement("b");
        row.className = "item";
        b.textContent = score.score + "회 ›";
        row.append(score.day, b);
        $("past").append(row);
        row.onclick = () => {
          showRanking(true);
          $("rank-tab").focus({ preventScroll: true });
          loadRank(score.day);
        };
      }
      showRanking(true);
      panel.show("records", "기록·순위");
      $("rank-day").value = data.day;
      loadRank(null);
    };
  }

  function template() {
    return document.getElementById("food-template").content;
  }
  function rules() {
    return { title: "간식 찾기 규칙", html: template().querySelector(".food-guide").outerHTML };
  }
  function prepare(screen, assetUrl) {
    if (screen.shadowRoot) return screen.shadowRoot;
    const root = screen.attachShadow({ mode: "open" });
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = assetUrl("food-hunt/style.css");
    css.onerror = () => {
      css.dataset.failed = "1";
    };
    root.appendChild(css);
    return root;
  }
  function enter(screen, api) {
    const root = prepare(screen, api.assetUrl);
    const css = root.querySelector("link");
    function retryStyle() {
      if (css.dataset.failed) {
        delete css.dataset.failed;
        const retry = new URL(api.assetUrl("food-hunt/style.css"), document.baseURI);
        retry.searchParams.set("retry", Date.now());
        css.href = retry.href;
      }
    }
    retryStyle();
    const wrap = document.createElement("div");
    wrap.className = "board-wrap";
    wrap.appendChild(template().cloneNode(true));
    root.appendChild(wrap);
    const art = makeArt(api.assetUrl);
    const gameRequest = requestSlot();
    screen.scrollTop = 0;
    const $ = (id) => root.getElementById(id);
    let timer,
      retryTimer,
      prizeTimer,
      disposed = false;
    function leave() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      clearTimeout(retryTimer);
      clearTimeout(prizeTimer);
      gameRequest.cancel();
      panel.close();
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      screen.removeEventListener("keydown", onKey);
      wrap.remove();
      api.leave();
    }
    function onKey(event) {
      if (event.key !== "Escape" || $("popup").open) return;
      if (!$("celebrate").hidden) dismissPrize();
      else leave();
    }
    screen.addEventListener("keydown", onKey);
    $("back").onclick = leave;
    root.querySelector("main").focus({ preventScroll: true });
    const panel = dialogs($);
    const current = () =>
      !disposed && !blocked && !practice && !trialBusy && $("celebrate").hidden ? data : null;
    const views = { $, api, panel, current, art };
    const previewShare = setupShare(views);
    setupBook(views);
    setupRecords(views);
    const slots = [...root.querySelectorAll(".menu div")];
    let data,
      pending = null,
      busy = false,
      blocked = false,
      failures = 0;
    let practice = null,
      available = null,
      queuedTap = null,
      refreshDue = false;
    let testing = false,
      official = null;
    const cells = Array.from({ length: cellCount }, (_, i) => {
      const cell = document.createElement("button");
      cell.className = "tile closed";
      cell.tabIndex = i === 0 ? 0 : -1;
      cell.setAttribute("aria-label", label(i));
      cell.onclick = () => {
        if (blocked || trialBusy || !$("celebrate").hidden || data?.done || data?.opened.some((c) => c.i === i))
          return;
        if ($("popup").open || pending) return;
        if (practice) return practiceTurn(i);
        // During a read, buffer only the first tap and bind it to the visible day.
        if (!data || busy) {
          if (!queuedTap) {
            queuedTap = { i, day: data?.day };
            cell.classList.add("waiting");
            $("food-status").textContent = "선택한 칸을 확인하고 있어요.";
          }
          return;
        }
        load(i);
      };
      $("grid").appendChild(cell);
      return cell;
    });
    // A single tab stop for the board. Arrow keys move focus without spending a turn.
    let cursor = 0;
    $("grid").addEventListener("focusin", (event) => {
      const next = cells.indexOf(event.target);
      if (next < 0 || next === cursor) return;
      cells[cursor].tabIndex = -1;
      cursor = next;
      cells[cursor].tabIndex = 0;
    });
    $("grid").addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const col = cursor % columns;
      const next = {
        ArrowLeft: cursor - (col === 0 ? 0 : 1),
        ArrowRight: cursor + (col === columns - 1 ? 0 : 1),
        ArrowDown: cursor + columns,
        ArrowUp: cursor - columns,
        Home: cursor - col,
        End: cursor - col + columns - 1
      }[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      cells[next]?.focus();
    });
    function label(i) {
      return "ABCDEFG"[i % columns] + (1 + Math.floor(i / columns));
    }
    function hits() {
      return data.opened.filter((c) => c.food !== undefined);
    }
    function drawSlots(found) {
      slots.forEach((slot, n) => {
        const hit = found[n];
        const key = hit ? String(hit.food) : "?";
        if (slot.dataset.food === key) return;
        slot.dataset.food = key;
        slot.classList.toggle("got", !!hit);
        slot.replaceChildren(hit ? art(hit.food) : mystery(), hit ? names[hit.food] : "미발견");
      });
    }
    function draw() {
      const { opened, day, done } = data;
      const last = opened.at(-1);
      const map = new Map(opened.map((c) => [c.i, c]));
      const found = hits();
      updateControls();
      $("date").dateTime = day || "";
      $("date").textContent = testing
        ? "테스트 · 기록 제외"
        : practice
          ? "연습판"
          : Number(day.slice(5, 7)) + "월 " + Number(day.slice(-2)) + "일";
      $("found").textContent = found.length + " / 3";
      $("tries").textContent = opened.length + "회";
      drawSlots(found);
      cells.forEach((btn, i) => {
        const c = map.get(i);
        // Repaint changed cells only. A discovery can change earlier distances.
        const key = [done, c?.food, c?.d, !!c && c === last].join("/");
        if (btn.dataset.state === key && !btn.classList.contains("waiting")) return;
        btn.dataset.state = key;
        btn.setAttribute("aria-disabled", String(done || !!c));
        btn.setAttribute(
          "aria-label",
          label(i) + " " + (!c ? (done ? "미탐색" : "열기") : c.food !== undefined ? names[c.food] : c.d + "칸")
        );
        const style = !c ? (done ? "closed faded" : "closed") : c.food !== undefined ? "hit" : "open d" + c.d;
        btn.className = "tile " + style + (last && c === last ? " last" : "");
        if (c?.food !== undefined) {
          if (!btn.firstElementChild?.classList.contains("f" + c.food)) btn.replaceChildren(art(c.food));
        } else btn.textContent = c?.d ?? "";
      });
      $("result").hidden = !done;
      $("result").textContent = testing ? "테스트 결과 보기" : practice ? "연습 결과 보기" : "오늘의 결과 보기";
      $("hint").hidden = done;
      const distance = last?.d;
      $("hint-mark").textContent = distance ?? (last ? "✓" : "✦");
      $("hint").dataset.distance = distance ?? "";
      $("food-status").textContent = done
        ? opened.length + "번 만에 간식 세 가지를 다 찾았어요!"
        : !last
          ? "별을 눌러 간식 3개를 찾아보세요!"
          : last.food !== undefined
            ? "남은 간식까지의 거리로 바뀌었어요."
            : last.d === 1
              ? "바로 옆이나 위아래에 간식이 있어요!"
              : "가장 가까운 간식까지 " + last.d + "칸 남았어요.";
    }
    function finish() {
      if (!data?.done) return;
      const n = data.opened.length;
      $("score").textContent = n + "회";
      $("place-box").hidden = !!practice;
      $("my-place").textContent = "확인 중";
      delete $("my-place").dataset.loaded;
      $("preview").open = false;
      $("preview").hidden = true;
      root.querySelector(".plate").replaceChildren(
        ...hits().map((c) => {
          const item = document.createElement("div");
          item.append(art(c.food), names[c.food]);
          return item;
        })
      );
      $("club-share").hidden = $("share").hidden = !!practice;
      $("feedback").textContent = "";
      root.querySelector(".finish-links").hidden = !!practice;
      if (practice) {
        $("score").textContent = n + "회 · 기록 제외";
        panel.show("finish", testing ? "테스트 성공!" : "연습 성공!");
        return;
      }
      panel.show("finish", "오늘의 간식 완성!");
      $("share").textContent = data.nickname + "님 · " + n + "번 만에 완주";
      previewShare();
    }
    $("result").onclick = $("panel-back").onclick = finish;

    // Trial requests return only fresh test layouts. Trial moves never call the daily RPC.
    const trialStart = root.querySelector("#trial-panel .trial-start");
    let trialBusy = false,
      trialFailed = false,
      lastLayout = null;
    function updateControls() {
      const unavailable = !data || !!practice || !!pending || blocked || trialBusy;
      $("history").disabled = $("open-book").disabled = unavailable;
      $("result").disabled = trialBusy || blocked;
      if (api.canTest !== true) return;
      const ready = !!data && !blocked && (!practice || testing);
      $("trial-return").hidden = !testing;
      $("trial-return").disabled = trialBusy;
      $("trial-label").textContent = trialBusy
        ? "테스트 준비 중…"
        : trialFailed
          ? "테스트 판을 열지 못했어요. 다시 시도해 주세요."
          : !ready
            ? "게임방에 연결한 뒤 시작할 수 있어요."
            : pending || busy
              ? "공식 기록 확인 중…"
              : testing
                ? "테스트 판 진행 중"
                : "현재 공식 판 · 기록 유지";
      trialStart.textContent = trialFailed ? "다시 시도" : testing ? "새 테스트 판 시작" : "테스트 시작";
      trialStart.disabled = !ready || trialBusy || busy || !!pending;
    }
    if (api.canTest === true) {
      const title = $("game-title");
      title.tabIndex = 0;
      title.setAttribute("role", "button");
      title.setAttribute("aria-label", "오늘의 간식 찾기 · 테스트 메뉴");
      title.setAttribute("aria-haspopup", "dialog");
      title.onclick = () => {
        if (disposed || !$("celebrate").hidden || $("popup").open) return;
        trialFailed = false;
        updateControls();
        panel.show("trial-panel", "테스트 메뉴");
      };
      title.onkeydown = (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) title.click();
      };
    }
    async function beginTrial() {
      if (
        api.canTest !== true ||
        !panel.active("trial-panel") ||
        !data ||
        blocked ||
        (practice && !testing) ||
        busy ||
        trialBusy ||
        pending ||
        !$("celebrate").hidden
      )
        return;
      trialBusy = true;
      trialFailed = false;
      updateControls();
      try {
        const { result: reply, error, cancelled } = await panel.run(6000, (signal) => api.trial(signal));
        if (disposed || cancelled || !panel.active("trial-panel")) return;
        if (error) throw error;
        const layout = reply.layouts?.find(
          (cells) => validLayout(cells) && (!lastLayout || cells.some((i) => !lastLayout.includes(i)))
        );
        if (!layout) throw new Error("layout");
        clearTimeout(retryTimer);
        panel.close();
        screen.scrollTop = 0;
        notice();
        if (!testing) official = data;
        lastLayout = layout;
        testing = true;
        root.querySelector(".plate").replaceChildren();
        $("share").textContent = "";
        startPractice(layout);
      } catch (error) {
        if (disposed) return;
        trialFailed = true;
      } finally {
        trialBusy = false;
        if (!disposed) updateControls();
      }
    }
    trialStart.onclick = beginTrial;
    $("trial-return").onclick = () => {
      if (api.canTest !== true || !panel.active("trial-panel") || trialBusy || !testing || !official) return;
      panel.close();
      testing = false;
      trialFailed = false;
      const saved = official;
      official = null;
      root.querySelector(".plate").replaceChildren();
      adopt(saved);
      screen.scrollTop = 0;
      load();
    };
    updateControls();

    function mystery() {
      const badge = document.createElement("i");
      badge.className = "mystery";
      badge.textContent = "?";
      badge.setAttribute("aria-hidden", "true");
      return badge;
    }
    function showPrize(food) {
      const layer = $("celebrate");
      const total = hits().length;
      const duration = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? 900
        : data.done
          ? 1900
          : 1450;
      $("prize").replaceChildren(art(food));
      $("cheer").textContent = names[food] + " 발견!";
      $("progress").textContent = data.done
        ? "3 / 3  ·  모두 찾았어요!"
        : total + " / 3  ·  " + (3 - total) + "개 남았어요";
      layer.setAttribute("aria-label", $("cheer").textContent + " " + $("progress").textContent + " · 닫기");
      layer.style.setProperty("--duration", duration + "ms");
      const colors = ["#ffd468", "#f3612a", "#0e2a3a", "#38a69c", "#ffffff"];
      const pieces = Array.from({ length: 32 }, (_, n) => {
        const bit = document.createElement("i");
        const angle = (n * Math.PI) / 16,
          radius = 35 + ((n * 13) % 24);
        bit.style.setProperty("--c", colors[n % 5]);
        bit.style.setProperty("--x", Math.cos(angle) * radius + "vmin");
        bit.style.setProperty("--y", Math.sin(angle) * radius * 1.25 + "vmin");
        bit.style.setProperty("--r", n * 57 + "deg");
        return bit;
      });
      $("burst").replaceChildren(...pieces);
      layer.hidden = false;
      layer.focus({ preventScroll: true });
      prizeTimer = setTimeout(dismissPrize, duration);
    }
    function dismissPrize() {
      if ($("celebrate").hidden) return;
      clearTimeout(prizeTimer);
      $("celebrate").hidden = true;
      $("burst").replaceChildren();
      $("prize").replaceChildren();
      if (data.done) finish();
      else cells[data.opened.at(-1).i].focus({ preventScroll: true });
    }
    $("celebrate").onclick = dismissPrize;

    // A practice board has no account, score submission or shared daily targets.
    function startPractice(layout) {
      practice = practiceBoard(layout);
      data = { opened: [], done: false };
      draw();
    }
    function practiceTurn(i) {
      data = practice(i);
      draw();
      const last = data.opened.at(-1);
      if (last?.food !== undefined) showPrize(last.food);
    }
    function notice(text, action) {
      $("network").hidden = !text;
      $("notice").textContent = text || "";
      $("retry").hidden = !action;
      $("retry").textContent = action || "";
    }
    function adopt(next, move) {
      const changed = data && !practice && next.day !== data.day;
      const fresh = move && move.day === next.day && next.opened.find((c) => c.i === move.i);
      // Reset, midnight or another device may invalidate a result even on the same date.
      if (practice || (data && !sameRun(data, next))) panel.close();
      practice = null;
      available = null;
      data = next;
      notice();
      draw();
      if (changed) $("food-status").textContent = "새 판이에요. 첫 칸을 골라 주세요.";
      if (fresh?.food !== undefined) showPrize(fresh.food);
    }
    function scheduleRetry() {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(resume, Math.min(30000, 1200 * 2 ** Math.min(failures++, 5)));
    }
    async function load(i) {
      if (disposed || busy || blocked || testing || trialBusy) return;
      if (!$("celebrate").hidden) {
        scheduleRetry();
        return;
      }
      clearTimeout(retryTimer);
      if (Number.isInteger(i)) pending = { day: data.day, i };
      const move = pending;
      if (move) cells[move.i].classList.add("waiting");
      busy = true;
      updateControls();
      try {
        if (!data && navigator.onLine === false) throw new Error("offline");
        const { result, error, cancelled } = await gameRequest.run(failures ? 12000 : 4500, (signal) =>
          api.play(move?.day ?? null, move?.i ?? null, signal)
        );
        if (disposed || cancelled) return;
        if (error) throw error;
        const next = dailyBoard(result);
        failures = 0;
        pending = null;
        if (practice && data.opened.length) {
          available = next;
          notice("연습판 · 기록 제외", "오늘의 판으로");
        } else adopt(next, move);
      } catch (error) {
        if (disposed) return;
        if (error?.message === "account") {
          pending = null;
          blocked = true;
          panel.close();
          notice("게임방에서 다시 로그인해 주세요.", "로비로");
          return;
        }
        if (!data) startPractice();
        available = null;
        notice(practice ? "연습판 · 기록 제외" : move ? "선택한 칸 저장 중…" : "다시 연결 중…", "다시 연결");
        scheduleRetry();
      } finally {
        busy = false;
        if (!disposed && !blocked && refreshDue) {
          refreshDue = false;
          load();
        } else if (!disposed) {
          updateControls();
          const tap = queuedTap;
          queuedTap = null;
          if (
            tap &&
            !blocked &&
            data &&
            !data.done &&
            (!tap.day || tap.day === data.day) &&
            !data.opened.some((c) => c.i === tap.i)
          ) {
            if (practice) practiceTurn(tap.i);
            else load(tap.i);
          }
        }
      }
    }
    $("retry").onclick = () => {
      if (blocked) return leave();
      if (available) {
        if (!$("celebrate").hidden) dismissPrize();
        adopt(available);
        load();
      } else load();
    };
    function resume() {
      if (document.hidden || disposed || blocked || trialBusy) return;
      retryStyle();
      for (const image of root.querySelectorAll(".art:not(.ready) img")) {
        if (image.complete && !image.naturalWidth) image.src = image.src;
      }
      if (!testing && !available) load();
    }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    function resetAtMidnight() {
      const midnight = new Date(Date.now() + 9 * 3600000);
      midnight.setUTCHours(24, 0, 0, 500);
      timer = setTimeout(
        () => {
          available = null;
          if (busy) refreshDue = true;
          else resume();
          resetAtMidnight();
        },
        midnight.getTime() - 9 * 3600000 - Date.now()
      );
    }
    drawSlots([]);
    load();
    resetAtMidnight();
  }
  return { prepare, enter, rules };
})();
