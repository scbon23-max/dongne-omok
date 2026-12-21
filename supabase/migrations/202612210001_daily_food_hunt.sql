begin;

-- One board per Korean day, separate from rooms, wallet balances and match results.
create table public.food_hunt_boards (
  play_day date primary key,
  targets integer[] not null check (cardinality(targets)=3)
);
create table public.food_hunt_runs (
  nickname text not null references public.accounts(nickname) on update cascade on delete cascade,
  play_day date not null references public.food_hunt_boards(play_day),
  moves integer[] not null default '{}' check (cardinality(moves)<=77),
  finished boolean not null default false,
  primary key (nickname, play_day)
);
alter table public.food_hunt_boards enable row level security;
alter table public.food_hunt_runs enable row level security;
revoke all on public.food_hunt_boards, public.food_hunt_runs from public, anon, authenticated;

create schema food_hunt_private;
revoke all on schema food_hunt_private from public, anon, authenticated;
grant usage on schema food_hunt_private to anon;

create function food_hunt_private.play(
  p_nick text, p_hash text, p_day date default null, p_cell integer default null
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  today_kst date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  target integer[];
  pending integer[];
  run public.food_hunt_runs%rowtype;
  visible_cells jsonb;
  stats jsonb;
  history jsonb;
begin
  -- This lobby uses the existing game account, not a Supabase Auth user.
  -- A separate Auth session must never substitute for that identity.
  if auth.uid() is not null or nullif(p_hash,'') is null or not exists (
    select 1 from public.accounts a where a.nickname=p_nick and a.pw_hash=p_hash
    and not coalesce(a.member_departed,false)
  ) then return jsonb_build_object('error','account'); end if;
  if p_cell is not null and (p_day is null or p_cell not between 0 and 76) then
    return jsonb_build_object('error','move');
  end if;

  select targets into target from public.food_hunt_boards where play_day=today_kst;
  if not found then
    insert into public.food_hunt_boards(play_day,targets)
    values(today_kst,array(select i from generate_series(0,76) i order by random() limit 3))
    on conflict do nothing;
    select targets into strict target from public.food_hunt_boards where play_day=today_kst;
  end if;

  -- A stale tab cannot spend a turn on tomorrow's board. A retry of a tapped
  -- tile is idempotent even if the first response was lost.
  if p_cell is not null and p_day=today_kst then
    insert into public.food_hunt_runs(nickname,play_day) values (p_nick,today_kst)
    on conflict do nothing;
    select * into strict run from public.food_hunt_runs
      where nickname=p_nick and play_day=today_kst for update;
    if not run.finished and not (p_cell = any(run.moves)) then
      run.moves := array_append(run.moves,p_cell);
      run.finished := run.moves @> target;
      update public.food_hunt_runs set moves=run.moves, finished=run.finished
        where nickname=p_nick and play_day=today_kst;
    end if;
  else
    select * into run from public.food_hunt_runs where nickname=p_nick and play_day=today_kst;
    run.moves := coalesce(run.moves,'{}'::integer[]);
    run.finished := coalesce(run.finished,false);
  end if;

  pending := array(select g from unnest(target) g where not (g=any(run.moves)));
  if run.finished then pending := array[run.moves[cardinality(run.moves)]]; end if;
  select coalesce(jsonb_agg(case when i=any(target)
    then jsonb_build_object('i',i,'food',array_position(target,i)-1)
    else jsonb_build_object('i',i,'d',(select min(abs(i%7-g%7)+abs(i/7-g/7)) from unnest(pending) g))
    end order by pos),'[]'::jsonb)
  into visible_cells from unnest(run.moves) with ordinality as m(i,pos);

  select jsonb_build_object('count',count(*),'best',min(cardinality(moves)),
    'avg',round(avg(cardinality(moves)),1)) into stats
    from public.food_hunt_runs where nickname=p_nick and finished;
  select coalesce(jsonb_agg(s order by s.day desc),'[]'::jsonb) into history from (
    select play_day as day, cardinality(moves) as score from public.food_hunt_runs
    where nickname=p_nick and finished order by play_day desc limit 10
  ) s;
  return jsonb_build_object('day',today_kst,'opened',visible_cells,'done',run.finished,
    'stats',stats,'history',history,'nickname',p_nick);
end;
$$;
revoke all on function food_hunt_private.play(text,text,date,integer) from public, anon, authenticated;
grant execute on function food_hunt_private.play(text,text,date,integer) to anon;
create function public.food_hunt_daily(
  p_nick text, p_hash text, p_day date default null, p_cell integer default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select food_hunt_private.play(p_nick, p_hash, p_day, p_cell);
$$;
revoke all on function public.food_hunt_daily(text,text,date,integer) from public, anon, authenticated;
grant execute on function public.food_hunt_daily(text,text,date,integer) to anon;
notify pgrst, 'reload schema';
commit;
