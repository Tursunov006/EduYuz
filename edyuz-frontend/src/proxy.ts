import { NextResponse } from 'next/server';
import { MAINTENANCE } from '@/lib/maintenance';

// Vaqtli texnik ishlar rejimi: har bir so'rovda muddat tekshiriladi, shuning uchun
// `endsAt` o'tgach sayt qayta deploysiz o'zi ochiladi.
export function proxy() {
  const msLeft = Date.parse(MAINTENANCE.endsAt) - Date.now();
  if (!(msLeft > 0)) return NextResponse.next();

  return new NextResponse(page(), {
    status: 503, // qidiruv tizimlari uchun "vaqtincha" degani
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': String(Math.ceil(msLeft / 1000)),
    },
  });
}

// Rasm va boshqa statik fayllar ochiq qoladi (logotip ko'rinishi uchun).
export const config = {
  matcher: ['/((?!_next/|.*\\.(?:png|jpg|svg|ico|json)$).*)'],
};

function page() {
  return `<!doctype html>
<html lang="uz" translate="no">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="300">
<title>EduYuz - Texnik ishlar</title>
<style>
  * { box-sizing: border-box; margin: 0; }
  body { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px;
         background: #f8fafc; color: #475569; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; text-align: center; }
  main { width: 100%; max-width: 448px; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 32px; }
  img { height: 48px; max-width: 100%; object-fit: contain; }
  .icon { width: 56px; height: 56px; margin: 24px auto 0; border-radius: 50%; background: #fffbeb; border: 1px solid #fde68a;
          display: flex; align-items: center; justify-content: center; font-size: 24px; }
  h1 { margin-top: 16px; font-size: 20px; color: #0f172a; }
  p { margin-top: 8px; font-size: 14px; line-height: 1.6; }
  strong { color: #0f172a; }
  small { display: block; margin-top: 12px; font-size: 12px; color: #64748b; }
</style>
</head>
<body>
<main>
  <img src="/logo-full.png" alt="EduYuz">
  <div class="icon" aria-hidden="true">🛠</div>
  <h1>Texnik nosozlik bartaraf etilmoqda</h1>
  <p>Platforma vaqtincha ishlamayapti. Taxminan <strong>${MAINTENANCE.endsAtLabel}</strong> da (Toshkent vaqti) qayta ishga tushadi.</p>
  <small>Ma’lumotlaringiz saqlangan. Noqulaylik uchun uzr so‘raymiz.</small>
</main>
</body>
</html>`;
}
