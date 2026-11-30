import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Clock,
  Download,
  KeyRound,
  MapPin,
  Maximize2,
  Play,
  RefreshCw,
  Search,
  Square,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  WifiOff,
} from 'lucide-react';
import { ClassroomMap } from '../components/ClassroomMap';
import { generateRotatingCode, windowIndex } from '../lib/crypto';
import { localDb } from '../lib/db';
import { autoSelectCourse, shouldAutoOpenCourse } from '../lib/schedule';
import { resolveCourseSettings } from '../lib/settings';
import {
  addUnlistedStudentToRoster,
  closeSession,
  issueDevicePermission,
  openOrResumeSession,
  recordTeacherAction,
  toggleCourseSessionFlag,
  toggleStudentDropped,
  updateCourseLocation,
} from '../services/rollcallService';
import { pullAttendanceFromCloud, pushCourseAndSessionToCloud } from '../services/cloudSync';
import { isSupabaseConfigured } from '../services/supabase';
import type {
  AttendanceAction,
  AttendanceRecord,
  Course,
  DevicePermission,
  RollcallSession,
  RollcallSettings,
  SessionPhase,
} from '../types';

interface Props {
  courses: Course[];
  globalSettings: RollcallSettings;
  online: boolean;
  onRefreshSync: () => void;
}

