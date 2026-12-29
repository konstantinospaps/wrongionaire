-- "The Hot Seat": a question about one player. They write the truth, everyone else
-- writes a lie in their name, and then the room looks for the truth. 100 points for
-- finding it, 50 for every friend your lie fools, and 50 for the player in the seat
-- for everyone who misses. Phases: writing, guessing, unmasking, and on as usual.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

alter table public.rooms
  drop constraint rooms_mode_check,
  add constraint rooms_mode_check check (mode in ('quiz', 'room', 'seat')),
  drop constraint rooms_phase_check,
  add constraint rooms_phase_check check (phase in ('lobby', 'countdown', 'question', 'reveal',
    'trial', 'jury', 'verdict', 'writing', 'guessing', 'unmasking', 'leaderboard', 'finished')),
  add column rounds smallint;

-- A hot seat question has three spare lies, for rooms that need more to choose from.
alter table public.questions
  drop constraint questions_category_check,
  add constraint questions_category_check check (category in (
    'Men vs Women', 'Relationships', 'Dating', 'Everyday Life', 'Social Stereotypes', 'Around the World',
    'Absolutely Ridiculous', 'Who in This Room?', 'Who in This Room? 18+', 'The Hot Seat')),
  drop constraint questions_answers_check,
  drop constraint questions_answers_by_category,
  add constraint questions_answers_by_category check (
    case when category like 'Who in This Room?%' then answers is null and correct_answer_index is null
      when category = 'The Hot Seat' then answers is not null and cardinality(answers) = 3 and correct_answer_index is null
      else answers is not null and cardinality(answers) = 4 and correct_answer_index is not null end);

alter table public.room_players add column fooled smallint not null default 0;

alter table public.room_questions
  add column seat uuid,
  drop constraint room_questions_kind,
  add constraint room_questions_kind check (
    case when seat is not null
        then question_id is not null and option_order is null and prompt is null and candidates is null
      when candidates is null
        then question_id is not null and option_order is not null and prompt is null
      else option_order is null and (question_id is null) <> (prompt is null) end);

-- Up to ten players write a line each. The other modes check their own choices.
alter table public.room_answers
  drop constraint room_answers_choice_check,
  add constraint room_answers_choice_check check (choice between 0 and 9);

-- What was written for a question. The seat's own line is the truth. A line
-- without a player is one of the game's spare lies.
create table public.room_lines (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  game_no integer not null,
  position smallint not null,
  user_id uuid,
  text text not null check (char_length(text) between 1 and 80),
  -- The option it became. Lines that say the same share one.
  slot smallint,
  points smallint not null default 0,
  fooled smallint not null default 0,
  unique (room_id, game_no, position, user_id),
  foreign key (room_id, game_no, position) references public.room_questions on delete cascade,
  foreign key (room_id, user_id) references public.room_players on delete cascade
);
create index room_lines_player_idx on public.room_lines (room_id, user_id);
alter table public.room_lines enable row level security;
revoke all on public.room_lines from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The game
-- ---------------------------------------------------------------------------

-- Everyone gets the seat once, or twice in a room of five or fewer.
create function private.deal_seats(r public.rooms, p_game integer) returns void
language sql set search_path = '' as $$
  with here as (
    select p.user_id, row_number() over (order by random()) as turn, count(*) over () as players
    from public.room_players p where p.room_id = r.id and p.status = 'active' and p.connected
  ), seats as (
    -- The second lap keeps the order, so nobody sits twice in a row.
    select h.user_id, row_number() over (order by lap, h.turn) as position
    from here h cross join generate_series(1, 2) lap where lap = 1 or h.players <= 5
  ), bank as (
    select q.id, row_number() over (order by count(p.user_id),
      max(s.seen_at) filter (where p.user_id is not null) nulls first, random()) as n
    from public.questions q
    left join public.player_seen s on s.question_id = q.id
    left join public.room_players p on p.user_id = s.user_id and p.room_id = r.id
      and p.status = 'active' and p.connected
    where q.active and q.category = 'The Hot Seat'
    group by q.id
  )
  insert into public.room_questions (room_id, game_no, position, question_id, seat)
  select r.id, p_game, s.position, b.id, s.user_id from seats s join bank b on b.n = s.position
$$;

create or replace function private.open_question(p_room uuid, p_position smallint) returns void
language plpgsql set search_path = '' as $$
declare v_seat boolean;
begin
  select mode = 'seat' into v_seat from public.rooms where id = p_room;
  -- If whoever should sit down has gone, somebody who has sat the least takes over.
  if v_seat then
    update public.room_questions rq set seat = (
      select p.user_id from public.room_players p
      where p.room_id = rq.room_id and p.status = 'active' and p.connected
      order by (select count(*) from public.room_questions u
        where u.room_id = rq.room_id and u.game_no = rq.game_no and u.seat = p.user_id), random() limit 1)
    from public.rooms r
    where r.id = p_room and rq.room_id = r.id and rq.game_no = r.game_no and rq.position = p_position
      and not exists (select 1 from public.room_players p
        where p.room_id = r.id and p.user_id = rq.seat and p.status = 'active' and p.connected)
      and exists (select 1 from public.room_players p
        where p.room_id = r.id and p.status = 'active' and p.connected);
  end if;
  -- The short lead lets every device receive the question before it opens.
  update public.rooms set phase = case when v_seat then 'writing' else 'question' end, position = p_position,
    phase_started_at = clock_timestamp() + interval '700 milliseconds',
    phase_ends_at = clock_timestamp() + interval '700 milliseconds'
      + make_interval(secs => case when v_seat then 60 else seconds_per_question end)
  where id = p_room;
