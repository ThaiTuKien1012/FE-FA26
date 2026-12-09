import { Info, type LucideIcon } from 'lucide-react';

interface Props {
  title: string;
  description: string;
  items?: ReadonlyArray<{ icon: LucideIcon; title: string; description: string }>;
}

export function PolicyInformationPanel({ title, description, items = [] }: Props) {
  return <aside aria-label={title} className="min-w-0 rounded-xl border-l-4 border-[#356B54] bg-[#EDF5F0] p-4 text-sm leading-5 text-[#40594C] sm:p-5">
    <div className="flex items-start gap-3">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#DCEBE1] text-[#356B54]"><Info size={18} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold text-[#1E3A2F]">{title}</h2>
        <p className="mt-1">{description}</p>
        {items.length > 0 && <div className="mt-3 grid gap-3 border-t border-[#D4E4D8] pt-3 sm:grid-cols-2">
          {items.map(({ icon: Icon, title: itemTitle, description: detail }) => <div key={itemTitle} className="flex min-w-0 items-start gap-2">
            <Icon size={16} className="mt-0.5 shrink-0 text-[#356B54]" aria-hidden="true" />
            <div><h3 className="font-semibold text-[#1E3A2F]">{itemTitle}</h3><p>{detail}</p></div>
          </div>)}
        </div>}
      </div>
    </div>
  </aside>;
}
