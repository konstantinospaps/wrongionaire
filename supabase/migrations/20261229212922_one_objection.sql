-- One objection per player and trial, so that the speech keeps its rhythm.
-- Anything beyond that is ignored.
create or replace function public.object(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  r public.rooms := private.lock_room_as_player(p_room, v_user);
begin
  if r.phase <> 'trial' or exists (select 1 from public.room_trials
    where room_id = r.id and game_no = r.game_no and position = r.position and user_id = v_user)
  then perform private.fail('TOO_LATE'); end if;
  insert into public.room_jurors (room_id, game_no, position, user_id, objections, objected_at)
    values (r.id, r.game_no, r.position, v_user, 1, clock_timestamp())
    on conflict do nothing;
  if found then
    update public.room_trials set objections = objections + 1, objector = v_user
      where room_id = r.id and game_no = r.game_no and position = r.position;
    perform private.publish(p_room);
  end if;
  return private.reply(p_room, v_user);
end $$;
