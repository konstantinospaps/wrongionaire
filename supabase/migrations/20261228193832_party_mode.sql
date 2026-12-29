-- WRONGIONAIRE Party Mode.
-- The database is the referee. Browsers hold no table privileges at all: they
-- call the functions in section 5, and hear about changes on a private channel.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.questions (
  id text primary key,
  category text not null check (category in (
    'Men vs Women', 'Relationships', 'Dating', 'Everyday Life',
    'Social Stereotypes', 'Absolutely Ridiculous')),
  difficulty smallint not null check (difficulty between 1 and 3),
  question text not null,
  answers text[] not null check (cardinality(answers) = 4),
  correct_answer_index smallint not null check (correct_answer_index between 0 and 3),
  explanation text not null,
  active boolean not null default true
);
comment on table public.questions is
  'Party questions with their answers. Never readable from a browser.';

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[2-9A-HJ-NP-Z]{6}$'),
  -- The private channel's name. Replaced when a player is removed.
  channel_key uuid not null unique default gen_random_uuid(),
  host_id uuid not null,
  created_by uuid not null,
  question_count smallint not null default 10 check (question_count in (10, 15)),
  seconds_per_question smallint not null default 20 check (seconds_per_question in (15, 20, 30)),
  categories text[] not null check (cardinality(categories) between 1 and 6),
  speed_bonus boolean not null default true,
  phase text not null default 'lobby'
    check (phase in ('lobby', 'countdown', 'question', 'reveal', 'leaderboard', 'finished')),
  game_no integer not null default 0,
  position smallint not null default 0,
  phase_started_at timestamptz,
  phase_ends_at timestamptz,
  version bigint not null default 1,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);
create index rooms_due_idx on public.rooms (phase_ends_at) where phase_ends_at is not null;
create index rooms_expiry_idx on public.rooms (expires_at);
create index rooms_creator_idx on public.rooms (created_by, created_at);

create table public.room_players (
  room_id uuid not null references public.rooms on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  avatar smallint not null default 0 check (avatar between 0 and 9),
  is_ready boolean not null default false,
  connected boolean not null default true,
  -- active: in the room. left: walked out mid-game. removed: by the host.
  status text not null default 'active' check (status in ('active', 'left', 'removed')),
  score integer not null default 0,
  correct_count smallint not null default 0,
  joined_at timestamptz not null default clock_timestamp(),
  last_seen_at timestamptz not null default clock_timestamp(),
  primary key (room_id, user_id)
);
create index room_players_user_idx on public.room_players (user_id);

create table public.room_questions (
  room_id uuid not null references public.rooms on delete cascade,
  game_no integer not null,
  position smallint not null,
  question_id text not null references public.questions,
  -- option_order[n] is the (0-based) original answer shown in slot n.
  option_order smallint[] not null,
  primary key (room_id, game_no, position)
);
create index room_questions_question_idx on public.room_questions (question_id);

create table public.room_answers (
  room_id uuid not null,
  game_no integer not null,
  position smallint not null,
  user_id uuid not null,
  choice smallint not null check (choice between 0 and 3),
  elapsed_ms integer not null check (elapsed_ms >= 0),
  is_correct boolean not null,
  points smallint not null check (points between 0 and 150),
  answered_at timestamptz not null default now(),
  -- One answer per player per question, whatever the browser sends.
  primary key (room_id, game_no, position, user_id),
  foreign key (room_id, game_no, position) references public.room_questions on delete cascade,
  foreign key (room_id, user_id) references public.room_players on delete cascade
);
create index room_answers_player_idx on public.room_answers (room_id, user_id);

-- ---------------------------------------------------------------------------
-- 2. Lock every table. RLS is on with no policy, and the grants are gone too.
-- ---------------------------------------------------------------------------

alter table public.questions enable row level security;
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.room_questions enable row level security;
alter table public.room_answers enable row level security;

revoke all on public.questions, public.rooms, public.room_players,
  public.room_questions, public.room_answers from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Internal helpers, in a schema the API does not expose
