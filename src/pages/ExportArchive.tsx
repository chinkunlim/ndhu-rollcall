import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { localDb } from '../lib/db';
import type { AttendanceRecord, Course, RollcallSession } from '../types';

interface Props {
  courses: Course[];
}

export function ExportArchive({ courses }: Props) {
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id ?? '');
  const [sessions, setSessions] = useState<RollcallSession[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);

  useEffect(() => {
    if (!selectedCourseId && courses[0]) setSelectedCourseId(courses[0].id);
  }, [courses, selectedCourseId]);

  useEffect(() => {
    if (!selectedCourseId) return;
    const load = async () => {
      const sess = await localDb.sessions.where('courseId').equals(selectedCourseId).toArray();
      sess.sort((a, b) => a.openedAtMs - b.openedAtMs);
      setSessions(sess);
      const ids = sess.map((s) => s.id);
      const recs = ids.length ? await localDb.attendance.where('sessionId').anyOf(ids).toArray() : [];
      setRecords(recs);
    };
    void load();
  }, [selectedCourseId]);

  const course = courses.find((c) => c.id === selectedCourseId);

  const exportCsv = () => {
    if (!course) return;
    const headers = ['學號', '姓名', ...sessions.map((s) => `${s.sessionDate}(${s.phase})`)];
    const rows = course.roster.map((st) => {
      if (st.dropped) {
        return [st.sid, `${st.name}(退選)`, ...sessions.map(() => '退選')];
      }
      const cells = sessions.map((s) => {
        const rec = records.find((r) => r.sessionId === s.id && r.sid === st.sid);
        if (!rec) return '';
        if (rec.status === 'present') return '1';
        if (rec.status === 'late') return '遲到';
        if (rec.status === 'excused') return '請假';
        return '0';
      });
      return [st.sid, st.name, ...cells];
    });
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${course.code}_${course.name}_attendance.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h3 style={{ margin: 0 }}>出缺席紀錄與匯出</h3>
          <select className="select" value={selectedCourseId} onChange={(e) => setSelectedCourseId(e.target.value)}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.code} {c.name}</option>
            ))}
          </select>
        </div>
        <button className="btn btn-primary" onClick={exportCsv} disabled={!course}>
          <Download size={15} /> 匯出 CSV / Excel 成績表
        </button>
      </div>

      {course && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>學號</th>
                <th>姓名</th>
                {sessions.map((s) => (
                  <th key={s.id}>{s.sessionDate}<br />({s.phase === 'checkin' ? '簽到' : '簽退'})</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {course.roster.map((st) => (
                <tr key={st.sid}>
                  <td style={{ fontFamily: 'monospace' }}>{st.sid}</td>
                  <td>
                    {st.name}
                    {st.dropped && <span className="badge badge-gray" style={{ marginLeft: 6 }}>退選</span>}
                  </td>
                  {sessions.map((s) => {
                    const rec = records.find((r) => r.sessionId === s.id && r.sid === st.sid);
                    return (
                      <td key={s.id}>
                        {!rec && <span style={{ color: 'var(--text-muted)' }}>-</span>}
                        {rec?.status === 'present' && <span className="badge badge-green">1</span>}
                        {rec?.status === 'late' && <span className="badge badge-amber">遲到</span>}
                        {rec?.status === 'excused' && <span className="badge badge-blue">請假</span>}
                        {(rec?.status === 'absent' || rec?.status === 'cancelled') && <span className="badge badge-red">0</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
