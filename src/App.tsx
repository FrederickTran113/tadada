/**
 * TỆP: src/App.tsx
 * VAI TRÒ: Vỏ ứng dụng chính — quản lý xác thực Google, kết nối Cloud Firestore, điều phối Camera AI, Trợ lý nền và điều hướng đa màn hình.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Nhập thư viện, nạp lười (lazy-load) các màn hình con & khai báo điều hướng
 *   - PHẦN 2: Khởi tạo State chính, nạp sẵn mô hình AI nền & đồng bộ Auth / Firestore / Lời mời Giáo viên
 *   - PHẦN 3: Các hàm xử lý nghiệp vụ Storage, nhận diện khuôn mặt, ngữ cảnh đồ vật & đồng bộ Trợ lý nền
 *   - PHẦN 4: Xử lý trạng thái tải / cổng đăng nhập / lỗi kết nối
 *   - PHẦN 5: Bố cục chính — Hình nền, thông báo nổi, thanh bên Desktop, tiêu đề và điều hướng Mobile
 */
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  Bell,
  Camera,
  Database,
  FileText,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Settings,
  Share2,
  ShieldCheck,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  ActivityLogEntry,
  AlertRecord,
  BotChatMessage,
  ClassContextId,
  LiveDetectedObject,
  ObjectEvaluationSource,
  ObjectInteractionContext,
  ObjectPrimaryGroup,
  ObjectRole,
  StorageRole,
  StorageSnapshot,
  StudentProfile,
  TeacherInvite,
} from './types';
import { tr } from './lib/i18n';
import {
  auth,
  signInWithGoogle,
  signOutGoogle,
  subscribeNetworkAndSyncStatus,
  type NetworkSyncState,
} from './lib/firebaseClient';
import {
  acceptTeacherInvite,
  createEmptySnapshot,
  createStudentDoc,
  deleteAnalysisDoc,
  deleteDetectedObjectDoc,
  deleteStudentCascade,
  ensureUserRoot,
  inviteTeacherByGmail,
  leaveSharedStorage,
  markAlertsSeenDocs,
  markDetectedObjectExitedDoc,
  revokeOrRemoveTeacherInvite,
  saveAlertDoc,
  saveAnalysisDoc,
  saveSessionDoc,
  subscribeReceivedTeacherInvites,
  subscribeSentTeacherInvites,
  subscribeUserStorage,
  updateStudentProfileFields,
  updateStudentStatsAndHabits,
  updateUserRoot,
  upsertDetectedObjectDoc,
} from './lib/firestoreStorage';
import {
  buildInteractionSignature,
  callServerObjectPromptEvaluator,
  computeGlobalEvalSignature,
  computeStudentEvalSignature,
  evaluateObjectContextWithBot,
  evaluateRosterOverall,
  evaluateStudentForStorage,
  formatBotObjectContextChatMessage,
  shouldTriggerGeminiObjectPrompt,
} from './lib/backgroundBot';
import { applySessionToStudent, createNewStudent, sanitizePhoneNumber } from './lib/storageClient';
import { AuthGate } from './components/AuthGate';
import { GlassButton } from './components/GlassTouch';
import {
  OnlineSyncBadge,
  SkeletonView,
  StatusToastBanner,
  type UiToastNotice,
} from './components/DashboardPrimitives';
import { OverviewView } from './components/OverviewView';
import {
  CameraView,
  type BotLiveObjectVerdict,
  type LiveTimelineSample,
  type MultiCommitItem,
} from './components/CameraView';
import { getDistractorGroupVi, getPrimaryGroupLabelVi, translateObjectLabelVi } from './lib/objectLabels';
import { prewarmCameraVisionModels } from './lib/aiModelRegistry';
import {
  DEFAULT_WALLPAPER_PREFS,
  loadWallpaperPrefs,
  saveWallpaperPrefs,
  WALLPAPER_PRESETS,
  type WallpaperPrefs,
} from './lib/wallpaperStore';
import {
  TIC_EMERGENCY_CALL_NUMBER,
  buildSmsActionUri,
  buildTelActionUri,
  buildTicSmsBody,
  dispatchTicSmsAndCall,
  extractDialablePhone,
  type TicDispatchResult,
} from './lib/ticDispatch';

// PHẦN 1: Nhập thư viện, nạp lười (lazy-load) các màn hình con & khai báo điều hướng
const StorageView = lazy(() =>
  import('./components/StorageView').then((m) => ({ default: m.StorageView }))
);
const StudentsView = lazy(() =>
  import('./components/StudentsAnalysisViews').then((m) => ({ default: m.StudentsView }))
);
const AnalysisView = lazy(() =>
  import('./components/StudentsAnalysisViews').then((m) => ({ default: m.AnalysisView }))
);
const AlertsView = lazy(() =>
  import('./components/AlertsReportsSettingsViews').then((m) => ({ default: m.AlertsView }))
);
const ReportsView = lazy(() =>
  import('./components/AlertsReportsSettingsViews').then((m) => ({ default: m.ReportsView }))
);
const SettingsBenchmarkView = lazy(() =>
  import('./components/AlertsReportsSettingsViews').then((m) => ({ default: m.SettingsBenchmarkView }))
);
const PublicLinkModal = lazy(() =>
  import('./components/PublicLinkModal').then((m) => ({ default: m.PublicLinkModal }))
);

type NavTab =
  | 'overview'
  | 'camera'
  | 'storage'
  | 'students'
  | 'analysis'
  | 'alerts'
  | 'reports'
  | 'settings';

