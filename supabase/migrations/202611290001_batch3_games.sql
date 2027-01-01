-- Batch 3: games made for missu.
--   Two Truths & a Lie (daily): write three things about your day, one of them a lie; spot theirs.
--   Pair Up (versus): the same 16 cards on both phones; clear the pairs in the fewest turns.
--   Quick Draw (versus): five rounds of "wait for it…"; fastest total reaction wins.
--   Toast Tower (versus): stack sliding slices of kaya toast; the tallest tower wins.
--   Our Story (together): take turns writing a story line by line; kept in an album.
-- And the lineup becomes three short cycles (daily, versus, together) instead of one long one.
begin;

-- New kinds of misses ----------------------------------------------------------------------
alter table public.our_misses_events drop constraint our_misses_events_kind_check;
alter table public.our_misses_events add constraint our_misses_events_kind_check
  check (kind in ('miss', 'same_brain', 'prove_it', 'duel', 'hands', 'tot', 'rally', 'hth', 'agak', 'cannot',
                  'doodle', 'draw', 'sync', 'ttl', 'story'));
alter table public.our_misses_events drop constraint our_misses_event_shape;
alter table public.our_misses_events add constraint our_misses_event_shape check (
  (kind = 'miss' and charge is not null and rally_length is not null and ref_id is null
    and points = charge + rally_bonus)
  or (kind = 'same_brain' and charge is null and rally_length is null and ref_id is not null
    and rally_bonus = 0 and points = 3)
  or (kind = 'prove_it' and charge is null and rally_length is null and ref_id is null
    and rally_bonus = 0 and points between 1 and 7)
  or (kind = 'duel' and charge is null and rally_length is null and ref_id is null
    and rally_bonus = 0 and points = 5)
  or (kind in ('hands', 'rally', 'hth', 'agak', 'cannot', 'doodle', 'draw', 'sync', 'story') and charge is null
    and rally_length is null and ref_id is null and rally_bonus = 0 and points between 1 and 6)
  or (kind in ('tot', 'ttl') and charge is null and rally_length is null and ref_id is null
    and rally_bonus = 0 and points between 1 and 3)
);

-- The lineup: three cycles --------------------------------------------------------------------
-- Daily games one a day in a fixed order; versus games three a day on their own cycle (every game
-- equally often, consecutive days sharing at most one); together games one a day in a fixed order.
-- Mirrored in src/game/lineup.ts (a test compares the two). Edit both, keep the markers.
-- lineup:start
create or replace function our_misses_private.lineup(p_day date)
returns jsonb language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'day', p_day,
    'daily', (array['hth', 'agak', 'doodle', 'ttl', 'tot', 'prove'])[(x.n % 6) + 1],
    'play', (array[
      '["tug", "kopi", "quick"]'::jsonb,
      '["chope", "pairs", "mrt"]'::jsonb,
      '["pour", "golf", "quiz"]'::jsonb,
      '["sps", "tower", "kopi"]'::jsonb,
      '["chope", "mrt", "tug"]'::jsonb,
      '["golf", "quick", "sps"]'::jsonb,
      '["quiz", "tower", "pairs"]'::jsonb,
      '["pour", "kopi", "quick"]'::jsonb,
      '["pour", "mrt", "chope"]'::jsonb,
      '["sps", "quiz", "tower"]'::jsonb,
      '["golf", "tug", "pairs"]'::jsonb
    ])[(x.n % 11) + 1]
      || to_jsonb((array['sync', 'draw', 'story', 'chapteh', 'cannot'])[(x.n % 5) + 1]))
  from (select (p_day - date '1970-01-01') as n) x;
$$;
-- lineup:end

create or replace function our_misses_private.on_today(p_game text, t timestamptz)
returns boolean language sql stable set search_path = ''
as $$
  select case when p_game in ('prove', 'tot', 'hth', 'agak', 'doodle', 'ttl')
    then our_misses_private.lineup(our_misses_private.day_of(t)) ->> 'daily' = p_game
    else our_misses_private.lineup(our_misses_private.day_of(t)) -> 'play' ? p_game end;
$$;

