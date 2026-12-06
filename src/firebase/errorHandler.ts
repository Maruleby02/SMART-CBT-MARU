import { auth } from './config';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatUserFriendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed.error) {
      if (parsed.error.includes('permission-denied') || parsed.error.includes('Missing or insufficient permissions')) {
        return `Akses ditolak saat operasi ${parsed.operationType ?? 'database'} pada ${parsed.path ?? 'data'}. Pastikan akun guru sudah terverifikasi dan aktif.`;
      }
      if (parsed.error.includes('Quota exceeded')) {
        return 'Kuota harian Firestore tercapai. Silakan coba lagi besok atau tingkatkan paket Firebase Anda.';
      }
      return parsed.error;
    }
  } catch {
    // Non-JSON error message
  }
  if (raw.includes('popup-closed-by-user')) {
    return 'Proses masuk dibatalkan karena jendela login ditutup.';
  }
  if (raw.includes('network-request-failed')) {
    return 'Koneksi internet terganggu. Periksa jaringan Anda lalu coba lagi.';
  }
  return raw;
}
