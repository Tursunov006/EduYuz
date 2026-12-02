"""LLM bilan suhbat va asboblarni chaqirish sikli (OpenAI-mos API: OpenRouter, Gemini)."""
import datetime
import json

from openai import OpenAI

import config
from tools import TOOLS

MAX_STEPS = 6


class Agent:
    def __init__(self, executor, models=None, client_factory=None):
        self.executor = executor
        self.models = models or config.FALLBACK_CHAIN
        self.history = [{"role": "system", "content": config.SYSTEM_INSTRUCTION + f"\nBugungi sana: {datetime.date.today().isoformat()}"}]
        self._factory = client_factory or self._default_factory

    @staticmethod
    def _default_factory(provider):
        p = config.PROVIDERS[provider]
        return OpenAI(base_url=p["base_url"], api_key=p["api_key"])

    def _complete(self, messages):
        errors = []
        for provider, model in self.models:
            try:
                return self._factory(provider).chat.completions.create(
                    model=model, messages=messages, tools=TOOLS, tool_choice="auto", temperature=0.2, max_tokens=800)
            except Exception as e:  # keyingi modelga o'tamiz
                errors.append(f"{model}: {str(e)[:150]}")
        raise RuntimeError("Hech bir model javob bermadi:\n" + "\n".join(errors))

    def ask(self, text, on_tool=None):
        self.history.append({"role": "user", "content": text})
        for _ in range(MAX_STEPS):
            msg = self._complete(self.history).choices[0].message
            calls = getattr(msg, "tool_calls", None) or []
            entry = {"role": "assistant", "content": msg.content or ""}
            if calls:
                entry["tool_calls"] = [{"id": c.id, "type": "function",
                                        "function": {"name": c.function.name, "arguments": c.function.arguments}} for c in calls]
            self.history.append(entry)
            if not calls:
                return msg.content or ""
            for c in calls:
                try:
                    args = json.loads(c.function.arguments or "{}")
                except ValueError:
                    args = {}
                result = self.executor.run(c.function.name, args)
                if on_tool:
                    on_tool(c.function.name, args, result)
                self.history.append({"role": "tool", "tool_call_id": c.id, "content": result})
        return "Kechirasiz, amalni yakunlay olmadim. Qaytadan ayting."
