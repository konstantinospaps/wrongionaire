-- "Who in this room?" 18+: the same vote with its own questions. Such a room is a
-- vote room with "adult" set, so everything else about a vote stays as it is.
-- Players see it as a third mode, "adult".
alter table public.rooms add column adult boolean not null default false;

alter table public.questions
  drop constraint questions_category_check,
  add constraint questions_category_check check (category in (
    'Men vs Women', 'Relationships', 'Dating', 'Everyday Life', 'Social Stereotypes',
    'Around the World', 'Absolutely Ridiculous', 'Who in This Room?', 'Who in This Room? 18+')),
  drop constraint questions_answers_by_category,
  add constraint questions_answers_by_category check (
    case when category like 'Who in This Room?%'
      then answers is null and correct_answer_index is null
      else answers is not null and correct_answer_index is not null end);

create or replace function private.deal_votes(r public.rooms, p_game integer) returns void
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
      where q.active and q.category = case when r.adult then 'Who in This Room? 18+' else 'Who in This Room?' end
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

create or replace function private.vote_question(r public.rooms, p_revealed boolean) returns jsonb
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
      'category', case when r.adult then 'Who in This Room? 18+' else 'Who in This Room?' end,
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
      'mode', case when r.adult then 'adult' else r.mode end,
      'questionCount', r.question_count, 'seconds', r.seconds_per_question,
      'categories', to_jsonb(r.categories), 'speedBonus', r.speed_bonus),
    'question', v_question, 'players', v_players);
end $$;

create or replace function public.update_settings(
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
    where c in (select category from public.questions where active and category not like 'Who in This Room?%');
  if v_categories is null or p_question_count is null or p_question_count not in (10, 15)
    or p_seconds is null or p_seconds not in (15, 20, 30) or p_speed_bonus is null
    or p_mode not in ('quiz', 'room', 'adult')
  then perform private.fail('BAD_SETTINGS'); end if;
  update public.rooms set question_count = p_question_count, seconds_per_question = p_seconds,
    categories = v_categories, speed_bonus = p_speed_bonus,
    mode = coalesce(case p_mode when 'adult' then 'room' else p_mode end, mode),
    adult = coalesce(p_mode = 'adult', adult) where id = p_room;
  perform private.publish(p_room);
  return private.reply(p_room, v_user);
end $$;
