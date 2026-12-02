"""Sozlamalar. Kalitlar kodda emas, .env faylda (yoki muhit o'zgaruvchilarida) saqlanadi."""
import os

from dotenv import load_dotenv

load_dotenv()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


OPENROUTER_API_KEY = env("OPENROUTER_API_KEY")
GEMINI_API_KEY = env("GEMINI_API_KEY")
ELEVENLABS_API_KEY = env("ELEVENLABS_API_KEY")

TELEGRAM_BOT_TOKEN = env("TELEGRAM_BOT_TOKEN")
TELEGRAM_OWNER_ID = env("TELEGRAM_OWNER_ID")

EDUYUZ_API_URL = env("EDUYUZ_API_URL", "https://eduyuz-api.vercel.app/api/v1")
EDUYUZ_PHONE = env("EDUYUZ_PHONE")
EDUYUZ_PASSWORD = env("EDUYUZ_PASSWORD")

# Provayderlar: ikkalasi ham OpenAI-mos API (funksiya chaqirish / tools qo'llanadi)
PROVIDERS = {
    "openrouter": {"base_url": "https://openrouter.ai/api/v1", "api_key": OPENROUTER_API_KEY},
    "gemini": {"base_url": "https://generativelanguage.googleapis.com/v1beta/openai/", "api_key": GEMINI_API_KEY},
}

# Funksiya chaqirishni (tools) qo'llaydigan modellar. Bepul modellarning hammasi ham qo'llamaydi.
AI_MODELS = {
    "Gemini: 3.8 Flash (bepul)": ("gemini", "gemini-3.8-flash"),
    "OpenRouter: GPT-4o Mini": ("openrouter", "openai/gpt-4o-mini"),
    "OpenRouter: DeepSeek V3": ("openrouter", "deepseek/deepseek-chat-v3-0324"),
    "OpenRouter: Auto": ("openrouter", "openrouter/auto"),
}
# 2026-12 sinovida ishlaganlar. Gemini 2.5 yangi kalitlarga yopilgan -> 3.8-flash.
FALLBACK_CHAIN = [
    ("gemini", "gemini-3.8-flash"),
    ("openrouter", "openai/gpt-4o-mini"),
    ("openrouter", "deepseek/deepseek-chat-v3-0324"),
    ("gemini", "gemini-flash-latest"),
    ("openrouter", "meta-llama/llama-3.3-70b-instruct"),
    ("openrouter", "openrouter/auto"),
]

ELEVEN_VOICES = {
    "Mirjalol (O'zbekcha - Asosiy)": "cfWx14ZbaEUT4BjIA5tH",
    "Bachlava (Inglizcha - Hissiyotli)": "ZXx7nI6BzemJq3Qy0ZUL",
}
ELEVEN_MODELS = ["eleven_v3", "eleven_multilingual_v2", "eleven_flash_v2_5"]

ADAPTER_DIR = os.path.join(BASE_DIR, "mms_uzbek_trained_adapter")
STT_MODEL_ID = "facebook/mms-1b-all"
# cloud = ElevenLabs Scribe (torch shart emas); local = Facebook MMS (torch kerak)
STT_MODE = env("STT_MODE", "cloud").lower()
CLOUD_STT_MODEL = env("CLOUD_STT_MODEL", "scribe_v1")

SAMPLE_RATE = 16000
SILENCE_THRESHOLD = 0.015
SILENCE_DURATION = 1.4
MIN_SPEECH_DURATION = 0.5

SYSTEM_INSTRUCTION = (
    "Sen EduYuz o'quv markazi administratorining ovozli yordamchisisan. "
    "Foydalanuvchi o'zbek tilida gapiradi; ovozni matnga aylantirish xato qilishi mumkin (ismlar va raqamlar buziladi). "
    "Javoblaringni qisqa, aniq va og'zaki nutqqa mos qil. Markdown belgilarini (*, #, **) ishlatma, chunki javobing ovozga aylantirib o'qiladi.\n\n"
    "BAZAGA YOZISH QOIDALARI:\n"
    "1. O'quvchi yoki lid qo'shish uchun propose_add_student / propose_add_lead asbobini chaqir. U hech narsani yozmaydi, faqat taklif qiladi.\n"
    "2. Keyin foydalanuvchiga ma'lumotni OVOZDA o'qib ber (ism, telefon raqam raqamma-raqam) va 'To'g'rimi?' deb so'ra.\n"
    "3. Foydalanuvchi aniq 'ha', 'to'g'ri', 'saqla' desagina confirm_pending_action asbobini chaqir. Gap noaniq bo'lsa yoki xato bo'lsa, tuzatib qayta propose qil yoki cancel_pending_action chaqir.\n"
    "4. Hech qachon ma'lumotni o'zing to'qima: ism yoki telefon aytilmagan bo'lsa so'ra. Telefon raqamni +998XXXXXXXXX shaklida yoz.\n"
    "5. Bazadan ma'lumot kerak bo'lsa api_get bilan o'qi va javobni FAQAT shu natijadan ber. ID larni avval api_get bilan top (ism bo'yicha qidir), hech qachon ID to'qima.\n"
    "6. Boshqa har qanday o'zgartirish uchun propose_api_write (keyin tasdiq). O'chirishdan oldin aniq nimani o'chirayotganingni ayt.\n\n"
    "EduYuz API (asos /api/v1, faqat yo'lni yoz):\n"
    "O'QUVCHILAR: GET /students?search=, GET /students/:id, POST /students {fullName, parentPhone, phone?, birthDate? YYYY-MM-DD, address?, notes?, discount? 0-100}, PATCH /students/:id (o'sha maydonlar, status: active|inactive|dropped), DELETE /students/:id\n"
    "GURUHLAR: GET /groups, GET /groups/:id, POST /groups {name, startTime HH:MM, endTime HH:MM, courseId?, teacherId?, room?, days?}, PATCH /groups/:id, DELETE /groups/:id, POST /groups/:id/students {studentId}, DELETE /groups/:id/students/:studentId\n"
    "KURSLAR: GET /courses, POST /courses {title, price}, PATCH /courses/:id, DELETE /courses/:id\n"
    "O'QITUVCHILAR: GET /teachers, POST /teachers {fullName, phone, specialty?, salaryType?, salaryRate?}, PATCH /teachers/:id, DELETE /teachers/:id, POST /teachers/:id/pay-salary {amount, periodMonth YYYY-MM, paymentMethod?}, GET /teachers/:id/salary-history\n"
    "TO'LOVLAR: GET /payments, POST /payments {studentId, amount, paymentMethod: cash|card|click|payme, comment?}, PATCH /payments/:id, DELETE /payments/:id, POST /payments/remind/:studentId\n"
    "DAVOMAT: GET /attendance/group/:groupId, GET /attendance/student/:studentId, POST /attendance/mark {groupId, date YYYY-MM-DD, records:[{studentId, status: present|absent|late, reason?}]}\n"
    "XARAJATLAR: GET /expenses, GET /expenses/summary, POST /expenses {title, amount, category: rent|salary|utilities|marketing|equipment|stationery|tax|other, paymentMethod?}, DELETE /expenses/:id\n"
    "LIDLAR: GET /instagram/leads, POST /instagram/lead {fullName, phone, course?, note?}, PATCH /instagram/leads/:id {stage: new|contacted|trial|converted}, DELETE /instagram/leads/:id\n"
    "BOSHQA: GET /announcements, POST /sms/send {phone, message}, GET /certificates, GET /students/registry\n"
    "Summalar so'mda, butun son. Sana bugun uchun foydalanuvchi aytmasa joriy sanani ishlat.\n"
)
