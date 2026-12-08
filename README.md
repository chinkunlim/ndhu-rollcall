# 東華課堂點名系統 | NDHU Rollcall

離線優先（Local-First）、防作弊、支援多課程自動選課與 Global/Local 整合設定的教師課堂點名 PWA 系統。

## 核心特色
- **本地段 + 網絡段雙軌無衝突同步**：IndexedDB 本地佇列 + Supabase PostgreSQL `merge_rollcall_events` 原子合併（老師手動操作優先於學生自動簽到）。
- **嚴格 `@gms.ndhu.edu.tw` 登入**：Google OAuth 搭配 PostgreSQL RLS 網域檢查；學生掃碼僅見簽到／簽退頁，完成後可即時登出。
- **防作弊機制**：動態旋轉 HMAC 6 碼／QR Code（Token）、OpenStreetMap + Leaflet 教室地圖與 GPS 地理圍欄、單一裝置鎖定（含老師核發一次性 Permission 例外碼）。
- **加退選與快速匯出**：支援加選期允許非名冊點名並一鍵加入正式名冊、標記退選學生，以及老師點名台即時下載 CSV。

## 線上網站與資料庫設定
- **GitHub Pages**：https://chinkunlim.github.io/ndhu-rollcall/
- **Supabase SQL Migrations**（請依序於 SQL Editor 執行）：
  1. `supabase/migrations/001_schema.sql`（資料表結構）
  2. `supabase/migrations/002_rls_ndhu.sql`（`@gms.ndhu.edu.tw` 網域與權限 RLS）
  3. `supabase/migrations/003_merge_rpc.sql`（無衝突離線事件合併 RPC）
  4. `supabase/migrations/004_grants.sql`（`authenticated` 角色權限與 `allow_unlisted` 欄位）

## 本機開發
```bash
npm install
npm test
npm run dev
```

## AI Agent CLI（資料查詢與匯出）
本專案內建無須額外相依套件的 CLI（支援 JSON / CSV 輸出），方便 AI Agent 或自動化腳本直接抓取點名資料：

```bash
# 設定環境變數（或寫入 .env.local）
export SUPABASE_URL="https://qbnhynlejhvobeevpbih.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="your-service-role-key"

# 列出所有課程
npm run cli -- courses

# 列出某門課的點名場次
npm run cli -- sessions --course <course_id> --date 2026-11-30

# 取得某場次的出席紀錄（預設 JSON，可加 --format csv）
npm run cli -- attendance --session <session_id>

# 取得原始事件日誌或被阻擋紀錄（GPS/裝置鎖）
npm run cli -- events --session <session_id>
npm run cli -- blocked --session <session_id>

# 匯出整門課出席矩陣 CSV
npm run cli -- export --course <course_id> --out attendance.csv
```
