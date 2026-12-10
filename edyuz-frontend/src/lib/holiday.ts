'use client';

import { useCallback, useSyncExternalStore } from 'react';

// Yangi yil bezagi 15-dekabrdan 15-yanvargacha avtomatik yoqiladi, keyin o'zi yo'qoladi.
export function isHolidaySeason(d = new Date()): boolean {
  const m = d.getMonth(); // 0 = yanvar
  const day = d.getDate();
  return (m === 11 && day >= 15) || (m === 0 && day <= 15);
}

export function daysToNewYear(d = new Date()): number {
  if (d.getMonth() === 0) return 0;
  const ny = new Date(d.getFullYear() + 1, 0, 1);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((ny.getTime() - today.getTime()) / 86400000));
}

const OFF_KEY = 'holiday-off';
const EVENT = 'holiday-change';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* brauzer saqlashga ruxsat bermasa, o'zgarish shu seansda ishlamaydi */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

/** localStorage qiymatini kuzatadi (serverda va gidratsiyada null). */
export function useLocal(key: string): string | null {
  return useSyncExternalStore(subscribe, () => read(key), () => null);
}

/** Bayram dizayni yoqilganmi: mavsum ichida va foydalanuvchi o'chirmagan bo'lsa. */
export function useHoliday() {
  const season = useSyncExternalStore(subscribe, () => isHolidaySeason(), () => false);
  const off = useLocal(OFF_KEY) === '1';
  const toggle = useCallback(() => writeLocal(OFF_KEY, read(OFF_KEY) === '1' ? '0' : '1'), []);
  return { season, on: season && !off, toggle };
}
