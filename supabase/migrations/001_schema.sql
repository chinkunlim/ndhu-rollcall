-- 001_schema.sql: Core Rollcall System Schema (Supabase PostgreSQL)

create extension if not exists pgcrypto;

-- 1. Global teacher settings (single row per teacher)
create table if not exists public.teacher_global_settings (
  teacher_id uuid primary key references auth.users(id) on delete cascade,
  duration_min int not null default 15,
  rotate_sec int not null default 20,
  late_after_min int not null default 10,
  attendance_mode text not null default 'checkin_only'
    check (attendance_mode in ('checkin_only', 'checkout_only', 'both')),
  open_mode text not null default 'manual'
    check (open_mode in ('auto', 'manual')),
  auto_open_before_min int not null default 5,
  gps_required boolean not null default true,
  gps_radius_m int not null default 100,
  device_lock_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- 2. Courses (local_overrides stores only fields that overwrite global settings)
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  name text not null,
  room_name text not null default '',
  gps_lat double precision,
  gps_lng double precision,
  local_overrides jsonb not null default '{}'::jsonb,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Weekly class schedules for automatic course selection & auto-open
create table if not exists public.course_schedules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  day_of_week int not null check (day_of_week between 0 and 6),
  start_time text not null, -- 'HH:MM' in Asia/Taipei
  end_time text not null    -- 'HH:MM' in Asia/Taipei
);

-- 4. Course student roster
create table if not exists public.course_roster (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  sid text not null,
  name text not null default '',
  email text not null default '',
  unique (course_id, sid)
);

-- 5. Rollcall sessions (supports checkin & checkout phases per day)
create table if not exists public.rollcall_sessions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  session_date date not null,
  phase text not null default 'checkin' check (phase in ('checkin', 'checkout')),
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  closes_at timestamptz not null,
  secret text not null,
  rotate_sec int not null default 20,
  late_after_min int not null default 10,
  gps_required boolean not null default true,
  gps_lat double precision,
  gps_lng double precision,
  gps_radius_m int not null default 100,
  device_lock_enabled boolean not null default true,
  allow_unlisted boolean not null default false,
  unique (course_id, session_date, phase)
);

-- 6. Append-only check-in events for conflict-free offline/online sync
create table if not exists public.checkin_events (
  event_id uuid primary key,
  session_id uuid not null references public.rollcall_sessions(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  sid text not null,
  email text not null default '',
  actor text not null check (actor in ('student', 'teacher')),
  action text not null check (action in ('present', 'late', 'absent', 'excused', 'cancel')),
  source text not null check (source in ('qr', 'code', 'roster', 'offline_sync')),
  device_id text not null default '',
  gps_distance_m double precision,
  client_ts timestamptz not null,
  server_ts timestamptz not null default now()
);

-- 7. Materialized attendance records per (session_id, sid)
create table if not exists public.attendance_records (
  session_id uuid not null references public.rollcall_sessions(id) on delete cascade,
  sid text not null,
  status text not null check (status in ('present', 'late', 'absent', 'excused', 'cancelled')),
  marked_by text not null check (marked_by in ('student', 'teacher')),
  first_seen_at timestamptz not null,
  updated_at timestamptz not null default now(),
  last_event_id uuid not null references public.checkin_events(event_id),
  primary key (session_id, sid)
);

-- 8. One-device-one-checkin lock per session
create table if not exists public.device_locks (
  session_id uuid not null references public.rollcall_sessions(id) on delete cascade,
  device_id text not null,
  sid text not null,
  created_at timestamptz not null default now(),
  primary key (session_id, device_id)
);

-- 9. One-time teacher-issued device override permissions
create table if not exists public.device_permissions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.rollcall_sessions(id) on delete cascade,
  permission_code text not null,
  used_by_sid text,
  used_at timestamptz,
  expires_at timestamptz not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  unique (session_id, permission_code)
);

-- 10. Blocked attempts audit log (GPS out-of-range, device lock, etc.)
create table if not exists public.blocked_attempts (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.rollcall_sessions(id) on delete cascade,
  sid text not null,
  reason text not null,
  gps_distance_m double precision,
  device_id text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_events_session_sid on public.checkin_events(session_id, sid, client_ts);
create index if not exists idx_sessions_course_date on public.rollcall_sessions(course_id, session_date);
