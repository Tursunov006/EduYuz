'use client';

import { motion } from 'framer-motion';
import { ArrowUpRight, ArrowDownRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const TONES = {
  indigo: 'from-indigo-500 to-blue-500',
  emerald: 'from-emerald-500 to-teal-500',
  violet: 'from-violet-500 to-fuchsia-500',
} as const;

// Statistika kartasi: ustiga olib borilganda 5 px ko'tariladi (framer-motion).
// `change` berilmasa (ma'lumot yo'q) foiz ko'rsatilmaydi: soxta raqam chiqmaydi.
export default function StatsCard({
  title,
  value,
  unit,
  change,
  icon: Icon,
  tone = 'indigo',
  children,
  className = '',
}: {
  title: string;
  value: React.ReactNode;
  unit?: string;
  change?: number | null;
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  children?: React.ReactNode;
  className?: string;
}) {
  const up = (change ?? 0) >= 0;
  return (
    <motion.div
      whileHover={{ y: -5 }}
      transition={{ type: 'spring', stiffness: 320, damping: 22 }}
      className={`bg-white border border-slate-200 rounded-2xl px-5 py-[18px] hover:shadow-md transition-shadow ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <p className="text-[13px] font-medium text-slate-500">{title}</p>
          <p className="flex items-baseline gap-1.5">
            <span className="text-[30px] font-bold text-slate-900 leading-tight">{value}</span>
            {unit && <span className="text-[13px] text-slate-500">{unit}</span>}
          </p>
          {change != null && (
            <p className={`flex items-center gap-1 text-sm font-medium ${up ? 'text-emerald-600' : 'text-rose-600'}`}>
              {up ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
              {Math.abs(change)}% o‘tgan oyga nisbatan
            </p>
          )}
          {children}
        </div>
        <span className={`w-11 h-11 rounded-xl bg-gradient-to-br ${TONES[tone]} text-white flex items-center justify-center shrink-0 shadow-sm`}>
          <Icon size={20} />
        </span>
      </div>
    </motion.div>
  );
}
