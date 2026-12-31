import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { useActiveCampaignAnalytics } from './useActiveCampaignAnalytics';
import { chartAmount, chartDate, dailyRevenueModel } from './dailyRevenueChart.model';

type Series = Exclude<ReturnType<typeof dailyRevenueModel>, null | 'empty'>;
const height = 218, top = 14, bottom = 184;
const tickFormat = new Intl.NumberFormat('en', {maximumSignificantDigits:8});

function RevenuePlot({ series }: { series: Series }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [selected, select] = useState<number | null>(null);
  const gradient = useId();
  useEffect(() => {
    const element = host.current!;
    const observer = new ResizeObserver(() => setWidth(Math.max(160, element.clientWidth)));
    observer.observe(element);
    const dismiss = (event: PointerEvent) => { if (!element.contains(event.target as Node)) select(null); };
    document.addEventListener('pointerdown', dismiss);
    return () => { observer.disconnect(); document.removeEventListener('pointerdown', dismiss); };
  }, []);
  const { points, min, max, ticks, divisor } = series;
  const first = points[0], last = points[points.length-1];
  const left = 12 + Math.max(...ticks.map(v => tickFormat.format(v/divisor).length))*7;
  const right = width - 10;
  const x = (day: number) => first.day === last.day ? (left+right)/2 : left+(day-first.day)/(last.day-first.day)*(right-left);
  const y = (value: number) => bottom-(value-min)/(max-min)*(bottom-top);
  function pickPoint(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    let nearest: number | null = null;
    let distance = event.pointerType === 'touch' ? 24 : 15;
    for (const [index, point] of points.entries()) {
      const delta = Math.hypot(x(point.day) - offsetX, y(point.revenue) - offsetY);
      if (delta <= distance) {
        nearest = index;
        distance = delta;
      }
    }
    select(nearest);
  }
  const active = selected === null ? null : points[selected];
  const dateLabel = new Intl.DateTimeFormat('en-GB', {timeZone:'UTC',day:'numeric',month:'short', ...(first.date.slice(0,4)!==last.date.slice(0,4) ? {year:'2-digit'} : {})});
  let lastLabel = -Infinity;
  const labels = points.filter((p,i) => {
    if (i!==0 && i!==points.length-1 && (x(p.day)-lastLabel<86 || right-x(p.day)<92)) return false;
    lastLabel=x(p.day); return true;
  });
  const description = (point: typeof first) => chartDate(point.date)+' · '+chartAmount(point.revenue);
  return <div ref={host} className="f11-daily-plot">
    <svg width="100%" height={height} viewBox={'0 0 '+width+' '+height} role="slider" tabIndex={0}
      aria-label="Daily Store Revenue by date" aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={(selected ?? 0)+1}
      aria-valuetext={description(active ?? first)} onFocus={()=>select(index => index ?? 0)} onPointerDown={pickPoint} onPointerMove={pickPoint} onBlur={()=>select(null)}
      onKeyDown={event=>{
        const index=selected ?? 0;
        if (event.key==='Escape') select(null);
        else if (event.key==='Home') select(0);
        else if (event.key==='End') select(points.length-1);
        else if (event.key==='ArrowRight' || event.key==='ArrowUp') select(Math.min(points.length-1,index+1));
        else if (event.key==='ArrowLeft' || event.key==='ArrowDown') select(Math.max(0,index-1));
        else return;
        event.preventDefault();
      }} onPointerLeave={e=>{if(e.pointerType==='mouse') select(null);}}>
      <defs><linearGradient id={gradient} x1="0%" y1="0%" x2="0%" y2="100%"><stop stopColor="#52B689" stopOpacity=".28"/><stop offset="1" stopColor="#52B689" stopOpacity=".02"/></linearGradient></defs>
      {ticks.map(t=><g key={t}><line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke="#d7e2db" strokeDasharray={t===0 ? undefined : '4 4'}/><text x={left-6} y={y(t)+4} textAnchor="end">{tickFormat.format(t/divisor)}</text></g>)}
      {series.segments.map(segment=>{
        const line=segment.map((p,i)=>(i?'L':'M')+x(p.day)+' '+y(p.revenue)).join(' ');
        return <g key={segment[0].date}><path d={line+' L'+x(segment[segment.length-1].day)+' '+y(0)+' L'+x(segment[0].day)+' '+y(0)+' Z'} fill={'url(#'+gradient+')'}/><path d={line} fill="none" stroke="#31815B" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round"/></g>;
      })}
      {points.map((p,i)=><circle key={p.date} cx={x(p.day)} cy={y(p.revenue)} r={selected===i?7:4} fill="#31815B" stroke={selected===i?'#bde7cd':'white'} strokeWidth={selected===i?3:1.5}/>)}
      {labels.map(p=><text key={p.date} x={x(p.day)} y={height-8} textAnchor={points.length===1?'middle':p===first?'start':p===last?'end':'middle'}>{dateLabel.format(p.day*86400000)}</text>)}
      {points.map((p,i)=><circle key={p.date} cx={x(p.day)} cy={y(p.revenue)} r="15" fill="transparent"/>)}
    </svg>
    {active && <span className="f11-daily-tip" role="tooltip" style={{left:'clamp(0px, '+(x(active.day)-75)+'px, 100% - min(150px, 100%))',top:y(active.revenue)>65?y(active.revenue)-58:y(active.revenue)+12}}>{chartDate(active.date)}<strong>{chartAmount(active.revenue)}</strong></span>}
  </div>;
}

export function DailyStoreRevenueChart({ current }: { current: ReturnType<typeof useActiveCampaignAnalytics> }) {
  const series = useMemo(()=>current.data ? dailyRevenueModel(current.data) : null,[current.data]);
  const message = current.layout.error || current.analytics.error ? 'Unable to load daily revenue.' :
    !current.layout.settled ? 'Loading daily revenue…' : !current.campaign ? 'No active campaign.' :
    !current.analytics.settled ? 'Loading daily revenue…' : series === 'empty' ? 'No revenue recorded yet.' : !series ? 'Daily revenue is unavailable.' : null;
  const plot = typeof series === 'object' ? series : null;
  return <section className="f11-panel f11-daily" aria-label="Daily Store Revenue">
    <header><h2>Daily Store Revenue</h2>{plot && <span>{plot.unit}</span>}</header>
    {plot && <p><span className="sr-only">Recorded dates: </span>{chartDate(plot.points[0].date)}{plot.points.length>1 && ' – '+chartDate(plot.points[plot.points.length-1].date)}</p>}
    {message ? <div className="f11-daily-state" role="status">{message.startsWith('Loading') && <span className="f11-metric-skeleton"/>}{message}</div> : plot && <RevenuePlot key={current.campaignId} series={plot}/>}
  </section>;
}
