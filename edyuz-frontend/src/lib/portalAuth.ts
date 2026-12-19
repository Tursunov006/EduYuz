import axios from 'axios';
import './api';

/**
 * O'quvchi / ota-ona portali (/portal) va Telegram Mini App (/app) uchun kirish.
 *
 * Backend portal API'larini endi faqat `X-Portal-Token` sarlavhasi bilan beradi
 * (avval o'quvchining UUID'sini bilgan har kim ko'ra olardi). Token ikki yo'l bilan olinadi:
 *  1. Bot yuborgan havoladagi `?t=...` parametri.
 *  2. Telegram Mini App ichida: `initData` serverga yuboriladi, server Telegram imzosini
 *     tekshirib, shu chatga ulangan farzandlar uchun token beradi.
 *
 * Token sessionStorage'da saqlanadi (brauzer yopilganda o'chadi).
 */

const STORAGE_KEY = 'eduyuz_portal_tokens_v1';
let interceptorReady = false;
let activeToken: string | null = null;

type TokenMap = Record<string, string>;

function readTokens(): TokenMap {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveToken(studentId: string, token: string) {
  try {
    const map = readTokens();
    map[studentId] = token;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // sessionStorage yopiq bo'lishi mumkin (maxfiy rejim) — token xotirada qoladi
  }
}

function ensureInterceptor() {
  if (interceptorReady || typeof window === 'undefined') return;
  interceptorReady = true;
  axios.interceptors.request.use((config) => {
    if (activeToken) {
      const url = config.url || '';
      const isOwnApi = !/^https?:\/\//i.test(url) || url.startsWith(String(axios.defaults.baseURL || ''));
      if (isOwnApi) config.headers['X-Portal-Token'] = activeToken;
    }
    return config;
  });
}

/** Portal so'rovlari shu o'quvchi tokeni bilan yuborilsin. */
export function setPortalStudent(studentId: string | null | undefined) {
  ensureInterceptor();
  activeToken = studentId ? readTokens()[studentId] || null : null;
}

/** Telegram skripti yuklanguncha qisqa kutish (beforeInteractive bo'lsa ham kechikishi mumkin). */
async function telegramInitData(timeoutMs = 1500): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const initData = (window as any).Telegram?.WebApp?.initData;
    if (typeof initData === 'string') return initData || null;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

export interface PortalAuthResult {
  /** Ochiladigan o'quvchi ID (yoki null — kirish imkoni yo'q) */
  studentId: string | null;
  /** Telegram orqali bir nechta farzand topilsa — tanlash uchun ro'yxat */
  students: { id: string; fullName: string }[];
}

/**
 * Sahifa ochilganda bir marta chaqiriladi.
 * @param urlStudentId havoladagi `studentId`
 * @param urlToken     havoladagi `t`
 */
export async function initPortalAuth(
  urlStudentId: string | null,
  urlToken: string | null,
): Promise<PortalAuthResult> {
  ensureInterceptor();

  // 1. Havolada token bor (bot tugmasi yoki to'lovdan qaytish)
  if (urlStudentId && urlToken) {
    saveToken(urlStudentId, urlToken);
    setPortalStudent(urlStudentId);
    return { studentId: urlStudentId, students: [] };
  }

  // 2. Telegram Mini App ichida — initData orqali
  const initData = await telegramInitData();
  if (initData) {
    try {
      const res = await axios.post('/portal/session', { initData });
      const list: { id: string; fullName: string; token: string }[] = res.data?.students || [];
      list.forEach((s) => saveToken(s.id, s.token));
      const chosen = list.find((s) => s.id === urlStudentId)?.id || list[0]?.id || null;
      setPortalStudent(chosen);
      return { studentId: chosen, students: list.map(({ id, fullName }) => ({ id, fullName })) };
    } catch (err) {
      console.error('Portal session failed:', err);
    }
  }

  // 3. Shu sessiyada avval olingan token
  if (urlStudentId && readTokens()[urlStudentId]) {
    setPortalStudent(urlStudentId);
    return { studentId: urlStudentId, students: [] };
  }

  return { studentId: urlStudentId, students: [] };
}
