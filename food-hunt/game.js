window.FoodHunt = (function () {
  "use strict";
  function template() { return document.getElementById("food-template").content; }
  function rules() {
    return { title: "간식 찾기 규칙", html: Array.from(template().querySelectorAll("#help p"), p => p.outerHTML).join("") };
  }
  function enter(screen, api) {
    const root = screen.shadowRoot || screen.attachShadow({ mode: "open" });
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = api.assetUrl("food-hunt/style.css");
    const wrap = document.createElement("div");
    wrap.className = "board-wrap";
    wrap.appendChild(template().cloneNode(true));
    root.replaceChildren(css, wrap);
    screen.scrollTop = 0;
    const $ = id => root.getElementById(id);
    let timer, disposed = false;
    function leave() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      screen.removeEventListener("keydown", onKey);
      root.replaceChildren();
      api.leave();
    }
    function onKey(event) {
      if (event.key === "Escape" && !$("popup").open) leave();
    }
    screen.addEventListener("keydown", onKey);
    $("back").onclick = leave;
    $("back").focus({ preventScroll: true });
    const names=['김밥','치킨','딸기 케이크'];
    const slots=[...root.querySelectorAll('.menu div')];
    let data, busy=false, failed=false;
    const cells=Array.from({length:77},(_,i)=>{
      const cell=document.createElement('button');
      cell.className='tile closed';
      cell.setAttribute('aria-label',label(i));
      cell.onclick=()=>{
        if(!data||busy||failed||data.done||data.opened.some(c=>c.i===i))return;
        load(i);
      };
      $('grid').appendChild(cell);
      return cell;
    });
    function label(i){return 'ABCDEFG'[i%7]+(1+Math.floor(i/7))}
    function art(food){
      const icon=document.createElement('i');
      icon.className='art f'+food;
      return icon;
    }
    function hits(){return data.opened.filter(c=>c.food!==undefined)}
    function draw(){
      const {opened,day,done}=data;
      const last=opened.at(-1);
      const map=new Map(opened.map(c=>[c.i,c]));
      const found=hits();
      $('date').dateTime=day;
      $('date').textContent=Number(day.slice(5,7))+'월 '+Number(day.slice(-2))+'일';
      $('found').textContent=found.length+' / 3';
      $('tries').textContent=opened.length+'회';
      slots.forEach((s,i)=>s.classList.toggle('got',found.some(c=>c.food===i)));
      cells.forEach((btn,i)=>{
        const c=map.get(i);
        btn.setAttribute('aria-disabled',String(done||!!c));
        btn.setAttribute('aria-label',label(i)+' '+(!c?(done?'미탐색':'열기'):c.food!==undefined?names[c.food]:c.d+'칸'));
        const style=!c?(done?'closed faded':'closed'):c.food!==undefined?'hit':'open d'+c.d;
        btn.className='tile '+style+(last&&c===last?' last':'');
        if(c?.food!==undefined)btn.replaceChildren(art(c.food));
        else btn.textContent=c?.d??'';
      });
      $('result').hidden=!done;
      $('message').textContent=done?opened.length+'번 만에 간식 세 가지를 다 찾았어요!':
        !last?'숫자는 남은 간식까지의 최단 거리예요. 상하좌우로 세세요.':
        last.food!==undefined?names[last.food]+' 발견! 남은 간식 기준으로 숫자가 바뀌었어요.':
        label(last.i)+'에서 가장 가까운 간식까지 '+last.d+'칸 · 대각선은 2칸';
    }
    function modal(id,title){
      ['records','help','finish'].forEach(k=>$(k).hidden=k!==id);
      $('title').textContent=title;
      if(!$('popup').open)$('popup').showModal();
    }
    function finish(){
      if(!data?.done)return;
      const n=data.opened.length;
      $('score').textContent=n+'번 만에 완성한 오늘의 간식';
      root.querySelector('.plate').replaceChildren(...hits().map(c=>art(c.food)));
      const turns=data.opened.flatMap((m,i)=>m.food!==undefined?[i+1]:[]);
      $('share').value=['동네운동회 · 오늘의 간식 찾기',data.day+'  /  7×11',data.nickname+'님이 '+n+'번 만에 간식 3개 완성!','발견 순서  '+turns.join('회 → ')+'회'].join(String.fromCharCode(10));
      $('feedback').textContent='';
      modal('finish','오늘의 간식 완성!');
    }
    $('copy').onclick=async()=>{
      const field=$('share');field.focus();field.select();
      let ok=false;
      try{await navigator.clipboard.writeText(field.value);ok=true}catch{try{ok=document.execCommand('copy')}catch{}}
      $('feedback').textContent=ok?'복사했어요. 카톡에 붙여넣어 주세요.':'선택된 결과를 길게 눌러 복사해 주세요.';
    };
    $('result').onclick=finish;
    $('rules').onclick=()=>modal('help','간식 찾는 법');
    $('close').onclick=()=>$('popup').close();
    $('history').onclick=()=>{
      if(!data)return;
      const {stats,history}=data;
      $('metrics').replaceChildren();
      for(const [title,n,unit] of [['완주',stats.count,'판'],['최고',stats.best,'회'],['평균',stats.avg,'회']]){
        const stat=document.createElement('span'),b=document.createElement('b');
        b.textContent=n===null?'—':n+unit;
        stat.append(title,b);$('metrics').append(stat);
      }
      $('past').textContent=history.length?'':'첫 판을 완성하면 기록이 남아요.';
      for(const score of history){
        const row=document.createElement('div'),b=document.createElement('b');
        row.className='item';b.textContent=score.score+'회';
        row.append(score.day,b);$('past').append(row);
      }
      modal('records','내 기록');
    };
    async function load(i){
      if(busy)return;
      busy=true;
      const play=Number.isInteger(i);
      try{
        const previous=data;
        const next=await api.play(play?data.day:null,play?i:null);
        if (disposed) return;
        data=next;
        failed=false;
        $('retry').hidden=true;
        if(previous&&data.day!==previous.day)$('popup').close();
        draw();
        if(play&&previous.day!==data.day)$('message').textContent='새로운 날이 시작됐어요. 첫 칸을 다시 선택해 주세요.';
        if(play&&data.done&&!previous.done)finish();
      }catch(error){
        if (disposed) return;
        failed=true;
        $('message').textContent=error.message==='account'?'로비에서 다시 로그인해 주세요.':'기록을 확인하지 못했어요. 연결을 다시 확인해 주세요.';
        $('retry').hidden=false;
      }finally{busy=false}
    }
    $('retry').onclick=()=>load();
    const resume=()=>{if(!document.hidden)load()};
    document.addEventListener('visibilitychange',resume);
    function resetAtMidnight(){
      const now=new Date();
      const midnight=new Date(now.getTime()+9*3600000);
      midnight.setUTCHours(24,0,0,500);
      timer=setTimeout(()=>{load();resetAtMidnight()},midnight.getTime()-9*3600000-now.getTime());
    }
    load();
    resetAtMidnight();
  }
  return { enter, rules };
})();