-- Two Truths & a Lie ------------------------------------------------------------------------
-- You write three things (one of them a lie), then guess which of theirs is the lie. You only see
-- their three once you've written yours; the lies come out once you've both guessed.
-- Spotting their lie is +2; fooling them is +1.
create table our_misses_private.ttl (
  day date not null,
  player text not null check (player in ('Aleem', 'Nurul')),
  statements jsonb not null check (jsonb_typeof(statements) = 'array' and jsonb_array_length(statements) = 3),
  lie smallint not null check (lie between 0 and 2),
  written_at timestamptz not null,
  guess smallint check (guess between 0 and 2),
  guessed_at timestamptz,
  settled_at timestamptz,
  primary key (day, player)
);
alter table our_misses_private.ttl enable row level security;
revoke all on our_misses_private.ttl from public, anon, authenticated;

create function our_misses_private.ttl_entry(r our_misses_private.ttl, me text, wrote boolean, revealed boolean)
returns jsonb language sql stable set search_path = ''
as $$
  select case
    when r.player = me or revealed
      then jsonb_build_object('statements', r.statements, 'lie', r.lie, 'guess', r.guess)
    when wrote
      then jsonb_build_object('statements', r.statements, 'guessed', r.guess is not null)
    else jsonb_build_object('written', true)
  end;
$$;

create function our_misses_private.ttl_day(p_day date, me text)
returns jsonb language sql stable set search_path = ''
as $$
  with rows as (select * from our_misses_private.ttl where day = p_day),
  state as (
    select coalesce(bool_or(player = me), false) as wrote,
           count(*) filter (where guess is not null) = 2 as revealed
    from rows
  )
  select jsonb_build_object(
    'day', p_day,
    'revealed', state.revealed,
    'Aleem', (select our_misses_private.ttl_entry(r, me, state.wrote, state.revealed) from rows r where r.player = 'Aleem'),
    'Nurul', (select our_misses_private.ttl_entry(r, me, state.wrote, state.revealed) from rows r where r.player = 'Nurul')
  ) from state;
$$;

create function public.our_misses_ttl_today()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  return jsonb_build_object('now', t, 'day', our_misses_private.day_of(t),
    'today', our_misses_private.ttl_day(our_misses_private.day_of(t), me));
end;
$$;

