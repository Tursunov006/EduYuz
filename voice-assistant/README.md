# EduYuz ovozli yordamchi

Ovozda "Ali Valiyev degan o'quvchini qo'sh, ota-onasi 90 123 45 67" desangiz, AI (function calling) ma'lumotni qayta o'qib beradi, siz **"ha"** desangiz EduYuz bazasiga **API orqali** yozadi.

Asboblar: o'quvchi qo'shish, lid qo'shish (taklif → tasdiq), o'quvchi qidirish, guruhlar ro'yxati.

## O'rnatish (o'z kompyuteringizda)
```bash
cd voice-assistant
python -m venv .venv
.venv\Scripts\activate        # Linux/Mac: source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env        # Linux/Mac: cp .env.example .env
```
`.env` ni to'ldiring (kalitlar faqat shu yerda, repozitoriyga tushmaydi). Admin hisobida **2 bosqichli kirish o'chiq** bo'lishi kerak (yordamchi uchun alohida admin hisobi tavsiya).

```bash
python voice_assistant_gui.py
```
Ovoz matnga ElevenLabs Scribe orqali (bulutda) aylantiriladi — torch shart emas. Mahalliy MMS kerak bo'lsa: `.env` da `STT_MODE=local` va `pip install torch transformers`.

## Telegram orqali
`.env` ga `TELEGRAM_BOT_TOKEN` yozing va `python telegram_bot.py` ni ishga tushiring. Botga birinchi bo'lib `/start` yuborgan odam egaga aylanadi (yoki `.env` da `TELEGRAM_OWNER_ID`). Matn yoki ovozli xabar yuboring; ovozga ovozli javob keladi. `/reset` suhbatni tozalaydi.

## Xavfsizlik
- Yozishdan oldin har doim tasdiq so'raladi (STT ism/raqamni xato eshitishi mumkin).
- Bazaga to'g'ridan-to'g'ri emas, EduYuz API orqali yoziladi (tekshiruvlar va markaz izolyatsiyasi saqlanadi).
- Eski `sttai.py` ichidagi API kalitlar ochiq qolgan — ularni **bekor qilib yangilarini** oling.

## Testlar
```bash
pytest -q
```