end $$;

-- Two lines say the same if they differ only in case, spaces and punctuation.
create function private.line_key(p_text text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(lower(regexp_replace(p_text, '[^[:alnum:]]', '', 'g')), ''), p_text)
$$;

create function private.true_line(r public.rooms) returns uuid
language sql stable set search_path = '' as $$
  select l.id from public.room_lines l join public.room_questions rq using (room_id, game_no, position)
  where rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position and l.user_id = rq.seat
$$;

-- Who has to guess: everyone but the seat and those who wrote the truth by accident.
create function private.may_guess(r public.rooms, p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select not exists (
    select 1 from public.room_lines l join public.room_lines t on t.id = private.true_line(r)
    where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position
      and l.user_id = p_user and l.slot = t.slot)
$$;

create function private.seat_waits(r public.rooms) returns boolean
language sql stable set search_path = '' as $$
  select case when r.phase = 'writing' then private.true_line(r) is null or exists (
      select 1 from public.room_players p
      where p.room_id = r.id and p.status = 'active' and p.connected
        and not exists (select 1 from public.room_lines l
          where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position and l.user_id = p.user_id))
    else exists (
      select 1 from public.room_players p
      where p.room_id = r.id and p.status = 'active' and p.connected and private.may_guess(r, p.user_id)
        and not exists (select 1 from public.room_answers a
          where a.room_id = r.id and a.game_no = r.game_no and a.position = r.position and a.user_id = p.user_id)) end
$$;

-- Fills up to four options with spare lies, shuffles, and returns how many there are.
create function private.mix_lines(r public.rooms) returns integer
language plpgsql set search_path = '' as $$
declare v_count integer;
begin
  select count(distinct private.line_key(l.text)) into v_count from public.room_lines l
    where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position;
  insert into public.room_lines (room_id, game_no, position, text)
  select r.id, r.game_no, r.position, lie
  from public.room_questions rq join public.questions q on q.id = rq.question_id
  cross join unnest(q.answers) lie
  where rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position
    and not exists (select 1 from public.room_lines l
      where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position
        and private.line_key(l.text) = private.line_key(lie))
  order by random() limit greatest(0, 4 - v_count);

  with options as (
    select k, row_number() over (order by random()) - 1 as slot from (
      select distinct private.line_key(l.text) as k from public.room_lines l
      where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position) keys
  )
  update public.room_lines l set slot = o.slot from options o
    where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position
      and private.line_key(l.text) = o.k;
  select count(distinct l.slot) into v_count from public.room_lines l
    where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position;
  return v_count;
end $$;

-- Pays everyone and returns the number of options.
create function private.score_seat(r public.rooms) returns integer
language plpgsql set search_path = '' as $$
declare
  v_true uuid := private.true_line(r);
  v_slot smallint;
begin
  select l.slot into v_slot from public.room_lines l where l.id = v_true;
  update public.room_lines l set
    fooled = case when l.slot = v_slot then 0 else f.fans end,
    points = case when l.id = v_true then 50 * f.missed when l.slot = v_slot then 100 else 50 * f.fans end
  from (
    select w.id, (select count(*) from public.room_answers a where a.room_id = r.id and a.game_no = r.game_no
        and a.position = r.position and a.choice = w.slot) as fans,
      (select count(*) from public.room_answers a where a.room_id = r.id and a.game_no = r.game_no
        and a.position = r.position and a.choice <> v_slot) as missed
    from public.room_lines w
    where w.room_id = r.id and w.game_no = r.game_no and w.position = r.position and w.user_id is not null
  ) f where l.id = f.id;

  update public.room_players p set
    score = p.score + coalesce(a.points, 0) + coalesce(l.points, 0),
    correct_count = p.correct_count + (coalesce(a.is_correct, false) or (l.slot = v_slot and l.id <> v_true) is true)::int,
    fooled = p.fooled + coalesce(l.fooled, 0)
  from public.room_players me
  left join public.room_answers a on a.room_id = me.room_id and a.user_id = me.user_id
    and a.game_no = r.game_no and a.position = r.position
  left join public.room_lines l on l.room_id = me.room_id and l.user_id = me.user_id
    and l.game_no = r.game_no and l.position = r.position
  where me.room_id = r.id and p.room_id = me.room_id and p.user_id = me.user_id;
  return (select count(distinct l.slot) from public.room_lines l
    where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position);
end $$;

-- The current question as the room may see it. Who wrote what, and which one is
-- true, appear only at the unmasking.
create function private.seat_question(r public.rooms, p_revealed boolean) returns jsonb
language sql stable set search_path = '' as $$
  with lines as (
    select l.slot, l.user_id, l.text, l.id = private.true_line(r) as is_true from public.room_lines l
    where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position and l.slot is not null
  ), options as (
    select slot, (array_agg(text order by is_true desc, user_id nulls last))[1] as text,
      bool_or(is_true) as is_true,
      coalesce(jsonb_agg(user_id order by is_true desc, user_id) filter (where user_id is not null), '[]'::jsonb) as authors
    from lines group by slot
  )
  select jsonb_build_object(
      'text', replace(q.question, '{name}', coalesce(p.name, '?')),
      'category', 'The Hot Seat', 'seat', rq.seat,
      'options', (select coalesce(jsonb_agg(text order by slot), '[]'::jsonb) from options))
    || case when p_revealed then jsonb_build_object(
      'correct', (select slot from options where is_true),
      'authors', (select coalesce(jsonb_agg(authors order by slot), '[]'::jsonb) from options)) else '{}'::jsonb end
  from public.room_questions rq join public.questions q on q.id = rq.question_id
  left join public.room_players p on p.room_id = r.id and p.user_id = rq.seat
  where rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position
$$;

-- The three lies that fooled the most friends.
create function private.best_lies(r public.rooms) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('question', question, 'text', text, 'author', author, 'fooled', fooled)
    order by fooled desc, position), '[]'::jsonb)
  from (
    select replace(q.question, '{name}', coalesce(s.name, '?')) as question, l.text, p.name as author, l.fooled, l.position
    from public.room_lines l
    join public.room_questions rq using (room_id, game_no, position)
    join public.questions q on q.id = rq.question_id
    join public.room_players p on p.room_id = l.room_id and p.user_id = l.user_id
    left join public.room_players s on s.room_id = l.room_id and s.user_id = rq.seat
    where l.room_id = r.id and l.game_no = r.game_no and l.fooled > 0
    order by l.fooled desc, l.position limit 3) best
