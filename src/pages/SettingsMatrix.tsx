import { useState } from 'react';
import { Globe, MapPin, RotateCcw, Upload } from 'lucide-react';
import { localDb } from '../lib/db';
import { normSid } from '../lib/crypto';
import {
  clearCourseOverride,
  isFieldOverridden,
  resolveCourseSettings,
  setCourseOverride,
} from '../lib/settings';
import { applyGlobalToAllCourses, saveGlobalSettings } from '../services/rollcallService';
import type { AttendanceMode, Course, OpenMode, RollcallSettings } from '../types';

interface Props {
  courses: Course[];
  globalSettings: RollcallSettings;
  onReload: () => Promise<void>;
}

export function SettingsMatrix({ courses, globalSettings, onReload }: Props) {
  const [globalDraft, setGlobalDraft] = useState<RollcallSettings>(globalSettings);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [importCourseId, setImportCourseId] = useState<string>('');
  const [rosterText, setRosterText] = useState<string>('');

  const handleSaveGlobal = async (applyAll: boolean) => {
    await saveGlobalSettings(globalDraft);
    if (applyAll) {
      await applyGlobalToAllCourses(true);
    }
    await onReload();
    setStatusMsg(applyAll ? '已儲存全域設定並套用至全部課程（已清除局部覆寫）。' : '已儲存全域設定（未覆寫欄位已同步更新）。');
  };

  const handleOverride = async <K extends keyof RollcallSettings>(
    course: Course,
    field: K,
    value: RollcallSettings[K]
  ) => {
    const nextOverrides = setCourseOverride(globalSettings, course.localOverrides, field, value);
    await localDb.courses.put({ ...course, localOverrides: nextOverrides });
    await onReload();
  };

  const handleResetField = async <K extends keyof RollcallSettings>(course: Course, field: K) => {
    const nextOverrides = clearCourseOverride(course.localOverrides, field);
    await localDb.courses.put({ ...course, localOverrides: nextOverrides });
    await onReload();
  };

  const handleCaptureGps = (course: Course) => {
    if (!navigator.geolocation) {
      setStatusMsg('此瀏覽器不支援定位功能。');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await localDb.courses.put({
          ...course,
          gpsLat: Number(pos.coords.latitude.toFixed(6)),
          gpsLng: Number(pos.coords.longitude.toFixed(6)),
        });
        await onReload();
        setStatusMsg(`已更新「${course.name}」教室座標。`);
      },
      () => setStatusMsg('無法取得 GPS 位置，請確認瀏覽器定位權限。')
    );
  };

  const handleImportRoster = async () => {
    const target = courses.find((c) => c.id === importCourseId);
    if (!target || !rosterText.trim()) return;
    const rows = rosterText
      .split(/\r?\n/)
      .map((line) => line.split(/[,\t]/).map((s) => s.trim()))
      .filter((cols) => cols[0]);
    const parsed = rows.map((cols) => {
      const sid = normSid(cols[0]);
      return {
        sid,
        name: cols[1] ?? '',
        email: cols[2] || `${sid.toLowerCase()}@gms.ndhu.edu.tw`,
      };
    });
    await localDb.courses.put({ ...target, roster: parsed });
    setRosterText('');
    setImportCourseId('');
    await onReload();
    setStatusMsg(`已匯入 ${parsed.length} 位學生至「${target.name}」。`);
  };

  return (
    <div>
      {statusMsg && (
        <div className="alert alert-success">
          <span>{statusMsg}</span>
          <button className="btn btn-sm" onClick={() => setStatusMsg('')}>關閉</button>
        </div>
      )}

      {/* Global Settings Card */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Globe size={18} /> Global 全域預設設定
            </h3>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              所有課程預設繼承此區設定；下方表格中任何單一課程的修改皆會成為 Local 覆寫。
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={() => handleSaveGlobal(false)}>
              儲存全域設定
            </button>
            <button className="btn" onClick={() => handleSaveGlobal(true)}>
              套用到全部課程（覆蓋局部設定）
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>開放方式</div>
            <select
              className="select"
              style={{ width: '100%' }}
              value={globalDraft.openMode}
              onChange={(e) => setGlobalDraft({ ...globalDraft, openMode: e.target.value as OpenMode })}
            >
              <option value="manual">手動開放</option>
              <option value="auto">依課表自動開放</option>
            </select>
          </label>

          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>簽到 / 簽退模式</div>
            <select
              className="select"
              style={{ width: '100%' }}
              value={globalDraft.attendanceMode}
              onChange={(e) => setGlobalDraft({ ...globalDraft, attendanceMode: e.target.value as AttendanceMode })}
            >
              <option value="checkin_only">僅簽到</option>
              <option value="checkout_only">僅簽退</option>
              <option value="both">簽到 + 簽退</option>
            </select>
          </label>

          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>開放分鐘（0=至半夜）</div>
            <input
              type="number"
              className="input"
              style={{ width: '100%' }}
              value={globalDraft.durationMin}
              onChange={(e) => setGlobalDraft({ ...globalDraft, durationMin: Number(e.target.value) })}
            />
          </label>

          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>遲到門檻（分鐘）</div>
            <input
              type="number"
              className="input"
              style={{ width: '100%' }}
              value={globalDraft.lateAfterMin}
              onChange={(e) => setGlobalDraft({ ...globalDraft, lateAfterMin: Number(e.target.value) })}
            />
          </label>

          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>QR 輪替秒數</div>
            <input
              type="number"
              className="input"
              style={{ width: '100%' }}
              value={globalDraft.rotateSec}
              onChange={(e) => setGlobalDraft({ ...globalDraft, rotateSec: Number(e.target.value) })}
            />
          </label>

          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>GPS 圍欄驗證</div>
            <select
              className="select"
              style={{ width: '100%' }}
              value={globalDraft.gpsRequired ? 'on' : 'off'}
              onChange={(e) => setGlobalDraft({ ...globalDraft, gpsRequired: e.target.value === 'on' })}
            >
              <option value="on">嚴格開啟</option>
              <option value="off">關閉</option>
            </select>
          </label>

          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>GPS 半徑（公尺）</div>
            <input
              type="number"
              className="input"
              style={{ width: '100%' }}
              value={globalDraft.gpsRadiusM}
              onChange={(e) => setGlobalDraft({ ...globalDraft, gpsRadiusM: Number(e.target.value) })}
            />
          </label>

          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>單一裝置鎖定</div>
            <select
              className="select"
              style={{ width: '100%' }}
              value={globalDraft.deviceLockEnabled ? 'on' : 'off'}
              onChange={(e) => setGlobalDraft({ ...globalDraft, deviceLockEnabled: e.target.value === 'on' })}
            >
              <option value="on">開啟（1 裝置 1 次）</option>
              <option value="off">關閉</option>
            </select>
          </label>

          <label>
            <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>加選期（非名冊點名）</div>
            <select
              className="select"
              style={{ width: '100%' }}
              value={globalDraft.allowUnlisted ? 'on' : 'off'}
              onChange={(e) => setGlobalDraft({ ...globalDraft, allowUnlisted: e.target.value === 'on' })}
            >
              <option value="off">僅限名冊內學生</option>
              <option value="on">允許非名冊點名</option>
            </select>
          </label>
        </div>
      </div>

      {/* Unified Per-Course Matrix Table */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>所有課程設定總覽（Local 可直接覆寫 Global）</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>課程</th>
                <th>開放方式</th>
                <th>簽到/簽退</th>
                <th>開放(分)</th>
                <th>遲到(分)</th>
                <th>GPS 檢查</th>
                <th>半徑(m)</th>
                <th>裝置鎖</th>
                <th>教室座標 & 名冊</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((c) => {
                const eff = resolveCourseSettings(globalSettings, c.localOverrides);
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.code}</strong> {c.name}
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {c.roomName} · 名冊 {c.roster.length} 人
                      </div>
                    </td>

                    <td className={isFieldOverridden(c, 'openMode') ? 'cell-override' : ''}>
                      <select
                        className="select"
                        value={eff.openMode}
                        onChange={(e) => handleOverride(c, 'openMode', e.target.value as OpenMode)}
                      >
                        <option value="manual">手動</option>
                        <option value="auto">自動</option>
                      </select>
                      {isFieldOverridden(c, 'openMode') && (
                        <button className="btn btn-sm" style={{ marginLeft: 4 }} title="重設為 Global" onClick={() => handleResetField(c, 'openMode')}>
                          <RotateCcw size={11} />
                        </button>
                      )}
                    </td>

                    <td className={isFieldOverridden(c, 'attendanceMode') ? 'cell-override' : ''}>
                      <select
                        className="select"
                        value={eff.attendanceMode}
                        onChange={(e) => handleOverride(c, 'attendanceMode', e.target.value as AttendanceMode)}
                      >
                        <option value="checkin_only">僅簽到</option>
                        <option value="checkout_only">僅簽退</option>
                        <option value="both">簽到+簽退</option>
                      </select>
                      {isFieldOverridden(c, 'attendanceMode') && (
                        <button className="btn btn-sm" style={{ marginLeft: 4 }} title="重設為 Global" onClick={() => handleResetField(c, 'attendanceMode')}>
                          <RotateCcw size={11} />
                        </button>
                      )}
                    </td>

                    <td className={isFieldOverridden(c, 'durationMin') ? 'cell-override' : ''}>
                      <input
                        type="number"
                        className="input"
                        style={{ width: 68 }}
                        value={eff.durationMin}
                        onChange={(e) => handleOverride(c, 'durationMin', Number(e.target.value))}
                      />
                    </td>

                    <td className={isFieldOverridden(c, 'lateAfterMin') ? 'cell-override' : ''}>
                      <input
                        type="number"
                        className="input"
                        style={{ width: 68 }}
                        value={eff.lateAfterMin}
                        onChange={(e) => handleOverride(c, 'lateAfterMin', Number(e.target.value))}
                      />
                    </td>

                    <td className={isFieldOverridden(c, 'gpsRequired') ? 'cell-override' : ''}>
                      <select
                        className="select"
                        value={eff.gpsRequired ? 'on' : 'off'}
                        onChange={(e) => handleOverride(c, 'gpsRequired', e.target.value === 'on')}
                      >
                        <option value="on">開啟</option>
                        <option value="off">關閉</option>
                      </select>
                    </td>

                    <td className={isFieldOverridden(c, 'gpsRadiusM') ? 'cell-override' : ''}>
                      <input
                        type="number"
                        className="input"
                        style={{ width: 72 }}
                        value={eff.gpsRadiusM}
                        onChange={(e) => handleOverride(c, 'gpsRadiusM', Number(e.target.value))}
                      />
                    </td>

                    <td className={isFieldOverridden(c, 'deviceLockEnabled') ? 'cell-override' : ''}>
                      <select
                        className="select"
                        value={eff.deviceLockEnabled ? 'on' : 'off'}
                        onChange={(e) => handleOverride(c, 'deviceLockEnabled', e.target.value === 'on')}
                      >
                        <option value="on">鎖定</option>
                        <option value="off">關閉</option>
                      </select>
                    </td>

                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <button className="btn btn-sm" onClick={() => handleCaptureGps(c)}>
                          <MapPin size={12} /> 更新座標
                        </button>
                        <button className="btn btn-sm" onClick={() => setImportCourseId(c.id)}>
                          <Upload size={12} /> 匯入名冊
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick CSV Roster Import Modal/Panel */}
      {importCourseId && (
        <div className="card">
          <h4 style={{ marginTop: 0 }}>匯入學生名冊（貼上 CSV 或 Excel 複製內容：學號,姓名,Email）</h4>
          <textarea
            className="input"
            rows={5}
            style={{ width: '100%', fontFamily: 'monospace' }}
            placeholder={'411221001,陳小明,411221001@gms.ndhu.edu.tw\n411221002,林美玲'}
            value={rosterText}
            onChange={(e) => setRosterText(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn btn-primary" onClick={handleImportRoster}>確認匯入</button>
            <button className="btn" onClick={() => setImportCourseId('')}>取消</button>
          </div>
        </div>
      )}
    </div>
  );
}
