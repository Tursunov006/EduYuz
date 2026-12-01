"""Mikrofon -> STT (Facebook MMS) va TTS (ElevenLabs). Og'ir kutubxonalar faqat kerak bo'lganda yuklanadi."""
import io
import os
import queue
import time

import numpy as np

import config


class Recorder:
    """Mikrofondan gapni yozadi; jimlik {SILENCE_DURATION} soniya bo'lsa to'xtaydi."""

    def listen(self, stop_flag=lambda: False, max_seconds=30):
        import sounddevice as sd
        q = queue.Queue()

        def cb(indata, frames, t, status):
            q.put(indata.copy())

        chunks, started, silent_for, t0 = [], False, 0.0, time.time()
        with sd.InputStream(samplerate=config.SAMPLE_RATE, channels=1, dtype="float32", callback=cb):
            while not stop_flag() and time.time() - t0 < max_seconds:
                try:
                    block = q.get(timeout=0.3)
                except queue.Empty:
                    continue
                level = float(np.abs(block).mean())
                dur = len(block) / config.SAMPLE_RATE
                if level > config.SILENCE_THRESHOLD:
                    started, silent_for = True, 0.0
                elif started:
                    silent_for += dur
                if started:
                    chunks.append(block)
                    if silent_for >= config.SILENCE_DURATION:
                        break
        if not chunks:
            return None
        audio = np.concatenate(chunks).flatten()
        return audio if len(audio) / config.SAMPLE_RATE >= config.MIN_SPEECH_DURATION else None


class STT:
    def __init__(self):
        self.model = self.processor = None

    def load(self):
        if self.model:
            return
        import torch
        from transformers import AutoProcessor, Wav2Vec2ForCTC
        self.torch = torch
        self.processor = AutoProcessor.from_pretrained(config.STT_MODEL_ID)
        self.model = Wav2Vec2ForCTC.from_pretrained(config.STT_MODEL_ID)
        self.processor.tokenizer.set_target_lang("uzb-script_latin")
        self.model.load_adapter("uzb-script_latin")
        if os.path.isdir(config.ADAPTER_DIR):  # o'zingiz o'qitgan adapter bo'lsa
            try:
                self.model.load_adapter(config.ADAPTER_DIR)
            except Exception:
                pass
        self.model.eval()

    def transcribe(self, audio):
        self.load()
        inputs = self.processor(audio, sampling_rate=config.SAMPLE_RATE, return_tensors="pt")
        with self.torch.no_grad():
            logits = self.model(**inputs).logits
        ids = self.torch.argmax(logits, dim=-1)[0]
        return self.processor.decode(ids).strip()


class TTS:
    def __init__(self, voice_id=None, model_id="eleven_multilingual_v2"):
        self.voice_id = voice_id or list(config.ELEVEN_VOICES.values())[0]
        self.model_id = model_id

    def speak(self, text):
        if not config.ELEVENLABS_API_KEY or not text.strip():
            return
        import pygame
        from elevenlabs.client import ElevenLabs
        client = ElevenLabs(api_key=config.ELEVENLABS_API_KEY)
        audio = b"".join(client.text_to_speech.convert(voice_id=self.voice_id, text=text, model_id=self.model_id))
        if not pygame.mixer.get_init():
            pygame.mixer.init()
        pygame.mixer.music.load(io.BytesIO(audio))
        pygame.mixer.music.play()
        while pygame.mixer.music.get_busy():
            time.sleep(0.05)
