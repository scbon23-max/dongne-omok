-- Daily standings use only existing member runs. No timer, cleanup or replay writes.
create index if not exists food_hunt_runs_day_idx on public.food_hunt_runs(play_day);

create function food_hunt_private.standings(p_nick text, p_hash text, p_day date default null)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  today_kst date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  selected date := coalesce(p_day, today_kst);
  people jsonb;
begin
  if auth.uid() is not null or nullif(p_hash,'') is null or not exists (
    select 1 from public.accounts a where a.nickname=p_nick and a.pw_hash=p_hash
      and not coalesce(a.member_departed,false)
  ) then return jsonb_build_object('error','account'); end if;
  if selected > today_kst then return jsonb_build_object('error','day'); end if;

  with scores as (
    select r.nickname, r.finished, cardinality(r.moves) as tries,
      (select count(*) from unnest(b.targets) t where t=any(r.moves)) as hit_count
    from public.food_hunt_runs r join public.food_hunt_boards b using(play_day)
    where r.play_day=selected and cardinality(r.moves)>0
  ), ranked as (
    select *,case when finished then rank() over(partition by finished order by tries) end as place
    from scores
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'nickname',nickname,'tries',tries,'found',hit_count,'place',place
  ) order by place nulls last,nickname),'[]'::jsonb) into people from ranked;
  return jsonb_build_object(
    'day',selected,'today',today_kst,'people',people,
    'first',coalesce((select min(play_day) from public.food_hunt_runs),today_kst),
    'previous',(select max(play_day) from public.food_hunt_runs where play_day<selected),
    'next',(select min(play_day) from public.food_hunt_runs where play_day>selected and play_day<=today_kst)
  );
end;
$$;
revoke all on function food_hunt_private.standings(text,text,date) from public, anon, authenticated;
grant execute on function food_hunt_private.standings(text,text,date) to anon;

create function public.food_hunt_standings(p_nick text,p_hash text,p_day date default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select food_hunt_private.standings(p_nick,p_hash,p_day);
$$;
revoke all on function public.food_hunt_standings(text,text,date) from public, anon, authenticated;
grant execute on function public.food_hunt_standings(text,text,date) to anon;
notify pgrst,'reload schema';
