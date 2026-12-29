-- "Defend yourself": a vote that singles somebody out can put them on trial. They
-- get thirty seconds to talk, the others may object, and then judge in secret.
-- Phases: reveal, trial, jury, verdict, and on as usual.

alter table public.rooms
  drop constraint rooms_phase_check,
  add constraint rooms_phase_check check (phase in ('lobby', 'countdown', 'question', 'reveal',
    'trial', 'jury', 'verdict', 'leaderboard', 'finished')),
  -- Null until a browser that can show a trial has said yes or no. Only yes counts.
  add column trials boolean;

create table public.room_trials (
  room_id uuid not null,
  game_no integer not null,
  position smallint not null,
  user_id uuid not null,
  outcome text check (outcome in ('guilty', 'forgiven', 'pleaded')),
  points smallint not null default 0,
  objections smallint not null default 0,
  objector uuid,
  primary key (room_id, game_no, position),
  foreign key (room_id, game_no, position) references public.room_questions on delete cascade,
  foreign key (room_id, user_id) references public.room_players on delete cascade
);
create index room_trials_player_idx on public.room_trials (room_id, user_id);

create table public.room_jurors (
  room_id uuid not null,
  game_no integer not null,
  position smallint not null,
  user_id uuid not null,
  objections smallint not null default 0,
  objected_at timestamptz,
  guilty boolean,
  primary key (room_id, game_no, position, user_id),
  foreign key (room_id, game_no, position) references public.room_trials on delete cascade,
  foreign key (room_id, user_id) references public.room_players on delete cascade
);
create index room_jurors_player_idx on public.room_jurors (room_id, user_id);

alter table public.room_trials enable row level security;
alter table public.room_jurors enable row level security;
revoke all on public.room_trials, public.room_jurors from public, anon, authenticated;

-- Who has to defend themselves after this vote, if anybody. At most three
-- trials a game, with two questions of peace in between, and nobody twice. It
-- takes half of the votes, or just the most if half the game went by without one.
create function private.pick_accused(r public.rooms) returns uuid
language sql stable set search_path = '' as $$
  with tally as (
    select a.choice, count(*) as votes, sum(count(*)) over () as total
    from public.room_answers a
    where a.room_id = r.id and a.game_no = r.game_no and a.position = r.position
    group by a.choice
  ), top as (
    select * from tally where votes = (select max(votes) from tally)
  ), past as (
    select * from public.room_trials t where t.room_id = r.id and t.game_no = r.game_no
  )
  select p.user_id
  from top
  join public.room_questions rq
    on rq.room_id = r.id and rq.game_no = r.game_no and rq.position = r.position
  join public.room_players p on p.room_id = r.id and p.user_id = rq.candidates[top.choice + 1]
    and p.status = 'active' and p.connected
  where r.mode = 'room' and r.trials and r.position >= 2
    and (select count(*) from top) = 1 and top.votes >= 2
    and (top.votes * 2 >= top.total
      or (r.position * 2 > r.question_count and not exists (select 1 from past)))
    and (select count(*) from past) < 3
    and not exists (select 1 from past where past.position > r.position - 3 or past.user_id = p.user_id)
$$;

create function private.open_jury(p_room uuid) returns void
language sql set search_path = '' as $$
  update public.rooms set phase = 'jury', phase_started_at = clock_timestamp(),
    phase_ends_at = clock_timestamp() + interval '15 seconds' where id = p_room
$$;

-- Forgiven pays 100 points, honesty 50, and guilty nothing at all.
create function private.close_trial(r public.rooms, p_outcome text) returns void
language plpgsql set search_path = '' as $$
declare v_points integer := case p_outcome when 'forgiven' then 100 when 'pleaded' then 50 else 0 end;
begin
  update public.room_trials set outcome = p_outcome, points = v_points
    where room_id = r.id and game_no = r.game_no and position = r.position;
  update public.room_players p set score = p.score + v_points
    from public.room_trials c
    where c.room_id = r.id and c.game_no = r.game_no and c.position = r.position
      and p.room_id = r.id and p.user_id = c.user_id;
  update public.rooms set phase = 'verdict', phase_started_at = clock_timestamp(),
    phase_ends_at = clock_timestamp() + interval '7 seconds' where id = r.id;
end $$;

