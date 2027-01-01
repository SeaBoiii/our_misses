-- Games for when only one of you is around, and a way back when you're behind.
--   Solo games (two a day): one go each, any time, points straight away. Both of you get the same
--     board, so once you've both played, the better score earns a little extra.
--   Dailies: +1 the moment you do your part, whether or not the other one ever does.
--   Comeback missu (once a day, only for whoever is behind): win back part of the gap, and with a
--     strong grip, a fresh set of hearts.
begin;

-- New kinds of misses ----------------------------------------------------------------------
-- note: which game a solo or daily point came from, for the feed.
alter table public.our_misses_events add column note text check (note is null or length(note) between 1 and 20);
alter table public.our_misses_events drop constraint our_misses_events_points_check;
alter table public.our_misses_events add constraint our_misses_events_points_check check (points between 1 and 60);
alter table public.our_misses_events drop constraint our_misses_events_kind_check;
alter table public.our_misses_events add constraint our_misses_events_kind_check
  check (kind in ('miss', 'same_brain', 'prove_it', 'duel', 'hands', 'tot', 'rally', 'hth', 'agak', 'cannot',
                  'doodle', 'draw', 'sync', 'ttl', 'story', 'daily', 'solo', 'solo_win', 'comeback'));
alter table public.our_misses_events drop constraint our_misses_event_shape;
alter table public.our_misses_events add constraint our_misses_event_shape check (
  (kind = 'miss' and charge is not null and rally_length is not null and ref_id is null
    and points = charge + rally_bonus)
  or (kind = 'same_brain' and charge is null and rally_length is null and ref_id is not null
    and rally_bonus = 0 and points = 3)
  or (kind not in ('miss', 'same_brain') and charge is null and rally_length is null and ref_id is null
    and rally_bonus = 0 and case kind
      when 'prove_it' then points between 1 and 7
      when 'duel' then points = 5
      when 'tot' then points between 1 and 3
      when 'ttl' then points between 1 and 3
      when 'daily' then points = 1
      when 'solo' then points between 1 and 5
      when 'solo_win' then points = 2
      when 'comeback' then points between 1 and 60
      else points between 1 and 6 end)
);

-- The lineup gains two solo games a day ------------------------------------------------------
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
      || to_jsonb((array['sync', 'draw', 'story', 'chapteh', 'cannot'])[(x.n % 5) + 1]),
    'solo', to_jsonb((array['tower', 'quick', 'pairs', 'kopi'])[(x.n % 4) + 1])
      || to_jsonb((array['quiz', 'golf', 'mrt', 'pour'])[(x.n % 4) + 1]))
  from (select (p_day - date '1970-01-01') as n) x;
$$;
-- lineup:end

-- Season helpers -----------------------------------------------------------------------------
-- How far behind `me` is this season at time t (0 or less when level or ahead).
create function our_misses_private.behind(me text, t timestamptz)
returns int language sql stable set search_path = ''
as $$
  select coalesce(sum(case when e.player = me then -e.points else e.points end), 0)::int
  from public.our_misses_events e
  where e.created_at >= (our_misses_private.week_of(t)::timestamp at time zone 'Asia/Singapore') and e.created_at <= t;
$$;

-- Dailies: +1 as soon as you've done your part ------------------------------------------------
create function our_misses_private.showed_up(me text, p_game text, t timestamptz)
returns void language sql volatile set search_path = ''
as $$
  insert into public.our_misses_events (player, kind, points, created_at, note) values (me, 'daily', 1, t, p_game);
$$;

