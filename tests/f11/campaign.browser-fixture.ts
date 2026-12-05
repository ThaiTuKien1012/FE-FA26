import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { CampaignLivePerformance, type LiveCampaignState } from '../../src/features/f11/CampaignLivePerformance';

export const liveCampaignFixture: LiveCampaignState = {
  status: 'ready',
  data: {
    revenue: 17950000, paidOrders: 68, unitsSold: 125, productClicks: 1460,
    days: [
      { date: '2026-11-25', revenue: 3500000 }, { date: '2026-11-26', revenue: 7800000 },
      { date: '2026-11-27', revenue: 0 }, { date: '2026-11-28', revenue: -250000 },
      { date: '2026-11-29', revenue: 6900000 },
    ],
    comparison: { before: 15800000, during: 17950000, comparable: true },
    products: [
      { productId: 1, name: 'Jasmine Rice 5 kg', clicks: 312, unitsSold: 39, revenue: 7300000 },
      { productId: 2, name: 'Oat Milk 1 L', clicks: 401, unitsSold: 25, revenue: 4100000 },
      { productId: 3, name: 'Arabica Coffee 250 g', clicks: 0, unitsSold: 21, revenue: 5500000 },
      { productId: 4, name: 'Sea Salt Crackers', clicks: 215, unitsSold: 0, revenue: 0 },
      { productId: 5, name: 'Green Tea 40 g', clicks: 103, unitsSold: 10, revenue: 720000 },
      { productId: 6, name: 'Coconut Water', clicks: 51, unitsSold: 30, revenue: 330000 },
    ],
  },
};

export function mountCampaignFixture() {
  const live = document.querySelector<HTMLElement>('.f11-live-performance')!;
  const host = document.createElement('div');
  live.hidden = true;
  live.after(host);
  const root = createRoot(host);
  root.render(createElement(CampaignLivePerformance, { deployed: true, performance: liveCampaignFixture }));
  return () => {
    root.unmount();
    host.remove();
    live.hidden = false;
  };
}
