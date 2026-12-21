-- IDs are append-only. Existing boards used the same three foods in target order.
create view food_hunt_private.catalog with (security_invoker=true) as
select id::smallint as id, name from (values
  (0,'김밥'),
  (1,'치킨'),
  (2,'딸기 케이크'),
  (3,'떡볶이'),
  (4,'붕어빵'),
  (5,'호떡'),
  (6,'어묵꼬치'),
  (7,'순대'),
  (8,'타코야끼'),
  (9,'계란빵'),
  (10,'닭꼬치'),
  (11,'소떡소떡'),
  (12,'군밤'),
  (13,'햄버거'),
  (14,'피자'),
  (15,'감자튀김'),
  (16,'핫도그'),
  (17,'샌드위치'),
  (18,'치즈볼'),
  (19,'타코'),
  (20,'나초'),
  (21,'팝콘'),
  (22,'프레첼'),
  (23,'도넛'),
  (24,'마카롱'),
  (25,'크루아상'),
  (26,'초코칩 쿠키'),
  (27,'아이스크림콘'),
  (28,'푸딩'),
  (29,'초콜릿'),
  (30,'와플'),
  (31,'컵케이크'),
  (32,'팥빙수'),
  (33,'라면'),
  (34,'짜장면'),
  (35,'초밥'),
  (36,'삼겹살'),
  (37,'비빔밥'),
  (38,'돈까스'),
  (39,'만두'),
  (40,'스파게티'),
  (41,'쌀국수'),
  (42,'오므라이스'),
  (43,'딸기'),
  (44,'수박'),
  (45,'복숭아'),
  (46,'포도'),
  (47,'바나나'),
  (48,'파인애플'),
  (49,'체리'),
  (50,'군고구마'),
  (51,'버블티'),
  (52,'딸기우유')
) v(id,name);
revoke all on food_hunt_private.catalog from public,anon,authenticated;

alter table public.food_hunt_boards
  add column food_ids smallint[] not null default '{0,1,2}'
    check (array_ndims(food_ids)=1 and cardinality(food_ids)=3 and array_lower(food_ids,1)=1
      and array_position(food_ids,null) is null and 0<=all(food_ids) and 52>=all(food_ids)
      and food_ids[1]<>food_ids[2] and food_ids[1]<>food_ids[3] and food_ids[2]<>food_ids[3]);
alter table public.food_hunt_boards alter column food_ids drop default;

-- One timestamp per accepted move. Nulls preserve unknown pre-upgrade times.
alter table public.food_hunt_runs add column move_times timestamptz[] not null default '{}';
update public.food_hunt_runs set move_times=array_fill(null::timestamptz,array[cardinality(moves)])
  where cardinality(moves)>0;
alter table public.food_hunt_runs add constraint food_hunt_move_times_match
  check (cardinality(moves)=cardinality(move_times));

-- Derive finds from the authoritative run, including partial runs. No duplicate
-- counters to reconcile on a retry, account rename, or an authorized reset.
create view food_hunt_private.finds with (security_invoker=true) as
select r.nickname,r.play_day,c.id as food_id,c.name as food_name,b.targets[k] as cell,
  a.attempt,r.move_times[a.attempt] as found_at,r.finished,
  row_number() over(partition by r.nickname,r.play_day order by a.attempt) as find_order,
  cardinality(r.moves) as turns,r.move_times[1] as started_at,
  case when r.finished then r.move_times[cardinality(r.moves)] end as completed_at
from public.food_hunt_runs r
join public.food_hunt_boards b using(play_day)
cross join generate_series(1,3) k
cross join lateral (select array_position(r.moves,b.targets[k]) as attempt) a
join food_hunt_private.catalog c on c.id=b.food_ids[k]
where a.attempt is not null;
revoke all on food_hunt_private.finds from public,anon,authenticated;

-- Keep the slot number for older tabs. Current builds use snack for the artwork.
create or replace function food_hunt_private.play(
  p_nick text, p_hash text, p_day date default null, p_cell integer default null
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  today_kst date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  target integer[];
  snacks smallint[];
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

  select targets,food_ids into target,snacks from public.food_hunt_boards where play_day=today_kst;
  if not found then
    insert into public.food_hunt_boards(play_day,targets,food_ids)
    values(today_kst,array(select i from generate_series(0,62) i order by random() limit 3),
      array(select id from food_hunt_private.catalog c
        where not exists (select 1 from public.food_hunt_boards prev
          where prev.play_day=today_kst-1 and c.id=any(prev.food_ids))
        order by random() limit 3))
    on conflict do nothing;
    select targets,food_ids into strict target,snacks from public.food_hunt_boards where play_day=today_kst;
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
      update public.food_hunt_runs set moves=run.moves, finished=run.finished,
        move_times=array_append(move_times,clock_timestamp())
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
    then jsonb_build_object('i',i,'food',array_position(target,i)-1,'snack',snacks[array_position(target,i)])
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


create function food_hunt_private.collection(p_nick text,p_hash text)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare items jsonb;
begin
  if auth.uid() is not null or nullif(p_hash,'') is null or not exists (
    select 1 from public.accounts a where a.nickname=p_nick and a.pw_hash=p_hash
    and not coalesce(a.member_departed,false)
  ) then return jsonb_build_object('error','account'); end if;
  select coalesce(jsonb_agg(s order by s.id),'[]'::jsonb) into items from (
    select food_id as id,count(*) as total,min(play_day) as first_day,
      max(play_day) as last_day,min(attempt) as best
    from food_hunt_private.finds where nickname=p_nick group by food_id
  ) s;
  return jsonb_build_object('items',items);
end;
$$;
revoke all on function food_hunt_private.collection(text,text) from public,anon,authenticated;
grant execute on function food_hunt_private.collection(text,text) to anon;

create function public.food_hunt_collection(p_nick text,p_hash text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select food_hunt_private.collection(p_nick,p_hash);
$$;
revoke all on function public.food_hunt_collection(text,text) from public,anon,authenticated;
grant execute on function public.food_hunt_collection(text,text) to anon;
notify pgrst,'reload schema';
