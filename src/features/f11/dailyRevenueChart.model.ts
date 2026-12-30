import { isoDateToDisplay, parseDateOnly } from '../../utils/dateTime';
import type { CampaignAnalytics } from './f11.types';

export const chartDate = (date: string) => isoDateToDisplay(date).replaceAll('/', '-');

const exactVnd = new Intl.NumberFormat('vi-VN', { maximumSignificantDigits: 21 });
export const chartAmount = (value: number) => exactVnd.format(value) + ' VND';

export function dailyRevenueModel(data: CampaignAnalytics) {
  if (data.revenueCoverage !== 'COMPLETE' || !Number.isFinite(data.storeRevenue) || !Array.isArray(data.dailyRevenue)) return null;
  const rows = [...data.dailyRevenue];
  if (rows.some(row => !row || !parseDateOnly(row.date) || !Number.isFinite(row.revenue))) return null;
  if (!rows.length) return data.storeRevenue === 0 ? 'empty' : null;
  if (!data.timeZone || !Array.isArray(data.intervals)) return null;
  try {
    const local = new Intl.DateTimeFormat('en-CA', {timeZone:data.timeZone, year:'numeric', month:'2-digit', day:'2-digit'});
    const windows = data.intervals.map(i => {
      const start = Date.parse(i.startAt), end = i.endAt === null ? null : Date.parse(i.endAt);
      if (end !== null && end <= start) throw new RangeError('Invalid interval');
      return { start: local.format(start), end: end === null ? null : local.format(end - 1) };
    });
    const points = rows.sort((a,b) => a.date.localeCompare(b.date)).map(row => ({...row, day:Date.parse(row.date+'T00:00:00Z')/86400000}));
    const segments: (typeof points)[] = [];
    let previousWindow: typeof windows[number] | undefined;
    let low = 0, high = 0;
    for (const [i, point] of points.entries()) {
      const prev = points[i-1];
      if (prev?.day === point.day) return null;
      const active = windows.filter(w => w.start <= point.date && (!w.end || point.date <= w.end));
      if (!active.length) return null;
      // A date shared by two windows is one Backend aggregate. Keep it isolated.
      const window = active.length === 1 ? active[0] : undefined;
      if (!prev || point.day !== prev.day+1 || !window || window !== previousWindow) segments.push([]);
      previousWindow = window;
      segments[segments.length-1].push(point);
      low = Math.min(low, point.revenue);
      high = Math.max(high, point.revenue);
    }
    const rough = (high-low || 4)/4;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step = ([1,2,2.5,5,10].find(n => n*magnitude >= rough) ?? 10)*magnitude;
    if (!Number.isFinite(step) || step <= 0) return null;
    const min = Math.floor(low/step)*step, max = (Math.ceil(high/step) || (low===0 ? 4 : 0))*step;
    if (!Number.isFinite(max-min) || max<=min) return null;
    const peak = Math.max(-low,high);
    const [divisor,unit] = peak>=1e9 ? [1e9,'Billion VND'] : peak>=1e6 ? [1e6,'Million VND'] : peak>=1e3 ? [1e3,'Thousand VND'] : [1,'VND'];
    const ticks = Array.from({length:1+Math.round((max-min)/step)}, (_,i)=>min+i*step);
    return { points, segments, min, max, ticks, divisor, unit };
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) return null;
    throw error;
  }
}
