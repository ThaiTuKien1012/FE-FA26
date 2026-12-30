import { createElement } from 'react';
import { MousePointerClick } from 'lucide-react';
import { DashboardMetricCard } from '../../src/features/f11/DashboardMetricCard';
import { createRoot } from 'react-dom/client';
import { F11Dashboard } from '../../src/features/f11/F11Dashboard';
import { shiftDate } from '../../src/features/f11/f11.model';
import type { SalesForPeriod } from '../../src/features/f11/OverviewAnalytics';

const salesForPeriod: SalesForPeriod = ({ from, to }) => {
  const days = [932000000000, 5150000, 4780000, 6950000, 6100000, 8300000, 7250000]
    .map((revenue, index) => ({ date: shiftDate(to, index - 6), revenue }))
    .filter(day => day.date >= from);
  return {
    status: 'ready',
    data: {
      days,
      revenue: days.reduce((total, day) => total + day.revenue, 0),
      paidOrders: days.length * 24,
      productClicks: days.length * 139,
      products: ['Jasmine Rice 5 kg', 'Oat Milk 1 L', 'Arabica Coffee 250 g', 'Sea Salt Crackers', 'Green Tea 40 g', 'Coconut Water']
        .map((name, index) => ({ id: index + 1, name, quantity: (20 - index * 3) * days.length })),
    },
  };
};

export function mountOverviewFixture() {
  const dashboard = document.querySelector<HTMLElement>('.f11-dashboard')!;
  const preview = document.createElement('div');
  dashboard.hidden = true;
  dashboard.after(preview);
  const root = createRoot(preview);
  root.render(createElement(F11Dashboard, { salesForPeriod }));
  return () => {
    root.unmount();
    preview.remove();
    dashboard.hidden = false;
  };
}

export function mountPartialMetricFixture() {
  const grid = document.querySelector('.f11-dashboard:not([hidden]) .f11-overview > .f11-kpis')!;
  const host = document.createElement('div');
  grid.append(host);
  const root = createRoot(host);
  root.render(createElement(DashboardMetricCard, {
    title: 'Recommendation Clicks', value: 0, status: 'partial',
    icon: MousePointerClick, variant: 'clicks', scope: 'Observed periods',
  }));
  return () => { root.unmount(); host.remove(); };
}
