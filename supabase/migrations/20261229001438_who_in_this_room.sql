-- "Who in this room?": a second way to play a party. The answers are the players
-- themselves, everyone votes in secret, and the most-voted name is the right one.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

alter table public.rooms add column mode text not null default 'quiz'
  check (mode in ('quiz', 'room'));

-- These questions live beside the quiz ones, without answers of their own.
-- In the explanation, {name} stands for whoever got the most votes.
alter table public.questions
  drop constraint questions_category_check,
  add constraint questions_category_check check (category in (
    'Men vs Women', 'Relationships', 'Dating', 'Everyday Life',
    'Social Stereotypes', 'Absolutely Ridiculous', 'Who in This Room?')),
  alter column answers drop not null,
  alter column correct_answer_index drop not null,
  add constraint questions_answers_by_category check (
    case when category = 'Who in This Room?'
      then answers is null and correct_answer_index is null
      else answers is not null and correct_answer_index is not null end);

-- A dealt question is either a quiz question with an answer order, or a vote
-- between players. A vote on a player's own question has no question_id.
alter table public.room_questions
  add column prompt text,
  add column candidates uuid[] check (cardinality(candidates) between 3 and 4),
  alter column question_id drop not null,
  alter column option_order drop not null,
  add constraint room_questions_kind check (
    case when candidates is null
      then question_id is not null and option_order is not null and prompt is null
      else option_order is null and (question_id is null) <> (prompt is null) end);

-- Questions the players wrote for this room and have not been asked yet.
create table public.room_prompts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  user_id uuid not null,
  question text not null check (char_length(question) between 1 and 140),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (room_id, user_id) references public.room_players on delete cascade
);
create index room_prompts_player_idx on public.room_prompts (room_id, user_id);
alter table public.room_prompts enable row level security;
revoke all on public.room_prompts from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Dealing, counting and showing a vote
-- ---------------------------------------------------------------------------

-- The players' own questions come first, then the bank, unseen ones before the
-- rest. Up to four names each, and every player is named about equally often.
create function private.deal_votes(r public.rooms, p_game integer) returns void
language plpgsql set search_path = '' as $$
declare
  v_question record;
  v_position smallint := 0;
begin
  for v_question in
    with own as (
      select null::text as id, w.id as own_id, w.question, 0::bigint as players,
        null::timestamptz as last_seen
      from public.room_prompts w where w.room_id = r.id
    ), bank as (
      select q.id, null::uuid, null::text, count(p.user_id),
        max(s.seen_at) filter (where p.user_id is not null)
      from public.questions q
      left join public.player_seen s on s.question_id = q.id
      left join public.room_players p on p.user_id = s.user_id and p.room_id = r.id
        and p.status = 'active' and p.connected
      where q.active and q.category = 'Who in This Room?'
      group by q.id
    ), chosen as (
      select * from (select * from own union all select * from bank) every
      order by own_id is null, players, last_seen nulls first, random()
      limit r.question_count
    )
    select * from chosen order by random()
  loop
    v_position := v_position + 1;
    insert into public.room_questions (room_id, game_no, position, question_id, prompt, candidates)
    select r.id, p_game, v_position, v_question.id, v_question.question,
      array_agg(c.user_id order by random())
    from (
      select p.user_id from public.room_players p
      where p.room_id = r.id and p.status = 'active' and p.connected
      order by (select count(*) from public.room_questions u
        where u.room_id = r.id and u.game_no = p_game and p.user_id = any (u.candidates)), random()
      limit 4
    ) c;
    delete from public.room_prompts where id = v_question.own_id;
  end loop;
end $$;

-- The most-voted name wins, and names that tie for the most all win. One vote
-- is not a majority: if nobody agrees with anybody, nobody scores.
create function private.count_votes(r public.rooms) returns void
language sql set search_path = '' as $$
  with tally as (
    select a.choice, count(*) as votes from public.room_answers a
    where a.room_id = r.id and a.game_no = r.game_no and a.position = r.position
    group by a.choice
  )
  update public.room_answers a set is_correct = true,
    points = 100 + case when r.speed_bonus then round(50.0
      * (r.seconds_per_question * 1000 - a.elapsed_ms) / (r.seconds_per_question * 1000))::integer
      else 0 end
  where a.room_id = r.id and a.game_no = r.game_no and a.position = r.position
    and a.choice in (select t.choice from tally t
      where t.votes >= 2 and t.votes = (select max(votes) from tally))
$$;

