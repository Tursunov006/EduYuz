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
    "OpenRouter: Auto": ("openrouter", "openrouter/auto"),
    "OpenRouter: GPT-4o Mini": ("openrouter", "openai/gpt-4o-mini"),
    "OpenRouter: DeepSeek Chat V3": ("openrouter", "deepseek/deepseek-chat"),
    "OpenRouter: Llama 3.3 70B (bepul)": ("openrouter", "meta-llama/llama-3.3-70b-instruct:free"),
    "Gemini: 2.0 Flash": ("gemini", "gemini-2.0-flash"),
}
FALLBACK_CHAIN = [
    ("openrouter", "openai/gpt-4o-mini"),
    ("gemini", "gemini-2.0-flash"),
    ("openrouter", "meta-llama/llama-3.3-70b-instruct:free"),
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
    "5. Bazadan ma'lumot kerak bo'lsa (o'quvchi qidirish, guruhlar) mos asbobni chaqir, javobni shu natijadan ber.\n"
)
