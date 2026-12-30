import { expect, it } from 'vitest';
import type { CampaignAnalytics } from '../../src/features/f11/f11.types';
import { chartAmount, chartDate, dailyRevenueModel } from '../../src/features/f11/dailyRevenueChart.model';

const base: CampaignAnalytics = {
  campaignId: 7, name: 'Winter fixture', status:'ACTIVE', selectedLayoutId:null, timeZone:'Asia/Ho_Chi_Minh',
  historyCoverage:'COMPLETE', revenueCoverage:'COMPLETE', interactionCoverage:'UNAVAILABLE',
  intervals:[{startAt:'2023-12-30T17:00:00Z', endAt:null, layoutId:null}],
  storeRevenue:0, completedPaidOrders:0, totalClicks:null, totalAddToCartClicks:null, interactionBreakdown:[], dailyRevenue:[],
};
const point = (date:string, revenue:number) => ({date,revenue});
it('orders recorded dates without mutating or synthesizing missing days', () => {
  const rows = [point('2024-02-29',3),point('2024-01-01',2),point('2023-12-31',1)];
  Object.freeze(rows);
  const series = dailyRevenueModel({...base,storeRevenue:6,dailyRevenue:rows});
  if (!series || series==='empty') throw new Error('Expected series');
  expect(series.segments.map(s=>s.length)).toEqual([2,1]);
  expect(series.points[2].day-series.points[1].day).toBe(59);
  expect(chartDate(rows[0].date)).toBe('29-02-2024');
});
it('splits adjacent local dates across separate active intervals and honors exclusive end', () => {
  const data={...base,intervals:[{startAt:'2023-12-30T17:00:00Z',endAt:'2023-12-31T17:00:00Z',layoutId:1},
    {startAt:'2024-01-01T06:00:00Z',endAt:null,layoutId:2}],dailyRevenue:[point('2023-12-31',1),point('2024-01-01',2)]};
  const series=dailyRevenueModel(data);
  expect(series && series!=='empty' && series.segments.length).toBe(2);
  expect(dailyRevenueModel({...data,intervals:data.intervals.slice(0,1)})).toBeNull();
});
it.each([[0,'VND'],[-700,'VND'],[0.01,'VND'],[1200,'Thousand VND'],[1e6,'Million VND'],[9e12,'Billion VND']] as const)('scales a single point %s', (value,unit) => {
  const series=dailyRevenueModel({...base,storeRevenue:value,dailyRevenue:[point('2024-01-01',value)]});
  if (!series || series==='empty') throw new Error('Expected point');
  expect(series.unit).toBe(unit);
  expect(series.max).toBeGreaterThan(series.min);
  expect(series.min).toBeLessThanOrEqual(value);
  expect(series.max).toBeGreaterThanOrEqual(value);
  expect(series.ticks.every(Number.isFinite)).toBe(true);
  expect(series.points[0].revenue).toBe(value);
});
it('distinguishes verified empty, inconsistent, invalid and unavailable revenue', () => {
  expect(dailyRevenueModel(base)).toBe('empty');
  expect(dailyRevenueModel({...base,storeRevenue:1})).toBeNull();
  expect(dailyRevenueModel({...base,revenueCoverage:'PARTIAL'})).toBeNull();
  for (const row of [point('2023-02-29',1),point('2024-01-01',NaN),point('2024-01-01',Infinity)]) {
    expect(dailyRevenueModel({...base,dailyRevenue:[row]})).toBeNull();
  }
});

it('isolates a date containing multiple active windows without duplicating the daily total', () => {
  const data = {...base, intervals:[
    {startAt:'2024-01-01T00:00:00Z',endAt:'2024-01-02T00:00:00Z',layoutId:1},
    {startAt:'2024-01-02T08:00:00Z',endAt:null,layoutId:2},
  ], dailyRevenue:[point('2024-01-01',0),point('2024-01-02',0),point('2024-01-03',0)]};
  const series=dailyRevenueModel(data);
  expect(series && series!=='empty' && series.segments.map(s=>s.length)).toEqual([1,1,1]);
  expect(chartAmount(-123456.25)).toBe('-123.456,25 VND');
});
