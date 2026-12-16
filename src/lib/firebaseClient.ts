/**
 * ============================================================================
 * TỆP: src/lib/firebaseClient.ts
 * VAI TRÒ: Khởi tạo Firebase App, Firestore có bộ nhớ đệm ngoại tuyến, xác thực Google
 *          và theo dõi trạng thái đồng bộ mạng
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Khởi tạo ứng dụng Firebase, Firestore cục bộ & Google Auth Provider
 *   - PHẦN 2: Chuẩn hóa thông tin lỗi Firestore & kiểm tra kết nối máy chủ
 *   - PHẦN 3: Đăng nhập/đăng xuất Google & theo dõi trạng thái đồng bộ trực tuyến
 * ============================================================================
 */

import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  onSnapshotsInSync,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// ============================================================================
// PHẦN 1: KHỞI TẠO ỨNG DỤNG FIREBASE, FIRESTORE CỤC BỘ & GOOGLE AUTH PROVIDER
// ============================================================================

const app = initializeApp(firebaseConfig);

/** Khởi tạo Firestore kèm bộ đệm ngoại tuyến đa tab (fallback về getFirestore nếu đã khởi tạo) */
function createPersistentFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createPersistentFirestore();
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// ============================================================================
// PHẦN 2: CHUẨN HÓA THÔNG TIN LỖI FIRESTORE & KIỂM TRA KẾT NỐI MÁY CHỦ
// ============================================================================

/** Loại thao tác CRUD phát sinh lỗi Firestore */
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

/** Cấu trúc chi tiết lỗi Firestore phục vụ chẩn đoán quyền truy cập */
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

/** Ghi log lỗi kèm ngữ cảnh xác thực người dùng và ném ngoại lệ có cấu trúc */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

// ============================================================================
// PHẦN 3: ĐĂNG NHẬP/ĐĂNG XUẤT GOOGLE & THEO DÕI TRẠNG THÁI ĐỒNG BỘ TRỰC TUYẾN
// ============================================================================

/** Mở popup đăng nhập tài khoản Google qua Firebase Auth */
export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

/** Đăng xuất tài khoản Google hiện tại */
export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

/** Trạng thái kết nối mạng và đồng bộ snapshot Firestore */
export interface NetworkSyncState {
  online: boolean;
  snapshotsSynced: boolean;
}

/** Đăng ký lắng nghe trạng thái mạng trình duyệt và sự kiện đồng bộ xong của Firestore */
export function subscribeNetworkAndSyncStatus(
  onUpdate: (state: NetworkSyncState) => void
): () => void {
  let online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  let snapshotsSynced = online;

  const notify = () => {
    onUpdate({ online, snapshotsSynced });
  };

  const handleOnline = () => {
    online = true;
    snapshotsSynced = false;
    notify();
  };
  const handleOffline = () => {
    online = false;
    snapshotsSynced = false;
    notify();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
  }

  let unsubSnapshots: (() => void) | null = null;
  try {
    unsubSnapshots = onSnapshotsInSync(db, () => {
      snapshotsSynced = online;
      notify();
    });
  } catch {
    snapshotsSynced = online;
  }

  notify();

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    }
    unsubSnapshots?.();
  };
}

