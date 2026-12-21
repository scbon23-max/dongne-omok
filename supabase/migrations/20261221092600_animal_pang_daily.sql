-- One run begins on the first legal move. The same UUID survives reloads and retries.
create schema if not exists animal_private;
revoke all on schema animal_private from public, anon, authenticated;
grant usage on schema animal_private to anon;

create table animal_private.runs (
  play_day date not null,
  nickname text not null,
  run_id uuid not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score integer check (score between 100 and 100000000 and score%50=0),
  combo integer check (combo between 1 and 999),
  gold integer check (gold between 0 and 18),
  fevers integer check (fevers between 0 and 6),
  cleared integer check (cleared between 60 and 100000),
  primary key(play_day,nickname,run_id),
  check ((finished_at is null and score is null) or
    (finished_at is not null and score is not null and combo is not null and gold is not null
     and fevers is not null and cleared is not null))
);
create table animal_private.shares (
  play_day date not null, nickname text not null,
  tries integer not null, best integer not null,
  ticket uuid not null default gen_random_uuid() unique,
  requested_at timestamptz not null default now(),
  claimed_at timestamptz, sent_at timestamptz,
  primary key(play_day,nickname)
);
alter table animal_private.runs enable row level security;
alter table animal_private.shares enable row level security;
revoke all on animal_private.runs,animal_private.shares from public,anon,authenticated;

-- The session is the game room's existing account session, not Supabase Auth.
create function animal_private.session(p_nick text,p_hash text,p_action text,p_day date,p_run uuid,p_stats jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  today date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  d date := coalesce(p_day,today);
  standings jsonb;
  mine jsonb;
  job animal_private.shares%rowtype;
  state text;
  attempts integer;
  high integer;
begin
  if auth.uid() is not null or p_nick is distinct from '구나' or nullif(p_hash,'') is null or not exists (
    select from public.accounts a where a.nickname=p_nick and a.pw_hash=p_hash
      and a.is_admin is true and not coalesce(a.member_departed,false)
  ) then return jsonb_build_object('error','account'); end if;
  if p_action is null or p_action not in ('board','start','finish','share') then
    return jsonb_build_object('error','action'); end if;
  if d>today or (p_action<>'board' and p_day is distinct from today) then
    return jsonb_build_object('error','day','today',today); end if;
  if p_action<>'board' then
    perform pg_advisory_xact_lock(hashtext('animal_pang'),hashtext(p_nick));
  end if;
  if p_action in ('start','finish') then
    if p_run is null then return jsonb_build_object('error','run'); end if;
    if p_action='start' then
      insert into animal_private.runs(play_day,nickname,run_id) values(d,p_nick,p_run)
        on conflict do nothing;
    else
      if (p_stats->>'moves') is distinct from '20' then return jsonb_build_object('error','moves'); end if;
      -- Finish can arrive before start on a slow connection. A completed run is immutable.
      insert into animal_private.runs as r(play_day,nickname,run_id,finished_at,score,combo,gold,fevers,cleared)
      values(d,p_nick,p_run,now(),(p_stats->>'score')::integer,(p_stats->>'combo')::integer,
             (p_stats->>'gold')::integer,(p_stats->>'fevers')::integer,(p_stats->>'cleared')::integer)
      on conflict(play_day,nickname,run_id) do update set finished_at=excluded.finished_at,
        score=excluded.score,combo=excluded.combo,gold=excluded.gold,fevers=excluded.fevers,cleared=excluded.cleared
        where r.finished_at is null;
    end if;
  end if;
  with scores as (
    select nickname,count(*) as tries,max(score) as best,count(score) as finished
      from animal_private.runs where play_day=d group by nickname
  ), ranked as (
    select *,case when best is not null then rank() over(order by best desc nulls last) end as place,
      best is not null and count(*) over(partition by best)>1 as tied from scores
  )
  select coalesce(jsonb_agg(to_jsonb(ranked) order by place nulls last,nickname),'[]'::jsonb)
    into standings from ranked;
  select e into mine from jsonb_array_elements(standings) e where e->>'nickname'=p_nick;
  attempts := coalesce((mine->>'tries')::integer,0);
  high := (mine->>'best')::integer;
  if p_action='share' then
    if high is null then return jsonb_build_object('error','incomplete'); end if;
    if (p_stats->>'tries')::integer is distinct from attempts or (p_stats->>'best')::integer is distinct from high
       then return jsonb_build_object('error','stale'); end if;
    delete from animal_private.shares where play_day<today-1;
    insert into animal_private.shares as q(play_day,nickname,tries,best)
      values(d,p_nick,attempts,high)
      on conflict(play_day,nickname) do update set requested_at=now(),ticket=gen_random_uuid(),
        tries=excluded.tries,best=excluded.best,claimed_at=null,sent_at=null
      where (q.claimed_at is null and q.requested_at<now()-interval '2 minutes')
         or (q.sent_at is not null and (q.tries,q.best) is distinct from (excluded.tries,excluded.best));
  end if;
  select * into job from animal_private.shares where play_day=d and nickname=p_nick;
  state:=case
    when high is null or d<>today then 'unavailable'
    when job.ticket is null then 'ready'
    when job.sent_at is not null then case when (job.tries,job.best)=(attempts,high) then 'sent' else 'ready' end
    when job.claimed_at<now()-interval '150 seconds' then 'unknown'
    when job.claimed_at is not null then 'claimed'
    when job.requested_at<now()-interval '2 minutes' then 'expired'
    else 'queued' end;
  return jsonb_build_object('today',today,'day',d,'seed',to_char(d,'YYYYMMDD')::integer,
    'people',standings,'mine',mine,'status',state,
    'first',coalesce((select min(play_day) from animal_private.runs),today),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.attempt desc) from (
      select row_number() over(order by started_at,run_id) as attempt,score,combo,gold,fevers
      from animal_private.runs where play_day=d and nickname=p_nick order by started_at desc,run_id desc limit 20
    ) h),'[]'::jsonb));
