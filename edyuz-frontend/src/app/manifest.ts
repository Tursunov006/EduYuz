import type { MetadataRoute } from 'next';

// Xodimlar uchun o'rnatiladigan ilova (PWA / Android TWA). O'quvchi-ota-ona mini ilovasi alohida: public/manifest.json (/app).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: "EduYuz CRM: o'quv markazi boshqaruvi",
    short_name: 'EduYuz',
    description: "O'quv markazlari uchun CRM: o'quvchilar, guruhlar, davomat va to'lovlar",
    lang: 'uz',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#ffffff',
    theme_color: '#4f46e5',
    categories: ['education', 'business', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