$$;

-- What a player did in this game, for the titles on the ending screen. How anyone
-- voted or judged stays secret: only what happened to them, and what all could see.
create function private.player_stats(r public.rooms, p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'answered', (select count(*) from public.room_answers a
      where a.room_id = r.id and a.game_no = r.game_no and a.user_id = p_user),
    'averageMs', (select round(avg(a.elapsed_ms)) from public.room_answers a
      where a.room_id = r.id and a.game_no = r.game_no and a.user_id = p_user),
    'votesAgainst', (select count(*) from public.room_answers a join public.room_questions rq using (room_id, game_no, position)
      where a.room_id = r.id and a.game_no = r.game_no and rq.candidates[a.choice + 1] = p_user),
    'objections', (select coalesce(sum(j.objections), 0) from public.room_jurors j
      where j.room_id = r.id and j.game_no = r.game_no and j.user_id = p_user),
    -- In the hot seat: friends who missed this player's truth, and lies this player fell for.
    'kept', (select coalesce(sum(l.points) / 50, 0) from public.room_lines l join public.room_questions rq using (room_id, game_no, position)
      where l.room_id = r.id and l.game_no = r.game_no and l.user_id = p_user and rq.seat = p_user),
    'fellFor', (select count(*) from public.room_answers a join public.room_questions rq using (room_id, game_no, position)
      where a.room_id = r.id and a.game_no = r.game_no and a.user_id = p_user and rq.seat is not null and not a.is_correct))
$$;

