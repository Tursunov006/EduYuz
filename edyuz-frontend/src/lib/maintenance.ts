// Texnik ishlar rejimi. Server (API) va Telegram bot ishlashda qoladi, ma'lumotlarga tegilmaydi.
//
// 1) Vaqtli rejim: `endsAt` gacha barcha sahifalar o'rniga "Texnik nosozlik" sahifasi chiqadi
//    (src/proxy.ts), vaqt o'tgach o'zi o'chadi. Muddatidan oldin ochish: `endsAt` ni o'tgan vaqtga qo'ying.
// 2) Qo'lda rejim: `on` ni true qiling; qaytarish uchun false qilib, qayta deploy qiling.
export const MAINTENANCE = {
  on: false,
  until: '22:00', // Toshkent vaqti (qo'lda rejim uchun)
  endsAt: '2026-12-16T04:00:00+05:00',
  endsAtLabel: '16-dekabr, soat 04:00',
};
