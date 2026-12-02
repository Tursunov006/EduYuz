"""Testlar: haqiqiy tarmoq/LLM/baza ishlatilmaydi (hammasi soxta)."""
import json
from types import SimpleNamespace as NS

import pytest

from agent import Agent
from eduyuz_api import EduYuzClient, EduYuzError, normalize_phone
from tools import ToolExecutor


def test_normalize_phone():
    assert normalize_phone("90 123 45 67") == "+998901234567"
    assert normalize_phone("+998 (90) 123-45-67") == "+998901234567"
    assert normalize_phone("998901234567") == "+998901234567"
    with pytest.raises(ValueError):
        normalize_phone("12345")


class FakeClient:
    def __init__(self):
        self.calls = []

    def add_student(self, **kw):
        self.calls.append(("student", kw))
        return {"id": "s1", "fullName": kw["full_name"]}

    def add_lead(self, **kw):
        self.calls.append(("lead", kw))
        return {"id": "l1"}

    def search_students(self, q):
        return [{"id": "s1", "fullName": "Ali"}]

    def list_groups(self):
        return []


def test_propose_does_not_write_until_confirm():
    c = FakeClient()
    ex = ToolExecutor(c)
    out = json.loads(ex.run("propose_add_student", {"full_name": "Ali Valiyev", "parent_phone": "901234567"}))
    assert out["status"] == "pending" and c.calls == []
    out = json.loads(ex.run("confirm_pending_action", {}))
    assert out["status"] == "saved" and c.calls[0][1]["parent_phone"] == "+998901234567"
    # ikkinchi marta tasdiqlab bo'lmaydi
    assert "error" in json.loads(ex.run("confirm_pending_action", {}))
    assert len(c.calls) == 1


def test_cancel_and_bad_phone():
    c = FakeClient()
    ex = ToolExecutor(c)
    assert "error" in json.loads(ex.run("propose_add_lead", {"full_name": "Vali", "phone": "123"}))
    ex.run("propose_add_lead", {"full_name": "Vali", "phone": "901112233"})
    ex.run("cancel_pending_action", {})
    assert "error" in json.loads(ex.run("confirm_pending_action", {}))
    assert c.calls == []


class FakeHTTP:
    def __init__(self):
        self.reqs = []

    def post(self, url, json=None, timeout=None):
        return NS(status_code=200, json=lambda: {"accessToken": "T"})

    def request(self, method, url, headers=None, timeout=None, **kw):
        self.reqs.append((method, url, headers, kw))
        return NS(status_code=201, json=lambda: {"id": "x", "fullName": "A"})


def test_client_sends_auth_and_body():
    http = FakeHTTP()
    cl = EduYuzClient("https://x/api/v1", "+998900000000", "pw", http)
    cl.add_student("Ali", "901234567")
    m, url, h, kw = http.reqs[0]
    assert (m, url) == ("POST", "https://x/api/v1/students")
    assert h["Authorization"] == "Bearer T"
    assert kw["json"] == {"fullName": "Ali", "parentPhone": "+998901234567"}


def test_2fa_account_rejected():
    http = FakeHTTP()
    http.post = lambda *a, **k: NS(status_code=200, json=lambda: {"twoFactorRequired": True})
    with pytest.raises(EduYuzError):
        EduYuzClient("https://x", "+998900000000", "pw", http).login()


def _msg(content=None, calls=None):
    return NS(choices=[NS(message=NS(content=content, tool_calls=calls))])


def test_agent_tool_loop_and_fallback():
    seq = [
        _msg(calls=[NS(id="1", function=NS(name="propose_add_student",
                                           arguments=json.dumps({"full_name": "Ali", "parent_phone": "901234567"})))]),
        _msg(content="Ali, +998901234567. To'g'rimi?"),
    ]

    class Chat:
        def __init__(self, fail):
            self.fail = fail
            self.completions = self

        def create(self, **kw):
            if self.fail:
                raise RuntimeError("down")
            return seq.pop(0)

    clients = {"a": Chat(True), "b": Chat(False)}
    ex = ToolExecutor(FakeClient())
    ag = Agent(ex, models=[("a", "m1"), ("b", "m2")], client_factory=lambda p: NS(chat=clients[p]))
    assert ag.ask("Ali qo'sh").startswith("Ali")
    assert ex.pending["kind"] == "student"


def test_wav_bytes_header():
    import numpy as np
    from speech import to_wav_bytes
    b = to_wav_bytes(np.zeros(16000, dtype="float32"))
    assert b[:4] == b"RIFF" and len(b) == 44 + 32000


class ApiClient(FakeClient):
    def _req(self, method, path, **kw):
        self.calls.append((method, path, kw))
        return {"ok": True}


def test_generic_write_needs_confirm_and_blocks_auth():
    c = ApiClient()
    ex = ToolExecutor(c)
    out = json.loads(ex.run("propose_api_write", {"method": "POST", "path": "/payments",
                     "body": {"studentId": "s1", "amount": 300000, "paymentMethod": "cash"}, "summary": "To'lov"}))
    assert out["status"] == "pending" and c.calls == []
    json.loads(ex.run("confirm_pending_action", {}))
    assert c.calls[0][:2] == ("POST", "/payments")
    assert "error" in json.loads(ex.run("propose_api_write", {"method": "DELETE", "path": "/auth/login", "summary": "x"}))
    assert "error" in json.loads(ex.run("api_get", {"path": "/centers"}))
    json.loads(ex.run("api_get", {"path": "groups"}))
    assert c.calls[-1][:2] == ("GET", "/groups")


def test_telegram_owner_lock(monkeypatch, tmp_path):
    import telegram_bot as tb
    sent = []
    monkeypatch.setattr(tb, "OWNER_FILE", str(tmp_path / "owner.json"))
    monkeypatch.setattr(tb.config, "TELEGRAM_OWNER_ID", "")
    monkeypatch.setattr(tb, "tg", lambda m, **kw: sent.append((m, kw)) or {})
    bot = tb.Bot()
    bot.handle({"chat": {"id": 1}, "from": {"id": 10}, "text": "/start"})
    assert bot.owner == 10
    bot.handle({"chat": {"id": 2}, "from": {"id": 99}, "text": "guruhlarni o'chir"})
    assert sent[-1][1]["json"]["text"] == "Bu bot shaxsiy."


def test_debt_report():
    import telegram_bot as tb

    class C:
        def _req(self, m, p, **k):
            return [{"fullName": "A", "balance": "-200000", "parentPhone": "+998901112233", "status": "active"},
                    {"fullName": "B", "balance": 50000, "status": "active"},
                    {"fullName": "C", "balance": -500000, "status": "dropped"}]
    r = tb.debt_report(C())
    assert "1 ta" in r and "A: 200 000" in r and "C" not in r.split("\n", 1)[1]
