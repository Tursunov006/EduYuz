'use client';

// Dars jadvali: "Bugun" — hozirgi va keyingi darsga e'tibor qaratilgan ko'rinish (Figma v4),
// "Hafta" — guruhlar sahifasining haftalik jadvali.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import axios from 'axios';
import '@/lib/api';

interface Group {
  id: string;
  name: string;
  days: string[] | string;
  startTime: string;
  endTime: string;
  room?: string | null;
  archivedAt?: string | null;
  teacher?: { id: string; fullName: string };
  _count?: { students: number };
}

const WEEK_KEYS = ['Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan', 'Yak'];
const JS_DAY = ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'];
const DAY_FULL = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

// Guruhlar sahifasidagi bilan bir xil: kunlar turli ko'rinishda saqlangan bo'lishi mumkin
function parseDays(raw: any): string[] {
  const text = (Array.isArray(raw) ? raw.join(' ') : String(raw || '')).toLowerCase();
  const set = new Set<string>();
  if (text.includes('har kuni')) ['Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'].forEach((k) => set.add(k));
  text.split(/[^a-z]+/).filter(Boolean).forEach((t) => {
    if (t.startsWith('dush')) set.add('Dush');
    else if (t.startsWith('sesh')) set.add('Sesh');
    else if (t.startsWith('chor')) set.add('Chor');
    else if (t.startsWith('pay')) set.add('Pay');
    else if (t.startsWith('jum')) set.add('Jum');
    else if (t.startsWith('shan')) set.add('Shan');
    else if (t.startsWith('yak')) set.add('Yak');
    else if (t === 'toq') ['Dush', 'Chor', 'Jum'].forEach((k) => set.add(k));
    else if (t === 'juft') ['Sesh', 'Pay', 'Shan'].forEach((k) => set.add(k));
    else if (t === 'dam') ['Shan', 'Yak'].forEach((k) => set.add(k));
  });
  return WEEK_KEYS.filter((k) => set.has(k));
}

const toMin = (t: string) => {
  const [h, m] = String(t || '').split(':').map(Number);
  return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
};

const greeting = (h: number) => (h < 5 ? 'Xayrli tun' : h < 12 ? 'Xayrli tong' : h < 18 ? 'Xayrli kun' : 'Xayrli kech');

const TONES = [
  { tag: 'bg-indigo-100 text-indigo-700', time: 'text-indigo-600' },
  { tag: 'bg-emerald-100 text-emerald-700', time: 'text-emerald-600' },
  { tag: 'bg-rose-100 text-rose-700', time: 'text-rose-600' },
  { tag: 'bg-amber-100 text-amber-700', time: 'text-amber-600' },
  { tag: 'bg-sky-100 text-sky-700', time: 'text-sky-600' },
  { tag: 'bg-violet-100 text-violet-700', time: 'text-violet-600' },
];

