export type DeliveryDraft = {
  enabled: boolean;
  provinceCode: string;
  wardCode: string;
  street: string;
  latitude: string;
  longitude: string;
  /** The address of a new pin is still being looked up. Never sent. */
  resolving?: boolean;
};

export function deliveryInput({resolving, ...draft}: DeliveryDraft) {
  if (resolving) return null;
  const coordinate = (text: string) => text.trim() ? Number(text) : null;
  const latitude = coordinate(draft.latitude);
  const longitude = coordinate(draft.longitude);
  if (!draft.provinceCode || !draft.wardCode || !draft.street.trim() ||
      (latitude === null) !== (longitude === null) || (draft.enabled && latitude === null) ||
      (latitude !== null && (!Number.isFinite(latitude) || Math.abs(latitude) > 90)) ||
      (longitude !== null && (!Number.isFinite(longitude) || Math.abs(longitude) > 180))) return null;
  return {...draft, street: draft.street.trim(), latitude, longitude};
}

export type DeliverySettings = Omit<NonNullable<ReturnType<typeof deliveryInput>>, 'street'|'wardCode'|'provinceCode'> &
  {street: string | null; wardCode: string | null; provinceCode: string | null};

export function deliveryDraft(saved?: DeliverySettings): DeliveryDraft {
  return {enabled: saved?.enabled ?? false, provinceCode: saved?.provinceCode ?? '',
    wardCode: saved?.wardCode ?? '', street: saved?.street ?? '',
    latitude: saved?.latitude?.toString() ?? '', longitude: saved?.longitude?.toString() ?? ''};
}