create or replace function public.our_misses_tot_answer(p_question text, p_mine int, p_guess int)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  today date := our_misses_private.day_of(t);
  a our_misses_private.tot%rowtype;
  n our_misses_private.tot%rowtype;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_question is null or length(p_question) not between 1 and 40
     or p_mine is null or p_mine not in (0, 1) or p_guess is null or p_guess not in (0, 1) then
    raise exception 'answer with 0 or 1' using errcode = '22023';
  end if;
  if not our_misses_private.on_today('tot', t) then
    raise exception 'This or That is not on today' using errcode = 'P0001';
  end if;
  insert into our_misses_private.tot (day, player, question, mine, guess, answered_at)
  values (today, me, p_question, p_mine, p_guess, t)
  on conflict do nothing;
  if not found then
    raise exception 'already answered today' using errcode = 'P0001';
  end if;
  perform our_misses_private.showed_up(me, 'tot', t);
  perform pg_advisory_xact_lock(hashtext('our_misses_tot'));
  select * into a from our_misses_private.tot where day = today and player = 'Aleem' and settled_at is null;
  select * into n from our_misses_private.tot where day = today and player = 'Nurul' and settled_at is null;
  if a.player is not null and n.player is not null then
    insert into public.our_misses_events (player, kind, points, created_at)
    select x.player, 'tot', x.pts, t from (values
      ('Aleem', (case when a.guess = n.mine then 2 else 0 end) + (case when a.mine = n.mine then 1 else 0 end)),
      ('Nurul', (case when n.guess = a.mine then 2 else 0 end) + (case when a.mine = n.mine then 1 else 0 end))
    ) as x(player, pts) where x.pts > 0;
    update our_misses_private.tot set settled_at = t where day = today;
  end if;
  return public.our_misses_tot_today();
end;
$$;

