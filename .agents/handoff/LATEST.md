# Handoff Board (Latest)

- **Updated**: 2026-12-08 09:17 +08:00
- **Goal**: 完成東華課堂點名系統（`rollcall-app`）架構實作、GitHub Pages 部署、Supabase 雲端同步修復，以及 `cwstedctw/class-rollcall` Issues (#46, #51, #52) 與 Pull Requests (#53, #54) 提交。
- **Errors & Root Causes**:
  1. 學生手機掃碼讀不到場次：初始版本僅寫入老師端 IndexedDB 且缺少 `authenticated` 角色 `GRANT`（回傳 403/409）→ 已新增 `cloudSync.ts` 與 `004_grants.sql`。
  2. OAuth 登入導回遺失 `?view=student&s=...&k=...` → 已於 `supabase.ts` / `App.tsx` 使用 `sessionStorage` 保留並還原。
  3. 開啟允許非名冊點名後手機仍顯示不在名冊 → `rollcall_sessions` 缺少 `allow_unlisted` 欄位同步 → 已於 `001_schema.sql` / `004_grants.sql` / `cloudSync.ts` 補齊。
- **Next Steps**:
  1. 實作多電腦登入時從 Supabase 拉取老師名下 `courses`、`course_schedules` 與 `course_roster` 回本地 IndexedDB。
  2. 將 `device_permissions`（單次例外碼）同步至 Supabase 並支援跨裝置 RPC 核銷。
  3. 追蹤 `cwstedctw/class-rollcall` PR #53 與 #54 的審閱狀態。
