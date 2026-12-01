"""AI uchun asboblar (function calling). Yozish amallari ikki bosqichli:
propose_* faqat taklif saqlaydi, confirm_pending_action foydalanuvchi 'ha' degandan keyingina bazaga yozadi."""
import json
import re

from eduyuz_api import EduYuzError, normalize_phone

# AI chaqira olmaydigan yo'llar (hisob, markazlar, to'lov tizimi callbacklari, bot tokeni)
BLOCKED = ("/auth", "/centers", "/users", "/telegram/set-token", "/payments/click", "/payments/atmos")
MAX_RESULT_CHARS = 6000


def check_path(path):
    path = "/" + (path or "").strip().lstrip("/")
    if not re.fullmatch(r"/[A-Za-z0-9_\-/]+", path):
        raise ValueError(f"Yo'l noto'g'ri: {path}")
    if path.startswith(BLOCKED):
        raise ValueError(f"Bu yo'l yordamchi uchun yopiq: {path}")
    return path


def shrink(data):
    text = json.dumps(data, ensure_ascii=False, default=str)
    return text if len(text) <= MAX_RESULT_CHARS else text[:MAX_RESULT_CHARS] + "...(qisqartirildi)"

TOOLS = [
    {"type": "function", "function": {
        "name": "propose_add_student",
        "description": "Yangi o'quvchini qo'shishni TAKLIF qiladi (bazaga hali yozmaydi).",
        "parameters": {"type": "object", "properties": {
            "full_name": {"type": "string", "description": "O'quvchining to'liq ismi"},
            "parent_phone": {"type": "string", "description": "Ota-ona telefon raqami"},
            "phone": {"type": "string", "description": "O'quvchining o'z raqami (ixtiyoriy)"},
            "notes": {"type": "string", "description": "Izoh (ixtiyoriy)"},
        }, "required": ["full_name", "parent_phone"]}}},
    {"type": "function", "function": {
        "name": "propose_add_lead",
        "description": "Yangi qiziquvchi (lid) qo'shishni TAKLIF qiladi (bazaga hali yozmaydi).",
        "parameters": {"type": "object", "properties": {
            "full_name": {"type": "string"},
            "phone": {"type": "string"},
            "course": {"type": "string", "description": "Qiziqqan kurs (ixtiyoriy)"},
            "note": {"type": "string"},
        }, "required": ["full_name", "phone"]}}},
    {"type": "function", "function": {
        "name": "confirm_pending_action",
        "description": "Kutilayotgan taklifni bazaga yozadi. FAQAT foydalanuvchi aniq 'ha/to'g'ri/saqla' degandan keyin chaqir.",
        "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {
        "name": "cancel_pending_action",
        "description": "Kutilayotgan taklifni bekor qiladi.",
        "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {
        "name": "search_students",
        "description": "O'quvchilarni ism yoki telefon bo'yicha qidiradi.",
        "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}},
    {"type": "function", "function": {
        "name": "api_get",
        "description": "EduYuz API dan ma'lumot o'qiydi (GET). Masalan /students, /groups/<id>, /payments, /attendance/group/<id>.",
        "parameters": {"type": "object", "properties": {
            "path": {"type": "string", "description": "Masalan /students"},
            "params": {"type": "object", "description": "Query parametrlar, masalan {\"search\": \"Ali\"}"},
        }, "required": ["path"]}}},
    {"type": "function", "function": {
        "name": "propose_api_write",
        "description": "Har qanday o'zgartirishni (POST/PATCH/DELETE) TAKLIF qiladi: to'lov, davomat, guruh, o'qituvchi, xarajat, tahrirlash, o'chirish. Bazaga hali yozmaydi; foydalanuvchi tasdiqlagach confirm_pending_action yozadi.",
        "parameters": {"type": "object", "properties": {
            "method": {"type": "string", "enum": ["POST", "PATCH", "DELETE"]},
            "path": {"type": "string"},
            "body": {"type": "object", "description": "So'rov tanasi (DELETE uchun bo'sh)"},
            "summary": {"type": "string", "description": "Foydalanuvchiga o'qib beriladigan qisqa tavsif"},
        }, "required": ["method", "path", "summary"]}}},
    {"type": "function", "function": {
        "name": "list_groups",
        "description": "Markazdagi guruhlar ro'yxati.",
        "parameters": {"type": "object", "properties": {}}}},
]


class ToolExecutor:
    def __init__(self, client):
        self.client = client
        self.pending = None  # {"kind": "student"|"lead", "args": {...}}

    def describe_pending(self):
        return self.pending

    def run(self, name, args):
        """Natijani JSON-matn sifatida qaytaradi (AI shuni o'qiydi). Xatolar ham matn: AI foydalanuvchiga tushuntiradi."""
        try:
            return json.dumps(self._dispatch(name, args or {}), ensure_ascii=False)
        except (EduYuzError, ValueError) as e:
            return json.dumps({"error": str(e)}, ensure_ascii=False)
        except Exception as e:  # tarmoq va h.k.
            return json.dumps({"error": f"Kutilmagan xato: {e}"}, ensure_ascii=False)

    def _dispatch(self, name, a):
        if name == "propose_add_student":
            args = {"full_name": a.get("full_name", "").strip(), "parent_phone": normalize_phone(a.get("parent_phone", ""))}
            if not args["full_name"]:
                raise ValueError("Ism aytilmagan")
            for k in ("phone", "notes"):
                if a.get(k):
                    args[k] = normalize_phone(a[k]) if k == "phone" else a[k]
            self.pending = {"kind": "student", "args": args}
            return {"status": "pending", "message": "Foydalanuvchidan tasdiq so'ra", "data": args}
        if name == "propose_add_lead":
            args = {"full_name": a.get("full_name", "").strip(), "phone": normalize_phone(a.get("phone", ""))}
            if not args["full_name"]:
                raise ValueError("Ism aytilmagan")
            for k in ("course", "note"):
                if a.get(k):
                    args[k] = a[k]
            self.pending = {"kind": "lead", "args": args}
            return {"status": "pending", "message": "Foydalanuvchidan tasdiq so'ra", "data": args}
        if name == "api_get":
            return json.loads(shrink(self.client._req("GET", check_path(a.get("path")), params=a.get("params") or None)))
        if name == "propose_api_write":
            method = (a.get("method") or "").upper()
            if method not in ("POST", "PATCH", "DELETE"):
                raise ValueError("method POST, PATCH yoki DELETE bo'lishi kerak")
            args = {"method": method, "path": check_path(a.get("path")), "body": a.get("body") or {},
                    "summary": a.get("summary") or ""}
            self.pending = {"kind": "api", "args": args}
            return {"status": "pending", "message": "Foydalanuvchiga summary ni o'qib, tasdiq so'ra", "data": args}
        if name == "confirm_pending_action":
            if not self.pending:
                raise ValueError("Tasdiqlanadigan taklif yo'q")
            p, self.pending = self.pending, None
            if p["kind"] == "api":
                x = p["args"]
                kw = {} if x["method"] == "DELETE" else {"json": x["body"]}
                res = self.client._req(x["method"], x["path"], **kw)
                return {"status": "saved", "result": json.loads(shrink(res))}
            if p["kind"] == "student":
                res = self.client.add_student(**p["args"])
                return {"status": "saved", "kind": "student", "id": res.get("id"), "fullName": res.get("fullName")}
            res = self.client.add_lead(**p["args"])
            return {"status": "saved", "kind": "lead", "id": res.get("id")}
        if name == "cancel_pending_action":
            self.pending = None
            return {"status": "cancelled"}
        if name == "search_students":
            return {"students": self.client.search_students(a.get("query", ""))}
        if name == "list_groups":
            return {"groups": self.client.list_groups()}
        raise ValueError(f"Noma'lum asbob: {name}")
