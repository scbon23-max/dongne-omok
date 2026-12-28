-- One KST event day. Keep the existing session signature, privileges and midnight rules.
create or replace function animal_private.session(p_nick text,p_hash text,p_action text,p_day date,p_run uuid,p_stats jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  today date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  d date := coalesce(p_day,today);
  attempt_limit integer := case when d = date '2026-12-31' then 10 end;
  standings jsonb;
  mine jsonb;
  job animal_private.shares%rowtype;
  state text;
  attempts integer;
  high integer;
  last_run uuid;
  last_finished timestamptz;
begin
  if auth.uid() is not null or nullif(p_hash,'') is null or not exists (
    select from public.accounts a where a.nickname=p_nick and a.pw_hash=p_hash
      and not coalesce(a.member_departed,false)
  ) then return jsonb_build_object('error','account'); end if;
  if p_action is null or p_action not in ('board','start','finish','share') then
    return jsonb_build_object('error','action'); end if;
  if d>today or (p_action<>'board' and p_day is distinct from today
      and not (p_action='finish' and p_day is not null and d=today-1 and p_run is not null)) then
    return jsonb_build_object('error','day','today',today); end if;
  if p_action<>'board' then
    perform pg_advisory_xact_lock(hashtext('animal_pang'),hashtext(p_nick));
  end if;
  if d=today-1 and p_run is not null then
    -- Compare with the latest attempt including completed ones. Never reopen an earlier restart.
    select r.run_id,r.finished_at into last_run,last_finished
      from animal_private.runs r where r.play_day=d and r.nickname=p_nick
      order by r.started_at desc,r.run_id desc limit 1;
    if p_action='finish' and last_run is distinct from p_run then
      return jsonb_build_object('error','day','today',today);
    end if;
  end if;
  if p_action in ('start','finish') then
    if p_run is null then return jsonb_build_object('error','run'); end if;
    -- The player lock above covers this check and both possible inserts.
    -- Retries and finishing an existing run (including #10) cost no extra attempt.
    if attempt_limit is not null and d=today
       and not exists (select from animal_private.runs where play_day=d and nickname=p_nick and run_id=p_run)
       and (select count(*) from animal_private.runs where play_day=d and nickname=p_nick) >= attempt_limit then
      return jsonb_build_object('error','attempt_limit','today',today);
    end if;
    if p_action='start' then
      insert into animal_private.runs(play_day,nickname,run_id) values(d,p_nick,p_run)
        on conflict do nothing;
    else
      if (p_stats->>'moves') is distinct from '20' then return jsonb_build_object('error','moves'); end if;
      if d<today then
        update animal_private.runs
          set finished_at=now(),score=(p_stats->>'score')::integer,combo=(p_stats->>'combo')::integer,
              gold=(p_stats->>'gold')::integer,fevers=(p_stats->>'fevers')::integer,cleared=(p_stats->>'cleared')::integer
          where play_day=d and nickname=p_nick and run_id=p_run and finished_at is null;
      else
        -- Finish can arrive before start on a slow connection. A completed run is immutable.
        insert into animal_private.runs as r(play_day,nickname,run_id,finished_at,score,combo,gold,fevers,cleared)
        values(d,p_nick,p_run,now(),(p_stats->>'score')::integer,(p_stats->>'combo')::integer,
               (p_stats->>'gold')::integer,(p_stats->>'fevers')::integer,(p_stats->>'cleared')::integer)
        on conflict(play_day,nickname,run_id) do update set finished_at=excluded.finished_at,
          score=excluded.score,combo=excluded.combo,gold=excluded.gold,fevers=excluded.fevers,cleared=excluded.cleared
          where r.finished_at is null;
      end if;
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
    'attempt_limit',attempt_limit,
    'resumable',coalesce(p_action='board' and last_run=p_run and last_finished is null,false),
    'people',standings,'mine',mine,'status',state,
    'first',coalesce((select min(play_day) from animal_private.runs),today),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.attempt desc) from (
      select row_number() over(order by started_at,run_id) as attempt,score,combo,gold,fevers
      from animal_private.runs where play_day=d and nickname=p_nick order by started_at desc,run_id desc limit 20
    ) h),'[]'::jsonb));
end;
$$;
