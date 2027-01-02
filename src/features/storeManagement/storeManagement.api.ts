import type {DeliverySettings} from './storeDelivery';
import { authService } from '../../services/authService';

export const industries = {
  FOOD_BEVERAGE: 'Food & beverage', COSMETICS: 'Cosmetics', FASHION: 'Fashion',
  ELECTRONICS: 'Electronics', HOUSEHOLD: 'Household', OTHER: 'Other',
} as const;
export type Industry = keyof typeof industries;
export type StoreStatus = 'ACTIVE' | 'INACTIVE';
export type ImageKind = 'icon' | 'banner';
export interface StoreView {
  delivery?: DeliverySettings;
  storeId: number;
  industry?: Industry;
  name: string;
  slug: string;
  status: StoreStatus;
  address: string | null;
  phone: string | null;
  iconUrl: string | null;
  bannerUrl: string | null;
  version: number;
  createdAt: string | null;
  updatedAt: string | null;
  deactivatedAt: string | null;
}
export interface StoreDetail extends StoreView {
  deactivatedBy: number | null;
  assignedUserCount: number;
  assignedUsers: { userId: number; name: string | null; email: string; role: string; status: string }[];
}
export interface StorePage { items: StoreView[]; page: number; pageSize: number; totalElements: number }
type Contact = { address: string | null; phone: string | null };
export type StoreInput = { name: string; slug: string; industry?: Industry } & Partial<Contact>;

export class StoreRequestError extends Error {
  constructor(public status:number|null,message:string){super(message);}
}
export class StoreConflict extends StoreRequestError {
  constructor(message:string){super(409,message);}
}
export const uncertainStoreWrite=(error:unknown)=>!(error instanceof StoreRequestError)||error.status===null||error.status===200||error.status>=500;

async function response(path: string, init?: RequestInit) {
  let res:Response;
  try{res=await authService.request(path, init);}catch(error){throw new StoreRequestError(null,error instanceof Error?error.message:'Could not connect to the store service.');}
  if (res.ok) return res;
  const payload = await res.json().catch(() => null);
  const message = typeof payload?.error === 'string' ? payload.error : 'Store request failed (' + res.status + ').';
  if (res.status === 409 && message === 'Store version conflict') throw new StoreConflict(message);
  throw new StoreRequestError(res.status,message);
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res=await response(path, init);
  try{return await res.json();}catch{throw new StoreRequestError(res.status,'The store response could not be read.');}
}

function write(method: string, data: object): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
}

const systemStores = '/api/system/stores';
const profile = '/api/store/profile';
const imagePath = (id: number, kind: ImageKind) => '/api/stores/' + id + '/images/' + kind;

export const getStoreDetail = (id: number, signal?: AbortSignal) => json<StoreDetail>(systemStores + '/' + id, { signal });

export const storesApi = {
  list(page: number, q: string, status: StoreStatus | 'ALL', signal?: AbortSignal, pageSize=20) {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), q, status });
    return json<StorePage>(systemStores + '?' + params, { signal });
  },
  create: (data: StoreInput) => json<StoreDetail>(systemStores, write('POST', data)),
  detail: getStoreDetail,
  update: (id: number, data: StoreInput & Contact & { expectedVersion: number }) =>
    json<StoreDetail>(systemStores + '/' + id, write('PUT', data)),
  status: (id: number, expectedVersion: number, status: StoreStatus) =>
    json<StoreDetail>(systemStores + '/' + id + '/status', write('PATCH', { expectedVersion, status })),
  profile: (signal?: AbortSignal) => json<StoreView>(profile, { signal }),
  updateProfile: (data: Contact & { delivery?: DeliverySettings; expectedVersion: number }) => json<StoreView>(profile, write('PUT', data)),
  readImage: async (id: number, kind: ImageKind, signal?: AbortSignal) =>
    (await response(imagePath(id, kind), { signal })).blob(),
  upload(id: number, kind: ImageKind, file: File) {
    const body = new FormData();
    body.set('file', file);
    return json<StoreView>(imagePath(id, kind), { method: 'PUT', body });
  },
  remove: (id: number, kind: ImageKind) => json<StoreView>(imagePath(id, kind), { method: 'DELETE' }),
};

async function decodeImage(file: Blob) {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  bitmap.close();
  return { width, height };
}

export async function validateStoreImage(file: File, kind: ImageKind, decode = decodeImage) {
  const maxMiB = kind === 'icon' ? 1 : 5;
  if (file.size > maxMiB * 1024 * 1024) throw new Error('Maximum file size is ' + maxMiB + ' MiB.');
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte);
  const jpeg = [255, 216, 255].every((byte, i) => bytes[i] === byte);
  if (!png && !jpeg) throw new Error('Choose a PNG or JPEG image.');
  const { width, height } = await decode(file).catch(() => { throw new Error('This image could not be decoded.'); });
  if (width > 4000 || height > 4000) throw new Error('Maximum image dimensions are 4000 × 4000 pixels.');
}
