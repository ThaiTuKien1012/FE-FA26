import { Armchair, Shapes, Shirt, Smartphone, Sparkles, UtensilsCrossed } from 'lucide-react';
import type { Industry } from '../storeManagement/storeManagement.api';
import type { CSSProperties } from 'react';

const themes = {
  FOOD_BEVERAGE: { tint: '#e6f4d7', deep: '#2f5d12', ratio: '5/4', icon: UtensilsCrossed },
  COSMETICS: { tint: '#f9e6ec', deep: '#8a2f4f', ratio: '1/1', icon: Sparkles },
  FASHION: { tint: '#ebe7f5', deep: '#4d3f86', ratio: '4/5', icon: Shirt },
  ELECTRONICS: { tint: '#e2eef8', deep: '#1d4f7c', ratio: '4/3', icon: Smartphone },
  HOUSEHOLD: { tint: '#f8ecd9', deep: '#7a4b12', ratio: '1/1', icon: Armchair },
  OTHER: { tint: '#e6f1ef', deep: '#1f5c56', ratio: '1/1', icon: Shapes },
};

export const themeFor = (industry?: Industry) => themes[industry ?? 'OTHER'] ?? themes.OTHER;

export function customerStyle(industry?: Industry) {
  const { tint, deep, ratio } = themeFor(industry);
  return { '--shop-tint': tint, '--shop-deep': deep, '--shop-ratio': ratio } as CSSProperties;
}

export const compactRow = (count: number) => count < 4;

type DescriptionBlock = { kind: 'paragraph'; text: string } | { kind: 'list'; items: string[] };

export function descriptionBlocks(description?: string | null): DescriptionBlock[] {
  const blocks: DescriptionBlock[] = [];
  let current: DescriptionBlock | undefined;
  for (const line of (description ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim()) current = undefined;
    else if (line.startsWith('- ')) {
      if (current?.kind !== 'list') {
        current = { kind: 'list', items: [] };
        blocks.push(current);
      }
      current.items.push(line.slice(2));
    } else if (current?.kind === 'paragraph') current.text += '\n' + line;
    else {
      current = { kind: 'paragraph', text: line };
      blocks.push(current);
    }
  }
  return blocks;
}

export const progressStates = ['CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'];
export const progressStep = (status: string) => progressStates.indexOf(status);
