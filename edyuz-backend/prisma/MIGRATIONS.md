# Prisma migratsiyalari

Baza sxemasi endi **migratsiyalar** orqali o'zgaradi. Avval har deployda `prisma db push`
ishlardi: u bazani migratsiya tarixisiz, to'g'ridan-to'g'ri `schema.prisma`ga moslardi.
Bunda nima, qachon o'zgargani yozib qolinmasdi va xato o'zgarish ma'lumotni buzishi mumkin edi.

## Kundalik ish: sxemani o'zgartirish

```bash
cd edyuz-backend
# 1. schema.prisma'ni o'zgartiring
# 2. Mahalliy (test) bazada migratsiya yarating:
npx prisma migrate dev --name qisqa_nom      # masalan: add_lead_table
# 3. schema.prisma VA prisma/migrations/<sana>_qisqa_nom/ ni birga commit qiling
```

PR'da **"Prisma migrations"** tekshiruvi `schema.prisma` va migratsiyalar mosligini tekshiradi.
Migratsiya unutilsa — tekshiruv qizil bo'ladi.

Deployda (`Dockerfile`, `vercel.json`) `prisma migrate deploy` faqat hali qo'llanmagan
migratsiyalarni bajaradi. Ma'lumotni o'chiradigan o'zgarish (ustun/jadval o'chirish) endi
migratsiya SQL'ida ko'rinadi va PR'da ko'rib chiqiladi.

## ⚠️ Bir martalik o'tish (production) — merge'dan OLDIN

Production bazasi allaqachon mavjud va `0_init` dagi barcha jadvallar unda bor
(oldingi `db push` tufayli). Shuning uchun `0_init` ni **bajarmasdan "qo'llangan" deb belgilash** kerak.
Aks holda `migrate deploy` jadvallarni qayta yaratmoqchi bo'lib xato beradi (Vercel build to'xtaydi,
Docker server ishga tushmaydi — ma'lumotga zarar yetmaydi, lekin sayt yangilanmaydi).

1. Production'da oxirgi `db push` muvaffaqiyatli o'tganiga ishonch hosil qiling (sayt hozirgi `main` bilan ishlayapti).
2. Production `DATABASE_URL` bilan, mahalliy kompyuterda:
   ```bash
   cd edyuz-backend
   DATABASE_URL="<production URL>" npx prisma migrate diff \
     --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script
   ```
   Natija bo'sh (yoki faqat izoh) bo'lishi kerak — bu baza sxemaga to'liq mos degani.
   Agar SQL chiqsa — to'xtang va avval farqni hal qiling.
3. `0_init` ni qo'llangan deb belgilang (bazada hech narsa o'zgarmaydi, faqat `_prisma_migrations` jadvaliga yozuv qo'shiladi):
   ```bash
   DATABASE_URL="<production URL>" npx prisma migrate resolve --applied 0_init
   ```
4. Tekshiring:
   ```bash
   DATABASE_URL="<production URL>" npx prisma migrate status
   # "Database schema is up to date!" chiqishi kerak
   ```
5. Shundan keyin PR'ni merge qiling.
6. **Render:** xizmat sozlamalarida (Settings → Build & Deploy) start/build buyrug'ida `prisma db push`
   bo'lsa, uni `prisma migrate deploy` ga almashtiring. Uy serveri Docker image'i va Vercel bu PR bilan yangilanadi.

Eslatma: eski `20260905151919_init` migratsiyasi MySQL davridan qolgan edi (`migration_lock.toml` ham `mysql` edi),
production PostgreSQL bazasiga hech qachon qo'llanmagan. U o'chirildi va o'rniga joriy sxemadan yaratilgan `0_init` qo'yildi.
