export function CatalogLimitMeter({ label, count, limit }: { label: string; count: number; limit: number }) {
  const fill = count >= limit ? 'bg-red-600' : count >= limit * 0.9 ? 'bg-amber-500' : 'bg-[#356B54]';
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit}
    aria-valuenow={Math.min(count, limit)} aria-valuetext={`${count} of ${limit}`}
    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF0EC]">
    <div className={`h-full rounded-full ${fill}`} style={{ width: `${Math.min(100, count / limit * 100)}%` }} />
  </div>;
}
