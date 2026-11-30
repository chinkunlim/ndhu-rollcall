-- 004_grants.sql: Grant table & RPC privileges to authenticated role (RLS policies still enforce @gms.ndhu.edu.tw & ownership)

alter table public.rollcall_sessions add column if not exists allow_unlisted boolean not null default false;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.merge_rollcall_events(jsonb) to authenticated;
grant execute on function public.is_ndhu_user() to authenticated;
grant execute on function public.current_sid() to authenticated;
