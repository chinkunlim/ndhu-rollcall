-- 003_merge_rpc.sql: Conflict-free atomic event merge (teacher precedence + idempotent student check-ins)

create or replace function public.merge_rollcall_events(events jsonb)
returns jsonb
language plpgsql
security definer
as $$
declare
  ev jsonb;
  v_event_id uuid;
  v_session_id uuid;
  v_course_id uuid;
  v_sid text;
  v_actor text;
  v_action text;
  v_client_ts timestamptz;
  v_existing public.attendance_records%rowtype;
  v_next_status text;
  v_merged_count int := 0;
begin
  if not public.is_ndhu_user() then
    raise exception 'Unauthorized: @gms.ndhu.edu.tw required';
  end if;

  for ev in select * from jsonb_array_elements(events)
  loop
    v_event_id := (ev ->> 'event_id')::uuid;
    v_session_id := (ev ->> 'session_id')::uuid;
    v_course_id := (ev ->> 'course_id')::uuid;
    v_sid := upper(trim(ev ->> 'sid'));
    v_actor := ev ->> 'actor';
    v_action := ev ->> 'action';
    v_client_ts := coalesce((ev ->> 'client_ts')::timestamptz, now());

    -- Idempotent insert into append-only event log
    insert into public.checkin_events (
      event_id, session_id, course_id, sid, email, actor, action, source, device_id, gps_distance_m, client_ts
    ) values (
      v_event_id,
      v_session_id,
      v_course_id,
      v_sid,
      coalesce(ev ->> 'email', ''),
      v_actor,
      v_action,
      coalesce(ev ->> 'source', 'offline_sync'),
      coalesce(ev ->> 'device_id', ''),
      (ev ->> 'gps_distance_m')::double precision,
      v_client_ts
    )
    on conflict (event_id) do nothing;

    v_next_status := case v_action
      when 'cancel' then 'cancelled'
      else v_action
    end;

    select * into v_existing
    from public.attendance_records
    where session_id = v_session_id and sid = v_sid
    for update;

    if not found then
      insert into public.attendance_records (
        session_id, sid, status, marked_by, first_seen_at, updated_at, last_event_id
      ) values (
        v_session_id, v_sid, v_next_status, v_actor, v_client_ts, now(), v_event_id
      );
      v_merged_count := v_merged_count + 1;
    else
      -- Deterministic precedence:
      -- 1. Teacher manual actions always override student actions, and newer teacher actions override older ones.
      -- 2. Student actions never override a teacher manual decision (e.g. excused/cancelled/absent).
      -- 3. Among two student events, keep earliest 'present' over 'late' (idempotent).
      if v_actor = 'teacher' then
        if v_existing.marked_by = 'student' or v_client_ts >= v_existing.updated_at then
          update public.attendance_records
          set status = v_next_status,
              marked_by = 'teacher',
              updated_at = v_client_ts,
              last_event_id = v_event_id
          where session_id = v_session_id and sid = v_sid;
          v_merged_count := v_merged_count + 1;
        end if;
      elsif v_existing.marked_by = 'student' then
        if v_existing.status = 'late' and v_next_status = 'present' then
          update public.attendance_records
          set status = 'present',
              first_seen_at = least(v_existing.first_seen_at, v_client_ts),
              updated_at = now(),
              last_event_id = v_event_id
          where session_id = v_session_id and sid = v_sid;
          v_merged_count := v_merged_count + 1;
        end if;
      end if;
    end if;
  end loop;

  return jsonb_build_object('merged', v_merged_count);
end;
$$;
