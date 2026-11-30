import { useCallback, useEffect, useState } from 'react';
import { Cloud, CloudOff, FileSpreadsheet, LogIn, LogOut, QrCode, Settings, Smartphone } from 'lucide-react';
import { localDb } from './lib/db';
import { DEFAULT_GLOBAL_SETTINGS } from './lib/settings';
import { ExportArchive } from './pages/ExportArchive';
import { SettingsMatrix } from './pages/SettingsMatrix';
import { StudentCheckIn } from './pages/StudentCheckIn';
import { TeacherDashboard } from './pages/TeacherDashboard';
import { ensureSeededLocalData, getGlobalSettings } from './services/rollcallService';
import {
  getVerifiedNdhuUser,
  isSupabaseConfigured,
  onNdhuAuthChange,
  signInWithNdhuGoogle,
  signOutGoogle,
} from './services/supabase';
import { syncPendingEvents } from './services/sync';
import type { Course, RollcallSettings } from './types';

type Tab = 'teacher' | 'settings' | 'export' | 'student';

export function App() {
  const pendingQuery = typeof window !== 'undefined' ? window.sessionStorage.getItem('ndhu_pending_query') : null;
  if (pendingQuery && !window.location.search.includes('s=')) {
    window.sessionStorage.removeItem('ndhu_pending_query');
    window.history.replaceState(null, '', window.location.pathname + pendingQuery);
  } else if (pendingQuery && window.location.search.includes('s=')) {
    window.sessionStorage.removeItem('ndhu_pending_query');
  }
  const params = new URLSearchParams(window.location.search);
  const isStudentMode = params.get('view') === 'student' || params.has('s');
  const initialView: Tab = isStudentMode ? 'student' : 'teacher';

  const [tab, setTab] = useState<Tab>(initialView);
  const [courses, setCourses] = useState<Course[]>([]);
  const [globalSettings, setGlobalSettings] = useState<RollcallSettings>(DEFAULT_GLOBAL_SETTINGS);
  const [online, setOnline] = useState<boolean>(navigator.onLine);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [authUser, setAuthUser] = useState<{ id: string; email: string } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void getVerifiedNdhuUser().then(setAuthUser);
    return onNdhuAuthChange(setAuthUser);
  }, []);

  const reloadAll = useCallback(async () => {
    await ensureSeededLocalData();
    const [cList, gSet, pending] = await Promise.all([
      localDb.courses.toArray(),
      getGlobalSettings(),
      localDb.events.filter((e) => !e.synced).count(),
    ]);
    setCourses(cList);
    setGlobalSettings(gSet);
    setPendingCount(pending);
    setReady(true);
  }, []);

  useEffect(() => {
    void reloadAll();
    const onOnline = () => {
      setOnline(true);
      void syncPendingEvents().then(() => reloadAll());
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [reloadAll]);

  const handleManualSync = async () => {
    await syncPendingEvents();
    await reloadAll();
  };

  if (!ready) {
    return <div style={{ padding: 40, textAlign: 'center' }}>載入本地資料庫中...</div>;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <QrCode size={22} color="#2563eb" />
          <span>東華課堂點名系統</span>
          <span className={`badge ${online ? 'badge-green' : 'badge-amber'}`}>
            {online ? <Cloud size={12} /> : <CloudOff size={12} />}
            {online ? '雲端連線' : '本地離線'}
          </span>
          {pendingCount > 0 && (
            <button className="btn btn-sm" onClick={handleManualSync}>
              待同步 {pendingCount} 筆
            </button>
          )}
        </div>

        <nav className="nav-tabs">
          {!isStudentMode && (
            <>
              <button className={`nav-btn ${tab === 'teacher' ? 'active' : ''}`} onClick={() => setTab('teacher')}>
                <QrCode size={15} /> 老師點名台
              </button>
              <button className={`nav-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
                <Settings size={15} /> 整合設定與名冊
              </button>
              <button className={`nav-btn ${tab === 'export' ? 'active' : ''}`} onClick={() => setTab('export')}>
                <FileSpreadsheet size={15} /> 匯出成績表
              </button>
              <button className={`nav-btn ${tab === 'student' ? 'active' : ''}`} onClick={() => setTab('student')}>
                <Smartphone size={15} /> 學生簽到頁
              </button>
            </>
          )}
          {isSupabaseConfigured && (
            authUser ? (
              <button className="btn btn-sm" onClick={() => void signOutGoogle()} title={`已登入 ${authUser.email}`}>
                <LogOut size={14} /> 登出 ({authUser.email.split('@')[0]})
              </button>
            ) : (
              <button className="btn btn-sm btn-primary" onClick={() => void signInWithNdhuGoogle()}>
                <LogIn size={14} /> 登入東華帳號
              </button>
            )
          )}
        </nav>
      </header>

      <main className="container">
        {tab === 'teacher' && (
          <TeacherDashboard
            courses={courses}
            globalSettings={globalSettings}
            online={online}
            onRefreshSync={() => void reloadAll()}
          />
        )}
        {tab === 'settings' && (
          <SettingsMatrix
            courses={courses}
            globalSettings={globalSettings}
            onReload={reloadAll}
          />
        )}
        {tab === 'export' && <ExportArchive courses={courses} />}
        {tab === 'student' && (
          <StudentCheckIn
            initialSessionId={params.get('s') ?? ''}
            initialCode={params.get('k') ?? ''}
          />
        )}
      </main>
    </div>
  );
}

export default App;