create function private.after_question(r public.rooms) returns void
language plpgsql set search_path = '' as $$
begin
  if r.position >= r.question_count then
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
  elsif r.phase = 'verdict' then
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
  v_revealed := r.phase in ('reveal', 'trial', 'jury', 'verdict', 'leaderboard');
  v_vote := r.mode = 'room';

  if (v_revealed or r.phase = 'question') and v_vote then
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
      'left', p.status = 'left', 'score', p.score, 'correct', p.correct_count,
      'answered', a.user_id is not null)
    || case when v_revealed then jsonb_build_object(
      -- Votes are counted in public but never attributed.
      'choice', case when not v_vote then a.choice end, 'points', coalesce(a.points, 0) + coalesce(c.points, 0),
      'isCorrect', coalesce(a.is_correct, false)) else '{}'::jsonb end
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
    and (v_revealed or r.phase = 'question')
  left join public.room_trials c
    on c.room_id = p.room_id and c.user_id = p.user_id
    and c.game_no = r.game_no and c.position = r.position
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
    'trials', v_trials,
    'question', v_question, 'players', v_players);
end $$;

-- p_trials is optional too: a browser with the previous version never gets a trial.
drop function public.update_settings(uuid, integer, integer, text[], boolean, text);
create function public.update_settings(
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
    where c in (select category from public.questions where active and category not like 'Who in This Room?%');
  if v_categories is null or p_question_count is null or p_question_count not in (10, 15)
    or p_seconds is null or p_seconds not in (15, 20, 30) or p_speed_bonus is null
    or p_mode not in ('quiz', 'room', 'adult')
  then perform private.fail('BAD_SETTINGS'); end if;
  update public.rooms set question_count = p_question_count, seconds_per_question = p_seconds,
    categories = v_categories, speed_bonus = p_speed_bonus,
    mode = coalesce(case p_mode when 'adult' then 'room' else p_mode end, mode),
    adult = coalesce(p_mode = 'adult', adult),
    trials = coalesce(p_trials, trials) where id = p_room;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

-- The accused ends the speech: by pleading guilty, or by resting the case.
create function public.plead(p_room uuid, p_guilty boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
begin
  if r.phase <> 'trial' or not exists (select 1 from public.room_trials
    where room_id = r.id and game_no = r.game_no and position = r.position and user_id = v_user)
  then perform private.fail('TOO_LATE'); end if;
  if p_guilty then perform private.close_trial(r, 'pleaded');
  else perform private.open_jury(r.id); end if;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

-- Everybody but the accused may object: once a second, five times a trial.
-- Anything beyond that is ignored.
create function public.object(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
begin
  if r.phase <> 'trial' or exists (select 1 from public.room_trials
    where room_id = r.id and game_no = r.game_no and position = r.position and user_id = v_user)
  then perform private.fail('TOO_LATE'); end if;
  insert into public.room_jurors as j (room_id, game_no, position, user_id, objections, objected_at)
    values (r.id, r.game_no, r.position, v_user, 1, clock_timestamp())
    on conflict (room_id, game_no, position, user_id) do update
      set objections = j.objections + 1, objected_at = clock_timestamp()
      where j.objections < 5 and j.objected_at < clock_timestamp() - interval '1 second';
  if found then
    update public.room_trials set objections = objections + 1, objector = v_user
      where room_id = r.id and game_no = r.game_no and position = r.position;
    perform private.publish(p_room);
  end if;
  return private.reply(p_room, v_user);
end $$;

create function public.judge(p_room uuid, p_guilty boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
begin
  if p_guilty is null then perform private.fail('BAD_ANSWER'); end if;
  if r.phase <> 'jury' or exists (select 1 from public.room_trials
    where room_id = r.id and game_no = r.game_no and position = r.position and user_id = v_user)
  then perform private.fail('TOO_LATE'); end if;
  insert into public.room_jurors as j (room_id, game_no, position, user_id, guilty)
    values (r.id, r.game_no, r.position, v_user, p_guilty)
    on conflict (room_id, game_no, position, user_id) do update set guilty = excluded.guilty
      where j.guilty is null;
  if not found then perform private.fail('ALREADY_ANSWERED'); end if;
  update public.room_players set connected = true, last_seen_at = clock_timestamp()
    where room_id = p_room and user_id = v_user;
  perform private.advance(p_room);
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;

revoke execute on function private.pick_accused(public.rooms), private.open_jury(uuid),
  private.close_trial(public.rooms, text), private.after_question(public.rooms)
  from public, anon, authenticated;
revoke execute on function
  public.update_settings(uuid, integer, integer, text[], boolean, text, boolean),
  public.plead(uuid, boolean), public.object(uuid), public.judge(uuid, boolean) from public, anon;
grant execute on function
  public.update_settings(uuid, integer, integer, text[], boolean, text, boolean),
  public.plead(uuid, boolean), public.object(uuid), public.judge(uuid, boolean) to authenticated;
