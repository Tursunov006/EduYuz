'use client';

import { useEffect, useState } from 'react';
import { numVal } from '@/lib/format';
import { Plus, Search, Phone, Edit2, Trash2, Download, Send, Smartphone, MessageSquare, FileSpreadsheet, Copy, CheckCircle2, Archive } from 'lucide-react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import axios from 'axios';
import { useTranslation } from '@/lib/i18n/LanguageContext';
import { exportToExcel } from '@/lib/excelExport';

// Tur avtomatik: guruhi yo'q = o'quvchi, guruhga qo'shilgan = talaba
const kindOf = (x: any) => ((x.groups?.length || 0) > 0 ? 'talaba' : 'oquvchi');

// Yo'nalishlar (fanlar) bo'yicha bo'limlar
const DIRECTIONS = ['IT', 'Ingliz tili (Beginner)', 'Ingliz tili (CEFR)', 'Robototexnika', 'Boshqa'] as const;

// O'quvchining yo'nalishi: qo'lda tanlangan bo'lsa — o'sha; aks holda guruh nomi va izohdan aniqlanadi
function directionOf(x: any): string {
  if (x.direction && (DIRECTIONS as readonly string[]).includes(x.direction)) return x.direction;
  const text = `${(x.groups || []).join(' ')} ${x.notes || ''}`.toLowerCase();
  if (text.includes('cefr')) return 'Ingliz tili (CEFR)';
  if (/ingliz|english|ielts|beginner/.test(text)) return 'Ingliz tili (Beginner)';
  if (text.includes('robot')) return 'Robototexnika';
  if (/(^|[^a-z])it([^a-z]|$)|dastur|python|frontend|backend|kompyuter|web/.test(text)) return 'IT';
  return 'Boshqa';
}

