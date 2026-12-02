"""EduYuz ovozli yordamchi (Tkinter). Ishga tushirish: python voice_assistant_gui.py"""
import threading
import tkinter as tk
from tkinter import scrolledtext

import config
from agent import Agent
from eduyuz_api import EduYuzClient
from speech import TTS, Recorder, make_stt
from tools import ToolExecutor

TOOL_LABELS = {
    "propose_add_student": "📝 O'quvchi taklifi", "propose_add_lead": "📝 Lid taklifi",
    "confirm_pending_action": "✅ Bazaga yozildi", "cancel_pending_action": "✖ Bekor qilindi",
    "search_students": "🔎 Qidiruv", "list_groups": "📚 Guruhlar",
}


class App:
    def __init__(self, root):
        self.root = root
        root.title("EduYuz — ovozli yordamchi")
        root.geometry("760x640")
        self.agent = Agent(ToolExecutor(EduYuzClient()))
        self.stt, self.tts, self.rec = make_stt(), TTS(), Recorder()
        self.listening = False
        self.log = scrolledtext.ScrolledText(root, wrap="word", state="disabled", font=("Segoe UI", 11))
        self.log.pack(fill="both", expand=True, padx=10, pady=10)
        bar = tk.Frame(root)
        bar.pack(fill="x", padx=10, pady=(0, 10))
        self.btn = tk.Button(bar, text="🎤 Gapirish", font=("Segoe UI", 12, "bold"), command=self.toggle)
        self.btn.pack(side="left")
        self.entry = tk.Entry(bar, font=("Segoe UI", 11))
        self.entry.pack(side="left", fill="x", expand=True, padx=8)
        self.entry.bind("<Return>", lambda e: self.send_text())
        tk.Button(bar, text="Yuborish", command=self.send_text).pack(side="left")
        self.say("Tizim", "Tayyor. 🎤 bosing va masalan: \"Ali Valiyev degan o'quvchini qo'sh, ota-onasi 90 123 45 67\" deb ayting.")
        missing = [k for k in ("ELEVENLABS_API_KEY", "EDUYUZ_PHONE", "EDUYUZ_PASSWORD") if not getattr(config, k)]
        if not (config.OPENROUTER_API_KEY or config.GEMINI_API_KEY):
            missing.append("OPENROUTER_API_KEY yoki GEMINI_API_KEY")
        if missing:
            self.say("Tizim", "⚠ .env faylda yo'q: " + ", ".join(missing))

    def say(self, who, text):
        def _do():
            self.log.config(state="normal")
            self.log.insert("end", f"{who}: {text}\n\n")
            self.log.see("end")
            self.log.config(state="disabled")
        self.root.after(0, _do)

    def toggle(self):
        if self.listening:
            self.listening = False
            return
        self.listening = True
        self.btn.config(text="⏹ To'xtatish")
        threading.Thread(target=self._voice_turn, daemon=True).start()

    def _voice_turn(self):
        try:
            self.say("Tizim", "Eshitmoqdaman…")
            audio = self.rec.listen(stop_flag=lambda: not self.listening)
            if audio is None:
                self.say("Tizim", "Ovoz eshitilmadi.")
                return
            self.say("Tizim", "Matnga aylantirilmoqda…")
            text = self.stt.transcribe(audio)
            if not text:
                self.say("Tizim", "Gap tushunilmadi.")
                return
            self._handle(text)
        except Exception as e:
            self.say("Xato", str(e))
        finally:
            self.listening = False
            self.root.after(0, lambda: self.btn.config(text="🎤 Gapirish"))

    def send_text(self):
        text = self.entry.get().strip()
        if text:
            self.entry.delete(0, "end")
            threading.Thread(target=self._safe_handle, args=(text,), daemon=True).start()

    def _safe_handle(self, text):
        try:
            self._handle(text)
        except Exception as e:
            self.say("Xato", str(e))

    def _handle(self, text):
        self.say("Siz", text)
        reply = self.agent.ask(text, on_tool=lambda n, a, r: self.say(TOOL_LABELS.get(n, n), f"{a} → {r}"))
        self.say("Yordamchi", reply)
        self.tts.speak(reply)


if __name__ == "__main__":
    root = tk.Tk()
    App(root)
    root.mainloop()