-- The current vote as the room may see it. Counts appear only at the reveal.
create function private.vote_question(r public.rooms, p_revealed boolean) returns jsonb
language sql stable set search_path = '' as $$
  with slots as (
    select c.n::integer - 1 as slot, c.user_id, p.name,
      count(a.user_id) as votes, coalesce(bool_or(a.is_correct), false) as won
    from public.room_questions rq
    cross join unnest(rq.candidates) with ordinality c(user_id, n)
    left join public.room_players p on p.room_id = r.id and p.user_id = c.user_id
    left join public.room_answers a on a.room_id = r.id and a.game_no = r.game_no
      and a.position = r.position and a.choice = c.n - 1
    where rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position
    group by c.n, c.user_id, p.name
  )
  select jsonb_build_object(
      'text', coalesce(rq.prompt, q.question),
      'category', 'Who in This Room?',
      'own', rq.prompt is not null,
      'options', (select jsonb_agg(coalesce(name, '?') order by slot) from slots),
      'candidates', (select jsonb_agg(user_id order by slot) from slots))
    || case when p_revealed then jsonb_build_object(
      'votes', (select jsonb_agg(votes order by slot) from slots),
      'winners', (select coalesce(jsonb_agg(slot order by slot) filter (where won), '[]'::jsonb) from slots),
      -- The punchline is about one person, so it needs exactly one winner.
      'explanation', (select replace(q.explanation, '{name}', min(name)) from slots
        where won having count(*) = 1)) else '{}'::jsonb end
  from public.room_questions rq left join public.questions q on q.id = rq.question_id
  where rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position
$$;

-- As before, except that a player's own question has no id to remember.
create or replace function private.remember_question() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.player_seen (user_id, question_id)
  select p.user_id, q.question_id
  from public.room_players p join public.room_questions q
    on q.room_id = p.room_id and q.game_no = new.game_no and q.position = new.position
  where p.room_id = new.id and p.status = 'active' and p.connected and q.question_id is not null
  on conflict (user_id, question_id) do update set seen_at = excluded.seen_at;
  return null;
end $$;

-- Questions leave the room together with the player who wrote them.
create function private.drop_questions() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.room_prompts where room_id = new.room_id and user_id = new.user_id;
  return null;
end $$;
create trigger drop_questions after update of status on public.room_players
  for each row when (new.status <> 'active' and old.status = 'active')
  execute function private.drop_questions();

-- ---------------------------------------------------------------------------
-- 3. The existing functions, now aware of the mode
-- ---------------------------------------------------------------------------

create or replace function private.snapshot(p_room uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r public.rooms;
  v_question jsonb;
  v_players jsonb;
  v_revealed boolean;
  v_vote boolean;
begin
  select * into r from public.rooms where id = p_room;
  v_revealed := r.phase in ('reveal', 'leaderboard');
  v_vote := r.mode = 'room';

  if r.phase in ('question', 'reveal', 'leaderboard') and v_vote then
    v_question := private.vote_question(r, v_revealed);
  elsif r.phase in ('question', 'reveal', 'leaderboard') then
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
      -- Votes are counted in public but never attributed.
      'choice', case when not v_vote then a.choice end, 'points', coalesce(a.points, 0),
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
    'ownQuestions', (select count(*) from public.room_prompts w where w.room_id = r.id),
    'settings', jsonb_build_object(
      'mode', r.mode,
      'questionCount', r.question_count, 'seconds', r.seconds_per_question,
      'categories', to_jsonb(r.categories), 'speedBonus', r.speed_bonus),
    'question', v_question, 'players', v_players);
end $$;

create or replace function private.reply(p_room uuid, p_user uuid) returns jsonb
language sql volatile set search_path = '' as $$
  select private.snapshot(p_room) || jsonb_build_object(
    'serverNow', (extract(epoch from clock_timestamp()) * 1000)::bigint,
    'myQuestions', (
      select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'text', w.question)
        order by w.created_at, w.id), '[]'::jsonb)
      from public.room_prompts w where w.room_id = p_room and w.user_id = p_user),
    'myChoice', (
      select a.choice from public.room_answers a join public.rooms r on r.id = a.room_id
      where a.room_id = p_room and a.user_id = p_user
        and a.game_no = r.game_no and a.position = r.position
        and r.phase in ('question', 'reveal', 'leaderboard')))
$$;

create or replace function private.advance(p_room uuid) returns boolean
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

    if r.mode = 'room' then perform private.count_votes(r); end if;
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