-- What the caller wrote, which option it became, and whether it was the truth
-- by accident, so that they need not guess.
create function private.my_line(p_room uuid, p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('text', l.text, 'slot', l.slot, 'free', not private.may_guess(r, p_user))
  from public.rooms r join public.room_lines l
    on l.room_id = r.id and l.game_no = r.game_no and l.position = r.position and l.user_id = p_user
  where r.id = p_room and r.phase in ('writing', 'guessing', 'unmasking', 'leaderboard')
$$;

-- ---------------------------------------------------------------------------
-- 3. The existing functions, now aware of the seat
-- ---------------------------------------------------------------------------

create or replace function private.after_question(r public.rooms) returns void
language plpgsql set search_path = '' as $$
begin
  if r.position >= coalesce(r.rounds, r.question_count) then
    update public.rooms set phase = 'finished', phase_started_at = clock_timestamp(),
      phase_ends_at = null where id = r.id;
    update public.room_players set is_ready = false where room_id = r.id;
  else
    update public.rooms set phase = 'leaderboard', phase_started_at = clock_timestamp(),
      phase_ends_at = clock_timestamp() + interval '5 seconds' where id = r.id;
  end if;
end $$;

create or replace function private.advance(p_room uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  r public.rooms;
  v_now timestamptz := clock_timestamp();
  v_accused uuid;
  v_guilty integer;
  v_forgiven integer;
  v_open boolean;
  v_options integer;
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

  if r.phase in ('writing', 'guessing') then
    v_open := v_now < r.phase_ends_at + interval '300 milliseconds';
    if not exists (select 1 from public.room_questions rq join public.room_players p
        on p.room_id = rq.room_id and p.user_id = rq.seat and p.status = 'active'
      where rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position)
    then -- they got up and left
      delete from public.room_lines l
        where l.room_id = r.id and l.game_no = r.game_no and l.position = r.position;
      delete from public.room_answers a
        where a.room_id = r.id and a.game_no = r.game_no and a.position = r.position;
      perform private.after_question(r);
      return true;
    end if;
    -- Wait for everyone who is here and still owes something, until the time is up.
    if v_open and (private.seat_waits(r) or not exists (select 1 from public.room_players p
      where p.room_id = r.id and p.status = 'active' and p.connected))
    then return false; end if;

    if r.phase = 'writing' and private.true_line(r) is null then -- no answer, no game
      update public.rooms set phase = 'unmasking', phase_started_at = v_now,
        phase_ends_at = v_now + interval '6 seconds' where id = r.id;
    elsif r.phase = 'writing' then
      v_options := private.mix_lines(r);
      update public.rooms set phase = 'guessing', phase_started_at = v_now,
        phase_ends_at = v_now + make_interval(secs => 15 + 4 * v_options) where id = r.id;
    else
      v_options := private.score_seat(r);
      -- The browsers uncover one line every 1.6 seconds, the true one last.
      update public.rooms set phase = 'unmasking', phase_started_at = v_now,
        phase_ends_at = v_now + make_interval(secs => 6 + 1.6 * v_options) where id = r.id;
    end if;
    return true;
  end if;

  if r.phase in ('trial', 'jury') then
    select c.user_id into v_accused
      from public.room_trials c join public.room_players p
        on p.room_id = c.room_id and p.user_id = c.user_id and p.status = 'active'
      where c.room_id = r.id and c.game_no = r.game_no and c.position = r.position;
    if v_accused is null then -- they walked out of their own trial
      delete from public.room_trials
        where room_id = r.id and game_no = r.game_no and position = r.position;
      perform private.after_question(r);
      return true;
    end if;
  end if;

  if r.phase = 'jury' then
    -- Wait for everyone who is here and has not judged yet, until the time is up.
    if v_now < r.phase_ends_at and (exists (
        select 1 from public.room_players p
        where p.room_id = r.id and p.status = 'active' and p.connected and p.user_id <> v_accused
          and not exists (select 1 from public.room_jurors j
            where j.room_id = r.id and j.game_no = r.game_no and j.position = r.position
              and j.user_id = p.user_id and j.guilty is not null))
      or not exists (select 1 from public.room_players p
        where p.room_id = r.id and p.status = 'active' and p.connected and p.user_id <> v_accused))
    then return false; end if;
    select count(*) filter (where guilty), count(*) filter (where not guilty)
      into v_guilty, v_forgiven from public.room_jurors
      where room_id = r.id and game_no = r.game_no and position = r.position;
    -- A tie goes to the accused.
    perform private.close_trial(r, case when v_guilty > v_forgiven then 'guilty' else 'forgiven' end);
    return true;
  end if;

  if r.phase_ends_at is null or v_now < r.phase_ends_at then return false; end if;

  if r.phase = 'countdown' then
    perform private.open_question(r.id, 1::smallint);
  elsif r.phase = 'reveal' then
    v_accused := private.pick_accused(r);
    if v_accused is null then
      perform private.after_question(r);
    else
      insert into public.room_trials (room_id, game_no, position, user_id)
        values (r.id, r.game_no, r.position, v_accused);
      -- Three seconds of accusation, then thirty to talk.
      update public.rooms set phase = 'trial', phase_started_at = v_now + interval '3 seconds',
        phase_ends_at = v_now + interval '33 seconds' where id = r.id;
    end if;
  elsif r.phase = 'trial' then
    perform private.open_jury(r.id);
  elsif r.phase in ('verdict', 'unmasking') then
    perform private.after_question(r);
  elsif r.phase = 'leaderboard' then
    perform private.open_question(r.id, (r.position + 1)::smallint);
  else
    return false;
  end if;
  return true;
end $$;

create or replace function private.snapshot(p_room uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r public.rooms;
  v_question jsonb;
  v_players jsonb;
  v_revealed boolean;
  v_vote boolean;
  v_trials jsonb;
begin
  select * into r from public.rooms where id = p_room;
  v_revealed := r.phase in ('reveal', 'trial', 'jury', 'verdict', 'unmasking', 'leaderboard');
  v_vote := r.mode = 'room';

  if r.mode = 'seat' then
    if v_revealed or r.phase in ('writing', 'guessing') then v_question := private.seat_question(r, v_revealed); end if;
  elsif (v_revealed or r.phase = 'question') and v_vote then
    v_question := private.vote_question(r, v_revealed);
  elsif v_revealed or r.phase = 'question' then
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
      'left', p.status = 'left', 'score', p.score, 'correct', p.correct_count, 'fooled', p.fooled,
      -- In the hot seat: who has written, then who has guessed or need not.
      'answered', case when r.phase = 'writing' then l.id is not null
        else a.user_id is not null or l.id = private.true_line(r) or l.slot = l.true_slot end)
    || case when v_revealed then jsonb_build_object(
      -- Votes are counted in public but never attributed.
      'choice', case when not v_vote then a.choice end, 'points', coalesce(a.points, 0) + coalesce(c.points, 0) + coalesce(l.points, 0),
      'isCorrect', coalesce(a.is_correct, false)) else '{}'::jsonb end
    || case when r.phase = 'finished' then jsonb_build_object('stats', private.player_stats(r, p.user_id)) else '{}'::jsonb end
    -- At the end: every question the room answered with this player's name.
    || case when v_vote and r.phase = 'finished' then jsonb_build_object('record', (
      select coalesce(jsonb_agg(coalesce(rq.prompt, q.question) order by rq.position), '[]'::jsonb)
      from public.room_questions rq left join public.questions q on q.id = rq.question_id
      where rq.room_id = r.id and rq.game_no = r.game_no and exists (
        select 1 from public.room_answers w
        where w.room_id = r.id and w.game_no = r.game_no and w.position = rq.position
          and w.is_correct and rq.candidates[w.choice + 1] = p.user_id))) else '{}'::jsonb end
    order by p.joined_at, p.user_id), '[]'::jsonb)
  into v_players
  from public.room_players p
  left join public.room_answers a
    on a.room_id = p.room_id and a.user_id = p.user_id
    and a.game_no = r.game_no and a.position = r.position
    and (v_revealed or r.phase in ('question', 'guessing'))
  left join public.room_trials c
    on c.room_id = p.room_id and c.user_id = p.user_id
    and c.game_no = r.game_no and c.position = r.position
  left join lateral (
    select w.id, w.slot, w.points, (select t.slot from public.room_lines t where t.id = private.true_line(r)) as true_slot
    from public.room_lines w
    where r.phase in ('writing', 'guessing', 'unmasking', 'leaderboard')
      and w.room_id = p.room_id and w.user_id = p.user_id
      and w.game_no = r.game_no and w.position = r.position) l on true
  where p.room_id = r.id and p.status <> 'removed';

  -- Who still has to judge is public, what they chose never is. Counts wait for
  -- the verdict.
  select coalesce(jsonb_agg(jsonb_build_object(
      'position', c.position, 'accused', c.user_id, 'outcome', c.outcome, 'points', c.points,
      'question', coalesce(rq.prompt, q.question),
      'objections', c.objections, 'objector', c.objector,
      'judged', (select coalesce(jsonb_agg(j.user_id), '[]'::jsonb) from public.room_jurors j
        where j.room_id = c.room_id and j.game_no = c.game_no and j.position = c.position
          and j.guilty is not null))
    || case when c.outcome is not null then (select jsonb_build_object(
        'guilty', count(*) filter (where j.guilty), 'forgiven', count(*) filter (where not j.guilty))
      from public.room_jurors j
      where j.room_id = c.room_id and j.game_no = c.game_no and j.position = c.position)
      else '{}'::jsonb end
    order by c.position), '[]'::jsonb)
  into v_trials
  from public.room_trials c
  join public.room_questions rq using (room_id, game_no, position)
  left join public.questions q on q.id = rq.question_id
  where c.room_id = r.id and c.game_no = r.game_no;

  return jsonb_build_object(
    'roomId', r.id, 'code', r.code, 'channel', 'room:' || r.channel_key,
    'version', r.version, 'hostId', r.host_id, 'phase', r.phase,
    'gameNo', r.game_no, 'position', r.position,
    'startsAt', (extract(epoch from r.phase_started_at) * 1000)::bigint,
    'endsAt', (extract(epoch from r.phase_ends_at) * 1000)::bigint,
    'ownQuestions', (select count(*) from public.room_prompts w where w.room_id = r.id),
    'settings', jsonb_build_object(
      'mode', case when r.adult then 'adult' else r.mode end,
      'questionCount', r.question_count, 'seconds', r.seconds_per_question,
      'categories', to_jsonb(r.categories), 'speedBonus', r.speed_bonus,
      'trials', coalesce(r.trials, true)),
    -- How many questions this game has. In the hot seat it depends on the players.
    'rounds', coalesce(r.rounds, r.question_count),
    'bestLies', case when r.mode = 'seat' and r.phase = 'finished' then private.best_lies(r) else '[]'::jsonb end,
    'trials', v_trials,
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
    'myLine', private.my_line(p_room, p_user),
    'myChoice', (
      select a.choice from public.room_answers a join public.rooms r on r.id = a.room_id
      where a.room_id = p_room and a.user_id = p_user
        and a.game_no = r.game_no and a.position = r.position
        and r.phase in ('question', 'reveal', 'guessing', 'unmasking', 'leaderboard')))
