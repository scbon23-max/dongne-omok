-- Only explicit requests for the caller's current official result. No text or destination input.
create table food_hunt_private.club_shares (
  day date not null,
  nickname text not null,
  ticket uuid not null default gen_random_uuid() unique,
  requested_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  primary key(day,nickname)
);
create table food_hunt_private.club_worker (
  singleton boolean primary key default true check(singleton),
  key_digest text not null check(length(key_digest)=64)
);
alter table food_hunt_private.club_shares enable row level security;
alter table food_hunt_private.club_worker enable row level security;
revoke all on food_hunt_private.club_shares,food_hunt_private.club_worker from public,anon,authenticated;

create function food_hunt_private.share_result(p_nick text,p_hash text,p_day date,p_send boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  board jsonb;
  entry jsonb;
  job food_hunt_private.club_shares%rowtype;
  state text;
  tied boolean;
begin
  if p_day is distinct from (statement_timestamp() at time zone 'Asia/Seoul')::date
    then return jsonb_build_object('error','day'); end if;
  board := food_hunt_private.standings(p_nick,p_hash,p_day);
  if board ? 'error' then return board; end if;
  select e into entry from jsonb_array_elements(board->'people') e
    where e->>'nickname'=p_nick and e->>'place' is not null;
  if entry is null then return jsonb_build_object('error','incomplete'); end if;
  if p_nick !~ '^[가-힣a-zA-Z0-9 _.-]{1,24}$' then return jsonb_build_object('error','nickname'); end if;
  select count(*)>1 into tied from jsonb_array_elements(board->'people') e
    where e->>'place'=entry->>'place';
  if p_send is true then
    delete from food_hunt_private.club_shares where day<p_day-1;
    insert into food_hunt_private.club_shares as q(day,nickname) values(p_day,p_nick)
    on conflict(day,nickname) do update set requested_at=now(),ticket=gen_random_uuid()
      where q.claimed_at is null and q.requested_at<now()-interval '2 minutes';
  end if;
  select * into job from food_hunt_private.club_shares where day=p_day and nickname=p_nick;
  state := case
    when job.ticket is null then 'ready'
    when job.sent_at is not null then 'sent'
    when job.claimed_at is not null and job.claimed_at<now()-interval '150 seconds' then 'unknown'
    when job.claimed_at is not null then 'claimed'
    when job.requested_at<now()-interval '2 minutes' then 'expired'
    else 'queued' end;
  return jsonb_build_object('status',state,'place',entry->'place','tries',entry->'tries','tied',tied);
end;
$$;
revoke all on function food_hunt_private.share_result(text,text,date,boolean) from public,anon,authenticated;
grant execute on function food_hunt_private.share_result(text,text,date,boolean) to anon;
create function public.food_hunt_share(p_nick text,p_hash text,p_day date,p_send boolean default false)
returns jsonb language sql security invoker set search_path='' as $$
  select food_hunt_private.share_result(p_nick,p_hash,p_day,p_send);
$$;
revoke all on function public.food_hunt_share(text,text,date,boolean) from public,anon,authenticated;
grant execute on function public.food_hunt_share(text,text,date,boolean) to anon;

-- Worker can atomically take one request or acknowledge its own ticket; no general chat API.
create function food_hunt_private.dispatch(p_key text,p_sent uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  job food_hunt_private.club_shares%rowtype;
  position_num integer;
  tied boolean;
  attempts integer;
begin
  if not exists (select from food_hunt_private.club_worker
    where key_digest=encode(sha256(convert_to(p_key,'UTF8')),'hex'))
    then return jsonb_build_object('error','worker'); end if;
  if p_sent is not null then
    update food_hunt_private.club_shares set sent_at=coalesce(sent_at,now())
      where ticket=p_sent and claimed_at is not null;
    return jsonb_build_object('ack',found);
  end if;
  select q.* into job from food_hunt_private.club_shares q
    join public.accounts a on a.nickname=q.nickname and not coalesce(a.member_departed,false)
    join public.food_hunt_runs r on r.nickname=q.nickname and r.play_day=q.day and r.finished
    where q.day=(statement_timestamp() at time zone 'Asia/Seoul')::date
      and q.requested_at>=now()-interval '2 minutes' and q.claimed_at is null
    order by q.requested_at limit 1 for update of q skip locked;
  if not found then return jsonb_build_object('idle',true); end if;
  select cardinality(moves) into strict attempts from public.food_hunt_runs
    where nickname=job.nickname and play_day=job.day and finished;
  select 1+count(*) filter(where cardinality(moves)<attempts),
    count(*) filter(where cardinality(moves)=attempts)>1 into position_num,tied
    from public.food_hunt_runs where play_day=job.day and finished;
  update food_hunt_private.club_shares set claimed_at=now() where ticket=job.ticket;
  return jsonb_build_object('ticket',job.ticket,'day',job.day,'nickname',job.nickname,
    'tries',attempts,'place',position_num,'tied',tied);
end;
$$;
revoke all on function food_hunt_private.dispatch(text,uuid) from public,anon,authenticated;
grant execute on function food_hunt_private.dispatch(text,uuid) to anon;
create function public.food_hunt_dispatch(p_key text,p_sent uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
  select food_hunt_private.dispatch(p_key,p_sent);
$$;
revoke all on function public.food_hunt_dispatch(text,uuid) from public,anon,authenticated;
grant execute on function public.food_hunt_dispatch(text,uuid) to anon;
notify pgrst,'reload schema';
