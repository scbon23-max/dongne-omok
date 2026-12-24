window.RankHub = (() => {
  "use strict";
  const root=document.getElementById("dng-rank");
  if (!root) return;
  const q=s=>root.querySelector(s);
  const phone=q(".rg-phone"),mask=q(".rg-mask"),view=q(".rg-view"),overview=q(".rg-overview");
  const icon=name=>'<svg aria-hidden="true" class="rg-line"><use href="#rg-'+name+'"/></svg>';
  const art=name=>'<i class="rg-art rg-'+name+'" aria-hidden="true"></i>';
  const pet=i=>art("pet rg-pet"+i);
  const snack=i=>art("food rg-food"+i);
  const fmt = n => Number(n).toLocaleString("ko-KR");
  const money=n=>(n>0?"+":n<0?"−":"")+fmt(Math.abs(n))+"원";
  const games = {
    animal:{title:"동물팡",kind:"day",label:"내 최고점",unit:"점",art:pet(0),rule:"하루 동안 완주한 판 중 최고점으로 겨뤄요. 점수가 같으면 공동 순위예요.",palette:["#103344","#166b69","#367776","#91f2d7"]},
    food:{title:"간식 찾기",kind:"day",label:"내 기록",unit:"번",art:snack(0),rule:"하루 한 판, 더 적은 횟수로 간식 3개를 찾으면 이겨요. 횟수가 같으면 공동 순위예요.",palette:["#40283a","#a75549","#a55d61","#ffd4bc"]},
    omok:{title:"오목",kind:"season",label:"내 시즌 점수",unit:"점",art:art("omok"),rule:"분기마다 1,000점에서 시작해요. 상대 점수와 승패를 반영하고 5판부터 정식 순위에 올라요.",palette:["#322e32","#90612b","#947348","#ffdf9f"]},
    alk:{title:"알까기",kind:"season",label:"내 시즌 점수",unit:"점",art:art("alk"),rule:"분기별 대전 점수로 겨뤄요. 5판을 채우면 정식 순위에 올라요. 승패와 승률을 함께 볼 수 있어요.",palette:["#202d4c","#525896","#596995","#c7d6ff"]},
    holdem:{title:"홀덤",kind:"total",label:"내 총자산",unit:"원",art:art("holdem"),rule:"5핸드부터 순위에 올라요. 보유 금액과 테이블에 가져간 칩을 합친 총자산 기준이에요.",palette:["#193637","#1a7056","#35816c","#96f5c6"]},
  };
  function medal(n){
    if(!n||n>3)return '<span class="rg-pos">'+(n?n+"위":"–")+'</span>';
    const [fill,edge,strap]=[["#ffdc5c","#d28a18","#ff7251"],["#dcecf6","#829db6","#59a9eb"],["#ffb583","#bc633a","#e86669"]][n-1];
    return '<span class="rg-pos" aria-label="'+n+'위"><svg class="rg-medal" viewBox="0 0 34 40" aria-hidden="true"><path fill="'+strap+'" d="M8 21 3 38l7-2 4 4 4-16 4 16 4-4 6 2-6-17Z"/><circle cx="17" cy="16" r="14.5" fill="'+fill+'" stroke="'+edge+'" stroke-width="2"/><path d="M6 15a11 11 0 0 1 12-10" fill="none" stroke="#fff" opacity=".76" stroke-width="2.2" stroke-linecap="round"/><text x="17" y="21.6" text-anchor="middle">'+n+'</text></svg></span>';
  }
  const crown='<svg aria-hidden="true" class="rg-crown" viewBox="0 0 60 40"><path d="M10 33 3 8l17 8L30 2l10 14 17-8-7 25z" fill="#ffdf55" stroke="#0e2a3a" stroke-width="3" stroke-linejoin="round"/><path stroke="#f19c28" stroke-width="5" stroke-linecap="round" d="M13 29h34"/><circle fill="#f3612a" cx="30" cy="19" r="4"/></svg>';
  function mascot(id,win){
    const shine=["","rg-s2","rg-s3"].map(c=>'<svg class="rg-spark '+c+'"><use href="#rg-star"/></svg>').join("");
    return '<div class="rg-mascot" aria-hidden="true">'+shine+games[id].art+(id==="animal"?'<i class="rg-paw"></i><i class="rg-paw"></i>':'')+(win?crown:'')+'</div>';
  }
  let oldFocus=null;
  function pop(title,html){
    oldFocus=document.activeElement;
    q("#rg-pop-title").textContent=title;
    q(".rg-popcontent").innerHTML=html;
    mask.hidden=false;
    q(".rg-popcontent").scrollTop = 0;
    for(const sibling of phone.children)if(sibling!==mask)sibling.inert=true;
    q(".rg-headrow button").focus({preventScroll:true});
  }
  function close(){
    mask.hidden=true;
    q(".rg-popcontent").replaceChildren();
    for(const sibling of phone.children)sibling.inert=false;
    if(oldFocus?.isConnected)oldFocus.focus({preventScroll:true});
  }
  const bar = q(".rg-games"), body = q(".rg-body"), list = q(".rg-list"), share = q(".rg-share");
  const note = text => '<p class="rg-note" role="status">' + text + '</p>';
  const value = (n, unit, cls = "") => '<strong class="rg-value ' + cls + '">' + fmt(n) + '<span>' + unit + '</span></strong>';
  const button = (act, label, val = "", cls = "") => '<button type="button" class="' + cls + '" data-act="' + act + '" data-val="' + val + '">' + label + '</button>';
  const esc = text => String(text).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const dateText = day => {
    const d = new Date(day + "T00:00:00Z");
    return (d.getUTCMonth()+1) + "월 " + d.getUTCDate() + "일 (" + "일월화수목금토"[d.getUTCDay()] + ")";
  };
  const adjacent = (day, step) => new Date(Date.parse(day) + step * 86400000).toISOString().slice(0, 10);
  const todayKST = () => new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  let api, keys, selected, board, mine, revision = 0, timer, requests, periods;
  const current = token => root.open && revision === token;
  const reset = () => {
    clearTimeout(timer);
    requests?.abort();
    requests = new AbortController();
    if (!mask.hidden) close();
    return ++revision;
  };
  // Assign in nickname order, so a score change never swaps people's portraits.
  function portraits(id, rows) {
    const used = new Set();
    for (const r of [...rows].sort((a,b) => a.nick < b.nick ? -1 : a.nick > b.nick ? 1 : 0)) {
      const size = id === "food" ? 6 : 20;
      let slot = 0;
      for (const ch of id + r.nick) slot = (Math.imul(slot,31) + ch.codePointAt(0)) >>> 0;
      slot %= size;
      if (used.size === size) used.clear();
      while (used.has(slot)) slot = (slot + 1) % size;
      used.add(slot);
      r.slot = slot;
    }
  }
  function avatar(id, {slot}) {
    if (id === "food") return snack(slot);
    const animal = id === "animal";
    if (animal && (slot < 6 || slot === 14)) return pet(slot);
    const index = animal ? slot - 6 : slot, cols = animal ? 7 : 5;
    return '<i aria-hidden="true" class="rg-art rg-portrait ' + id + '" style="--x:' +
      (index % cols * 100 / (cols - 1)) + '%;--y:' + (Math.floor(index / cols) * 100 / 3) + '%"></i>';
  }

  async function load(id, period, signal) {
    const g = games[id];
    let data;
    if (g.kind === "day") {
      const raw = await api.daily(id, period, signal);
      if (!Array.isArray(raw?.people)) throw Error("standings");
      const today = raw.today || todayKST(), day = raw.day || period || today;
      if (period && period !== day) throw Error("date");
      const rows = raw.people.map(p => ({
        nick:p.nickname, place:Number(p.place) || 0,
        score:Number(id === "food" ? p.tries : p.best), tries:Number(p.tries) || 0, finished:Number(p.finished) || 0, found:Number(p.found) || 0
      }));
      const counts = new Map();
      for (const r of rows) counts.set(r.place, (counts.get(r.place) || 0) + 1);
      for (const r of rows) r.tied = r.place > 0 && counts.get(r.place) > 1;
      data = {rows, today, day, first:raw.first || day, previous:raw.previous, next:raw.next,
        history:raw.history || [], status:raw.status};
    } else if (id === "holdem") {
      data = await api.assets();
    } else {
      data = await api.season(id, period);
    }
    const self = data.rows.find(r => r.nick === api.nick) || data.viewer;
    return {...data, self, id, g};
  }
  function place(b,r) {
    if (!r) return "기록 없음";
    if (r.place) return (r.tied ? "공동 " : "") + r.place + "위";
    if (b.g.kind === "season") return "배치 중";
    return b.day === b.today ? "진행 중" : "미완주";
  }
  function sub(b,r) {
    if (b.id === "holdem") return "오늘 손익 " + money(r.net);
    if (b.id === "animal") return r.tries + "회 도전";
    if (b.id === "food") return r.place ? "간식 3개 발견" : r.found + "/3개 · " + r.tries + "번";
    return r.place ? r.w + "승 " + r.l + "패 " + (r.d ? r.d + "무 " : "") + "· 승률 " + r.rate + "%" : r.games + "/5판";
  }
  function gap(b,r) {
    if (!r) {
      if (b.id === "holdem") return "5핸드부터 순위에 올라요";
      if (b.g.kind === "season") return "5판을 두면 순위에 올라요";
      return b.day === b.today ? (b.id === "food" ? "간식 3개를 찾아보세요" : "한 판을 끝내면 기록이 남아요") : "이날은 참여하지 않았어요";
    }
    const own = sub(b,r);
    if (!r.place) return b.g.kind === "season" ? own + " · " + (5-r.games) + "판 더 하면 순위 진입" : own;
    if (b.id === "food") return r.place === 1 ? "가장 적은 횟수로 3개 발견!" : "간식 3개 발견 · 1위와 " + (r.score-b.rows[0].score) + "번 차이";
    if (b.id !== "animal") return own;
    if (r.place === 1 && r.tied) return b.rows.filter(x => x.place === 1).length + "명이 함께 1위예요!";
    const runnerUp = b.rows.find(a => a.place && a.score < r.score);
    if (r.place === 1 && runnerUp) return runnerUp.place + "위보다 " + fmt(r.score-runnerUp.score) + "점 앞서요!";
    const ahead = b.rows.filter(a => a.place && a.score > r.score).at(-1);
    return own + " · " + (ahead ? ahead.place + "위와 " + fmt(ahead.score-r.score) + "점 차이" : "모임 최고점!");
  }
  function periodBar(b) {
    const day = b.g.kind === "day";
    const refresh = '<button class="rg-refresh" data-act="refresh" aria-label="새로고침" type="button"><svg class="rg-line" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10a8 8 0 1 0 0 5m0-11v6h-6"/></svg></button>';
    if (b.id === "holdem") return "<span>누적 총자산</span><small>· 5핸드 이상</small>" + refresh;
    const old = day ? b.day !== b.today : b.index !== b.seasons.length-1;
    const start = day ? b.day <= b.first : b.index === 0;
    const side = (act, label, off) => '<button type="button" data-act="' + act + '" aria-label="' + label +
      (day ? ' 날짜' : ' 분기') + '"' + (off ? " disabled" : "") + '>' + icon(act) + '</button>';
    const when = day ? (old ? (b.day.slice(0,4) !== b.today.slice(0,4) ? b.day.slice(0,4)+"년 " : "") : "<span>오늘</span>") + dateText(b.day) : b.seasons[b.index].label;
    return side("prev","이전",start) + button("dates",icon("date")+when+icon("down"),"", "rg-current") +
      side("next","다음",!old) + (old ? button("now",day ? "오늘" : "이번 분기","","rg-now") : refresh);
  }
  function group(b) {
    if (!b.rows.length) return note("아직 참여 기록이 없어요.");
    return '<ol class="rg-board" aria-label="' + b.g.title + ' 순위">' + b.rows.map((r,i) => {
      const me = r.nick === api.nick, tone = b.id === "holdem" ? (r.net < 0 ? "rg-loss" : "rg-up") : "";
      const score = r.place ? value(r.score,b.g.unit,b.id === "holdem" ? "compact" : "") :
        '<strong class="rg-value pending">' + place(b,r) + '</strong>';
      return '<li class="rg-row ' + (me ? "me" : "") + '">' + button("player",
        medal(r.place) + avatar(b.id,r) + '<span class="rg-who"><strong>' + esc(r.nick) +
        (me ? '<span class="rg-mine">나</span>' : '') + '</strong><small class="' + tone + '">' +
        (r.tied ? place(b,r) + " · " : "") + sub(b,r) + '</small></span>' + score,i) + '</li>';
    }).join("") + '</ol>';
  }
  const line = (title,desc,points,top,day) => {
    const content = '<span class="rg-who"><strong>' + title + '</strong><small>' + desc + '</small></span>' + points;
    return '<li class="' + (top ? "me" : "") + '">' + (day ? button("history",content+icon("next"),day,"rg-attempt") :
      '<div class="rg-attempt">' + content + '</div>') + '</li>';
  };
  function history(title,html) {
    return '<div class="rg-histtitle">' + title + '</div><ol class="rg-board">' + html + '</ol>';
  }
  async function personal(b) {
    const r = b.self;
    if (b.id === "animal") {
      if (!b.history.length) return note("이날은 도전 기록이 없어요.");
      const finished = r?.finished || b.history.filter(x => x.score != null).length;
      return history("총 " + (r?.tries || b.history.length) + "회 도전 · " + finished + "회 완주" + (r?.tries > 20 ? " · 최근 20판" : ""), b.history.map(x => {
        const done = x.score != null, top = done && x.score === r?.score;
        return line(Number(x.attempt) + "번째" + (top ? '<span class="rg-mine">최고</span>' : ""),
          done ? "최대 " + Number(x.combo) + "콤보 · 황금칸 " + Number(x.gold) + "개 · 피버 " + Number(x.fevers) + "회" : "완주 전",
          done ? value(Number(x.score),"점") : "미완료",top);
      }).join(""));
    }
    if (b.id === "food") {
      const data = await api.foodHistory(b, requests.signal);
      const title = data.stats ? "완주 " + Number(data.stats.count) + "판 · 최고 " + Number(data.stats.best) + "번 · 평균 " + Number(data.stats.avg) + "번" : "최근 참여일 · 날짜를 눌러 순위 보기";
      return data.history.length ? history(title,data.history.map(x =>
        line(dateText(x.day),x.place ? x.place + "위" : "간식 3개 발견",value(Number(x.score),"번"),x.day === b.day,esc(x.day))
      ).join("")) : note(data.stats ? "아직 완주 기록이 없어요." : "최근 참여일에 완주한 기록이 없어요.");
    }
    if (!r) return note("아직 참여 기록이 없어요.");
    if (b.id === "holdem") {
      const d = await api.assetDetail(r.nick);
      return history("총 " + d.handCount + "핸드 · 누적 손익 " + money(d.totalNet),
        d.sessions.map(x => line(esc(x.date),esc(x.label) + " · " + x.handCount + "핸드",
          '<strong class="rg-value ' + (x.netAmount < 0 ? "rg-loss" : "rg-up") + '">' + money(x.netAmount) + '</strong>')).join("")) +
          button("player","상세 기록",b.rows.indexOf(r),"rg-retry");
    }
    return history(b.seasons[b.index].label + " · 총 " + r.games + "판", b.matches.map(x =>
      line(esc(x.opp) + " · " + x.result,esc(x.day),'<strong class="rg-value ' + (x.delta < 0 ? "rg-loss" : "rg-up") + '">' +
      (x.delta > 0 ? "+" : "") + x.delta + "점</strong>")).join("")) + button("player","상세 전적",b.rows.indexOf(r),"rg-retry");
  }
  const retry = () => note("기록을 불러오지 못했어요.") + button("retry","다시 시도","","rg-retry");
  async function switchPanel(personalMode) {
    mine = personalMode;
    const b = board;
    for (const el of q(".rg-tabs").children) el.setAttribute("aria-pressed",String(el.dataset.act === (mine ? "mine" : "group")));
    if (!mine) {list.innerHTML = group(b); return;}
    list.innerHTML = note("기록을 불러오는 중…");
    try {
      const html = await personal(b);
      if (b === board && mine) list.innerHTML = html;
    } catch {
      if (b === board && mine) list.innerHTML = retry();
    }
  }
  function hero(b) {
    const r = b.self;
    const points = r && (r.place || b.g.kind === "season"), unit = b.g.unit;
    q(".rg-best").innerHTML = '<div class="rg-tagline"><b>' + place(b,r) + '</b>' + b.g.label + '</div>' +
      (points ? '<strong class="rg-amount ' + (b.id === "holdem" || r.score >= 1000000 ? "dense" : "") + '">' + fmt(r.score) + '<span>' + unit + '</span></strong>' :
      '<strong class="rg-amount wait">' + (r ? (b.id === "food" ? r.tries + "번 도전" : "도전 중") : "아직 기록이 없어요") + '</strong>') +
      '<p>' + gap(b,r) + '</p>' + mascot(b.id,r?.place === 1);
  }

  const labels = { ready:"운동회 톡방에 공유", expired:"다시 공유 요청", sent:"공유 완료", claimed:"전송 확인 중", queued:"전송 대기 중", unknown:"톡방에서 전송 여부를 확인해 주세요" };
  function showShare(b, status) {
    b.status = status;
    share.disabled = !["ready","expired"].includes(status);
    share.hidden = !Object.hasOwn(labels,status);
    share.innerHTML = icon("chat") + (labels[status] || "");
    if (status === "queued" || status === "claimed") {
      clearTimeout(timer);
      timer = setTimeout(() => { if (board === b) checkShare(b,false); },5000);
    }
  }
  async function checkShare(b, send) {
    if (send && (share.hidden || share.disabled)) return;
    share.disabled = true;
    if (send) share.textContent = "공유 요청 중…";
    try {
      const result = await api.share(b,send,requests.signal);
      if (board !== b) return;
      if (b.id === "animal" && (result.day !== b.day || result.mine?.tries !== b.self.tries || result.mine?.best !== b.self.score)) {
        select(b.id,b.day); return;
      }
      showShare(b,result.status);
    } catch {
      if (board !== b) return;
      // A lost response may have reached the server. A retry must read first.
      share.hidden = false;
      share.textContent = "공유 상태 다시 확인";
      share.disabled = false;
      b.status = "check";
    }
  }

  function layout(showAll) {
    view.hidden = showAll; overview.hidden = !showAll;
    q(".rg-over").setAttribute("aria-expanded",String(showAll));
    q(".rg-over").innerHTML = showAll ? icon("prev") + "돌아가기" : icon("grid") + "한눈에";
  }
  async function select(id, period = null, keepPanel = false) {
    const token = reset();
    layout(false);
    selected = id;
    periods[id] = period;
    if (!keepPanel) mine = false;
    board = null;
    games[id].palette.forEach((v,i) => phone.style.setProperty(["--base","--flare","--rim","--highlight"][i],v));
    for (const b of bar.children) b.setAttribute("aria-pressed",String(b.dataset.val === id));
    body.scrollTop = 0;
    share.hidden = true;
    q(".rg-period").hidden = q(".rg-tabs").hidden = q(".rg-best").hidden = true;
    list.innerHTML = note("순위를 불러오는 중…") + (period && games[id].kind === "day" ? button("now","오늘","","rg-retry") : "");
    try {
      const data = await load(id,period,requests.signal);
      if (!current(token)) return;
      board = data;
      portraits(id,board.rows);
      q(".rg-period").hidden = q(".rg-tabs").hidden = q(".rg-best").hidden = false;
      q(".rg-period").innerHTML = periodBar(board);
      hero(board);
      q(".rg-tabs span").textContent = (board.total || board.rows.length) + "명";
      switchPanel(mine);
      if (board.g.kind === "day" && board.self?.place && board.day === board.today && api.mayShare(id)) {
        if (id === "animal") showShare(board,board.status);
        else checkShare(board,false);
      }
    } catch {
      if (current(token)) list.innerHTML = retry();
    }
  }
  function allGames() {
    const token = reset();
    board = null;
    layout(true);
    overview.innerHTML = "<h3>내 순위 한눈에</h3>" + keys.map(id =>
      button("jump",games[id].art + '<span class="rg-who"><strong>' + games[id].title + '</strong><small>불러오는 중…</small></span>',id,"rg-jump")).join("");
    overview.scrollTop = 0;
    keys.forEach(async id => {
      const el = overview.querySelector('[data-val="' + id + '"]');
      try {
        const b = await load(id,null,requests.signal);
        if (!current(token)) return;
        const r = b.self, first = b.rows.find(a => a.place === 1), extra = b.rows.filter(a => a.place === 1).length-1;
        el.querySelector("small").textContent = ({day:"오늘",season:"이번 분기",total:"누적"})[b.g.kind] +
          (first ? " · 1위 " + first.nick + (extra ? " 외 " + extra + "명" : "") : " · 1위 없음");
        el.insertAdjacentHTML("beforeend",'<span class="rg-value"><small>' + place(b,r) + '</small>' +
          (r?.place ? fmt(r.score) + b.g.unit : "—") + '</span>' + icon("next"));
      } catch {
        if (current(token)) el.querySelector("small").textContent = "눌러서 다시 확인";
      }
    });
  }
  function dates() {
    if (board.g.kind === "day") {
      pop("순위 날짜",'<input aria-label="순위 날짜" class="rg-dateinput" type="date">' + button("now","오늘","","rg-retry"));
      const input = q(".rg-dateinput");
      input.min = board.first; input.max = board.today; input.value = board.day;
      input.onchange = () => { if (input.value && input.validity.valid) select(selected,input.value,true); };
    } else {
      pop("분기 선택",board.seasons.map((s,i) => '<button type="button" class="rg-choice" data-act="season" data-val="' + i +
        '" aria-pressed="' + (i === board.index) + '">' + s.label + icon("next") + '</button>').reverse().join(""));
    }
  }
  async function detail(i) {
    const b = board, r = i < 0 ? b.self : b.rows[i];
    if (!r) return;
    if (b.g.kind === "season") {
      pop("상세 전적",'<div class="rank-dark" id="rank-detail"></div>');
      try { await api.detail(b,r.nick); } catch { if (q("#rank-detail")) q("#rank-detail").textContent = "전적을 불러오지 못했어요."; }
      return;
    }
    if (b.id === "holdem") {
      pop("홀덤 상세 기록",'<div class="holdem-asset-ranking-detail" id="holdem-asset-ranking-detail">불러오는 중…</div>');
      const target = q("#holdem-asset-ranking-detail");
      try {
        const result = await api.assetDetail(r.nick);
        if (target.isConnected) api.renderAssets(result);
      } catch {
        target.textContent = "상세 기록을 불러오지 못했어요.";
      }
      return;
    }
    const diff = b.self?.place && r.place && b.self !== r ? Math.abs(b.self.score-r.score) : null;
    pop(b.g.title, '<div class="rg-detailhead">' + avatar(b.id,r) + '<span class="rg-who"><strong>' + esc(r.nick) +
      '</strong><small>' + place(b,r) + '</small></span>' + (r.place ? value(r.score,b.g.unit) : "") + '</div>' +
      '<p class="rg-data">' + dateText(b.day) + '<b>' + sub(b,r) + '</b></p>' +
      (diff !== null ? '<p class="rg-data">내 기록과 차이<b>' + fmt(diff) + b.g.unit + '</b></p>' : "") +
      (r === b.self ? button("mine","내 기록 보기","","rg-retry") : ""));
  }
  function exit() {
    reset();
    board = null;
    api = null;
    root.close();
  }
  root.addEventListener("cancel",e => {
    e.preventDefault();
    if (mask.hidden) exit(); else close();
  });
  root.addEventListener("keydown",e => e.stopPropagation());
  root.addEventListener("click",e => {
    if (e.target === mask) return close();
    if (e.target === root) return exit();
    const el = e.target.closest("button[data-act]");
    if (!el || el.disabled) return;
    const {act,val} = el.dataset;
    if (act === "exit") return exit();
    if (act === "close") return close();
    if (act === "overview") return overview.hidden ? allGames() : select(selected,periods[selected],true);
    if (act === "help") return pop("순위 기준",keys.map(id =>
      '<div class="rg-popitem rg-rule">' + games[id].art + '<span class="rg-who"><strong>' + games[id].title +
      '</strong><small>' + games[id].rule + '</small></span></div>').join(""));
    if (act === "game" || act === "jump") return select(val,act === "jump" ? null : periods[val]);
    if (act === "retry" || act === "refresh") return select(selected,periods[selected],true);
    if (act === "now") return select(selected,null,true);
    if (!board) return;
    if (act === "share") return checkShare(board,board.status !== "check");
    if (act === "player") return detail(Number(val));
    if (act === "mine" || act === "group") {
      if (!mask.hidden) close();
      return switchPanel(act === "mine");
    }
    if (act === "dates") return dates();
    if (act === "history") return select(selected,val);
    if (act === "season") return select(selected,board.seasons[Number(val)].key);
    if (act === "prev" || act === "next") {
      const step = act === "prev" ? -1 : 1;
      if (board.g.kind === "season") return select(selected,board.seasons[board.index+step].key,mine);
      return select(selected,(step < 0 ? board.previous : board.next) || adjacent(board.day,step),mine);
    }
  });
  function open(context,source,period) {
    api = source;
    periods = {};
    keys = Object.keys(games).filter(api.visible);
    bar.style.setProperty("--count",keys.length);
    bar.innerHTML = keys.map(id => button("game",games[id].art+games[id].title,id)).join("");
    if (!root.open) root.showModal();
    selected = keys.includes(context) ? context : keys[0];
    mine = false;
    if (context && context !== "all" && !keys.includes(context)) return allGames();
    select(selected,period);
  }
  function update(game) {
    if (root.open && mask.hidden && board?.g.kind === "season" && (!game || game === selected) &&
        board.index === board.seasons.length-1) select(selected,null,true);
  }
  return {open,update,close,exit};
})();