create or replace function public.our_misses_hth_answer(p_question text, p_answer text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  today date := our_misses_private.day_of(t);
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_question is null or length(p_question) not between 1 and 40
     or p_answer is null or length(btrim(p_answer)) not between 1 and 600 then
    raise exception 'write 1 to 600 characters' using errcode = '22023';
  end if;
  if not our_misses_private.on_today('hth', t) then
    raise exception 'Heart to Heart is not on today' using errcode = 'P0001';
  end if;
  insert into our_misses_private.hth (day, player, question, answer, answered_at)
  values (today, me, p_question, btrim(p_answer), t)
  on conflict do nothing;
  if not found then
    raise exception 'already answered today' using errcode = 'P0001';
  end if;
  perform our_misses_private.showed_up(me, 'hth', t);
  perform pg_advisory_xact_lock(hashtext('our_misses_hth'));
  if (select count(*) from our_misses_private.hth where day = today and settled_at is null) = 2 then
    insert into public.our_misses_events (player, kind, points, created_at)
    values ('Aleem', 'hth', 2, t), ('Nurul', 'hth', 2, t);
    update our_misses_private.hth set settled_at = t where day = today;
  end if;
  return public.our_misses_hth_today();
end;
$$;

-- Agak Agak: the +1 is for the Psychic's clue. (The guesser is paid on the spot already.)
create or replace function public.our_misses_agak_clue(p_clue text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_clue is null or length(btrim(p_clue)) not between 1 and 80 then
    raise exception 'a clue is 1 to 80 characters' using errcode = '22023';
  end if;
  update our_misses_private.agak set clue = btrim(p_clue), clue_at = t
  where day = our_misses_private.day_of(t) and psychic = me and clue is null;
  if not found then
    raise exception 'only today''s Psychic can give one clue' using errcode = 'P0001';
  end if;
  perform our_misses_private.showed_up(me, 'agak', t);
  return public.our_misses_agak_today();
end;
$$;

create or replace function public.our_misses_doodle_submit(p_prompt text, p_strokes jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  today date := our_misses_private.day_of(t);
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_prompt is null or length(p_prompt) not between 1 and 40
     or p_strokes is null or jsonb_typeof(p_strokes) <> 'array'
     or jsonb_array_length(p_strokes) not between 1 and 400 or octet_length(p_strokes::text) > 60000 then
    raise exception 'draw something (but not too much)' using errcode = '22023';
  end if;
  if not our_misses_private.on_today('doodle', t) then
    raise exception 'Doodle Day is not on today' using errcode = 'P0001';
  end if;
  insert into our_misses_private.doodle (day, player, prompt, strokes, drawn_at)
  values (today, me, p_prompt, p_strokes, t)
  on conflict do nothing;
  if not found then
    raise exception 'already drew today' using errcode = 'P0001';
  end if;
  perform our_misses_private.showed_up(me, 'doodle', t);
  perform pg_advisory_xact_lock(hashtext('our_misses_doodle'));
  if (select count(*) from our_misses_private.doodle where day = today and settled_at is null) = 2 then
    insert into public.our_misses_events (player, kind, points, created_at)
    values ('Aleem', 'doodle', 2, t), ('Nurul', 'doodle', 2, t);
    update our_misses_private.doodle set settled_at = t where day = today;
  end if;
  return public.our_misses_doodle_today();
end;
$$;

create or replace function public.our_misses_ttl_write(p_statements jsonb, p_lie int)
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
  perform our_misses_private.showed_up(me, 'ttl', t);
  return public.our_misses_ttl_today();
end;
$$;

-- Solo games ----------------------------------------------------------------------------------
-- One scored go a day at each. A go your phone never finished (it died, you lost signal) can be
-- started once more.
create table our_misses_private.solo (
  day date not null,
  player text not null check (player in ('Aleem', 'Nurul')),
  game text not null check (game in ('tower', 'quick', 'pairs', 'kopi', 'quiz', 'golf', 'mrt', 'pour')),
  tries smallint not null default 1 check (tries between 1 and 2),
  started_at timestamptz not null,
  finished_at timestamptz,
  score int check (score between 0 and 2000),
  points smallint check (points between 1 and 5),
  primary key (day, player, game)
);
alter table our_misses_private.solo enable row level security;
revoke all on our_misses_private.solo from public, anon, authenticated;

-- Everyone who finishes gets 1; each tier your score reaches adds 1, up to 5.
-- Mirrored in src/game/solo.ts (a test compares the two).
-- solo-tiers:start
create function our_misses_private.solo_points(p_game text, p_score int)
returns int language sql immutable set search_path = ''
as $$
  select 1 + (select count(*) from unnest(case p_game
    when 'tower' then array[6, 11, 16, 21]
    when 'quick' then array[300, 700, 1000, 1200]
    when 'pairs' then array[200, 350, 400, 430]
    when 'kopi' then array[3, 6, 9, 12]
    when 'quiz' then array[400, 750, 1050, 1300]
    when 'mrt' then array[400, 750, 1050, 1300]
    when 'golf' then array[26, 29, 31, 33]
    when 'pour' then array[30, 100, 190, 230]
  end) as tier(at) where p_score >= tier.at)::int;
$$;
-- solo-tiers:end

-- The same board for both of you on a day, and a different one next time.
create function our_misses_private.solo_seed(p_day date, p_game text)
returns int language sql immutable set search_path = ''
as $$ select (hashtext('missu:solo:' || p_day || ':' || p_game)::bigint & 2147483647)::int; $$;

create function our_misses_private.solo_length(p_game text)
returns interval language sql immutable set search_path = ''
as $$ select our_misses_private.vs_length(p_game) + interval '60 seconds'; $$;

-- Your own row in full; theirs only says `played` until you've finished yours.
create function our_misses_private.solo_entry(p_day date, p_game text, who text, me text)
returns jsonb language sql stable set search_path = ''
as $$
  select case
    when s.player is null then null
    when who = me then jsonb_build_object('finished', s.finished_at is not null, 'score', s.score, 'points', s.points, 'tries', s.tries)
    when s.finished_at is null then null
    when exists (select 1 from our_misses_private.solo m
                 where m.day = p_day and m.game = p_game and m.player = me and m.finished_at is not null)
      then jsonb_build_object('finished', true, 'score', s.score, 'points', s.points)
    else jsonb_build_object('played', true)
  end
  from (select 1) one
  left join our_misses_private.solo s on s.day = p_day and s.game = p_game and s.player = who;
$$;

create function public.our_misses_solo_today()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  today date := our_misses_private.day_of(t);
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  return jsonb_build_object('now', t, 'day', today, 'games', (
    select jsonb_agg(jsonb_build_object('game', g.game,
      'Aleem', our_misses_private.solo_entry(today, g.game, 'Aleem', me),
      'Nurul', our_misses_private.solo_entry(today, g.game, 'Nurul', me)) order by g.i)
    from jsonb_array_elements_text(our_misses_private.lineup(today) -> 'solo') with ordinality as g(game, i)));
end;
$$;

create function public.our_misses_solo_start(p_game text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  today date := our_misses_private.day_of(t);
  s our_misses_private.solo%rowtype;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_game is null or not (our_misses_private.lineup(today) -> 'solo' ? p_game) then
    raise exception 'that solo game is not on today' using errcode = 'P0001';
  end if;
  select * into s from our_misses_private.solo where day = today and player = me and game = p_game for update;
  if s.finished_at is not null then
    raise exception 'you have had your go today' using errcode = 'P0001';
  end if;
  if s.player is null then
    insert into our_misses_private.solo (day, player, game, started_at) values (today, me, p_game, t);
  elsif s.tries >= 2 then
    raise exception 'that was your second try' using errcode = 'P0001';
  else
    update our_misses_private.solo set tries = 2, started_at = t where day = today and player = me and game = p_game;
  end if;
  return jsonb_build_object('game', p_game, 'seed', our_misses_private.solo_seed(today, p_game), 'started_at', t);
end;
$$;

-- p_score is what the phone counted; p_solved is for Pour-off, whose time is taken here.
create function public.our_misses_solo_finish(p_game text, p_score int, p_solved boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  s our_misses_private.solo%rowtype;
  them our_misses_private.solo%rowtype;
  secs int;
  least_secs int;
  v int;
  pts int;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_score is null or p_score not between 0 and 2000 then
    raise exception 'score must be 0 to 2000' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('our_misses_solo'));
  select * into s from our_misses_private.solo x
  where x.player = me and x.game = p_game and x.finished_at is null
    and x.started_at > t - our_misses_private.solo_length(p_game)
  order by x.day desc limit 1 for update;
  if not found then
    raise exception 'no solo game in progress' using errcode = 'P0001';
  end if;
  secs := floor(extract(epoch from (t - s.started_at)))::int;
  v := case p_game
    when 'pour' then case when coalesce(p_solved, false) then 100 + greatest(0, 180 - secs) else least(p_score, 6) * 10 end
    when 'tower' then least(p_score, 200)
    when 'quick' then p_score
    when 'pairs' then least(p_score, 600)
    when 'kopi' then least(p_score, 40)
    when 'golf' then least(p_score, 37)
    else least(p_score, 1540) end;
  -- Nobody gets a real score in no time at all: you still get the 1 for turning up.
  least_secs := case p_game when 'tower' then 3 when 'golf' then 6 when 'quick' then 20 when 'kopi' then 20 else 8 end;
  if secs < least_secs then
    v := 0;
  end if;
  pts := our_misses_private.solo_points(p_game, v);
  update our_misses_private.solo set finished_at = t, score = v, points = pts
  where day = s.day and player = me and game = p_game;
  insert into public.our_misses_events (player, kind, points, created_at, note) values (me, 'solo', pts, t, p_game);
  -- Second one in: the better score takes an extra 2.
  select * into them from our_misses_private.solo x
  where x.day = s.day and x.game = p_game and x.player <> me and x.finished_at is not null;
  if found and them.score <> v then
    insert into public.our_misses_events (player, kind, points, created_at, note)
    values (case when v > them.score then me else them.player end, 'solo_win', 2, t, p_game);
  end if;
  return public.our_misses_solo_today();
end;
$$;

-- Comeback missu ------------------------------------------------------------------------------
-- Once a day, when you're 5 or more behind this season. Hold on for 20 seconds: your grip (0-100)
-- decides how much of up to 30% of the gap you win back (half the gap on Sunday, the last day; 60
-- at most). It can't put you ahead by itself. But a grip of 60 or more also fills your hearts back
-- up, and those can.
create table our_misses_private.comeback (
  day date not null,
  player text not null check (player in ('Aleem', 'Nurul')),
  gap int not null check (gap >= 5),
  tries smallint not null default 1 check (tries between 1 and 2),
  started_at timestamptz not null,
  finished_at timestamptz,
  grip smallint check (grip between 0 and 100),
  points smallint check (points between 0 and 60),
  second_wind boolean,
  primary key (day, player)
);
alter table our_misses_private.comeback enable row level security;
revoke all on our_misses_private.comeback from public, anon, authenticated;

create function our_misses_private.comeback_up_to(p_gap int, p_day date)
returns int language sql immutable set search_path = ''
as $$
  select case when p_gap < 5 then 0
    else least(60, ceil(p_gap * case when extract(isodow from p_day) = 7 then 0.5 else 0.3 end))::int end;
$$;

create function public.our_misses_comeback_today()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  today date := our_misses_private.day_of(t);
  gap int;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  gap := our_misses_private.behind(me, t);
  return jsonb_build_object('now', t, 'day', today, 'behind', greatest(gap, 0),
    'up_to', our_misses_private.comeback_up_to(gap, today),
    'last_day', extract(isodow from today) = 7,
    'mine', (select jsonb_build_object('finished', c.finished_at is not null, 'tries', c.tries, 'gap', c.gap, 'grip', c.grip,
                                       'points', c.points, 'second_wind', c.second_wind)
             from our_misses_private.comeback c where c.day = today and c.player = me));
end;
$$;

create function public.our_misses_comeback_start()
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  today date := our_misses_private.day_of(t);
  gap int;
  c our_misses_private.comeback%rowtype;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  gap := our_misses_private.behind(me, t);
  if gap < 5 then
    raise exception 'you are not far enough behind for a comeback' using errcode = 'P0001';
  end if;
  select * into c from our_misses_private.comeback where day = today and player = me for update;
  if c.finished_at is not null then
    raise exception 'one comeback a day' using errcode = 'P0001';
  end if;
  if c.player is null then
    insert into our_misses_private.comeback (day, player, gap, started_at) values (today, me, gap, t);
  elsif c.tries >= 2 then
    raise exception 'that was your second try' using errcode = 'P0001';
  else
    update our_misses_private.comeback set tries = 2, gap = our_misses_private.behind(me, t), started_at = t
    where day = today and player = me;
  end if;
  return jsonb_build_object('started_at', t, 'behind', gap, 'up_to', our_misses_private.comeback_up_to(gap, today),
    'seed', our_misses_private.solo_seed(today, 'comeback:' || me));
end;
$$;

create function public.our_misses_comeback_finish(p_grip int)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  me text := our_misses_private.my_player();
  t timestamptz := our_misses_private.clock();
  c our_misses_private.comeback%rowtype;
  gap int;
  pts int;
begin
  if me is null then
    raise exception 'not a member' using errcode = '42501';
  end if;
  if p_grip is null or p_grip not between 0 and 100 then
    raise exception 'grip is 0 to 100' using errcode = '22023';
  end if;
  -- The same lock a send takes, so the gap can't move under us.
  perform 1 from public.our_misses_hearts order by player for update;
  select * into c from our_misses_private.comeback x
  where x.player = me and x.finished_at is null and x.started_at > t - interval '3 minutes'
  order by x.day desc limit 1 for update;
  if not found then
    raise exception 'no comeback in progress' using errcode = 'P0001';
  end if;
  if t < c.started_at + interval '18 seconds' then
    raise exception 'the comeback is not over yet' using errcode = '22023';
  end if;
  if our_misses_private.week_of(c.started_at) <> our_misses_private.week_of(t) then
    raise exception 'that season has ended' using errcode = 'P0001';
  end if;
  -- Measured against the smaller of the gap then and now, so it can never overshoot.
  gap := least(c.gap, our_misses_private.behind(me, t));
  pts := case when gap < 1 then 0
    else greatest(1, round(our_misses_private.comeback_up_to(gap, c.day) * p_grip / 100.0))::int end;
  update our_misses_private.comeback set finished_at = t, grip = p_grip, points = pts, second_wind = p_grip >= 60
  where day = c.day and player = me;
  if pts > 0 then
    insert into public.our_misses_events (player, kind, points, created_at) values (me, 'comeback', pts, t);
  end if;
  if p_grip >= 60 then
    update public.our_misses_hearts set stored = 3, refilled_at = t where player = me;
  end if;
  return public.our_misses_comeback_today();
end;
$$;

-- The history board gains solo and comeback points ---------------------------------------------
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
  ttl int, story int, best_tower int,
  aleem_solo int, nurul_solo int, aleem_comeback int, nurul_comeback int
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
             coalesce(sum(e.points) filter (where e.kind = 'story'), 0)::int as story,
             coalesce(sum(e.points) filter (where e.kind in ('solo', 'solo_win') and e.player = 'Aleem'), 0)::int as aleem_solo,
             coalesce(sum(e.points) filter (where e.kind in ('solo', 'solo_win') and e.player = 'Nurul'), 0)::int as nurul_solo,
             coalesce(sum(e.points) filter (where e.kind = 'comeback' and e.player = 'Aleem'), 0)::int as aleem_comeback,
             coalesce(sum(e.points) filter (where e.kind = 'comeback' and e.player = 'Nurul'), 0)::int as nurul_comeback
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
    ), so as (
      -- Solo rounds count for the week's best too.
      select date_trunc('week', s.day)::date as w,
             coalesce(40 - (max(s.score) filter (where s.game = 'golf' and s.score > 0)), 0)::int as best_golf,
             coalesce(max(s.score) filter (where s.game = 'tower'), 0)::int as best_tower
      from our_misses_private.solo s where s.finished_at is not null group by 1
    ), wk as (
      select w from ev union select w from bl union select w from ch union select w from so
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
           coalesce(ev.doodle, 0), coalesce(ev.draw, 0), coalesce(ev.sync, 0),
           coalesce(least(nullif(ch.best_golf, 0), nullif(so.best_golf, 0)), 0),
           coalesce(ev.ttl, 0), coalesce(ev.story, 0), greatest(coalesce(ch.best_tower, 0), coalesce(so.best_tower, 0)),
           coalesce(ev.aleem_solo, 0), coalesce(ev.nurul_solo, 0), coalesce(ev.aleem_comeback, 0), coalesce(ev.nurul_comeback, 0)
    from wk
    left join ev on ev.w = wk.w
    left join bl on bl.w = wk.w
    left join ch on ch.w = wk.w
    left join so on so.w = wk.w
    order by 1 desc;
end;
$$;

revoke all on all functions in schema our_misses_private from public, anon, authenticated;
grant execute on function our_misses_private.is_member() to authenticated;
grant execute on function our_misses_private.my_player() to authenticated;

revoke all on function public.our_misses_solo_today() from public, anon, authenticated;
revoke all on function public.our_misses_solo_start(text) from public, anon, authenticated;
revoke all on function public.our_misses_solo_finish(text, int, boolean) from public, anon, authenticated;
revoke all on function public.our_misses_comeback_today() from public, anon, authenticated;
revoke all on function public.our_misses_comeback_start() from public, anon, authenticated;
revoke all on function public.our_misses_comeback_finish(int) from public, anon, authenticated;
revoke all on function public.our_misses_weeks() from public, anon, authenticated;
grant execute on function public.our_misses_solo_today() to authenticated;
grant execute on function public.our_misses_solo_start(text) to authenticated;
grant execute on function public.our_misses_solo_finish(text, int, boolean) to authenticated;
grant execute on function public.our_misses_comeback_today() to authenticated;
grant execute on function public.our_misses_comeback_start() to authenticated;
grant execute on function public.our_misses_comeback_finish(int) to authenticated;
grant execute on function public.our_misses_weeks() to authenticated;

commit;
