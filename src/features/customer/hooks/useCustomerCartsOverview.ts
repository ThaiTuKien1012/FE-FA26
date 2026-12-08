import { useCallback } from 'react';
import { loadCustomerCartsOverview } from '../customerCartOverview';
import { useCustomerResource } from './useCustomerResource';

export function useCustomerCartsOverview(enabled: boolean, shopperId: string | null) {
  const request = useCallback((signal: AbortSignal) => enabled && shopperId !== null
    ? loadCustomerCartsOverview(signal) : Promise.resolve(undefined), [enabled, shopperId]);
  return useCustomerResource(request);
}
