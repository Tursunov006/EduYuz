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


def to_wav_bytes(audio):
    """float32 [-1,1] -> 16-bit WAV baytlari."""
    import wave
    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(config.SAMPLE_RATE)
        w.writeframes(pcm)
    return buf.getvalue()


class CloudSTT:
    """ElevenLabs Scribe (bulutda). torch kerak emas, o'zbek tilini qo'llaydi."""

    def transcribe(self, audio):
        return self.transcribe_file(to_wav_bytes(audio), "speech.wav", "audio/wav")

    def transcribe_file(self, data, name="voice.ogg", mime="audio/ogg"):
        from elevenlabs.client import ElevenLabs
        client = ElevenLabs(api_key=config.ELEVENLABS_API_KEY)
        res = client.speech_to_text.convert(file=(name, data, mime), model_id=config.CLOUD_STT_MODEL, language_code="uzb")
        return (getattr(res, "text", "") or "").strip()


def make_stt():
    """STT_MODE=cloud (standart) yoki local (Facebook MMS, torch kerak)."""
    return LocalSTT() if config.STT_MODE == "local" else CloudSTT()


class LocalSTT:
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

    def synthesize(self, text, output_format="mp3_44100_128"):
        from elevenlabs.client import ElevenLabs
        client = ElevenLabs(api_key=config.ELEVENLABS_API_KEY)
        return b"".join(client.text_to_speech.convert(voice_id=self.voice_id, text=text, model_id=self.model_id,
                                                      output_format=output_format))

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
