'use client';

import { daysToNewYear, useHoliday, useLocal, writeLocal } from '@/lib/holiday';

const BANNER_KEY = 'holiday-banner-closed';
const FLAKES = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 47) % 100,
  size: 3 + ((i * 7) % 4),
  dur: 9 + ((i * 5) % 8),
  delay: -((i * 3) % 11),
  drift: ((i * 13) % 40) - 20,
}));

/** Tepada yengil qor (faqat katta ekranda, harakat kamaytirilganda o'chadi). */
export function Snow() {
  const { on } = useHoliday();
  if (!on) return null;
  return (
    <div aria-hidden className="holiday-snow pointer-events-none fixed inset-x-0 top-0 z-[5] h-56 overflow-hidden hidden md:block">
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className="holiday-flake"
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            animationDuration: `${f.dur}s`,
            animationDelay: `${f.delay}s`,
            ['--drift' as string]: `${f.drift}px`,
          }}
        />
      ))}
    </div>
  );
}

/** Yopiladigan tabrik qatori: bir marta yopilsa, shu mavsum qaytib chiqmaydi. */
export function HolidayBanner() {
  const { on } = useHoliday();
  const seasonYear = String(new Date().getFullYear() + (new Date().getMonth() === 0 ? -1 : 0));
  const closed = useLocal(BANNER_KEY) === seasonYear;

  if (!on || closed) return null;

  const days = daysToNewYear();
  const close = () => writeLocal(BANNER_KEY, seasonYear);

  return (
    <div className="mx-4 mt-3 sm:mx-6 md:mx-8 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-gradient-to-r from-red-50 to-emerald-50 px-4 py-2.5 text-sm text-slate-700">
      <span>
        🎄 <b>Yangi yil bilan!</b>{' '}
        {days > 0 ? `Yangi yilgacha ${days} kun qoldi.` : 'Omadli va barakali yil bo‘lsin!'}
      </span>
      <button type="button" onClick={close} aria-label="Yopish" className="shrink-0 rounded-md px-2 text-slate-400 hover:text-slate-700">
        ✕
      </button>
    </div>
  );
}

/** Logotip ustidagi qizil yangi yil qalpoqchasi. */
export function SantaHat() {
  const { on } = useHoliday();
  if (!on) return null;
  return (
    <svg aria-hidden viewBox="0 0 40 30" className="pointer-events-none absolute -top-2 -left-1 h-5 w-7 -rotate-12">
      <path d="M4 24 C6 8 18 2 30 6 C26 10 26 16 30 24 Z" fill="#dc2626" />
      <rect x="2" y="21" width="30" height="7" rx="3.5" fill="#fff" />
      <circle cx="31" cy="6" r="4" fill="#fff" />
    </svg>
  );
}

/** Sidebar pastidagi "Bayram dizayni" tugmasi (faqat mavsum ichida ko'rinadi). */
export function HolidayToggle() {
  const { season, on, toggle } = useHoliday();
  if (!season) return null;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      className="mt-2 flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
    >
      <span>🎄 Bayram dizayni</span>
      <span className={on ? 'font-semibold text-emerald-600' : 'text-slate-400'}>{on ? 'Yoqilgan' : 'O‘chiq'}</span>
    </button>
  );
}