end;
$$;
revoke all on function animal_private.session(text,text,text,date,uuid,jsonb) from public,anon,authenticated;
grant execute on function animal_private.session(text,text,text,date,uuid,jsonb) to anon;

create function public.animal_pang(p_nick text,p_hash text,p_action text default 'board',
  p_day date default null,p_run uuid default null,p_stats jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$
  select animal_private.session(p_nick,p_hash,p_action,p_day,p_run,p_stats);
$$;
revoke all on function public.animal_pang(text,text,text,date,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.animal_pang(text,text,text,date,uuid,jsonb) to anon;

-- Keep the existing snack endpoint intact. One polling call handles both games.
create function animal_private.dispatch(p_key text,p_sent uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  reply jsonb;
  job animal_private.shares%rowtype;
  place_num integer;
  is_tied boolean;
begin
  reply:=food_hunt_private.dispatch(p_key,p_sent);
  if reply ? 'error' then return reply; end if;
  if p_sent is not null then
    if reply->>'ack'='true' then return reply; end if;
    update animal_private.shares set sent_at=coalesce(sent_at,now())
      where ticket=p_sent and claimed_at is not null;
    return jsonb_build_object('ack',found);
  end if;
  if reply->>'idle' is distinct from 'true' then return reply; end if;
  select q.* into job from animal_private.shares q
    join public.accounts a on a.nickname=q.nickname and not coalesce(a.member_departed,false)
    where q.play_day=(statement_timestamp() at time zone 'Asia/Seoul')::date
      and q.requested_at>=now()-interval '2 minutes' and q.claimed_at is null
    order by q.requested_at limit 1 for update of q skip locked;
  if not found then return jsonb_build_object('idle',true); end if;
  select 1+count(*) filter(where s.best>job.best),count(*) filter(where s.best=job.best)>0
    into place_num,is_tied from (select max(score) best from animal_private.runs
      where play_day=job.play_day and nickname<>job.nickname group by nickname) s;
  update animal_private.shares set claimed_at=now() where ticket=job.ticket;
  return jsonb_build_object('game','animal','ticket',job.ticket,'day',job.play_day,
    'nickname',job.nickname,'tries',job.tries,'best',job.best,'place',place_num,'tied',is_tied);
end;
$$;
revoke all on function animal_private.dispatch(text,uuid) from public,anon,authenticated;
grant execute on function animal_private.dispatch(text,uuid) to anon;
create function public.club_game_dispatch(p_key text,p_sent uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
 select animal_private.dispatch(p_key,p_sent);
$$;
revoke all on function public.club_game_dispatch(text,uuid) from public,anon,authenticated;
grant execute on function public.club_game_dispatch(text,uuid) to anon;
notify pgrst,'reload schema';