-- ---------------------------------------------------------------------------

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.fail(p_code text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'P0001', message = p_code;
end $$;

create function private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then perform private.fail('NOT_SIGNED_IN'); end if;
  return v_user;
end $$;

create function private.new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  -- 32 symbols, without the look-alikes 0/O and 1/I. A byte maps evenly.
  v_symbols constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_code text;
begin
  loop
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    -- Bytes 0-5 of a v4 UUID are fully random.
    select string_agg(substr(v_symbols, get_byte(v_bytes, i) % 32 + 1, 1), '' order by i)
      into v_code from generate_series(0, 5) i;
    exit when not exists (select 1 from public.rooms where code = v_code);
  end loop;
  return v_code;
end $$;

create function private.clean_name(p_name text) returns text
language plpgsql immutable set search_path = '' as $$
declare v_name text;
begin
  -- Drop control, zero-width and direction-changing characters.
  v_name := regexp_replace(coalesce(p_name, ''),
    '[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g');
  v_name := left(btrim(regexp_replace(v_name, '\s+', ' ', 'g')), 16);
  if v_name = '' then perform private.fail('BAD_NAME'); end if;
  return v_name;
end $$;

-- Locks the room, so everything that changes a room happens one at a time.
create function private.lock_room(p_room uuid) returns public.rooms
language plpgsql set search_path = '' as $$
declare v_room public.rooms;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or v_room.expires_at < now() then perform private.fail('ROOM_NOT_FOUND'); end if;
  return v_room;
end $$;

-- Same, and the caller must be an active player in it.
create function private.lock_room_as_player(p_room uuid, p_user uuid) returns public.rooms
language plpgsql set search_path = '' as $$
declare
  v_room public.rooms := private.lock_room(p_room);
  v_status text;
begin
  select status into v_status from public.room_players where room_id = p_room and user_id = p_user;
  if v_status = 'removed' then perform private.fail('REMOVED'); end if;
  if v_status is distinct from 'active' then perform private.fail('NOT_IN_ROOM'); end if;
  return v_room;
end $$;

create function private.lock_room_as_host(p_room uuid, p_user uuid) returns public.rooms
language plpgsql set search_path = '' as $$
declare v_room public.rooms := private.lock_room_as_player(p_room, p_user);
begin
  if v_room.host_id <> p_user then perform private.fail('NOT_HOST'); end if;
  return v_room;
end $$;

-- What everyone in the room may know right now. The intended answer, and who
-- chose what, appear only from the reveal onwards.
create function private.snapshot(p_room uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r public.rooms;
  v_question jsonb;
  v_players jsonb;
  v_revealed boolean;
begin
  select * into r from public.rooms where id = p_room;
  v_revealed := r.phase in ('reveal', 'leaderboard');

  if r.phase in ('question', 'reveal', 'leaderboard') then
    select jsonb_build_object(
        'text', q.question,
        'category', q.category,
        'options', (select jsonb_agg(q.answers[o.slot + 1] order by o.n)
                    from unnest(rq.option_order) with ordinality o(slot, n)))
      || case when v_revealed then jsonb_build_object(
        'correct', array_position(rq.option_order, q.correct_answer_index) - 1,
        'explanation', q.explanation) else '{}'::jsonb end
    into v_question
    from public.room_questions rq join public.questions q on q.id = rq.question_id
    where rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.user_id, 'name', p.name, 'avatar', p.avatar,
      'ready', p.is_ready, 'connected', p.connected and p.status = 'active',
      'left', p.status = 'left', 'score', p.score, 'correct', p.correct_count,
      'answered', a.user_id is not null)
    || case when v_revealed then jsonb_build_object(
      'choice', a.choice, 'points', coalesce(a.points, 0),
      'isCorrect', coalesce(a.is_correct, false)) else '{}'::jsonb end
    order by p.joined_at, p.user_id), '[]'::jsonb)
  into v_players
  from public.room_players p
  left join public.room_answers a
    on a.room_id = p.room_id and a.user_id = p.user_id
    and a.game_no = r.game_no and a.position = r.position
    and r.phase in ('question', 'reveal', 'leaderboard')
  where p.room_id = r.id and p.status <> 'removed';

  return jsonb_build_object(
    'roomId', r.id, 'code', r.code, 'channel', 'room:' || r.channel_key,
    'version', r.version, 'hostId', r.host_id, 'phase', r.phase,
    'gameNo', r.game_no, 'position', r.position,
    'startsAt', (extract(epoch from r.phase_started_at) * 1000)::bigint,
    'endsAt', (extract(epoch from r.phase_ends_at) * 1000)::bigint,
    'settings', jsonb_build_object(
      'questionCount', r.question_count, 'seconds', r.seconds_per_question,
      'categories', to_jsonb(r.categories), 'speedBonus', r.speed_bonus),
    'question', v_question, 'players', v_players);