create or replace function public.start_game(p_room uuid) returns jsonb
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
  if r.mode = 'room' and (select count(*) from public.room_players
      where room_id = p_room and status = 'active' and connected) < 3
  then perform private.fail('NEED_THREE_PLAYERS'); end if;
  if exists (select 1 from public.room_players
      where room_id = p_room and status = 'active' and connected
        and not is_ready and user_id <> v_user)
  then perform private.fail('NOT_ALL_READY'); end if;

  -- Players who left an earlier game do not haunt this one.
  delete from public.room_players where room_id = p_room and status = 'left';

  if r.mode = 'room' then
    perform private.deal_votes(r, v_game);
  else
    -- An even spread of difficulties, easiest first. Questions that the fewest
    -- players here have seen go first, then those seen longest ago.
    with seen as (
      select s.question_id, count(*) as players, max(s.seen_at) as last_seen
      from public.player_seen s join public.room_players p on p.user_id = s.user_id
      where p.room_id = p_room and p.status = 'active' and p.connected
      group by s.question_id
    ), ranked as (
      select q.id, q.difficulty, random() as shuffle,
        row_number() over (partition by q.difficulty order by
          coalesce(s.players, 0), s.last_seen nulls first, random()) as pick
      from public.questions q left join seen s on s.question_id = q.id
      where q.active and q.category = any (r.categories)
    ), chosen as (
      select id, difficulty, shuffle from ranked
      order by pick, difficulty limit r.question_count
    )
    insert into public.room_questions (room_id, game_no, position, question_id, option_order)
    select p_room, v_game, row_number() over (order by c.difficulty, c.shuffle), c.id,
      -- c.id ties the shuffle to the row, so each question gets its own.
      (select array_agg(s::smallint order by random(), c.id) from generate_series(0, 3) s)
    from chosen c;
  end if;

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

create or replace function public.submit_answer(p_room uuid, p_position integer, p_choice integer) returns jsonb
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
  if r.mode = 'room' then
    if not exists (select 1 from public.room_questions rq
      where rq.room_id = p_room and rq.game_no = r.game_no and rq.position = r.position
        and p_choice < cardinality(rq.candidates))
    then perform private.fail('BAD_ANSWER'); end if;
    v_correct := false; -- nobody is right until every vote is in
  else
    select rq.option_order[p_choice + 1] = q.correct_answer_index into v_correct
      from public.room_questions rq join public.questions q on q.id = rq.question_id
      where rq.room_id = p_room and rq.game_no = r.game_no and rq.position = r.position;
  end if;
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

-- p_mode is optional, so a browser with the previous version still works.
drop function public.update_settings(uuid, integer, integer, text[], boolean);
create function public.update_settings(
  p_room uuid, p_question_count integer, p_seconds integer, p_categories text[], p_speed_bonus boolean,
  p_mode text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_host(p_room, v_user);
  v_categories text[];
begin
  if r.phase <> 'lobby' then perform private.fail('GAME_IN_PROGRESS'); end if;
  select array_agg(distinct c) into v_categories from unnest(p_categories) c
    where c in (select category from public.questions where active and category <> 'Who in This Room?');
  if v_categories is null or p_question_count is null or p_question_count not in (10, 15)
    or p_seconds is null or p_seconds not in (15, 20, 30) or p_speed_bonus is null
    or p_mode not in ('quiz', 'room')
  then perform private.fail('BAD_SETTINGS'); end if;
  update public.rooms set question_count = p_question_count, seconds_per_question = p_seconds,
    categories = v_categories, speed_bonus = p_speed_bonus,
    mode = coalesce(p_mode, mode) where id = p_room;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

-- ---------------------------------------------------------------------------
-- 4. Players' own questions
-- ---------------------------------------------------------------------------

create function public.add_question(p_room uuid, p_question text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
  v_question text;
begin
  if r.phase <> 'lobby' then perform private.fail('GAME_IN_PROGRESS'); end if;
  -- Drop control, zero-width and direction-changing characters.
  v_question := btrim(regexp_replace(regexp_replace(coalesce(p_question, ''),
    '[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', ' ', 'g'), '\s+', ' ', 'g'));
  if char_length(v_question) not between 1 and 140 then perform private.fail('BAD_QUESTION'); end if;
  if (select count(*) from public.room_prompts where room_id = p_room and user_id = v_user) >= 5
  then perform private.fail('TOO_MANY_QUESTIONS'); end if;
  insert into public.room_prompts (room_id, user_id, question) values (p_room, v_user, v_question);
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

create function public.remove_question(p_room uuid, p_question uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
begin
  if r.phase <> 'lobby' then perform private.fail('GAME_IN_PROGRESS'); end if;
  delete from public.room_prompts where id = p_question and room_id = p_room and user_id = v_user;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------

revoke execute on function private.drop_questions(), private.deal_votes(public.rooms, integer),
  private.count_votes(public.rooms), private.vote_question(public.rooms, boolean)
  from public, anon, authenticated;
revoke execute on function public.update_settings(uuid, integer, integer, text[], boolean, text),
  public.add_question(uuid, text), public.remove_question(uuid, uuid) from public, anon;
grant execute on function public.update_settings(uuid, integer, integer, text[], boolean, text),
  public.add_question(uuid, text), public.remove_question(uuid, uuid) to authenticated;
