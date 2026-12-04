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

const CARD_TONES = [
  { card: 'bg-emerald-50 border-emerald-400 dark:bg-emerald-500/10', time: 'text-emerald-600' },
  { card: 'bg-violet-50 border-violet-400 dark:bg-violet-500/10', time: 'text-violet-600' },
  { card: 'bg-amber-50 border-amber-400 dark:bg-amber-500/10', time: 'text-amber-600' },
  { card: 'bg-sky-50 border-sky-400 dark:bg-sky-500/10', time: 'text-sky-600' },
  { card: 'bg-rose-50 border-rose-400 dark:bg-rose-500/10', time: 'text-rose-600' },
  { card: 'bg-indigo-50 border-indigo-400 dark:bg-indigo-500/10', time: 'text-indigo-600' },
];
const shortName = (n?: string) => {
  const p = String(n || '').trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0] || '';
};

// Haftalik jadval: KPI kartalar + 7 kun ustunida dars kartochkalari (Figma)
function WeekView({ groups, now }: { groups: Group[]; now: Date }) {
  const [shift, setShift] = useState(0);
  const toneOf = new Map(groups.map((g, i) => [g.id, CARD_TONES[i % CARD_TONES.length]]));
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + shift * 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const todayStr = now.toDateString();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const days = WEEK_KEYS.map((k, i) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const list = groups.filter((g) => parseDays(g.days).includes(k)).sort((a, b) => toMin(a.startTime) - toMin(b.startTime));
    return { k, date, list, isToday: date.toDateString() === todayStr };
  });
  const active = groups.filter((g) => parseDays(g.days).length > 0);
  const lessons = days.reduce((s, d) => s + d.list.length, 0);
  const teachers = new Set(active.map((g) => g.teacher?.id).filter(Boolean)).size;
  const starts = active.map((g) => g.startTime).filter(Boolean).sort();
  const ends = active.map((g) => g.endTime).filter(Boolean).sort();
  const fmtD = (d: Date) => `${d.getDate()}-${MONTHS[d.getMonth()]}`;

  const kpis = [
    { dot: 'bg-rose-500', v: String(lessons), l: 'Haftalik darslar' },
    { dot: 'bg-indigo-500', v: String(active.length), l: 'Faol guruhlar' },
    { dot: 'bg-emerald-500', v: String(teachers), l: "O'qituvchi" },
    { dot: 'bg-amber-500', v: starts.length ? `${starts[0]}–${ends[ends.length - 1]}` : '—', l: 'Ish vaqti' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-stone-700 dark:text-stone-300">{fmtD(monday)} – {fmtD(sunday)}</p>
        </div>
        <div className="flex items-center gap-1 rounded-full bg-white p-1 shadow-sm dark:bg-slate-900">
          <button onClick={() => setShift((s) => s - 1)} className="h-7 w-7 rounded-full text-stone-500 hover:bg-stone-100">‹</button>
          <button onClick={() => setShift(0)} className={`rounded-full px-3 py-1 text-xs font-semibold ${shift === 0 ? 'bg-stone-900 text-white' : 'text-stone-600'}`}>Bu hafta</button>
          <button onClick={() => setShift((s) => s + 1)} className="h-7 w-7 rounded-full text-stone-500 hover:bg-stone-100">›</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((c) => (
          <div key={c.l} className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 dark:bg-slate-900">
            <span className={`h-2 w-2 rounded-full ${c.dot}`} />
            <div>
              <p className="text-lg font-bold text-stone-900 dark:text-white">{c.v}</p>
              <p className="text-[11px] text-stone-500">{c.l}</p>
            </div>
          </div>
        ))}
      </div>

      {groups.length === 0 ? (
        <div className="rounded-[24px] bg-white p-10 text-center text-stone-500 dark:bg-slate-900">Guruhlar yo'q</div>
      ) : (
        <div className="overflow-x-auto rounded-[24px] bg-white p-3 dark:bg-slate-900">
          <div className="grid min-w-[900px] grid-cols-7 gap-2">
            {days.map(({ k, date, list, isToday }, i) => (
              <div key={k} className={`rounded-2xl p-2 ${isToday ? 'bg-rose-50 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:ring-rose-500/30' : 'bg-stone-50 dark:bg-slate-800/50'}`}>
                <div className="mb-2 flex items-center gap-2 px-1 pt-1">
                  <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${isToday ? 'bg-rose-500 text-white' : 'text-stone-800 dark:text-white'}`}>{date.getDate()}</span>
                  <div className="leading-tight">
                    <p className={`text-xs font-semibold ${isToday ? 'text-rose-600' : 'text-stone-800 dark:text-white'}`}>{WEEK_KEYS[i]}</p>
                    <p className="text-[10px] text-stone-400">{list.length} ta dars</p>
                  </div>
                </div>
                <div className="space-y-2">
                  {list.map((g) => {
                    const t = toneOf.get(g.id)!;
                    const live = isToday && nowMin >= toMin(g.startTime) && nowMin < toMin(g.endTime);
                    return (
                      <Link
                        key={g.id}
                        href={`/groups/${g.id}`}
                        title={`${g.name} · ${g.startTime}–${g.endTime}`}
                        className={`block rounded-xl border-l-[3px] px-2.5 py-2 transition hover:shadow-md ${t.card} ${live ? 'shadow-md ring-1 ring-rose-300' : ''}`}
                      >
                        {live && <p className="flex items-center gap-1 text-[10px] font-semibold text-rose-500"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500" />Hozir</p>}
                        <p className={`text-[11px] font-semibold ${t.time}`}>{g.startTime}–{g.endTime}</p>
                        <p className="truncate text-xs font-bold text-stone-900 dark:text-white">{g.name}</p>
                        <p className="truncate text-[10px] text-stone-500">
                          {[shortName(g.teacher?.fullName), g._count?.students ? String(g._count.students) : ''].filter(Boolean).join(' · ')}
                        </p>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
