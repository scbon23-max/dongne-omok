// Shared rules and request lifecycle. DOM-free so the board can be checked offline.
(function (root) {
  "use strict";

  const columns = 7,
    rows = 9,
    cellCount = columns * rows,
    goal = 3;
  // Stable server IDs. Never sort or insert before an existing sticker.
  const names = Object.freeze([
    "김밥",
    "치킨",
    "딸기 케이크",
    "떡볶이",
    "붕어빵",
    "호떡",
    "어묵꼬치",
    "순대",
    "타코야끼",
    "계란빵",
    "닭꼬치",
    "소떡소떡",
    "군밤",
    "햄버거",
    "피자",
    "감자튀김",
    "핫도그",
    "샌드위치",
    "치즈볼",
    "타코",
    "나초",
    "팝콘",
    "프레첼",
    "도넛",
    "마카롱",
    "크루아상",
    "초코칩 쿠키",
    "아이스크림콘",
    "푸딩",
    "초콜릿",
    "와플",
    "컵케이크",
    "팥빙수",
    "라면",
    "짜장면",
    "초밥",
    "삼겹살",
    "비빔밥",
    "돈까스",
    "만두",
    "스파게티",
    "쌀국수",
    "오므라이스",
    "딸기",
    "수박",
    "복숭아",
    "포도",
    "바나나",
    "파인애플",
    "체리",
    "군고구마",
    "버블티",
    "딸기우유",
    "약과",
    "꽈배기",
    "호두과자",
    "인절미",
    "꿀떡",
    "송편",
    "양갱",
    "뻥튀기",
    "달고나",
    "유과",
    "솜사탕",
    "무지개 막대사탕",
    "곰돌이 젤리",
    "마시멜로",
    "감자칩",
    "초코파이",
    "초코 막대과자",
    "딸기 탕후루",
    "슈크림빵",
    "쌍쌍바"
  ]);

  function sticker(id) {
    if (!Number.isInteger(id) || !names[id]) throw new Error("snack");
    if (id < 3) return { path: "food-hunt/foods.png" };
    const offset = id - 3;
    const page = 1 + Math.floor(offset / 10);
    return {
      path: "food-hunt/snacks-" + page + ".webp",
      transform: "translate(" + -20 * (offset % 5) + "%," + (offset % 10 < 5 ? 0 : -50) + "%)"
    };
  }

  function validLayout(layout) {
    return (
      Array.isArray(layout) &&
      layout.length === goal &&
      new Set(layout).size === goal &&
      layout.every((i) => Number.isInteger(i) && i >= 0 && i < cellCount)
    );
  }

  function sample(size) {
    const deck = Array.from({ length: size }, (_, i) => i);
    return Array.from({ length: goal }, () => deck.splice(Math.floor(Math.random() * deck.length), 1)[0]);
  }

  function distance(a, b) {
    return (
      Math.abs((a % columns) - (b % columns)) + Math.abs(Math.floor(a / columns) - Math.floor(b / columns))
    );
  }

  // All clues refer to the remaining snacks, or the final discovery after completion.
  function practiceBoard(layout = sample(cellCount), foods = sample(names.length)) {
    if (!validLayout(layout)) throw new Error("layout");
    const moves = [];
    const remaining = new Set(layout);
    const hits = new Map(layout.map((cell, i) => [cell, foods[i]]));
    return function select(i) {
      if (remaining.size && Number.isInteger(i) && i >= 0 && i < cellCount && !moves.includes(i)) {
        moves.push(i);
        remaining.delete(i);
      }
      const targets = remaining.size ? [...remaining] : [moves.at(-1)];
      const opened = moves.map((cell) =>
        hits.has(cell)
          ? { i: cell, food: hits.get(cell) }
          : { i: cell, d: Math.min(...targets.map((t) => distance(cell, t))) }
      );
      return { opened, done: !remaining.size };
    };
  }

  // Normalize once, without mutating cached RPC results or the saved official board.
  function dailyBoard(raw) {
    if (!raw?.day || !Array.isArray(raw.opened) || raw.opened.length > cellCount) throw new Error("board");
    const seen = new Set();
    const foods = new Set();
    const opened = raw.opened.map(({ i, d, food, snack }) => {
      if (!Number.isInteger(i) || i < 0 || i >= cellCount || seen.has(i)) throw new Error("cell");
      seen.add(i);
      // Old boards used the slot number as the food ID.
      const id = snack ?? food;
      if (id !== undefined) {
        if (!Number.isInteger(id) || !names[id] || foods.has(id)) throw new Error("snack");
        foods.add(id);
        return { i, food: id };
      }
      if (!Number.isInteger(d) || d < 1 || d > columns + rows - 2) throw new Error("distance");
      return { i, d };
    });
    if (foods.size > goal || raw.done !== (foods.size === goal)) throw new Error("completion");
    return { ...raw, opened };
  }

  function sameRun(a, b) {
    return (
      a?.day === b.day &&
      a.nickname === b.nickname &&
      a.done === b.done &&
      a.opened.length === b.opened.length &&
      a.opened.every((cell, idx) => cell.i === b.opened[idx].i && cell.food === b.opened[idx].food)
    );
  }

  // A transport can ignore AbortSignal. Settle on cancellation anyway and reject
  // late replies, even when a different view starts a request in the same tick.
  function requestSlot() {
    let current;
    function cancel() {
      const old = current;
      current = null;
      old?.abort();
    }
    async function run(ms, task) {
      cancel();
      const ctrl = (current = new AbortController());
      const aborted = new Promise((_, reject) => {
        ctrl.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
      });
      const timer = setTimeout(() => ctrl.abort(), ms);
      try {
        const result = await Promise.race([task(ctrl.signal), aborted]);
        if (current === ctrl && !ctrl.signal.aborted) return { result };
        if (current === ctrl) return { error: new Error("timeout") };
      } catch (error) {
        if (current === ctrl) return { error: error || new Error("connection") };
      } finally {
        clearTimeout(timer);
        if (current === ctrl) current = null;
      }
      return { cancelled: true };
    }
    return { run, cancel };
  }

  const core = {
    columns,
    rows,
    cellCount,
    goal,
    names,
    sticker,
    validLayout,
    practiceBoard,
    dailyBoard,
    sameRun,
    requestSlot
  };
  if (typeof module === "object" && module.exports) module.exports = core;
  else root.FoodHuntCore = Object.freeze(core);
})(typeof window !== "undefined" ? window : globalThis);
