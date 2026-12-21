-- Run as one migration. Keep all archived boards intact and preserve the order
-- of both moves and discoveries when moving occupied cells from the last two rows.
lock table public.food_hunt_boards, public.food_hunt_runs in share row exclusive mode;
do $resize$
declare
  kst_day date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  old_cell integer;
  new_cell integer;
  occupied integer[];
begin
  select array_agg(distinct n) into occupied from (
    select unnest(targets) as n from public.food_hunt_boards where play_day=kst_day
    union all
    select unnest(moves) from public.food_hunt_runs where play_day=kst_day
  ) used;
  if occupied is null then return; end if;
  if cardinality(occupied)>63 then raise exception 'Resizing would change a score'; end if;
  for old_cell in 63..76 loop
    if not (old_cell=any(occupied)) then continue; end if;
    select i into strict new_cell from generate_series(0,62) i
      where not (i=any(occupied)) order by random() limit 1;
    occupied := array_append(occupied,new_cell);
    update public.food_hunt_boards set targets=array_replace(targets,old_cell,new_cell)
      where play_day=kst_day and old_cell=any(targets);
    update public.food_hunt_runs set moves=array_replace(moves,old_cell,new_cell)
      where play_day=kst_day and old_cell=any(moves);
  end loop;
end;
$resize$;

create or replace function food_hunt_private.play(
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
  if p_cell is not null and (p_day is null or p_cell not between 0 and 62) then
    return jsonb_build_object('error','move');
  end if;

  select targets into target from public.food_hunt_boards where play_day=today_kst;
  if not found then
    insert into public.food_hunt_boards(play_day,targets)
    values(today_kst,array(select i from generate_series(0,62) i order by random() limit 3))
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

create or replace function food_hunt_private.trial(p_nick text, p_hash text)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  today_kst date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  daily integer[];
  seen integer[];
  deck integer[];
  candidate integer[];
  layouts jsonb := '[]'::jsonb;
begin
  if auth.uid() is not null or p_nick is distinct from '구나' or nullif(p_hash,'') is null
     or not exists (
       select 1 from public.accounts a where a.nickname=p_nick and a.pw_hash=p_hash
         and a.is_admin is true and not coalesce(a.member_departed,false)
     ) then return jsonb_build_object('error','account'); end if;

  select b.targets,coalesce(r.moves,'{}'::integer[]) into daily,seen
  from public.food_hunt_boards b left join public.food_hunt_runs r
    on r.play_day=b.play_day and r.nickname=p_nick
  where b.play_day=today_kst;
  if not found then return jsonb_build_object('error','day'); end if;

  -- Do not reuse revealed hits. For unseen tiles allow a chance coincidence:
  -- a trial hit must not tell the owner that a cell is empty in official play.
  -- Three disjoint triples guarantee two with at most one shared tile each.
  deck := array(select i from generate_series(0,62) i
    where not (i=any(daily) and i=any(seen)) order by random() limit 9);
  for k in 0..2 loop
    candidate := deck[k*3+1:k*3+3];
    if (select count(*) from unnest(candidate) i where i=any(daily)) > 1 then continue; end if;
    -- Avoid the same snack in the same position, even in a coincident cell.
    if candidate[1]=daily[1] or candidate[2]=daily[2] or candidate[3]=daily[3] then
      candidate := array[candidate[2],candidate[3],candidate[1]];
    end if;
    layouts := layouts || jsonb_build_array(candidate);
    exit when jsonb_array_length(layouts)=2;
  end loop;
  return jsonb_build_object('day',today_kst,'layouts',layouts);
end;
$$;
