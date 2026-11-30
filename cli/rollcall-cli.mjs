#!/usr/bin/env node
/**
 * NDHU Rollcall CLI — Designed for AI Agents & Automation Scripts
 *
 * Reads SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (or VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
 * from environment variables or `.env.local` in the project root.
 *
 * Outputs structured JSON by default (or CSV with `--format csv`).
 */

import fs from 'node:fs';
import path from 'node:path';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  '';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

async function querySupabase(table, params = {}) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error(
      JSON.stringify({
        error: 'Missing Supabase credentials. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) in env or .env.local.',
      })
    );
    process.exit(2);
  }
  const url = new URL(`${SUPABASE_URL}/rest/v1/${table}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString(), {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(JSON.stringify({ error: `HTTP ${res.status}`, detail: text }));
    process.exit(1);
  }
  return res.json();
}

function toCsv(rows) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n');
}

function printOutput(data, format = 'json', outPath) {
  const text = format === 'csv' ? toCsv(Array.isArray(data) ? data : [data]) : JSON.stringify(data, null, 2);
  if (outPath) {
    fs.writeFileSync(outPath, (format === 'csv' ? '\uFEFF' : '') + text, 'utf8');
    console.log(JSON.stringify({ ok: true, written: outPath, rows: Array.isArray(data) ? data.length : 1 }));
  } else {
    console.log(text);
  }
}

function printHelp() {
  console.log(`NDHU Rollcall CLI (for AI Agents & Scripts)

Usage:
  node cli/rollcall-cli.mjs <command> [options]

Commands:
  courses                                    List all courses
  sessions   [--course <id>] [--date <YYYY-MM-DD>]  List rollcall sessions
  attendance --session <id>                  Get attendance records for a session
  events     --session <id>                  Get raw append-only checkin_events
  blocked    --session <id>                  Get blocked_attempts audit log
  roster     --course <id>                   Get student roster for a course
  export     --course <id> [--out file.csv]  Export attendance matrix for a course

Global Options:
  --format json|csv   Output format (default: json)
  --out <path>        Write output to file instead of stdout
  --help              Show this help message
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];

  if (!cmd || args.help) {
    printHelp();
    process.exit(0);
  }

  const format = args.format === 'csv' ? 'csv' : 'json';

  switch (cmd) {
    case 'courses': {
      const data = await querySupabase('courses', {
        select: 'id,code,name,room_name,gps_lat,gps_lng,archived,created_at',
        order: 'created_at.asc',
      });
      printOutput(data, format, args.out);
      break;
    }
    case 'sessions': {
      const params = {
        select: 'id,course_id,session_date,phase,status,opened_at,closes_at,gps_required,gps_radius_m',
        order: 'opened_at.desc',
      };
      if (args.course) params.course_id = `eq.${args.course}`;
      if (args.date) params.session_date = `eq.${args.date}`;
      const data = await querySupabase('rollcall_sessions', params);
      printOutput(data, format, args.out);
      break;
    }
    case 'attendance': {
      if (!args.session) {
        console.error(JSON.stringify({ error: '--session <id> is required' }));
        process.exit(2);
      }
      const data = await querySupabase('attendance_records', {
        session_id: `eq.${args.session}`,
        select: 'session_id,sid,status,marked_by,first_seen_at,updated_at',
        order: 'sid.asc',
      });
      printOutput(data, format, args.out);
      break;
    }
    case 'events': {
      if (!args.session) {
        console.error(JSON.stringify({ error: '--session <id> is required' }));
        process.exit(2);
      }
      const data = await querySupabase('checkin_events', {
        session_id: `eq.${args.session}`,
        select: 'event_id,sid,actor,action,source,gps_distance_m,client_ts,server_ts',
        order: 'client_ts.asc',
      });
      printOutput(data, format, args.out);
      break;
    }
    case 'blocked': {
      if (!args.session) {
        console.error(JSON.stringify({ error: '--session <id> is required' }));
        process.exit(2);
      }
      const data = await querySupabase('blocked_attempts', {
        session_id: `eq.${args.session}`,
        select: 'id,sid,reason,gps_distance_m,device_id,created_at',
        order: 'created_at.desc',
      });
      printOutput(data, format, args.out);
      break;
    }
    case 'roster': {
      if (!args.course) {
        console.error(JSON.stringify({ error: '--course <id> is required' }));
        process.exit(2);
      }
      const data = await querySupabase('course_roster', {
        course_id: `eq.${args.course}`,
        select: 'id,sid,name,email',
        order: 'sid.asc',
      });
      printOutput(data, format, args.out);
      break;
    }
    case 'export': {
      if (!args.course) {
        console.error(JSON.stringify({ error: '--course <id> is required' }));
        process.exit(2);
      }
      const [roster, sessions] = await Promise.all([
        querySupabase('course_roster', { course_id: `eq.${args.course}`, select: 'sid,name', order: 'sid.asc' }),
        querySupabase('rollcall_sessions', {
          course_id: `eq.${args.course}`,
          select: 'id,session_date,phase',
          order: 'opened_at.asc',
        }),
      ]);
      const sessionIds = sessions.map((s) => s.id);
      const records = sessionIds.length
        ? await querySupabase('attendance_records', {
            session_id: `in.(${sessionIds.join(',')})`,
            select: 'session_id,sid,status',
          })
        : [];
      const matrix = roster.map((st) => {
        const row = { sid: st.sid, name: st.name };
        for (const s of sessions) {
          const rec = records.find((r) => r.session_id === s.id && r.sid === st.sid);
          row[`${s.session_date}_${s.phase}`] = rec ? rec.status : '';
        }
        return row;
      });
      printOutput(matrix, args.out?.endsWith('.csv') ? 'csv' : format, args.out);
      break;
    }
    default:
      console.error(JSON.stringify({ error: `Unknown command: ${cmd}` }));
      printHelp();
      process.exit(2);
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ error: err.message }));
  process.exit(1);
});
