# EduYuz CRM: Android ilova (Trusted Web Activity)

Xodimlar uchun ilova. Ichida `https://www.eduyuz.uz` ochiladi (Chrome asosida, brauzer paneli yo'q).
Saytda qilingan har bir o'zgarish ilovada ham avtomatik ko'rinadi, ilovani qayta chiqarish shart emas.

- Paket nomi: `uz.eduyuz.crm`
- Minimal Android: 6.0 (API 23)
- Kod: faqat sozlama fayllari (Kotlin kodi yo'q), shuning uchun yangilash va qo'llab-quvvatlash oson.

## 1. Android Studio'da ochish va sinash
1. Android Studio (Ladybug yoki yangiroq) → **Open** → shu `android-app` papkasini tanlang. Gradle o'zi sinxronlanadi.
2. Telefonni USB bilan ulang (yoki emulyator) → **Run ▶**.
3. Eslatma: Digital Asset Links (4-qadam) sozlanmaguncha ilova tepasida brauzer paneli ko'rinishi mumkin. Bu normal.

## 2. Imzolash kaliti (keystore) yaratish: bir marta, SIRNI HECH KIMGA BERMANG
1. **Build → Generate Signed App Bundle / APK → Android App Bundle → Create new…**
2. Kalit faylini va parolni **xavfsiz joyda saqlang** (yo'qolsa, ilovani yangilab bo'lmaydi). Repozitoriyga qo'shmang (`.gitignore` buni oldini oladi).
3. **Play App Signing**ni yoqing (Play Console'da sukut bo'yicha yoqiladi).

## 3. Play Console
1. https://play.google.com/console → hisob oching (bir martalik ~25 USD).
2. **Create app** → nomi: EduYuz CRM, til: O'zbekcha, ilova (App), bepul.
3. Talab qilinadiganlar: maxfiylik siyosati sahifasi (URL), ilova tavsifi, skrinshotlar (telefon), 512×512 ikonka (`edyuz-frontend/public/icon-512.png`), 1024×500 grafik banner, **Data safety** formasi, kontent reytingi.
4. Ilova kirishni talab qiladi, shuning uchun **App access** bo'limida Google tekshiruvchilari uchun **sinov login va parolini** bering (haqiqiy ma'lumotlari bo'lmagan hisob).
5. Yangi shaxsiy hisoblar uchun Google odatda **12+ sinovchi bilan 14 kunlik yopiq sinov** talab qiladi (hisob turiga qarab, Play Console aytadi).
6. `.aab` faylni yuklang → **Production** (yoki avval Internal testing).

## 4. Digital Asset Links (ilova ↔ sayt ishonchi), brauzer panelini yo'qotadi
1. Play Console → **Setup → App signing** → **App signing key certificate → SHA-256 fingerprint** ni nusxalang (sir emas).
2. Saytga `https://www.eduyuz.uz/.well-known/assetlinks.json` qo'yiladi (men qo'shib beraman, SHA-256 ni yuboring):
```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "uz.eduyuz.crm",
    "sha256_cert_fingerprints": ["SHA-256 shu yerga"]
  }
}]
```
3. Lokal sinov uchun **upload key** SHA-256 ni ham qo'shing (`keytool -list -v -keystore <fayl>`).

## 5. Keyingi yangilanishlarda
Faqat `app/build.gradle.kts` dagi `versionCode` ni oshiring va yangi `.aab` yuklang (sayt o'zgarishi uchun bu shart emas).