export default function StudentsPage() {
  const { t } = useTranslation();
  const [students, setStudents] = useState<any[]>([]);
  // Har bir o'quvchi bo'yicha jami to'lagan (kirim) va yechilgan (oylik) summalar — balans qanday hosil bo'lganini ko'rsatish uchun
  const [ledger, setLedger] = useState<Record<string, { paid: number; charged: number; paidMonth: number }>>({});
  const [ledgerOk, setLedgerOk] = useState(false);
  // 'all' | 'paid' | 'unpaid' — shu oy to'lov qilganlar / qilmaganlar
  const [payFilter, setPayFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [centers, setCenters] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  // Ro'yxat filtri: hammasi yoki yo'nalish (fan) bo'yicha
  const [kindFilter, setKindFilter] = useState<string>('all');
  // Faol / kursni tugatgan (nofaol) / barchasi
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<any>(null);
  
  // Telegram havola uchun modal
  const [telegramLinkModal, setTelegramLinkModal] = useState({ isOpen: false, link: '', copied: false, name: '' });
  // Botning haqiqiy @nomi serverdan olinadi (havola va QR shu bilan yasaladi)
  const [botUsername, setBotUsername] = useState('');
  // Havola uchun QR kod (rasm sifatida)
  const [telegramQr, setTelegramQr] = useState('');

  // Forma ma'lumotlari
  const [form, setForm] = useState({
    centerId: '',
    fullName: '',
    middleName: '',
    kind: 'oquvchi',
    phone: '',
    parentPhone: '',
    balance: 0,
    discount: 0,
    discountAmount: 0,
    direction: '',
    status: 'active',
    passport: '',
    birthDate: '',
    address: '',
    notes: '',
  });

  async function fetchStudents() {
    try {
      setLoading(true);
      const [data, pays] = await Promise.all([
        apiFetch(`/students${search ? `?search=${encodeURIComponent(search)}` : ''}`),
        apiFetch('/payments').catch(() => null),
      ]);
      setStudents(data || []);
      if (Array.isArray(pays)) {
        const m: Record<string, { paid: number; charged: number; paidMonth: number }> = {};
        const now = new Date();
        for (const p of pays) {
          const id = p.studentId || p.student?.id;
          if (!id) continue;
          const a = Number(p.amount || 0);
          const row = (m[id] ||= { paid: 0, charged: 0, paidMonth: 0 });
          if (a > 0) {
            row.paid += a;
            const d = new Date(p.paidAt);
            if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) row.paidMonth += a;
          } else row.charged += -a;
        }
        setLedger(m);
        setLedgerOk(true);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    apiFetch('/telegram/bot-info')
      .then((d: { username?: string | null }) => { if (!cancelled && d?.username) setBotUsername(d.username); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Telegram havolasi ochilganda QR kod yasaladi
  useEffect(() => {
    if (!telegramLinkModal.isOpen || !telegramLinkModal.link) return;
    let cancelled = false;
    import('qrcode')
      .then((Q) => Q.toDataURL(telegramLinkModal.link, { margin: 1, width: 360, color: { dark: '#111827', light: '#ffffff' } }))
      .then((url) => { if (!cancelled) setTelegramQr(url); })
      .catch(() => { if (!cancelled) setTelegramQr(''); });
    return () => { cancelled = true; };
  }, [telegramLinkModal.isOpen, telegramLinkModal.link]);

  useEffect(() => {
    fetchStudents();
  }, [search]);

  // Yuqori paneldagi global qidiruvdan kelgan so'z (?search=...) bilan boshlash
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('search');
    if (fromUrl) setSearch(fromUrl);
    const onSearch = (e: Event) => setSearch((e as CustomEvent<string>).detail || '');
    window.addEventListener('eduyuz:search', onSearch);
    return () => window.removeEventListener('eduyuz:search', onSearch);
  }, []);

  useEffect(() => {
    apiFetch('/centers').then((res) => {
      setCenters(res || []);
      if (res && res.length > 0) setForm((f) => ({ ...f, centerId: res[0].id }));
    }).catch(() => {});
  }, []);

  function handleOpenCreate() {
    setEditingStudent(null);
    setForm({
      centerId: centers[0]?.id || '',
      fullName: '',
      middleName: '',
      kind: 'oquvchi',
      phone: '',
      parentPhone: '',
      balance: 0,
      discount: 0,
      discountAmount: 0,
      direction: '',
      status: 'active',
      passport: '',
      birthDate: '',
      address: '',
      notes: '',
    });
    setIsModalOpen(true);
  }

  function handleOpenEdit(student: any) {
    setEditingStudent(student);
    setForm({
      centerId: student.centerId || centers[0]?.id || '',
      fullName: student.fullName,
      middleName: student.middleName || '',
      kind: student.kind || 'oquvchi',
      phone: student.phone || '',
      parentPhone: student.parentPhone,
      balance: Number(student.balance) || 0,
      discount: Number(student.discount) || 0,
      discountAmount: Number(student.discountAmount) || 0,
      direction: student.direction || '',
      status: student.status || 'active',
      passport: student.passport || '',
      birthDate: student.birthDate ? String(student.birthDate).slice(0, 10) : '',
      address: student.address || '',
      notes: student.notes || '',
    });
    setIsModalOpen(true);
  }

  // Kursni tugatgan o'quvchi o'chirilmaydi, Arxivga olinadi (to'lov tarixi saqlanadi)
  async function handleArchive(s: any) {
    if (!confirm(`"${s.fullName}" kursni tugatdimi? O'quvchi Arxiv bo'limiga o'tkaziladi.`)) return;
    try {
      await apiFetch(`/students/${s.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'inactive' }) });
      setStudents((prev) => prev.map((x) => (x.id === s.id ? { ...x, status: 'inactive' } : x)));
    } catch (err: any) {
      alert(err.message);
    }
  }

  async function handleDelete(id: string, name: string) {
    const ok = confirm(
      `"${name}"ni butunlay o'chirmoqchimisiz?\n\n` +
        `Diqqat: o'quvchining barcha to'lovlari ham o'chadi va kassa hisobotidan chiqib ketadi ` +
        `(shaxsiy ma'lumotlari Arxivdagi "O'quvchilar bazasi"da saqlanib qoladi). ` +
        `Kursni tugatgan o'quvchini o'chirmasdan, "Arxivga olish" tugmasi bilan arxivga o'tkazish tavsiya etiladi.`,
    );
    if (!ok) return;
    try {
      await apiFetch(`/students/${id}`, { method: 'DELETE' });
      fetchStudents();
    } catch (err: any) {
      alert(err.message);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingStudent) {
        await apiFetch(`/students/${editingStudent.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: form.fullName,
            middleName: form.middleName,
            kind: form.kind,
            phone: form.phone,
            parentPhone: form.parentPhone,
            discount: Number(form.discount) || 0,
            discountAmount: Number(form.discountAmount) || 0,
            direction: form.direction,
            status: form.status,
            passport: form.passport,
            birthDate: form.birthDate || undefined,
            address: form.address,
            notes: form.notes,
          }),
        });
      } else {
        await apiFetch('/students', {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            balance: Number(form.balance),
            discount: Number(form.discount) || 0,
            discountAmount: Number(form.discountAmount) || 0,
            direction: form.direction,
            birthDate: form.birthDate || undefined,
          }),
        });
      }
      setIsModalOpen(false);
      fetchStudents();
    } catch (err: any) {
      alert(err.message);
    }
  }

  function handleExportExcel() {
    if (students.length === 0) return alert(t('dash.exportExcel', 'Eksport qilish uchun ma’lumot topilmadi'));
    exportToExcel(
      `EduYuz_Oquvchilar_${new Date().toISOString().split('T')[0]}`,
      [
        { header: t('students.name', 'O‘quvchi F.I.SH'), key: 'fullName', width: 240 },
        { header: 'Otasining ismi', key: 'middleName', width: 160, format: (v) => v || '—' },
        { header: 'Turi', key: 'kind', width: 90, align: 'center', format: (v) => (v === 'talaba' ? 'Talaba' : 'O‘quvchi') },
        { header: t('students.phone', 'Shaxsiy Telefon'), key: 'phone', width: 160, align: 'center' },
        { header: 'Ota-ona telefoni', key: 'parentPhone', width: 160, align: 'center' },
        { header: 'Izoh', key: 'notes', width: 260, format: (v) => v || '—' },
        {
          header: t('students.balance', 'Hisob Balansi (so‘m)'),
          key: 'balance',
          width: 180,
          isCurrency: true,
          format: (val) => `${Number(val || 0).toLocaleString('uz-UZ')} so'm`,
        },
        {
          header: t('students.status', 'Holati'),
          key: 'status',
          width: 130,
          align: 'center',
          format: (val) => (val === 'active' ? 'Faol' : val === 'dropped' ? 'Kelmagan' : 'Kursni tugatgan'),
        },
      ],
      students.map((x) => ({ ...x, kind: kindOf(x) })),
      {
        title: "EduYuz CRM — Markaz O'quvchilari Bazasi",
        summaryLabel: "JAMI RO'YXATDAGI O'QUVCHILAR:",
        summaryValue: `${students.length} nafar`,
      }
    );
  }

  // Kursni tugatgan (nofaol) o'quvchilar Arxiv bo'limida
  // Ro'yxatda faol va "Kelmagan" o'quvchilar turadi; faqat "Kursni tugatgan"lar Arxivga o'tadi
  const activeAll = students.filter((x) => x.status !== 'inactive');
  const byKind = activeAll.filter((x) => kindFilter === 'all' || directionOf(x) === kindFilter);
  const paidThisMonth = (x: any) => (ledger[x.id]?.paidMonth || 0) > 0;
  const paidCount = byKind.filter(paidThisMonth).length;
  const unpaidCount = byKind.length - paidCount;
  const visibleStudents = byKind.filter((x) => payFilter === 'all' || (payFilter === 'paid') === paidThisMonth(x));
  const MONTH_NAMES = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
  const monthName = MONTH_NAMES[new Date().getMonth()];
  const archivedCount = students.length - activeAll.length;
  // Bitta Telegram chatga ko'p o'quvchi ulangan bo'lsa — odatda xodim QR'ni o'z telefonida ochgan.
  // Aka-uka/opa-singil uchun 3 tagacha normal, undan ko'pi shubhali.
  const SHARED_CHAT_LIMIT = 3;
  const chatCount: Record<string, number> = {};
  activeAll.forEach((x: any) => { if (x.parentChatId) chatCount[String(x.parentChatId)] = (chatCount[String(x.parentChatId)] || 0) + 1; });
  const sharedChat = (x: any) => (x.parentChatId ? chatCount[String(x.parentChatId)] || 0 : 0) > SHARED_CHAT_LIMIT;
  const sharedCount = activeAll.filter(sharedChat).length;

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto pb-10">
      {/* Sarlavha */}
      <div>
        <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900 leading-tight">{t('students.title', 'O‘quvchilar')}</h1>
        <p className="text-sm text-slate-500 mt-1">
          O‘quvchilar: <span className="font-semibold text-slate-700">{visibleStudents.length} ta</span>
          {archivedCount > 0 && (
            <>
              {' · '}
              <Link href="/archive" className="text-indigo-600 hover:underline">
                Arxivda {archivedCount} ta
              </Link>
            </>
          )}
        </p>
      </div>

      {sharedCount > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          ⚠️ {sharedCount} ta o‘quvchi bitta Telegram chatga ulangan. Ehtimol QR/havola ota-ona emas, xodim telefonida ochilgan —
          ularning xabarlari ota-onalarga yetmaydi. Bu o‘quvchilarni Telegramdan uzib, ota-onaning o‘zi ulansin.
        </div>
      )}

      {/* Asboblar paneli: qidiruv va amallar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="flex items-center gap-2.5 h-10 w-full sm:w-80 px-3.5 rounded-xl bg-white border border-slate-200 focus-within:border-indigo-400 transition-colors">
          <Search size={16} className="text-slate-500 shrink-0" />
          <input
            type="text"
            placeholder="Ism yoki telefon bo‘yicha qidirish"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-800 placeholder:text-slate-500 focus:outline-none"
          />
        </label>
        <div className="sm:ml-auto flex gap-2.5">
          <button
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-white border border-slate-200 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition"
          >
            <FileSpreadsheet size={16} /> Excel
          </button>
          <button
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-500 transition"
          >
            <Plus size={16} /> O‘quvchi qo‘shish
          </button>
        </div>
      </div>

      {/* Barchasi + yo'nalishlar (fanlar) */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: 'all', label: 'Barchasi', count: activeAll.length },
          ...DIRECTIONS.map((d) => ({ key: d as string, label: d as string, count: activeAll.filter((x) => directionOf(x) === d).length })),
        ].map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setKindFilter(f.key)}
            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-sm font-medium border transition ${
              kindFilter === f.key
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {f.label}
            <span className={`text-xs ${kindFilter === f.key ? 'text-indigo-100' : 'text-slate-400'}`}>{f.count}</span>
          </button>
        ))}
      </div>

      {/* Shu oy to'lov qilganlar / qilmaganlar */}
      {ledgerOk && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 mr-1">{monthName} oyi:</span>
          {([
            { key: 'all', label: 'Hammasi', count: byKind.length, on: 'bg-slate-800 border-slate-800 text-white' },
            { key: 'paid', label: 'To‘lov qilindi', count: paidCount, on: 'bg-emerald-600 border-emerald-600 text-white' },
            { key: 'unpaid', label: 'To‘lov qilinmadi', count: unpaidCount, on: 'bg-rose-600 border-rose-600 text-white' },
          ] as const).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setPayFilter(f.key)}
              className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-sm font-medium border transition ${
                payFilter === f.key ? f.on : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
              <span className={`text-xs ${payFilter === f.key ? 'text-white/80' : 'text-slate-400'}`}>{f.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Jadval */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[760px]">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-500">
              <tr>
                <th className="h-11 px-5 font-semibold">O‘quvchi</th>
                <th className="h-11 px-5 font-semibold">Telefon</th>
                <th className="h-11 px-5 font-semibold">Ota-ona telefoni</th>
                <th className="h-11 px-5 font-semibold">Summa</th>
                {ledgerOk && <th className="h-11 px-5 font-semibold">{monthName} oyi</th>}
                <th className="h-11 px-5 font-semibold">Holat</th>
                <th className="h-11 px-5" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="py-24 text-center text-slate-500">Yuklanmoqda...</td></tr>
              ) : visibleStudents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-24 px-4 text-center">
                    <p className="text-[15px] font-semibold text-slate-600">
                      {search || kindFilter !== 'all' ? 'Hech narsa topilmadi' : 'Hali faol o‘quvchi yo‘q'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {search
                        ? `«${search}» bo‘yicha o‘quvchi yo‘q. Boshqa ism yoki raqam bilan qidiring`
                        : kindFilter !== 'all'
                          ? `«${kindFilter}» yo‘nalishida hali o‘quvchi yo‘q. O‘quvchini tahrirlab yo‘nalishini tanlang`
                          : '«O‘quvchi qo‘shish» tugmasi bilan birinchi o‘quvchini kiriting'}
                    </p>
                    {!search && kindFilter === 'all' && (
                      <button onClick={handleOpenCreate} className="mt-3 text-xs font-semibold text-indigo-600 hover:underline">
                        O‘quvchi qo‘shish
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                visibleStudents.map((s, idx) => {
                  const bal = Number(s.balance || 0);
                  return (
                    <tr key={s.id} className="border-t border-slate-200 hover:bg-slate-50 transition-colors">
                      <td
                        className="px-5 py-3.5 cursor-pointer"
                        onClick={() => handleOpenEdit(s)}
                        title="Tahrirlash uchun bosing"
                      >
                        <div className="flex items-center gap-3">
                          <span className="w-6 shrink-0 text-right text-xs font-semibold text-slate-400 tabular-nums">{idx + 1}</span>
                          <span className="w-9 h-9 rounded-full bg-indigo-500/10 text-indigo-700 flex items-center justify-center text-sm font-bold shrink-0">
                            {(s.fullName || '?')[0]}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-slate-800 truncate hover:text-indigo-600">
                                {s.fullName}
                              </span>
                              {Number(s.discount) > 0 && (
                                <span title="Oylik to‘lovdan chegirma" className="inline-flex items-center h-5 px-2 rounded-md bg-emerald-500/10 text-emerald-700 text-[11px] font-semibold shrink-0">-{s.discount}%</span>
                              )}
                              {Number(s.discountAmount) > 0 && (
                                <span title="Oylik to‘lovdan chegirma (so‘m)" className="inline-flex items-center h-5 px-2 rounded-md bg-emerald-500/10 text-emerald-700 text-[11px] font-semibold shrink-0 whitespace-nowrap">
                                  -{Number(s.discountAmount).toLocaleString('uz-UZ').replace(/,/g, ' ')} so‘m
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 truncate">
                              {s.groups?.[0]?.group?.name || 'Guruhsiz'}
                            </p>
                            {s.notes && (
                              <p className="text-xs text-amber-700 bg-amber-50 rounded px-1.5 py-0.5 mt-1 w-max min-w-0 max-w-[300px] whitespace-pre-wrap break-words">
                                Izoh: {s.notes}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 whitespace-nowrap">{s.phone || '—'}</td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <p className="text-slate-600">{s.parentPhone || '—'}</p>
                        <p className={`text-xs ${sharedChat(s) ? 'text-amber-600' : s.parentChatId ? 'text-sky-600' : 'text-slate-500'}`}>
                          {sharedChat(s)
                            ? `⚠️ Umumiy chat (${chatCount[String(s.parentChatId)]} ta o‘quvchi)`
                            : s.parentChatId ? 'Telegram ulangan' : 'Telegram ulanmagan'}
                        </p>
                      </td>
                      <td
                        className={`px-5 py-3.5 font-semibold whitespace-nowrap ${bal < 0 ? 'text-rose-600' : (ledger[s.id]?.paid || 0) > 0 ? 'text-emerald-600' : 'text-slate-600'}`}
                      >
                        {/* Qarzi bo'lsa — qarz summasi (to'lov qilinganda kamayadi), bo'lmasa — jami to'lagan summasi */}
                        {bal < 0
                          ? `-${Math.abs(bal).toLocaleString('uz-UZ').replace(/,/g, ' ')} so‘m`
                          : (ledger[s.id]?.paid || 0) > 0
                            ? `${(ledger[s.id]?.paid || 0).toLocaleString('uz-UZ').replace(/,/g, ' ')} so‘m`
                            : bal > 0
                              ? `${bal.toLocaleString('uz-UZ').replace(/,/g, ' ')} so‘m`
                              : <span className="font-medium text-slate-400">To‘lov yo‘q</span>}
                      </td>
                      {ledgerOk && (
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          {paidThisMonth(s) ? (
                            <span className="inline-flex items-center h-6 px-2.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-700">
                              To‘lov qilindi
                            </span>
                          ) : (
                            <span className="inline-flex items-center h-6 px-2.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-600">
                              To‘lov qilinmadi
                            </span>
                          )}
                        </td>
                      )}
                      <td className="px-5 py-3.5">
                        {s.status === 'dropped' ? (
                          <span className="inline-flex items-center h-6 px-2.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-700">Kelmagan</span>
                        ) : bal < 0 ? (
                          <span className="inline-flex items-center h-6 px-2.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-600">Qarzdor</span>
                        ) : s.status === 'active' ? (
                          <span className="inline-flex items-center h-6 px-2.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600">Faol</span>
                        ) : s.status === 'dropped' ? (
                          <span className="inline-flex items-center h-6 px-2.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-700">Kelmagan</span>
                        ) : (
                          <span className="inline-flex items-center h-6 px-2.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-500">Kursni tugatgan</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            href={`/portal?studentId=${s.id}`}
                            target="_blank"
                            title="O‘quvchi portali"
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition"
                          >
                            <Smartphone size={16} />
                          </Link>
                          <button
                            onClick={() => {
                              const botUser = botUsername || process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || 'Aksioma_1_bot';
                              const link = `https://t.me/${botUser}?start=student_${s.id}`;
                              setTelegramLinkModal({ isOpen: true, link, copied: false, name: s.fullName });
                            }}
                            title="Telegram botga ulash havolasi"
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition"
                          >
                            <Send size={16} />
                          </button>
                          <button
                            onClick={async () => {
                              if (!s.parentPhone) return alert('Ota-ona telefon raqami kiritilmagan');
                              const msg = prompt(
                                `Ota-onaga (${s.parentPhone}) yuboriladigan SMS matni:`,
                                `EduYuz: Hurmatli ota-ona! Farzandingiz ${s.fullName} haqida ma'lumot olish uchun markaz ma'muriyatiga murojaat qilishingiz mumkin.`,
                              );
                              if (!msg) return;
                              try {
                                await axios.post('/sms/send', { phone: s.parentPhone, message: msg });
                                alert('SMS yuborildi');
                              } catch (err: any) {
                                alert(err?.response?.data?.message || 'SMS yuborishda xatolik');
                              }
                            }}
                            title="Ota-onaga SMS"
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition"
                          >
                            <MessageSquare size={16} />
                          </button>
                          <button
                            onClick={() => handleArchive(s)}
                            title="Arxivga olish (kursni tugatdi)"
                            aria-label="Arxivga olish"
                            className="p-2 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 transition"
                          >
                            <Archive size={16} />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(s)}
                            title="Tahrirlash"
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            onClick={() => handleDelete(s.id, s.fullName)}
                            title="O‘chirish"
                            className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 transition"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* O'quvchi qo'shish / tahrirlash Modali */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">
              {editingStudent ? "O'quvchini Tahrirlash" : "Yangi O'quvchi Qo'shish"}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              {!editingStudent && (
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">O'quv markazi</label>
                  <select
                    required
                    value={form.centerId}
                    onChange={(e) => setForm({ ...form, centerId: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                  >
                    {centers.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Familiya va ism</label>
                <input
                  required
                  type="text"
                  placeholder="Masalan: Ali Valiyev"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Otasining ismi</label>
                <input
                  type="text"
                  placeholder="Masalan: Karimovich / Karimovna"
                  maxLength={100}
                  value={form.middleName}
                  onChange={(e) => setForm({ ...form, middleName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">O'quvchining telefoni (ixtiyoriy)</label>
                <input
                  type="text"
                  placeholder="+998901234567"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Ota-onaning telefoni</label>
                <input
                  required
                  type="text"
                  placeholder="+998901234567"
                  value={form.parentPhone}
                  onChange={(e) => setForm({ ...form, parentPhone: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                />
              </div>
              {/* Shaxsiy ma'lumotlar: Arxivdagi o'quvchilar bazasiga avtomatik zaxiralanadi */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Pasport (seriya va raqam)</label>
                  <input
                    type="text"
                    placeholder="AA1234567"
                    maxLength={20}
                    value={form.passport}
                    onChange={(e) => setForm({ ...form, passport: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Tug‘ilgan sana</label>
                  <input
                    type="date"
                    value={form.birthDate}
                    onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Manzil</label>
                <input
                  type="text"
                  placeholder="Shahar, tuman, ko‘cha"
                  maxLength={255}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Yo‘nalish (fan)</label>
                <select
                  value={form.direction}
                  onChange={(e) => setForm({ ...form, direction: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                >
                  <option value="">Avtomatik (guruh va izohdan aniqlanadi)</option>
                  {DIRECTIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Izoh</label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  placeholder="Masalan: to‘lovni kech qiladi, ota-onasi bilan gaplashish kerak"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900 resize-y"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    {editingStudent ? 'Joriy balans' : "Boshlang'ich balans"}
                  </label>
                  <input
                    type="number"
                    value={form.balance}
                    disabled={!!editingStudent}
                    onChange={(e) => setForm({ ...form, balance: numVal(e) })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900 disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                  {editingStudent && (
                    <p className="mt-1 text-[10px] text-slate-500">Balans faqat Moliya va kassa bo‘limida to‘lov orqali o‘zgaradi</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Chegirma (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="0"
                    value={form.discount}
                    onChange={(e) => setForm({ ...form, discount: Math.min(100, Math.max(0, Math.round(numVal(e)))) })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">Oylik to‘lov shu foizga kamaytirib yechiladi</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Chegirma (so‘m)</label>
                  <input
                    type="number"
                    min={0}
                    placeholder="0"
                    value={form.discountAmount}
                    onChange={(e) => setForm({ ...form, discountAmount: Math.max(0, Math.round(numVal(e))) })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">Masalan 200000 — oylik to‘lovdan shu summa ayiriladi</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Holati</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm text-slate-900"
                  >
                    <option value="active">Faol</option>
                    <option value="inactive">Kursni tugatgan</option>
                    <option value="dropped">Kelmagan</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-sm text-slate-500 hover:text-slate-900"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl text-sm font-medium"
                >
                  Saqlash
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Telegram Link Modali */}
      {telegramLinkModal.isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[60]">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-md space-y-4 shadow-sm">
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Send className="text-sky-600" /> Telegram Havolasi
            </h2>
            <p className="text-sm text-slate-500">
              Ushbu havoladan nusxa oling va ota-onaga yuboring. Ota-ona havola ustiga bosib, Telegram botda <strong className="text-slate-900">/start</strong> buyrug'ini bersa, tizimga avtomatik ulanadi.
            </p>
            
            {telegramQr && (
              <div className="flex flex-col items-center gap-2 pt-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={telegramQr} alt="Telegram botga ulanish QR kodi" className="w-44 h-44 rounded-xl border border-slate-200" />
                {telegramLinkModal.name && (
                  <p className="text-xs font-semibold text-slate-700">{telegramLinkModal.name}</p>
                )}
                <a
                  href={telegramQr}
                  download={`telegram-qr-${(telegramLinkModal.name || 'oquvchi').replace(/[^a-zA-Z0-9]+/g, '-')}.png`}
                  className="text-xs font-semibold text-sky-600 hover:underline"
                >
                  QR rasmini yuklab olish
                </a>
              </div>
            )}

            <div className="flex items-center gap-2 mt-4">
              <input 
                type="text" 
                readOnly 
                value={telegramLinkModal.link} 
                className="flex-1 bg-slate-50 border border-slate-200 text-slate-600 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-sky-500/50"
              />
              <button 
                onClick={() => {
                  navigator.clipboard.writeText(telegramLinkModal.link);
                  setTelegramLinkModal(prev => ({ ...prev, copied: true }));
                  setTimeout(() => setTelegramLinkModal(prev => ({ ...prev, copied: false })), 2000);
                }}
                className={`p-2.5 rounded-xl transition flex items-center gap-2 ${
                  telegramLinkModal.copied 
                    ? 'bg-emerald-500/20 text-emerald-600' 
                    : 'bg-sky-600 hover:bg-sky-700 text-white'
                }`}
              >
                {telegramLinkModal.copied ? <CheckCircle2 size={18} /> : <Copy size={18} />}
              </button>
            </div>

            <div className="flex justify-end pt-4">
              <button
                onClick={() => { setTelegramQr(''); setTelegramLinkModal({ isOpen: false, link: '', copied: false, name: '' }); }}
                className="bg-slate-100 hover:bg-slate-200 text-slate-900 px-5 py-2 rounded-xl text-sm font-medium transition"
              >
                Yopish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
