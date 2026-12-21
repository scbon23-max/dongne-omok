window.AnimalPang = (() => {
  "use strict";
  // One drawing and one description per power, shared by the board and the guide.
  const skills = [
    null,
    { name: "가로", effect: "가로 한 줄", color: "#ed5821", glow: "#ff9a56" },
    { name: "세로", effect: "세로 한 줄", color: "#007a82", glow: "#42ecdb" },
    { name: "폭탄", effect: "주변 3×3칸", color: "#7434c2", glow: "#cb95ff" },
    { name: "무지개", effect: "바꾼 동물 전부", color: "#14354b", glow: "#ffda50" },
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
  const art = (t) => '<i class="pet p' + t + '"></i>';
  const squareStar =
    '<svg class="square-star" viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path fill="#ffce41" stroke="#fffce0" stroke-width="2" stroke-linejoin="round" d="M16 2L20 11L30 12L23 19L25 29L16 24L7 29L9 19L2 12L12 11Z"/></svg>';
  // These examples use the actual sprites and badges, without touching the playable board.
  function guidePages({ hint, paw, replay, restart, speaker, vibration }) {
    const arrow =
      '<svg class="lesson-arrow" viewBox="0 0 36 36" aria-hidden="true"><path d="M3 14h16l-6-6 5-5 15 15-15 15-5-5 6-6H3Z" fill="currentColor"/></svg>';
    const finger = `<svg class="lesson-finger" viewBox="0 0 62 68" aria-hidden="true">
      <circle cx="18" cy="16" r="13" fill="#ffcd49" stroke="#fff8ef" stroke-width="3"/>
      <path d="M12 38V16a6 6 0 0 1 12 0v12a6 6 0 0 1 11 2c3-4 10-2 10 3 6-3 11 1 11 7v6q0 10-8 17H22L4 44c-5-7 1-13 8-6Z" fill="#fff" stroke="#0e2a3a" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M24 28v7m11-5v7m10-4v7" stroke="#0e2a3a" stroke-width="3" stroke-linecap="round"/></svg>`;
    function grid(
      cols,
      pets,
      { hit = [], gold = [], pick = [], powers = {}, point, slide = false, overlay = "" } = {},
    ) {
      const cells = pets.map((pet, i) => {
        const classes = [
          "sample-cell",
          hit.includes(i) && "pop celebrating",
          gold.includes(i) && "gilded",
          pick.includes(i) && "pick",
          hit.length && !hit.includes(i) && "dim",
        ];
        return `<span class="${classes.filter(Boolean).join(" ")}">${art(pet)}${powers[i] ? badge(powers[i]) : ""}${point === i ? finger : ""}${slide && point === i ? arrow : ""}</span>`;
      });
      return `<div class="sample-grid${slide ? " swipe-up" : ""}" style="--cols:${cols};--ratio:${(cols * cols) / pets.length}">${cells.join("")}${overlay}</div>`;
    }
    const pair = (a, b, type = "") =>
      `<div class="lesson-pair ${type}"><div>${a}</div>${arrow}<div>${b}</div></div>`;
    const tool = (icon, name) => `<div class="sample-tool">${icon}<b>${name}</b></div>`;
    const example = (caption, picture, description, detail = "") =>
      `<section class="example"><p>${caption}</p><div class="diagram" role="img" aria-label="${description}">${picture}</div>${detail ? "<p>" + detail + "</p>" : ""}</section>`;
    const allNine = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const nine = [0, 2, 1, 4, 5, 3, 1, 0, 4];
    const swapPowers = (a, b) => grid(2, [4, 1], { powers: { 0: a, 1: b }, pick: [0, 1] });
    const footprint = (all) => {
      const rows = all ? 9 : 7;
      const squares = Array.from({ length: rows * 7 }, (_, i) => {
        const row = Math.floor(i / 7),
          col = i % 7;
        const inside = all || (row > 0 && row < 6 && col > 0 && col < 6);
        return `<i class="${!all && row === 3 ? "line" : inside ? "lit" : ""}"></i>`;
      });
      return `<div class="sample-footprint" style="--rows:${rows}">${squares.join("")}</div>`;
    };
    const strip = (items, style = "") =>
      `<div class="lesson-strip ${style}">${items.map(([label, value]) => `<span>${label}<strong>${value}</strong></span>`).join("")}</div>`;
    const card = (icon, label, detail = "") =>
      `<div class="lesson-card">${icon}<div><strong>${label}</strong>${detail ? "<span>" + detail + "</span>" : ""}</div></div>`;
    const flights = `<span class="star-paths" aria-hidden="true">
      <svg viewBox="0 0 500 300" fill="none" stroke="#fff2a6" stroke-width="6" stroke-linecap="round" stroke-dasharray="4 15">
        <path d="M100 100Q250 0 450 50M100 100Q255 100 350 250"/>
      </svg>${squareStar}${squareStar}</span>`;
    return [
      {
        topic: "동물 맞추기",
        title: "같은 동물 <em>3마리</em> 맞추기",
        note: "한 판에 20번 · 시간제한 없이 천천히",
        examples: [
          example(
            "옆이나 위아래로 <b>한 칸</b> 밀어요",
            grid(3, [0, 1, 0, 4, 0, 2], { pick: [1, 4], point: 4, slide: true }),
            "아래 가운데 고양이를 바로 위 토끼와 바꿔요. 두 칸을 차례로 눌러도 돼요.",
            "이웃한 두 칸을 차례로 눌러도 돼요",
          ),
          example(
            "가로나 세로로 한 줄이면 <b>팡!</b>",
            grid(3, [0, 0, 0, 4, 1, 2], { hit: [0, 1, 2] }),
            "윗줄에 고양이 세 마리가 나란히 모여 터져요.",
            "안 터지면 이동 횟수는 그대로예요",
          ),
        ],
      },
      {
        topic: "네모팡과 별",
        title: "<em>네모팡</em>으로 2칸 더!",
        examples: [
          example(
            "같은 동물 <b>4마리</b>를 <b>2×2</b>로 맞춰요",
            pair(
              grid(3, [0, 0, 1, 0, 2, 4, 5, 0, 3], { pick: [4, 7], point: 7, slide: true }),
              grid(3, [0, 0, 1, 0, 0, 4, 5, 2, 3], { hit: [0, 1, 3, 4] }),
            ),
            "아래 고양이를 위로 밀면 왼쪽 위에 고양이 네 마리가 네모를 만들어요.",
          ),
          example(
            "네모마다 <b>별 2개</b>가 한 칸씩 팡!",
            grid(5, [0, 0, 1, 3, 4, 0, 0, 4, 5, 3, 5, 2, 3, 2, 1], {
              hit: [0, 1, 5, 6],
              gold: [4, 13],
              overlay: flights,
            }),
            "네모에서 별 두 개가 날아가 서로 다른 황금칸을 하나씩 터뜨려요.",
            "<b>황금칸</b>부터, 부족하면 다른 칸!",
          ),
        ],
      },
      {
        topic: "힌트와 냥펀치",
        title: "막힐 땐 <em>이 버튼</em>을 눌러요",
        note: "바꿀 곳이 없으면 판이 알아서 섞여요",
        examples: [
          example(
            "흰 테두리 <b>두 칸</b>을 바꿔요",
            pair(
              tool(hint, "힌트<small>몇 번이든</small>"),
              grid(3, [4, 2, 4, 0, 4, 5], { pick: [1, 4] }),
              "tools",
            ),
            "전구를 누르면 바꿀 두 칸에 흰 테두리가 생겨요.",
            "힌트를 봐도 이동 횟수는 그대로!",
          ),
          example(
            "원하는 곳을 누르면 <b>9칸</b>이 팡!",
            pair(
              tool(paw, "냥펀치<small>한 판에 1번</small>"),
              grid(3, nine, { hit: allNine, point: 4 }),
              "tools",
            ),
            "냥펀치를 누르고 원하는 칸을 누르면 주변까지 아홉 칸이 터져요. 한 판에 한 번 쓸 수 있어요.",
            "이동과 피버 횟수 모두 그대로!",
          ),
        ],
      },
      {
        topic: "황금칸과 피버",
        title: "<em>황금칸</em>과 피버",
        credit:
          '<small class="music-credit">피버 음악 · <a href="https://www.filippovicarelli.com/8bit-game-background-music" target="_blank" rel="noopener noreferrer">Magical Sun · Filippo Vicarelli</a><br><a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> (모바일용 변환)</small>',
        examples: [
          example(
            "황금칸을 <b>6칸씩</b> 터뜨려요",
            '<div class="gold-example">' +
              grid(6, [0, 1, 2, 3, 4, 5], { gold: [0, 1, 2, 3, 4, 5] }) +
              strip(
                [
                  ["1단계", "+3,000점"],
                  ["2단계", "+5,000점"],
                  ["3단계", "+8,000점"],
                ],
                "gold-rewards",
              ) +
              "</div>",
            "금색 칸의 동물을 터뜨려요. 여섯 칸을 깨면 1단계 3천 점, 2단계 5천 점, 3단계 8천 점을 받아요.",
          ),
          example(
            "<b>30마리</b>면 피버! 이땐 충전 멈춤",
            '<div class="sample-fever"><span>피버<i></i></span><strong>다음 최대 3번은 2배!</strong></div>',
            "피버 막대가 가득 차면 다음 이동부터 최대 세 번까지 점수가 두 배예요. 피버가 끝난 뒤 다시 충전돼요.",
            "황금칸 보너스는 그대로예요",
          ),
        ],
      },
      {
        topic: "화살표 만들기",
        title: "<em>4마리</em> 한 줄로 화살표 만들기",
        note: "누르면 범위가 보이고, 맞추면 터져요",
        examples: [
          example(
            "가로로 만들면 <b>가로 한 줄!</b>",
            pair(
              grid(4, [1, 1, 1, 1]),
              grid(3, [2, 5, 0, 4, 1, 3, 0, 4, 5], { hit: [3, 4, 5], powers: { 4: 1 } }),
            ),
            "토끼 네 마리를 가로로 맞추면 가로 화살표가 생겨요. 이 토끼를 다시 맞추면 가로줄이 터져요.",
          ),
          example(
            "세로로 만들면 <b>세로 한 줄!</b>",
            pair(
              grid(1, [0, 0, 0, 0]),
              grid(3, [2, 4, 1, 3, 0, 4, 1, 5, 2], { hit: [1, 4, 7], powers: { 4: 2 } }),
            ),
            "고양이 네 마리를 세로로 맞추면 세로 화살표가 생겨요. 이 고양이를 다시 맞추면 세로줄이 터져요.",
          ),
        ],
      },
      {
        topic: "폭탄과 무지개",
        title: "<em>폭탄</em>과 <em>무지개</em>",
        examples: [
          example(
            "두 줄이 만나면 <b>폭탄!</b> (ㄱ·ㅗ·＋)",
            pair(
              grid(3, [5, 5, 5, 0, 1, 5, 4, 2, 5], { hit: [0, 1, 2, 5, 8] }),
              grid(3, nine, { hit: allNine, powers: { 4: 3 } }),
            ),
            "같은 동물로 꺾인 두 줄을 만들면 폭탄이 생겨요. 폭탄을 함께 맞추면 주변 아홉 칸이 터져요.",
            "같이 터뜨리면 주변 최대 9칸이 팡!",
          ),
          example(
            "한 줄에 <b>5마리 이상</b>이면 무지개 우선!",
            pair(grid(5, [4, 4, 4, 4, 4]), grid(2, [4, 1], { powers: { 0: 4 }, pick: [0, 1] }), "rainbow"),
            "무지개가 달린 병아리를 토끼와 바꾸면 판 위의 모든 토끼가 터져요.",
            "토끼와 바꾸면 토끼가 모두 팡!",
          ),
        ],
      },
      {
        topic: "특수 동물 바꾸기",
        title: "<em>특수 동물끼리</em> 바꾸기",
        note: "동물이 달라도 바로 터져요",
        examples: [
          example(
            "<b>화살표·폭탄</b> 중 둘을 바꾸면",
            pair(swapPowers(1, 3), footprint(false)),
            "화살표끼리, 폭탄끼리 또는 화살표와 폭탄을 바꿔요. 도착한 칸을 중심으로 가로세로 최대 다섯 칸씩 터지고 두 효과도 함께 나와요.",
            "도착 칸 주변 <b>최대 5×5</b> + 각 효과!",
          ),
          example(
            "<b>무지개 두 마리</b>를 바꾸면",
            pair(swapPowers(4, 4), footprint(true)),
            "서로 이웃한 무지개 동물 두 마리를 바꾸면 게임판 전체가 터져요.",
            "판 전체가 한 번에 팡!",
          ),
        ],
      },
      {
        topic: "연쇄 효과",
        title: "특수 효과가 <em>이어져요</em>",
        note: "무지개가 맞으면 같은 동물 전부 팡!",
        examples: [
          example(
            "화살표에 맞은 폭탄도 <b>팡!</b>",
            pair(grid(3, nine, { powers: { 3: 1, 4: 3 }, pick: [3, 4] }), grid(3, nine, { hit: allNine })),
            "화살표에 맞은 폭탄도 터져요. 별이나 냥펀치에 맞은 특수 동물도 효과를 내요.",
            "별·냥펀치에 맞아도 <b>특수 효과 발동!</b>",
          ),
          example(
            "<b>무지개</b>와 <b>화살표 토끼</b>를 바꾸면?",
            pair(
              swapPowers(4, 1),
              grid(3, [1, 5, 2, 1, 4, 3, 2, 5, 1], { hit: [0, 3, 4, 5, 8], powers: { 3: 1 } }),
            ),
            "무지개와 특수 동물을 바꾸면 그 동물이 모두 터지고 특수 효과도 나와요.",
            "모든 토끼와 가로 한 줄이 팡!",
          ),
        ],
      },
      {
        topic: "콤보와 점수",
        title: "연달아 터지면 <em>콤보!</em>",
        note: "한 칸 100점 · 특수 동물 생성 +150점",
        examples: [
          example(
            "한 번 움직여 <b>3칸씩</b> 계속 터지면",
            strip(
              [
                ["1차", "300점"],
                ["2차", "600점"],
                ["3차", "900점"],
              ],
              "combo-example",
            ),
            "3칸씩 터진 예시예요. 첫 번째 300점, 두 번째 600점, 세 번째 900점을 더해 총 1,800점이에요.",
            "두 번째는 <b>2배</b>, 세 번째는 <b>3배</b>…",
          ),
          example(
            "<b>점수 옆 화살표</b>를 누르면",
            card(replay, "1,800점", "3콤보 합계"),
            "점수 옆의 둥근 화살표를 누르면 방금 얻은 점수를 차례별로 볼 수 있어요.",
            "방금 받은 점수를 다시 볼 수 있어요",
          ),
        ],
      },
      {
        topic: "오늘의 판과 별의 위치",
        title: "매일 <em>모두 같은 판</em>으로!",
        note: "자정을 넘겨도 시작한 날에 기록돼요",
        examples: [
          example(
            "같은 날엔 몇 번을 해도 <b>같은 시작</b>",
            '<div class="same-board">' +
              grid(3, nine, { gold: [2, 6] }) +
              "<span>=</span>" +
              grid(3, nine, { gold: [2, 6] }) +
              "</div>",
            "누구나 같은 날에는 동물과 황금칸의 시작 위치가 같아요.",
            "이동 순서·방향과 냥펀치가 같으면",
          ),
          example(
            "<b>별이 가는 칸</b>과 <b>새 동물</b>도 같아요",
            card(squareStar, "힌트·기다리기", "결과에 영향 없음"),
            "같은 순서로 두면 네모팡 별과 새로 떨어지는 동물도 같아요. 힌트를 보거나 기다려도 바뀌지 않아요.",
            "앞선 수가 다르면 바뀔 수 있어요",
          ),
        ],
      },
      {
        topic: "이어하기와 다시하기",
        title: "<em>몇 번이든</em> 도전해요",
        note: "첫 이동이나 냥펀치부터 1회로 세요",
        examples: [
          example(
            "중간에 나갔다가 다시 들어오면",
            card(art(2), "남은 이동 12번", "이어서 도전"),
            "같은 날 같은 계정과 브라우저에서 다시 열면 저장된 판을 이어서 해요.",
            "같은 날, 같은 브라우저에선 <b>이어서!</b>",
          ),
          example(
            "<b>다시하기</b>는 처음부터 새 도전",
            card(restart, "남은 이동 20번", "최고점은 그대로"),
            "다시하기를 누르면 이번 판은 미완료로 남고 이미 쌓은 최고점과 도전 횟수는 유지돼요.",
            "그만둔 판도 도전 횟수에 포함돼요",
          ),
        ],
      },
      {
        topic: "기록·순위와 카톡 공유",
        title: "<em>기록·순위</em>와 카톡 공유",
        note: "끝낸 판 중 최고점으로 순위를 매겨요",
        examples: [
          example(
            "<b>날짜</b>를 눌러 지난 기록도 봐요",
            card(art(5), "모임 순위 · 내 기록", "동점이면 공동 순위"),
            "날짜를 고르면 그날 모임 순위와 내 도전 기록을 볼 수 있어요. 내 기록에는 최근 20판이 나와요.",
            "내 기록은 그날의 최근 20판까지",
          ),
          example(
            "<b>카톡 공유</b>를 누르면",
            card(art(0), "오늘 3회 도전", "최고 12,000점 · 2위"),
            "오늘 도전 횟수와 최고점, 순위를 운동회 단체 채팅방에 보내요. 그림의 숫자는 예시예요.",
            "오늘 기록을 운동회 톡방에 보내요",
          ),
        ],
      },
      {
        topic: "소리와 진동",
        title: "<em>소리와 진동</em> 조절하기",
        note: "오른쪽 위에서 따로 켜고 꺼요",
        examples: [
          example(
            "스피커로 효과음과 피버 음악을 켜요",
            card('<span class="sample-speaker">' + speaker + "<b>!</b></span>", "소리 다시 연결"),
            "스피커에 느낌표가 뜨면 스피커를 한 번 눌러 소리를 다시 연결해요.",
            "느낌표가 뜨면 한 번 더 눌러요",
          ),
          example(
            "휴대폰 그림을 누르면 <b>진동</b> 전환",
            card(vibration, "진동 켜기 · 끄기"),
            "진동을 지원하는 기기와 브라우저에서만 버튼이 보여요.",
            "진동을 지원할 때만 버튼이 보여요",
          ),
        ],
      },
      {
        topic: "선택 취소와 키보드",
        title: "<em>선택 취소</em>와 키보드",
        examples: [
          example(
            "고른 동물을 <b>다시 누르면 취소!</b>",
            pair(grid(2, [0, 2], { pick: [0], point: 0 }), grid(2, [0, 2])),
            "같은 칸을 한 번 더 누르면 선택이 풀려요. 냥펀치도 칸을 고르기 전에 취소할 수 있어요.",
            "냥펀치도 다시 누르면 <b>취소</b>돼요",
          ),
          example(
            "키보드는 <b>방향키</b>로 칸을 찾아요",
            strip([
              ["동물 선택", "Enter"],
              ["바꾸기", "← ↑ ↓ →"],
              ["선택 취소", "Esc"],
            ]),
            "게임판에서 방향키로 칸을 찾고 엔터를 누른 뒤 바꿀 방향을 눌러요. 이스케이프 키를 누르면 선택이 풀려요.",
            "<b>Enter</b>로 고르고 바꿀 방향을 눌러요",
          ),
        ],
      },
    ];
  }
  // Original short cues, synthesized locally. One context and one output bus per game.
  function createMix(ctx, master) {
    const limiter = ctx.createDynamicsCompressor(),
      bus = ctx.createGain();
    limiter.threshold.value = -16;
    limiter.knee.value = 12;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.135;
    master.gain.value = 0.78;
    bus.connect(limiter).connect(master);
    // One soft, short reflection. No feedback loop or persistent audio sources.
    const echo = ctx.createDelay(0.3),
      tail = ctx.createGain(),
      damp = ctx.createBiquadFilter();
    echo.delayTime.value = 0.118;
    tail.gain.value = 0.13;
    damp.type = "lowpass";
    damp.frequency.value = 2800;
    bus.connect(echo).connect(damp).connect(tail).connect(limiter);
    const air = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.55), ctx.sampleRate);
    const noise = air.getChannelData(0);
    for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;

    function output(node, start, duration, volume, pan, attack = 0.006) {
      const amp = ctx.createGain();
      amp.gain.setValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(volume, start + attack);
      amp.gain.exponentialRampToValueAtTime(Math.max(volume * 0.16, 0.0002), start + duration * 0.46);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      if (pan && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        node.connect(amp).connect(p).connect(bus);
      } else node.connect(amp).connect(bus);
    }
    function tone(t, hz, len, level, type = "sine", pan = 0, end = hz) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(hz, t);
      if (end !== hz) osc.frequency.exponentialRampToValueAtTime(end, t + len * 0.68);
      output(osc, t, len, level, pan);
      osc.start(t);
      osc.stop(t + len + 0.012);
    }
    function whoosh(t, lo, hi, len, level, pan = 0) {
      const src = ctx.createBufferSource(),
        filter = ctx.createBiquadFilter();
      src.buffer = air;
      filter.type = "bandpass";
      filter.Q.value = 0.85;
      filter.frequency.setValueAtTime(lo, t);
      filter.frequency.exponentialRampToValueAtTime(hi, t + len * 0.86);
      src.connect(filter);
      output(filter, t, len, level, pan, Math.min(0.042, len * 0.18));
      src.start(t);
      src.stop(t + len + 0.005);
    }
    const notes = [261.63, 329.63, 392, 440, 523.25, 659.25, 784, 880, 1046.5, 1318.51];
    function bell(t, hz, v, pan = 0, length = 0.38) {
      tone(t, hz, length, v, "sine", pan);
      tone(t, hz * 2.008, length * 0.51, v * 0.26, "sine", pan);
      tone(t, hz * 3.016, 0.074, v * 0.11, "sine", pan);
    }
    function riff(t, steps, gap, v, len = 0.39) {
      steps.forEach((n, i) => bell(t + gap * i, notes[n], v, i % 2 ? 0.22 : -0.22, len));
    }
    function hit(t, level) {
      tone(t, 235, 0.22, level, "sine", 0, 62);
      tone(t, 450, 0.075, level * 0.33, "triangle", 0, 125);
      whoosh(t, 1450, 260, 0.125, level * 0.48);
    }
    function cue(kind, { combo = 1, pan = 0, large = false, hot = false, coins = 0, power = 0 } = {}) {
      const t = ctx.currentTime + 0.009;
      switch (kind) {
        case "select":
          tone(t, 470, 0.085, 0.06, "sine", pan, 720);
          break;
        case "slide":
          whoosh(t, 720, 2400, 0.109, 0.072, pan);
          tone(t, 265, 0.095, 0.048, "sine", pan, 416);
          break;
        case "miss":
          tone(t, 342, 0.15, 0.074, "triangle", 0, 211);
          tone(t + 0.067, 220, 0.13, 0.052, "sine", 0, 162);
          break;
        case "hint":
          riff(t, [2, 4], 0.069, 0.07);
          break;
        case "on":
          riff(t, [0, 2, 5], 0.064, 0.094);
          break;
        case "arm":
          tone(t, 246, 0.178, 0.102, "triangle", 0, 495);
          bell(t + 0.092, 784, 0.061);
          break;
        case "punch":
          whoosh(t, 510, 3150, 0.135, 0.14);
          hit(t + 0.134, 0.25);
          tone(t + 0.14, 600, 0.13, 0.08, "sine", 0.25, 142);
          break;
        case "square":
          riff(t, [4, 6, 8], 0.065, 0.074);
          whoosh(t, 920, 3140, 0.24, 0.066, pan);
          break;
        case "burst": {
          const n = Math.min(combo - 1, 6),
            base = notes[n];
          // A round bubble attack leads the bell by the length of the animal's reaction.
          tone(t, base * 0.65, 0.12, 0.086, "sine", pan, base * 1.36);
          tone(t + 0.046, base * 0.85, 0.12, 0.068, "sine", -pan, base * 1.75);
          const impact = t + 0.165;
          if (large || power) hit(impact, 0.181);
          else tone(impact, 214, 0.14, 0.107, "sine", 0, 95);
          whoosh(impact, 3600, 850, 0.102, 0.084);
          bell(impact, notes[n + 1], 0.147, pan);
          if (combo > 1 || hot) bell(impact + 0.056, notes[n + 3], 0.078, -pan);
          if (hot) tone(impact, 196, 0.25, 0.078, "triangle");
          if (coins) riff(impact + 0.101, [7, 9], 0.052, 0.062);
          if (power === 1 || power === 2) {
            const sign = power === 1 ? 1 : -1;
            whoosh(t + 0.085, 460, 4800, 0.31, 0.165, -0.56 * sign);
            tone(impact, 310, 0.193, 0.088, "sine", 0.56 * sign, 1220);
          } else if (power === 3) {
            whoosh(impact, 720, 130, 0.396, 0.23);
            tone(impact, 116, 0.358, 0.152, "sine", 0, 43);
          } else if (power === 4) riff(impact, [2, 4, 5, 6, 8], 0.044, 0.073);
          break;
        }
        case "reward":
          riff(t, [4, 5, 6], 0.072, 0.079);
          break;
        case "stage":
          riff(t, [0, 2, 4, 6, 5, 8], 0.083, 0.111);
          bell(t + 0.415, 523.25, 0.11, 0, 0.7);
          break;
        case "final":
          riff(t, [0, 1, 2, 4], 0.098, 0.116);
          riff(t + 0.48, [2, 5, 6, 8], 0.089, 0.111, 0.66);
          [130.81, 196, 261.63].forEach((f, i) => tone(t + i * 0.28, f, 0.56, 0.091, "triangle"));
          break;
      }
    }
    return {
      play(kind, options) {
        try {
          cue(kind, options);
        } catch {
          // A single bad source or panner must not tear down the music and output.
          // If even a plain tone fails, let the output recovery path take over.
          tone(ctx.currentTime + 0.01, 660, 0.13, 0.055);
        }
      },
      disconnect: () => limiter.disconnect(),
    };
  }
  // Magical Sun (short loop) by Filippo Vicarelli / PlayOnLoop, CC BY 4.0.
  // Source and conversion credit are in the guide and the WAV metadata.
  async function loadFeverMusic(ctx, url) {
    const response = await fetch(url, { signal: AbortSignal.timeout?.(12000) });
    if (!response.ok) throw new Error("Fever music unavailable");
    return ctx.decodeAudioData(await response.arrayBuffer());
  }
  function startMusic(ctx, master, song) {
    const source = ctx.createBufferSource(),
      level = ctx.createGain(),
      now = ctx.currentTime;
    source.buffer = song;
    source.loop = true;
    source.connect(level).connect(master);
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(0.17, now + 0.06);
    source.start();
    return {
      stop(fade) {
        if (!fade) {
          level.disconnect();
          source.stop();
          return;
        }
        const t = ctx.currentTime;
        const volume = level.gain.value;
        level.gain.cancelScheduledValues(t);
        level.gain.setValueAtTime(volume, t);
        level.gain.setTargetAtTime(0, t, 0.044);
        source.stop(t + 0.2);
      },
    };
  }
  function gameSound(field, key, signal, musicUrl) {
    const button = field.querySelector("#pd-sound");
    const ios =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let enabled = true,
      explicitOn = false,
      asleep = document.hidden;
    let audio, master, mix, queued, waking, watchdog, pendingCheck;
    let cycled = false;
    let epoch = 0,
      mediaSession = null;
    // The default stays non-exclusive. Restore a player's explicit ON choice
    // only during gameplay input, never just because the page became visible.
    function mediaPlayback(on) {
      if (!ios) return;
      try {
        if (on) {
          const session = navigator.audioSession;
          if (session?.type !== "auto") return;
          session.type = "playback";
          mediaSession = session;
        } else if (mediaSession?.type === "playback") {
          mediaSession.type = "auto";
        }
      } catch {
        // Older iOS browsers only support the normal Web Audio path.
      } finally {
        if (!on) mediaSession = null;
      }
    }
    function prime(ctx) {
      // Start a single silent frame synchronously inside the touch, before resume() settles.
      const frame = ctx.createBufferSource();
      frame.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      frame.connect(master);
      frame.start();
    }
    try {
      const preference = localStorage.getItem(key);
      enabled = preference !== "off";
      explicitOn = preference === "on";
    } catch {}
    function display(waiting = false) {
      button.setAttribute("aria-pressed", String(enabled));
      button.classList.toggle("waiting", waiting);
      button.title = waiting
        ? "소리 다시 연결 · 스피커를 눌러 주세요"
        : enabled
          ? "효과음과 피버 음악 끄기"
          : "효과음과 피버 음악 켜기";
      button.setAttribute("aria-label", waiting ? button.title : "효과음과 피버 음악");
      button
        .querySelector("#pd-wave")
        .setAttribute("d", enabled ? "M16 8Q20 12 16 16M19 5Q26 12 19 19" : "M17 10L22 15M17 15L22 10");
    }
    const active = () => enabled && !asleep && !document.hidden && !signal.aborted;
    let musicPromise,
      retryMusicAt = 0;
    // Warm the single local loop when sound first plays. A missing file must
    // never interrupt effects or force the output to reconnect.
    function music(ctx) {
      if (performance.now() < retryMusicAt) return Promise.resolve(null);
      return (musicPromise ??= loadFeverMusic(ctx, musicUrl).catch(() => {
        musicPromise = null;
        retryMusicAt = performance.now() + 6000;
        return null;
      }));
    }
    let feverActive = false,
      armedMusic = false,
      startingMusic = false,
      track;
    const panels = [...field.parentElement.querySelectorAll("dialog")];
    function canPlayMusic() {
      return (
        active() &&
        armedMusic &&
        feverActive &&
        audio?.state === "running" &&
        mix &&
        !waking &&
        !field.hidden &&
        !panels.some((p) => p.open)
      );
    }
    function stopMusic(fade = false) {
      try {
        track?.stop(fade);
      } catch {}
      track = null;
    }
    function syncMusic() {
      if (!canPlayMusic()) return stopMusic(true);
      if (track || startingMusic) return;
      startingMusic = true;
      music(audio)
        .then((song) => {
          if (!song || !canPlayMusic()) return;
          track = startMusic(audio, master, song);
          watchClock(audio, true);
        })
        .catch(() => stopMusic())
        .finally(() => {
          startingMusic = false;
        });
    }
    const panelChanges = new MutationObserver(syncMusic);
    for (const panel of panels) panelChanges.observe(panel, { attributes: true, attributeFilter: ["open"] });
    signal.addEventListener("abort", () => panelChanges.disconnect(), { once: true });
    function clearOutput() {
      stopMusic();
      clearTimeout(watchdog);
      watchdog = waking = queued = pendingCheck = null;
      // Disconnect scheduled notes before suspension so they cannot play on return.
      try {
        mix?.disconnect();
      } catch {}
      mix = null;
    }
    function release() {
      clearOutput();
      cycled = false;
      const old = audio;
      audio = master = null;
      if (old) old.onstatechange = null;
      if (old && old.state !== "closed") {
        try {
          old.close().catch(() => {});
        } catch {}
      }
    }
    function recover(ctx, retry) {
      if (audio !== ctx || !active()) return;
      const recent = queued;
      release();
      if (retry) {
        queued = recent;
        wake(false);
      } else {
        mediaPlayback(false);
        display(true);
      }
    }
    // A visible iPhone can still report "running" when its audio clock stalls.
    // Try restarting the existing, gesture-authorized output before replacing it.
    async function restartClock(ctx, cue) {
      clearOutput();
      cycled = true;
      queued = cue;
      const reset = (waking = { cycling: true });
      const current = () => active() && audio === ctx && waking === reset;
      watchdog = setTimeout(() => {
        if (current()) recover(ctx, true);
      }, 1200);
      try {
        await ctx.suspend();
        if (!current()) return;
        await ctx.resume();
        if (current()) ready(ctx, true);
      } catch {
        if (current()) recover(ctx, true);
      }
    }
    function watchClock(ctx, retry, interval = 400) {
      if (watchdog || waking || !active() || audio !== ctx) return;
      const start = ctx.currentTime;
      watchdog = setTimeout(() => {
        watchdog = null;
        if (audio !== ctx || !active() || waking) return;
        const cue = pendingCheck;
        pendingCheck = null;
        if (ctx.currentTime > start && ctx.state === "running") {
          cycled = false;
          // Only keep checking while an actual music loop is playing.
          if (track) watchClock(ctx, true, 750);
          return;
        }
        if (ios && retry && !cycled && ctx.state === "running") {
          restartClock(ctx, cue);
          return;
        }
        if (ctx.state === "running") queued = cue;
        recover(ctx, retry);
      }, interval);
    }
    function ready(ctx, retry) {
      if (!active() || audio !== ctx || ctx.state !== "running") return;
      if (waking) {
        clearTimeout(watchdog);
        watchdog = waking = null;
      }
      try {
        if (!mix) {
          mix = createMix(ctx, master);
          if (!feverActive) music(ctx);
        }
        const cue = queued;
        // A direct touch must outlive the 400/750ms clock probe. Never replay
        // old cascades or a collection of notes after the device recovers.
        const maxAge = ["select", "hint", "arm", "on"].includes(cue?.name) ? 1200 : 400;
        if (cue && performance.now() - cue.at < maxAge) {
          pendingCheck = cue;
          mix.play(cue.name, cue.options);
        }
        queued = null;
        if (feverActive && !track) syncMusic();
        if (button.classList.contains("waiting")) display();
        watchClock(ctx, retry);
      } catch {
        recover(ctx, retry);
      }
    }
    function wake(retry = true, gesture = false) {
      if (!active() || waking?.cycling) return;
      try {
        if (audio?.state === "closed") {
          const cue = queued;
          release();
          queued = cue;
        }
        if (!audio) {
          const Audio = window.AudioContext || window.webkitAudioContext;
          audio = new Audio({ latencyHint: "interactive" });
          master = audio.createGain();
          master.connect(audio.destination);
          audio.onstatechange = (event) => {
            if (event.target !== audio || !active() || waking?.cycling) return;
            if (waking && audio.state === "running") ready(audio, waking.retry);
            else if (ios && !waking) {
              if (audio.state === "interrupted" || audio.state === "suspended") {
                // An interruption while playing is not necessarily an app switch.
                // Keep the user's output and drop only unfinished notes.
                const resume = audio.state === "suspended" && armedMusic && mix && !cycled;
                epoch++;
                clearOutput();
                if (resume) {
                  cycled = true;
                  wake();
                } else display(true);
              } else if (audio.state === "running" && !mix && armedMusic) {
                ready(audio, true);
              }
            }
          };
        }
        const ctx = audio;
        if (ios && gesture) {
          try {
            prime(ctx);
          } catch {
            /* resume can work without a silent frame */
          }
        }
        if (ctx.state === "running") return ready(ctx, retry);
        if (ios && gesture && ctx.state === "interrupted" && !waking) {
          restartClock(ctx, queued);
          return;
        }
        if (waking && !gesture) return;
        // A touch can authorize a pending resume. Repeated taps must not extend the timeout.
        if (!waking) {
          waking = { retry };
          clearTimeout(watchdog);
          watchdog = setTimeout(() => {
            if (audio !== ctx || !waking) return;
            if (ctx.state === "running") ready(ctx, retry);
            else recover(ctx, retry);
          }, 1200);
        }
        const attempt = (waking.latest = {});
        ctx
          .resume()
          .then(() => {
            if (waking?.latest === attempt) ready(ctx, waking.retry);
          })
          .catch(() => {
            if (waking?.latest === attempt) recover(ctx, waking.retry);
          });
      } catch {
        release();
        mediaPlayback(false);
        display(true);
      }
    }
    function play(name, options) {
      if (!active()) return;
      queued = { name, options, at: performance.now() };
      wake(true, name === "on");
    }
    function endSession() {
      armedMusic = false;
      epoch++;
      release();
      mediaPlayback(false);
    }
    function pause(event) {
      asleep = true;
      armedMusic = false;
      if (ios && event?.type === "pagehide") return endSession();
      epoch++;
      clearOutput();
      cycled = false;
      if (audio && (audio.state === "running" || audio.state === "interrupted")) {
        try {
          audio.suspend().catch(() => {});
        } catch {}
      }
      mediaPlayback(false);
    }
    function restore() {
      // iOS needs a real touch after an app switch. Keep the authorized
      // context suspended instead of throwing it away on each brief blur.
      if (document.hidden || ios) return;
      asleep = false;
      if (audio) wake();
    }
    button.onclick = () => {
      const reconnect = enabled && button.classList.contains("waiting");
      enabled = reconnect || !enabled;
      explicitOn = enabled;
      try {
        localStorage.setItem(key, enabled ? "on" : "off");
      } catch {}
      display();
      if (enabled) {
        if (!document.hidden) asleep = false;
        armedMusic = active();
        if (active()) mediaPlayback(true);
        play("on");
      } else endSession();
    };
    const playControls = ".board, .punch, .tip, .score-replay";
    const gesture = (e) => {
      if (e.target.closest("#pd-sound") || !enabled || document.hidden) return;
      const gameInput = e.target.closest(playControls);
      if (ios) {
        if (!gameInput || !e.isTrusted) return;
        // A touchend/click from the move that was interrupted may still arrive
        // after pageshow. Wait for a new press, key, or accessibility click.
        if (asleep && e.type !== "keydown" && !(e.type === "click" && e.detail === 0)) return;
        asleep = false;
        if (explicitOn && !mediaSession) mediaPlayback(true);
      }
      if (gameInput && !armedMusic) {
        armedMusic = true;
        if (feverActive) syncMusic();
      }
      const firstTouch = ios && !audio && gameInput;
      if (
        (audio?.state !== "running" || !mix) &&
        (firstTouch || audio || button.classList.contains("waiting"))
      )
        wake(true, true);
    };
    if (ios) {
      field.addEventListener(
        "pointerdown",
        (e) => {
          if (e.isTrusted && !document.hidden && e.target.closest(playControls)) asleep = false;
        },
        { capture: true, passive: true, signal },
      );
    }
    for (const type of ["pointerup", "touchend", "keydown", "click"]) {
      field.addEventListener(type, gesture, { capture: true, passive: true, signal });
    }
    document.addEventListener("visibilitychange", () => (document.hidden ? pause() : restore()), { signal });
    window.addEventListener("pagehide", pause, { signal });
    if (ios) window.addEventListener("blur", pause, { signal });
    window.addEventListener("pageshow", restore, { signal });
    window.addEventListener("focus", restore, { signal });
    signal.addEventListener("abort", endSession, { once: true });
    display();
    return {
      play,
      fever(on) {
        if (feverActive === on) return;
        feverActive = on;
        syncMusic();
      },
      // Animation steps may finish after an app switch or mute. Never replay that turn.
      turn() {
        const started = epoch;
        return (name, options) => {
          if (epoch === started) play(name, options);
        };
      },
    };
  }
  const flame =
    '<svg class="flame" viewBox="0 0 36 42" aria-hidden="true"><path d="M16 2C18 13 4 15 4 26c0 8 6 14 14 14s14-6 14-14c0-5-2-10-6-13 0 5-2 7-4 7 3-7 0-14-6-18Z" fill="#ff5528" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><path d="M17 15c0 8-8 9-8 15 0 5 4 8 9 8s9-4 9-9c0-3-1-5-3-7 0 3-2 4-3 4 1-5-1-8-4-11Z" fill="#ffda38"/><path d="M19 25c0 4-5 4-5 9 0 2 2 4 4 4 3 0 5-2 5-5s-2-6-4-8Z" fill="#fffde3"/></svg>';
  const markup = `<div id="pang-day">
<div class="mast">
<button class="return" type="button" aria-label="대기실로 돌아가기">‹ 대기실</button>
<h2>동물<span>팡</span></h2>
<div class="fever-heading" aria-hidden="true">${flame}피버 타임</div>
<div class="feedback-controls">
<button class="sound" type="button" id="pd-vibration" aria-label="진동" aria-pressed="false" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7.5" y="3" width="9" height="18" rx="2"/><path d="M11 18h2"/><path class="shake" d="M4.5 7Q2.5 12 4.5 17M19.5 7Q21.5 12 19.5 17M1.5 9Q.5 12 1.5 15M22.5 9Q23.5 12 22.5 15"/><path class="no-shake" d="M3 3l18 18"/></svg></button>
<button class="sound" type="button" id="pd-sound" aria-label="효과음" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9H7L13 4V20L7 15H3Z"/><path id="pd-wave" d="M17 10L22 15M17 15L22 10"/></svg></button>
</div>
</div>
<div class="recordbar">
  <span class="daily">오늘의 기록</span>
  <button class="restart" type="button" aria-haspopup="dialog" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4v6h-6M20 10a8.5 8.5 0 1 0 .2 4"/></svg>다시하기</button>
  <button class="ranks" type="button">기록·순위 ›</button>
</div>
<div class="dash">
<div><span>남은 이동</span><b id="pd-left">20</b></div>
<div class="score-cell"><span>점수<i class="multiplier">2배</i></span><b id="pd-score">0</b><button type="button" class="score-replay" disabled aria-label="직전 득점 다시 보기" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5v6h6M4 11a8 8 0 1 1 2 7M12 8v5l3 1"/></svg></button></div>
<div><span>최대 콤보</span><b id="pd-combo">0</b></div>
</div>
<div class="arena">
<div class="power-tip" role="status" hidden></div>
<div class="status">
<div class="goal"><span class="coin" aria-hidden="true">✦</span><span class="stage">황금칸 1단계</span><b>0 / 6</b></div>
<div class="fever"><div class="flames" aria-hidden="true">${flame.repeat(3)}</div><span>피버</span><div class="gauge" role="progressbar" aria-label="피버 충전" aria-valuemin="0" aria-valuemax="30" aria-valuenow="0"><i></i></div></div>
</div>
<div class="court"><div class="board" role="group" aria-label="동물 맞추기 7열 9행"></div><div class="fx" aria-hidden="true"></div><div class="payoff celebrating" hidden>
  <div class="fever-alert"><strong>${flame}피버 타임!${flame}</strong><span></span></div>
  <div class="pay-top"><div class="pay-face"></div><div><span class="pay-name"></span><b class="pay-points"></b></div></div>
  <div class="pay-detail" hidden></div>
  <div class="pay-list" hidden></div>
  <button type="button" class="dismiss" hidden>닫기</button>
</div></div>
<div class="cover" hidden><section class="finish" role="dialog" aria-label="한 판 결과">
<div class="result-art" aria-hidden="true"></div>
<h3>경기 종료!</h3><strong></strong><p></p><span class="last-score"></span><div class="standings" role="status"></div>
<div class="actions"><button class="history" type="button">기록·순위</button><button class="share" type="button" disabled>카톡 공유</button></div>
<button type="button" class="again">한 판 더</button>
</section></div>
<dialog class="manual" aria-label="동물팡 놀이 방법">
  <div class="helpbox">
    <header><b>놀이 방법 <span class="lesson-count"></span></b>
      <label class="lesson-menu">목차<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg><select aria-label="놀이 방법 목차"></select></label>
      <button type="button" class="got">닫기<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19"/></svg></button></header>
    <div class="lesson-steps" aria-hidden="true"></div>
    <div class="lesson-content" aria-live="polite" aria-atomic="true"></div>
    <footer><button type="button" class="lesson-back">이전</button><button type="button" class="lesson-next">다음</button></footer>
  </div>
</dialog>
</div>
<div class="bottom">
<button class="punch" type="button" aria-pressed="false" aria-label="냥펀치 한 번, 원하는 곳을 중심으로 3칸씩 폭발"><span><svg viewBox="0 0 32 30" aria-hidden="true"><ellipse cx="5" cy="12" rx="4" ry="5" transform="rotate(-20 5 12)"/><ellipse cx="12" cy="6" rx="4" ry="5"/><ellipse cx="21" cy="6" rx="4" ry="5"/><ellipse cx="28" cy="12" rx="3.6" ry="5" transform="rotate(22 28 12)"/><path d="M5 24Q5 20 11 16C14 10 19 10 22 16Q28 20 28 24Q28 31 19 28L15 27Q5 31 5 24"/></svg><b>냥펀치</b></span></button>
<div class="msg" role="status" aria-live="polite">밀어서 같은 동물 3마리!</div>
<button class="tip" type="button" id="pd-hint" aria-label="힌트"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#ffd557" d="M9 17C9 14 5 14 5 9A7 7 0 1 1 19 9C19 14 15 14 15 17Z"/><path d="M10 21H14M12 16V11M10 9L12 11L14 9"/></svg></button>
<button class="guide" type="button" aria-haspopup="dialog" aria-label="놀이 방법"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9 9a3 3 0 1 1 4 3q-1 .35-1 2M12 17h.01"/></svg></button>
</div>
<dialog class="ranking" aria-label="동물팡 기록과 순위">
  <div class="rank-frame">
    <header class="rank-head">
      <h3><svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#0e2a3a" stroke-width="2.2" stroke-linejoin="round" fill="#ffb930"><path d="M11 8H3q0 13 11 13M29 8h8q0 13-11 13M17 22v9h6v-9M12 30h16v6H12z"/><path d="M9 4h22q0 21-11 21T9 4Z" fill="#ffdf56"/></g><path fill="#cd560c" d="m20 7 2 4 4 .6-3 3 .8 4.4-3.8-2-3.8 2 .8-4.4-3-3 4-.6z"/></svg>기록과 <span>순위</span></h3>
      <button type="button" class="rank-refresh" aria-label="기록 새로고침"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4v6h-6M20 10a8.5 8.5 0 1 0 .2 4"/></svg></button>
      <button type="button" class="close" autofocus>닫기<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19"/></svg></button>
    </header>
    <div class="days">
      <button type="button" class="prev" aria-label="전날"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>
      <label class="rank-calendar">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M4 10h16M8 15h2m4 0h2"/></svg>
        <span></span><input type="date" aria-label="기록 날짜">
      </label>
      <button type="button" class="next" aria-label="다음 날"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
      <button type="button" class="rank-today" hidden>오늘</button>
    </div>
    <p class="rank-status" role="status"></p>
    <div class="rank-scroll">
      <section class="rank-card" aria-label="내 기록 요약">
        <div class="rank-copy">
          <div class="rank-label"><b></b><span></span></div>
          <strong class="rank-best"></strong>
          <p class="rank-gap"></p>
        </div>
        <div class="rank-cat celebrating" aria-hidden="true">
          <svg viewBox="0 0 100 100" class="rank-sparks"><path fill="#ffe058" d="M9 25Q8 34 1 35q7 1 8 10 1-9 8-10-7-1-8-10M89 9q-1 7-6 8 5 1 6 8 1-7 6-8-5-1-6-8"/><path fill="#76e9cc" d="M18 9h5v10h-5zM85 37h10v5H85z" transform="rotate(-18 50 35)"/><circle fill="white" cx="9" cy="65" r="2.8"/><circle fill="#ff8657" cx="73" cy="11" r="3.5"/></svg>
          ${art(0)}
          <svg class="rank-crown" viewBox="0 0 60 40"><path d="M10 33 3 8l17 8L30 2l10 14 17-8-7 25z" fill="#ffdf55" stroke="#0e2a3a" stroke-width="3" stroke-linejoin="round"/><path stroke="#f19c28" stroke-width="5" stroke-linecap="round" d="M13 29h34"/><circle fill="#f3612a" cx="30" cy="19" r="4"/></svg>
          <i></i><i></i>
        </div>
      </section>
      <div class="rank-switch" role="group" aria-label="기록 보기">
        <button class="rank-group" type="button" aria-pressed="true" aria-controls="pang-ranks">모임 순위 <span></span></button>
        <button class="rank-personal" type="button" aria-pressed="false" aria-controls="pang-attempts">내 기록</button>
      </div>
      <div id="pang-ranks"><ol class="scores" aria-label="최고점 순위"></ol></div>
      <div id="pang-attempts" hidden><p class="attempt-count"></p><ol class="mine" aria-label="최근 20판"></ol></div>
    </div>
    <footer class="rank-footer" hidden><button class="share" type="button">카톡 공유</button></footer>
  </div>
</dialog>
</div>
<dialog class="restart-box" aria-labelledby="restart-title" aria-describedby="restart-note">
  <h3 id="restart-title">처음부터 다시 할까요?</h3>
  <p id="restart-note">이번 판은 미완료로 남아요.<br>최고 기록과 도전 횟수는 그대로예요.</p>
  <p class="restart-status" role="status" hidden></p>
  <div class="restart-actions">
    <button type="button" class="resume" autofocus>계속하기</button>
    <button type="button" class="confirm-restart">다시하기</button>
  </div>
</dialog>
<div class="loading"><span role="status">오늘의 동물팡을 준비하고 있어요.</span><button class="retry" hidden>다시 연결</button><button class="exit">대기실</button></div>`;
  const formatDay = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const yesterday = (day, today) => Date.parse(today) - Date.parse(day) === 86400000;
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
  function rankElement(tag, className, value) {
    const el = document.createElement(tag);
    el.className = className;
    if (value != null) el.textContent = value;
    return el;
  }
  function scoreRow(entry, nickname) {
    const self = entry.nickname === nickname;
    const row = rankElement("li", "score-row" + (self ? " self" : ""));
    const rank = rankElement("span", "position");
    if (entry.tied) rank.append(rankElement("small", "tie", "공동"));
    const medal = entry.place >= 1 && entry.place <= 3;
    if (medal) rank.dataset.medal = entry.place;
    rank.append(rankElement("b", "", entry.place ? entry.place + (medal ? "" : "위") : "—"));
    rank.setAttribute("aria-label", entry.place ? place(entry) : "순위 없음");
    // Keep a member's animal when another score changes the order.
    const animal = [...entry.nickname].reduce((n, ch) => (n * 31 + ch.codePointAt(0)) % 257, 0) % 6;
    const pet = rankElement("i", "pet p" + animal);
    pet.setAttribute("aria-hidden", "true");
    const info = rankElement("div", "score-info");
    const name = rankElement("b", "", entry.nickname);
    if (self) name.append(rankElement("span", "me", "나"));
    info.append(name, rankElement("small", "", number(entry.tries) + "회 도전"));
    row.append(
      rank,
      pet,
      info,
      rankElement(
        "strong",
        entry.best ? "points" : "incomplete",
        entry.best ? number(entry.best) + "점" : "미완료",
      ),
    );
    return row;
  }
  function attemptRow(item, best) {
    const top = item.score && item.score === best;
    const row = rankElement("li", "attempt" + (top ? " top-run" : ""));
    const title = rankElement("b", "", item.attempt + "번째");
    if (top) title.append(rankElement("span", "best-tag", "최고"));
    row.append(
      title,
      rankElement(
        "strong",
        item.score ? "points" : "incomplete",
        item.score ? number(item.score) + "점" : "미완료",
      ),
    );
    if (item.score) {
      const details = ["최대 " + item.combo + "콤보"];
      if (item.gold != null) details.push("황금칸 " + item.gold + "개");
      if (item.fevers != null) details.push("피버 " + item.fevers + "회");
      row.append(rankElement("small", "", details.join(" · ")));
    }
    return row;
  }
  // Compare distinct scores. After a tie the server may skip a rank number.
  function rankGap({ people, mine, day, today }) {
    if (!mine?.best) return day === today ? "한 판을 마치면 순위에 올라요" : "다른 날짜도 살펴보세요";
    if (mine.place === 1 && mine.tied)
      return people.filter((p) => p.place === 1).length + "명이 함께 1위예요!";
    const higher = people.filter((p) => p.best > mine.best).at(-1);
    if (higher) return higher.place + "위와 " + number(higher.best - mine.best) + "점 차이";
    const runnerUp = people.find((p) => p.best && p.best < mine.best);
    if (runnerUp) return runnerUp.place + "위보다 " + number(mine.best - runnerUp.best) + "점 앞서요!";
    return number(mine.tries) + "회 도전 · 1위 축하해요!";
  }
  // Sample rendered tiles without consuming the daily game's random sequence.
  function idlePets(field, board, cover, motion, signal, quiet) {
    const root = field.parentElement;
    const active = [],
      previous = new Set();
    let timer,
      cleanup,
      away = false;
    const allowed = () =>
      !signal.aborted &&
      !away &&
      !document.hidden &&
      !motion.matches &&
      board.isConnected &&
      !field.hidden &&
      cover.hidden &&
      !root.querySelector("dialog[open]");
    function clearPets() {
      clearTimeout(cleanup);
      for (const pet of active) pet.classList.remove("idling");
      active.length = 0;
    }
    function pause() {
      clearTimeout(timer);
      timer = null;
      clearPets();
    }
    function schedule() {
      if (!allowed()) return pause();
      if (!timer) timer = setTimeout(show, 5000 + Math.floor(Math.random() * 5001));
    }
    function show() {
      timer = null;
      if (!allowed()) return pause();
      if (quiet() && !board.querySelector(".suggest")) {
        const tiles = [...board.querySelectorAll(".tile:not(.gold, .power, .reacting, .aim)")];
        const count = Math.min(tiles.length, 5 + Math.floor(Math.random() * 6));
        const others = tiles.filter((tile) => !previous.has(tile));
        const choices = others.length >= count ? others : tiles;
        previous.clear();
        for (let i = 0; i < count; i++) {
          const [tile] = choices.splice(Math.floor(Math.random() * choices.length), 1);
          previous.add(tile);
          const pet = tile.querySelector(".pet");
          active.push(pet);
          pet.classList.add("idling");
        }
        // Cleaning up the longest animation must not extend the interval between starts.
        if (active.length) cleanup = setTimeout(clearPets, 800);
      }
      schedule();
    }
    const observer = new MutationObserver(schedule);
    for (const node of [field, cover, ...root.querySelectorAll("dialog")])
      observer.observe(node, { attributes: true, attributeFilter: ["hidden", "open"] });
    for (const type of ["pointerdown", "keydown", "click"])
      root.addEventListener(type, clearPets, { capture: true, passive: true, signal });
    const leave = () => {
      away = true;
      pause();
    };
    const resume = () => {
      away = false;
      schedule();
    };
    window.addEventListener("pagehide", leave, { signal });
    window.addEventListener("blur", leave, { signal });
    window.addEventListener("pageshow", resume, { signal });
    window.addEventListener("focus", resume, { signal });
    document.addEventListener("visibilitychange", schedule, { signal });
    motion.addEventListener("change", schedule, { signal });
    signal.addEventListener(
      "abort",
      () => {
        observer.disconnect();
        pause();
      },
      { once: true },
    );
    schedule();
  }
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
      restart = $(".restart"),
      restartBox = $(".restart-box"),
      confirmRestart = $(".confirm-restart"),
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
      armed = false;
    let saved = false,
      pending = false,
      sharing = false,
      failed = false,
      view = 0,
      restartView = 0,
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
      if (restartBox.open) restartBox.close();
      if (manual.open) manual.close();
      hideAward();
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
    async function request(action = "board", day = null, id = null, stats = null) {
      // Saves and shares use keepalive. Bound our wait even if the transport ignores
      // cancellation, without cancelling a write when the player closes the tab.
      const read = action === "board" ? new AbortController() : null;
      const cancelRead = () => read.abort();
      if (read) lifetime.signal.addEventListener("abort", cancelRead, { once: true });
      let timer;
      try {
        const deadline = new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error("timeout"));
            read?.abort();
          }, 11000);
        });
        return await Promise.race([api.request(action, day, id, stats, read?.signal), deadline]);
      } finally {
        clearTimeout(timer);
        if (read) lifetime.signal.removeEventListener("abort", cancelRead);
      }
    }
    function begin(seed, previous) {
      const restored =
        previous?.day === server.day &&
        typeof previous.id === "string" &&
        previous.id.length > 0 &&
        core.restore(seed, previous.moves);
      engine = restored || core.create(seed);
      game = engine.game;
      run = restored ? previous : { id: crypto.randomUUID(), day: server.day, moves: [] };
      saved = false;
      failed = false;
      pending = false;
      sharing = false;
      persist();
      reset();
      renderSummary();
    }
    const carrying = () => run.day !== server.today;
    function carryInto(today) {
      if (!run.moves.length || !yesterday(run.day, today) || (!game.left && saved)) return false;
      clock = formatDay();
      server = { ...server, today, status: "unavailable" };
      clearTimeout(pollTimer);
      renderSummary();
      return true;
    }
    function needsNewDay() {
      const today = formatDay();
      if (today === clock || (clock && carryInto(today))) return false;
      if (!locked && loading.hidden) load();
      return true;
    }
    async function load(fresh = false) {
      sound.fever(false);
      const n = ++loadId;
      revision++;
      view++;
      clearTimeout(pollTimer);
      clearInterval(stopTimer);
      field.hidden = true;
      loading.hidden = false;
      $(".retry").hidden = true;
      if (dialog.open) dialog.close();
      if (restartBox.open) restartBox.close();
      if (manual.open) manual.close();
      $(".loading span").textContent = "오늘의 동물팡을 준비하고 있어요.";
      try {
        const requested = formatDay();
        let data = await request();
        // A board response sent just before midnight can arrive after the date changes.
        if (requested !== formatDay() && data.today === requested) data = await request();
        if (!valid() || n !== loadId) return;
        if (data.day !== data.today || data.seed !== Number(data.day.replaceAll("-", "")))
          throw Error("seed");
        const previous = fresh === true ? null : read();
        const observed = formatDay();
        if (
          previous?.moves?.length &&
          yesterday(previous.day, data.today) &&
          typeof previous.id === "string" &&
          core.restore(Number(previous.day.replaceAll("-", "")), previous.moves)
        ) {
          const prior = await request("board", previous.day, previous.id);
          if (!valid() || n !== loadId) return;
          if (
            prior.resumable &&
            prior.day === previous.day &&
            prior.today === data.today &&
            prior.seed === Number(previous.day.replaceAll("-", ""))
          )
            data = prior;
        }
        server = data;
        clock = observed;
        begin(data.seed, previous);
        field.hidden = false;
        loading.hidden = true;
        if (run.moves.length && (!carrying() || !game.left)) syncRun();
        else scheduleStatus();
        stopTimer = setInterval(() => {
          if (valid() && !locked && !document.hidden) needsNewDay();
        }, 15000);
      } catch (e) {
        if (!valid() || n !== loadId) return;
        $(".loading span").textContent =
          e.message === "account" ? "게임방에 다시 로그인해 주세요." : "오늘의 판을 불러오지 못했어요.";
        $(".retry").hidden = false;
      }
    }
    $(".retry").onclick = load;
    const rankScroll = $(".rank-scroll");
    function showAttempts(personal) {
      $("#pang-ranks").hidden = personal;
      $("#pang-attempts").hidden = !personal;
      $(".rank-group").setAttribute("aria-pressed", String(!personal));
      $(".rank-personal").setAttribute("aria-pressed", String(personal));
      rankScroll.scrollTop = 0;
    }
    $(".rank-group").onclick = () => showAttempts(false);
    $(".rank-personal").onclick = () => showAttempts(true);
    function setRankDate(d, first) {
      date.max = server.today;
      date.min = first || "";
      date.value = d;
      $(".prev").disabled = d <= date.min;
      $(".next").disabled = d >= date.max;
      $(".rank-today").hidden = d === server.today;
      const [year, month, day] = d.split("-").map(Number);
      const weekday = "일월화수목금토"[new Date(year, month - 1, day).getDay()];
      const prefix =
        d === server.today ? "오늘 · " : year !== Number(server.today.slice(0, 4)) ? year + "년 " : "";
      $(".rank-calendar span").textContent = prefix + month + "월 " + day + "일 (" + weekday + ")";
    }
    function drawRank(data) {
      const { people, mine, history } = data;
      setRankDate(data.day, data.first);
      const today = data.day === server.today;
      $(".rank-status").textContent = "";
      $(".rank-card").classList.toggle("winner", mine?.place === 1);
      $(".rank-card").classList.toggle("unranked", !mine?.best);
      $(".rank-card").classList.toggle("wide-score", mine?.best >= 10000000);
      $(".rank-label b").textContent = mine?.best
        ? place(mine)
        : mine
          ? number(mine.tries) + "회 도전"
          : "내 기록";
      $(".rank-label span").textContent = mine?.best ? "내 최고점" : "";
      $(".rank-best").textContent = mine?.best
        ? number(mine.best) + "점"
        : today
          ? "첫 완주에 도전!"
          : "완주 기록이 없어요";
      $(".rank-gap").textContent = rankGap(data);
      $(".rank-group span").textContent = number(people.length) + "명";
      const scores = $(".scores");
      scores.replaceChildren(...people.map((entry) => scoreRow(entry, api.nickname)));
      if (!people.length)
        scores.append(
          rankElement(
            "li",
            "rank-empty",
            today ? "오늘의 첫 주인공이 되어 보세요!" : "이날은 참여한 회원이 없어요.",
          ),
        );
      const attempts = $(".mine");
      $(".attempt-count").textContent = history.length
        ? "총 " +
          number(mine.tries) +
          "회 도전 · " +
          number(mine.finished ?? history.filter((h) => h.score).length) +
          "회 완주" +
          (mine.tries > history.length ? " (최근 " + history.length + "판)" : "")
        : "";
      attempts.replaceChildren(...history.map((item) => attemptRow(item, mine.best)));
      if (!history.length)
        attempts.append(
          rankElement("li", "rank-empty", today ? "첫 도전이 여기에 남아요." : "이날은 도전 기록이 없어요."),
        );
      rankScroll.hidden = false;
      $(".rank-footer").hidden = carrying() || !today || !mine?.best;
      renderSummary();
    }
    function renderRestart() {
      restart.lastChild.textContent = carrying() ? "오늘 판" : "다시하기";
      restart.hidden = !game.left;
      restart.disabled = locked || !run.moves.length || !game.left || sharing;
      if (!restartBox.open) return;
      const status = $(".restart-status");
      status.hidden = !pending && !failed;
      status.textContent = pending
        ? "도전 횟수를 저장하고 있어요…"
        : failed
          ? "도전 횟수를 저장하지 못했어요. 연결을 확인해 주세요."
          : "";
      confirmRestart.disabled = pending || restart.disabled;
      $("#restart-title").textContent = carrying() ? "어제 판을 그만둘까요?" : "처음부터 다시 할까요?";
      confirmRestart.textContent = carrying() ? "오늘 판 시작" : failed ? "저장 후 다시하기" : "다시하기";
    }
    function renderSummary() {
      renderRestart();
      const mine = server.mine;
      const late = carrying();
      $(".daily").textContent = failed ? "기록 저장 대기 중" : late ? "어제 마지막 판" : summary(mine);
      $(".standings").textContent = failed
        ? "저장하지 못했어요. 다시 저장을 눌러 주세요."
        : !saved
          ? "기록을 저장하고 있어요…"
          : (late ? "어제 · " : "") + summary(mine) + " · " + place(mine);
      $(".again").textContent = failed ? "다시 저장" : late ? "오늘 판 시작" : "한 판 더";
      $(".again").disabled = sharing || (!saved && !failed);
      for (const b of root.querySelectorAll(".share")) {
        b.hidden = late;
        b.disabled = sharing || pending || failed || !["ready", "expired"].includes(server.status);
        b.textContent = sharing
          ? "요청 중"
          : !game.left && !saved
            ? "저장 대기"
            : server.status === "ready" && dialog.contains(b)
              ? "운동회 톡방에 공유"
              : copy[server.status] || "카톡 공유";
      }
    }
    function accept(data) {
      if (data.day !== run.day || (data.today !== run.day && !yesterday(run.day, data.today))) {
        if (carryInto(data.today)) return;
        if (!locked) load();
        return;
      }
      if (carrying() && data.today === run.day)
        data = { ...data, today: server.today, status: "unavailable" };
      if (data.today !== server.today) clock = formatDay();
      server = data;
      renderSummary();
      if (dialog.open && date.value === run.day) drawRank(data);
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
      const opening = !dialog.open;
      if (opening) showAttempts(false);
      if (opening || date.value !== d) rankScroll.scrollTop = 0;
      setRankDate(d, server.first);
      rankScroll.hidden = true;
      $(".rank-footer").hidden = true;
      $(".rank-status").textContent = "기록 확인 중…";
      $(".rank-refresh").disabled = true;
      if (opening) dialog.showModal();
      try {
        const data = await request("board", d);
        if (!valid() || n !== view || !dialog.open) return;
        if (data.today !== server.today && !carryInto(data.today)) return load();
        if (data.day !== d) throw Error("date");
        if (d !== run.day) drawRank(data);
        else if (token === revision && !pending && !sharing) accept(data);
        else drawRank(server);
      } catch {
        if (n === view && valid() && dialog.open) {
          $(".rank-status").textContent = "기록을 불러오지 못했어요. 새로고침을 눌러 주세요.";
        }
      } finally {
        if (valid() && n === view) $(".rank-refresh").disabled = false;
      }
    }
    $(".rank-refresh").onclick = () => records(date.value);
    $(".rank-today").onclick = () => records(server.today);
    $(".ranks").onclick = $(".history").onclick = () => {
      if (!locked && !needsNewDay()) records(run.day);
    };
    $(".close").onclick = () => dialog.close();
    dialog.onclose = () => {
      if (!dialog.open) view++;
    };
    date.onchange = () => {
      if (date.value && date.checkValidity()) {
        rankScroll.scrollTop = 0;
        records(date.value);
      } else records(server.today);
    };
    for (const [selector, direction] of [
      [".prev", -1],
      [".next", 1],
    ]) {
      $(selector).onclick = () => {
        date.stepUp(direction);
        date.onchange();
      };
    }
    async function share() {
      if (
        (dialog.open && date.value !== server.today) ||
        sharing ||
        pending ||
        failed ||
        needsNewDay() ||
        carrying() ||
        !["ready", "expired"].includes(server.status) ||
        !server.mine?.best
      )
        return;
      const sender = run,
        token = ++revision,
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
          $(dialog.open && date.value === server.today ? ".rank-status" : ".msg").textContent =
            e.message === "stale"
              ? "기록이 바뀌었어요. 다시 확인해 주세요."
              : "연결 확인 후 다시 눌러 주세요.";
        }
      } finally {
        if (valid() && run === sender) {
          sharing = false;
          renderSummary();
        }
      }
    }
    for (const btn of root.querySelectorAll(".share")) btn.onclick = share;
    async function syncRun() {
      const done = game.left === 0,
        token = ++revision;
      const stats = done ? core.stats(game) : null;
      pending = true;
      failed = false;
      renderSummary();
      try {
        const action = done ? "finish" : carrying() ? "board" : "start";
        const data = await request(action, run.day, run.id, stats);
        if (!valid() || token !== revision) return;
        if (action === "board" && !data.resumable) throw Error("day");
        saved = done;
        pending = false;
        accept(data);
      } catch (e) {
        if (!valid() || token !== revision) return;
        pending = false;
        failed = true;
        renderSummary();
        if (e.message === "day") {
          if (!locked) load(true);
          else clock = null;
        }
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
    const core = window.AnimalPangCore;
    const { W, H, ids, x, y, skill, type, FILL, exchange, adjacent } = core.board;
    const board = $(".board"),
      msg = $(".msg"),
      fx = $(".fx"),
      cover = $(".cover"),
      arena = $(".arena"),
      manual = $(".manual"),
      punch = $(".punch");
    const names = ["고양이", "토끼", "개구리", "코끼리", "병아리", "판다"];
    $(".result-art").innerHTML = art(0) + art(5) + art(1);

    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = () => motion.matches;
    // Feedback is optional and never part of board generation, scoring or replay.
    const vibration = $("#pd-vibration");
    const vibrationKey = "animal-pang-vibration:" + api.nickname;
    const canVibrate =
      typeof navigator.vibrate === "function" &&
      (navigator.maxTouchPoints > 0 || matchMedia("(any-pointer: coarse)").matches);
    let vibrateOn = !reduced(),
      pulseTimer,
      pulseUntil = 0,
      pulseTurn = false;
    try {
      const choice = localStorage.getItem(vibrationKey);
      if (choice !== null) vibrateOn = choice === "on";
    } catch {}
    vibration.hidden = !canVibrate;
    vibration.setAttribute("aria-pressed", String(vibrateOn && canVibrate));
    function stopVibration() {
      clearTimeout(pulseTimer);
      pulseTurn = false;
      if (performance.now() < pulseUntil) {
        try {
          navigator.vibrate(0);
        } catch {}
      }
      pulseUntil = 0;
    }
    function pulse(pattern, wait = 0, preview = false) {
      if (!canVibrate || !vibrateOn || (!pulseTurn && !preview)) return;
      const fire = () => {
        if (!valid() || document.hidden || !vibrateOn || (!pulseTurn && !preview)) return;
        if (performance.now() < pulseUntil) return;
        try {
          if (navigator.vibrate(pattern)) {
            pulseUntil =
              performance.now() + (Array.isArray(pattern) ? pattern.reduce((a, b) => a + b, 0) : pattern);
          }
        } catch {} // Some embedded browsers expose the API but disallow the call.
      };
      clearTimeout(pulseTimer);
      if (wait) pulseTimer = setTimeout(fire, wait);
      else fire();
    }
    vibration.onclick = () => {
      stopVibration();
      vibrateOn = !vibrateOn;
      vibration.setAttribute("aria-pressed", String(vibrateOn));
      try {
        localStorage.setItem(vibrationKey, vibrateOn ? "on" : "off");
      } catch {}
      if (vibrateOn) pulse(14, 0, true);
    };
    lifetime.signal.addEventListener("abort", stopVibration, { once: true });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) stopVibration();
      },
      { signal: lifetime.signal },
    );
    window.addEventListener("pagehide", stopVibration, { signal: lifetime.signal });
    const delay = (ms) => new Promise((r) => setTimeout(r, reduced() ? 0 : ms));
    function animate(el, keys, time, options = {}) {
      if (!el.animate || reduced()) return;
      return el.animate(keys, { duration: time, easing: "ease-out", ...options });
    }
    const sound = gameSound(
      field,
      "animal-pang-sound:" + api.nickname,
      lifetime.signal,
      api.assetUrl("animal-pang/magical-sun.wav"),
    );
    const playCue = sound.play;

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
    function metrics({ left, score, combo, gold, heat, fever, stage } = game) {
      $("#pd-left").textContent = left;
      $("#pd-score").textContent = number(score);
      $("#pd-combo").textContent = combo;
      $(".stage").textContent = "황금칸 " + Math.min(3, stage + 1) + "단계";
      $(".goal b").textContent = gold.length ? 6 - gold.length + " / 6" : "완료!";
      if (field.dataset.fever !== String(fever)) {
        field.dataset.fever = String(fever);
        field.classList.toggle("fired", fever > 0);
        arena.classList.toggle("hot", fever > 0);
        $(".fever span").textContent = fever === 1 ? "마지막 1번!" : fever ? fever + "번 남음" : "피버";
        $(".flames")
          .querySelectorAll("svg")
          .forEach((el, i) => el.classList.toggle("spent", i >= fever));
        if (fever)
          animate(
            $(".fever"),
            [{ transform: "scale(.84)" }, { transform: "scale(1.1)" }, { transform: "scale(1)" }],
            315,
          );
      }
      sound.fever(fever > 0);
      $(".gauge i").style.width = (heat / FILL) * 100 + "%";
      $(".gauge").setAttribute("aria-valuenow", heat);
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
      $(".finish strong").textContent = number(game.score) + "점";
      const { combo, fevers, gold } = core.stats(game);
      $(".finish p").textContent = "최대 " + combo + "콤보 · 피버 " + fevers + "회 · 황금칸 " + gold + "개";
      msg.textContent = "오늘도 수고했어요!";
      renderSummary();
    }
    function reset() {
      stopVibration();
      hideAward();
      fx.replaceChildren();
      balls.forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
      lastAward = null;
      recent.textContent = "";
      replay.disabled = true;
      press = null;
      choose();
      paint(game.b);
      metrics();
      msg.textContent = help;
      result();
    }
    // Positions are board coordinates, so the effects stay aligned after a viewport resize.
    const popWindow = 296,
      spread = 48,
      impact = 174;
    const popColors = ["#ff9d53", "#ff8ebf", "#b2ef41", "#75d4ff", "#ffda52", "#fff7e4"];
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
    function scatter(i, count, size, at, tint) {
      for (let j = 0; j < count; j++) {
        const angle = (360 * j) / count + i * 137;
        const reach = size * (0.76 + ((i + j) % 4) * 0.13);
        const glint = j % 2 === 0;
        const ray = (distance, scale) =>
          "rotate(" +
          angle +
          "deg) translateY(-" +
          (reach * distance).toFixed(1) +
          "px) scale(" +
          scale +
          ")";
        effectAt(
          i,
          glint ? "glint" : "shard",
          [
            { transform: ray(0.16, ".25"), opacity: 0 },
            { transform: ray(0.6, glint ? "1.08" : "1,1.3"), opacity: 1, offset: 0.3 },
            { transform: ray(0.86, ".76"), opacity: 0.87, offset: 0.58 },
            { transform: ray(1, ".18"), opacity: 0 },
          ],
          235 + (j % 3) * 24,
          at,
          glint ? "#fffbea" : tint,
        );
      }
    }
    function burst(step, origin) {
      // Switch atlas before the flash. Keep the expression visible even at low frame rates.
      for (const i of step.hit) tiles[i].classList.add("reacting");
      if (reduced()) return;
      const size = board.clientWidth / W;
      const hits = step.hit.length;
      const focus = step.n === 1 && step.hit.includes(origin) ? origin : step.hit[0];
      const distances = step.hit.map((i) => Math.hypot(x(i) - x(focus), y(i) - y(focus)));
      const msPerCell = spread / Math.max(2.5, ...distances);
      // Bound the number of flying pieces even when two rainbows clear all 63 cells.
      const stride = Math.ceil(hits / 24);
      const count = Math.min(5, Math.floor(36 / Math.ceil(hits / stride)));
      let detonations = 0;
      for (const [index, i] of step.hit.entries()) {
        const v = Number(tiles[i].dataset.ball),
          k = skill(v);
        const prize = step.coins.includes(i) || step.shots.includes(i);
        const tint = step.hot || prize ? "#ffda52" : popColors[type(v)];
        // Let the hit travel a few frames outwards without delaying the next drop.
        const lag = distances[index] * msPerCell;
        const at = impact + lag;
        if (k) {
          powerFx(i, k);
          detonations++;
        }
        const turn = (i % 2 ? 1 : -1) * 8;
        animate(
          balls[i],
          [
            { transform: "scale(1)" },
            { transform: "translateY(5%) scale(1.15,.84)", offset: 0.18 },
            { transform: "translateY(-8%) scale(1.12,1.24) rotate(" + turn + "deg)", offset: 0.43 },
            { transform: "scale(1.25) rotate(" + turn + "deg)", offset: 0.64, opacity: 1 },
            { transform: "scale(.72)", offset: 0.78, opacity: 0.95 },
            { transform: "scale(.08)", opacity: 0 },
          ],
          popWindow - spread,
          { delay: lag, easing: "linear", fill: "forwards" },
        );
        if (index % stride === 0) {
          effectAt(
            i,
            "pop-core",
            [
              { transform: "scale(.14)", opacity: 0 },
              {
                transform: "scale(1) rotate(" + turn + "deg)",
                opacity: hits > 12 ? 0.68 : 0.96,
                offset: 0.36,
              },
              { transform: "scale(.78) rotate(" + turn * 2 + "deg)", opacity: 0.6, offset: 0.65 },
              { transform: "scale(.32)", opacity: 0 },
            ],
            156,
            at + 16,
            tint,
          );
          scatter(i, count, size, at, tint);
        }
        if (i === focus || prize || k) {
          effectAt(
            i,
            "ripple",
            [
              { transform: "scale(.5)", opacity: 0 },
              { transform: "scale(1)", opacity: 0.85, offset: 0.33 },
              { transform: "scale(1.63)", opacity: 0 },
            ],
            220,
            at,
            tint,
          );
        }
      }
      if (step.n === 3 || (step.n === 1 && (hits >= 7 || detonations))) {
        animate(
          $(".court"),
          [
            { transform: "translateY(0)" },
            { transform: "translateY(2px)" },
            { transform: "translateY(-2px)" },
            { transform: "translateY(0)" },
          ],
          138,
          { delay: impact + 28 },
        );
      }
    }
    // A turn owns one ticket. Cascades edit it in place instead of racing independent popups.
    // Time after the board settles, including the fade. Manual review stays open.
    const popupMs = { normal: 900, special: 1350, fever: 1550, fade: 130 };
    const ticket = $(".payoff"),
      replay = $(".score-replay"),
      recent = $(".last-score");
    idlePets(
      field,
      board,
      cover,
      motion,
      lifetime.signal,
      () => game?.left && !game.fever && !locked && selected < 0 && !press && !armed && ticket.hidden,
    );
    let lastAward = null,
      ticketTimer,
      leaveAnimation;
    function hideAward() {
      clearTimeout(ticketTimer);
      $(".court")
        .querySelectorAll(".reward-rays")
        .forEach((el) => el.remove());
      ticket.classList.remove("review");
      if (leaveAnimation) {
        leaveAnimation.onfinish = null;
        leaveAnimation.cancel();
        leaveAnimation = null;
      }
      ticket.hidden = true;
      ticket.querySelectorAll(".confetti").forEach((p) => p.remove());
      replay.setAttribute("aria-expanded", "false");
    }
    function confetti(large) {
      if (reduced()) return;
      if (large) {
        const rays = document.createElement("div");
        rays.className = "reward-rays";
        rays.style.top = ticket.style.top;
        ticket.before(rays);
        const shine = animate(
          rays,
          [
            { opacity: 0, transform: "rotate(-9deg) scale(.42)" },
            { opacity: 0.83, transform: "rotate(0deg) scale(1)", offset: 0.23 },
            { opacity: 0, transform: "rotate(15deg) scale(1.13)" },
          ],
          1040,
        );
        if (shine) shine.onfinish = shine.oncancel = () => rays.remove();
        else rays.remove();
      }
      const count = large ? 20 : 10;
      for (let i = 0; i < count; i++) {
        const piece = document.createElement("i"),
          left = i % 2 === 0;
        piece.className = "confetti";
        piece.style.background = ["#ffdf55", "#ffa176", "#fff9e6", "#78f1d6", "#e593ff"][i % 5];
        piece.style.left = (left ? 8 + ((i * 11) % 32) : 92 - ((i * 11) % 32)) + "%";
        ticket.append(piece);
        const dx = (left ? -1 : 1) * (10 + ((i * 17) % 40)),
          height = 26 + ((i * 37) % 59);
        const a = animate(
          piece,
          [
            { transform: "translate(0,0) rotate(0deg) scale(.3)", opacity: 0 },
            {
              transform: "translate(" + dx * 0.72 + "px,-" + height + "px) rotate(140deg)",
              opacity: 1,
              offset: 0.37,
            },
            {
              transform: "translate(" + dx + "px," + (26 + i * 2) + "px) rotate(390deg) scale(.7)",
              opacity: 0,
            },
          ],
          630 + (i % 4) * 75,
          { delay: 30 + (i % 3) * 24, fill: "both" },
        );
        if (a) a.onfinish = a.oncancel = () => piece.remove();
        else piece.remove();
      }
    }
    function showBreakdown(rows) {
      const list = $(".pay-list");
      list.replaceChildren();
      for (const [i, item] of rows.entries()) {
        const row = document.createElement("div");
        for (const text of [i + 1 + "차", item.reason, "+" + number(item.gain) + "점"]) {
          const cell = document.createElement("span");
          cell.textContent = text;
          row.append(cell);
        }
        list.append(row);
      }
      list.scrollTop = 0;
    }
    $(".dismiss").onclick = hideAward;
    function drawAward(data, final = false, review = false) {
      const opening = ticket.hidden;
      const { gain, n, pet, top, hot, stage, bonus, fever, hits, stamp, stars, coins, power, created } = data;
      const big = bonus || fever || n >= 4;
      const label = [
        stamp ? "냥펀치" : "",
        stars ? squareLabel(stars) : !stamp && power ? skills[power].effect : "",
        n > 1 ? n + "콤보" : "",
        hot ? "피버 ×2" : "",
      ].filter(Boolean);
      const detail = [];
      if (bonus) detail.push("황금칸 " + stage + "단계 보너스 " + number(bonus) + "점 포함");
      else if (coins) detail.push("황금칸 " + coins + "개");
      if (fever && review) detail.push("피버 시작! 다음 " + fever + "번은 2배");
      else if (created && !fever) detail.push(skills[created].name + " 특수 동물 탄생");
      const title = (label.join(" · ") || hits + "마리 팡!") + (n > 1 ? " 합계" : "");
      ticket.hidden = false;
      const ignition = !!fever && !review;
      ticket.classList.toggle("ignition", ignition);
      if (ignition) $(".fever-alert span").textContent = "다음 " + fever + "번은 점수 2배!";
      ticket.style.top = (review || ignition ? 50 : top) + "%";
      ticket.classList.toggle("review", review);
      $(".pay-list").hidden = $(".dismiss").hidden = !review;
      if (review) showBreakdown(data.rows);
      ticket.classList.toggle("prize", !!big);
      ticket.classList.toggle("boosted", !!(hot || fever));
      $(".pay-face").innerHTML = art(pet);
      $(".pay-name").textContent = title;
      $(".pay-points").textContent = "+" + number(gain) + "점";
      $(".pay-detail").textContent = detail.join("\n");
      $(".pay-detail").hidden = !detail.length;
      if (opening) {
        animate(
          ticket,
          [
            { transform: "scale(.44) rotate(-6deg)", opacity: 0 },
            { transform: "scale(1.1) rotate(2deg)", opacity: 1, offset: 0.5 },
            { transform: "scale(.98) rotate(-1deg)", offset: 0.8 },
            { transform: "scale(1)" },
          ],
          240,
        );
      }
      if (!final || review) {
        animate(
          $(".pay-points"),
          [{ transform: "scale(.82)" }, { transform: "scale(1.14)", offset: 0.5 }, { transform: "scale(1)" }],
          236,
        );
        animate(
          $(".pay-face"),
          [
            { transform: "rotate(-11deg) scale(.87)" },
            { transform: "translateY(-10%) rotate(8deg) scale(1.15)", offset: 0.45 },
            { transform: "rotate(-4deg)" },
          ],
          315,
        );
      }
      if (!final) return;
      const special = !!(big || hot || n > 1 || stamp || coins || stars || power || created);
      if (!review) {
        recent.textContent =
          title + " +" + number(gain) + "점" + (detail.length ? " · " + detail.join(" · ") : "");
        if (!fever && (big || created)) data.cue(bonus ? "stage" : "reward");
        if (special) confetti(!!big);
        if (big)
          animate(
            ticket,
            [
              { transform: "scale(1)" },
              { transform: "scale(1.095) rotate(-2deg)", offset: 0.4 },
              { transform: "scale(1)" },
            ],
            316,
          );
      }
      replay.setAttribute("aria-expanded", "true");
      if (review) return;
      const duration = ignition ? popupMs.fever : special ? popupMs.special : popupMs.normal;
      const fade = reduced() ? 0 : popupMs.fade;
      ticketTimer = setTimeout(() => {
        leaveAnimation = animate(
          ticket,
          [{ opacity: 1 }, { transform: "translateY(-10px) scale(.96)", opacity: 0 }],
          fade,
        );
        if (leaveAnimation) leaveAnimation.onfinish = hideAward;
        else hideAward();
      }, duration - fade);
    }
    function squareLabel(count) {
      return "네모팡 +" + count + "칸";
    }
    // Keep one stable ticket throughout a cascade. Leave room for faraway star targets.
    function awardSpot(steps) {
      const bands = [75, 25, 50].map((top) => {
        const covers = (i) => Math.abs(y(i) + 0.5 - (top * H) / 100) < 1.75;
        const cost = steps.reduce(
          (sum, step) => sum + step.hit.filter(covers).length + 3 * step.shots.filter(covers).length,
          0,
        );
        return { top, cost, crowded: steps[0].hit.some(covers) };
      });
      return bands.sort((a, b) => Number(a.crowded) - Number(b.crowded) || a.cost - b.cost)[0];
    }
    function collectAward(data, step) {
      if (!data.n) data.pet = type(Number(tiles[step.hit[0]].dataset.ball));
      data.n = step.n;
      data.gain += step.gain;
      data.hits += step.hit.length;
      data.coins += step.coins.length;
      data.stars += step.shots.length;
      data.hot = step.hot;
      const powers = [...new Set(step.hit.map((i) => skill(Number(tiles[i].dataset.ball))).filter(Boolean))];
      data.power = Math.max(data.power, ...powers);
      const causes = [
        data.stamp && step.n === 1 ? "냥펀치" : "",
        step.shots.length ? squareLabel(step.shots.length) : "",
        ...powers.map((k) => ["", "가로", "세로", "폭탄", "무지개"][k]),
        ...[...new Set(step.special)].map((k) => skills[k].name + " 생성"),
        step.coins.length ? "황금칸 " + step.coins.length + "개" : "",
      ].filter(Boolean);
      data.rows.push({ reason: causes.join(" · ") || step.hit.length + "마리", gain: step.gain });
      if (step.finish) {
        data.stage = game.stage;
        data.bonus = data.reward;
        data.pet = 4;
      }
      if (step.special.length) data.created = Math.max(...step.special);
      return Math.max(0, ...powers);
    }
    replay.onclick = () => {
      if (locked || !lastAward || !game.left || manual.open) return;
      const toggle = replay.dataset.review === "on" && !ticket.hidden;
      hideAward();
      replay.dataset.review = toggle ? "off" : "on";
      if (!toggle) {
        drawAward(lastAward, true, true);
        playCue("select");
      }
    };

    function sendStars(step) {
      const first = step.hit[0],
        w = board.clientWidth / W;
      for (const i of step.shots) {
        const p = document.createElement("span");
        p.className = "spark";
        p.innerHTML = squareStar;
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
    async function playPunch(i, turnCue) {
      punch.disabled = true;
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
      turnCue("punch");
      pulse(30, reduced() ? 0 : 135);
      await delay(228);
      paw.remove();
    }
    async function slideTiles(i, j, matched) {
      for (const [a, b] of [
        [i, j],
        [j, i],
      ]) {
        const t = "translate(" + (x(b) - x(a)) * 100 + "%," + (y(b) - y(a)) * 100 + "%)";
        tiles[a].style.zIndex = "4";
        animate(balls[a], [{ transform: "translate(0,0)" }, { transform: t }], 135, {
          easing: "ease-in-out",
          iterations: matched ? 1 : 2,
          direction: "alternate",
          fill: "forwards",
        });
      }
      await delay(matched ? 137 : 275);
      for (const a of [i, j]) {
        tiles[a].style.zIndex = "";
        balls[a].getAnimations().forEach((v) => v.cancel());
      }
    }
    async function dropTiles(step) {
      const pitch = board.clientHeight / H;
      for (const index of step.hit) tiles[index].classList.remove("reacting");
      balls.forEach((el) => el.getAnimations().forEach((v) => v.cancel()));
      paint(step.next, step.gold);
      const duration = 165 + Math.max(...step.drop) * 17;
      step.drop.forEach((d, n) => {
        if (!d) return;
        animate(
          balls[n],
          [
            { transform: "translateY(" + -pitch * d + "px)", easing: "ease-in" },
            { transform: "translateY(5%) scale(1.07,.9)", offset: 0.72, easing: "ease-out" },
            { transform: "translateY(-3%) scale(.98,1.03)", offset: 0.88 },
            { transform: "translateY(0)" },
          ],
          duration,
          { easing: "linear" },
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
    async function animateWave(step, award, before, last) {
      if (step.shots.length && !reduced()) {
        sendStars(step);
        award.cue("square", { pan: award.pan });
        await delay(288);
        if (!valid()) return;
      }
      if (step.coins.length) {
        animate($(".goal"), [{ transform: "scale(1.12)" }, { transform: "scale(1)" }], 255);
      }
      const power = collectAward(award, step);
      if (!reduced() || last)
        award.cue("burst", {
          combo: step.n,
          pan: award.pan,
          large: step.hit.length >= 7,
          coins: step.coins.length,
          hot: step.hot,
          power,
        });
      // One impact, one accent on a long chain, and one reward at most.
      if (!award.stamp && step.n === 1) {
        const strong = power || step.shots.length || step.hit.length >= 7;
        pulse(strong ? 26 : 13, reduced() ? 0 : 170);
      } else if (step.n === 3 && !reduced()) {
        pulse(20, 170);
      }
      burst(step, award.origin);
      const waitForPop = award.crowded && step.n === 1;
      if (!reduced() && !waitForPop) drawAward(award);
      metrics({
        left: game.left,
        score: before.score + award.gain,
        combo: Math.max(before.combo, step.n),
        gold: step.gold,
        heat: step.heat,
        fever: before.fever,
        stage: before.stage,
      });
      animate($("#pd-score"), [{ transform: "scale(1.15)" }, { transform: "scale(1)" }], 210);
      await delay(popWindow);
      if (!valid()) return;
      if (!reduced() && waitForPop) drawAward(award);
      await dropTiles(step);
    }
    function turnMessage(award, shuffled) {
      if (shuffled) return "동물을 다시 섞었어요!";
      if (game.fever) return "피버 " + game.fever + "번 남음 · 점수 2배!";
      if (award.bonus)
        return game.stage === 3 ? "세 단계 모두 성공!" : "황금칸 " + (game.stage + 1) + "단계 시작!";
      if (award.created) return skills[award.created].name + " 탄생! 눌러 보세요";
      if (award.n > 1) return award.n + "콤보! +" + number(award.gain) + "점";
      if (award.stars) return "별 " + award.stars + "개가 한 칸씩 팡!";
      return game.gold.length ? "황금칸 위에서 터뜨려요!" : help;
    }
    function announceTurn(award, turn) {
      metrics();
      award.fever = turn.start ? game.fever : 0;
      if (award.fever && !award.bonus) award.pet = 0;
      if (award.created && !game.b.some((v) => skill(v) === award.created)) award.created = 0;
      lastAward = award;
      if (award.bonus || award.fever) pulse([18, 48, 26]);
      drawAward(award, true);
      msg.textContent = turnMessage(award, turn.shuffled);
    }
    function settleBoard() {
      paint(game.b);
      metrics();
      result();
      renderRestart();
      replay.disabled = !lastAward || !game.left;
      if (game.left) return;
      animate(
        $(".finish"),
        [
          { transform: "scale(.6) rotate(-9deg)" },
          { transform: "scale(1.05)", offset: 0.72 },
          { transform: "scale(1) rotate(-1deg)" },
        ],
        360,
      );
      $(".again").focus({ preventScroll: true });
    }
    async function swap(i, j, stamp = false) {
      if (
        locked ||
        !game.left ||
        manual.open ||
        !valid() ||
        needsNewDay() ||
        (!stamp && !adjacent(i, j)) ||
        (stamp && game.used)
      )
        return;
      hideAward();
      replay.disabled = true;
      replay.dataset.review = "off";
      locked = true;
      restart.disabled = true;
      press = null;
      choose();
      arm(false);
      balls.forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
      // The engine resolves the whole turn synchronously. The view plays each
      // wave from this snapshot, then reconciles with the final board.
      const before = { ...game };
      try {
        const turn = engine.play(i, j, stamp);
        pulseTurn = !!turn && !document.hidden && vibrateOn;
        if (turn) recordMove(i, j, stamp);
        const cue = sound.turn();
        const pan = (x(i) / (W - 1) - 0.5) * 0.76;
        if (stamp) await playPunch(i, cue);
        else {
          cue("slide", { pan });
          await slideTiles(i, j, !!turn);
          if (!turn) {
            msg.textContent = "다시 해봐요. 횟수는 그대로!";
            cue("miss");
            return;
          }
          paint(exchange(before.b, i, j), before.gold);
        }
        if (!valid()) return;
        metrics({ ...before, left: game.left });
        const { top, crowded } = awardSpot(turn.steps);
        const award = {
          top,
          crowded,
          origin: j,
          stamp,
          n: 0,
          gain: 0,
          hits: 0,
          stars: 0,
          coins: 0,
          power: 0,
          reward: turn.won,
          rows: [],
          cue,
          pan,
        };
        for (const step of turn.steps) {
          await animateWave(step, award, before, step.n === turn.steps.length);
          if (!valid()) return;
        }
        announceTurn(award, turn);
        if (!game.left) {
          await delay(popupMs.special);
          hideAward();
          cue("final");
        }
      } finally {
        locked = false;
        if (valid() && clock === null) load(true);
        else if (valid()) settleBoard();
      }
    }
    function tap(i) {
      if (locked || !game.left || manual.open) return;
      hideAward();
      if (armed) return swap(i, i, true);
      if (selected >= 0 && adjacent(selected, i)) return swap(selected, i);
      choose(selected === i ? -1 : i);
      if (selected >= 0) playCue("select", { pan: (x(i) / (W - 1) - 0.5) * 0.76 });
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
      hideAward();
      press = { i: +t.dataset.at, x: e.clientX, y: e.clientY, id: e.pointerId };
      t.setPointerCapture?.(e.pointerId);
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
      hideAward();
      playCue("hint");
      const move = engine.hint();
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
    restart.onclick = () => {
      if (restart.disabled || needsNewDay()) return;
      restartView++;
      press = null;
      restartBox.showModal();
      renderRestart();
    };
    $(".resume").onclick = () => restartBox.close();
    confirmRestart.onclick = async () => {
      if (confirmRestart.disabled || !restartBox.open || needsNewDay()) return;
      // Keep the original run ID until its first move has been counted.
      const token = restartView;
      if (failed && !carrying()) await syncRun();
      if (valid() && token === restartView && restartBox.open && carrying() && !pending) return load(true);
      if (!valid() || token !== restartView || !restartBox.open || failed || pending || needsNewDay()) return;
      restartBox.close();
      begin(server.seed, null);
      tiles[0].focus({ preventScroll: true });
    };
    $(".again").onclick = () => {
      if (locked || game.left) return;
      if (needsNewDay() || pending || sharing) return;
      if (failed) {
        syncRun();
        return;
      }
      if (saved && carrying()) return load(true);
      if (saved) begin(server.seed, null);
    };
    punch.onclick = () => {
      if (locked || !game.left || game.used || manual.open) return;
      choose();
      hideAward();
      arm(!armed);
      if (armed) playCue("arm");
      msg.textContent = armed ? "터뜨릴 곳을 눌러요!" : help;
    };
    const guide = $(".guide"),
      back = $(".lesson-back"),
      next = $(".lesson-next"),
      menu = $(".lesson-menu select"),
      content = $(".lesson-content");
    let lessons,
      page = 0;
    function showLesson(index) {
      page = index;
      menu.selectedIndex = page;
      const { title, note, examples, credit = "" } = lessons[page];
      $(".lesson-count").textContent = page + 1 + " / " + lessons.length;
      $(".lesson-steps").innerHTML = lessons
        .map((_, i) => (i <= page ? "<i class='lit'></i>" : "<i></i>"))
        .join("");
      content.dataset.page = page + 1;
      content.innerHTML = `<h3>${title}</h3>${note ? "<p>" + note + "</p>" : ""}<div class="examples">${examples.join("")}</div>${credit}`;
      content.scrollTop = 0;
      back.hidden = page === 0;
      next.textContent = page === lessons.length - 1 ? "게임으로" : "다음";
      if (back.hidden && host.activeElement === back) next.focus({ preventScroll: true });
    }
    guide.onclick = () => {
      if (locked || !game.left || needsNewDay()) return;
      press = null;
      choose();
      arm(false);
      hideAward();
      msg.textContent = help;
      if (!lessons) {
        lessons = guidePages({
          hint: $("#pd-hint svg").outerHTML,
          paw: $(".punch svg").outerHTML,
          replay: $(".score-replay svg").outerHTML,
          restart: $(".restart svg").outerHTML,
          speaker: $("#pd-sound svg").outerHTML.replace('id="pd-wave"', ""),
          vibration: $("#pd-vibration svg").outerHTML,
        });
        lessons.forEach(({ topic }, i) => menu.add(new Option(i + 1 + ". " + topic, String(i))));
      }
      showLesson(0);
      manual.showModal();
      next.focus({ preventScroll: true });
    };
    $(".got").onclick = () => manual.close();
    menu.onchange = () => showLesson(menu.selectedIndex);
    back.onclick = () => {
      if (page > 0) showLesson(page - 1);
    };
    next.onclick = () => {
      if (page + 1 < lessons.length) showLesson(page + 1);
      else manual.close();
    };
    manual.onkeydown = (e) => {
      if (e.target === menu) return;
      if (e.key === "ArrowLeft" && page > 0) showLesson(page - 1);
      if (e.key === "ArrowRight" && page < lessons.length - 1) showLesson(page + 1);
    };

    load();
  }
  return { enter };
})();
