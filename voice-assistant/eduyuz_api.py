"""EduYuz REST API klienti. Baza bilan to'g'ridan-to'g'ri emas, faqat API orqali ishlaydi
(shunda tekshiruvlar va markaz izolyatsiyasi saqlanadi)."""
import re

import requests

import config


class EduYuzError(Exception):
    pass


def normalize_phone(raw: str) -> str:
    """'90 123 45 67', '+998901234567', '998 90 ...' -> '+998901234567'. Noto'g'ri bo'lsa ValueError."""
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 9:
        digits = "998" + digits
    if len(digits) != 12 or not digits.startswith("998"):
        raise ValueError(f"Telefon raqam noto'g'ri: {raw!r}. +998 va 9 ta raqam kerak.")
    return "+" + digits


class EduYuzClient:
    def __init__(self, base_url=None, phone=None, password=None, session=None):
        self.base = (base_url or config.EDUYUZ_API_URL).rstrip("/")
        self.phone = phone or config.EDUYUZ_PHONE
        self.password = password or config.EDUYUZ_PASSWORD
        self.http = session or requests.Session()
        self.token = None

    def login(self):
        if not self.phone or not self.password:
            raise EduYuzError(".env faylda EDUYUZ_PHONE va EDUYUZ_PASSWORD kiritilmagan")
        r = self.http.post(f"{self.base}/auth/login", json={"phone": self.phone, "password": self.password}, timeout=20)
        data = self._json(r)
        if data.get("twoFactorRequired"):
            raise EduYuzError("Bu hisobda 2 bosqichli kirish yoqilgan. Yordamchi uchun alohida admin hisobi ishlating.")
        self.token = data.get("accessToken")
        if not self.token:
            raise EduYuzError("Kirish muvaffaqiyatsiz: token olinmadi")

    def _json(self, r):
        try:
            data = r.json()
        except ValueError:
            data = {}
        if r.status_code >= 400:
            msg = data.get("message") if isinstance(data, dict) else None
            if isinstance(msg, list):
                msg = "; ".join(msg)
            raise EduYuzError(msg or f"Server xatosi ({r.status_code})")
        return data

    def _req(self, method, path, **kw):
        if not self.token:
            self.login()
        headers = {"Authorization": f"Bearer {self.token}"}
        r = self.http.request(method, f"{self.base}{path}", headers=headers, timeout=20, **kw)
        if r.status_code == 401:  # token eskirgan
            self.login()
            headers = {"Authorization": f"Bearer {self.token}"}
            r = self.http.request(method, f"{self.base}{path}", headers=headers, timeout=20, **kw)
        return self._json(r)

    # --- amallar ---
    def add_student(self, full_name, parent_phone, phone=None, notes=None, birth_date=None, address=None):
        body = {"fullName": full_name.strip(), "parentPhone": normalize_phone(parent_phone)}
        if phone:
            body["phone"] = normalize_phone(phone)
        if notes:
            body["notes"] = notes
        if birth_date:
            body["birthDate"] = birth_date
        if address:
            body["address"] = address
        return self._req("POST", "/students", json=body)

    def add_lead(self, full_name, phone, course=None, note=None):
        body = {"fullName": full_name.strip(), "phone": normalize_phone(phone), "source": "ovozli-yordamchi"}
        if course:
            body["course"] = course
        if note:
            body["note"] = note[:500]
        return self._req("POST", "/instagram/lead", json=body)

    def search_students(self, query):
        data = self._req("GET", "/students", params={"search": query})
        items = data if isinstance(data, list) else data.get("items", [])
        return [{"id": s.get("id"), "fullName": s.get("fullName"), "parentPhone": s.get("parentPhone"),
                 "status": s.get("status")} for s in items[:10]]

    def list_groups(self):
        data = self._req("GET", "/groups")
        items = data if isinstance(data, list) else data.get("items", [])
        return [{"id": g.get("id"), "name": g.get("name")} for g in items]

    def add_student_to_group(self, group_id, student_id):
        return self._req("POST", f"/groups/{group_id}/students", json={"studentId": student_id})
