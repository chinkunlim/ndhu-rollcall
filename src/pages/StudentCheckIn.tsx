import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, LogIn, LogOut, MapPin, ShieldAlert } from 'lucide-react';
import { localDb } from '../lib/db';
import { detectInAppBrowser, getOrCreateDeviceId } from '../lib/device';
import type { GeoPoint } from '../lib/geo';
import { fetchOpenSessionsFromCloud } from '../services/cloudSync';
import { submitStudentCheckIn, type StudentCheckInResult } from '../services/rollcallService';
import {
  getVerifiedNdhuUser,
  isSupabaseConfigured,
  onNdhuAuthChange,
  signInWithNdhuGoogle,
  signOutGoogle,
} from '../services/supabase';
import type { RollcallSession } from '../types';

interface Props {
  initialSessionId?: string;
  initialCode?: string;
}

export function StudentCheckIn({ initialSessionId = '', initialCode = '' }: Props) {
  const inApp = detectInAppBrowser(typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const [studentEmail, setStudentEmail] = useState<string>('411221001@gms.ndhu.edu.tw');
  const [authUser, setAuthUser] = useState<{ id: string; email: string } | null>(null);
  const [code, setCode] = useState<string>(initialCode);
  const [permissionCode, setPermissionCode] = useState<string>('');
  const [openSessions, setOpenSessions] = useState<RollcallSession[]>([]);
  const [geo, setGeo] = useState<GeoPoint | null>(null);
  const [geoStatus, setGeoStatus] = useState<string>('尚未取得定位');
  const [result, setResult] = useState<StudentCheckInResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void getVerifiedNdhuUser().then((u) => {
      setAuthUser(u);
      if (u) setStudentEmail(u.email);
    });
    const unsub = onNdhuAuthChange((u) => {
      setAuthUser(u);
      if (u) setStudentEmail(u.email);
    });
    return unsub;
  }, []);

  const loadOpen = async () => {
    const now = Date.now();
    const [localAll, cloudAll] = await Promise.all([
      localDb.sessions.where('status').equals('open').toArray(),
      fetchOpenSessionsFromCloud(initialSessionId || undefined),
    ]);
    const mergedMap = new Map<string, RollcallSession>();
    localAll.forEach((s) => mergedMap.set(s.id, s));
    cloudAll.forEach((s) => mergedMap.set(s.id, s));
    const valid = Array.from(mergedMap.values()).filter((s) => s.closesAtMs > now);
    setOpenSessions(valid);
  };

  useEffect(() => {
    void loadOpen();
  }, [initialSessionId, authUser?.id]);

  const requestGeo = () => {
    if (!navigator.geolocation) {
      setGeoStatus('此瀏覽器不支援 GPS 定位');
      return;
    }
    setGeoStatus('定位中...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: pos.coords.accuracy,
        });
        setGeoStatus(`已定位（誤差 ±${Math.round(pos.coords.accuracy)} 公尺）`);
      },
      () => {
        setGeoStatus('無法取得 GPS，請允許瀏覽器定位權限');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  useEffect(() => {
    requestGeo();
  }, []);

  const targetSession =
    openSessions.find((s) => s.id === initialSessionId) ?? openSessions[0] ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetSession) {
      setResult({ ok: false, message: '目前沒有正在開放中的點名場次。' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitStudentCheckIn({
        session: targetSession,
        email: studentEmail,
        code,
        source: initialCode ? 'qr' : 'code',
        deviceId: getOrCreateDeviceId(),
        studentGeo: geo,
        permissionCode,
      });
      setResult(res);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 480, margin: '0 auto' }}>
      {inApp.isInApp && (
        <div className="alert alert-warning">
          <span>
            <AlertTriangle size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            偵測到您正使用 <strong>{inApp.appName}</strong> 內建瀏覽器，Google 登入與 GPS 可能會失敗，請點選右上角「以 Safari / Chrome 開啟」。
          </span>
        </div>
      )}

      <div className="card">
        <h2 style={{ marginTop: 0 }}>學生課堂簽到 / 簽退</h2>

        {/* Google OAuth or Demo Email Switcher */}
        <div style={{ marginBottom: 14, padding: 12, background: 'var(--surface-muted)', borderRadius: 10 }}>
          {isSupabaseConfigured ? (
            authUser ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                  已登入東華帳號：<code>{authUser.email}</code>
                </span>
                <button type="button" className="btn btn-sm" onClick={() => void signOutGoogle()}>
                  登出
                </button>
              </div>
            ) : (
              <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => void signInWithNdhuGoogle()}>
                <LogIn size={16} /> 使用東華帳號 (@gms.ndhu.edu.tw) 登入
              </button>
            )
          ) : (
            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, marginBottom: 6, color: 'var(--text-muted)' }}>
                本機預覽帳號（正式版為 Google OAuth @gms.ndhu.edu.tw）
              </div>
              <input
                className="input"
                style={{ width: '100%' }}
                value={studentEmail}
                onChange={(e) => setStudentEmail(e.target.value)}
                placeholder="學號@gms.ndhu.edu.tw"
              />
            </div>
          )}
        </div>

        {/* Auto-matched Course */}
        {isSupabaseConfigured && !authUser ? (
          <div className="alert alert-info">
            <span>請先點擊上方按鈕使用 <strong>@gms.ndhu.edu.tw</strong> 登入，登入後將自動載入點名場次。</span>
          </div>
        ) : targetSession ? (
          <div className="alert alert-info">
            <span>
              自動對應課程：<strong>{targetSession.courseName}</strong>（
              {targetSession.phase === 'checkin' ? '簽到' : '簽退'}）
            </span>
          </div>
        ) : (
          <div className="alert alert-warning">
            <span>目前尚無開放中的課程場次，請確認老師已在電腦端登入並按下「開始點名」。</span>
            <button type="button" className="btn btn-sm" onClick={() => void loadOpen()}>
              重新整理
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <label style={{ display: 'block', marginBottom: 12 }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 4 }}>6 碼點名驗證碼（Token）</div>
            <input
              className="input"
              style={{ width: '100%', fontSize: '1.3rem', letterSpacing: '0.2em', textTransform: 'uppercase', fontFamily: 'monospace' }}
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="例如 A2B3C4"
              required
            />
          </label>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, fontSize: '0.85rem' }}>
            <span>
              <MapPin size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              {geoStatus}
            </span>
            <button type="button" className="btn btn-sm" onClick={requestGeo}>重新定位</button>
          </div>

          {result?.reason === 'device_locked' && (
            <label style={{ display: 'block', marginBottom: 12 }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 4, color: 'var(--warning)' }}>
                <KeyRound size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                裝置例外授權碼（向老師索取）
              </div>
              <input
                className="input"
                style={{ width: '100%', letterSpacing: '0.15em', textTransform: 'uppercase', fontFamily: 'monospace' }}
                value={permissionCode}
                onChange={(e) => setPermissionCode(e.target.value.toUpperCase())}
                placeholder="輸入老師核發的 6 碼授權碼"
              />
            </label>
          )}

          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={submitting || !targetSession}>
            {submitting ? '驗證中...' : '送出點名'}
          </button>
        </form>

        {result && (
          <div className={`alert ${result.ok ? 'alert-success' : 'alert-danger'}`} style={{ marginTop: 14, marginBottom: 0, flexDirection: 'column', alignItems: 'flex-start' }}>
            <div style={{ fontWeight: 700, fontSize: '1rem' }}>
              {result.ok ? <CheckCircle2 size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} /> : <ShieldAlert size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />}
              {result.ok && targetSession
                ? `${targetSession.phase === 'checkout' ? '簽退成功' : '簽到成功'}！（${result.status === 'late' ? '遲到' : '準時'}）`
                : result.message}
            </div>
            {result.ok && targetSession && (
              <div style={{ fontSize: '0.85rem' }}>
                課程：{targetSession.courseName} · 帳號：{studentEmail}
                {result.distanceM != null && ` · 距離教室 ${result.distanceM} 公尺`}
              </div>
            )}
            {result.ok && isSupabaseConfigured && authUser && (
              <button type="button" className="btn btn-sm" onClick={() => void signOutGoogle()} style={{ marginTop: 4 }}>
                <LogOut size={14} /> 登出東華帳號
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
