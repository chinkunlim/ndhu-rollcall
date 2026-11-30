-- 002_rls_ndhu.sql: Enforce @gms.ndhu.edu.tw domain and teacher/student permissions

create or replace function public.is_ndhu_user()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) like '%@gms.ndhu.edu.tw';
$$;

create or replace function public.current_sid()
returns text
language sql
stable
as $$
  select upper(split_part(lower(coalesce(auth.jwt() ->> 'email', '')), '@', 1));
$$;

alter table public.teacher_global_settings enable row level security;
alter table public.courses enable row level security;
alter table public.course_schedules enable row level security;
alter table public.course_roster enable row level security;
alter table public.rollcall_sessions enable row level security;
alter table public.checkin_events enable row level security;
alter table public.attendance_records enable row level security;
alter table public.device_locks enable row level security;
alter table public.device_permissions enable row level security;
alter table public.blocked_attempts enable row level security;

-- Teacher full access to their own settings, courses, schedules, rosters, sessions
create policy "teacher_settings_own" on public.teacher_global_settings
  for all using (auth.uid() = teacher_id and public.is_ndhu_user());

create policy "teacher_courses_own" on public.courses
  for all using (auth.uid() = teacher_id and public.is_ndhu_user());

create policy "ndhu_students_read_courses" on public.courses
  for select using (public.is_ndhu_user());

create policy "teacher_schedules_own" on public.course_schedules
  for all using (
    exists (
      select 1 from public.courses c
      where c.id = course_schedules.course_id and c.teacher_id = auth.uid()
    ) and public.is_ndhu_user()
  );

create policy "teacher_roster_own" on public.course_roster
  for all using (
    exists (
      select 1 from public.courses c
      where c.id = course_roster.course_id and c.teacher_id = auth.uid()
    ) and public.is_ndhu_user()
  );

create policy "teacher_sessions_own" on public.rollcall_sessions
  for all using (auth.uid() = teacher_id and public.is_ndhu_user());

-- Students (@gms.ndhu.edu.tw) can read open sessions & their own attendance records
create policy "ndhu_students_read_open_sessions" on public.rollcall_sessions
  for select using (status = 'open' and public.is_ndhu_user());

create policy "ndhu_students_read_own_attendance" on public.attendance_records
  for select using (sid = public.current_sid() and public.is_ndhu_user());

create policy "teacher_read_write_attendance" on public.attendance_records
  for all using (
    exists (
      select 1 from public.rollcall_sessions s
      where s.id = attendance_records.session_id and s.teacher_id = auth.uid()
    ) and public.is_ndhu_user()
  );

create policy "teacher_manage_permissions" on public.device_permissions
  for all using (auth.uid() = created_by and public.is_ndhu_user());

create policy "teacher_read_blocked" on public.blocked_attempts
  for select using (
    exists (
      select 1 from public.rollcall_sessions s
      where s.id = blocked_attempts.session_id and s.teacher_id = auth.uid()
    ) and public.is_ndhu_user()
  );
