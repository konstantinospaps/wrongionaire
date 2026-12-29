-- "Around the World" replaces "Absolutely Ridiculous" as the sixth category. The
-- old name stays valid for retired questions, which past games may point to.
alter table public.questions
  drop constraint questions_category_check,
  add constraint questions_category_check check (category in (
    'Men vs Women', 'Relationships', 'Dating', 'Everyday Life', 'Social Stereotypes',
    'Around the World', 'Absolutely Ridiculous', 'Who in This Room?'));

create or replace function public.create_room(p_name text, p_avatar integer default 0) returns jsonb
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
      'Everyday Life', 'Social Stereotypes', 'Around the World'])
    returning id into v_room;
  insert into public.room_players (room_id, user_id, name, avatar, is_ready)
    values (v_room, v_user, v_name, abs(coalesce(p_avatar, 0) % 10), true);
  return private.reply(v_room, v_user);
end $$;
