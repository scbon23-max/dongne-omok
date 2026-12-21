window.FoodHunt = (function () {
  "use strict";
  const columns=7, rows=9, cellCount=columns*rows;
  function template() { return document.getElementById("food-template").content; }
  function rules() {
    return { title: "간식 찾기 규칙", html: template().querySelector(".food-guide").outerHTML };
  }
  function prepare(screen, assetUrl) {
    if (screen.shadowRoot) return screen.shadowRoot;
    const root = screen.attachShadow({ mode: "open" });
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = assetUrl("food-hunt/style.css");
    css.onerror = () => { css.dataset.failed = "1"; };
    root.appendChild(css);
    return root;
  }
  function enter(screen, api) {
    const root = prepare(screen, api.assetUrl);
    const css = root.querySelector("link");
    function retryStyle() {
      if (css.dataset.failed) {
        delete css.dataset.failed;
        css.href = api.assetUrl("food-hunt/style.css") + "&retry=" + Date.now();
      }
    }
    retryStyle();
    const wrap = document.createElement("div");
    wrap.className = "board-wrap";
    wrap.appendChild(template().cloneNode(true));
    root.appendChild(wrap);
    // Resolve against the game page once. A relative CSS URL can use the nested stylesheet directory instead.
    const spriteURL = new URL(api.assetUrl("food-hunt/foods.png"), document.baseURI).href;
    const preload = new Image();
    preload.src = spriteURL;
    screen.scrollTop = 0;
    const $ = id => root.getElementById(id);
    let timer, retryTimer, prizeTimer, request, disposed = false;
    function leave() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      clearTimeout(retryTimer);
      clearTimeout(prizeTimer);
      request?.abort();
      cancelRank();
      cancelBook();
      clearShare();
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
    $("back").focus({ preventScroll: true });
    const names=[
      '김밥','치킨','딸기 케이크',
      '떡볶이','붕어빵','호떡','어묵꼬치','순대','타코야끼','계란빵','닭꼬치','소떡소떡','군밤',
      '햄버거','피자','감자튀김','핫도그','샌드위치','치즈볼','타코','나초','팝콘','프레첼',
      '도넛','마카롱','크루아상','초코칩 쿠키','아이스크림콘','푸딩','초콜릿','와플','컵케이크','팥빙수',
      '라면','짜장면','초밥','삼겹살','비빔밥','돈까스','만두','스파게티','쌀국수','오므라이스',
      '딸기','수박','복숭아','포도','바나나','파인애플','체리','군고구마','버블티','딸기우유',
      '약과','꽈배기','호두과자','인절미','꿀떡','송편','양갱','뻥튀기','달고나','유과',
      '솜사탕','무지개 막대사탕','곰돌이 젤리','마시멜로','감자칩','초코파이','초코 막대과자','딸기 탕후루','슈크림빵','쌍쌍바'
    ];
    const slots=[...root.querySelectorAll('.menu div')];
    let data, pending=null, busy=false, blocked=false, failures=0;
    let practice=null, available=null, firstTap=null;
    let testing=false, official=null;
    const cells=Array.from({length:cellCount},(_,i)=>{
      const cell=document.createElement('button');
      cell.className='tile closed';
      cell.setAttribute('aria-label',label(i));
      cell.onclick=()=>{
        if(blocked || trialBusy || !$('celebrate').hidden || data?.done || data?.opened.some(c=>c.i===i))return;
        if(!data){
          if(firstTap===null){firstTap=i;cell.classList.add('waiting')}
          $('food-status').textContent='첫 칸을 선택했어요. 연결 중…';
          return;
        }
        if(trialFailed)return;
        if(testing || practice)return practiceTurn(i);
        if(pending || busy)return;
        load(i);
      };
      $('grid').appendChild(cell);
      return cell;
    });
    function label(i){return 'ABCDEFG'[i%columns]+(1+Math.floor(i/columns))}
    function art(food){
      const icon=document.createElement('i');
      icon.className='art f'+food;
      icon.setAttribute('aria-hidden','true');
      const fallback=document.createElement('span');
      fallback.textContent=['🍙','🍗','🍰'][food] || '🍽️';
      const image=document.createElement('img');
      image.alt='';
      image.draggable=false;
      image.onload=()=>{
        if(image.naturalWidth>0)icon.classList.add('ready');
      };
      image.onerror=()=>icon.classList.remove('ready');
      icon.append(fallback,image);
      if(food<3)image.src=spriteURL;
      else{
        const tile=(food-3)%10;
        image.className='sheet';
        image.style.transform='translate('+(-20*(tile%5))+'%,'+(tile<5?0:-50)+'%)';
        const page=1+Math.floor((food-3)/10);
        image.src=new URL(api.assetUrl('food-hunt/snacks-'+page+'.webp'),document.baseURI).href;
      }
      return icon;
    }
    function hits(){return data.opened.filter(c=>c.food!==undefined)}
    function drawSlots(found){
      slots.forEach((slot,n)=>{
        const hit=found[n];
        const key=hit?String(hit.food):'?';
        if(slot.dataset.food===key)return;
        slot.dataset.food=key;
        slot.classList.toggle('got',!!hit);
        slot.replaceChildren(hit?art(hit.food):mystery(),hit?names[hit.food]:'미발견');
      });
    }
    function draw(){
      const {opened,day,done}=data;
      const last=opened.at(-1);
      const map=new Map(opened.map(c=>[c.i,c]));
      const found=hits();
      updateTrial();
      $('history').disabled=!!practice;
      $('date').dateTime=day||'';
      $('date').textContent=testing?'테스트':practice?'연습판':Number(day.slice(5,7))+'월 '+Number(day.slice(-2))+'일';
      $('found').textContent=found.length+' / 3';
      $('tries').textContent=opened.length+'회';
      drawSlots(found);
      cells.forEach((btn,i)=>{
        const c=map.get(i);
        btn.setAttribute('aria-disabled',String(done||!!c));
        btn.setAttribute('aria-label',label(i)+' '+(!c?(done?'미탐색':'열기'):c.food!==undefined?names[c.food]:c.d+'칸'));
        const style=!c?(done?'closed faded':'closed'):c.food!==undefined?'hit':'open d'+c.d;
        btn.className='tile '+style+(last&&c===last?' last':'');
        if(c?.food!==undefined){
          if(!btn.firstElementChild?.classList.contains('f'+c.food))btn.replaceChildren(art(c.food));
        }
        else btn.textContent=c?.d??'';
      });
      $('result').hidden=!done;
      $('result').textContent=testing?'테스트 결과 보기':practice?'연습 결과 보기':'오늘의 결과 보기';
      $('food-status').textContent=done?opened.length+'번 만에 간식 세 가지를 다 찾았어요!':
        !last?'별을 눌러 간식 3개를 찾아보세요!':
        last.food!==undefined?names[last.food]+' 발견! 남은 간식까지의 거리예요.':
        label(last.i)+'에서 가장 가까운 간식까지 '+last.d+'칸';
    }
    function modal(id,title){
      if(id!=='finish')clearShare();
      ['book','records','help','finish'].forEach(k=>$(k).hidden=k!==id);
      $('title').textContent=title;
      if(!$('popup').open)$('popup').showModal();
    }
    function finish(){
      if(!data?.done)return;
      const n=data.opened.length;
      $('score').textContent=n+'번 만에 완성한 오늘의 간식';
      root.querySelector('.plate').replaceChildren(...hits().map(c=>art(c.food)));
      $('club-share').hidden=$('share').hidden=!!practice;
      $('feedback').textContent='';
      $('result-book').hidden=$('result-rank').hidden=!!practice;
      if(practice){
        $('score').textContent=(testing?'테스트 완주 · ':'연습판 완주 · ')+n+'회';
        modal('finish',testing?'테스트 성공!':'연습 성공!');
        return;
      }
      modal('finish','오늘의 간식 완성!');
      $('share').textContent=data.nickname+'님 · '+n+'번 만에 완주';
      checkShare(false);
    }
    let shareTimer,shareRequest;
    function clearShare(){
      clearTimeout(shareTimer);
      shareRequest?.abort();
      shareRequest=null;
    }
    function shareOpen(){
      return !disposed && !practice && !testing && data?.done && $('popup').open && !$('finish').hidden;
    }
    async function checkShare(send){
      if(!shareOpen() || (send && $('club-share').disabled))return;
      clearShare();
      const day=data.day;
      const button=$('club-share');
      button.disabled=true;
      if(send || !['전송 대기 중','전송 확인 중'].includes(button.textContent))
        button.textContent=send?'공유 요청 중…':'확인 중…';
      const ctrl=new AbortController();
      shareRequest=ctrl;
      const timeout=setTimeout(()=>ctrl.abort(),9000);
      try{
        const info=await api.share(day,send,ctrl.signal);
        if(ctrl!==shareRequest || !shareOpen() || day!==data.day)return;
        const states={
          ready:['운동회 톡방에 공유','동운이가 메인방에만 보내요 · 하루 한 번'],
          queued:['전송 대기 중','동운이가 요청을 확인하고 있어요.'],
          claimed:['전송 확인 중','동운이가 요청을 받았어요.'],
          sent:['✓ 운동회 톡방에 공유 완료',''],
          expired:['다시 공유 요청','동운이가 요청을 받지 못했어요.'],
          unknown:['전송 여부 확인 필요','중복 방지를 위해 다시 보내지 않아요. 톡방을 확인해 주세요.']
        };
        const state=states[info.status];
        if(!state || !Number.isInteger(info.place) || info.place<1)throw new Error('connection');
        $('share').textContent='🍪 오늘의 간식 찾기\n'+data.nickname+'님 · '+info.tries+'번 만에 완주 · 현재 '+(info.tied?'공동 ':'')+info.place+'위';
        button.textContent=state[0];
        $('feedback').textContent=state[1];
        button.disabled=!['ready','expired'].includes(info.status);
        button.onclick=()=>checkShare(true);
        if(info.status==='queued'||info.status==='claimed'){
          shareTimer=setTimeout(()=>checkShare(false),4000);
        }
      }catch(error){
        if(ctrl!==shareRequest || !shareOpen())return;
        const reason={day:'오늘 완주한 기록만 공유할 수 있어요.',account:'다시 로그인해 주세요.',incomplete:'공식 판을 완주해 주세요.',nickname:'공유할 수 없는 닉네임이에요.'}[error.message];
        button.disabled=!!reason;
        button.textContent=reason?'공유 불가':'공유 상태 다시 확인';
        $('feedback').textContent=reason||'연결을 확인해 주세요. 상태 확인만으로는 메시지를 보내지 않아요.';
        button.onclick=()=>checkShare(false);
      }finally{
        clearTimeout(timeout);
        if(shareRequest===ctrl)shareRequest=null;
      }
    }
    $('popup').addEventListener('close',()=>{if(!$('popup').open)clearShare()});
    $('result').onclick=finish;
    $('rules').onclick=()=>modal('help','간식 찾는 법');
    $('close').onclick=()=>$('popup').close();
    let bookRequest=null, collection=new Map(), ownedOnly=false;
    function cancelBook(){
      bookRequest?.abort();
      bookRequest=null;
    }
    function renderBook(){
      const owned=collection.size;
      const total=[...collection.values()].reduce((sum,x)=>sum+x.total,0);
      $('book-count').textContent=owned+' / '+names.length+'종';
      $('book-total').textContent='누적 '+total+'개';
      $('book-meter').max=names.length;
      $('book-meter').value=owned;
      $('book-all').setAttribute('aria-pressed',String(!ownedOnly));
      $('book-owned').setAttribute('aria-pressed',String(ownedOnly));
      const list=$('book-grid');
      list.replaceChildren();
      const order=names.map((_,i)=>i);
      if(ownedOnly)order.sort((a,b)=>(collection.get(b)?.total||0)-(collection.get(a)?.total||0));
      for(const id of order){
        const item=collection.get(id);
        if(!item && ownedOnly)continue;
        const card=document.createElement(item?'button':'div');
        card.className='sticker'+(item?'':' locked');
        const name=document.createElement('strong'),count=document.createElement('span');
        name.textContent=item?names[id]:'미발견';
        count.textContent=item?item.total+'회':'#'+String(id+1).padStart(2,'0');
        card.append(art(id),name,count);
        if(item)card.onclick=()=>{
          $('book-index').hidden=true;
          $('book-detail').hidden=false;
          $('book-icon').replaceChildren(art(id));
          $('book-name').textContent=names[id];
          $('book-times').textContent=item.total+'회 발견';
          $('book-first').textContent=item.first_day;
          $('book-last').textContent=item.last_day;
          $('book-best').textContent=item.best+'번째 선택';
          $('book-return').onclick=()=>{
            $('book-detail').hidden=true;
            $('book-index').hidden=false;
            card.focus({preventScroll:true});
          };
          $('book-return').focus({preventScroll:true});
        };
        list.appendChild(card);
      }
      list.scrollTop=0;
      $('book-state').textContent=owned?'':'공식 판에서 간식을 찾으면 여기에 모여요.';
    }
    $('book-all').onclick=()=>{ownedOnly=false;renderBook()};
    $('book-owned').onclick=()=>{ownedOnly=true;renderBook()};
    async function openBook(){
      if(!data || practice || testing || blocked || busy || pending || !$('celebrate').hidden)return;
      cancelBook();
      const ctrl=new AbortController();
      bookRequest=ctrl;
      $('book-grid').replaceChildren();
      $('book-detail').hidden=$('book-index').hidden=$('book-retry').hidden=true;
      $('book-state').textContent='도감을 여는 중…';
      modal('book','내 간식 도감');
      const timeout=setTimeout(()=>ctrl.abort(),8000);
      try{
        const response=await api.collection(ctrl.signal);
        if(bookRequest!==ctrl || disposed || !$('popup').open)return;
        collection=new Map(response.items.map(it=>[it.id,it]));
        ownedOnly=false;
        $('book-index').hidden=false;
        renderBook();
      }catch(error){
        if(bookRequest!==ctrl || disposed)return;
        $('book-state').textContent=error.message==='account'?'다시 로그인해 주세요.':'도감을 불러오지 못했어요.';
        $('book-retry').hidden=false;
      }finally{
        clearTimeout(timeout);
        if(bookRequest===ctrl)bookRequest=null;
      }
    }
    $('open-book').onclick=$('result-book').onclick=$('book-retry').onclick=openBook;
    $('popup').addEventListener('close',()=>{if(!$('popup').open)cancelBook()});

    // The server computes ranks for a single Korean calendar day. Ignore outdated replies.
    let rankRequest=null, selectedDay=null, previousDay=null, nextDay=null;
    function cancelRank(){
      rankRequest?.abort();
      rankRequest=null;
    }
    function renderPlayers(board){
      const {day,today,people}=board;
      const field=$('rank-day');
      selectedDay=day;
      field.min=board.first;
      field.max=today;
      field.value=day;
      previousDay=board.previous;
      nextDay=board.next || (day<today?today:null);
      $('prev-day').disabled=!previousDay;
      $('next-day').disabled=!nextDay;
      const completed=people.filter(p=>p.place!=null).length;
      $('rank-info').textContent=people.length?'참여 '+people.length+'명 · 완주 '+completed+'명':'참여 기록이 없어요.';
      const list=$('players');
      const ties=new Set(people.filter((p,i)=>i && p.place===people[i-1].place).map(p=>p.place));
      list.replaceChildren();
      for(const p of people){
        const row=document.createElement('div'),name=document.createElement('strong');
        const place=document.createElement('span'),score=document.createElement('b');
        const finished=p.place!=null;
        const mine=p.nickname===data.nickname;
        row.className='rank-line'+(mine?' mine':'')+(p.place===1?' top':'');
        place.textContent=finished?(ties.has(p.place)?'공동 ':'')+p.place+'위':day===today?'진행 중':'미완주';
        name.textContent=p.nickname+(mine?' (나)':'');
        score.textContent=(finished?'':p.found+'/3 · ')+p.tries+'회';
        row.append(place,name,score);
        list.appendChild(row);
      }
    }
    async function loadRank(day){
      cancelRank();
      const controller=new AbortController();
      rankRequest=controller;
      selectedDay=day;
      if(day)$('rank-day').value=day;
      $('players').replaceChildren();
      $('rank-info').textContent='순위를 불러오는 중…';
      $('prev-day').disabled=$('next-day').disabled=true;
      const timeout=setTimeout(()=>controller.abort(),8000);
      try{
        const board=await api.standings(day,controller.signal);
        if(!disposed && controller===rankRequest)renderPlayers(board);
      }catch(error){
        if(!disposed && controller===rankRequest)
          $('rank-info').textContent=error.message==='account'?'다시 로그인해 주세요.':'순위를 불러오지 못했어요.';
      }finally{
        clearTimeout(timeout);
        if(controller===rankRequest)rankRequest=null;
      }
    }
    $('prev-day').onclick=()=>previousDay && loadRank(previousDay);
    $('next-day').onclick=()=>nextDay && loadRank(nextDay);
    $('rank-today').onclick=()=>loadRank(null);
    $('rank-refresh').onclick=()=>loadRank(selectedDay);
    $('rank-day').onchange=()=>{
      const input=$('rank-day');
      if(input.value && input.validity.valid)loadRank(input.value);
      else input.value=selectedDay||data.day;
    };
    $('popup').addEventListener('close',()=>{if(!$('popup').open)cancelRank()});
    $('history').onclick=$('result-rank').onclick=()=>{
      if(!data || practice || !$('celebrate').hidden)return;
      const {stats,history}=data;
      $('metrics').replaceChildren();
      for(const [title,n,unit] of [['완주',stats.count,'판'],['최고',stats.best,'회'],['평균',stats.avg,'회']]){
        const stat=document.createElement('span'),b=document.createElement('b');
        b.textContent=n===null?'—':n+unit;
        stat.append(title,b);$('metrics').append(stat);
      }
      $('past').textContent=history.length?'':'완주하면 여기에 기록이 남아요.';
      if(history.length){
        const caption=document.createElement('small');
        caption.textContent='최근 10판 · 날짜를 누르면 그날의 순위가 열려요.';
        $('past').appendChild(caption);
      }
      for(const score of history){
        const row=document.createElement('button'),b=document.createElement('b');
        row.className='item';b.textContent=score.score+'회 ›';
        row.append(score.day,b);$('past').append(row);
        row.onclick=()=>{loadRank(score.day);$('popup').scrollTop=0};
      }
      modal('records','기록·순위');
      $('popup').scrollTop=0;
      $('rank-day').value=data.day;
      loadRank(null);
    };

    // Trial requests return only fresh test layouts. Trial moves never call the daily RPC.
    const trialButtons=[...root.querySelectorAll('.trial-start')];
    let trialBusy=false, trialFailed=false, lastLayout=null;
    function updateTrial(){
      $('open-book').disabled=!data || !!practice || busy || !!pending || blocked || trialBusy;
      const allowed=api.canTest===true && !!data && (!practice || testing) && !blocked;
      $('trial-panel').hidden=!allowed;
      $('trial-panel').classList.toggle('is-test',testing);
      $('trial-return').hidden=!testing && !trialFailed;
      $('trial-return').disabled=trialBusy;
      $('trial-label').textContent=trialBusy?'테스트 준비 중…':trialFailed?'테스트 대기':testing?'테스트 · 기록 제외':'공식 모드 · 순위 반영';
      for(const button of trialButtons){
        button.hidden=!allowed || trialFailed;
        button.textContent=testing?'다시 하기':'테스트 시작';
        button.disabled=trialBusy || busy || !!pending;
      }
    }
    async function beginTrial(){
      if(api.canTest!==true || !data || blocked || (practice && !testing) ||
        busy || trialBusy || pending || !$('celebrate').hidden)return;
      trialBusy=true;
      trialFailed=false;
      clearTimeout(retryTimer);
      $('popup').close();
      screen.scrollTop=0;
      notice();
      updateTrial();
      const controller=new AbortController();
      request=controller;
      const timeout=setTimeout(()=>controller.abort(),6000);
      try{
        const reply=await api.trial(controller.signal);
        if(disposed)return;
        const layout=reply.layouts?.find(cells=>
          Array.isArray(cells) && cells.length===3 && new Set(cells).size===3 &&
          cells.every(i=>Number.isInteger(i) && i>=0 && i<cellCount) &&
          (!lastLayout || cells.some(i=>!lastLayout.includes(i))));
        if(!layout)throw new Error('layout');
        if(!testing)official=data;
        lastLayout=layout;
        testing=true;
        root.querySelector('.plate').replaceChildren();
        $('share').textContent='';
        startPractice(layout);
      }catch(error){
        if(disposed)return;
        trialFailed=true;
        notice('테스트 연결 실패 · 입력 잠김','다시 시도');
      }finally{
        clearTimeout(timeout);
        request=null;
        trialBusy=false;
        if(!disposed)updateTrial();
      }
    }
    for(const button of trialButtons)button.onclick=beginTrial;
    $('trial-return').onclick=()=>{
      if(trialBusy || !$('celebrate').hidden)return;
      if(trialFailed && !testing){
        trialFailed=false;
        notice();
        updateTrial();
        load();
        return;
      }
      if(!testing || !official)return;
      testing=false;
      trialFailed=false;
      const saved=official;
      official=null;
      root.querySelector('.plate').replaceChildren();
      adopt(saved);
      screen.scrollTop=0;
      load();
    };
    updateTrial();

    function mystery(){
      const badge=document.createElement('i');
      badge.className='mystery';
      badge.textContent='?';
      badge.setAttribute('aria-hidden','true');
      return badge;
    }
    function showPrize(food){
      const layer=$('celebrate');
      const total=hits().length;
      const duration=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?900:data.done?1900:1450;
      $('prize').replaceChildren(art(food));
      $('cheer').textContent=names[food]+' 발견!';
      $('progress').textContent=data.done?'3 / 3  ·  모두 찾았어요!':total+' / 3  ·  '+(3-total)+'개 남았어요';
      layer.setAttribute('aria-label', $('cheer').textContent+' '+$('progress').textContent+' · 닫기');
      layer.style.setProperty('--duration',duration+'ms');
      const colors=['#ffd468','#f3612a','#0e2a3a','#38a69c','#ffffff'];
      const pieces=Array.from({length:32},(_,n)=>{
        const bit=document.createElement('i');
        const angle=n*Math.PI/16, radius=35+(n*13%24);
        bit.style.setProperty('--c',colors[n%5]);
        bit.style.setProperty('--x',Math.cos(angle)*radius+'vmin');
        bit.style.setProperty('--y',Math.sin(angle)*radius*1.25+'vmin');
        bit.style.setProperty('--r',n*57+'deg');
        return bit;
      });
      $('burst').replaceChildren(...pieces);
      layer.hidden=false;
      layer.focus({preventScroll:true});
      prizeTimer=setTimeout(dismissPrize,duration);
    }
    function dismissPrize(){
      if($('celebrate').hidden)return;
      clearTimeout(prizeTimer);
      $('celebrate').hidden=true;
      $('burst').replaceChildren();
      $('prize').replaceChildren();
      if(data.done)finish();
      else cells[data.opened.at(-1).i].focus({preventScroll:true});
    }
    $('celebrate').onclick=dismissPrize;

    // A practice board has no account, score submission or shared daily targets.
    let sampleFoods;
    function startPractice(verifiedLayout){
      const ids=names.map((_,id)=>id);
      sampleFoods=Array.from({length:3},()=>ids.splice(Math.floor(Math.random()*ids.length),1)[0]);
      if(verifiedLayout)practice=verifiedLayout.slice();
      else {
        const deck=Array.from({length:cellCount},(_,i)=>i);
        practice=Array.from({length:3},()=>deck.splice(Math.floor(Math.random()*deck.length),1)[0]);
      }
      data={opened:[],done:false};
      draw();
    }
    function practiceTurn(i){
      const moves=data.opened.map(c=>c.i).concat(i);
      const left=practice.filter(n=>!moves.includes(n));
      const dist=(a,b)=>Math.abs(a%columns-b%columns)+Math.abs(Math.floor(a/columns)-Math.floor(b/columns));
      data.done=!left.length;
      data.opened=moves.map(n=>practice.includes(n)?{i:n,food:sampleFoods[practice.indexOf(n)]}:
        {i:n,d:Math.min(...(left.length?left:[i]).map(t=>dist(n,t)))});
      draw();
      if(practice.includes(i))showPrize(sampleFoods[practice.indexOf(i)]);
    }
    function notice(text,action){
      $('network').hidden=!text;
      $('notice').textContent=text||'';
      $('retry').hidden=!action;
      $('retry').textContent=action||'';
    }
    function adopt(next,move){
      // Older servers and tabs used the board slot as the artwork ID.
      for(const hit of next.opened)if(hit.snack!==undefined)hit.food=hit.snack;
      const changed=data && !practice && next.day!==data.day;
      const fresh=move && move.day===next.day && next.opened.find(c=>c.i===move.i);
      if(changed || practice)$('popup').close();
      practice=null;
      available=null;
      data=next;
      notice();
      draw();
      if(changed)$('food-status').textContent='새 판이에요. 첫 칸을 골라 주세요.';
      if(fresh?.food!==undefined){
        if($('popup').open)$('popup').close();
        showPrize(fresh.food);
      }
    }
    function scheduleRetry(){
      clearTimeout(retryTimer);
      retryTimer=setTimeout(resume,Math.min(30000,1200*2**Math.min(failures++,5)));
    }
    async function load(i){
      if(disposed || busy || blocked || testing || trialBusy)return;
      trialFailed=false;
      if(!$('celebrate').hidden){scheduleRetry();return;}
      clearTimeout(retryTimer);
      if(Number.isInteger(i))pending={day:data.day,i};
      const move=pending;
      if(move)cells[move.i].classList.add('waiting');
      busy=true;
      updateTrial();
      const controller=new AbortController();
      request=controller;
      let timeout;
      try{
        if(!data && navigator.onLine===false)throw new Error('offline');
        const limit=new Promise((_,reject)=>{
          timeout=setTimeout(()=>{controller.abort();reject(new Error('timeout'))},failures?12000:4500);
        });
        const next=await Promise.race([api.play(move?.day??null,move?.i??null,controller.signal),limit]);
        if(disposed)return;
        if(!next?.day || !Array.isArray(next.opened))throw new Error('connection');
        failures=0;
        pending=null;
        if(practice && data.opened.length){
          available=next;
          notice('연습판 · 기록 제외','오늘의 판으로');
        }else adopt(next,move);
      }catch(error){
        if(disposed)return;
        if(error?.message==='account'){
          pending=null;
          blocked=true;
          notice('게임방에서 다시 로그인해 주세요.','로비로');
          return;
        }
        if(!data)startPractice();
        notice(practice?'연습판 · 기록 제외':move?'선택한 칸 저장 중…':'다시 연결 중…','다시 연결');
        scheduleRetry();
      }finally{
        clearTimeout(timeout);
        request=null;
        busy=false;
        if(!disposed)updateTrial();
        if(!disposed && !blocked && data && firstTap!==null){
          const i=firstTap;
          firstTap=null;
          if(!data.done && !data.opened.some(c=>c.i===i)){
            if(practice)practiceTurn(i);
            else load(i);
          }
        }
      }
    }
    $('retry').onclick=()=>{
      if(trialFailed)return beginTrial();
      if(blocked)return leave();
      if(available){
        if(!$('celebrate').hidden)dismissPrize();
        adopt(available);
        load();
      }else load();
    };
    function resume(){
      if(document.hidden || disposed || blocked || trialBusy || trialFailed)return;
      retryStyle();
      for(const image of root.querySelectorAll('.art:not(.ready) img')){
        if(image.complete && !image.naturalWidth)image.src=image.src;
      }
      if(!testing && !available)load();
    }
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    function resetAtMidnight(){
      const midnight=new Date(Date.now()+9*3600000);
      midnight.setUTCHours(24,0,0,500);
      timer=setTimeout(()=>{available=null;resume();resetAtMidnight()},midnight.getTime()-9*3600000-Date.now());
    }
    drawSlots([]);
    load();
    resetAtMidnight();
  }
  return { prepare, enter, rules };
})();
