const unitLabels: Record<string, string> = {
  head: 'cái', kg: 'kg', pack: 'gói', loaf: 'ổ', bottle: 'chai', box: 'hộp',
  jar: 'hũ', tub: 'hộp', cup: 'hộp', bar: 'thanh', punnet: 'hộp', bag: 'bao', each: 'sản phẩm', carton: 'hộp', can: 'lon',
};

export const unitLabel = (unit: string) => englishUnitLabels[unit] || unitLabels[unit] || unit;

const englishUnitLabels: Record<string, string> = {
  head: 'item', kg: 'kg', pack: 'pack', loaf: 'loaf', bottle: 'bottle', box: 'box',
  jar: 'jar', tub: 'tub', cup: 'cup', bar: 'bar', punnet: 'punnet', bag: 'bag',
  each: 'item', carton: 'carton', can: 'can',
};

export const englishUnitLabel = (unit: string) => englishUnitLabels[unit] || unit;
