# Changelog

## [Unreleased]
### Added
- 離線優先（Local-First）PWA 架構：Dexie IndexedDB 本地資料庫 + Service Worker + Supabase Free Tier 無衝突事件合併（`merge_rollcall_events` RPC）。
- 嚴格 `@gms.ndhu.edu.tw` Google OAuth 登入與 PostgreSQL RLS 網域檢查；學生掃碼進入 `?view=student` 時隱藏教師分頁，完成簽到／簽退後可即時登出。
- 防作弊機制：動態旋轉 HMAC-SHA256 6 碼與 QR Code Token、OpenStreetMap + Leaflet 教室地圖與 GPS 地理圍欄驗證、1 台裝置 1 次點名鎖定與老師核發單次 Permission 例外碼。
- 減輕操作與加退選支援：依台北時間課表自動選課、自動／手動開放切換、簽到／簽退模式切換、單頁式 Global + Local 覆寫設定矩陣、加選期允許非名冊點名並一鍵加入正式名冊、退選標記與即時 CSV 下載。
- AI Agent 專用 CLI（`cli/rollcall-cli.mjs`）：支援 JSON/CSV 查詢課程、場次、出席紀錄、事件日誌與異常紀錄。

### Fixed
- 保留學生 QR 網址參數（`?view=student&s=...&k=...`）於 Google OAuth 登入導回後自動還原。
- 新增 `004_grants.sql` 授權 `authenticated` 角色存取 `public` 資料表與 RPC，解決 403/409 雲端同步阻擋問題，並同步 `allow_unlisted` 欄位至 Supabase。
