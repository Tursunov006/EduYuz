"""EduYuz yordamchisi Telegram orqali: botga matn yoki ovozli xabar yuboring.
Ishga tushirish: python telegram_bot.py   (.env da TELEGRAM_BOT_TOKEN kerak)

Botni faqat egasi ishlata oladi: .env dagi TELEGRAM_OWNER_ID, u bo'lmasa
birinchi bo'lib /start yuborgan odam egaga aylanadi (owner.json ga yoziladi)."""
import datetime
import json
import os
import time

import requests

import config
from agent import Agent
from eduyuz_api import EduYuzClient
from speech import CloudSTT, TTS
from tools import ToolExecutor

API = f"https://api.telegram.org/bot{config.TELEGRAM_BOT_TOKEN}"
OWNER_FILE = os.path.join(config.BASE_DIR, "owner.json")
REPORT_HOUR = int(os.environ.get("DEBT_REPORT_HOUR", "9"))  # Toshkent vaqti bo'yicha soat
TASHKENT = datetime.timezone(datetime.timedelta(hours=5))


def debt_report(client):
    """Balansi manfiy (qarzdor) o'quvchilar ro'yxati, eng katta qarz birinchi."""
    data = client._req("GET", "/students")
    items = data if isinstance(data, list) else data.get("items", [])
    def bal(s):
        try:
            return float(s.get("balance") or 0)
        except (TypeError, ValueError):
            return 0.0
    debtors = sorted((s for s in items if bal(s) < 0 and s.get("status", "active") == "active"), key=bal)
    if not debtors:
        return "Bugun qarzdor o'quvchi yo'q."
    total = sum(-bal(s) for s in debtors)
    lines = [f"Qarzdorlar: {len(debtors)} ta, jami {total:,.0f} so'm".replace(",", " ")]
    for s in debtors[:40]:
        lines.append(f"- {s.get('fullName')}: {-bal(s):,.0f} so'm, {s.get('parentPhone') or ''}".replace(",", " "))
    if len(debtors) > 40:
        lines.append(f"... va yana {len(debtors) - 40} ta")
    return "\n".join(lines)


def tg(method, **kw):
    r = requests.post(f"{API}/{method}", timeout=70, **kw)
    data = r.json()
    if not data.get("ok"):
        raise RuntimeError(data.get("description", "Telegram xatosi"))
    return data["result"]


def load_owner():
    if config.TELEGRAM_OWNER_ID:
        return int(config.TELEGRAM_OWNER_ID)
    try:
        with open(OWNER_FILE) as f:
            return json.load(f)["owner"]
    except (OSError, ValueError, KeyError):
        return None


def save_owner(uid):
    with open(OWNER_FILE, "w") as f:
        json.dump({"owner": uid}, f)


class Bot:
    def __init__(self):
        self.owner = load_owner()
        self.client = EduYuzClient()
        self.agents = {}
        self.stt, self.tts = CloudSTT(), TTS()

    def agent(self, chat_id):
        if chat_id not in self.agents:
            self.agents[chat_id] = Agent(ToolExecutor(self.client))
        return self.agents[chat_id]

    def handle(self, msg):
        chat_id, uid = msg["chat"]["id"], msg["from"]["id"]
        text = msg.get("text", "")
        if self.owner is None and text.startswith("/start"):
            self.owner = uid
            save_owner(uid)
            tg("sendMessage", json={"chat_id": chat_id, "text": "Siz bot egasi sifatida belgilandingiz. Matn yoki ovozli xabar yuboring."})
            return
        if uid != self.owner:
            tg("sendMessage", json={"chat_id": chat_id, "text": "Bu bot shaxsiy."})
            return
        if text.startswith("/start"):
            tg("sendMessage", json={"chat_id": chat_id, "text": "Tayyor. Masalan: \"Nechta guruh bor?\" yoki ovozli xabar yuboring.\n/qarz - qarzdorlar ro'yxati (har kuni soat 9 da avtomatik keladi)\n/reset - suhbatni tozalash"})
            return
        if text.startswith("/qarz"):
            tg("sendMessage", json={"chat_id": chat_id, "text": debt_report(self.client)})
            return
        if text.startswith("/reset"):
            self.agents.pop(chat_id, None)
            tg("sendMessage", json={"chat_id": chat_id, "text": "Suhbat tozalandi."})
            return
        voice = msg.get("voice") or msg.get("audio")
        if voice:
            tg("sendChatAction", json={"chat_id": chat_id, "action": "typing"})
            path = tg("getFile", json={"file_id": voice["file_id"]})["file_path"]
            data = requests.get(f"https://api.telegram.org/file/bot{config.TELEGRAM_BOT_TOKEN}/{path}", timeout=60).content
            text = self.stt.transcribe_file(data, os.path.basename(path) or "voice.ogg", voice.get("mime_type", "audio/ogg"))
            tg("sendMessage", json={"chat_id": chat_id, "text": f"🎤 {text}"})
        if not text:
            return
        tg("sendChatAction", json={"chat_id": chat_id, "action": "typing"})
        reply = self.agent(chat_id).ask(text) or "..."
        tg("sendMessage", json={"chat_id": chat_id, "text": reply})
        if voice:  # ovozga ovoz bilan javob
            try:
                audio = self.tts.synthesize(reply, "mp3_44100_128")
                tg("sendAudio", data={"chat_id": chat_id, "title": "Javob"}, files={"audio": ("javob.mp3", audio, "audio/mpeg")})
            except Exception as e:
                print("TTS xatosi:", e)

    def run(self):
        me = tg("getMe")
        print(f"@{me['username']} ishga tushdi. Ega: {self.owner or 'hali yoq - botga /start yuboring'}")
        offset = None
        last_report = None
        while True:
            now = datetime.datetime.now(TASHKENT)
            if self.owner and now.hour == REPORT_HOUR and last_report != now.date():
                last_report = now.date()
                try:
                    tg("sendMessage", json={"chat_id": self.owner, "text": "Kunlik hisobot\n" + debt_report(self.client)})
                except Exception as e:
                    print("Hisobot xatosi:", e)
            try:
                updates = tg("getUpdates", json={"timeout": 50, "offset": offset})
            except Exception as e:
                print("getUpdates xatosi:", e)
                time.sleep(5)
                continue
            for u in updates:
                offset = u["update_id"] + 1
                msg = u.get("message")
                if not msg:
                    continue
                try:
                    self.handle(msg)
                except Exception as e:
                    print("Xato:", e)
                    try:
                        tg("sendMessage", json={"chat_id": msg["chat"]["id"], "text": f"Xato: {e}"})
                    except Exception:
                        pass


if __name__ == "__main__":
    if not config.TELEGRAM_BOT_TOKEN:
        raise SystemExit(".env da TELEGRAM_BOT_TOKEN yo'q")
    Bot().run()