export default function SchedulePage() {
  const [view, setView] = useState<'today' | 'week'>('today');
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    axios
      .get('/groups', { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => setGroups((r.data || []).filter((g: Group) => !g.archivedAt)))
      .catch(() => setGroups([]))
      .finally(() => setLoading(false));
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = useMemo(
    () =>
      groups
        .filter((g) => parseDays(g.days).includes(JS_DAY[now.getDay()]))
        .sort((a, b) => toMin(a.startTime) - toMin(b.startTime)),
    [groups, now],
  );
  const status = (g: Group) =>
    nowMin >= toMin(g.endTime) ? 'Tugadi' : nowMin >= toMin(g.startTime) ? 'Hozir' : 'Keyin';
  const current = today.find((g) => status(g) === 'Hozir');
  const next = today.find((g) => status(g) === 'Keyin');
  const students = (g: Group) => g._count?.students ?? 0;

  const progress = current
    ? Math.min(100, Math.max(0, ((nowMin - toMin(current.startTime)) / Math.max(1, toMin(current.endTime) - toMin(current.startTime))) * 100))
    : 0;

  return (
    <div className="min-h-screen bg-[#F6F5F2] dark:bg-slate-950">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-stone-500">
              {DAY_FULL[now.getDay()]}, {now.getDate()}-{MONTHS[now.getMonth()]}
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-stone-900 dark:text-white">
              {greeting(now.getHours())} 👋{' '}
              {view === 'today' ? (loading ? '' : `Bugun ${today.length} ta dars`) : 'Haftalik jadval'}
            </h1>
          </div>
          <div className="flex rounded-full bg-stone-200/70 p-1 dark:bg-slate-800">
            {(['today', 'week'] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded-full px-5 py-2 text-sm font-medium transition ${
                  view === v ? 'bg-white text-stone-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-stone-500'
                }`}
              >
                {v === 'today' ? 'Bugun' : 'Hafta'}
              </button>
            ))}
          </div>
        </div>

        {view === 'week' ? (
          loading ? (
            <div className="h-96 animate-pulse rounded-[28px] bg-stone-200/70" />
          ) : (
            <WeekView groups={groups} now={now} />
          )
        ) : loading ? (
          <div className="grid gap-5 md:grid-cols-[1fr_320px]">
            <div className="h-52 animate-pulse rounded-[28px] bg-stone-200/70" />
            <div className="h-52 animate-pulse rounded-[28px] bg-stone-200/70" />
          </div>
        ) : today.length === 0 ? (
          <div className="rounded-[28px] bg-white p-10 text-center dark:bg-slate-900">
            <p className="text-lg font-semibold text-stone-900 dark:text-white">Bugun dars yo'q</p>
            <p className="mt-1 text-sm text-stone-500">Haftalik jadvalni ko'rish uchun "Hafta"ni tanlang.</p>
          </div>
        ) : (
          <>
            <div className="grid gap-5 md:grid-cols-[1fr_320px]">
              {current ? (
                <div className="rounded-[28px] bg-gradient-to-r from-rose-500 to-orange-400 p-7 text-white shadow-lg shadow-rose-500/20">
                  <p className="flex items-center gap-2 text-xs font-semibold tracking-wider text-rose-100">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> HOZIR DAVOM ETMOQDA
                  </p>
                  <h2 className="mt-3 text-3xl font-bold">{current.name}</h2>
                  <p className="mt-2 text-sm text-rose-50">
                    {current.startTime} – {current.endTime}
                    {current.teacher?.fullName ? ` · ${current.teacher.fullName}` : ''} · {students(current)} o'quvchi
                  </p>
                  <div className="mt-5 h-2 rounded-full bg-white/30">
                    <div className="h-2 rounded-full bg-white transition-all" style={{ width: `${progress}%` }} />
                  </div>
                  <Link
                    href={`/attendance?groupId=${current.id}`}
                    className="mt-5 inline-block rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    Davomat qilish
                  </Link>
                </div>
              ) : (
                <div className="flex flex-col justify-center rounded-[28px] bg-white p-7 dark:bg-slate-900">
                  <p className="text-xs font-semibold tracking-wider text-stone-400">HOZIR</p>
                  <h2 className="mt-2 text-2xl font-bold text-stone-900 dark:text-white">
                    {next ? 'Hozir dars yo\'q — tanaffus' : 'Bugungi darslar tugadi ✓'}
                  </h2>
                </div>
              )}
              <div className="rounded-[28px] bg-white p-7 dark:bg-slate-900">
                <p className="text-xs font-semibold tracking-wider text-stone-400">KEYINGI DARS</p>
                {next ? (
                  <>
                    <h3 className="mt-3 text-2xl font-bold text-stone-900 dark:text-white">{next.name}</h3>
                    <p className="mt-3 text-sm font-medium text-amber-600">
                      {next.startTime} – {next.endTime}
                    </p>
                    <p className="mt-2 text-sm text-stone-500">
                      {[next.teacher?.fullName, next.room].filter(Boolean).join(' · ')}
                    </p>
                  </>
                ) : (
                  <p className="mt-3 text-sm text-stone-500">Bugun boshqa dars yo'q</p>
                )}
              </div>
            </div>

            <h3 className="mb-4 mt-9 font-semibold text-stone-900 dark:text-white">Kun davomida</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {today.map((g, i) => {
                const s = status(g);
                const tone = TONES[i % TONES.length];
                return (
                  <Link
                    key={g.id}
                    href={`/groups/${g.id}`}
                    className={`rounded-[22px] bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-md dark:bg-slate-900 ${
                      s === 'Tugadi' ? 'opacity-55' : ''
                    }`}
                  >
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${s === 'Hozir' ? 'bg-rose-100 text-rose-700' : tone.tag}`}>
                      {s}
                    </span>
                    <p className="mt-3 text-2xl font-bold text-stone-900 dark:text-white">{g.startTime}</p>
                    <p className="mt-2 font-semibold text-stone-900 dark:text-white">{g.name}</p>
                    <p className="mt-1 text-xs text-stone-500">
                      {g.teacher?.fullName ? `${g.teacher.fullName} · ` : ''}
                      {students(g)} o'q.
                    </p>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const WEEK_FULL = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];
const BLOCK_TONES = [
  'bg-indigo-50 border-indigo-400 text-indigo-900',
  'bg-emerald-50 border-emerald-400 text-emerald-900',
  'bg-rose-50 border-rose-400 text-rose-900',
  'bg-amber-50 border-amber-400 text-amber-900',
  'bg-sky-50 border-sky-400 text-sky-900',
  'bg-violet-50 border-violet-400 text-violet-900',
];
const HOUR = 52;

// Haftalik jadval: 7 kun ustunlari, vaqt bo'yicha ixcham bloklar
function WeekView({ groups, now }: { groups: Group[]; now: Date }) {
  const toneOf = new Map(groups.map((g, i) => [g.id, BLOCK_TONES[i % BLOCK_TONES.length]]));
  const mins = groups.flatMap((g) => [toMin(g.startTime), toMin(g.endTime)]).filter((m) => m > 0);
  const startH = mins.length ? Math.max(0, Math.floor(Math.min(...mins) / 60)) : 8;
  const endH = mins.length ? Math.min(24, Math.ceil(Math.max(...mins) / 60)) : 18;
  const hours = Array.from({ length: Math.max(1, endH - startH) }, (_, i) => startH + i);
  const todayKey = JS_DAY[now.getDay()];
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const nowMin = now.getHours() * 60 + now.getMinutes();

  if (groups.length === 0)
    return <div className="rounded-[28px] bg-white p-10 text-center text-stone-500 dark:bg-slate-900">Guruhlar yo'q</div>;

  return (
    <div className="overflow-x-auto rounded-[28px] bg-white p-4 dark:bg-slate-900 sm:p-6">
      <div className="grid min-w-[820px]" style={{ gridTemplateColumns: '52px repeat(7, minmax(0, 1fr))' }}>
        <div />
        {WEEK_KEYS.map((k, i) => {
          const d = new Date(monday);
          d.setDate(monday.getDate() + i);
          const isToday = k === todayKey;
          return (
            <div key={k} className="pb-3 text-center">
              <p className={`text-[11px] font-semibold uppercase tracking-wider ${isToday ? 'text-rose-500' : 'text-stone-400'}`}>{WEEK_FULL[i].slice(0, 3)}</p>
              <p className={`mx-auto mt-1 flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${isToday ? 'bg-rose-500 text-white' : 'text-stone-800 dark:text-white'}`}>{d.getDate()}</p>
            </div>
          );
        })}

        <div className="relative" style={{ height: hours.length * HOUR }}>
          {hours.map((h, i) => (
            <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] text-stone-400" style={{ top: i * HOUR }}>
              {String(h).padStart(2, '0')}:00
            </span>
          ))}
        </div>
        {WEEK_KEYS.map((k) => {
          const dayGroups = groups
            .filter((g) => parseDays(g.days).includes(k))
            .sort((a, b) => toMin(a.startTime) - toMin(b.startTime));
          // Ustma-ust tushgan darslar yonma-yon chiqadi
          const lanes: number[] = [];
          const placed = dayGroups.map((g) => {
            const s = toMin(g.startTime);
            let lane = lanes.findIndex((end) => end <= s);
            if (lane === -1) lane = lanes.length;
            lanes[lane] = toMin(g.endTime);
            return { g, lane };
          });
          const laneCount = Math.max(1, lanes.length);
          const isToday = k === todayKey;
          return (
            <div key={k} className={`relative border-l border-stone-100 dark:border-slate-800 ${isToday ? 'bg-rose-50/40 dark:bg-rose-500/5' : ''}`} style={{ height: hours.length * HOUR }}>
              {hours.map((h, i) => (
                <div key={h} className="absolute inset-x-0 border-t border-dashed border-stone-100 dark:border-slate-800" style={{ top: i * HOUR }} />
              ))}
              {isToday && nowMin >= startH * 60 && nowMin <= endH * 60 && (
                <div className="absolute inset-x-0 z-10 h-0.5 bg-rose-500" style={{ top: ((nowMin - startH * 60) / 60) * HOUR }}>
                  <span className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full bg-rose-500" />
                </div>
              )}
              {placed.map(({ g, lane }) => {
                const top = ((toMin(g.startTime) - startH * 60) / 60) * HOUR;
                const height = Math.max(26, ((toMin(g.endTime) - toMin(g.startTime)) / 60) * HOUR - 4);
                return (
                  <Link
                    key={g.id}
                    href={`/groups/${g.id}`}
                    title={`${g.name} · ${g.startTime}–${g.endTime}`}
                    className={`absolute overflow-hidden rounded-xl border-l-[3px] px-2 py-1.5 transition hover:shadow-md ${toneOf.get(g.id)}`}
                    style={{ top: top + 2, height, left: `calc(${(lane / laneCount) * 100}% + 3px)`, width: `calc(${100 / laneCount}% - 6px)` }}
                  >
                    <p className="truncate text-xs font-semibold">{g.name}</p>
                    <p className="truncate text-[11px] opacity-70">{g.startTime}–{g.endTime}</p>
                    {height > 60 && <p className="truncate text-[11px] opacity-60">{[g.teacher?.fullName, g.room].filter(Boolean).join(' · ')}</p>}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
