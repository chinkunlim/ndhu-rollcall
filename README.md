# 東華課堂點名系統 | NDHU Rollcall

離線優先（Local-First）、防作弊、支援多課程自動選課與 Global/Local 整合設定的教師課堂點名 PWA 系統。

## 核心特色
- **本地段 + 網絡段雙軌無衝突同步**：IndexedDB 本地佇列 + Supabase PostgreSQL `merge_rollcall_events` 原子合併（老師手動操作優先於學生自動簽到）。
- **嚴格 `@gms.ndhu.edu.tw` 登入**：Google OAuth 搭配 PostgreSQL RLS 網域檢查。
- **防作弊機制**：動態旋轉 HMAC 6 碼／QR Code（Token）、GPS 地理圍欄、單一裝置鎖定（含老師核發一次性 Permission 例外碼）。
- **減輕老師操作**：依台北時間課表自動選課、支援自動/手動開放、簽到/簽退模式切換、單頁式 Global + Local 覆寫設定矩陣、Roster List 手動點名與 CSV 匯出。

## 本機開發
```bash
npm install
npm test
npm run dev
```