$$;

create or replace function public.start_game(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_host(p_room, v_user);
  v_game integer := r.game_no + 1;
  v_rounds integer;
begin
  if r.phase <> 'lobby' then perform private.fail('GAME_IN_PROGRESS'); end if;
  if (select count(*) from public.room_players
      where room_id = p_room and status = 'active' and connected) < 2
  then perform private.fail('NEED_TWO_PLAYERS'); end if;
  if r.mode in ('room', 'seat') and (select count(*) from public.room_players
      where room_id = p_room and status = 'active' and connected) < 3
  then perform private.fail('NEED_THREE_PLAYERS'); end if;
  if exists (select 1 from public.room_players
      where room_id = p_room and status = 'active' and connected
        and not is_ready and user_id <> v_user)
  then perform private.fail('NOT_ALL_READY'); end if;

  -- Players who left an earlier game do not haunt this one.
  delete from public.room_players where room_id = p_room and status = 'left';

  if r.mode = 'seat' then
    perform private.deal_seats(r, v_game);
  elsif r.mode = 'room' then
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

  select count(*) into v_rounds from public.room_questions where room_id = p_room and game_no = v_game;
  if v_rounds < (case when r.mode = 'seat' then 3 else r.question_count end)
  then perform private.fail('NOT_ENOUGH_QUESTIONS'); end if;

  update public.room_players set score = 0, correct_count = 0, fooled = 0 where room_id = p_room;
  update public.rooms set phase = 'countdown', game_no = v_game, position = 0, rounds = v_rounds,
    phase_started_at = clock_timestamp(), phase_ends_at = clock_timestamp() + interval '4 seconds'
    where id = p_room;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

create or replace function public.update_settings(
  p_room uuid, p_question_count integer, p_seconds integer, p_categories text[], p_speed_bonus boolean,
  p_mode text default null, p_trials boolean default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_host(p_room, v_user);
  v_categories text[];
begin
  if r.phase <> 'lobby' then perform private.fail('GAME_IN_PROGRESS'); end if;
  select array_agg(distinct c) into v_categories from unnest(p_categories) c
    where c in (select category from public.questions where active and category not like 'Who in This Room?%' and category <> 'The Hot Seat');
  if v_categories is null or p_question_count is null or p_question_count not in (10, 15)
    or p_seconds is null or p_seconds not in (15, 20, 30) or p_speed_bonus is null
    or p_mode not in ('quiz', 'room', 'adult', 'seat')
  then perform private.fail('BAD_SETTINGS'); end if;
  update public.rooms set question_count = p_question_count, seconds_per_question = p_seconds,
    categories = v_categories, speed_bonus = p_speed_bonus,
    mode = coalesce(case p_mode when 'adult' then 'room' else p_mode end, mode),
    adult = coalesce(p_mode = 'adult', adult),
    trials = coalesce(p_trials, trials) where id = p_room;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

-- ---------------------------------------------------------------------------
-- 4. The API
-- ---------------------------------------------------------------------------

create function public.write_line(p_room uuid, p_position integer, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_arrived constant timestamptz := now();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
  v_text text;
begin
  if r.phase <> 'writing' or r.position is distinct from p_position
    or v_arrived > r.phase_ends_at + interval '300 milliseconds'
  then perform private.fail('TOO_LATE'); end if;
  -- Drop control, zero-width and direction-changing characters.
  v_text := btrim(regexp_replace(regexp_replace(coalesce(p_text, ''),
    '[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', ' ', 'g'), '\s+', ' ', 'g'));
  if char_length(v_text) not between 1 and 80 then perform private.fail('BAD_LINE'); end if;
  insert into public.room_lines (room_id, game_no, position, user_id, text)
    values (p_room, r.game_no, r.position, v_user, v_text) on conflict do nothing;
  if not found then perform private.fail('ALREADY_ANSWERED'); end if;
  update public.room_players set connected = true, last_seen_at = clock_timestamp()
    where room_id = p_room and user_id = v_user;
  perform private.advance(p_room);
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

create function public.guess_truth(p_room uuid, p_position integer, p_choice integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_arrived constant timestamptz := now();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
  v_true smallint;
  v_mine smallint;
begin
  if r.phase <> 'guessing' or r.position is distinct from p_position
    or v_arrived > r.phase_ends_at + interval '300 milliseconds'
  then perform private.fail('TOO_LATE'); end if;
  if p_choice is null or not exists (select 1 from public.room_lines l
    where l.room_id = p_room and l.game_no = r.game_no and l.position = r.position and l.slot = p_choice)
  then perform private.fail('BAD_ANSWER'); end if;
  select l.slot into v_true from public.room_lines l where l.id = private.true_line(r);
  select l.slot into v_mine from public.room_lines l
    where l.room_id = p_room and l.game_no = r.game_no and l.position = r.position and l.user_id = v_user;
  -- Not for the seat, not for your own line, and not if you wrote the truth yourself.
  if v_mine is not null and v_mine in (v_true, p_choice) then perform private.fail('OWN_ANSWER'); end if;
  insert into public.room_answers (room_id, game_no, position, user_id, choice, elapsed_ms, is_correct, points)
    values (p_room, r.game_no, r.position, v_user, p_choice,
      greatest(0, (extract(epoch from v_arrived - r.phase_started_at) * 1000)::integer),
      p_choice = v_true, case when p_choice = v_true then 100 else 0 end)
    on conflict do nothing;
  if not found then perform private.fail('ALREADY_ANSWERED'); end if;
  update public.room_players set connected = true, last_seen_at = clock_timestamp()
    where room_id = p_room and user_id = v_user;
  perform private.advance(p_room);
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

-- Remembers hot seat questions too.
drop trigger remember_question on public.rooms;
create trigger remember_question after update of phase on public.rooms
  for each row when (new.phase in ('question', 'reveal', 'writing', 'unmasking') and new.phase is distinct from old.phase)
  execute function private.remember_question();

revoke execute on function private.deal_seats(public.rooms, integer), private.line_key(text),
  private.true_line(public.rooms), private.may_guess(public.rooms, uuid), private.seat_waits(public.rooms),
  private.mix_lines(public.rooms), private.score_seat(public.rooms), private.seat_question(public.rooms, boolean),
  private.best_lies(public.rooms), private.player_stats(public.rooms, uuid), private.my_line(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.write_line(uuid, integer, text), public.guess_truth(uuid, integer, integer) from public, anon;
grant execute on function public.write_line(uuid, integer, text), public.guess_truth(uuid, integer, integer) to authenticated;

-- The global leaderboard for Solo Mode. The browser deals the questions and
-- shows them. The database checks every answer against its own key and its own
-- clock, and it alone keeps the score.

-- The intended answer of every solo question, filled by "npm run seed".
create table private.solo_key (
  id text primary key,
  correct smallint not null check (correct between 0 and 3)
);

-- Parts of names that never appear on the board. Edit freely.
create table private.blocked_names (part text primary key check (part = lower(part) and length(part) > 2));

create table public.solo_names (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 2 and 16)
);
create unique index solo_names_name_idx on public.solo_names (lower(name));

create table public.solo_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  -- open: a question is on the screen. waiting: between two questions.
  status text not null default 'waiting' check (status in ('open', 'waiting', 'over')),
  position smallint not null default 0,
  question text,
  choice_order smallint[],
  -- When the question opened, or when the last one was answered.
  since timestamptz not null default clock_timestamp(),
  asked text[] not null default '{}',
  used text[] not null default '{}',
  cleared smallint not null default 0,
  score integer not null default 0
);
create index solo_runs_user_idx on public.solo_runs (user_id, created_at);
create index solo_runs_score_idx on public.solo_runs (score desc) where score > 0;

alter table public.solo_names enable row level security;
alter table public.solo_runs enable row level security;
revoke all on public.solo_names, public.solo_runs, private.solo_key, private.blocked_names from public, anon, authenticated;

-- The same rules as src/game/score.ts. A change there needs one here.
create function private.solo_seconds(n integer) returns integer
language sql immutable set search_path = '' as $$
  select case when n <= 5 then 30 when n <= 10 then 25 when n <= 15 then 20 when n <= 25 then 15 else 12 end
$$;

create function private.solo_points(n integer, p_elapsed numeric, p_unused integer) returns integer
language sql immutable set search_path = '' as $$
  select b.base
    -- As much again for speed, all of it within the first three seconds.
    + (round(b.base * greatest(0, least(1, (s.secs - p_elapsed) / (s.secs - 3))) / 10) * 10)::integer
    + case when n % 5 = 0 then 500 else 0 end
    + case when n = 15 then 1000 * p_unused else 0 end
  from (select case when n <= 5 then 100 when n <= 10 then 200 when n <= 15 then 300 else 400 end as base) b,
    (select private.solo_seconds(n) as secs) s
$$;

create function public.start_solo() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_run uuid;
begin
  if (select count(*) from public.solo_runs where user_id = v_user and created_at > now() - interval '1 hour') >= 60
  then perform private.fail('TOO_MANY'); end if;
  insert into public.solo_runs (user_id) values (v_user) returning id into v_run;
  return jsonb_build_object('run', v_run);
end $$;

-- One move in a run: open or swap a question, use a lifeline, or answer.
create function public.solo_move(
  p_run uuid, p_position integer, p_move text,
  p_question text default null, p_order smallint[] default null, p_choice integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_now timestamptz := clock_timestamp();
  r public.solo_runs;
  v_elapsed numeric;
  v_correct smallint;
begin
  select * into r from public.solo_runs where id = p_run and user_id = v_user for update;
  if r.id is null then perform private.fail('NO_RUN'); end if;
  v_elapsed := extract(epoch from v_now - r.since);

  if p_move in ('open', 'swap') then
    if p_move = 'open' and r.status = 'open' and r.position = p_position and r.question = p_question
    then null; -- the same request again
    else
      if p_move = 'open' and (r.status <> 'waiting' or p_position is distinct from r.position + 1
          -- Nobody gets from one question to the next faster than the show does.
          or (r.position > 0 and v_elapsed < 1.5))
        or p_move = 'swap' and (r.status <> 'open' or p_position is distinct from r.position::integer or 'swap' = any (r.used))
        or p_question is null or p_question = any (r.asked)
        or not exists (select 1 from private.solo_key where id = p_question)
        or p_order is null or (select array_agg(o order by o) from unnest(p_order) o) is distinct from array[0, 1, 2, 3]::smallint[]
      then perform private.fail('BAD_MOVE'); end if;
      update public.solo_runs set status = 'open', position = p_position, question = p_question,
        choice_order = p_order, since = v_now, asked = asked || p_question,
        used = case when p_move = 'swap' then used || 'swap'::text else used end
        where id = r.id;
    end if;
  elsif p_move in ('fifty', 'audience') then
    if r.status <> 'open' or p_position is distinct from r.position::integer then perform private.fail('BAD_MOVE'); end if;
    if not p_move = any (r.used) then
      update public.solo_runs set used = used || p_move where id = r.id;
    end if;
  elsif p_move = 'answer' then
    if r.status <> 'open' or p_position is distinct from r.position::integer then
      -- The same answer again, because the reply got lost.
      if r.position is distinct from p_position then perform private.fail('BAD_MOVE'); end if;
    else
      select k.correct into v_correct from private.solo_key k where k.id = r.question;
      -- Three seconds of patience for a slow connection.
      if p_choice between 0 and 3 and r.choice_order[p_choice + 1] = v_correct
        and v_elapsed <= private.solo_seconds(r.position) + 3
      then
        update public.solo_runs set status = 'waiting', since = v_now, cleared = cleared + 1,
          score = score + private.solo_points(r.position, v_elapsed, 3 - cardinality(used)) where id = r.id;
      else
        update public.solo_runs set status = 'over', since = v_now where id = r.id;
      end if;
    end if;
  else
    perform private.fail('BAD_MOVE');
  end if;

  select * into r from public.solo_runs where id = p_run;
  return jsonb_build_object('position', r.position, 'cleared', r.cleared, 'score', r.score, 'over', r.status = 'over');
end $$;

-- Everybody's best run since a moment, best first.
create function private.solo_best(p_since timestamptz)
returns table (user_id uuid, score integer, cleared smallint, created_at timestamptz)
language sql stable set search_path = '' as $$
  select distinct on (r.user_id) r.user_id, r.score, r.cleared, r.created_at from public.solo_runs r
  where r.score > 0 and r.created_at >= p_since
  order by r.user_id, r.score desc, r.created_at
$$;

create function private.solo_top(p_since timestamptz, p_user uuid) returns jsonb
language sql stable set search_path = '' as $$
  with ranked as (
    select b.*, n.name, rank() over (order by b.score desc) as rank
    from private.solo_best(p_since) b join public.solo_names n using (user_id)
  ), mine as (
    select b.score, b.cleared from private.solo_best(p_since) b where b.user_id = p_user
  )
  select jsonb_build_object(
    'top', (select coalesce(jsonb_agg(jsonb_build_object('rank', t.rank, 'name', t.name, 'score', t.score,
        'cleared', t.cleared, 'isMe', t.user_id is not distinct from p_user) order by t.rank, t.created_at), '[]'::jsonb)
      from (select * from ranked order by rank, created_at limit 20) t),
    -- Where the caller stands, or would stand with a name.
    'mine', (select jsonb_build_object('score', m.score, 'cleared', m.cleared,
        'rank', 1 + (select count(*) from ranked k where k.score > m.score and k.user_id is distinct from p_user))
      from mine m))
$$;

create function public.solo_board() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'week', private.solo_top(date_trunc('week', now() at time zone 'UTC') at time zone 'UTC', auth.uid()),
    'all', private.solo_top('-infinity', auth.uid()),
    'name', (select n.name from public.solo_names n where n.user_id = auth.uid()))
$$;

create function private.name_blocked(p_name text) returns boolean
language sql stable set search_path = '' as $$
  -- Common ways to dodge a filter: digits for letters, accents, and dots or spaces between them.
  select exists (select 1 from private.blocked_names b
    where strpos(regexp_replace(translate(lower(p_name), '0134578@$!άέήίόύώς', 'oieastbasiαεηιουωσ'), '[^[:alpha:]]', '', 'g'), b.part) > 0)
$$;

-- Puts the caller on the board under a name, or takes them off it.
create function public.sign_solo(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_name text := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''),
    '[\u0001-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', ' ', 'g'), '\s+', ' ', 'g'));
