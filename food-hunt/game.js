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
      for (const panel of ["book", "finish", "trial-panel"]) $(panel).hidden = panel !== id;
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

  function template() {
    return document.getElementById("food-template").content;
  }
  // These examples never inspect today's board. Only the little practice grid accepts taps.
  function guidePages() {
    const food = (id) => '<span class="guide-food" data-food="' + id + '"></span>';
    const arrow = '<svg class="guide-arrow" viewBox="0 0 34 34" aria-hidden="true"><path fill="currentColor" d="M2 14h18l-6-6 5-5 14 14-14 14-5-5 6-6H2Z"/></svg>';
    const finger = `<svg class="guide-finger" viewBox="0 0 62 68" aria-hidden="true">
      <circle cx="18" cy="16" r="13" fill="#ffcd49" stroke="#fff8ef" stroke-width="3"/>
      <path d="M12 38V16a6 6 0 0 1 12 0v12a6 6 0 0 1 11 2c3-4 10-2 10 3 6-3 11 1 11 7v6q0 10-8 17H22L4 44c-5-7 1-13 8-6Z" fill="#fff" stroke="#0e2a3a" stroke-width="3.4" stroke-linejoin="round"/>
      <path d="M24 28v7m11-5v7m10-4v7" stroke="#0e2a3a" stroke-width="3" stroke-linecap="round"/></svg>`;
    function cell(value, extra = "") {
      const style = value === "*" ? "closed" : typeof value === "number" ? "open d" + value : "hit";
      return `<span class="guide-cell ${style} ${extra}">${value === "*" ? "" : value}</span>`;
    }
    const group = (...items) => '<div class="guide-row">' + items.join("") + '</div>';
    const figure = (label, alt, image, note) => `<section class="guide-example">
      <p>${label}</p><div class="guide-picture" role="img" aria-label="${alt}">${image}</div>
      <p class="guide-detail">${note}</p></section>`;
    const pick = '<span class="guide-pick">' + cell("*", "marked") + finger + '</span>';
    const cake = cell(food(2), "checked");
    function ring(n) {
      const size = 2 * n + 1;
      const cells = Array.from({ length: size * size }, (_, i) => {
        const d = Math.abs(i % size - n) + Math.abs(Math.floor(i / size) - n);
        return d === 0 ? cell(n) : cell("*", d === n ? "marked" : "muted");
      });
      return `<div class="guide-grid" style="--size:${size}">${cells.join("")}</div>`;
    }
    const route = (turn) => `<div class="guide-path${turn ? " turn" : ""}">
      <div>${cell(2)}<span>출발</span></div>${arrow}
      <div>${turn ? cake : cell("*")}<span>1칸</span></div>${arrow}
      <div>${cell("*", "marked")}<span>2칸</span></div></div>`;
    const chip = (name, value) => `<div class="guide-chip">${name}<strong>${value}</strong></div>`;
    return [
      {
        topic: "첫 칸 열기",
        title: "별 속에 숨은 <em>간식 3개</em>",
        note: "시간제한은 없어요. 천천히 찾아요.",
        body: figure("먼저 <b>아무 별이나</b> 눌러요",
          "별을 누르면 숫자가 나오거나 간식을 찾아요.",
          group(pick, arrow, cell(2), "<span>또는</span>", cell(food(0))),
          "새 칸을 열 때만 시도가 1회 늘어요.") +
          figure("간식은 <b>위쪽 세 자리</b>에 모여요",
            "예를 들어 김밥, 케이크, 치킨을 찾으면 완성입니다.",
            group(food(0), food(2), food(1)), "세 자리를 다 채우면 끝이에요.")
      },
      {
        topic: "숫자의 뜻",
        title: "숫자는 <em>거리</em>예요",
        note: "가장 가까운 숨은 간식까지 세요.",
        body: figure("<b>1</b>이면 바로 옆이에요",
          "가운데 1의 위, 아래, 왼쪽, 오른쪽 네 곳이 후보예요.", ring(1),
          "위·아래·왼쪽·오른쪽 중 한 곳에 있어요.") +
          figure("<b>2</b>면 두 칸 떨어져 있어요",
            "가로세로로 두 칸 가거나 한 칸씩 꺾어 가면 닿는 여덟 곳에 노란 테두리가 있어요.",
            ring(2), "이 그림에선 노란 별 중에 숨어 있어요.")
      },
      {
        topic: "칸 세는 법",
        title: "출발 칸은 <em>빼고</em> 세요",
        note: "위아래나 좌우로 한 칸씩 세어 보세요.",
        body: figure("옆 칸부터 <b>하나, 둘</b>",
          "숫자 2에서 오른쪽으로 한 칸, 다시 오른쪽으로 한 칸 이동해요.",
          route(false), "중간 칸은 누르지 않고 지나가도 돼요.") +
          figure("대각선은 <b>가로 1칸 + 세로 1칸</b>",
            "숫자 2에서 오른쪽의 찾은 케이크가 첫 칸, 그 아래 별이 두 번째 칸이에요.",
            route(true), "숫자 칸도, 찾은 케이크도 한 칸이에요.")
      },
      {
        topic: "숫자가 바뀌는 이유",
        title: "왜 <em>1이 2</em>가 됐을까요?",
        note: "찾은 간식은 빼고 거리를 다시 재요.",
        body: figure("찾기 전 · <b>오른쪽 별</b>을 열어요",
          "숫자 1 옆의 별을 열어 케이크를 찾는 예시입니다.",
          group(cell(1), pick, cell("*")), "가까운 간식까지 한 칸이라 1이에요.") +
          figure("케이크 발견 · <b>다음 간식까지 두 칸</b>",
            "같은 자리의 1이 2로 바뀌었어요. 찾은 케이크 바로 옆에 다음 간식이 숨어 있어요.",
            group(cell(2), cake, cell("*", "marked")), "처음 눌렀던 칸이 1에서 2로 바뀌어요.")
      },
      {
        topic: "직접 해 보기",
        title: "<em>마지막 간식</em>을 찾아봐요",
        note: "두 숫자에서 모두 한 칸인 별을 찾아요.",
        practice: true,
        body: `<div class="guide-practice">
          <div class="guide-grid" role="group" aria-label="마지막 간식 하나 찾기 연습"></div>
          <p class="guide-answer" role="status"></p>
          <button type="button" class="guide-retry">다시 연습</button>
          <p class="guide-detail">오늘 기록에는 남지 않아요.</p>
        </div>`
      },
      {
        topic: "오늘의 판과 이어하기",
        title: "<em>하루 한 번</em> 같은 판에 도전!",
        body: figure("오늘 안에 다시 오면 <b>이어서</b> 해요",
          "찾은 간식 한 개와 두 번의 시도가 그대로 남아 있어요.",
          group(food(0), chip("발견", "1 / 3"), chip("시도", "2회")),
          "매일 밤 12시(한국 시간)에 새 판이 열려요.") +
          figure("<b>연습판</b>이 뜨면 다시 연결해요",
            "연습판이라면 연결을 복구한 뒤 오늘의 판으로 돌아가세요.",
            group('<span class="guide-label">다시 연결</span>', arrow, '<span class="guide-label dark">오늘의 판으로</span>'),
            "연습판은 순위와 도감에 남지 않아요.")
      },
      {
        topic: "기록과 순위",
        title: "<em>적게 열수록</em> 높은 순위!",
        note: "세 개를 다 찾았을 때의 시도 횟수로 겨뤄요.",
        body: figure("<b>6번</b>에 찾으면 8번보다 앞서요",
          "예시 순위. 여섯 번이 1위, 여덟 번인 두 사람은 공동 2위예요.",
          group(chip("1위", "6회"), chip("공동 2위", "8회"), chip("공동 2위", "8회")),
          "시도 횟수가 같으면 공동 순위예요.") +
          figure("오른쪽 위 <b>기록·순위</b>를 눌러요",
            "기록·순위에서 날짜를 바꾸면 그날의 순위가 보여요.",
            group('<span class="guide-label">기록·순위</span>', arrow, '<span class="guide-date">‹ 오늘 ›</span>'),
            "날짜를 바꾸면 지난 기록도 볼 수 있어요.")
      },
      {
        topic: "도감과 톡방 공유",
        title: "간식은 <em>도감</em>에, 기록은 <em>톡방</em>에",
        body: figure("아래 <b>간식 도감</b>에서 찾은 간식을 눌러요",
          "예를 들어 케이크를 세 번 발견했다면 발견 횟수와 날짜를 볼 수 있어요.",
          group(food(2), chip("딸기 케이크", "3회 발견")),
          "몇 번, 언제 찾았는지 볼 수 있어요.") +
          figure("완주 후 <b>오늘의 결과 보기</b>에서 공유해요",
            "결과에서 운동회 톡방에 공유를 누르면 동운이가 메인방에 오늘의 기록과 순위를 보내요.",
            '<span class="guide-label share">운동회 톡방에 공유</span>',
            "하루 한 번, 직접 눌러야 메인방에 보내요.")
      }
    ];
  }

  // Two snacks are already found outside this 3x3 window. The last snack is
  // one step from both corners. Use the game's distance rules and no account API.
  function guidePractice(content, art) {
    const grid = content.querySelector(".guide-grid");
    const answer = content.querySelector(".guide-answer");
    const cells = Array.from({ length: 9 }, (_, i) => Math.floor(i / 3) * columns + i % 3);
    let play;
    function draw(board) {
      grid.querySelectorAll("button").forEach((button, i) => {
        const item = board.opened.find(c => c.i === cells[i]);
        const hit = item?.food !== undefined;
        const label = hit ? names[item.food] : item ? item.d + "칸" : "별";
        button.className = "guide-cell " + (hit ? "hit" : item ? "open d" + item.d : "closed");
        button.setAttribute("aria-label", (Math.floor(i / 3) + 1) + "행 " + (i % 3 + 1) + "열 " + label);
        button.setAttribute("aria-disabled", String(!!item || board.done));
        if (hit) button.replaceChildren(art(item.food));
        else button.textContent = item?.d ?? "";
      });
    }
    cells.forEach(i => {
      const button = document.createElement("button");
      button.type = "button";
      button.onclick = () => {
        if (button.getAttribute("aria-disabled") === "true") return;
        const board = play(i);
        draw(board);
        answer.textContent = board.done
          ? "정답! 두 숫자 사이에 케이크가 있어요."
          : "여기서는 " + board.opened.at(-1).d + "칸이에요. 위쪽 두 숫자 1 사이를 살펴보세요.";
        answer.classList.toggle("correct", board.done);
      };
      grid.appendChild(button);
    });
    function reset() {
      play = practiceBoard([columns - 1, cellCount - 1, 1], [0, 1, 2]);
      play(columns - 1);
      play(cellCount - 1);
      play(0);
      draw(play(2));
      answer.textContent = "별을 직접 눌러 보세요.";
      answer.classList.remove("correct");
    }
    content.querySelector(".guide-retry").onclick = reset;
    reset();
  }

  function openGuide(dialog, art, exitLabel) {
    const pages = guidePages();
    const find = selector => dialog.querySelector(selector);
    const content = find(".guide-content"), menu = find("select");
    const prev = find(".guide-prev"), next = find(".guide-next");
    let page;
    menu.replaceChildren(...pages.map(({ topic }, i) => new Option(i + 1 + ". " + topic, String(i))));
    function show(index) {
      page = index;
      menu.selectedIndex = page;
      const lesson = pages[page];
      find(".guide-count").textContent = page + 1 + " / " + pages.length;
      find(".guide-progress").innerHTML = pages.map((_, i) => i <= page ? '<i class="lit"></i>' : '<i></i>').join("");
      content.setAttribute("aria-atomic", String(!lesson.practice));
      content.innerHTML = `<h2>${lesson.title}</h2>${lesson.note ? "<p>" + lesson.note + "</p>" : ""}
        <div class="guide-examples">${lesson.body}</div>`;
      content.querySelectorAll(".guide-food").forEach(holder => holder.append(art(Number(holder.dataset.food))));
      if (lesson.practice) guidePractice(content, art);
      content.scrollTop = 0;
      prev.hidden = page === 0;
      next.textContent = page === pages.length - 1 ? exitLabel : "다음";
      if (prev.hidden && dialog.getRootNode().activeElement === prev) next.focus({ preventScroll: true });
    }
    find(".guide-close").onclick = () => dialog.close();
    menu.onchange = () => show(menu.selectedIndex);
    prev.onclick = () => { if (page > 0) show(page - 1); };
    next.onclick = () => page + 1 < pages.length ? show(page + 1) : dialog.close();
    dialog.onkeydown = event => {
      if (event.target === menu || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft" && page > 0) show(page - 1);
      if (event.key === "ArrowRight" && page + 1 < pages.length) show(page + 1);
    };
    show(0);
    dialog.showModal();
    next.focus({ preventScroll: true });
  }

  function rules() {
    return {
      title: "간식 찾기 규칙",
      open(assetUrl) {
        // The game screen is hidden in the lobby. Mount only the guide, not a daily run.
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = prepare(host, assetUrl);
        const dialog = template().querySelector("#snack-guide").cloneNode(true);
        root.appendChild(dialog);
        dialog.addEventListener("close", () => {
          host.remove();
          document.getElementById("lobby-menu-btn")?.focus({ preventScroll: true });
        }, { once: true });
        openGuide(dialog, makeArt(assetUrl), "로비로");
      }
    };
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
      if ($("snack-guide").open) $("snack-guide").close();
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      screen.removeEventListener("keydown", onKey);
      wrap.remove();
      api.leave();
    }
    function onKey(event) {
      if (event.key !== "Escape" || $("popup").open || $("snack-guide").open) return;
      if (!$("celebrate").hidden) dismissPrize();
      else leave();
    }
    screen.addEventListener("keydown", onKey);
    $("back").onclick = leave;
    $("rules").onclick = () => openGuide($("snack-guide"), art, "게임으로");
    root.querySelector("main").focus({ preventScroll: true });
    const panel = dialogs($);
    const current = () =>
      !disposed && !blocked && !practice && !trialBusy && $("celebrate").hidden ? data : null;
    const views = { $, api, panel, current, art };
    const previewShare = setupShare(views);
    setupBook(views);
    $("history").onclick = $("result-rank").onclick = () => {
      const official = current();
      if (!official) return;
      api.openRank({
        food: official, day: official.day,
        canShare: () => current()?.done === true,
        onShare: result => {
          if (current() === official && panel.active("finish") && result.status !== "ready") previewShare();
        }
      });
    };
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
