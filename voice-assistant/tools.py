"""AI uchun asboblar (function calling). Yozish amallari ikki bosqichli:
propose_* faqat taklif saqlaydi, confirm_pending_action foydalanuvchi 'ha' degandan keyingina bazaga yozadi."""
import json

from eduyuz_api import EduYuzError, normalize_phone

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
        if name == "confirm_pending_action":
            if not self.pending:
                raise ValueError("Tasdiqlanadigan taklif yo'q")
            p, self.pending = self.pending, None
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