begin
  if v_name = '' then
    delete from public.solo_names where user_id = v_user;
    return public.solo_board();
  end if;
  if char_length(v_name) not between 2 and 16 or v_name !~ '[[:alpha:]]' or private.name_blocked(v_name)
  then perform private.fail('BAD_NAME'); end if;
  if not exists (select 1 from public.solo_runs where user_id = v_user and score > 0) then perform private.fail('NO_RUN'); end if;
  begin
    insert into public.solo_names (user_id, name) values (v_user, v_name)
      on conflict (user_id) do update set name = excluded.name;
  exception when unique_violation then perform private.fail('NAME_TAKEN');
  end;
  return public.solo_board();
end $$;

-- Keeps everybody's best run and the last two weeks.
create function private.delete_old_runs() returns void
language sql set search_path = '' as $$
  delete from public.solo_runs r where r.created_at < now() - interval '14 days'
    and (r.score = 0 or exists (select 1 from public.solo_runs b
      where b.user_id = r.user_id and (b.score > r.score or b.score = r.score and (b.created_at, b.id) < (r.created_at, r.id))))
$$;
select cron.schedule('wrongionaire-solo-cleanup', '23 4 * * *', 'select private.delete_old_runs()');

revoke execute on function private.solo_seconds(integer), private.solo_points(integer, numeric, integer),
  private.solo_best(timestamptz), private.solo_top(timestamptz, uuid), private.name_blocked(text), private.delete_old_runs()
  from public, anon, authenticated;
revoke execute on function public.start_solo(), public.solo_move(uuid, integer, text, text, smallint[], integer),
  public.sign_solo(text), public.solo_board() from public, anon;
grant execute on function public.start_solo(), public.solo_move(uuid, integer, text, text, smallint[], integer),
  public.sign_solo(text), public.solo_board() to authenticated;
-- Looking at the board needs no account, not even a guest one.
grant execute on function public.solo_board() to anon;