export function TeacherDashboard({ courses, globalSettings, online, onRefreshSync }: Props) {
  const autoMatch = useMemo(
    () => autoSelectCourse(courses, globalSettings, Date.now()),
    [courses, globalSettings]
  );

  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [phase, setPhase] = useState<SessionPhase>('checkin');
  const [session, setSession] = useState<RollcallSession | null>(null);
  const [qrUrl, setQrUrl] = useState<string>('');
  const [rotatingCode, setRotatingCode] = useState<string>('------');
  const [secondsLeft, setSecondsLeft] = useState<number>(20);
  const [attendanceMap, setAttendanceMap] = useState<Record<string, AttendanceRecord>>({});
  const [permission, setPermission] = useState<DevicePermission | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unmarked' | 'present' | 'late' | 'excused' | 'dropped'>('all');
  const [fullscreenQr, setFullscreenQr] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? autoMatch?.course ?? courses[0] ?? null,
    [courses, selectedCourseId, autoMatch]
  );

  useEffect(() => {
    if (!selectedCourseId && autoMatch?.course) {
      setSelectedCourseId(autoMatch.course.id);
    } else if (!selectedCourseId && courses[0]) {
      setSelectedCourseId(courses[0].id);
    }
  }, [autoMatch, courses, selectedCourseId]);

  const effectiveSettings = useMemo(
    () => (selectedCourse ? resolveCourseSettings(globalSettings, selectedCourse.localOverrides) : globalSettings),
    [selectedCourse, globalSettings]
  );

  // Sync phase default when course attendanceMode changes
  useEffect(() => {
    if (effectiveSettings.attendanceMode === 'checkout_only') setPhase('checkout');
    else setPhase('checkin');
  }, [selectedCourse?.id, effectiveSettings.attendanceMode]);

  // Load or auto-open session for selected course + phase
  const loadSessionAndAttendance = async (course: Course, targetPhase: SessionPhase) => {
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    let sess = await localDb.sessions
      .where('courseId')
      .equals(course.id)
      .filter((s) => s.sessionDate === today && s.phase === targetPhase)
      .first();

    if (!sess && shouldAutoOpenCourse(course, globalSettings, Date.now())) {
      sess = await openOrResumeSession(course, targetPhase, globalSettings);
    }

    setSession(sess ?? null);
    if (sess) {
      await pullAttendanceFromCloud(sess.id);
      const rows = await localDb.attendance.where('sessionId').equals(sess.id).toArray();
      const map: Record<string, AttendanceRecord> = {};
      rows.forEach((r) => {
        map[r.sid] = r;
      });
      setAttendanceMap(map);
    } else {
      setAttendanceMap({});
    }
  };

  useEffect(() => {
    if (!selectedCourse) return;
    void loadSessionAndAttendance(selectedCourse, phase);
    const id = setInterval(() => {
      void loadSessionAndAttendance(selectedCourse, phase);
    }, 3000);
    return () => clearInterval(id);
  }, [selectedCourse?.id, phase]);

  // Rotating QR + 6-char code + Screen Wake Lock
  useEffect(() => {
    if (!session || session.status !== 'open') {
      setQrUrl('');
      setRotatingCode('------');
      return;
    }

    let wakeLock: WakeLockSentinel | null = null;
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').then((wl) => {
        wakeLock = wl;
      }).catch(() => {});
    }

    const tick = async () => {
      const now = Date.now();
      const w = windowIndex(now, session.openedAtMs, session.rotateSec);
      const code = await generateRotatingCode(session.id, session.phase, session.secret, w);
      setRotatingCode(code);

      const elapsed = Math.floor((now - session.openedAtMs) / 1000);
      const rem = session.rotateSec > 0 ? session.rotateSec - (elapsed % session.rotateSec) : 0;
      setSecondsLeft(rem);

      const studentLink = `${window.location.origin}${window.location.pathname}?view=student&s=${encodeURIComponent(session.id)}&k=${encodeURIComponent(code)}`;
      const dataUrl = await QRCode.toDataURL(studentLink, { width: fullscreenQr ? 360 : 220, margin: 1 });
      setQrUrl(dataUrl);
    };

    void tick();
    const timer = setInterval(() => void tick(), 1000);
    return () => {
      clearInterval(timer);
      wakeLock?.release().catch(() => {});
    };
  }, [session?.id, session?.status, session?.rotateSec, fullscreenQr]);

  const handleStart = async () => {
    if (!selectedCourse) return;
    const s = await openOrResumeSession(selectedCourse, phase, globalSettings);
    setSession(s);
    if (isSupabaseConfigured) {
      const err = await pushCourseAndSessionToCloud(selectedCourse, s);
      setCloudError(err);
    }
    onRefreshSync();
  };

  const handleClose = async () => {
    if (!session) return;
    await closeSession(session.id);
    setSession({ ...session, status: 'closed' });
  };

  const handleManualMark = async (sid: string, action: AttendanceAction) => {
    if (!selectedCourse) return;
    const activeSession = session ?? (await openOrResumeSession(selectedCourse, phase, globalSettings));
    if (!session) setSession(activeSession);
    const updated = await recordTeacherAction(activeSession, sid, action);
    if (updated) {
      setAttendanceMap((prev) => ({ ...prev, [sid]: updated }));
    }
    onRefreshSync();
  };

  const handleIssuePermission = async () => {
    if (!session) return;
    const p = await issueDevicePermission(session.id);
    setPermission(p);
  };

  const handleToggleFlag = async (field: 'gpsRequired' | 'allowUnlisted', nextVal: boolean) => {
    if (!selectedCourse) return;
    const updatedSession = await toggleCourseSessionFlag(selectedCourse, session, globalSettings, field, nextVal);
    if (updatedSession) setSession(updatedSession);
    onRefreshSync();
  };

  const handleMapLocationChange = async (lat: number, lng: number) => {
    if (!selectedCourse) return;
    const updatedSession = await updateCourseLocation(selectedCourse, session, lat, lng);
    if (updatedSession) setSession(updatedSession);
    onRefreshSync();
  };

  const handleToggleDropped = async (sid: string, dropped: boolean) => {
    if (!selectedCourse) return;
    await toggleStudentDropped(selectedCourse, sid, dropped);
    onRefreshSync();
  };

  const handleAddUnlisted = async (sid: string) => {
    if (!selectedCourse) return;
    await addUnlistedStudentToRoster(selectedCourse, sid);
    onRefreshSync();
  };

  const handleDownloadSessionCsv = () => {
    if (!selectedCourse) return;
    const headers = ['學號', '姓名', '狀態', '來源', '時間'];
    const statusLabel = (s?: AttendanceRecord['status']) =>
      s === 'present' ? '準時' : s === 'late' ? '遲到' : s === 'excused' ? '請假' : s === 'absent' ? '未到' : s === 'cancelled' ? '已取消' : '未簽到';
    const rows = selectedCourse.roster.map((st) => {
      if (st.dropped) return [st.sid, st.name, '退選', '-', '-'];
      const rec = attendanceMap[st.sid];
      return [
        st.sid,
        st.name,
        statusLabel(rec?.status),
        rec ? (rec.markedBy === 'teacher' ? '老師' : '學生掃碼') : '-',
        rec ? new Date(rec.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }) : '-',
      ];
    });
    const unlistedRows = unlistedCheckins.map((u) => [
      u.sid,
      '(非名冊)',
      statusLabel(u.status),
      '學生掃碼',
      new Date(u.updatedAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }),
    ]);
    const csv = '\uFEFF' + [headers, ...rows, ...unlistedRows].map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const dateStr = session?.sessionDate ?? new Date().toISOString().slice(0, 10);
    a.download = `${selectedCourse.code}_${dateStr}_${phase}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredRoster = useMemo(() => {
    if (!selectedCourse) return [];
    const q = search.trim().toLowerCase();
    return selectedCourse.roster.filter((st) => {
      const rec = attendanceMap[st.sid];
      const matchesQ = !q || st.sid.toLowerCase().includes(q) || st.name.toLowerCase().includes(q);
      if (!matchesQ) return false;
      if (filter === 'dropped') return Boolean(st.dropped);
      if (st.dropped) return false;
      if (filter === 'unmarked') return !rec || rec.status === 'cancelled' || rec.status === 'absent';
      if (filter === 'present') return rec?.status === 'present';
      if (filter === 'late') return rec?.status === 'late';
      if (filter === 'excused') return rec?.status === 'excused';
      return true;
    });
  }, [selectedCourse, attendanceMap, search, filter]);

  const unlistedCheckins = useMemo(() => {
    if (!selectedCourse) return [];
    const rosterSids = new Set(selectedCourse.roster.map((r) => r.sid));
    return Object.values(attendanceMap).filter((rec) => !rosterSids.has(rec.sid));
  }, [selectedCourse, attendanceMap]);

  const stats = useMemo(() => {
    const activeRoster = (selectedCourse?.roster ?? []).filter((s) => !s.dropped);
    const total = activeRoster.length;
    const activeSids = new Set(activeRoster.map((s) => s.sid));
    let present = 0;
    let late = 0;
    let excused = 0;
    Object.values(attendanceMap).forEach((r) => {
      if (!activeSids.has(r.sid)) return;
      if (r.status === 'present') present++;
      else if (r.status === 'late') late++;
      else if (r.status === 'excused') excused++;
    });
    return { total, present, late, excused, attended: present + late };
  }, [selectedCourse, attendanceMap]);

  if (!selectedCourse) {
    return <div className="card">尚無課程，請先至「整合設定與名冊」新增課程。</div>;
  }

  return (
    <div>
      {!online && (
        <div className="alert alert-warning">
          <span>
            <WifiOff size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            <strong>本地離線模式運作中：</strong> 您仍可正常切換課程並使用 Roster List 手動點名，恢復網路後將自動無衝突同步至雲端。
          </span>
        </div>
      )}

      {cloudError && (
        <div className="alert alert-danger">
          <span>
            <strong>雲端同步提醒：</strong> {cloudError}
          </span>
          <button className="btn btn-sm" onClick={() => setCloudError(null)}>關閉</button>
        </div>
      )}

      {/* Course selector bar with auto-select badge */}
      <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ fontWeight: 700 }}>目前課程：</label>
          <select
            className="select"
            value={selectedCourse.id}
            onChange={(e) => setSelectedCourseId(e.target.value)}
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} {c.name} ({c.roomName})
              </option>
            ))}
          </select>

          {autoMatch?.course.id === selectedCourse.id && (
            <span className="badge badge-green">
              <Clock size={12} />
              {autoMatch.reason === 'in_class' ? '依課表時間自動選擇（上課中）' : `即將上課（${autoMatch.minutesDelta} 分後）`}
            </span>
          )}

          <span className="badge badge-blue">
            {effectiveSettings.openMode === 'auto' ? '自動開放點名' : '手動開放點名'}
          </span>

          <button
            type="button"
            className={`btn btn-sm ${effectiveSettings.gpsRequired ? 'btn-primary' : ''}`}
            onClick={() => handleToggleFlag('gpsRequired', !effectiveSettings.gpsRequired)}
            title="點擊即時開啟或關閉本課程 GPS 圍欄"
          >
            <MapPin size={13} /> GPS：{effectiveSettings.gpsRequired ? `開啟 (${effectiveSettings.gpsRadiusM}m)` : '關閉'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowMap((v) => !v)}
          >
            {showMap ? '隱藏地圖' : '查看 / 設定地圖'}
          </button>

          <button
            type="button"
            className={`btn btn-sm ${effectiveSettings.allowUnlisted ? 'btn-primary' : ''}`}
            onClick={() => handleToggleFlag('allowUnlisted', !effectiveSettings.allowUnlisted)}
            title="加選期間可允許不在名冊內的東華學生點名"
          >
            <UserPlus size={13} /> 加選期（非名冊點名）：{effectiveSettings.allowUnlisted ? '允許' : '禁止'}
          </button>
        </div>

        {/* Check-in / Check-out phase selector */}
        <div style={{ display: 'flex', gap: 6 }}>
          {effectiveSettings.attendanceMode === 'both' ? (
            <>
              <button
                className={`btn btn-sm ${phase === 'checkin' ? 'btn-primary' : ''}`}
                onClick={() => setPhase('checkin')}
              >
                簽到（Check-in）
              </button>
              <button
                className={`btn btn-sm ${phase === 'checkout' ? 'btn-primary' : ''}`}
                onClick={() => setPhase('checkout')}
              >
                簽退（Check-out）
              </button>
            </>
          ) : (
            <span className="badge badge-blue">
              模式：{effectiveSettings.attendanceMode === 'checkin_only' ? '僅簽到' : '僅簽退'}
            </span>
          )}
        </div>

        {showMap && (
          <div style={{ width: '100%', paddingTop: 10, borderTop: '1px solid var(--border)' }}>
            <ClassroomMap
              lat={selectedCourse.gpsLat}
              lng={selectedCourse.gpsLng}
              radiusM={effectiveSettings.gpsRadiusM}
              enabled={effectiveSettings.gpsRequired}
              onChangeLocation={handleMapLocationChange}
            />
          </div>
        )}
      </div>

      <div className={fullscreenQr ? '' : 'grid-2'}>
        {/* Left: QR / 6-char Token & Device Permission */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>
              {phase === 'checkin' ? '簽到驗證碼（Token）' : '簽退驗證碼（Token）'}
            </h3>
            <div style={{ display: 'flex', gap: 6 }}>
              {session?.status === 'open' && (
                <button className="btn btn-sm" onClick={() => setFullscreenQr((v) => !v)}>
                  <Maximize2 size={14} /> {fullscreenQr ? '縮小' : '投影放大'}
                </button>
              )}
              {session?.status === 'open' ? (
                <button className="btn btn-sm btn-danger" onClick={handleClose}>
                  <Square size={14} /> 結束點名
                </button>
              ) : (
                <button className="btn btn-sm btn-primary" onClick={handleStart}>
                  <Play size={14} /> {session ? '重新開放' : '開始點名'}
                </button>
              )}
            </div>
          </div>

          {session?.status === 'open' ? (
            <div className="qr-box">
              {qrUrl && <img src={qrUrl} alt="Rollcall QR" style={{ maxWidth: '100%' }} />}
              <div className="code-display">{rotatingCode}</div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                <RefreshCw size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                每 {session.rotateSec} 秒自動更換（剩餘 {secondsLeft} 秒）
              </div>
              <div style={{ marginTop: 10, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                學生登入 <code>@gms.ndhu.edu.tw</code> 後掃碼或輸入 6 碼即自動對應本課程
              </div>
            </div>
          ) : (
            <div style={{ padding: '28px 12px', textAlign: 'center', color: 'var(--text-muted)' }}>
              目前尚未開放點名。點擊上方「開始點名」產生動態 QR 與 6 碼，或直接於右側 Roster List 手動點名。
            </div>
          )}

          {/* Teacher 1-Device Permission Override */}
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>
                <KeyRound size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                借用裝置例外授權（1 Device = 1 次）
              </span>
              <button
                className="btn btn-sm"
                disabled={!session || session.status !== 'open'}
                onClick={handleIssuePermission}
              >
                核發單次 Permission
              </button>
            </div>
            {permission && (
              <div className="alert alert-info" style={{ marginTop: 8, marginBottom: 0 }}>
                <span>
                  單次授權碼：<strong style={{ fontSize: '1.1rem', letterSpacing: '0.15em' }}>{permission.code}</strong>（10 分鐘內有效）
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right: Interactive Roster List */}
        {!fullscreenQr && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Users size={18} />
                <h3 style={{ margin: 0 }}>學生名冊點名（Roster List）</h3>
                <span className="badge badge-green">
                  <CheckCircle2 size={12} /> 已到 {stats.attended} / {stats.total}
                </span>
                {stats.late > 0 && <span className="badge badge-amber">遲到 {stats.late}</span>}
                {stats.excused > 0 && <span className="badge badge-blue">請假 {stats.excused}</span>}
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative' }}>
                  <Search size={14} style={{ position: 'absolute', left: 9, top: 10, color: 'var(--text-muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 28, width: 170 }}
                    placeholder="搜尋學號或姓名..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select className="select" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
                  <option value="all">全部 ({stats.total})</option>
                  <option value="unmarked">未點名</option>
                  <option value="present">準時</option>
                  <option value="late">遲到</option>
                  <option value="excused">請假</option>
                  <option value="dropped">已退選</option>
                </select>
                <button className="btn btn-sm" onClick={handleDownloadSessionCsv} title="下載本次點名名單 CSV">
                  <Download size={14} /> 下載點名 CSV
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>學號</th>
                    <th>姓名</th>
                    <th>狀態</th>
                    <th>來源</th>
                    <th>老師手動操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map((st) => {
                    const rec = attendanceMap[st.sid];
                    return (
                      <tr key={st.sid} style={st.dropped ? { opacity: 0.55, background: 'var(--surface-muted)' } : undefined}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{st.sid}</td>
                        <td>
                          {st.name}
                          {st.dropped && <span className="badge badge-gray" style={{ marginLeft: 6 }}>已退選</span>}
                        </td>
                        <td>
                          {st.dropped ? (
                            <span className="badge badge-gray">退選</span>
                          ) : (
                            <>
                              {!rec && <span className="badge badge-gray">未簽到</span>}
                              {rec?.status === 'present' && <span className="badge badge-green">準時</span>}
                              {rec?.status === 'late' && <span className="badge badge-amber">遲到</span>}
                              {rec?.status === 'excused' && <span className="badge badge-blue">請假</span>}
                              {rec?.status === 'absent' && <span className="badge badge-red">未到</span>}
                              {rec?.status === 'cancelled' && <span className="badge badge-gray">已取消</span>}
                            </>
                          )}
                        </td>
                        <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {rec ? (rec.markedBy === 'teacher' ? '老師' : '學生掃碼') : '-'}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {!st.dropped && (
                              <>
                                <button className="btn btn-sm" onClick={() => handleManualMark(st.sid, 'present')}>
                                  準時
                                </button>
                                <button className="btn btn-sm" onClick={() => handleManualMark(st.sid, 'late')}>
                                  遲到
                                </button>
                                <button className="btn btn-sm" onClick={() => handleManualMark(st.sid, 'excused')}>
                                  請假
                                </button>
                                <button className="btn btn-sm" onClick={() => handleManualMark(st.sid, 'absent')}>
                                  未到
                                </button>
                              </>
                            )}
                            <button
                              className="btn btn-sm"
                              onClick={() => handleToggleDropped(st.sid, !st.dropped)}
                              title={st.dropped ? '恢復修課' : '標記為退選'}
                            >
                              {st.dropped ? <><UserCheck size={12} /> 恢復</> : <><UserX size={12} /> 退選</>}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {unlistedCheckins.length > 0 && (
              <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <h4 style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <UserPlus size={15} /> 非名冊已簽到（加選期暫存，共 {unlistedCheckins.length} 人）
                </h4>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {unlistedCheckins.map((u) => (
                    <div key={u.sid} className="badge badge-blue" style={{ padding: '4px 10px', gap: 8 }}>
                      <span style={{ fontFamily: 'monospace' }}>{u.sid}</span>
                      <span>({u.status === 'late' ? '遲到' : '準時'})</span>
                      <button className="btn btn-sm" onClick={() => handleAddUnlisted(u.sid)}>
                        + 加入正式名冊
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
