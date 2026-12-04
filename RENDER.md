# EduYuz: Vercel'dan Render'ga ko'chirish

Maqsad: backend (API, Telegram botlar) va frontend (sayt) Render'da ishlasin. Baza **Supabase'da qoladi**.
Tartib: yangi xizmatni **Vercel'ga tegmasdan yonida** quramiz, sinaymiz, keyin domenni o'tkazamiz. Vercel o'chirilmaydi (zaxira).

## 0. Avval hal qilinadigan narsa: maxfiy kalitlar
Vercel'dagi backend o'zgaruvchilarining hammasi **"sensitive"**: qiymatini Vercel qaytarib bermaydi.
Ularni Render'ga boshqa joydan olish kerak:

| O'zgaruvchi | Qayerdan olinadi | Eslatma |
|---|---|---|
| `DATABASE_URL` | Supabase → Project Settings → Database → Connection string (pooler) | qayta olish mumkin |
| `ENCRYPTION_KEY` | **O'zingizda saqlangan nusxa** | ⚠️ ESKISI BILAN BIR XIL bo'lishi shart. Yangisi qo'ysangiz shifrlangan ma'lumotlar (telefonlar va h.k.) o'qilmay qoladi. Nusxangiz bo'lmasa, ko'chirishni to'xtating |
| `JWT_SECRET` | Yangisini yaratish: `openssl rand -hex 32` | Hamma xodim qayta login qiladi (zararsiz) |
| `SUPERADMIN_PASSWORD` | O'zingiz belgilang/biling | |
| `TELEGRAM_BOT_TOKEN` | @BotFather → botni tanlang → API Token | qayta olish mumkin |
| `STAFF_BOT_TOKEN` | @BotFather (xodimlar boti) | qayta olish mumkin |
| Qolganlari (Eskiz, Click, Atmos, Turnstile, Instagram...) | Tegishli xizmatlar kabineti | hozir faqat qo'yilganlari kerak |

Qiymatlarni suhbatga yubormang. Ularni to'g'ridan-to'g'ri Render'ga kiriting.

## 1. Render'da yaratish
1. https://render.com → hisob oching → GitHub'ni ulang (`Tursunov006/EduYuz`).
2. **New → Blueprint** → shu repozitoriy → `render.yaml` topiladi. 2 ta xizmat: `eduyuz-api` (Docker), `eduyuz-web` (Node).
3. Render sizdan `sync: false` qiymatlarini so'raydi: 0-bo'limdagilarni kiriting. `NEXT_PUBLIC_API_URL` ni hozircha `https://eduyuz-api.onrender.com/api/v1` qo'ying (api xizmati yaratilgach haqiqiy manzilini ko'rasiz).
4. `plan: starter` pullik (uxlab qolmaydi). Bepul tarif 15 daqiqada uxlaydi, Telegram botlar uchun yaramaydi.

## 2. Sinash (Vercel hali ishlayapti)
- `https://eduyuz-api.onrender.com/api/v1/health` → `{"status":"ok","db":"up"}` bo'lishi kerak.
- Frontend Render manzilida kiring, sahifalarni ko'ring.
- Telegram botlar webhook'i **faqat bitta joyga** qaraydi. Render'ga o'tganingizda webhook avtomatik Render manziliga o'rnatiladi (`RENDER_EXTERNAL_URL`), Vercel'dagi esa to'xtaydi. Shuning uchun botlarni sinashni ko'chirish paytiga qoldiring.

## 3. Ko'chirish (domen)
1. `CORS_ORIGINS` ga yangi frontend manzillarini qo'shing.
2. Render'da `eduyuz-web` ga `www.eduyuz.uz` va `eduyuz.uz` domenlarini qo'shing, `eduyuz-api` ga `api.eduyuz.uz` (ixtiyoriy).
3. Domen DNS'ida Render ko'rsatgan yozuvlarni qo'ying (CNAME/A), Vercel yozuvlarini olib tashlang.
4. `NEXT_PUBLIC_API_URL` ni yakuniy API manziliga o'zgartirib, frontendni qayta deploy qiling.
5. Telegram botlarga `/start` yozib tekshiring (webhook yangi joyda).

## 4. Keyin yangilash kerak bo'ladigan narsalar
- `cloudflare-keepalive` Worker va Supabase'dagi `eduyuz-keepalive` cron hozir **Vercel manzilini** uyg'otadi. Render'da (starter) kerak emas, o'chirib qo'yiladi yoki Render manziliga o'zgartiriladi.
- Click/Atmos/Instagram webhook manzillari to'lov va Meta kabinetlarida yangi domenga o'zgartiriladi.
- Vercel loyihalarini ko'chirish muvaffaqiyatli bo'lgach pauza qilish mumkin (o'chirish shart emas).

## Orqaga qaytish
Muammo bo'lsa DNS yozuvlarini Vercel'ga qaytarib, Vercel'dagi webhook'ni qayta chaqiring (Vercel `/api/v1/health` ga so'rov kelsa bot webhook'ni o'zi o'rnatadi).
