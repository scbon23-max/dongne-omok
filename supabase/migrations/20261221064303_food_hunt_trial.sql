-- Only the owner can ask for test layouts. This function cannot write a run.
create function food_hunt_private.trial(p_nick text, p_hash text)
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
  deck := array(select i from generate_series(0,76) i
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
revoke all on function food_hunt_private.trial(text,text) from public, anon, authenticated;
grant execute on function food_hunt_private.trial(text,text) to anon;

create function public.food_hunt_trial(p_nick text,p_hash text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select food_hunt_private.trial(p_nick,p_hash);
$$;
revoke all on function public.food_hunt_trial(text,text) from public, anon, authenticated;
grant execute on function public.food_hunt_trial(text,text) to anon;
notify pgrst,'reload schema';