end $$;

-- Adds what only this caller may know, and the server's clock.
create function private.reply(p_room uuid, p_user uuid) returns jsonb
language sql volatile set search_path = '' as $$
  select private.snapshot(p_room) || jsonb_build_object(
    'serverNow', (extract(epoch from clock_timestamp()) * 1000)::bigint,
    'myChoice', (
      select a.choice from public.room_answers a join public.rooms r on r.id = a.room_id
      where a.room_id = p_room and a.user_id = p_user
        and a.game_no = r.game_no and a.position = r.position
        and r.phase in ('question', 'reveal', 'leaderboard')))
$$;

-- Marks the room changed and tells everyone in it.
create function private.publish(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare v_key uuid;
begin
  update public.rooms set version = version + 1, expires_at = now() + interval '2 hours'
    where id = p_room returning channel_key into v_key;
  perform realtime.send(private.snapshot(p_room), 'state', 'room:' || v_key, true);
end $$;

create function private.open_question(p_room uuid, p_position smallint) returns void
language sql set search_path = '' as $$
  -- The short lead lets every device receive the question before it opens.
  update public.rooms set phase = 'question', position = p_position,
    phase_started_at = clock_timestamp() + interval '700 milliseconds',
    phase_ends_at = clock_timestamp() + interval '700 milliseconds'
      + make_interval(secs => seconds_per_question)
  where id = p_room
$$;

-- Moves a room on if its phase is over. Safe to call at any time, any number of
-- times: the caller holds the room lock and only the server's clock is asked.
create function private.advance(p_room uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  r public.rooms;
  v_now timestamptz := clock_timestamp();
begin
  select * into r from public.rooms where id = p_room;

  if r.phase = 'question' then
    -- Answers sent in the last instant get 300 ms to arrive.
    if v_now < r.phase_ends_at + interval '300 milliseconds' and exists (
      select 1 from public.room_players p
      where p.room_id = r.id and p.status = 'active' and p.connected
        and not exists (select 1 from public.room_answers a
          where a.room_id = r.id and a.game_no = r.game_no
            and a.position = r.position and a.user_id = p.user_id))
    then return false; end if;
    -- Nobody connected and time left: let the clock run.
    if v_now < r.phase_ends_at + interval '300 milliseconds' and not exists (
      select 1 from public.room_players p
      where p.room_id = r.id and p.status = 'active' and p.connected)
    then return false; end if;

    update public.room_players p
      set score = p.score + a.points, correct_count = p.correct_count + a.is_correct::int
      from public.room_answers a
      where p.room_id = r.id and a.room_id = r.id and a.user_id = p.user_id
        and a.game_no = r.game_no and a.position = r.position;
    update public.rooms set phase = 'reveal', phase_started_at = v_now,
      phase_ends_at = v_now + interval '7 seconds' where id = r.id;
    return true;
  end if;

  if r.phase_ends_at is null or v_now < r.phase_ends_at then return false; end if;

  if r.phase = 'countdown' then
    perform private.open_question(r.id, 1::smallint);
  elsif r.phase = 'reveal' and r.position >= r.question_count then
    update public.rooms set phase = 'finished', phase_started_at = v_now, phase_ends_at = null
      where id = r.id;
    update public.room_players set is_ready = false where room_id = r.id;
  elsif r.phase = 'reveal' then
    update public.rooms set phase = 'leaderboard', phase_started_at = v_now,
      phase_ends_at = v_now + interval '5 seconds' where id = r.id;
  elsif r.phase = 'leaderboard' then
    perform private.open_question(r.id, (r.position + 1)::smallint);
  else
    return false;
  end if;
  return true;
end $$;

-- Hands the room to the longest-standing connected player.
create function private.pass_host(p_room uuid) returns void
language sql set search_path = '' as $$
  update public.rooms r set host_id = coalesce((
    select p.user_id from public.room_players p
    where p.room_id = r.id and p.status = 'active' and p.connected and p.user_id <> r.host_id
    order by p.joined_at, p.user_id limit 1), r.host_id)
  where r.id = p_room
$$;

-- Notices players who went quiet. Browsers check in every four seconds.
create function private.sweep(p_room uuid) returns boolean
language plpgsql set search_path = '' as $$
declare v_changed boolean;
begin
  update public.room_players set connected = false
    where room_id = p_room and connected and last_seen_at < clock_timestamp() - interval '12 seconds';
  v_changed := found;
  if exists (
    select 1 from public.rooms r join public.room_players h
      on h.room_id = r.id and h.user_id = r.host_id
    where r.id = p_room and not h.connected
      and h.last_seen_at < clock_timestamp() - interval '30 seconds'
      and exists (select 1 from public.room_players p where p.room_id = r.id
        and p.status = 'active' and p.connected and p.user_id <> r.host_id))
  then
    perform private.pass_host(p_room);
    v_changed := true;
  end if;
  return v_changed;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Realtime: members may listen to their room. Nobody may send, so a browser
--    cannot forge a game message.
-- ---------------------------------------------------------------------------

create function private.can_listen(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.rooms r join public.room_players p on p.room_id = r.id
    where 'room:' || r.channel_key = p_topic
      and p.user_id = (select auth.uid()) and p.status = 'active')
$$;

create policy "Room members can listen to their room"
  on realtime.messages for select to authenticated
  using (extension = 'broadcast' and (select private.can_listen((select realtime.topic()))));

-- ---------------------------------------------------------------------------
-- 5. The API: everything a browser can do
-- ---------------------------------------------------------------------------

create function public.create_room(p_name text, p_avatar integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_name text := private.clean_name(p_name);
  v_room uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 0));
  if (select count(*) from public.rooms
      where created_by = v_user and created_at > now() - interval '1 hour') >= 10
  then perform private.fail('TOO_MANY_ROOMS'); end if;

  insert into public.rooms (code, host_id, created_by, categories)
    values (private.new_code(), v_user, v_user, array['Men vs Women', 'Relationships', 'Dating',
      'Everyday Life', 'Social Stereotypes', 'Absolutely Ridiculous'])
    returning id into v_room;
  insert into public.room_players (room_id, user_id, name, avatar, is_ready)
    values (v_room, v_user, v_name, abs(coalesce(p_avatar, 0) % 10), true);
  return private.reply(v_room, v_user);
end $$;

create function public.join_room(p_code text, p_name text, p_avatar integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_name text := private.clean_name(p_name);
  v_try text := v_name;
  v_n integer := 1;
  r public.rooms;
  v_status text;
begin
  select * into r from public.rooms
    where code = upper(btrim(p_code)) and expires_at > now() for update;
  if not found then perform private.fail('ROOM_NOT_FOUND'); end if;

  select status into v_status from public.room_players where room_id = r.id and user_id = v_user;
  if v_status = 'removed' then perform private.fail('REMOVED'); end if;

  if v_status is null then
    if r.phase not in ('lobby', 'finished') then perform private.fail('GAME_IN_PROGRESS'); end if;
    if (select count(*) from public.room_players
        where room_id = r.id and status = 'active') >= 10
    then perform private.fail('ROOM_FULL'); end if;
    while exists (select 1 from public.room_players
      where room_id = r.id and status <> 'removed' and lower(name) = lower(v_try)) loop
      v_n := v_n + 1;
      v_try := v_name || ' ' || v_n;
    end loop;
    insert into public.room_players (room_id, user_id, name, avatar)
      values (r.id, v_user, v_try, abs(coalesce(p_avatar, 0) % 10));
  else
    if v_status = 'left' and (select count(*) from public.room_players
        where room_id = r.id and status = 'active') >= 10
    then perform private.fail('ROOM_FULL'); end if;
    update public.room_players
      set status = 'active', connected = true, last_seen_at = clock_timestamp()
      where room_id = r.id and user_id = v_user;
  end if;
  perform private.publish(r.id);
  return private.reply(r.id, v_user);
end $$;

-- The heartbeat. Records that the caller is here, moves the room on if its
-- time is up, and returns the current state.
create function public.sync_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_changed boolean;
begin
  perform private.lock_room_as_player(p_room, v_user);
  select not connected into v_changed from public.room_players
    where room_id = p_room and user_id = v_user;
  update public.room_players set connected = true, last_seen_at = clock_timestamp()
    where room_id = p_room and user_id = v_user;
  v_changed := private.sweep(p_room) or v_changed;
  v_changed := private.advance(p_room) or v_changed;
  if v_changed then perform private.publish(p_room); end if;
  return private.reply(p_room, v_user);
end $$;

create function public.set_ready(p_room uuid, p_ready boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
begin
  if r.phase not in ('lobby', 'finished') then perform private.fail('GAME_IN_PROGRESS'); end if;
  update public.room_players set is_ready = coalesce(p_ready, false)
    where room_id = p_room and user_id = v_user;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

create function public.update_settings(
  p_room uuid, p_question_count integer, p_seconds integer, p_categories text[], p_speed_bonus boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_host(p_room, v_user);
  v_categories text[];
begin
  if r.phase <> 'lobby' then perform private.fail('GAME_IN_PROGRESS'); end if;
  select array_agg(distinct c) into v_categories from unnest(p_categories) c
    where c in (select category from public.questions where active);
  if v_categories is null or p_question_count is null or p_question_count not in (10, 15)
    or p_seconds is null or p_seconds not in (15, 20, 30) or p_speed_bonus is null
  then perform private.fail('BAD_SETTINGS'); end if;
  update public.rooms set question_count = p_question_count, seconds_per_question = p_seconds,
    categories = v_categories, speed_bonus = p_speed_bonus where id = p_room;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

create function public.start_game(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_host(p_room, v_user);
  v_game integer := r.game_no + 1;
begin
  if r.phase <> 'lobby' then perform private.fail('GAME_IN_PROGRESS'); end if;
  if (select count(*) from public.room_players
      where room_id = p_room and status = 'active' and connected) < 2
  then perform private.fail('NEED_TWO_PLAYERS'); end if;
  if exists (select 1 from public.room_players
      where room_id = p_room and status = 'active' and connected
        and not is_ready and user_id <> v_user)
  then perform private.fail('NOT_ALL_READY'); end if;

  -- Players who left an earlier game do not haunt this one.
  delete from public.room_players where room_id = p_room and status = 'left';

  -- An even spread of difficulties, easiest first, preferring questions this
  -- room has not seen in earlier games.
  with ranked as (
    select q.id, q.difficulty, random() as shuffle,
      row_number() over (partition by q.difficulty order by
        (select count(*) from public.room_questions u
          where u.room_id = p_room and u.question_id = q.id), random()) as pick
    from public.questions q where q.active and q.category = any (r.categories)
  ), chosen as (
    select id, difficulty, shuffle from ranked
    order by pick, difficulty limit r.question_count
  )
  insert into public.room_questions (room_id, game_no, position, question_id, option_order)
  select p_room, v_game, row_number() over (order by c.difficulty, c.shuffle), c.id,
    -- c.id ties the shuffle to the row, so each question gets its own.
    (select array_agg(s::smallint order by random(), c.id) from generate_series(0, 3) s)
  from chosen c;

  if (select count(*) from public.room_questions
      where room_id = p_room and game_no = v_game) < r.question_count
  then perform private.fail('NOT_ENOUGH_QUESTIONS'); end if;

  update public.room_players set score = 0, correct_count = 0 where room_id = p_room;
  update public.rooms set phase = 'countdown', game_no = v_game, position = 0,
    phase_started_at = clock_timestamp(), phase_ends_at = clock_timestamp() + interval '4 seconds'
    where id = p_room;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

create function public.submit_answer(p_room uuid, p_position integer, p_choice integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  -- now() is when the request arrived, before any wait for the room lock.
  v_arrived constant timestamptz := now();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
  v_limit_ms integer := r.seconds_per_question * 1000;
  v_elapsed integer;
  v_correct boolean;
  v_points integer := 0;
begin
  if p_choice is null or p_choice not between 0 and 3 then perform private.fail('BAD_ANSWER'); end if;
  if r.phase <> 'question' or r.position is distinct from p_position
    or v_arrived > r.phase_ends_at + interval '300 milliseconds'
  then perform private.fail('TOO_LATE'); end if;
  if v_arrived < r.phase_started_at - interval '250 milliseconds'
  then perform private.fail('TOO_EARLY'); end if;

  v_elapsed := least(v_limit_ms, greatest(0,
    (extract(epoch from v_arrived - r.phase_started_at) * 1000)::integer));
  select rq.option_order[p_choice + 1] = q.correct_answer_index into v_correct
    from public.room_questions rq join public.questions q on q.id = rq.question_id
    where rq.room_id = p_room and rq.game_no = r.game_no and rq.position = r.position;
  if v_correct then
    v_points := 100 + case when r.speed_bonus
      then round(50.0 * (v_limit_ms - v_elapsed) / v_limit_ms)::integer else 0 end;
  end if;

  insert into public.room_answers
      (room_id, game_no, position, user_id, choice, elapsed_ms, is_correct, points)
    values (p_room, r.game_no, r.position, v_user, p_choice, v_elapsed, v_correct, v_points)
    on conflict do nothing;
  if not found then perform private.fail('ALREADY_ANSWERED'); end if;

  update public.room_players set connected = true, last_seen_at = clock_timestamp()
    where room_id = p_room and user_id = v_user;
  perform private.advance(p_room);
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

create function public.leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
begin
  if r.phase = 'lobby' then
    delete from public.room_players where room_id = p_room and user_id = v_user;
  else
    update public.room_players set status = 'left', connected = false, is_ready = false
      where room_id = p_room and user_id = v_user;
  end if;
  if not exists (select 1 from public.room_players where room_id = p_room and status = 'active') then
    delete from public.rooms where id = p_room;
    return;
  end if;
  if r.host_id = v_user then
    perform private.pass_host(p_room);
    -- Everyone else is offline: still never leave the room with an absent host.
    update public.rooms set host_id = (select user_id from public.room_players
        where room_id = p_room and status = 'active' order by connected desc, joined_at limit 1)
      where id = p_room and host_id = v_user;
  end if;
  perform private.advance(p_room);
  perform private.publish(p_room);
end $$;

create function public.remove_player(p_room uuid, p_player uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_host(p_room, v_user);
begin
  if r.phase not in ('lobby', 'finished') then perform private.fail('GAME_IN_PROGRESS'); end if;
  if p_player = v_user then perform private.fail('BAD_PLAYER'); end if;
  update public.room_players set status = 'removed', connected = false, is_ready = false
    where room_id = p_room and user_id = p_player and status <> 'removed';
  if not found then perform private.fail('BAD_PLAYER'); end if;
  -- Announce it on the old channel, then move the room to one that the removed
  -- player is not allowed to join.
  perform private.publish(p_room);
  update public.rooms set channel_key = gen_random_uuid() where id = p_room;
  perform realtime.send(jsonb_build_object('moved', true), 'moved', 'room:' || r.channel_key, true);
  return private.reply(p_room, v_user);
end $$;

create function public.rematch(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_host(p_room, v_user);
begin
  if r.phase <> 'finished' then perform private.fail('GAME_IN_PROGRESS'); end if;
  -- is_ready survives: players say "I'm in" on the results screen.
  delete from public.room_players where room_id = p_room and status = 'left';
  update public.room_players set score = 0, correct_count = 0,
    is_ready = is_ready or user_id = v_user where room_id = p_room;
  update public.rooms set phase = 'lobby', position = 0,
    phase_started_at = null, phase_ends_at = null where id = p_room;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Grants. Supabase lets everyone run new functions by default, so take that
--    away and give back only the API, and only to signed-in guests.
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.can_listen(text) to authenticated;

do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.create_room(text,integer)', 'public.join_room(text,text,integer)',
    'public.sync_room(uuid)', 'public.set_ready(uuid,boolean)',
    'public.update_settings(uuid,integer,integer,text[],boolean)', 'public.start_game(uuid)',
    'public.submit_answer(uuid,integer,integer)', 'public.leave_room(uuid)',
    'public.remove_player(uuid,uuid)', 'public.rematch(uuid)']::regprocedure[]
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Scheduled jobs: a safety net for rooms where every browser went quiet,
--    and the cleanup of expired rooms.
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;

create function private.tick_rooms() returns void
language plpgsql set search_path = '' as $$
declare v_room uuid;
begin
  for v_room in
    select id from public.rooms
    where phase_ends_at < clock_timestamp() - interval '2 seconds' and expires_at > now()
    order by phase_ends_at limit 200 for update skip locked
  loop
    perform private.sweep(v_room);
    if private.advance(v_room) then perform private.publish(v_room); end if;
  end loop;
end $$;

create function private.delete_expired_rooms() returns void
language sql set search_path = '' as $$
  delete from public.rooms where expires_at < now()
$$;

revoke execute on function private.tick_rooms(), private.delete_expired_rooms()
  from public, anon, authenticated;

select cron.schedule('wrongionaire-tick', '5 seconds', 'select private.tick_rooms()');
select cron.schedule('wrongionaire-cleanup', '*/15 * * * *', 'select private.delete_expired_rooms()');
select cron.schedule('wrongionaire-cron-log', '7 * * * *',
  $$delete from cron.job_run_details d using cron.job j
    where d.jobid = j.jobid and j.jobname like 'wrongionaire-%' and d.end_time < now() - interval '1 day'$$);
