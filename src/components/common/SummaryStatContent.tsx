import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export const summaryStatCardClass = 'relative flex h-full min-w-0 flex-col rounded-2xl border border-[#E7E2D8] bg-white p-5 shadow-[0_1px_2px_rgba(30,58,47,0.03)]';

const tones = {
  total: { accent: '#748F80', icon: 'bg-[#EDF2EF] text-[#456653]', value: 'text-[#315344]' },
  active: { accent: '#6D9B7A', icon: 'bg-[#EAF5ED] text-[#3D7750]', value: 'text-[#307347]' },
  inactive: { accent: '#A0A99A', icon: 'bg-[#F1F3EE] text-[#727D66]', value: 'text-[#535F4C]' },
  pending: { accent: '#D6BD79', icon: 'bg-[#FFF8E4] text-[#89651C]', value: 'text-[#805A1D]' },
};

export function SummaryStatContent({ title, titleAs: Title = 'span', value, description, icon: Icon, tone }: {
  title: string;
  titleAs?: 'span' | 'h3';
  value: ReactNode;
  description: string;
  icon: LucideIcon;
  tone: keyof typeof tones;
}) {
  const colors = tones[tone];
  return <>
    <span aria-hidden="true" className="pointer-events-none absolute -inset-px rounded-[inherit] border-2 [mask-image:linear-gradient(180deg,black_0_16px,transparent_30px)]" style={{ borderColor: colors.accent }} />
    <span className="flex w-full items-start justify-between gap-2">
      <Title className="min-w-0 break-words pt-1 text-base font-semibold leading-5 text-[#384C40]">{title}</Title>
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${colors.icon}`}>
        <Icon aria-hidden="true" className="size-5" strokeWidth={1.7} />
      </span>
    </span>
    <span className={`mt-1.5 max-w-full break-words text-[42px] leading-none font-bold tracking-tight tabular-nums ${colors.value}`}>{value}</span>
    <span className="mt-1.5 text-sm leading-5 text-[#6D7974] sm:min-h-10">{description}</span>
  </>;
}
