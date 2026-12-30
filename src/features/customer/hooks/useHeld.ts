import { useState } from 'react';

/** While `hold` is true, returns the value seen just before, so a request in flight changes nothing on screen. */
export function useHeld<T extends string | boolean | undefined>(value: T, hold: boolean): T {
  const [kept, setKept] = useState(value);
  if (!hold && kept !== value) setKept(value);
  return hold ? kept : value;
}
