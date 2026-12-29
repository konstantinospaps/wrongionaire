-- Remembers which party questions each player has been shown, so that a new
-- room does not deal the same ones again. Rooms are deleted after two hours;
-- this stays for as long as the guest account does.

create table public.player_seen (
  user_id uuid not null references auth.users on delete cascade,
  question_id text not null references public.questions on delete cascade,
  seen_at timestamptz not null default clock_timestamp(),
  primary key (user_id, question_id)
);
create index player_seen_question_idx on public.player_seen (question_id);
alter table public.player_seen enable row level security;
revoke all on public.player_seen from public, anon, authenticated;

-- Runs when a question opens, and again at the reveal for anyone who came late.
create function private.remember_question() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.player_seen (user_id, question_id)
  select p.user_id, q.question_id
  from public.room_players p join public.room_questions q
    on q.room_id = p.room_id and q.game_no = new.game_no and q.position = new.position
  where p.room_id = new.id and p.status = 'active' and p.connected
  on conflict (user_id, question_id) do update set seen_at = excluded.seen_at;
  return null;
end $$;
revoke execute on function private.remember_question() from public, anon, authenticated;

create trigger remember_question after update of phase on public.rooms
  for each row when (new.phase in ('question', 'reveal') and new.phase is distinct from old.phase)
  execute function private.remember_question();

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
  if exists (select 1 from public.room_players
      where room_id = p_room and status = 'active' and connected
        and not is_ready and user_id <> v_user)
  then perform private.fail('NOT_ALL_READY'); end if;

  -- Players who left an earlier game do not haunt this one.
  delete from public.room_players where room_id = p_room and status = 'left';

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
