export function shelfMode(loaded: boolean, active: boolean, placed: number) {
  if (!loaded) return 'standalone';
  if (placed) return 'placed';
  return active ? 'fallback' : 'standalone';
}