create function public.our_misses_ttl_write(p_statements jsonb, p_lie int)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  clean jsonb;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_lie is null or p_lie not between 0 and 2 or p_statements is null or jsonb_typeof(p_statements) <> 'array'
     or jsonb_array_length(p_statements) <> 3
     or not (select bool_and(jsonb_typeof(e) = 'string' and length(btrim(e #>> '{}')) between 1 and 100)
             from jsonb_array_elements(p_statements) e) then
    raise exception 'three things, 1 to 100 characters each' using errcode = '22023';
  end if;
  if not our_misses_private.on_today('ttl', t) then
    raise exception 'Two Truths & a Lie is not on today' using errcode = 'P0001';
  end if;
  select jsonb_agg(to_jsonb(btrim(e #>> '{}')) order by i) into clean
  from jsonb_array_elements(p_statements) with ordinality as x(e, i);
  insert into our_misses_private.ttl (day, player, statements, lie, written_at)
  values (our_misses_private.day_of(t), me, clean, p_lie, t)
  on conflict do nothing;
  if not found then
    raise exception 'already wrote today' using errcode = 'P0001';
  end if;
  return public.our_misses_ttl_today();
end;
$$;

create function public.our_misses_ttl_guess(p_guess int)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  today date := our_misses_private.day_of(t);
  a our_misses_private.ttl%rowtype;
  n our_misses_private.ttl%rowtype;
  pts int;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_guess is null or p_guess not between 0 and 2 then
    raise exception 'pick one of their three' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('our_misses_ttl'));
  if (select count(*) from our_misses_private.ttl where day = today) < 2 then
    raise exception 'wait until you have both written yours' using errcode = 'P0001';
  end if;
  update our_misses_private.ttl set guess = p_guess, guessed_at = t
  where day = today and player = me and guess is null;
  if not found then
    raise exception 'already guessed today' using errcode = 'P0001';
  end if;
  select * into a from our_misses_private.ttl where day = today and player = 'Aleem';
  select * into n from our_misses_private.ttl where day = today and player = 'Nurul';
  if a.guess is not null and n.guess is not null and a.settled_at is null then
    pts := (case when a.guess = n.lie then 2 else 0 end) + (case when n.guess <> a.lie then 1 else 0 end);
    if pts > 0 then insert into public.our_misses_events (player, kind, points, created_at) values ('Aleem', 'ttl', pts, t); end if;
    pts := (case when n.guess = a.lie then 2 else 0 end) + (case when a.guess <> n.lie then 1 else 0 end);
    if pts > 0 then insert into public.our_misses_events (player, kind, points, created_at) values ('Nurul', 'ttl', pts, t); end if;
    update our_misses_private.ttl set settled_at = t where day = today;
  end if;
  return public.our_misses_ttl_today();
end;
$$;

-- Pair Up, Quick Draw, Toast Tower and Our Story join the VS games ---------------------------
alter table our_misses_private.duels drop constraint duels_game_check;
alter table our_misses_private.duels add constraint duels_game_check
  check (game in ('tug', 'pour', 'quiz', 'chapteh', 'mrt', 'kopi', 'sps', 'cannot', 'golf', 'chope', 'draw', 'sync',
                  'pairs', 'quick', 'tower', 'story'));

create or replace function our_misses_private.vs_length(game text)
returns interval language sql immutable set search_path = ''
as $$
  select case game
    when 'pour' then interval '180 seconds'
    when 'quiz' then interval '110 seconds'
    when 'mrt' then interval '110 seconds'
    when 'chapteh' then interval '300 seconds'
    when 'kopi' then interval '60 seconds'
    when 'sps' then interval '120 seconds'
    when 'cannot' then interval '90 seconds'
    when 'golf' then interval '180 seconds'
    when 'chope' then interval '300 seconds'
    when 'draw' then interval '90 seconds'
    when 'sync' then interval '30 seconds'
    when 'pairs' then interval '90 seconds'
    when 'quick' then interval '40 seconds'
    when 'tower' then interval '60 seconds'
    when 'story' then interval '120 seconds'
    else interval '15 seconds' end;
$$;

-- Our Story: the lines, in order. Whoever sent the challenge writes first, then you alternate.
-- A line with no text is a pass (the turn timer ran out).
create table our_misses_private.story (
  duel_id bigint not null references our_misses_private.duels(id) on delete cascade,
  n smallint not null check (n between 1 and 40),
  player text not null check (player in ('Aleem', 'Nurul')),
  line text check (line is null or length(line) between 1 and 120),
  written_at timestamptz not null,
  primary key (duel_id, n)
);
alter table our_misses_private.story enable row level security;
revoke all on our_misses_private.story from public, anon, authenticated;

create function our_misses_private.story_lines(p_id bigint)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', n, 'player', player, 'line', line) order by n), '[]'::jsonb)
  from our_misses_private.story where duel_id = p_id;
$$;

create function public.our_misses_story_add(p_id bigint, p_n int, p_line text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  d our_misses_private.duels%rowtype;
  written int;
  writer text;
  clean text := nullif(btrim(coalesce(p_line, '')), '');
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if clean is not null and length(clean) > 120 then
    raise exception 'a line is up to 120 characters' using errcode = '22023';
  end if;
  select * into d from our_misses_private.duels where id = p_id and game = 'story' for update;
  if not found or d.settled_at is not null or t < d.starts_at or t > d.starts_at + interval '120 seconds' then
    raise exception 'no story to write in' using errcode = 'P0001';
  end if;
  select count(*) into written from our_misses_private.story where duel_id = p_id;
  writer := case when (p_n % 2 = 1) = (d.started_by = 'Nurul') then 'Aleem' else 'Nurul' end;
  if p_n is null or p_n <> written + 1 or p_n > 40 or me <> writer then
    raise exception 'not your turn' using errcode = 'P0001';
  end if;
  insert into our_misses_private.story (duel_id, n, player, line, written_at) values (p_id, p_n, me, clean, t);
  return our_misses_private.story_lines(p_id);
end;
$$;

create function public.our_misses_story_get(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if our_misses_private.my_player() is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  return our_misses_private.story_lines(p_id);
end;
$$;

-- Finished stories (at least two lines), newest first.
create function public.our_misses_story_album(p_limit int default 20)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if our_misses_private.my_player() is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'seed', d.seed, 'day', our_misses_private.day_of(d.starts_at),
                                        'lines', our_misses_private.story_lines(d.id)) order by d.starts_at desc)
    from (select x.* from our_misses_private.duels x
          where x.game = 'story' and x.settled_at is not null
            and (select count(*) from our_misses_private.story s where s.duel_id = x.id and s.line is not null) >= 2
          order by x.starts_at desc limit least(greatest(coalesce(p_limit, 20), 1), 100)) d
  ), '[]'::jsonb);
end;
$$;

create or replace function our_misses_private.settle_duel(p_id bigint, t timestamptz)
returns void language plpgsql set search_path = ''
as $$
declare
  d our_misses_private.duels%rowtype;
  a int;
  n int;
  w text;
  paid boolean;
  together int;
  ev_kind text;
  per_game int;
  p text;
  today int;
  earned int;
begin
  select * into d from our_misses_private.duels where id = p_id and settled_at is null for update;
  if not found then return; end if;
  if d.game = 'sps' then
    -- Scissors-Paper-Stone is scored from the throws held here, never from what a phone says.
    a := (our_misses_private.sps_state(p_id, 'Aleem') ->> 'mine')::int;
    n := (our_misses_private.sps_state(p_id, 'Nurul') ->> 'mine')::int;
  elsif d.game = 'story' then
    -- Our Story is scored from the lines held here: both of you wrote them.
    select count(*) into a from our_misses_private.story where duel_id = p_id and line is not null;
    n := a;
  else
    a := coalesce(d.aleem_score, 0);
    n := coalesce(d.nurul_score, 0);
  end if;

  if d.game in ('chapteh', 'cannot', 'draw', 'sync', 'story') then
    -- Together: nobody wins. It counts only as far as both phones agree.
    together := least(a, n);
    ev_kind := case d.game when 'chapteh' then 'rally' else d.game end;
    update our_misses_private.duels set aleem_score = a, nurul_score = n, winner = 'tie', points = 0, settled_at = t
    where id = p_id;
    foreach p in array array['Aleem', 'Nurul'] loop
      select coalesce(sum(e.points), 0)::int into today from public.our_misses_events e
      where e.kind = ev_kind and e.player = p
        and our_misses_private.day_of(e.created_at) = our_misses_private.day_of(t);
      -- Chapteh: every 4 kicks is a miss. In Sync: every 4 beats you both hit. Our Story: every
      -- 2 lines. Cannot Say! and Draw & Guess: every word. 6 a game, 12 a day.
      per_game := case when d.game in ('chapteh', 'sync') then together / 4
                       when d.game = 'story' then together / 2 else together end;
      earned := greatest(0, least(per_game, 6, 12 - today));
      if earned > 0 then
        insert into public.our_misses_events (player, kind, points, created_at) values (p, ev_kind, earned, t);
      end if;
    end loop;
    return;
  end if;

  w := case when a = n then 'tie' when a > n then 'Aleem' else 'Nurul' end;
  select exists (
    select 1 from our_misses_private.duels x
    where x.points > 0 and our_misses_private.day_of(x.starts_at) = our_misses_private.day_of(d.starts_at)
  ) into paid;
  update our_misses_private.duels set
    aleem_score = a, nurul_score = n, winner = w,
    points = case when w <> 'tie' and not paid then 5 else 0 end,
    settled_at = t
  where id = p_id;
  if w <> 'tie' and not paid then
    insert into public.our_misses_events (player, kind, points, created_at) values (w, 'duel', 5, t);
  end if;
end;
$$;

create or replace function public.our_misses_duel_start(p_game text default 'tug')
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  d our_misses_private.duels%rowtype;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_game is null or p_game not in ('tug', 'pour', 'quiz', 'chapteh', 'mrt', 'kopi', 'sps', 'cannot', 'golf', 'chope',
                                      'draw', 'sync', 'pairs', 'quick', 'tower', 'story') then
    raise exception 'unknown game' using errcode = '22023';
  end if;
  if not our_misses_private.on_today(p_game, t) then
    raise exception 'that game is not on today' using errcode = 'P0001';
  end if;
  perform our_misses_private.settle(t);
  if exists (select 1 from our_misses_private.duels where settled_at is null) then
    raise exception 'a duel is already on' using errcode = 'P0001';
  end if;
  insert into our_misses_private.duels (game, seed, started_by, starts_at)
  values (p_game, floor(random() * 2000000000)::int, me, t + interval '4 seconds') returning * into d;
  return our_misses_private.duel_json(d);
end;
$$;

create or replace function public.our_misses_duel_finish(p_id bigint, p_score int, p_solved boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  d our_misses_private.duels%rowtype;
  v int;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_score is null or p_score not between 0 and 2000 then
    raise exception 'score must be 0 to 2000' using errcode = '22023';
  end if;
  perform our_misses_private.settle(t);
  select * into d from our_misses_private.duels where id = p_id for update;
  if not found then
    raise exception 'no such duel' using errcode = 'P0001';
  end if;
  if d.settled_at is null then
    if d.game = 'tug' and t < d.starts_at + interval '14 seconds' then
      raise exception 'the duel is not over yet' using errcode = '22023';
    end if;
    if d.game in ('pour', 'chapteh') and t < d.starts_at then
      raise exception 'the race is not over yet' using errcode = '22023';
    end if;
    if d.game = 'sps' and t < d.starts_at + interval '120 seconds'
       and not (our_misses_private.sps_state(p_id, me) ->> 'over')::boolean then
      raise exception 'the match is not over yet' using errcode = '22023';
    end if;
    if d.game in ('quiz', 'mrt') and t < d.starts_at + interval '7 seconds' then
      raise exception 'the quiz is not over yet' using errcode = '22023';
    end if;
    if d.game = 'kopi' and t < d.starts_at + interval '55 seconds' then
      raise exception 'the shift is not over yet' using errcode = '22023';
    end if;
    if d.game in ('cannot', 'draw') and t < d.starts_at + interval '85 seconds' then
      raise exception 'the round is not over yet' using errcode = '22023';
    end if;
    if d.game = 'golf' and t < d.starts_at + interval '6 seconds' then
      raise exception 'the round is not over yet' using errcode = '22023';
    end if;
    -- Chope Wars is over once every stool is choped, or when time runs out.
    if d.game = 'chope' and t < d.starts_at + interval '300 seconds'
       and (select count(*) from our_misses_private.chope where duel_id = p_id and kind = 'place') < 24 then
      raise exception 'the game is not over yet' using errcode = '22023';
    end if;
    if d.game = 'sync' and t < d.starts_at + interval '24 seconds' then
      raise exception 'the song is not over yet' using errcode = '22023';
    end if;
    if d.game = 'pairs' and t < d.starts_at + interval '5 seconds' then
      raise exception 'too fast to be true' using errcode = '22023';
    end if;
    if d.game = 'quick' and t < d.starts_at + interval '28 seconds' then
      raise exception 'the rounds are not over yet' using errcode = '22023';
    end if;
    if d.game = 'tower' and t < d.starts_at + interval '3 seconds' then
      raise exception 'too fast to be true' using errcode = '22023';
    end if;
    if d.game = 'story' and t < d.starts_at + interval '115 seconds' then
      raise exception 'the story is not over yet' using errcode = '22023';
    end if;
    if d.game = 'pour' and coalesce(p_solved, false) and t < d.starts_at + interval '8 seconds' then
      raise exception 'too fast to be true' using errcode = '22023';
    end if;
    v := case
      when d.game = 'tug' then least(p_score, 300)
      when d.game in ('quiz', 'mrt') then least(p_score, 1540)
      when d.game = 'chapteh' then least(p_score, 500)
      when d.game = 'kopi' then least(p_score, 40)
      when d.game in ('cannot', 'draw') then least(p_score, 60)
      -- Golf is 40 minus your strokes (unfinished holes count as picked up), so more is better.
      when d.game = 'golf' then least(p_score, 37)
      -- Chope Wars: points × 10 + tables.
      when d.game = 'chope' then least(p_score, 200)
      when d.game = 'sync' then least(p_score, 24)
      -- Pair Up: 200 + a speed bonus once every pair is found, else 10 a pair.
      when d.game = 'pairs' then least(p_score, 600)
      -- Quick Draw: 2500 minus your five reaction times in ms.
      when d.game = 'quick' then least(p_score, 2000)
      -- Toast Tower: slices stacked.
      when d.game = 'tower' then least(p_score, 200)
      -- Our Story and Scissors-Paper-Stone are counted here, from what the database holds.
      when d.game = 'story' then 0
      when d.game = 'sps' then (our_misses_private.sps_state(p_id, me) ->> 'mine')::int
      when coalesce(p_solved, false) then 1000000 - least(999999, floor(extract(epoch from (t - d.starts_at)) * 1000)::int)
      else least(p_score, 20)
    end;
    update our_misses_private.duels set
      aleem_score = case when me = 'Aleem' then coalesce(aleem_score, v) else aleem_score end,
      nurul_score = case when me = 'Nurul' then coalesce(nurul_score, v) else nurul_score end
    where id = p_id returning * into d;
    if d.aleem_score is not null and d.nurul_score is not null then
      perform our_misses_private.settle_duel(p_id, t);
    end if;
  end if;
  select * into d from our_misses_private.duels where id = p_id;
  return our_misses_private.duel_json(d);
end;
$$;

-- The history board gains Two Truths & a Lie and Our Story columns, and the tallest toast tower.
drop function public.our_misses_weeks();
create function public.our_misses_weeks()
returns table (
  week_start date, aleem int, nurul int,
  aleem_misses int, nurul_misses int, same_brains int, longest_rally int,
  aleem_proven int, nurul_proven int, aleem_bluffs int, nurul_bluffs int,
  aleem_duels int, nurul_duels int,
  hands int, tot int, best_chapteh int,
  hth int, agak int, cannot int,
  doodle int, draw int, sync int, best_golf int,
  ttl int, story int, best_tower int
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not our_misses_private.is_member() then
    raise exception 'not a member' using errcode = '42501';
  end if;
  return query
    with ev as (
      select our_misses_private.week_of(e.created_at) as w,
             coalesce(sum(e.points) filter (where e.player = 'Aleem'), 0)::int as aleem,
             coalesce(sum(e.points) filter (where e.player = 'Nurul'), 0)::int as nurul,
             (count(*) filter (where e.kind = 'miss' and e.player = 'Aleem'))::int as aleem_misses,
             (count(*) filter (where e.kind = 'miss' and e.player = 'Nurul'))::int as nurul_misses,
             (count(*) filter (where e.kind = 'same_brain') / 2)::int as same_brains,
             coalesce(max(e.rally_length), 0)::int as longest_rally,
             (count(*) filter (where e.kind = 'prove_it' and e.player = 'Aleem'))::int as aleem_proven,
             (count(*) filter (where e.kind = 'prove_it' and e.player = 'Nurul'))::int as nurul_proven,
             (count(*) filter (where e.kind = 'duel' and e.player = 'Aleem'))::int as aleem_duels,
             (count(*) filter (where e.kind = 'duel' and e.player = 'Nurul'))::int as nurul_duels,
             coalesce(sum(e.points) filter (where e.kind = 'hands'), 0)::int as hands,
             coalesce(sum(e.points) filter (where e.kind = 'tot'), 0)::int as tot,
             coalesce(sum(e.points) filter (where e.kind = 'hth'), 0)::int as hth,
             coalesce(sum(e.points) filter (where e.kind = 'agak'), 0)::int as agak,
             coalesce(sum(e.points) filter (where e.kind = 'cannot'), 0)::int as cannot,
             coalesce(sum(e.points) filter (where e.kind = 'doodle'), 0)::int as doodle,
             coalesce(sum(e.points) filter (where e.kind = 'draw'), 0)::int as draw,
             coalesce(sum(e.points) filter (where e.kind = 'sync'), 0)::int as sync,
             coalesce(sum(e.points) filter (where e.kind = 'ttl'), 0)::int as ttl,
             coalesce(sum(e.points) filter (where e.kind = 'story'), 0)::int as story
      from public.our_misses_events e group by 1
    ), bl as (
      select date_trunc('week', p.day)::date as w,
             (count(*) filter (where p.player = 'Aleem'))::int as aleem_bluffs,
             (count(*) filter (where p.player = 'Nurul'))::int as nurul_bluffs
      from our_misses_private.prove p
      where p.settled_at is not null and not p.passed
      group by 1
    ), ch as (
      select our_misses_private.week_of(x.starts_at) as w,
             (max(least(x.aleem_score, x.nurul_score)) filter (where x.game = 'chapteh'))::int as best_chapteh,
             -- Fewest strokes either of you took over a golf round (0 = none played).
             coalesce(40 - (max(greatest(x.aleem_score, x.nurul_score))
               filter (where x.game = 'golf' and greatest(x.aleem_score, x.nurul_score) > 0)), 0)::int as best_golf,
             coalesce((max(greatest(x.aleem_score, x.nurul_score)) filter (where x.game = 'tower')), 0)::int as best_tower
      from our_misses_private.duels x
      where x.game in ('chapteh', 'golf', 'tower') and x.settled_at is not null
      group by 1
    ), wk as (
      select w from ev union select w from bl union select w from ch
    )
    select wk.w,
           coalesce(ev.aleem, 0), coalesce(ev.nurul, 0),
           coalesce(ev.aleem_misses, 0), coalesce(ev.nurul_misses, 0),
           coalesce(ev.same_brains, 0), coalesce(ev.longest_rally, 0),
           coalesce(ev.aleem_proven, 0), coalesce(ev.nurul_proven, 0),
           coalesce(bl.aleem_bluffs, 0), coalesce(bl.nurul_bluffs, 0),
           coalesce(ev.aleem_duels, 0), coalesce(ev.nurul_duels, 0),
           coalesce(ev.hands, 0), coalesce(ev.tot, 0), coalesce(ch.best_chapteh, 0),
           coalesce(ev.hth, 0), coalesce(ev.agak, 0), coalesce(ev.cannot, 0),
           coalesce(ev.doodle, 0), coalesce(ev.draw, 0), coalesce(ev.sync, 0), coalesce(ch.best_golf, 0),
           coalesce(ev.ttl, 0), coalesce(ev.story, 0), coalesce(ch.best_tower, 0)
    from wk
    left join ev on ev.w = wk.w
    left join bl on bl.w = wk.w
    left join ch on ch.w = wk.w
    order by 1 desc;
end;
$$;

revoke all on all functions in schema our_misses_private from public, anon, authenticated;
grant execute on function our_misses_private.is_member() to authenticated;
grant execute on function our_misses_private.my_player() to authenticated;

revoke all on function public.our_misses_ttl_today() from public, anon, authenticated;
revoke all on function public.our_misses_ttl_write(jsonb, int) from public, anon, authenticated;
revoke all on function public.our_misses_ttl_guess(int) from public, anon, authenticated;
revoke all on function public.our_misses_story_add(bigint, int, text) from public, anon, authenticated;
revoke all on function public.our_misses_story_get(bigint) from public, anon, authenticated;
revoke all on function public.our_misses_story_album(int) from public, anon, authenticated;
revoke all on function public.our_misses_weeks() from public, anon, authenticated;
grant execute on function public.our_misses_ttl_today() to authenticated;
grant execute on function public.our_misses_ttl_write(jsonb, int) to authenticated;
grant execute on function public.our_misses_ttl_guess(int) to authenticated;
grant execute on function public.our_misses_story_add(bigint, int, text) to authenticated;
grant execute on function public.our_misses_story_get(bigint) to authenticated;
grant execute on function public.our_misses_story_album(int) to authenticated;
grant execute on function public.our_misses_weeks() to authenticated;

commit;