// PHẦN 2: Khởi tạo State chính, nạp sẵn mô hình AI nền & đồng bộ Auth / Firestore / Lời mời Giáo viên
export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const [storage, setStorage] = useState<StorageSnapshot | null>(null);
  const storageRef = useRef<StorageSnapshot | null>(null);
  storageRef.current = storage;

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [publicUrl, setPublicUrl] = useState<string>(() =>
    window.location.origin.replace(/^https:\/\/ais-dev-/, 'https://ais-pre-')
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('focuschange-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const reducedMotion = useReducedMotion();
  const [liveSei, setLiveSei] = useState<number | null>(null);
  const [cameraRunning, setCameraRunning] = useState(false);
  const [liveStreamSeries, setLiveStreamSeries] = useState<LiveTimelineSample[]>([]);
  const [liveDetectedObjects, setLiveDetectedObjects] = useState<LiveDetectedObject[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastAlert, setToastAlert] = useState<AlertRecord | null>(null);
  const [ticDispatchStatus, setTicDispatchStatus] = useState<TicDispatchResult | null>(null);
  const [statusNotice, setStatusNotice] = useState<UiToastNotice | null>(null);
  const [networkSync, setNetworkSync] = useState<NetworkSyncState>({
    online: true,
    snapshotsSynced: true,
  });
  const [wallpaperPrefs, setWallpaperPrefs] = useState<WallpaperPrefs>(DEFAULT_WALLPAPER_PREFS);
  const [activeStorageUid, setActiveStorageUid] = useState<string>('');
  const [sentInvites, setSentInvites] = useState<TeacherInvite[]>([]);
  const [receivedInvites, setReceivedInvites] = useState<TeacherInvite[]>([]);
  const [receivedInvitesLoaded, setReceivedInvitesLoaded] = useState(false);
  const botSyncInFlightRef = useRef(false);
  const syncedStudentSigsRef = useRef<Record<string, string>>({});
  const syncedGlobalSigRef = useRef<string>('');
  const [botChatMessages, setBotChatMessages] = useState<BotChatMessage[]>(() => [
    {
      id: 'BOT_WELCOME',
      role: 'bot',
      text: 'Xin chào! Tôi là Trợ lý ảo thông minh (Chatbox chạy ngầm). Tôi tự động phân tích ngữ cảnh tương tác đồ vật (Vật dụng học tập · Đồ trang trí/Gia dụng an toàn · Vật gây mất tập trung), vẽ sơ đồ SEI kèm cột cảnh báo, và đồng bộ lý do vào Storage.',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [botObjectVerdicts, setBotObjectVerdicts] = useState<Record<string, BotLiveObjectVerdict>>({});
  const botObjectVerdictsRef = useRef<Record<string, BotLiveObjectVerdict>>({});
  botObjectVerdictsRef.current = botObjectVerdicts;
  const [botPromptError, setBotPromptError] = useState('');
  const objectPromptCooldownRef = useRef<Record<string, { atMs: number; sig: string }>>({});
  const objectPromptInFlightRef = useRef<Set<string>>(new Set());
  const lastBotChatObjectSigRef = useRef<Record<string, { sig: string; atMs: number }>>({});
  const lastPromptErrorMsgRef = useRef<string>('');

  const targetStorageUid = activeStorageUid || user?.uid || '';
  const currentRole: StorageRole =
    user && targetStorageUid && targetStorageUid !== user.uid ? 'teacher' : 'owner';

  const notifyStatus = useCallback((tone: UiToastNotice['tone'], message: string) => {
    setStatusNotice({ id: Date.now(), tone, message });
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const t = window.setTimeout(() => setStatusNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [statusNotice]);

  useEffect(() => {
    return subscribeNetworkAndSyncStatus(setNetworkSync);
  }, []);

  // Nạp sẵn WASM và các mô hình AI thị giác chạy nền sau khi đăng nhập để bật camera tức thì
  useEffect(() => {
    if (!user || !storage) return;
    const delegate = storage.settings.camera.delegate;
    const maxFaces = Math.max(4, Math.min(8, storage.settings.camera.maxFaces || 6));
    const timer = window.setTimeout(() => {
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
        .requestIdleCallback;
      if (ric) {
        ric(() => {
          void prewarmCameraVisionModels({ delegate, maxFaces });
        }, { timeout: 2000 });
      } else {
        void prewarmCameraVisionModels({ delegate, maxFaces });
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [user, storage?.settings.camera.delegate, storage?.settings.camera.maxFaces]);

  // Lấy đường dẫn công khai của ứng dụng (hỗ trợ cả URL dịch vụ Cloud Run)
  useEffect(() => {
    let mounted = true;
    fetch('/api/public-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (mounted && info?.publicUrl) {
          setPublicUrl(info.publicUrl);
        }
      })
      .catch(() => {
        // Giữ giá trị mặc định window.location.origin nếu gọi API thất bại
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Lắng nghe trạng thái đăng nhập Google bắt buộc
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);
      setWallpaperPrefs(loadWallpaperPrefs(nextUser?.uid));
      if (!nextUser) {
        setStorage(null);
        setSelectedStudentId('');
        setActiveStorageUid('');
        setSentInvites([]);
        setReceivedInvites([]);
        setReceivedInvitesLoaded(false);
        setToastAlert(null);
        setActiveTab('overview');
        syncedStudentSigsRef.current = {};
        syncedGlobalSigRef.current = '';
        setBotObjectVerdicts({});
        setBotPromptError('');
        objectPromptCooldownRef.current = {};
        objectPromptInFlightRef.current.clear();
        lastBotChatObjectSigRef.current = {};
        lastPromptErrorMsgRef.current = '';
      } else {
        setActiveStorageUid(nextUser.uid);
      }
    });
    return () => unsub();
  }, []);

  // Đăng ký lắng nghe lời mời Giáo viên (đã gửi với tư cách Chủ kho và đã nhận qua Gmail)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let unsubSent: (() => void) | null = null;
    let unsubReceived: (() => void) | null = null;

    void (async () => {
      try {
        await ensureUserRoot(user);
        if (!active) return;
        unsubSent = subscribeSentTeacherInvites(
          user.uid,
          (list) => {
            if (active) setSentInvites(list);
          },
          () => {
            // Vẫn giữ UI hoạt động bình thường nếu chưa tải được danh sách lời mời gửi đi
          }
        );
        unsubReceived = subscribeReceivedTeacherInvites(
          user.email || '',
          (list) => {
            if (!active) return;
            setReceivedInvites(list);
            setReceivedInvitesLoaded(true);
          },
          () => {
            if (active) setReceivedInvitesLoaded(true);
          }
        );
      } catch {
        // Lỗi khởi tạo kho gốc sẽ do luồng lắng nghe Storage chính xử lý
      }
    })();

    return () => {
      active = false;
      if (unsubSent) unsubSent();
      if (unsubReceived) unsubReceived();
    };
  }, [user]);

  // Tự động quay về kho riêng nếu lời mời Giáo viên bị thu hồi trong lúc đang xem kho chung
  useEffect(() => {
    if (!user || !receivedInvitesLoaded) return;
    if (activeStorageUid && activeStorageUid !== user.uid) {
      const stillAuthorized = receivedInvites.some(
        (inv) => inv.status === 'active' && inv.ownerUid === activeStorageUid
      );
      if (!stillAuthorized) {
        setActiveStorageUid(user.uid);
      }
    }
  }, [activeStorageUid, receivedInvites, receivedInvitesLoaded, user]);

  // Lắng nghe dữ liệu Firestore của kho đang chọn (kho riêng hoặc kho chung của Giáo viên)
  useEffect(() => {
    if (!user || !targetStorageUid) return;
    let active = true;
    let unsubFirestore: (() => void) | null = null;
    setErrorMsg('');
    setStorage(createEmptySnapshot());
    setLiveStreamSeries([]);
    syncedStudentSigsRef.current = {};
    syncedGlobalSigRef.current = '';
    setBotObjectVerdicts({});
    setBotPromptError('');
    objectPromptCooldownRef.current = {};
    objectPromptInFlightRef.current.clear();
    lastBotChatObjectSigRef.current = {};
    lastPromptErrorMsgRef.current = '';

    void (async () => {
      try {
        if (targetStorageUid === user.uid) {
          await ensureUserRoot(user);
        }
        if (!active) return;
        unsubFirestore = subscribeUserStorage(
          targetStorageUid,
          (snapshot) => {
            if (!active) return;
            setStorage(snapshot);
            setSelectedStudentId((prev) => {
              if (prev && snapshot.students.some((s) => s.id === prev)) return prev;
              return snapshot.students[0]?.id || '';
            });
          },
          (err) => {
            if (active) setErrorMsg(err.message);
          }
        );
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Không thể kết nối Storage.');
        }
      }
    })();

    return () => {
      active = false;
      if (unsubFirestore) unsubFirestore();
    };
  }, [targetStorageUid, user]);

  // Đồng bộ chế độ sáng/tối và ngôn ngữ lên thẻ <html>
  useEffect(() => {
    const theme = storage?.settings.theme || 'light';
    const lang = storage?.settings.lang || 'vi';
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.lang = lang;
  }, [storage?.settings.theme, storage?.settings.lang]);

  // PHẦN 3: Các hàm xử lý nghiệp vụ Storage, nhận diện khuôn mặt, ngữ cảnh đồ vật & đồng bộ Trợ lý nền
  const appendActivity = useCallback(
    async (actor: string, action: string, detail: string) => {
      if (!user || !targetStorageUid) return;
      const current = storageRef.current;
      const entry: ActivityLogEntry = {
        id: `ACT_${Date.now()}_${Math.floor(Math.random() * 999)}`.slice(0, 48),
        timestamp: new Date().toISOString(),
        actor: actor.slice(0, 64),
        action: action.slice(0, 80),
        detail: detail.slice(0, 240),
      };
      const nextActivity = [entry, ...(current?.activity || [])].slice(0, 40);
      await updateUserRoot(targetStorageUid, { activity: nextActivity });
    },
    [targetStorageUid, user]
  );

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        setAuthError(
          'Trình duyệt đã chặn cửa sổ đăng nhập Google. Vui lòng bật cho phép Popup rồi bấm thử lại.'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Bạn đã đóng cửa sổ chọn tài khoản Google. Hãy bấm đăng nhập lại để tiếp tục.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'Tên miền này chưa được cấp phép trong Firebase Auth. Hãy mở bằng link app chính thức.'
        );
      } else {
        setAuthError(err instanceof Error ? err.message : 'Đăng nhập Google không thành công.');
      }
    }
  };

  const handleSignOut = async () => {
    await signOutGoogle();
  };

  const handleForceSync = async () => {
    if (!user || !storageRef.current) return;
    const langCur = storageRef.current.settings.lang;
    setSyncing(true);
    try {
      if (targetStorageUid === user.uid) {
        await updateUserRoot(user.uid, {
          displayName: user.displayName || 'Người dùng Google',
          photoURL: user.photoURL || '',
        });
      }
      notifyStatus(
        'success',
        tr(langCur, 'Đã đồng bộ dữ liệu Cloud Firestore.', 'Cloud Firestore synced successfully.')
      );
    } catch (err) {
      notifyStatus(
        'error',
        err instanceof Error
          ? err.message
          : tr(langCur, 'Đồng bộ chưa hoàn tất, dữ liệu được lưu tạm cục bộ.', 'Sync pending; changes cached locally.')
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleInviteTeacher = useCallback(
    async (gmail: string) => {
      if (!user) return;
      await inviteTeacherByGmail({
        ownerUser: user,
        className: storageRef.current?.settings.className || 'Nhóm 1',
        gmail,
      });
      if (targetStorageUid === user.uid) {
        await appendActivity(
          user.displayName || 'Chủ kho',
          'Mời Giáo viên qua Gmail',
          `Đã gửi lời mời quyền Giáo viên tới ${gmail}`
        );
      }
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleRevokeInvite = useCallback(
    async (invite: TeacherInvite) => {
      if (!user) return;
      await revokeOrRemoveTeacherInvite(user.uid, invite);
      if (targetStorageUid === user.uid) {
        await appendActivity(
          user.displayName || 'Chủ kho',
          'Thu hồi quyền Giáo viên',
          `Đã xóa quyền truy cập của ${invite.invitedEmail}`
        );
      }
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleAcceptInvite = useCallback(
    async (invite: TeacherInvite) => {
      if (!user) return;
      await acceptTeacherInvite(user, invite);
      setActiveStorageUid(invite.ownerUid);
    },
    [user]
  );

  const handleDeclineOrLeaveInvite = useCallback(
    async (invite: TeacherInvite) => {
      if (!user) return;
      if (invite.status === 'active') {
        await leaveSharedStorage(user.uid, invite);
      } else {
        await revokeOrRemoveTeacherInvite(invite.ownerUid, invite);
      }
      if (activeStorageUid === invite.ownerUid) {
        setActiveStorageUid(user.uid);
      }
    },
    [activeStorageUid, user]
  );

  const handleAddStudentByName = useCallback(
    async (name: string, phoneNumber?: string): Promise<StudentProfile> => {
      if (!user || !targetStorageUid) throw new Error('Not authenticated');
      const cleanPhone = sanitizePhoneNumber(phoneNumber);
      const created = createNewStudent(name, {
        className: storageRef.current?.settings.className || 'Nhóm 1',
        phoneNumber: cleanPhone,
      });
      await createStudentDoc(targetStorageUid, created);
      setSelectedStudentId(created.id);
      await appendActivity(
        user.displayName || 'Người dùng',
        'Thêm hồ sơ vào Storage',
        cleanPhone ? `${created.name} (${created.id}) · SĐT: ${cleanPhone}` : `${created.name} (${created.id})`
      );
      return created;
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleAddStudentObj = useCallback(
    async (student: StudentProfile) => {
      if (!user || !targetStorageUid) return;
      await createStudentDoc(targetStorageUid, student);
      setSelectedStudentId(student.id);
      await appendActivity(
        user.displayName || 'Người dùng',
        'Thêm hồ sơ vào Storage',
        `${student.name} (${student.id})`
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleAutoRegisterPerson = useCallback(
    async (suggestedName: string, faceSignatures: number[][]): Promise<StudentProfile> => {
      if (!user || !targetStorageUid) throw new Error('Not authenticated');
      const created = createNewStudent(suggestedName, {
        className: storageRef.current?.settings.className || 'Nhóm 1',
        faceSignatures,
      });
      await createStudentDoc(targetStorageUid, created);
      setSelectedStudentId((prev) => prev || created.id);
      await appendActivity(
        'Camera AI',
        'Tự nhận diện người mới vào Storage',
        `${created.name} (${created.id}) · ${faceSignatures.length} mẫu mặt 1-1`
      );
      return created;
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleRenameStudent = useCallback(
    async (studentId: string, nextName: string) => {
      if (!user || !targetStorageUid || !storageRef.current) return;
      const cleanName = nextName.trim().slice(0, 64);
      if (!cleanName) return;
      const target = storageRef.current.students.find((s) => s.id === studentId);
      if (!target) return;
      await updateStudentProfileFields(targetStorageUid, {
        ...target,
        name: cleanName,
      });
      await appendActivity(
        user.displayName || 'Người dùng',
        'Đổi tên hồ sơ Storage',
        `${target.name} → ${cleanName}`
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleUpdateStudent = useCallback(
    async (updated: StudentProfile) => {
      if (!user || !targetStorageUid) return;
      await updateStudentProfileFields(targetStorageUid, updated);
    },
    [targetStorageUid, user]
  );

  const handleDeleteStudent = useCallback(
    async (studentId: string) => {
      if (!user || !targetStorageUid || targetStorageUid !== user.uid || !storageRef.current) return;
      await deleteStudentCascade(
        targetStorageUid,
        studentId,
        storageRef.current.sessions,
        storageRef.current.alerts
      );
      await appendActivity(
        user.displayName || 'Người dùng',
        'Xóa hồ sơ khỏi Storage',
        `Đã xóa hồ sơ ${studentId} và dữ liệu liên quan.`
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleImportStudentsCsv = useCallback(
    async (rows: StudentProfile[]) => {
      if (!user || !targetStorageUid || !storageRef.current) return;
      const existingIds = new Set(storageRef.current.students.map((s) => s.id));
      for (const r of rows) {
        if (!existingIds.has(r.id)) {
          await createStudentDoc(targetStorageUid, r);
        }
      }
      await appendActivity(
        user.displayName || 'Người dùng',
        'Nhập CSV vào Storage',
        `Đã thêm ${rows.length} hồ sơ.`
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleSaveFaceSignatures = useCallback(
    async (studentId: string, signatures: number[][]) => {
      if (!user || !targetStorageUid || !storageRef.current) return;
      const target = storageRef.current.students.find((s) => s.id === studentId);
      if (!target) return;
      const updated: StudentProfile = {
        ...target,
        faceSignatures: signatures,
        habitBaseline: {
          ...target.habitBaseline,
          updatedAt: new Date().toISOString(),
        },
      };
      await updateStudentProfileFields(targetStorageUid, updated);
      await appendActivity(
        'Camera',
        'Học vector khuôn mặt',
        `Đã lưu ${signatures.length} mẫu nhận diện cho ${target.name} vào Storage.`
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleEnrichFaceSignature = useCallback(
    async (studentId: string, newSig: number[]) => {
      if (!user || !targetStorageUid || !storageRef.current) return;
      const target = storageRef.current.students.find((s) => s.id === studentId);
      if (!target || target.faceSignatures.length >= 14) return;
      const updated: StudentProfile = {
        ...target,
        faceSignatures: [...target.faceSignatures, newSig].slice(0, 14),
        habitBaseline: {
          ...target.habitBaseline,
          updatedAt: new Date().toISOString(),
        },
      };
      await updateStudentProfileFields(targetStorageUid, updated);
    },
    [targetStorageUid, user]
  );

  const handleUpsertObjectDetection = useCallback(
    async (payload: {
      id: string;
      category: string;
      labelVi: string;
      confidence: number;
      isDistractor: boolean;
      incrementCount: boolean;
      currentlyInFrame: boolean;
      interactionContext?: ObjectInteractionContext;
    }) => {
      if (!user || !targetStorageUid) return;
      const lang = storageRef.current?.settings.lang || 'vi';
      const existing = storageRef.current?.objects.find((o) => o.id === payload.id) || null;

      const ctx: ObjectInteractionContext =
        payload.interactionContext ||
        (() => {
          const fallbackEval = evaluateObjectContextWithBot({
            category: payload.category,
            confidence: payload.confidence,
            nearHandPinch: false,
            nearWrist: false,
            nearFaceOrMouth: false,
            gazeDirectedAtObject: false,
            hasStudyToolsNearby: false,
            studentHeadDownOrFocused: false,
            lang,
          });
          return {
            primaryGroup: fallbackEval.primaryGroup,
            subRole: fallbackEval.objectRole,
            isBeingUsed: fallbackEval.isBeingUsed,
            usageStatus: fallbackEval.usageStatus,
            usageVerdictVi: fallbackEval.usageVerdictVi,
            nearHandPinch: false,
            nearWrist: false,
            nearFaceOrMouth: false,
            gazeDirectedAtObject: false,
            hasStudyToolsNearby: false,
            studentHeadDownOrFocused: false,
            classContext: storageRef.current?.classContext || 'lecture',
            surfaceSide: 'unknown',
          };
        })();

      const currentSig = buildInteractionSignature(ctx);
      const nowMs = Date.now();
      const cachedVerdict = botObjectVerdictsRef.current[payload.id];
      const useCachedGemini = Boolean(
        cachedVerdict &&
          nowMs - cachedVerdict.updatedAtMs <= 60_000 &&
          cachedVerdict.interactionSig === currentSig &&
          cachedVerdict.evaluatedBy === 'gemini_prompt'
      );

      const resolvedPrimaryGroup: ObjectPrimaryGroup = useCachedGemini
        ? cachedVerdict.primaryGroup
        : ctx.primaryGroup;
      const resolvedSubRole: ObjectRole = useCachedGemini ? cachedVerdict.subRole : ctx.subRole;
      const resolvedIsDistractor: boolean = useCachedGemini
        ? cachedVerdict.isDistractor
        : payload.isDistractor;
      const resolvedIsBeingUsed: boolean = useCachedGemini
        ? cachedVerdict.isBeingUsed
        : ctx.isBeingUsed;
      const resolvedReasonVi: string = (
        useCachedGemini ? cachedVerdict.reasonVi : ctx.usageVerdictVi || payload.labelVi
      )
        .trim()
        .slice(0, 240);
      const resolvedEvaluatedBy: ObjectEvaluationSource = useCachedGemini
        ? 'gemini_prompt'
        : 'local_context';

      await upsertDetectedObjectDoc(targetStorageUid, {
        ...payload,
        isDistractor: resolvedIsDistractor,
        primaryGroup: resolvedPrimaryGroup,
        subRole: resolvedSubRole,
        botReasonVi: resolvedReasonVi,
        evaluatedBy: resolvedEvaluatedBy,
        existing,
      });

      const chatSig = `${resolvedPrimaryGroup}|${resolvedIsDistractor}|${resolvedIsBeingUsed}|${resolvedEvaluatedBy}`;
      const prevChat = lastBotChatObjectSigRef.current[payload.id];
      const shouldAppendChat =
        !existing ||
        !prevChat ||
        (prevChat.sig !== chatSig && nowMs - prevChat.atMs >= 18_000) ||
        (payload.incrementCount && nowMs - prevChat.atMs >= 20_000);

      if (shouldAppendChat) {
        lastBotChatObjectSigRef.current[payload.id] = { sig: chatSig, atMs: nowMs };
        const localChatMsg = formatBotObjectContextChatMessage({
          labelVi: payload.labelVi,
          category: payload.category,
          confidence: payload.confidence,
          primaryGroup: resolvedPrimaryGroup,
          subRole: resolvedSubRole,
          isDistractor: resolvedIsDistractor,
          isBeingUsed: resolvedIsBeingUsed,
          reasonVi: resolvedReasonVi,
          evaluatedBy: resolvedEvaluatedBy,
          studentName: ctx.studentName,
          lang,
        });
        setBotChatMessages((prev) => [...prev.slice(-24), localChatMsg]);

        const groupTitle = getPrimaryGroupLabelVi(resolvedPrimaryGroup, lang);
        await appendActivity(
          'Trợ lý ảo thông minh',
          `${groupTitle}: ${payload.labelVi}`,
          `${resolvedReasonVi} (${Math.round(payload.confidence * 100)}%)`
        );
      }

      const cooldownEntry = objectPromptCooldownRef.current[payload.id];
      const shouldCallPrompt =
        !objectPromptInFlightRef.current.has(payload.id) &&
        shouldTriggerGeminiObjectPrompt({
          category: payload.category,
          existing,
          context: ctx,
          lastPromptedAtMs: cooldownEntry?.atMs || 0,
          lastPromptSig: cooldownEntry?.sig,
          nowMs,
        });

      if (shouldCallPrompt) {
        objectPromptInFlightRef.current.add(payload.id);
        objectPromptCooldownRef.current[payload.id] = { atMs: nowMs, sig: currentSig };
        const storageUidSnapshot = targetStorageUid;

        void (async () => {
          try {
            const aiResult = await callServerObjectPromptEvaluator({
              category: payload.category,
              labelVi: payload.labelVi,
              confidence: payload.confidence,
              context: ctx,
              lang,
            });

            setBotPromptError('');
            lastPromptErrorMsgRef.current = '';

            const verdict: BotLiveObjectVerdict = {
              primaryGroup: aiResult.primaryGroup,
              subRole: aiResult.subRole,
              fineGrainedClass: aiResult.fineGrainedClass,
              classificationStatus: aiResult.classificationStatus,
              visualEvidence: aiResult.visualEvidence,
              isDistractor: aiResult.isDistractor,
              isBeingUsed: Boolean(aiResult.isInteracting),
              reasonVi: aiResult.reasonVi,
              evaluatedBy: 'gemini_prompt',
              updatedAtMs: Date.now(),
              interactionSig: currentSig,
            };

            setBotObjectVerdicts((prev) => ({
              ...prev,
              [payload.id]: verdict,
            }));

            const latestExisting =
              storageRef.current?.objects.find((o) => o.id === payload.id) || existing;

            const finalAiCategory =
              aiResult.fineGrainedClass === 'HANDHELD_CALCULATOR'
                ? 'calculator'
                : aiResult.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE'
                  ? 'unknown electronic device'
                  : payload.category;
            const finalAiLabelVi =
              aiResult.fineGrainedClass === 'HANDHELD_CALCULATOR'
                ? translateObjectLabelVi('calculator')
                : aiResult.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE'
                  ? translateObjectLabelVi('unknown electronic device')
                  : payload.labelVi;

            await upsertDetectedObjectDoc(storageUidSnapshot, {
              id: payload.id,
              category: finalAiCategory,
              labelVi: finalAiLabelVi,
              confidence: payload.confidence,
              isDistractor: aiResult.isDistractor,
              primaryGroup: aiResult.primaryGroup,
              subRole: aiResult.subRole,
              botReasonVi: aiResult.reasonVi,
              evaluatedBy: 'gemini_prompt',
              incrementCount: false,
              currentlyInFrame: payload.currentlyInFrame,
              existing: latestExisting,
            });

            const aiChatMsg = formatBotObjectContextChatMessage({
              labelVi: finalAiLabelVi,
              category: finalAiCategory,
              confidence: payload.confidence,
              primaryGroup: aiResult.primaryGroup,
              subRole: aiResult.subRole,
              isDistractor: aiResult.isDistractor,
              isBeingUsed: Boolean(aiResult.isInteracting),
              reasonVi: aiResult.reasonVi,
              evaluatedBy: 'gemini_prompt',
              studentName: ctx.studentName,
              lang,
            });
            lastBotChatObjectSigRef.current[payload.id] = {
              sig: `${aiResult.primaryGroup}|${aiResult.isDistractor}|${Boolean(aiResult.isInteracting)}|gemini_prompt`,
              atMs: Date.now(),
            };
            setBotChatMessages((prev) => [...prev.slice(-24), aiChatMsg]);

            const groupTitle = getPrimaryGroupLabelVi(aiResult.primaryGroup, lang);
            await appendActivity(
              'AI Prompt · Trợ lý ảo',
              `${groupTitle}: ${finalAiLabelVi}`,
              aiResult.reasonVi
            );
          } catch (err) {
            const errText =
              err instanceof Error
                ? err.message
                : tr(
                    lang,
                    'Không thể gọi AI Prompt phân tích ngữ cảnh đồ vật.',
                    'Could not call server AI Prompt for object context evaluation.'
                  );
            setBotPromptError(errText);
            if (lastPromptErrorMsgRef.current !== errText) {
              lastPromptErrorMsgRef.current = errText;
              const noticeMsg: BotChatMessage = {
                id: `BOT_ERR_${Date.now()}_${Math.floor(Math.random() * 999)}`,
                role: 'bot',
                text:
                  lang === 'en'
                    ? `[AI Prompt Notice] Could not evaluate "${payload.labelVi}" via Gemini server: ${errText}`
                    : `[Thông báo AI Prompt] Không thể phân tích "${payload.labelVi}" qua máy chủ Gemini: ${errText}`,
                timestamp: new Date().toISOString(),
              };
              setBotChatMessages((prev) => [...prev.slice(-24), noticeMsg]);
            }
          } finally {
            objectPromptInFlightRef.current.delete(payload.id);
          }
        })();
      }
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleMarkObjectsExited = useCallback(
    async (objectIds: string[]) => {
      if (!user || !targetStorageUid || objectIds.length === 0) return;
      for (const objId of objectIds) {
        const existing = storageRef.current?.objects.find((o) => o.id === objId);
        if (existing?.currentlyInFrame) {
          await markDetectedObjectExitedDoc(targetStorageUid, objId);
        }
      }
    },
    [targetStorageUid, user]
  );

  const handleDeleteObject = useCallback(
    async (objectId: string) => {
      if (!user || !targetStorageUid || targetStorageUid !== user.uid) return;
      await deleteDetectedObjectDoc(targetStorageUid, objectId);
      await appendActivity('Storage', 'Xóa bản ghi vật thể', objectId);
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleTriggerObjectDistractionAlert = useCallback(
    async (
      student: StudentProfile | null,
      category: string,
      labelVi: string,
      confidence: number
    ) => {
      if (!user || !targetStorageUid) return;
      const targetStudent = student || storageRef.current?.students[0] || null;
      const pct = Math.round(confidence * 100);
      if (!targetStudent) return;
      const langCur = storageRef.current?.settings.lang || 'vi';
      const groupLabel = getDistractorGroupVi(category, langCur);
      const alertType: AlertRecord['type'] =
        category === 'cell phone' ? 'PHONE_DETECTED' : 'OBJECT_DISTRACTION';

      const alert: AlertRecord = {
        id: `ALT_OBJ_${Date.now()}_${targetStudent.id}`.slice(0, 64),
        studentId: targetStudent.id,
        studentName: targetStudent.name,
        type: alertType,
        level: 3,
        episodeMilestone: Math.max(
          1,
          (targetStudent.stats.alertCount || 0) * 5 + targetStudent.stats.distractionStreak + 1
        ),
        message:
          langCur === 'en'
            ? `Distractor object (${labelVi} — ${groupLabel}, ${pct}%) stayed >= 2s in ${targetStudent.name}'s frame (+1 distraction).`
            : `Vật gây mất tập trung "${labelVi}" (${groupLabel}, ${pct}%) xuất hiện liên tục >= 2 giây trong khung của ${targetStudent.name} (+1 lần mất tập trung).`,
        sei: 42,
        timestamp: new Date().toISOString(),
        seen: false,
      };
      setToastAlert(alert);
      window.setTimeout(() => {
        setToastAlert((cur) => (cur?.id === alert.id ? null : cur));
      }, 6500);
      await saveAlertDoc(targetStorageUid, alert);
      await appendActivity(
        'YOLO Vision',
        `Mất tập trung (>=2s): ${labelVi}`,
        `${targetStudent.name} · ${groupLabel} (${pct}%)`
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleTriggerFiveEpisodeAlert = useCallback(
    async (
      student: StudentProfile,
      alert: AlertRecord,
      nextStreak: number,
      totalDistractionsDelta: number
    ) => {
      if (!user || !targetStorageUid) return;
      setToastAlert(alert);
      window.setTimeout(() => {
        setToastAlert((cur) => (cur?.id === alert.id ? null : cur));
      }, 6500);

      await saveAlertDoc(targetStorageUid, alert);

      const latestStudent =
        storageRef.current?.students.find((s) => s.id === student.id) || student;
      const updatedStudent: StudentProfile = {
        ...latestStudent,
        stats: {
          ...latestStudent.stats,
          distractionStreak: Math.max(0, Math.min(4, nextStreak)),
          totalDistractions: latestStudent.stats.totalDistractions + Math.max(0, totalDistractionsDelta),
          alertCount: latestStudent.stats.alertCount + 1,
        },
      };
      await updateStudentStatsAndHabits(targetStorageUid, updatedStudent);
      await appendActivity(
        student.name,
        `Thông báo mốc #${alert.episodeMilestone} lần mất tập trung`,
        alert.message
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleTriggerTicAlert = useCallback(
    async (
      student: StudentProfile | null,
      studentName: string,
      messageVi: string,
      sei: number
    ) => {
      const targetStudent = student || storageRef.current?.students[0] || null;
      const nowIso = new Date().toISOString();
      const todayKey = nowIso.slice(0, 10);
      const safeName = (targetStudent?.name || studentName || 'Học sinh').slice(0, 64);
      const savedPhone = extractDialablePhone(targetStudent?.phoneNumber);
      const alert: AlertRecord = {
        id: `ALT_TIC_${Date.now()}_${targetStudent?.id || 'ANON'}`.slice(0, 64),
        studentId: (targetStudent?.id || 'ANON').slice(0, 32),
        studentName: safeName,
        type: 'TIC_PATTERN',
        level: 2,
        episodeMilestone: 1,
        message: messageVi.slice(0, 300),
        sei: Math.round(sei),
        timestamp: nowIso,
        seen: false,
      };
      setToastAlert(alert);

      const initialSmsBody = buildTicSmsBody(safeName, alert.message);
      const initialSmsUri = buildSmsActionUri(savedPhone, initialSmsBody);
      const initialTelUri =
        buildTelActionUri(TIC_EMERGENCY_CALL_NUMBER) || `tel:${TIC_EMERGENCY_CALL_NUMBER}`;
      setTicDispatchStatus({
        gatewayConfigured: false,
        smsStatus: savedPhone ? 'sending' : 'missing_student_phone',
        callStatus: 'dialing',
        studentName: safeName,
        studentPhoneDisplay: savedPhone,
        callTargetDisplay: TIC_EMERGENCY_CALL_NUMBER,
        smsUri: initialSmsUri,
        telUri: initialTelUri,
        statusSummaryVi: savedPhone
          ? `Đang gửi tin nhắn tới ${savedPhone} và gọi về ${TIC_EMERGENCY_CALL_NUMBER}...`
          : `Chưa có SĐT cá nhân trong Storage — đang gọi về ${TIC_EMERGENCY_CALL_NUMBER}...`,
        statusSummaryEn: savedPhone
          ? `Sending SMS to ${savedPhone} and calling ${TIC_EMERGENCY_CALL_NUMBER}...`
          : `No personal phone in Storage — calling ${TIC_EMERGENCY_CALL_NUMBER}...`,
      });

      window.setTimeout(() => {
        setToastAlert((cur) => (cur?.id === alert.id ? null : cur));
      }, 14000);

      const dispatchPromise = dispatchTicSmsAndCall({
        studentId: targetStudent?.id,
        studentName: safeName,
        studentPhone: savedPhone,
        messageVi: alert.message,
      }).then(async (dispatchResult) => {
        setTicDispatchStatus(dispatchResult);
        if (user && targetStorageUid && targetStudent) {
          await appendActivity(
            targetStudent.name,
            `Thông báo SMS & gọi ${TIC_EMERGENCY_CALL_NUMBER}`,
            dispatchResult.statusSummaryVi
          );
        }
      });

      if (!user || !targetStorageUid || !targetStudent) {
        await dispatchPromise;
        return;
      }
      const alreadyLoggedToday = (storageRef.current?.alerts || []).some(
        (a) =>
          a.type === 'TIC_PATTERN' &&
          a.studentId === targetStudent.id &&
          String(a.timestamp || '').startsWith(todayKey)
      );
      await saveAlertDoc(targetStorageUid, alert);
      if (!alreadyLoggedToday) {
        const latestStudent =
          storageRef.current?.students.find((s) => s.id === targetStudent.id) || targetStudent;
        const updatedStudent: StudentProfile = {
          ...latestStudent,
          stats: {
            ...latestStudent.stats,
            ticPatternDays: (latestStudent.stats.ticPatternDays || 0) + 1,
          },
        };
        await updateStudentStatsAndHabits(targetStorageUid, updatedStudent);
      }
      await appendActivity(
        targetStudent.name,
        'Thông báo màu vàng: Có dấu hiệu bệnh tic (4–5 phút)',
        alert.message
      );
      await dispatchPromise;
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleCommitMultiSessions = useCallback(
    async (items: MultiCommitItem[]) => {
      if (!user || !targetStorageUid || items.length === 0) return;
      const latestStudents = storageRef.current?.students || [];

      for (const item of items) {
        await saveSessionDoc(targetStorageUid, item.session);
        const target = latestStudents.find((s) => s.id === item.session.studentId);
        if (target) {
          const updated = applySessionToStudent(
            target,
            item.session,
            item.latestStreak,
            item.uncommittedDistractions,
            0
          );
          await updateStudentStatsAndHabits(targetStorageUid, updated);
        }
      }

      await appendActivity(
        'Camera đa người',
        `Lưu đồng thời ${items.length} hồ sơ vào Storage`,
        items.map((i) => `${i.session.studentName}: SEI ${i.session.avgSei}`).join(' · ')
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleResetPersonHabits = useCallback(
    async (studentId: string) => {
      if (!user || !targetStorageUid || !storageRef.current) return;
      const target = storageRef.current.students.find((s) => s.id === studentId);
      if (!target) return;
      const resetStudent: StudentProfile = {
        ...target,
        faceSignatures: [],
        habitBaseline: {
          ...target.habitBaseline,
          ready: false,
          meanSei: 80,
          ciLow: 70,
          ciHigh: 90,
          habitNotes: [],
          updatedAt: new Date().toISOString(),
        },
      };
      await updateStudentProfileFields(targetStorageUid, resetStudent);
      await appendActivity(
        user.displayName || 'Người dùng',
        'Đặt lại thói quen cá nhân',
        `Đã đặt lại ngưỡng thói quen cho ${target.name}.`
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const handleImportSnapshot = useCallback(
    async (incoming: Partial<StorageSnapshot>) => {
      if (!user || !targetStorageUid || !storageRef.current) return;
      const existingStudentIds = new Set(storageRef.current.students.map((s) => s.id));
      for (const st of incoming.students || []) {
        if (!existingStudentIds.has(st.id)) {
          await createStudentDoc(targetStorageUid, st);
        }
      }
      const existingSessionIds = new Set(storageRef.current.sessions.map((s) => s.id));
      for (const ses of incoming.sessions || []) {
        if (!existingSessionIds.has(ses.id)) {
          await saveSessionDoc(targetStorageUid, ses);
        }
      }
      const existingAlertIds = new Set(storageRef.current.alerts.map((a) => a.id));
      for (const al of incoming.alerts || []) {
        if (!existingAlertIds.has(al.id)) {
          await saveAlertDoc(targetStorageUid, al);
        }
      }
      await appendActivity(
        user.displayName || 'Người dùng',
        'Khôi phục dữ liệu Storage',
        `Đã nhập ${(incoming.students || []).length} hồ sơ và ${(incoming.sessions || []).length} phiên.`
      );
    },
    [appendActivity, targetStorageUid, user]
  );

  const syncBotEvaluations = useCallback(
    async (targetId: string = 'ALL', force = false) => {
      if (!user || !targetStorageUid || !storageRef.current || botSyncInFlightRef.current) return;
      botSyncInFlightRef.current = true;
      try {
        const current = storageRef.current;
        const lang = current.settings.lang;
        const targets =
          targetId === 'ALL'
            ? current.students
            : current.students.filter((s) => s.id === targetId);

        let updatedStudentsCount = 0;

        for (const student of targets) {
          const sig = computeStudentEvalSignature(
            student,
            current.sessions,
            current.alerts,
            current.objects,
            lang
          );
          const missingAutoDesc = !student.habitBaseline.autoDescription;
          const hasExistingBotReport = current.analyses.some((a) =>
            a.id.startsWith(`BOT_${student.id}_`)
          );

          if (
            !force &&
            syncedStudentSigsRef.current[student.id] === sig &&
            !missingAutoDesc &&
            hasExistingBotReport
          ) {
            continue;
          }

          syncedStudentSigsRef.current[student.id] = sig;
          const outcome = evaluateStudentForStorage({
            student,
            sessions: current.sessions,
            alerts: current.alerts,
            objects: current.objects,
            lang,
          });

          const prevDesc = student.habitBaseline.autoDescription || '';
          const prevTags = (student.habitBaseline.customTags || []).join('|');
          const nextTags = outcome.extractedTags.join('|');
          if (force || prevDesc !== outcome.autoDescription || prevTags !== nextTags) {
            await updateStudentProfileFields(targetStorageUid, outcome.updatedStudent);
            updatedStudentsCount += 1;
          }

          const latestAnalyses = storageRef.current?.analyses || current.analyses;
          const oldReports = latestAnalyses.filter(
            (a) => a.id.startsWith(`BOT_${student.id}_`) && a.id !== outcome.report.id
          );
          for (const old of oldReports) {
            await deleteAnalysisDoc(targetStorageUid, old.id);
          }
          await saveAnalysisDoc(targetStorageUid, outcome.report);
        }

        if (targetId === 'ALL' && current.students.length > 0) {
          const globalSig = computeGlobalEvalSignature(current);
          const latestAnalyses = storageRef.current?.analyses || current.analyses;
          const hasGlobalReport = latestAnalyses.some((a) => a.id.startsWith('BOT_ALL_'));
          if (force || syncedGlobalSigRef.current !== globalSig || !hasGlobalReport) {
            syncedGlobalSigRef.current = globalSig;
            const overallReport = evaluateRosterOverall(current);
            const oldGlobal = latestAnalyses.filter(
              (a) => a.id.startsWith('BOT_ALL_') && a.id !== overallReport.id
            );
            for (const old of oldGlobal) {
              await deleteAnalysisDoc(targetStorageUid, old.id);
            }
            await saveAnalysisDoc(targetStorageUid, overallReport);
          }
        }

        if (force && updatedStudentsCount > 0) {
          await appendActivity(
            'Focus Bot',
            tr(
              lang,
              `Tự động đánh giá & ghi mô tả (${updatedStudentsCount} hồ sơ)`,
              `Auto-evaluated & saved descriptions (${updatedStudentsCount} profile(s))`
            ),
            tr(
              lang,
              'Đã cập nhật đồ thị SEI + cột cảnh báo và mô tả thói quen vào Storage.',
              'Updated SEI + alert charts and habit descriptions in Storage.'
            )
          );
        }
      } finally {
        botSyncInFlightRef.current = false;
      }
    },
    [appendActivity, targetStorageUid, user]
  );

  // Tự động chạy đánh giá ngầm sau 2.5 giây khi dữ liệu Storage có thay đổi
  const storageEvalFingerprint = storage
    ? `${computeGlobalEvalSignature(storage)}|${storage.students
        .map((s) => `${s.id}:${s.stats.sessions}:${s.stats.totalDistractions}:${s.stats.avgSei}`)
        .join(',')}`
    : '';

  useEffect(() => {
    if (!user || !storageRef.current || storageRef.current.students.length === 0) return;
    const timer = window.setTimeout(() => {
      void syncBotEvaluations('ALL', false);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [storageEvalFingerprint, syncBotEvaluations, user]);

  // Quét đánh giá ngầm định kỳ mỗi 25 giây khi người dùng đang đăng nhập
  useEffect(() => {
    if (!user) return;
    const intervalId = window.setInterval(() => {
      if (storageRef.current && storageRef.current.students.length > 0) {
        void syncBotEvaluations('ALL', false);
      }
    }, 25_000);
    return () => window.clearInterval(intervalId);
  }, [syncBotEvaluations, user]);

  const handleMarkAllSeen = useCallback(async () => {
    if (!user || !targetStorageUid || !storageRef.current) return;
    const unseenIds = storageRef.current.alerts.filter((a) => !a.seen).map((a) => a.id);
    if (unseenIds.length > 0) {
      await markAlertsSeenDocs(targetStorageUid, unseenIds);
    }
  }, [targetStorageUid, user]);

  const handleMarkOneSeen = useCallback(
    async (id: string) => {
      if (!user || !targetStorageUid) return;
      await markAlertsSeenDocs(targetStorageUid, [id]);
    },
    [targetStorageUid, user]
  );

  const handleUpdateSettings = useCallback(
    async (patch: Partial<StorageSnapshot['settings']>) => {
      if (!user || !targetStorageUid || !storageRef.current) return;
      const nextSettings = { ...storageRef.current.settings, ...patch };
      setStorage((prev) => (prev ? { ...prev, settings: nextSettings } : prev));
      if (targetStorageUid === user.uid) {
        await updateUserRoot(user.uid, { settings: nextSettings });
      }
    },
    [targetStorageUid, user]
  );

  const handleChangeContext = useCallback(
    async (ctx: ClassContextId) => {
      if (!user || !targetStorageUid) return;
      setStorage((prev) => (prev ? { ...prev, classContext: ctx } : prev));
      await updateUserRoot(targetStorageUid, { classContext: ctx });
    },
    [targetStorageUid, user]
  );

  const handleCameraChangeContext = useCallback(
    (ctx: ClassContextId) => {
      void handleChangeContext(ctx);
    },
    [handleChangeContext]
  );

  const handleToggleSound = useCallback(() => {
    const current = storageRef.current;
    if (!current) return;
    void handleUpdateSettings({ soundEnabled: !current.settings.soundEnabled });
  }, [handleUpdateSettings]);

  const handleUpdateCameraSettings = useCallback(
    (patch: Partial<StorageSnapshot['settings']['camera']>) => {
      const current = storageRef.current;
      if (!current) return;
      void handleUpdateSettings({
        camera: { ...current.settings.camera, ...patch },
      });
    },
    [handleUpdateSettings]
  );

  const handleLiveSeiChange = useCallback((sei: number | null, running: boolean) => {
    setLiveSei(sei);
    setCameraRunning(running);
  }, []);

  const handleLiveTimelineSample = useCallback((samples: LiveTimelineSample[]) => {
    setLiveStreamSeries((prev) => [...prev, ...samples].slice(-120));
  }, []);

  const handleUpdateWallpaper = useCallback(
    (next: WallpaperPrefs) => {
      setWallpaperPrefs(next);
      saveWallpaperPrefs(user?.uid, next);
    },
    [user?.uid]
  );

  // PHẦN 4: Xử lý trạng thái tải / cổng đăng nhập / lỗi kết nối
  if (authLoading) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        <div className="glass-panel rounded-3xl px-8 py-6 text-sm font-semibold">
          Đang kiểm tra đăng nhập Google...
        </div>
      </div>
    );
  }

  // Cổng đăng nhập Google bắt buộc trước khi vào bảng điều khiển
  if (!user) {
    return (
      <>
        <AuthGate
          onSignIn={handleSignIn}
          onOpenShare={() => setShareOpen(true)}
          loadingAuth={authLoading}
          authError={authError}
        />
        <Suspense fallback={null}>
          <PublicLinkModal
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            publicUrl={publicUrl}
            lang="vi"
          />
        </Suspense>
      </>
    );
  }

  if (errorMsg) {
    let readableError = errorMsg;
    try {
      const parsed = JSON.parse(errorMsg);
      if (parsed?.error && parsed?.operationType) {
        readableError = `Không thể đồng bộ Storage (${parsed.operationType}): ${parsed.error}`;
      }
    } catch {
      // Giữ nguyên chuỗi lỗi gốc nếu không phải JSON
    }

    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        <div className="glass-panel rounded-3xl p-8 max-w-md text-center space-y-4">
          <h1 className="text-xl font-bold">FocusChange AI</h1>
          <p className="text-sm text-rose-600 dark:text-rose-400 break-words">{readableError}</p>
          <div className="flex justify-center gap-2">
            <GlassButton
              variant="primary"
              onClick={() => window.location.reload()}
              className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold"
            >
              Thử lại
            </GlassButton>
            <GlassButton
              onClick={() => void handleSignOut()}
              className="min-h-[42px] px-4 py-2 rounded-xl text-sm"
            >
              Đăng xuất
            </GlassButton>
          </div>
        </div>
      </div>
    );
  }

  if (!storage) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        <div className="glass-panel rounded-3xl px-8 py-6 text-sm font-medium">
          Đang mở Storage riêng cho {user.displayName || user.email}...
        </div>
      </div>
    );
  }

  const lang = storage.settings.lang;
  const unseenCount = storage.alerts.filter((a) => !a.seen).length;
  const userDisplayName = user.displayName || user.email || 'Người dùng Google';
  const pendingInvites = receivedInvites.filter((inv) => inv.status === 'pending');
  const activeSharedInvites = receivedInvites.filter((inv) => inv.status === 'active');
  const activeSharedInvite =
    currentRole === 'teacher'
      ? activeSharedInvites.find((inv) => inv.ownerUid === targetStorageUid) || null
      : null;

  const navItems: { id: NavTab; label: string; icon: typeof LayoutDashboard; badge?: number }[] = [
    { id: 'overview', label: tr(lang, 'Tổng quan', 'Overview'), icon: LayoutDashboard },
    { id: 'camera', label: tr(lang, 'Đo Camera', 'Camera'), icon: Camera },
    {
      id: 'storage',
      label: 'Storage',
      icon: Database,
      badge: pendingInvites.length > 0 ? pendingInvites.length : undefined,
    },
    { id: 'students', label: tr(lang, 'Danh sách', 'Profiles'), icon: Users },
    { id: 'analysis', label: tr(lang, 'Trợ lý ảo thông minh', 'Smart Assistant'), icon: Activity },
    { id: 'alerts', label: tr(lang, 'Cảnh báo', 'Alerts'), icon: Bell, badge: unseenCount },
    { id: 'reports', label: tr(lang, 'Báo cáo', 'Reports'), icon: FileText },
    { id: 'settings', label: tr(lang, 'Cài đặt', 'Settings'), icon: Settings },
  ];

  const mobileBottomItems = navItems.filter((item) =>
    ['overview', 'camera', 'storage', 'analysis', 'alerts'].includes(item.id)
  );

  const activePresetClass =
    WALLPAPER_PRESETS.find((p) => p.id === wallpaperPrefs.presetId)?.previewClass || '';

  // PHẦN 5: Bố cục chính — Hình nền, thông báo nổi, thanh bên Desktop, tiêu đề và điều hướng Mobile
  return (
    <div className="min-h-dvh flex flex-col lg:flex-row relative">
      {/* Mục 5.1: Lớp nền tùy chỉnh, lớp phủ làm dịu chữ và cực quang chuyển động */}
      <div aria-hidden="true" className="fixed inset-0 -z-20 overflow-hidden pointer-events-none no-print">
        {wallpaperPrefs.imageDataUrl ? (
          <>
            <div
              className="absolute inset-0 bg-cover bg-center transition-[filter] duration-300"
              style={{
                backgroundImage: `url("${wallpaperPrefs.imageDataUrl}")`,
                filter: wallpaperPrefs.blurPx > 0 ? `blur(${wallpaperPrefs.blurPx}px)` : undefined,
                transform: 'scale(1.05)',
              }}
            />
            <div
              className="absolute inset-0 bg-slate-50 dark:bg-slate-950 transition-opacity duration-300"
              style={{ opacity: wallpaperPrefs.dimOpacity }}
            />
          </>
        ) : (
          wallpaperPrefs.presetId !== 'default' && (
            <div className={`absolute inset-0 ${activePresetClass} transition-colors duration-500`} />
          )
        )}

        {wallpaperPrefs.motionEffects && (
          <>
            <div className="ambient-orb-a absolute -top-24 -left-24 w-[420px] h-[420px] rounded-full bg-indigo-500/20 dark:bg-indigo-500/25 blur-3xl" />
            <div className="ambient-orb-b absolute -bottom-24 -right-24 w-[460px] h-[460px] rounded-full bg-teal-400/20 dark:bg-cyan-500/20 blur-3xl" />
          </>
        )}
      </div>

      {/* Mục 5.2: Thẻ thông báo nổi (màu vàng cho dấu hiệu bệnh Tic 4–5 phút, màu đỏ cho mốc 5 lần mất TT) */}
      <AnimatePresence>
        {toastAlert && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -18, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className={`fixed top-4 right-4 left-4 sm:left-auto sm:max-w-md z-50 glass-panel rounded-2xl p-4 shadow-2xl no-print ${
              toastAlert.type === 'TIC_PATTERN'
                ? 'border-2 border-yellow-400 bg-yellow-100/95 dark:bg-yellow-950/90'
                : 'border-rose-400/70 bg-rose-50/90 dark:bg-rose-950/85'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  toastAlert.type === 'TIC_PATTERN'
                    ? 'bg-yellow-400 text-slate-950'
                    : 'bg-rose-600 text-white'
                }`}
              >
                <Bell className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0 space-y-1">
                <div
                  className={`text-xs font-bold font-mono ${
                    toastAlert.type === 'TIC_PATTERN'
                      ? 'text-yellow-800 dark:text-yellow-300'
                      : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {toastAlert.type === 'TIC_PATTERN'
                    ? tr(
                        lang,
                        `CÓ DẤU HIỆU BỆNH TIC (4–5 PHÚT) · ${toastAlert.studentName}`,
                        `POSSIBLE TIC SIGNS (4–5 MIN) · ${toastAlert.studentName}`
                      )
                    : tr(
                        lang,
                        `THÔNG BÁO MỐC #${toastAlert.episodeMilestone} · ${toastAlert.studentName}`,
                        `MILESTONE #${toastAlert.episodeMilestone} ALERT · ${toastAlert.studentName}`
                      )}
                </div>
                <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100">
                  {toastAlert.message}
                </p>
                {toastAlert.type === 'TIC_PATTERN' && ticDispatchStatus && (
                  <div className="pt-1.5 space-y-1.5 border-t border-yellow-500/30">
                    <p className="text-[11px] font-semibold text-yellow-900 dark:text-yellow-200">
                      {lang === 'vi'
                        ? ticDispatchStatus.statusSummaryVi
                        : ticDispatchStatus.statusSummaryEn}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ticDispatchStatus.smsUri && ticDispatchStatus.studentPhoneDisplay && (
                        <a
                          href={ticDispatchStatus.smsUri}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-yellow-400 hover:bg-yellow-300 text-slate-950 text-[11px] font-bold transition-colors"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>
                            {tr(
                              lang,
                              `Nhắn SMS (${ticDispatchStatus.studentPhoneDisplay})`,
                              `SMS (${ticDispatchStatus.studentPhoneDisplay})`
                            )}
                          </span>
                        </a>
                      )}
                      <a
                        href={ticDispatchStatus.telUri || `tel:${TIC_EMERGENCY_CALL_NUMBER}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition-colors"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>
                          {tr(
                            lang,
                            `Gọi ngay ${TIC_EMERGENCY_CALL_NUMBER}`,
                            `Call ${TIC_EMERGENCY_CALL_NUMBER}`
                          )}
                        </span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setToastAlert(null)}
                aria-label="Close alert"
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <StatusToastBanner notice={statusNotice} onDismiss={() => setStatusNotice(null)} />

      {/* Mục 5.3: Thanh điều hướng bên trái có thể thu gọn trên Desktop */}
      <motion.aside
        animate={reducedMotion ? undefined : { width: sidebarCollapsed ? 84 : 264 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className={`hidden lg:flex shrink-0 flex-col justify-between saas-sidebar lg:my-4 lg:ml-4 lg:rounded-3xl p-3.5 no-print sticky top-4 h-[calc(100dvh-2rem)] ${
          sidebarCollapsed ? 'w-[84px]' : 'w-[264px]'
        }`}
      >
        <div className="space-y-4 overflow-y-auto pr-0.5">
          {/* Logo thương hiệu & nút thu gọn thanh bên */}
          <div className={`px-1 pt-1 flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between gap-2'}`}>
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer"
              title="FocusChange AI"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#3B82F6] to-[#22D3EE] text-white flex items-center justify-center shrink-0 shadow-md shadow-blue-500/25">
                <Camera className="w-4 h-4" />
              </div>
              {!sidebarCollapsed && (
                <div className="text-left min-w-0">
                  <div className="text-sm font-extrabold tracking-tight font-display whitespace-nowrap text-slate-900 dark:text-white">
                    FocusChange AI
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    CV Analytics Suite
                  </div>
                </div>
              )}
            </button>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => {
                  setSidebarCollapsed(true);
                  try {
                    window.localStorage.setItem('focuschange-sidebar-collapsed', '1');
                  } catch {
                    // Bỏ qua nếu trình duyệt chặn localStorage
                  }
                }}
                aria-label={tr(lang, 'Thu gọn thanh bên', 'Collapse sidebar')}
                title={tr(lang, 'Thu gọn thanh bên', 'Collapse sidebar')}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {sidebarCollapsed && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setSidebarCollapsed(false);
                  try {
                    window.localStorage.setItem('focuschange-sidebar-collapsed', '0');
                  } catch {
                    // Bỏ qua nếu trình duyệt chặn localStorage
                  }
                }}
                aria-label={tr(lang, 'Mở rộng thanh bên', 'Expand sidebar')}
                title={tr(lang, 'Mở rộng thanh bên', 'Expand sidebar')}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Danh sách mục điều hướng chính */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={sidebarCollapsed ? item.label : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-sm font-semibold transition-all flex items-center cursor-pointer ${
                    sidebarCollapsed ? 'justify-center relative' : 'justify-between gap-2'
                  } ${
                    active
                      ? 'bg-[#3B82F6] text-white shadow-md shadow-blue-500/25'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/8 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <span className="inline-flex items-center gap-3 whitespace-nowrap min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && !sidebarCollapsed && (
                    <span
                      className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-md ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  {item.badge !== undefined && item.badge > 0 && sidebarCollapsed && (
                    <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-rose-500" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bộ chuyển nhanh giữa kho riêng và kho chung được mời Giáo viên */}
          {activeSharedInvites.length > 0 && !sidebarCollapsed && (
            <div className="glass-subtle rounded-2xl p-2.5 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                {tr(lang, 'Kho dữ liệu đang mở', 'Active Storage')}
              </div>
              <button
                type="button"
                onClick={() => setActiveStorageUid(user.uid)}
                className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-semibold truncate transition-colors cursor-pointer ${
                  targetStorageUid === user.uid
                    ? 'bg-[#3B82F6] text-white'
                    : 'hover:bg-slate-200/60 dark:hover:bg-white/10'
                }`}
              >
                {tr(lang, 'Kho riêng của tôi', 'My Storage')}
              </button>
              {activeSharedInvites.map((inv) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => setActiveStorageUid(inv.ownerUid)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-semibold truncate transition-colors flex items-center gap-1.5 cursor-pointer ${
                    targetStorageUid === inv.ownerUid
                      ? 'bg-[#10B981] text-white'
                      : 'hover:bg-slate-200/60 dark:hover:bg-white/10'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{inv.ownerDisplayName} (GV)</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2.5 pt-3 border-t border-slate-200/70 dark:border-white/10">
          {/* Thông tin tài khoản Google đang đăng nhập */}
          <div className={`glass-subtle rounded-2xl p-2 flex items-center ${sidebarCollapsed ? 'justify-center' : 'gap-2.5'}`}>
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={userDisplayName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-xl object-cover shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-xl bg-[#3B82F6] text-white text-xs font-bold flex items-center justify-center shrink-0">
                {userDisplayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            {!sidebarCollapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">{userDisplayName}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {currentRole === 'teacher'
                      ? tr(lang, 'Vai trò: Giáo viên', 'Role: Teacher')
                      : user.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  title={tr(lang, 'Đăng xuất Google', 'Sign out')}
                  aria-label={tr(lang, 'Đăng xuất Google', 'Sign out')}
                  className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-500 hover:text-rose-500 transition-colors shrink-0 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          {!sidebarCollapsed ? (
            <>
              <div className="flex gap-2">
                <GlassButton
                  onClick={() =>
                    void handleUpdateSettings({
                      theme: storage.settings.theme === 'light' ? 'dark' : 'light',
                    })
                  }
                  className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold"
                >
                  {storage.settings.theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                  <span>{storage.settings.theme === 'light' ? tr(lang, 'Tối', 'Dark') : tr(lang, 'Sáng', 'Light')}</span>
                </GlassButton>
                <GlassButton
                  onClick={() =>
                    void handleUpdateSettings({
                      lang: storage.settings.lang === 'vi' ? 'en' : 'vi',
                    })
                  }
                  className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl text-xs font-semibold"
                >
                  {lang === 'vi' ? 'VI · EN' : 'EN · VI'}
                </GlassButton>
              </div>
              <GlassButton
                onClick={() => setActiveTab('settings')}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold"
              >
                <ImageIcon className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                <span>{tr(lang, 'Hình nền & Hiệu ứng', 'Wallpaper & Effects')}</span>
              </GlassButton>
            </>
          ) : (
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void handleUpdateSettings({
                    theme: storage.settings.theme === 'light' ? 'dark' : 'light',
                  })
                }
                title={storage.settings.theme === 'light' ? tr(lang, 'Chế độ tối', 'Dark Mode') : tr(lang, 'Chế độ sáng', 'Light Mode')}
                className="w-10 h-10 rounded-xl glass-subtle flex items-center justify-center cursor-pointer"
              >
                {storage.settings.theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title={tr(lang, 'Đăng xuất', 'Sign out')}
                className="w-10 h-10 rounded-xl glass-subtle flex items-center justify-center text-rose-500 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </motion.aside>

      {/* Mục 5.4: Cột nội dung chính, thanh tiêu đề và các màn hình con */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Thanh tiêu đề trên cùng (Desktop 3 vùng / Mobile thu gọn) */}
        <header className="sticky top-0 z-30 no-print px-4 pt-3 lg:pt-4">
          <div className="glass-panel rounded-2xl px-4 sm:px-5 h-14 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className="lg:hidden inline-flex items-center gap-2 text-base font-extrabold tracking-tight font-display whitespace-nowrap shrink-0"
              >
                <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#3B82F6] to-[#22D3EE] text-white flex items-center justify-center">
                  <Camera className="w-3.5 h-3.5" />
                </span>
                <span>FocusChange AI</span>
              </button>

              <div className="hidden lg:flex items-center gap-2.5 min-w-0">
                <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {navItems.find((n) => n.id === activeTab)?.label}
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {storage.settings.className}
                  {currentRole === 'teacher' && activeSharedInvite
                    ? ` · ${tr(lang, 'Giáo viên kho chung', 'Shared Teacher')}`
                    : ` · ${tr(lang, 'Đồng bộ Cloud', 'Cloud Synced')}`}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {cameraRunning && (
                <GlassButton
                  variant={activeTab === 'camera' ? 'cyan' : 'emerald'}
                  onClick={() => setActiveTab('camera')}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  <span className="w-2 h-2 rounded-full bg-current animate-pulse" />
                  <span className="font-mono tabular-nums">
                    {tr(lang, 'LIVE', 'LIVE')} {liveSei !== null ? `· SEI ${liveSei}` : ''}
                  </span>
                </GlassButton>
              )}

              <OnlineSyncBadge
                online={networkSync.online}
                snapshotsSynced={networkSync.snapshotsSynced}
                syncing={syncing}
                onSync={() => void handleForceSync()}
                lang={lang}
              />

              <GlassButton
                variant="primary"
                onClick={() => setShareOpen(true)}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Link & QR', 'Link & QR')}</span>
              </GlassButton>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Menu"
                className="lg:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl glass-subtle"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Ngăn kéo menu mở rộng trên Mobile */}
          {mobileMenuOpen && (
            <div className="lg:hidden mt-2 glass-panel rounded-2xl p-3 space-y-1">
              <div className="px-3 py-2 mb-1 rounded-xl glass-subtle flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{userDisplayName}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {currentRole === 'teacher'
                      ? tr(lang, 'Đang dùng: Giáo viên', 'Role: Teacher')
                      : user.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-semibold shrink-0 inline-flex items-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {tr(lang, 'Thoát', 'Out')}
                </button>
              </div>
              {activeSharedInvites.length > 0 && (
                <div className="px-2 py-2 mb-1 rounded-xl glass-subtle space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 px-1">
                    {tr(lang, 'Chuyển kho dữ liệu', 'Switch Storage')}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveStorageUid(user.uid);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                      targetStorageUid === user.uid ? 'bg-indigo-600 text-white' : ''
                    }`}
                  >
                    {tr(lang, 'Kho riêng của tôi', 'My Storage')}
                  </button>
                  {activeSharedInvites.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => {
                        setActiveStorageUid(inv.ownerUid);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                        targetStorageUid === inv.ownerUid ? 'bg-emerald-600 text-white' : ''
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{inv.ownerDisplayName} (GV)</span>
                    </button>
                  ))}
                </div>
              )}
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <GlassButton
                    key={item.id}
                    variant={activeTab === item.id ? 'primary' : 'subtle'}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-semibold"
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="inline-flex items-center gap-2.5">
                        <Icon className="w-4 h-4" />
                        {item.label}
                      </span>
                      {item.badge ? <span className="font-mono text-xs">{item.badge}</span> : null}
                    </div>
                  </GlassButton>
                );
              })}
              <div className="flex gap-2 pt-2 border-t border-slate-200/50 dark:border-slate-700/50">
                <GlassButton
                  onClick={() =>
                    void handleUpdateSettings({
                      theme: storage.settings.theme === 'light' ? 'dark' : 'light',
                    })
                  }
                  className="flex-1 min-h-[42px] rounded-xl text-xs font-semibold"
                >
                  {storage.settings.theme === 'light'
                    ? tr(lang, 'Giao diện tối', 'Dark Mode')
                    : tr(lang, 'Giao diện sáng', 'Light Mode')}
                </GlassButton>
                <GlassButton
                  onClick={() =>
                    void handleUpdateSettings({
                      lang: storage.settings.lang === 'vi' ? 'en' : 'vi',
                    })
                  }
                  className="flex-1 min-h-[42px] rounded-xl text-xs font-semibold"
                >
                  {lang === 'vi' ? 'English' : 'Tiếng Việt'}
                </GlassButton>
              </div>
            </div>
          )}
        </header>

        {/* Vùng nội dung chính có thanh cuộn */}
        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto space-y-4">
          {/* Dải thông báo lời mời Giáo viên qua Gmail đang chờ xác nhận */}
          {pendingInvites.length > 0 && (
            <div className="glass-panel rounded-2xl p-4 border border-amber-400/60 space-y-2.5 no-print">
              {pendingInvites.map((inv) => (
                <div key={inv.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold">
                        {tr(
                          lang,
                          `${inv.ownerDisplayName} (${inv.ownerEmail}) mời bạn vào kho dữ liệu chung "${inv.className}" với vai trò Giáo viên`,
                          `${inv.ownerDisplayName} (${inv.ownerEmail}) invited you to shared Storage "${inv.className}" as Teacher`
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {tr(
                          lang,
                          'Chấp nhận để truy cập chung danh sách học sinh, phiên đo, đồ thị & cảnh báo.',
                          'Accept to collaborate on shared profiles, sessions, charts & alerts.'
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <GlassButton
                      variant="emerald"
                      onClick={() => void handleAcceptInvite(inv)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Chấp nhận làm Giáo viên', 'Accept as Teacher')}</span>
                    </GlassButton>
                    <GlassButton
                      onClick={() => void handleDeclineOrLeaveInvite(inv)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Từ chối', 'Decline')}</span>
                    </GlassButton>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Dải hiển thị ngữ cảnh khi đang xem kho chung với vai trò Giáo viên */}
          {currentRole === 'teacher' && activeSharedInvite && (
            <div className="glass-subtle rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border border-emerald-400/50 no-print">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                <UserCheck className="w-4 h-4 shrink-0" />
                <span>
                  {tr(
                    lang,
                    `Đang xem kho dữ liệu chung của ${activeSharedInvite.ownerDisplayName} (${activeSharedInvite.ownerEmail}) · Vai trò: Giáo viên`,
                    `Viewing ${activeSharedInvite.ownerDisplayName}'s (${activeSharedInvite.ownerEmail}) Shared Storage · Role: Teacher`
                  )}
                </span>
              </div>
              <GlassButton
                onClick={() => setActiveStorageUid(user.uid)}
                className="min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                {tr(lang, 'Về kho của tôi', 'Back to My Storage')}
              </GlassButton>
            </div>
          )}

          {(activeTab === 'camera' || cameraRunning) && (
            <div className={activeTab === 'camera' ? '' : 'hidden'}>
              <CameraView
                storage={storage}
                selectedStudentId={selectedStudentId}
                botObjectVerdicts={botObjectVerdicts}
                onSelectStudent={setSelectedStudentId}
                onAddStudent={handleAddStudentByName}
                onAutoRegisterPerson={handleAutoRegisterPerson}
                onRenameStudent={handleRenameStudent}
                onSaveFaceSignatures={handleSaveFaceSignatures}
                onEnrichFaceSignature={handleEnrichFaceSignature}
                onTriggerFiveEpisodeAlert={handleTriggerFiveEpisodeAlert}
                onTriggerObjectDistractionAlert={handleTriggerObjectDistractionAlert}
                onTriggerTicAlert={handleTriggerTicAlert}
                ticDispatchStatus={ticDispatchStatus}
                onUpsertObjectDetection={handleUpsertObjectDetection}
                onMarkObjectsExited={handleMarkObjectsExited}
                onCommitMultiSessions={handleCommitMultiSessions}
                onChangeContext={handleCameraChangeContext}
                onToggleSound={handleToggleSound}
                onUpdateCameraSettings={handleUpdateCameraSettings}
                onLiveSeiChange={handleLiveSeiChange}
                onLiveTimelineSample={handleLiveTimelineSample}
                onLiveObjectsChange={setLiveDetectedObjects}
              />
            </div>
          )}

          {activeTab !== 'camera' && (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <Suspense fallback={<SkeletonView label={tr(lang, 'Đang tải mô-đun...', 'Loading module...')} />}>
                  {activeTab === 'overview' && (
                    <OverviewView
                      storage={storage}
                      cameraRunning={cameraRunning}
                      liveSei={liveSei}
                      userDisplayName={userDisplayName}
                      onNavigate={setActiveTab}
                      onOpenShare={() => setShareOpen(true)}
                      onAddStudent={async (name, phoneNumber) => {
                        await handleAddStudentByName(name, phoneNumber);
                      }}
                    />
                  )}

                  {activeTab === 'storage' && (
                    <StorageView
                      storage={storage}
                      selectedStudentId={selectedStudentId}
                      currentRole={currentRole}
                      activeStorageUid={targetStorageUid}
                      ownUid={user.uid}
                      ownEmail={user.email || ''}
                      activeSharedInvite={activeSharedInvite}
                      sentInvites={sentInvites}
                      receivedInvites={receivedInvites}
                      onSwitchStorage={(uid) => setActiveStorageUid(uid)}
                      onInviteTeacher={handleInviteTeacher}
                      onRevokeInvite={handleRevokeInvite}
                      onAcceptInvite={handleAcceptInvite}
                      onDeclineOrLeaveInvite={handleDeclineOrLeaveInvite}
                      onSelectStudent={setSelectedStudentId}
                      onUpdateStudent={handleUpdateStudent}
                      onAddStudent={handleAddStudentByName}
                      onResetPersonHabits={handleResetPersonHabits}
                      onDeleteObject={handleDeleteObject}
                      onImportSnapshot={handleImportSnapshot}
                      onForceSync={handleForceSync}
                      onRefreshBotEval={(studentId) => syncBotEvaluations(studentId, true)}
                      syncing={syncing}
                    />
                  )}

                  {activeTab === 'students' && (
                    <StudentsView
                      storage={storage}
                      canDelete={currentRole === 'owner'}
                      onAddStudentObj={handleAddStudentObj}
                      onUpdateStudent={handleUpdateStudent}
                      onDeleteStudent={handleDeleteStudent}
                      onImportStudentsCsv={handleImportStudentsCsv}
                    />
                  )}

                  {activeTab === 'analysis' && (
                    <AnalysisView
                      storage={storage}
                      selectedStudentId={selectedStudentId}
                      liveStreamSeries={liveStreamSeries}
                      liveDetectedObjects={liveDetectedObjects}
                      chatMessages={botChatMessages}
                      onSetChatMessages={setBotChatMessages}
                      externalBotError={botPromptError}
                      onSelectStudent={setSelectedStudentId}
                      onRunBotSync={(targetId) => syncBotEvaluations(targetId, true)}
                    />
                  )}

                  {activeTab === 'alerts' && (
                    <AlertsView
                      storage={storage}
                      onMarkAllSeen={handleMarkAllSeen}
                      onMarkOneSeen={handleMarkOneSeen}
                      onImportSnapshot={handleImportSnapshot}
                    />
                  )}

                  {activeTab === 'reports' && (
                    <ReportsView
                      storage={storage}
                      onImportSnapshot={handleImportSnapshot}
                    />
                  )}

                  {activeTab === 'settings' && (
                    <SettingsBenchmarkView
                      storage={storage}
                      publicUrl={publicUrl}
                      wallpaperPrefs={wallpaperPrefs}
                      onUpdateWallpaper={handleUpdateWallpaper}
                      onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
                      onOpenShare={() => setShareOpen(true)}
                    />
                  )}
                </Suspense>
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>

      {/* Thanh điều hướng cố định dưới đáy màn hình Mobile */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 glass-panel border-t border-white/50 dark:border-white/10 h-16 px-2 grid grid-cols-5 items-center no-print"
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-transform active:scale-95 relative ${
                active ? 'text-indigo-600 dark:text-indigo-400 font-bold' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] tracking-tight truncate max-w-full px-1">
                {item.label}
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="absolute top-1 right-3 text-[10px] font-mono font-bold text-rose-600">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {shareOpen && (
        <Suspense fallback={null}>
          <PublicLinkModal
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            publicUrl={publicUrl}
            lang={lang}
          />
        </Suspense>
      )}
    </div>
  );
}
