/**
 * TỆP: src/components/StudentsAnalysisViews.tsx
 * VAI TRÒ: Màn hình Trợ lý ảo thông minh & Phân tích Sinh trắc học (SEI, EAR/MAR, PERCLOS, Chatbox AI, nhận diện ảnh đồ vật và phòng kiểm thử Ma trận nhầm lẫn).
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Tái xuất StudentsView, kiểu dữ liệu kiểm thử & biểu đồ thu nhỏ MiniSeiAlertSvg
 *   - PHẦN 2: Thành phần chính AnalysisView — State, tổng hợp chỉ số sinh trắc học & dựng chuỗi timeline
 *   - PHẦN 3: Xử lý chat với Trợ lý nền, nhận diện ảnh tĩnh và chạy đánh giá Ma trận nhầm lẫn
 *   - PHẦN 4: Giao diện đồ thị SEI tương tác, báo cáo đánh giá & khung Chatbox AI
 *   - PHẦN 5: Cột thống kê cảnh báo 5-lần, theo dõi Tic tham khảo & phòng kiểm thử Điện thoại vs Máy tính cầm tay
 */
import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  Calendar,
  Clock,
  Database,
  Eye,
  ImagePlus,
  RefreshCw,
  Send,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiTimelinePoint,
  BotChatMessage,
  FineGrainedDeviceClass,
  LiveDetectedObject,
  StorageSnapshot,
} from '../types';
import { tr } from '../lib/i18n';
import {
  callServerBotChat,
  formatRecognizedObjectsReply,
  processBackgroundBotCommand,
} from '../lib/backgroundBot';
import { getPrimaryGroupLabelVi } from '../lib/objectLabels';
import { recognizeObjectsInImageFile } from '../lib/objectRecognition';
import { GlassButton, GlassCard } from './GlassTouch';
import { EmptyState, KpiCard, SectionHeader } from './DashboardPrimitives';

// PHẦN 1: Tái xuất StudentsView, kiểu dữ liệu kiểm thử & biểu đồ thu nhỏ MiniSeiAlertSvg
export { StudentsView } from './students/StudentsView';

export interface LiveStreamPoint {
  label: string;
  studentId: string;
  studentName: string;
  sei: number;
}

interface AnalysisViewProps {
  storage: StorageSnapshot;
  selectedStudentId: string;
  liveStreamSeries?: LiveStreamPoint[];
  liveDetectedObjects?: LiveDetectedObject[];
  chatMessages?: BotChatMessage[];
  onSetChatMessages?: Dispatch<SetStateAction<BotChatMessage[]>>;
  externalBotError?: string;
  onSelectStudent: (id: string) => void;
  onRunBotSync: (targetId: string) => Promise<void>;
}

type EvalGroundTruth =
  | 'SMARTPHONE_FRONT'
  | 'SMARTPHONE_REAR'
  | 'SCIENTIFIC_CALCULATOR'
  | 'BASIC_CALCULATOR'
  | 'OTHER_OR_UNKNOWN';

type EvalBucket = 'SMARTPHONE' | 'HANDHELD_CALCULATOR' | 'UNKNOWN_OR_OTHER';

interface EvalTestCase {
  id: string;
  file: File;
  previewUrl: string;
  groundTruth: EvalGroundTruth;
  predictedBucket?: EvalBucket;
  predictedLabelVi?: string;
  confidence?: number;
  inferenceMs?: number;
  visualEvidence?: string[];
  status: 'pending' | 'done' | 'error';
}

function toGroundTruthBucket(gt: EvalGroundTruth): EvalBucket {
  if (gt === 'SMARTPHONE_FRONT' || gt === 'SMARTPHONE_REAR') return 'SMARTPHONE';
  if (gt === 'SCIENTIFIC_CALCULATOR' || gt === 'BASIC_CALCULATOR') return 'HANDHELD_CALCULATOR';
  return 'UNKNOWN_OR_OTHER';
}

const COMPARE_COLORS = ['#3B82F6', '#10B981', '#EF4444', '#F59E0B', '#22D3EE', '#8B5CF6'];

function MiniSeiAlertSvg({
  points,
  chartMode = 'line',
}: {
  points: AiTimelinePoint[];
  chartMode?: 'line' | 'bar';
}) {
  if (points.length === 0) return null;
  const maxAlerts = Math.max(1, ...points.map((p) => p.alerts || 0));

  if (chartMode === 'bar') {
    const slotW = 372 / Math.max(1, points.length);
    const barW = Math.max(8, Math.min(26, Math.round(slotW * 0.62)));
    return (
      <svg viewBox="0 0 420 132" className="w-full h-32 overflow-visible mt-2">
        {[25, 50, 75, 100].map((v) => {
          const y = 108 - (v / 100) * 92;
          return (
            <g key={v}>
              <line x1="22" y1={y} x2="408" y2={y} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="3 3" />
              <text x="0" y={y + 3} fontSize="8.5" fill="currentColor" opacity="0.55" className="font-mono">
                {v}
              </text>
            </g>
          );
        })}
        {points.map((pt, i) => {
          const sei = Math.max(0, Math.min(100, pt.sei));
          const cx = 28 + (i + 0.5) * slotW;
          const h = Math.max(4, (sei / 100) * 92);
          const fill = sei >= 75 ? '#10B981' : sei >= 58 ? '#F59E0B' : '#EF4444';
          return (
            <g key={`mini-bar-${i}`}>
              <rect x={cx - barW / 2} y={108 - h} width={barW} height={h} rx="3" fill={fill} fillOpacity="0.88" />
              {pt.alerts > 0 && (
                <rect
                  x={cx + barW / 2 - 4}
                  y={108 - Math.max(8, Math.round((pt.alerts / maxAlerts) * 48))}
                  width="5"
                  height={Math.max(8, Math.round((pt.alerts / maxAlerts) * 48))}
                  rx="2"
                  fill="#EF4444"
                />
              )}
              {(points.length <= 8 || i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 5) === 0) && (
                <text x={cx} y="124" textAnchor="middle" fontSize="8" fill="currentColor" opacity="0.6">
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 420 132" className="w-full h-32 overflow-visible mt-2">
      {[25, 50, 75, 100].map((v) => {
        const y = 108 - (v / 100) * 92;
        return (
          <g key={v}>
            <line x1="22" y1={y} x2="408" y2={y} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="3 3" />
            <text x="0" y={y + 3} fontSize="8.5" fill="currentColor" opacity="0.55" className="font-mono">
              {v}
            </text>
          </g>
        );
      })}
      {points.map((pt, i) => {
        if (!pt.alerts || pt.alerts <= 0) return null;
        const x = points.length === 1 ? 215 : 28 + (i / Math.max(1, points.length - 1)) * 372;
        const barH = Math.max(10, Math.round((pt.alerts / maxAlerts) * 56));
        const barW = Math.max(8, Math.min(18, Math.round(300 / Math.max(4, points.length))));
        return (
          <rect
            key={`bar-${i}`}
            x={x - barW / 2}
            y={108 - barH}
            width={barW}
            height={barH}
            rx="3"
            fill="rgba(239, 68, 68, 0.28)"
            stroke="rgba(239, 68, 68, 0.72)"
            strokeWidth="1"
          />
        );
      })}
      {points.length >= 2 && (
        <polyline
          fill="none"
          stroke="#3B82F6"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={points
            .map((pt, i) => {
              const x = 28 + (i / Math.max(1, points.length - 1)) * 372;
              const y = 108 - (Math.max(0, Math.min(100, pt.sei)) / 100) * 92;
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ')}
        />
      )}
      {points.map((pt, i) => {
        const x = points.length === 1 ? 215 : 28 + (i / Math.max(1, points.length - 1)) * 372;
        const y = 108 - (Math.max(0, Math.min(100, pt.sei)) / 100) * 92;
        return (
          <g key={`pt-${i}`}>
            <circle
              cx={x}
              cy={y}
              r="3.5"
              fill={pt.alerts > 0 ? '#EF4444' : '#3B82F6'}
              stroke="#ffffff"
              strokeWidth="1.2"
            />
            {(points.length <= 6 || i === 0 || i === points.length - 1 || i % Math.ceil(points.length / 4) === 0) && (
              <text x={x} y="124" textAnchor="middle" fontSize="8" fill="currentColor" opacity="0.6">
                {pt.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// PHẦN 2: Thành phần chính AnalysisView — State, tổng hợp chỉ số sinh trắc học & dựng chuỗi timeline
export function AnalysisView({
  storage,
  selectedStudentId,
  liveStreamSeries = [],
  liveDetectedObjects = [],
  chatMessages: externalChatMessages,
  onSetChatMessages,
  externalBotError,
  onSelectStudent,
  onRunBotSync,
}: AnalysisViewProps) {
  const lang = storage.settings.lang;
  const [targetId, setTargetId] = useState<string>(selectedStudentId || 'ALL');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [chartMode, setChartMode] = useState<'timeline' | 'bar' | 'minute' | 'compare'>('timeline');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [recognizingImage, setRecognizingImage] = useState(false);
  const [botError, setBotError] = useState('');
  const [chatInput, setChatInput] = useState('');
  const objectImageInputRef = useRef<HTMLInputElement | null>(null);
  const evalImagesInputRef = useRef<HTMLInputElement | null>(null);
  const [evalDefaultTruth, setEvalDefaultTruth] = useState<EvalGroundTruth>('SCIENTIFIC_CALCULATOR');
  const [evalCases, setEvalCases] = useState<EvalTestCase[]>([]);
  const evalCasesRef = useRef<EvalTestCase[]>([]);
  evalCasesRef.current = evalCases;
  const [runningBenchmark, setRunningBenchmark] = useState(false);

  useEffect(() => {
    return () => {
      evalCasesRef.current.forEach((tc) => URL.revokeObjectURL(tc.previewUrl));
    };
  }, []);
  const [localChatMessages, setLocalChatMessages] = useState<BotChatMessage[]>(() => [
    {
      id: 'BOT_WELCOME',
      role: 'bot',
      text: tr(
        lang,
        'Xin chào! Tôi là Chatbox chạy ngầm. Tôi tự động theo dõi phiên đo để vẽ sơ đồ SEI kèm cột cảnh báo, ghi mô tả từng học sinh vào Storage, và có thể nhận diện tách biệt từng đồ vật từ ảnh bạn tải lên (không đánh đồng thành điện thoại).',
        'Hello! I am the Background Focus Bot. I plot SEI + alert bar charts, sync per-student evaluations to Storage, and can identify distinct objects from any uploaded photo.'
      ),
      timestamp: new Date().toISOString(),
    },
  ]);

  const chatMessages = externalChatMessages ?? localChatMessages;
  const setChatMessages = onSetChatMessages ?? setLocalChatMessages;
  const visibleBotError = botError || externalBotError || '';

  const effectiveTarget =
    targetId === 'ALL' || storage.students.some((s) => s.id === targetId)
      ? targetId
      : 'ALL';

  const student =
    effectiveTarget !== 'ALL'
      ? storage.students.find((s) => s.id === effectiveTarget) || null
      : null;

  const filterByDate = (iso: string) => {
    if (dateFilter === 'all') return true;
    const ms = new Date(iso).getTime();
    const now = Date.now();
    if (dateFilter === 'today') {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      return ms >= d.getTime();
    }
    if (dateFilter === '7d') return ms >= now - 7 * 86_400_000;
    if (dateFilter === '30d') return ms >= now - 30 * 86_400_000;
    return true;
  };

  const targetSessions = (
    effectiveTarget === 'ALL'
      ? storage.sessions
      : storage.sessions.filter((s) => s.studentId === effectiveTarget)
  )
    .filter((s) => filterByDate(s.endedAt))
    .slice()
    .sort((a, b) => new Date(a.endedAt).getTime() - new Date(b.endedAt).getTime());

  const targetAlerts = (
    effectiveTarget === 'ALL'
      ? storage.alerts
      : storage.alerts.filter((a) => a.studentId === effectiveTarget)
  ).filter((a) => filterByDate(a.timestamp));

  const filteredLive =
    effectiveTarget === 'ALL'
      ? liveStreamSeries
      : liveStreamSeries.filter((pt) => pt.studentId === effectiveTarget);

  const latestSession = targetSessions[targetSessions.length - 1] || null;
  const previousSession = targetSessions.length >= 2 ? targetSessions[targetSessions.length - 2] : null;

  const matchingAnalysis =
    storage.analyses.find((a) =>
      effectiveTarget === 'ALL' ? a.targetType === 'all' : a.studentId === effectiveTarget
    ) ||
    storage.analyses[0] ||
    null;

  // Tính chỉ số sinh trắc học tổng hợp từ danh sách phiên đo đạt điều kiện lọc
  const avgEar = targetSessions.length
    ? (targetSessions.reduce((acc, s) => acc + s.avgEar, 0) / targetSessions.length).toFixed(3)
    : student
      ? student.habitBaseline.usualEar.toFixed(3)
      : '--';
  const avgMar = targetSessions.length
    ? (targetSessions.reduce((acc, s) => acc + s.avgMar, 0) / targetSessions.length).toFixed(3)
    : student
      ? student.habitBaseline.usualMar.toFixed(3)
      : '--';
  const avgPerclos = targetSessions.length
    ? `${((targetSessions.reduce((acc, s) => acc + s.perclos, 0) / targetSessions.length) * 100).toFixed(1)}%`
    : student
      ? `${(student.habitBaseline.thrPerclos * 100).toFixed(1)}%`
      : '--';
  const avgBpm = targetSessions.length
    ? Math.round(targetSessions.reduce((acc, s) => acc + s.avgBpm, 0) / targetSessions.length)
    : student
      ? student.habitBaseline.usualBpm
      : '--';

  const buildTimelinePoints = (): { label: string; val: number; alerts: number; sub: string }[] => {
    const out: { label: string; val: number; alerts: number; sub: string }[] = [];

    if (targetSessions.length === 1) {
      const s = targetSessions[0];
      const startMs = new Date(s.startedAt).getTime();
      const endMs = new Date(s.endedAt).getTime();
      const span = Math.max(1000, endMs - startMs);
      const pts = s.series && s.series.length > 0 ? s.series : [{ minute: 1, sei: s.avgSei }];
      const sessionAlerts = targetAlerts.filter((a) => {
        if (a.studentId !== s.studentId) return false;
        const t = new Date(a.timestamp).getTime();
        return t >= startMs - 60_000 && t <= endMs + 60_000;
      });
      const fallbackAlerts = Math.max(s.alertsTriggered || 0, sessionAlerts.length, s.distractionsInSession > 0 ? 1 : 0);

      pts.forEach((p, idx) => {
        const ts =
          pts.length === 1
            ? endMs
            : Math.round(startMs + (idx / Math.max(1, pts.length - 1)) * span);
        let bucketAlerts = 0;
        if (sessionAlerts.length > 0) {
          const bStart = startMs + (idx / pts.length) * span - 5000;
          const bEnd = startMs + ((idx + 1) / pts.length) * span + 5000;
          bucketAlerts = sessionAlerts.filter((a) => {
            const t = new Date(a.timestamp).getTime();
            return t >= bStart && t <= bEnd;
          }).length;
        } else if (idx === pts.length - 1) {
          bucketAlerts = fallbackAlerts;
        }
        out.push({
          label: new Date(ts).toLocaleTimeString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            second: pts.length > 2 ? '2-digit' : undefined,
          }),
          val: Math.max(0, Math.min(100, Math.round(p.sei))),
          alerts: bucketAlerts,
          sub: s.studentName,
        });
      });
    } else if (targetSessions.length >= 2) {
      targetSessions.slice(-18).forEach((s) => {
        const startMs = new Date(s.startedAt).getTime();
        const endMs = new Date(s.endedAt).getTime();
        const matchedAlerts = targetAlerts.filter((a) => {
          if (a.studentId !== s.studentId) return false;
          const t = new Date(a.timestamp).getTime();
          return t >= startMs - 60_000 && t <= endMs + 60_000;
        }).length;
        out.push({
          label: new Date(s.endedAt).toLocaleString('vi-VN', {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          }),
          val: Math.max(0, Math.min(100, Math.round(s.avgSei))),
          alerts: Math.max(s.alertsTriggered || 0, matchedAlerts),
          sub: s.studentName,
        });
      });
    }

    if (filteredLive.length > 0) {
      const tailLive = filteredLive.slice(-12);
      tailLive.forEach((pt) => {
        out.push({
          label: pt.label,
          val: Math.max(0, Math.min(100, Math.round(pt.sei))),
          alerts: 0,
          sub: `${pt.studentName} (${tr(lang, 'Trực tiếp', 'Live')})`,
        });
      });
    }

    if (out.length === 0 && dateFilter === 'all' && matchingAnalysis?.timelinePoints?.length) {
      matchingAnalysis.timelinePoints.slice(0, 18).forEach((pt) => {
        out.push({
          label: pt.label,
          val: Math.max(0, Math.min(100, Math.round(pt.sei))),
          alerts: pt.alerts,
          sub: matchingAnalysis.studentName,
        });
      });
    }

    return out.slice(-24);
  };

  const points: { label: string; val: number; alerts: number; sub: string }[] =
    chartMode === 'timeline' || chartMode === 'bar'
      ? buildTimelinePoints()
      : chartMode === 'minute'
        ? (latestSession?.series || []).map((pt) => ({
            label: `${pt.minute}'`,
            val: Math.max(0, Math.min(100, Math.round(pt.sei))),
            alerts: 0,
            sub: latestSession?.studentName || '',
          }))
        : [];

  const compareSeries = storage.students
    .map((st, idx) => {
      const sesList = storage.sessions
        .filter((s) => s.studentId === st.id && filterByDate(s.endedAt))
        .slice()
        .sort((a, b) => new Date(a.endedAt).getTime() - new Date(b.endedAt).getTime());
      const liveForSt = liveStreamSeries.filter((l) => l.studentId === st.id);
      let vals: number[] = [];
      if (sesList.length >= 2) {
        vals = sesList.slice(-14).map((s) => s.avgSei);
      } else if (sesList.length === 1) {
        vals = sesList[0].series.length > 0 ? sesList[0].series.map((p) => p.sei) : [sesList[0].avgSei];
      }
      if (liveForSt.length > 0) {
        vals = [...vals, ...liveForSt.slice(-8).map((l) => l.sei)].slice(-16);
      }
      return {
        student: st,
        color: COMPARE_COLORS[idx % COMPARE_COLORS.length],
        vals: vals.map((v) => Math.max(0, Math.min(100, Math.round(v)))),
      };
    })
    .filter((entry) => entry.vals.length > 0);

  const activePoint =
    hoverIdx !== null && points[hoverIdx]
      ? points[hoverIdx]
      : points[points.length - 1] || null;

  const maxPointAlerts = Math.max(1, ...points.map((p) => p.alerts || 0));

  // PHẦN 3: Xử lý chat với Trợ lý nền, nhận diện ảnh tĩnh và chạy đánh giá Ma trận nhầm lẫn
  const handleRunBotNow = async () => {
    setBotError('');
    setAnalyzing(true);
    try {
      await onRunBotSync(effectiveTarget);
    } catch (err) {
      setBotError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Lỗi đồng bộ đánh giá vào Storage', 'Failed to sync evaluation to Storage')
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSendChat = async (overrideQuery?: string) => {
    const raw = (overrideQuery ?? chatInput).trim();
    if (!raw || analyzing) return;
    if (!overrideQuery) setChatInput('');
    setBotError('');

    const userMsg: BotChatMessage = {
      id: `USR_${Date.now()}`,
      role: 'user',
      text: raw,
      timestamp: new Date().toISOString(),
    };

    const res = processBackgroundBotCommand({
      query: raw,
      storage,
      selectedTargetId: effectiveTarget,
      liveDetectedObjects,
    });

    if (res.targetStudentId && res.targetStudentId !== 'ALL') {
      setTargetId(res.targetStudentId);
      onSelectStudent(res.targetStudentId);
    } else if (res.targetStudentId === 'ALL') {
      setTargetId('ALL');
    }

    let savedToStorage = false;
    if (res.syncAction !== 'none') {
      setAnalyzing(true);
      try {
        await onRunBotSync(res.targetStudentId || effectiveTarget);
        savedToStorage = true;
      } catch (err) {
        setBotError(
          err instanceof Error
            ? err.message
            : tr(lang, 'Không thể ghi mô tả vào Storage', 'Could not write description to Storage')
        );
      } finally {
        setAnalyzing(false);
      }
    }

    let finalReplyText = res.replyText;
    // Khi trực tuyến và câu hỏi là ngôn ngữ tự nhiên (không phải lệnh vẽ biểu đồ/lưu nhanh), hỏi thêm Gemini ở server
    const looksNaturalQuestion =
      res.syncAction === 'none' && raw.length >= 12 && typeof navigator !== 'undefined' && navigator.onLine;
    if (looksNaturalQuestion) {
      setAnalyzing(true);
      try {
        const aiAnswer = await callServerBotChat({
          message: raw,
          storage,
          lang,
        });
        finalReplyText = aiAnswer.reply;
        if (
          aiAnswer.suggestedChartStudentId &&
          storage.students.some((s) => s.id === aiAnswer.suggestedChartStudentId)
        ) {
          setTargetId(aiAnswer.suggestedChartStudentId);
          onSelectStudent(aiAnswer.suggestedChartStudentId);
        }
      } catch {
        // Nếu Gemini hoặc mạng lỗi thì giữ nguyên câu trả lời phân tích cục bộ
      } finally {
        setAnalyzing(false);
      }
    }

    const botMsg: BotChatMessage = {
      id: `BOT_${Date.now()}_${Math.floor(Math.random() * 999)}`,
      role: 'bot',
      text: finalReplyText,
      timestamp: new Date().toISOString(),
      chartTitle: res.chartTitle,
      chartMode: res.chartMode,
      chartPoints: res.chartPoints,
      targetStudentId: res.targetStudentId,
      savedToStorage,
    };

    setChatMessages((prev) => [...prev.slice(-18), userMsg, botMsg]);
  };

  const handleRecognizeObjectFile = async (file: File | undefined | null) => {
    if (!file || recognizingImage) return;
    setBotError('');
    setRecognizingImage(true);
    try {
      const { previewUrl, items } = await recognizeObjectsInImageFile(file, lang);
      const userMsg: BotChatMessage = {
        id: `USR_IMG_${Date.now()}`,
        role: 'user',
        text: tr(lang, `Nhận diện đồ vật trong ảnh: ${file.name}`, `Identify objects in image: ${file.name}`),
        timestamp: new Date().toISOString(),
        imagePreviewUrl: previewUrl,
      };
      const botMsg: BotChatMessage = {
        id: `BOT_IMG_${Date.now()}_${Math.floor(Math.random() * 999)}`,
        role: 'bot',
        text: formatRecognizedObjectsReply(items, lang),
        timestamp: new Date().toISOString(),
        imagePreviewUrl: previewUrl,
        detectedItems: items,
      };
      setChatMessages((prev) => [...prev.slice(-16), userMsg, botMsg]);
    } catch (err) {
      setBotError(
        err instanceof Error
          ? err.message
          : tr(lang, 'Không thể nhận diện đồ vật trong ảnh.', 'Could not recognize objects in the image.')
      );
    } finally {
      setRecognizingImage(false);
    }
  };

  const handleAddEvalFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (valid.length === 0) return;
    const nextCases: EvalTestCase[] = valid.map((f, idx) => ({
      id: `EVAL_${Date.now()}_${idx}_${Math.floor(Math.random() * 999)}`,
      file: f,
      previewUrl: URL.createObjectURL(f),
      groundTruth: evalDefaultTruth,
      status: 'pending',
    }));
    setEvalCases((prev) => [...prev, ...nextCases].slice(-40));
  };

  const handleRunRealBenchmark = async () => {
    if (evalCases.length === 0 || runningBenchmark) return;
    setRunningBenchmark(true);
    try {
      const updated: EvalTestCase[] = [];
      for (const tc of evalCases) {
        try {
          const res = await recognizeObjectsInImageFile(tc.file, lang);
          const phoneOrCalc = res.items.find(
            (i) =>
              i.category === 'cell phone' ||
              i.category === 'calculator' ||
              i.category === 'unknown electronic device' ||
              i.fineGrainedClass === 'SMARTPHONE' ||
              i.fineGrainedClass === 'HANDHELD_CALCULATOR' ||
              i.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE'
          ) || res.items[0];

          let bucket: EvalBucket = 'UNKNOWN_OR_OTHER';
          const fg: FineGrainedDeviceClass | undefined = phoneOrCalc?.fineGrainedClass;
          if (fg === 'SMARTPHONE' || phoneOrCalc?.category === 'cell phone') {
            bucket = 'SMARTPHONE';
          } else if (fg === 'HANDHELD_CALCULATOR' || phoneOrCalc?.category === 'calculator') {
            bucket = 'HANDHELD_CALCULATOR';
          }

          updated.push({
            ...tc,
            predictedBucket: bucket,
            predictedLabelVi: phoneOrCalc?.labelVi || tr(lang, 'Không phát hiện thiết bị', 'No device detected'),
            confidence: phoneOrCalc?.confidence ?? 0,
            inferenceMs: res.inferenceMs,
            visualEvidence: phoneOrCalc?.visualEvidence,
            status: 'done',
          });
        } catch {
          updated.push({
            ...tc,
            predictedBucket: 'UNKNOWN_OR_OTHER',
            predictedLabelVi: tr(lang, 'Lỗi phân tích ảnh', 'Analysis error'),
            confidence: 0,
            inferenceMs: 0,
            status: 'error',
          });
        }
      }
      setEvalCases(updated);
    } finally {
      setRunningBenchmark(false);
    }
  };

  const ticPatternDays = student?.stats.ticPatternDays ?? 0;
  const ticDaysObserved = student?.stats.ticDaysObserved ?? 0;

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow={tr(lang, 'Phân tích Sinh trắc học & Chatbox chạy ngầm', 'Biometric Analytics & Autonomous Bot')}
        icon={Bot}
        title={tr(lang, 'Đồ thị SEI, EAR/MAR, Gaze/Head Pose & Focus Bot', 'SEI, EAR/MAR, PERCLOS Analytics & Focus Bot')}
        subtitle={tr(
          lang,
          'Hệ thống tự động chạy ngầm mỗi khi có dữ liệu mới: dựng sơ đồ SEI kèm cột cảnh báo, phân tích EAR/MAR/PERCLOS/tư thế đầu và ghi mô tả từng học sinh vào Storage.',
          'Automatically runs in the background on data updates: plots SEI + alert bar charts, breaks down EAR/MAR/PERCLOS/Head Pose, and syncs evaluations to Storage.'
        )}
        actions={
          <>
            <select
              value={effectiveTarget}
              onChange={(e) => {
                setTargetId(e.target.value);
                setHoverIdx(null);
                if (e.target.value !== 'ALL') onSelectStudent(e.target.value);
              }}
              className="glass-input rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold min-h-[42px]"
            >
              <option value="ALL">{tr(lang, 'Toàn bộ danh sách Storage', 'All Storage Profiles')}</option>
              {storage.students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.stats.sessions} {tr(lang, 'phiên', 'ses')})
                </option>
              ))}
            </select>

            <GlassButton
              variant="primary"
              disabled={analyzing || storage.students.length === 0}
              onClick={() => void handleRunBotNow()}
              className="min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${analyzing ? 'animate-spin' : ''}`} />
              <span>
                {analyzing
                  ? tr(lang, 'Đang đánh giá...', 'Evaluating...')
                  : tr(lang, 'Đánh giá & Ghi Storage', 'Evaluate & Save')}
              </span>
            </GlassButton>
          </>
        }
      />

      {visibleBotError && (
        <div className="rounded-2xl px-4 py-3 text-xs sm:text-sm bg-rose-500/12 border border-rose-500/30 text-rose-700 dark:text-rose-300">
          {visibleBotError}
        </div>
      )}

      {/* Mục 3.1: Bộ lọc thời gian và dải chỉ số KPI sinh trắc học */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="w-4 h-4 text-slate-400 mr-1" />
          {(
            [
              { id: 'all', label: tr(lang, 'Tất cả thời gian', 'All Time') },
              { id: 'today', label: tr(lang, 'Hôm nay', 'Today') },
              { id: '7d', label: tr(lang, '7 ngày qua', 'Last 7 Days') },
              { id: '30d', label: tr(lang, '30 ngày qua', 'Last 30 Days') },
            ] as const
          ).map((f) => (
            <GlassButton
              key={f.id}
              variant={dateFilter === f.id ? 'cyan' : 'subtle'}
              onClick={() => {
                setDateFilter(f.id);
                setHoverIdx(null);
              }}
              className="min-h-[36px] px-3 py-1 rounded-xl text-xs font-semibold"
            >
              {f.label}
            </GlassButton>
          ))}
        </div>
        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
          {targetSessions.length} {tr(lang, 'phiên đo khớp bộ lọc', 'matching sessions')}
        </span>
      </div>

      {/* Dải 4 thẻ KPI: EAR, MAR, PERCLOS và ngưỡng Gaze / Tư thế đầu */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          index={0}
          icon={Eye}
          tone="cyan"
          label={tr(lang, 'EAR Trung bình (Mở mắt)', 'Mean EAR (Eye Open)')}
          value={avgEar}
          meta={`${tr(lang, 'Chớp mắt TB:', 'Mean Blink Rate:')} ${avgBpm}/ph`}
        />
        <KpiCard
          index={1}
          icon={Activity}
          tone="purple"
          label={tr(lang, 'MAR Trung bình (Khẩu hình)', 'Mean MAR (Mouth)')}
          value={avgMar}
          meta={student ? `${tr(lang, 'Ngưỡng quen:', 'Baseline:')} ${student.habitBaseline.usualMar}` : tr(lang, 'Đo độ mở miệng/ngáp', 'Yawn & mouth ratio')}
        />
        <KpiCard
          index={2}
          icon={Clock}
          tone="warning"
          label="PERCLOS"
          value={avgPerclos}
          meta={tr(lang, 'Tỷ lệ nhắm mắt mệt mỏi', 'Eye-closure fatigue rate')}
        />
        <KpiCard
          index={3}
          icon={TrendingUp}
          tone="primary"
          label={tr(lang, 'Ngưỡng Gaze & Đầu', 'Gaze & Head Pose Thr')}
          value={student ? `${student.habitBaseline.thrLookYaw}°/${student.habitBaseline.thrLookPitch}°` : '35° / 35°'}
          meta={student ? `Gaze H/V: ${student.habitBaseline.thrGazeH}/${student.habitBaseline.thrGazeV}` : tr(lang, 'Yaw/Pitch tiêu chuẩn', 'Standard Yaw/Pitch')}
        />
      </div>

      {/* PHẦN 4: Đồ thị SEI tương tác, báo cáo đánh giá & khung Chatbox AI */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <GlassCard interactive={false} className="lg:col-span-2 rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                {chartMode === 'compare'
                  ? tr(lang, 'So sánh đường tập trung từng người (1-1)', 'Per-Person Focus Comparison')
                  : `${student ? student.name : tr(lang, 'Toàn bộ người được đo', 'All Measured Profiles')} · ${tr(lang, 'Biểu đồ tập trung theo thời gian', 'Focus Over Time')}`}
              </h2>
              {chartMode !== 'compare' ? (
                activePoint ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 font-mono tabular-nums">
                    {activePoint.sub} · {activePoint.label} · SEI {activePoint.val}/100 · {activePoint.alerts}{' '}
                    {tr(lang, 'lần báo mốc 5', '5x alerts')}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {tr(lang, 'Chạm hoặc di chuột lên điểm dữ liệu để xem chi tiết.', 'Hover or tap any point to inspect details.')}
                  </p>
                )
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(lang, 'Mỗi đường màu đại diện cho số liệu độc lập của một người.', 'Each color line shows one person’s independent metric stream.')}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl glass-subtle">
              <GlassButton
                variant={chartMode === 'timeline' ? 'primary' : 'subtle'}
                onClick={() => {
                  setChartMode('timeline');
                  setHoverIdx(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] whitespace-nowrap"
              >
                {tr(lang, 'Đồ thị đường', 'Line Chart')}
              </GlassButton>
              <GlassButton
                variant={chartMode === 'bar' ? 'primary' : 'subtle'}
                onClick={() => {
                  setChartMode('bar');
                  setHoverIdx(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] whitespace-nowrap"
              >
                {tr(lang, 'Biểu đồ cột', 'Bar Chart')}
              </GlassButton>
              <GlassButton
                variant={chartMode === 'minute' ? 'primary' : 'subtle'}
                onClick={() => {
                  setChartMode('minute');
                  setHoverIdx(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] whitespace-nowrap"
              >
                {tr(lang, 'Phiên gần nhất', 'Latest Session')}
              </GlassButton>
              <GlassButton
                variant={chartMode === 'compare' ? 'primary' : 'subtle'}
                onClick={() => {
                  setChartMode('compare');
                  setHoverIdx(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] whitespace-nowrap"
              >
                {tr(lang, 'So sánh từng người', 'Compare People')}
              </GlassButton>
            </div>
          </div>

          {chartMode === 'compare' ? (
            compareSeries.length > 0 ? (
              <div className="glass-subtle rounded-2xl p-4 sm:p-5 space-y-3 select-none">
                <div className="flex flex-wrap gap-3 text-xs">
                  {compareSeries.map((entry) => (
                    <div key={entry.student.id} className="inline-flex items-center gap-1.5 font-semibold">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: entry.color }}
                      />
                      <span>
                        {entry.student.name} ({entry.vals[entry.vals.length - 1]}/100)
                      </span>
                    </div>
                  ))}
                </div>
                <svg viewBox="0 0 540 205" className="w-full h-56 overflow-visible">
                  {[25, 50, 75, 100].map((v) => {
                    const y = 180 - (v / 100) * 160;
                    return (
                      <g key={v}>
                        <line x1="24" y1={y} x2="520" y2={y} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="4 4" />
                        <text x="0" y={y + 4} fontSize="10" fill="currentColor" opacity="0.5" className="font-mono">
                          {v}
                        </text>
                      </g>
                    );
                  })}
                  {compareSeries.map((entry) => {
                    const ptsStr = entry.vals
                      .map((v, i) => {
                        const x =
                          entry.vals.length === 1
                            ? 272
                            : 30 + (i / Math.max(1, entry.vals.length - 1)) * 480;
                        const y = 180 - (v / 100) * 160;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ');
                    return (
                      <g key={entry.student.id}>
                        {entry.vals.length >= 2 && (
                          <polyline
                            fill="none"
                            stroke={entry.color}
                            strokeWidth="2.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            points={ptsStr}
                          />
                        )}
                        {entry.vals.map((v, i) => {
                          const x =
                            entry.vals.length === 1
                              ? 272
                              : 30 + (i / Math.max(1, entry.vals.length - 1)) * 480;
                          const y = 180 - (v / 100) * 160;
                          return (
                            <circle
                              key={i}
                              cx={x}
                              cy={y}
                              r="4"
                              fill={entry.color}
                              stroke="#ffffff"
                              strokeWidth="1.5"
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <div className="h-52 flex flex-col items-center justify-center text-center text-sm text-slate-500 space-y-2">
                <Clock className="w-8 h-8 text-blue-400" />
                <p>
                  {tr(
                    lang,
                    'Chưa có dữ liệu so sánh giữa các người. Hãy mở Camera hoặc Mô phỏng để đo.',
                    'No per-person comparison data yet. Start Camera or Simulation to measure.'
                  )}
                </p>
              </div>
            )
          ) : chartMode === 'bar' && points.length > 0 ? (
            <div className="glass-subtle rounded-2xl p-4 sm:p-5 select-none space-y-2.5">
              <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-[#10B981] inline-block" />
                  {tr(lang, 'Tập trung tốt (>=75)', 'High Focus (>=75)')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-[#F59E0B] inline-block" />
                  {tr(lang, 'Trung bình (58–74)', 'Moderate (58–74)')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-[#EF4444] inline-block" />
                  {tr(lang, 'Giảm chú ý (<58) & Cảnh báo', 'Low Focus (<58) & Alerts')}
                </span>
                {student && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 h-0.5 border-t-2 border-dashed border-[#3B82F6] inline-block" />
                    {tr(lang, `Mốc cá nhân (${student.habitBaseline.meanSei})`, `Baseline (${student.habitBaseline.meanSei})`)}
                  </span>
                )}
              </div>

              <svg viewBox="0 0 540 218" className="w-full h-56 overflow-visible">
                {[25, 50, 75, 100].map((v) => {
                  const y = 180 - (v / 100) * 160;
                  return (
                    <g key={v}>
                      <line x1="24" y1={y} x2="520" y2={y} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="4 4" />
                      <text x="0" y={y + 4} fontSize="10" fill="currentColor" opacity="0.5" className="font-mono">
                        {v}
                      </text>
                    </g>
                  );
                })}

                {student && (
                  <line
                    x1="24"
                    y1={180 - (student.habitBaseline.meanSei / 100) * 160}
                    x2="520"
                    y2={180 - (student.habitBaseline.meanSei / 100) * 160}
                    stroke="#3B82F6"
                    strokeWidth="1.5"
                    strokeDasharray="5 4"
                    strokeOpacity="0.7"
                  />
                )}

                {(() => {
                  const slotW = 486 / Math.max(1, points.length);
                  const seiBarW = Math.max(10, Math.min(34, Math.round(slotW * 0.52)));
                  const alertBarW = Math.max(5, Math.min(12, Math.round(slotW * 0.2)));

                  return points.map((pt, i) => {
                    const cx = 28 + (i + 0.5) * slotW;
                    const seiVal = Math.max(0, Math.min(100, pt.val));
                    const seiH = Math.max(4, (seiVal / 100) * 160);
                    const seiY = 180 - seiH;
                    const isActive = hoverIdx === i || (hoverIdx === null && i === points.length - 1);
                    const barColor =
                      seiVal >= 75 ? '#10B981' : seiVal >= 58 ? '#F59E0B' : '#EF4444';
                    const hasAlerts = pt.alerts > 0;
                    const alertH = hasAlerts
                      ? Math.max(12, Math.round((pt.alerts / maxPointAlerts) * 104))
                      : 0;

                    return (
                      <g
                        key={`col-${pt.label}-${i}`}
                        className="cursor-pointer"
                        onPointerEnter={() => setHoverIdx(i)}
                        onPointerDown={() => setHoverIdx(i)}
                        onClick={() => setHoverIdx(i)}
                      >
                        <rect x={cx - slotW / 2} y="14" width={slotW} height="172" fill="transparent" />
                        {isActive && (
                          <rect
                            x={cx - seiBarW / 2 - 4}
                            y="16"
                            width={seiBarW + (hasAlerts ? alertBarW + 10 : 8)}
                            height="164"
                            rx="6"
                            fill="rgba(59, 130, 246, 0.1)"
                          />
                        )}
                        <rect
                          x={hasAlerts ? cx - seiBarW / 2 - alertBarW / 2 - 1 : cx - seiBarW / 2}
                          y={seiY}
                          width={seiBarW}
                          height={seiH}
                          rx="4"
                          fill={barColor}
                          fillOpacity={isActive ? 1 : 0.85}
                          stroke={isActive ? '#3B82F6' : 'none'}
                          strokeWidth={isActive ? 1.2 : 0}
                        />
                        {hasAlerts && (
                          <g>
                            <rect
                              x={cx + seiBarW / 2 - alertBarW / 2 + 2}
                              y={180 - alertH}
                              width={alertBarW}
                              height={alertH}
                              rx="3"
                              fill="#EF4444"
                            />
                            <text
                              x={cx + seiBarW / 2 + 2}
                              y={180 - alertH - 4}
                              textAnchor="middle"
                              fontSize="8.5"
                              fill="#EF4444"
                              className="font-mono font-bold"
                            >
                              {pt.alerts}x
                            </text>
                          </g>
                        )}
                        {(points.length <= 12 || isActive || i === 0 || i === points.length - 1) && (
                          <text
                            x={hasAlerts ? cx - alertBarW / 2 - 1 : cx}
                            y={Math.max(12, seiY - 5)}
                            textAnchor="middle"
                            fontSize="10"
                            fill="currentColor"
                            className="font-mono font-bold"
                          >
                            {seiVal}
                          </text>
                        )}
                        {(points.length <= 7 || i % Math.ceil(points.length / 5) === 0 || isActive) && (
                          <text x={cx} y="202" textAnchor="middle" fontSize="9.5" fill="currentColor" opacity="0.68">
                            {pt.label}
                          </text>
                        )}
                      </g>
                    );
                  });
                })()}
              </svg>
            </div>
          ) : points.length > 0 ? (
            <div className="glass-subtle rounded-2xl p-4 sm:p-5 select-none space-y-2.5">
              <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-0.5 bg-[#3B82F6] rounded-full inline-block" />
                  {tr(lang, 'Đường SEI (0–100)', 'SEI Line (0–100)')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-rose-500/40 border border-rose-500/70 inline-block" />
                  {tr(lang, 'Cột cảnh báo mất tập trung', 'Alert Columns')}
                </span>
                {student && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-blue-500/15 border border-blue-500/30 inline-block" />
                    {tr(lang, 'Vùng ổn định cá nhân', 'Personal Baseline Band')}
                  </span>
                )}
              </div>
              <svg viewBox="0 0 540 212" className="w-full h-56 overflow-visible">
                <defs>
                  <linearGradient id="focusAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.34" />
                    <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {student && (
                  <rect
                    x="24"
                    y={180 - (student.habitBaseline.ciHigh / 100) * 160}
                    width="496"
                    height={Math.max(4, ((student.habitBaseline.ciHigh - student.habitBaseline.ciLow) / 100) * 160)}
                    fill="rgba(59, 130, 246, 0.12)"
                    rx="6"
                  />
                )}

                {[25, 50, 75, 100].map((v) => {
                  const y = 180 - (v / 100) * 160;
                  return (
                    <g key={v}>
                      <line x1="24" y1={y} x2="520" y2={y} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="4 4" />
                      <text x="0" y={y + 4} fontSize="10" fill="currentColor" opacity="0.5" className="font-mono">
                        {v}
                      </text>
                    </g>
                  );
                })}

                {points.map((pt, i) => {
                  if (!pt.alerts || pt.alerts <= 0) return null;
                  const x = points.length === 1 ? 272 : 30 + (i / Math.max(1, points.length - 1)) * 482;
                  const barW = Math.max(10, Math.min(24, Math.round(340 / Math.max(4, points.length))));
                  const barH = Math.max(14, Math.round((pt.alerts / maxPointAlerts) * 92));
                  return (
                    <g key={`alert-col-${i}`}>
                      <rect
                        x={x - barW / 2}
                        y={180 - barH}
                        width={barW}
                        height={barH}
                        rx="4"
                        fill="rgba(239, 68, 68, 0.26)"
                        stroke="rgba(239, 68, 68, 0.72)"
                        strokeWidth="1.2"
                      />
                      <text
                        x={x}
                        y={180 - barH - 4}
                        textAnchor="middle"
                        fontSize="9"
                        fill="#EF4444"
                        className="font-mono font-bold"
                      >
                        {pt.alerts}x
                      </text>
                    </g>
                  );
                })}

                {points.length >= 2 && (
                  <polygon
                    fill="url(#focusAreaGrad)"
                    points={[
                      '30,180',
                      ...points.map((pt, i) => {
                        const x = 30 + (i / Math.max(1, points.length - 1)) * 482;
                        const y = 180 - (pt.val / 100) * 160;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      }),
                      '512,180',
                    ].join(' ')}
                  />
                )}

                {points.length >= 2 && (
                  <polyline
                    fill="none"
                    stroke="#3B82F6"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={points
                      .map((pt, i) => {
                        const x = 30 + (i / Math.max(1, points.length - 1)) * 482;
                        const y = 180 - (pt.val / 100) * 160;
                        return `${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ')}
                  />
                )}

                {points.map((pt, i) => {
                  const x = points.length === 1 ? 272 : 30 + (i / Math.max(1, points.length - 1)) * 482;
                  const y = 180 - (pt.val / 100) * 160;
                  const isActive = hoverIdx === i || (hoverIdx === null && i === points.length - 1);
                  return (
                    <g
                      key={`${pt.label}-${i}`}
                      className="cursor-pointer"
                      onPointerEnter={() => setHoverIdx(i)}
                      onPointerDown={() => setHoverIdx(i)}
                      onClick={() => setHoverIdx(i)}
                    >
                      {isActive && (
                        <line x1={x} y1="20" x2={x} y2="180" stroke="#22D3EE" strokeOpacity="0.45" strokeDasharray="3 3" />
                      )}
                      <circle cx={x} cy={y} r="18" fill="transparent" />
                      <circle
                        cx={x}
                        cy={y}
                        r={isActive ? 7 : 5}
                        fill={pt.alerts > 0 ? '#EF4444' : '#3B82F6'}
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                      {(points.length <= 10 || isActive || i === 0 || i === points.length - 1) && (
                        <text x={x} y={y - 11} textAnchor="middle" fontSize="11" fill="currentColor" className="font-mono font-semibold">
                          {pt.val}
                        </text>
                      )}
                      {(points.length <= 6 || i % Math.ceil(points.length / 5) === 0 || isActive) && (
                        <text x={x} y="202" textAnchor="middle" fontSize="9.5" fill="currentColor" opacity="0.65">
                          {pt.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          ) : (
            <div className="h-52 flex flex-col items-center justify-center text-center text-sm text-slate-500 space-y-2">
              <Clock className="w-8 h-8 text-blue-400" />
              <p>
                {tr(
                  lang,
                  'Chưa có dữ liệu biểu đồ phù hợp bộ lọc. Hãy mở Camera hoặc Mô phỏng và bấm "Lưu mốc ngay".',
                  'No chart data for this filter yet. Start Camera or Simulation and click Save Snapshot.'
                )}
              </p>
            </div>
          )}

          {/* Mục 4.1: Thẻ so sánh nhanh phiên gần nhất với phiên liền trước */}
          {latestSession && (
            <div className="glass-subtle rounded-2xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                <span>{tr(lang, 'So sánh phiên gần nhất với phiên trước đó', 'Latest vs Previous Session Comparison')}</span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {latestSession.studentName}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="glass-panel rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">SEI</div>
                  <div className="mt-1 font-mono font-bold text-sm">
                    {latestSession.avgSei}
                    {previousSession && (
                      <span className={`ml-1.5 text-[11px] ${latestSession.avgSei >= previousSession.avgSei ? 'text-emerald-500' : 'text-rose-500'}`}>
                        ({latestSession.avgSei - previousSession.avgSei >= 0 ? '+' : ''}{latestSession.avgSei - previousSession.avgSei})
                      </span>
                    )}
                  </div>
                </div>
                <div className="glass-panel rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">EAR</div>
                  <div className="mt-1 font-mono font-bold text-sm">{latestSession.avgEar}</div>
                </div>
                <div className="glass-panel rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">MAR</div>
                  <div className="mt-1 font-mono font-bold text-sm">{latestSession.avgMar}</div>
                </div>
                <div className="glass-panel rounded-xl p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">PERCLOS</div>
                  <div className="mt-1 font-mono font-bold text-sm">{(latestSession.perclos * 100).toFixed(1)}%</div>
                </div>
              </div>
            </div>
          )}

          {/* Mục 4.2: Thẻ báo cáo đánh giá tự động đã đồng bộ Storage */}
          {matchingAnalysis && (
            <div className="glass-subtle rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                  <Database className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  <span>
                    {tr(lang, 'Báo cáo đánh giá tự động đã lưu Storage', 'Auto-Evaluated Storage Report')} ({matchingAnalysis.studentName})
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-cyan-400 font-mono tabular-nums">
                  {matchingAnalysis.trendDirection === 'improving' ? (
                    <TrendingUp className="w-4 h-4 text-emerald-500" />
                  ) : matchingAnalysis.trendDirection === 'declining' ? (
                    <TrendingDown className="w-4 h-4 text-rose-500" />
                  ) : (
                    <Activity className="w-4 h-4" />
                  )}
                  {matchingAnalysis.trendDirection.toUpperCase()} · SEI {matchingAnalysis.focusScoreAvg}/100
                </span>
              </div>

              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {matchingAnalysis.summary}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="glass-panel rounded-xl p-3.5 space-y-1">
                  <div className="font-semibold text-slate-500 dark:text-slate-400">
                    {tr(lang, 'Khung giờ / Ngữ cảnh tập trung nhất', 'Peak Focus Window')}
                  </div>
                  <p className="text-sm font-medium">{matchingAnalysis.peakWindow}</p>
                </div>
                <div className="glass-panel rounded-xl p-3.5 space-y-1">
                  <div className="font-semibold text-slate-500 dark:text-slate-400">
                    {tr(lang, 'Quy luật cảnh báo 5 lần mất tập trung', '5-Episode Distraction Pattern')}
                  </div>
                  <p className="text-sm font-medium">{matchingAnalysis.distractionPattern}</p>
                </div>
              </div>

              {matchingAnalysis.recommendations.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {tr(lang, 'Khuyến nghị cải thiện thói quen', 'Actionable Recommendations')}
                  </div>
                  <ul className="space-y-1.5 text-xs sm:text-sm list-disc pl-5">
                    {matchingAnalysis.recommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Mục 4.3: Khung Chatbox AI điều khiển, hỏi đáp Storage & nhận diện vật thể từ ảnh */}
          <div className="glass-subtle rounded-2xl p-5 space-y-4 border border-blue-500/20 dark:border-cyan-400/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
                <Bot className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                <span>{tr(lang, 'Chatbox điều khiển & Hỏi đáp dữ liệu Storage', 'Background Focus Bot Console')}</span>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {tr(lang, 'Tự chạy ngầm định kỳ · Xử lý trực tiếp', 'Autonomous local background engine')}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <GlassButton
                variant="emerald"
                disabled={recognizingImage}
                onClick={() => objectImageInputRef.current?.click()}
                className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>
                  {recognizingImage
                    ? tr(lang, 'Đang phân tích ảnh...', 'Analyzing photo...')
                    : tr(lang, 'Nhận diện đồ vật (Ảnh)', 'Identify Objects (Image)')}
                </span>
              </GlassButton>
              <input
                ref={objectImageInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleRecognizeObjectFile(file);
                }}
                className="hidden"
              />
              {[
                {
                  label: tr(lang, 'Vẽ sơ đồ đường SEI', 'Plot Line SEI Chart'),
                  cmd: student ? `Vẽ sơ đồ đồ thị tập trung của ${student.name}` : 'Vẽ sơ đồ đồ thị tập trung toàn bộ',
                },
                {
                  label: tr(lang, 'Vẽ biểu đồ cột SEI', 'Plot Column SEI Chart'),
                  cmd: student ? `Vẽ biểu đồ cột tập trung của ${student.name}` : 'Vẽ biểu đồ cột tập trung toàn bộ',
                },
                {
                  label: tr(lang, 'Đánh giá & ghi Storage', 'Evaluate & Write Storage'),
                  cmd: student
                    ? `Đánh giá ${student.name} và ghi mô tả vào Storage`
                    : 'Đánh giá toàn bộ học sinh và ghi mô tả vào Storage',
                },
                {
                  label: tr(lang, 'Thống kê vật thể YOLO', 'YOLO Object Summary'),
                  cmd: 'Thống kê vật thể YOLO trong Storage',
                },
              ].map((quick) => (
                <GlassButton
                  key={quick.label}
                  onClick={() => void handleSendChat(quick.cmd)}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  {quick.label}
                </GlassButton>
              ))}
            </div>

            <div className="space-y-3 max-h-[28rem] overflow-y-auto pr-1">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-2xl p-3.5 text-xs sm:text-sm space-y-2.5 ${
                    msg.role === 'user'
                      ? 'bg-[#3B82F6] text-white ml-8 sm:ml-16'
                      : 'glass-panel mr-4 sm:mr-10'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-85">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold">
                        {msg.role === 'user'
                          ? tr(lang, 'Bạn', 'You')
                          : tr(lang, 'Trợ lý ảo thông minh', 'Smart Assistant')}
                      </span>
                      {msg.evaluatedBy === 'gemini_prompt' && (
                        <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 font-semibold text-[10px]">
                          AI Prompt
                        </span>
                      )}
                      {msg.primaryGroup && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md border font-semibold text-[10px] ${
                            msg.primaryGroup === 'distractor'
                              ? 'bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300'
                              : msg.primaryGroup === 'decor'
                                ? 'bg-sky-500/15 border-sky-500/35 text-sky-700 dark:text-sky-300'
                                : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {getPrimaryGroupLabelVi(msg.primaryGroup, lang)}
                        </span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums opacity-75">
                      {new Date(msg.timestamp).toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>

                  {msg.imagePreviewUrl && msg.role === 'user' && (
                    <div className="rounded-xl overflow-hidden max-w-[220px] border border-white/25">
                      <img src={msg.imagePreviewUrl} alt="Uploaded" className="w-full h-auto block object-cover" />
                    </div>
                  )}

                  {msg.imagePreviewUrl && msg.role === 'bot' && (
                    <div className="space-y-2">
                      <div className="relative inline-block max-w-sm w-full rounded-xl overflow-hidden border border-slate-300/60 dark:border-slate-700/70 bg-slate-950/10">
                        <img
                          src={msg.imagePreviewUrl}
                          alt="Object detection result"
                          className="w-full h-auto block"
                        />
                        {(msg.detectedItems || []).map((item, idx) => {
                          if (!item.bbox) return null;
                          const isUnknownDev =
                            !item.isDistractor &&
                            (item.category === 'unknown electronic device' ||
                              item.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE' ||
                              item.classificationStatus === 'INSUFFICIENT_EVIDENCE');
                          const isNeutralSafe =
                            !item.isDistractor &&
                            !isUnknownDev &&
                            (item.objectRole === 'decor' ||
                              item.objectRole === 'household' ||
                              item.usageStatus === 'unused_background');
                          return (
                            <div
                              key={`${item.category}-${idx}`}
                              className={`absolute border-2 rounded-md pointer-events-none ${
                                !item.isDistractor
                                  ? isUnknownDev
                                    ? 'border-indigo-400 bg-indigo-500/10'
                                    : isNeutralSafe
                                      ? 'border-sky-400 bg-sky-500/10'
                                      : 'border-emerald-400 bg-emerald-500/10'
                                  : item.category === 'cell phone'
                                    ? 'border-rose-500 bg-rose-500/10'
                                    : 'border-amber-400 bg-amber-500/10'
                              }`}
                              style={{
                                left: `${item.bbox.x * 100}%`,
                                top: `${item.bbox.y * 100}%`,
                                width: `${item.bbox.width * 100}%`,
                                height: `${item.bbox.height * 100}%`,
                              }}
                            >
                              <span
                                className={`inline-block px-1.5 py-0.5 text-[10px] font-bold text-white rounded-br-md whitespace-nowrap ${
                                  !item.isDistractor
                                    ? isUnknownDev
                                      ? 'bg-indigo-600/95'
                                      : isNeutralSafe
                                        ? 'bg-sky-600/95'
                                        : 'bg-emerald-600/95'
                                    : item.category === 'cell phone'
                                      ? 'bg-rose-600/95'
                                      : 'bg-amber-600/95'
                                }`}
                              >
                                {!item.isDistractor ? (isUnknownDev ? '🔍 ' : isNeutralSafe ? '🏠 ' : '✓ ') : '⚠ '}
                                {item.labelVi} {Math.round(item.confidence * 100)}%
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {msg.detectedItems && msg.detectedItems.length > 0 && (
                        <div className="divide-y divide-slate-200/60 dark:divide-slate-700/50 rounded-xl glass-subtle px-3 py-1">
                          {msg.detectedItems.map((item, idx) => {
                            const isUnknownDev =
                              !item.isDistractor &&
                              (item.category === 'unknown electronic device' ||
                                item.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE' ||
                                item.classificationStatus === 'INSUFFICIENT_EVIDENCE');
                            const isNeutralSafe =
                              !item.isDistractor &&
                              !isUnknownDev &&
                              (item.objectRole === 'decor' ||
                                item.objectRole === 'household' ||
                                item.usageStatus === 'unused_background');
                            return (
                              <div
                                key={`tag-${item.category}-${idx}`}
                                className="py-1.5 space-y-0.5 text-[11px] font-mono tabular-nums"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className={
                                        !item.isDistractor
                                          ? isUnknownDev
                                            ? 'text-indigo-600 dark:text-indigo-400 font-bold'
                                            : isNeutralSafe
                                              ? 'text-sky-600 dark:text-sky-400 font-bold'
                                              : 'text-emerald-600 dark:text-emerald-400 font-bold'
                                          : item.category === 'cell phone'
                                            ? 'text-rose-600 dark:text-rose-400 font-bold'
                                            : 'text-amber-600 dark:text-amber-400 font-bold'
                                      }
                                    >
                                      {!item.isDistractor ? (isUnknownDev ? '🔍' : isNeutralSafe ? '🏠' : '✓') : '⚠'}
                                    </span>
                                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                      {item.labelVi}
                                    </span>
                                    <span className="text-slate-400" aria-hidden="true">·</span>
                                    <span className="text-slate-500 dark:text-slate-400">
                                      {Math.round(item.confidence * 100)}%
                                    </span>
                                    {item.classificationStatus && (
                                      <span className="px-1 py-0.2 rounded bg-slate-500/15 text-[9.5px] text-slate-600 dark:text-slate-300">
                                        {item.classificationStatus}
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={`shrink-0 font-semibold ${
                                      !item.isDistractor
                                        ? isUnknownDev
                                          ? 'text-indigo-600 dark:text-indigo-400'
                                          : isNeutralSafe
                                            ? 'text-sky-600 dark:text-sky-400'
                                            : 'text-emerald-600 dark:text-emerald-400'
                                        : item.category === 'cell phone'
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-amber-600 dark:text-amber-400'
                                    }`}
                                  >
                                    {!item.isDistractor
                                      ? isUnknownDev
                                        ? tr(lang, 'Chưa đủ chứng cứ · An toàn', 'Uncertain · No Alert')
                                        : item.objectRole === 'decor'
                                          ? tr(lang, 'Đồ trang trí · An toàn', 'Decor · Safe')
                                          : item.objectRole === 'household'
                                            ? tr(lang, 'Đồ gia dụng · An toàn', 'Household · Safe')
                                            : item.usageStatus === 'unused_background'
                                              ? tr(lang, 'Vật nền · Chưa dùng', 'Idle Background')
                                              : tr(lang, 'Học tập · Tập trung', 'Study · Focused')
                                      : tr(lang, 'Gây mất tập trung', 'Distractor')}
                                  </span>
                                </div>
                                {item.usageVerdictVi && (
                                  <div className="text-[10.5px] font-sans text-slate-500 dark:text-slate-400 pl-4">
                                    {item.usageVerdictVi}
                                  </div>
                                )}
                                {item.visualEvidence && item.visualEvidence.length > 0 && (
                                  <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 pl-4">
                                    {tr(lang, 'Chứng cứ thị giác:', 'Visual evidence:')} {item.visualEvidence.join(' · ')}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {msg.savedToStorage && (
                    <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <Database className="w-3.5 h-3.5" />
                      <span>{tr(lang, 'Đã ghi mô tả & báo cáo vào Cloud Storage', 'Synced evaluation & description to Storage')}</span>
                    </div>
                  )}
                  {msg.chartPoints && msg.chartPoints.length > 0 && (
                    <div className="glass-subtle rounded-xl p-3 mt-1">
                      {msg.chartTitle && (
                        <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          {msg.chartTitle}
                        </div>
                      )}
                      <MiniSeiAlertSvg points={msg.chartPoints} chartMode={msg.chartMode} />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
              className="flex gap-2"
            >
              <GlassButton
                disabled={recognizingImage}
                onClick={() => objectImageInputRef.current?.click()}
                title={tr(lang, 'Tải ảnh từ máy tính để nhận diện đồ vật', 'Upload photo to identify objects')}
                aria-label={tr(lang, 'Tải ảnh nhận diện đồ vật', 'Upload object image')}
                className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl text-xs font-semibold shrink-0"
              >
                <ImagePlus className="w-4 h-4 text-emerald-500" />
              </GlassButton>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onPaste={(e) => {
                  const file = Array.from(e.clipboardData?.files || []).find((f) =>
                    f.type.startsWith('image/')
                  );
                  if (file) {
                    e.preventDefault();
                    void handleRecognizeObjectFile(file);
                  }
                }}
                placeholder={tr(
                  lang,
                  'Hỏi đồ thị, ghi Storage hoặc dán/tải ảnh để nhận diện từng đồ vật...',
                  'Ask for charts, sync Storage, or upload/paste an image to identify objects...'
                )}
                className="glass-input flex-1 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm min-h-[44px]"
              />
              <GlassButton
                type="submit"
                variant="primary"
                disabled={!chatInput.trim() || analyzing}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold shrink-0 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{tr(lang, 'Gửi', 'Send')}</span>
              </GlassButton>
            </form>
          </div>
        </GlassCard>

        {/* PHẦN 5: Cột phải — Thống kê cảnh báo 5-lần & bảng theo dõi Tic tham khảo */}
        <div className="space-y-5">
          <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Bell className="w-4 h-4 text-rose-500" />
              <span>{tr(lang, 'Thống kê thông báo 5-lần', '5-Episode Alert Summary')}</span>
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="glass-subtle rounded-2xl p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr(lang, 'Tổng lần báo 5x', 'Total 5x Alerts')}
                </div>
                <div className="mt-1 text-2xl font-bold font-mono tabular-nums">{targetAlerts.length}</div>
              </div>
              <div className="glass-subtle rounded-2xl p-3.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr(lang, 'Tổng phiên đo', 'Total Sessions')}
                </div>
                <div className="mt-1 text-2xl font-bold font-mono tabular-nums">{targetSessions.length}</div>
              </div>
            </div>
            {targetAlerts.length > 0 ? (
              <div className="divide-y divide-slate-200/70 dark:divide-white/10 text-xs max-h-56 overflow-y-auto">
                {targetAlerts.slice(0, 8).map((a) => (
                  <div key={a.id} className="py-2.5 space-y-0.5">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{a.studentName} · #{a.episodeMilestone}</span>
                      <span className="font-mono text-slate-500">SEI {a.sei}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{a.message}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(lang, 'Chưa có thông báo mốc 5 lần nào.', 'No 5-episode alerts logged yet.')}
              </p>
            )}
          </GlassCard>

          <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base sm:text-lg font-bold">
              {tr(lang, 'Theo dõi dấu hiệu Tic (tham khảo)', 'Tic Sign Monitoring (Reference)')}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="glass-subtle rounded-2xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tr(lang, 'Ngày quan sát', 'Days observed')}</div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums">{ticDaysObserved}</div>
              </div>
              <div className="glass-subtle rounded-2xl p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tr(lang, 'Ngày có mẫu lặp', 'Pattern days')}</div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums">{ticPatternDays}</div>
              </div>
            </div>
            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200/70 dark:border-white/10 pt-3">
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                {tr(lang, '9 biểu hiện khuôn mặt quan sát (cửa sổ 4–5 phút)', '9 Observed Facial Expressions (4–5 min window)')}
              </div>
              <p className="text-[11px] leading-relaxed">
                {tr(
                  lang,
                  'Chớp/nháy mắt lặp lại · Nheo/nhắm chặt mắt · Đảo mắt · Nhăn mũi · Nhăn mặt · Mím/chu/kéo môi · Há miệng/cử động hàm · Phồng má/co cơ má · Thè/cử động lưỡi.',
                  'Rapid blinking · Eye squeezing · Eye rolling · Nose scrunch · Facial grimace · Lip press/pucker/pull · Jaw movement · Cheek puff/twitch · Tongue movement.'
                )}
              </p>
              <div className="font-semibold text-slate-800 dark:text-slate-100 pt-1">
                {tr(lang, 'Mốc thời gian tham khảo (DSM-5)', 'DSM-5 Reference Milestones')}
              </div>
              <p>· {tr(lang, '< 4 tuần: Co giật cơ sinh lý tạm thời (thiếu ngủ, mỏi mắt).', '< 4 weeks: Temporary physiological muscle twitching.')}</p>
              <p>· {tr(lang, '4 tuần – 1 năm: Khoảng theo dõi rối loạn tíc nhất thời.', '4 weeks – 1 year: Provisional tic disorder monitoring window.')}</p>
              <p>· {tr(lang, '> 1 năm: Chỉ chuyên khoa Thần kinh / Tâm thần nhi kết luận.', '> 1 year: Specialist neurology/psychiatry evaluation required.')}</p>
            </div>
            <div className="text-[11px] p-3 rounded-xl border border-yellow-400/60 bg-yellow-400/15 text-yellow-950 dark:text-yellow-100 leading-relaxed">
              {tr(
                lang,
                'Khi xuất hiện lặp lại trong 4–5 phút, hệ thống phát thông báo màu vàng ("có dấu hiệu bệnh tic"). Đây KHÔNG phải chẩn đoán y khoa; mọi kết luận thuộc về bác sĩ chuyên khoa.',
                'When repeated signs occur within a 4–5 min window, a yellow notice is shown. This is NOT a medical diagnosis; clinical conclusion belongs to a specialist.'
              )}
            </div>
          </GlassCard>
        </div>
      </div>

      {/* Mục 5.1: Phòng kiểm thử & Ma trận nhầm lẫn Điện thoại vs Máy tính cầm tay */}
      <GlassCard interactive={false} className="rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Eye className="w-4 h-4 text-indigo-500" />
              <span>
                {tr(
                  lang,
                  'Kiểm thử & Ma trận nhầm lẫn (Điện thoại vs Máy tính cầm tay)',
                  'Fine-Grained Confusion Matrix Lab (Smartphone vs Handheld Calculator)'
                )}
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {tr(
                lang,
                'Tải lên ảnh kiểm thử kèm nhãn thực tế để đo Precision, Recall, F1-score, tỷ lệ nhầm Điện thoại ↔ Máy tính và độ trễ thật.',
                'Upload labeled test photos to measure real Precision, Recall, F1-score, Phone ↔ Calculator confusion rate, and inference latency.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={evalDefaultTruth}
              onChange={(e) => setEvalDefaultTruth(e.target.value as EvalGroundTruth)}
              className="glass-input rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px]"
            >
              <option value="SCIENTIFIC_CALCULATOR">
                {tr(lang, 'Nhãn mặc định: Máy tính cầm tay', 'Default GT: Handheld Calculator')}
              </option>
              <option value="BASIC_CALCULATOR">
                {tr(lang, 'Nhãn mặc định: Máy tính cơ bản', 'Default GT: Basic Calculator')}
              </option>
              <option value="SMARTPHONE_FRONT">
                {tr(lang, 'Nhãn mặc định: Điện thoại (Mặt trước)', 'Default GT: Smartphone (Front)')}
              </option>
              <option value="SMARTPHONE_REAR">
                {tr(lang, 'Nhãn mặc định: Điện thoại (Mặt sau)', 'Default GT: Smartphone (Rear)')}
              </option>
              <option value="OTHER_OR_UNKNOWN">
                {tr(lang, 'Nhãn mặc định: Thiết bị chưa rõ / Khác', 'Default GT: Unknown / Other')}
              </option>
            </select>

            <GlassButton
              onClick={() => evalImagesInputRef.current?.click()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Thêm ảnh kiểm thử', 'Add Test Images')}</span>
            </GlassButton>
            <input
              ref={evalImagesInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                handleAddEvalFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />

            <GlassButton
              variant="primary"
              disabled={evalCases.length === 0 || runningBenchmark}
              onClick={() => void handleRunRealBenchmark()}
              className="min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningBenchmark ? 'animate-spin' : ''}`} />
              <span>
                {runningBenchmark
                  ? tr(lang, 'Đang chạy đánh giá...', 'Running Benchmark...')
                  : tr(lang, 'Chạy đánh giá thật', 'Run Real Evaluation')}
              </span>
            </GlassButton>

            {evalCases.length > 0 && (
              <GlassButton
                onClick={() => {
                  evalCases.forEach((c) => URL.revokeObjectURL(c.previewUrl));
                  setEvalCases([]);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{tr(lang, 'Xóa mẫu', 'Clear')}</span>
              </GlassButton>
            )}
          </div>
        </div>

        {evalCases.length === 0 ? (
          <div className="glass-subtle rounded-2xl p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {tr(
              lang,
              '0 mẫu kiểm thử. Bấm "Thêm ảnh kiểm thử" (chọn được nhiều ảnh cùng lúc: mặt trước/mặt sau điện thoại, máy tính Casio/khoa học, vật bị khuất) rồi bấm "Chạy đánh giá thật".',
              '0 test samples loaded. Click "Add Test Images" (multi-select smartphone front/rear, scientific calculators, occluded devices) then "Run Real Evaluation".'
            )}
          </div>
        ) : (
          <>
            {(() => {
              const completed = evalCases.filter((c) => c.status === 'done' && c.predictedBucket);
              const buckets: EvalBucket[] = ['SMARTPHONE', 'HANDHELD_CALCULATOR', 'UNKNOWN_OR_OTHER'];
              const matrix: Record<EvalBucket, Record<EvalBucket, number>> = {
                SMARTPHONE: { SMARTPHONE: 0, HANDHELD_CALCULATOR: 0, UNKNOWN_OR_OTHER: 0 },
                HANDHELD_CALCULATOR: { SMARTPHONE: 0, HANDHELD_CALCULATOR: 0, UNKNOWN_OR_OTHER: 0 },
                UNKNOWN_OR_OTHER: { SMARTPHONE: 0, HANDHELD_CALCULATOR: 0, UNKNOWN_OR_OTHER: 0 },
              };
              completed.forEach((c) => {
                const gt = toGroundTruthBucket(c.groundTruth);
                const pred = c.predictedBucket!;
                matrix[gt][pred] += 1;
              });

              const calcMetricsFor = (b: EvalBucket) => {
                const tp = matrix[b][b];
                const fp = buckets.reduce((acc, r) => (r !== b ? acc + matrix[r][b] : acc), 0);
                const fn = buckets.reduce((acc, col) => (col !== b ? acc + matrix[b][col] : acc), 0);
                const precision = tp + fp > 0 ? tp / (tp + fp) : null;
                const recall = tp + fn > 0 ? tp / (tp + fn) : null;
                const f1 =
                  precision !== null && recall !== null && precision + recall > 0
                    ? (2 * precision * recall) / (precision + recall)
                    : null;
                return { precision, recall, f1, support: tp + fn };
              };

              const phoneMetrics = calcMetricsFor('SMARTPHONE');
              const calcMetrics = calcMetricsFor('HANDHELD_CALCULATOR');
              const phoneTotal = buckets.reduce((acc, c) => acc + matrix.SMARTPHONE[c], 0);
              const calcTotal = buckets.reduce((acc, c) => acc + matrix.HANDHELD_CALCULATOR[c], 0);
              const phoneAsCalcErr =
                phoneTotal > 0 ? `${((matrix.SMARTPHONE.HANDHELD_CALCULATOR / phoneTotal) * 100).toFixed(1)}%` : '--';
              const calcAsPhoneErr =
                calcTotal > 0 ? `${((matrix.HANDHELD_CALCULATOR.SMARTPHONE / calcTotal) * 100).toFixed(1)}%` : '--';
              const avgLatency =
                completed.length > 0
                  ? `${Math.round(completed.reduce((acc, c) => acc + (c.inferenceMs || 0), 0) / completed.length)} ms`
                  : '--';

              const fmtPct = (v: number | null) => (v === null ? '--' : `${(v * 100).toFixed(1)}%`);

              return (
                <div className="space-y-4">
                  {completed.length > 0 && (
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                      <div className="glass-subtle rounded-2xl p-3">
                        <div className="text-slate-500 dark:text-slate-400">Smartphone P / R / F1</div>
                        <div className="mt-1 font-mono font-bold text-sm">
                          {fmtPct(phoneMetrics.precision)} / {fmtPct(phoneMetrics.recall)} / {fmtPct(phoneMetrics.f1)}
                        </div>
                      </div>
                      <div className="glass-subtle rounded-2xl p-3">
                        <div className="text-slate-500 dark:text-slate-400">Calculator P / R / F1</div>
                        <div className="mt-1 font-mono font-bold text-sm">
                          {fmtPct(calcMetrics.precision)} / {fmtPct(calcMetrics.recall)} / {fmtPct(calcMetrics.f1)}
                        </div>
                      </div>
                      <div className="glass-subtle rounded-2xl p-3">
                        <div className="text-slate-500 dark:text-slate-400">
                          {tr(lang, 'Nhầm ĐT → Máy tính', 'Phone → Calc Error')}
                        </div>
                        <div className="mt-1 font-mono font-bold text-sm text-rose-600 dark:text-rose-400">
                          {phoneAsCalcErr}
                        </div>
                      </div>
                      <div className="glass-subtle rounded-2xl p-3">
                        <div className="text-slate-500 dark:text-slate-400">
                          {tr(lang, 'Nhầm Máy tính → ĐT', 'Calc → Phone Error')}
                        </div>
                        <div className="mt-1 font-mono font-bold text-sm text-amber-600 dark:text-amber-400">
                          {calcAsPhoneErr}
                        </div>
                      </div>
                      <div className="glass-subtle rounded-2xl p-3">
                        <div className="text-slate-500 dark:text-slate-400">
                          {tr(lang, 'Độ trễ TB', 'Avg Latency')}
                        </div>
                        <div className="mt-1 font-mono font-bold text-sm">{avgLatency}</div>
                      </div>
                    </div>
                  )}

                  {completed.length > 0 && (
                    <div className="glass-subtle rounded-2xl p-4 overflow-x-auto">
                      <div className="text-xs font-bold mb-2">
                        {tr(lang, `Ma trận nhầm lẫn (${completed.length} mẫu đã đo thật)`, `Confusion Matrix (${completed.length} measured samples)`)}
                      </div>
                      <table className="w-full text-xs font-mono text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200/70 dark:border-white/10 text-slate-500 dark:text-slate-400">
                            <th className="py-1.5 pr-3">{tr(lang, 'Thực tế \\ Dự đoán', 'Actual \\ Pred')}</th>
                            <th className="py-1.5 px-3">SMARTPHONE</th>
                            <th className="py-1.5 px-3">HANDHELD_CALCULATOR</th>
                            <th className="py-1.5 px-3">UNKNOWN_OR_OTHER</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/50 dark:divide-white/5">
                          {buckets.map((gtRow) => (
                            <tr key={gtRow}>
                              <td className="py-1.5 pr-3 font-bold">{gtRow}</td>
                              {buckets.map((predCol) => (
                                <td
                                  key={predCol}
                                  className={`py-1.5 px-3 ${
                                    gtRow === predCol
                                      ? 'font-bold text-emerald-600 dark:text-emerald-400'
                                      : matrix[gtRow][predCol] > 0
                                        ? 'font-bold text-rose-600 dark:text-rose-400'
                                        : 'opacity-60'
                                  }`}
                                >
                                  {matrix[gtRow][predCol]}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-96 overflow-y-auto pr-1">
                    {evalCases.map((tc) => {
                      const expectedBucket = toGroundTruthBucket(tc.groundTruth);
                      const isMatch = tc.status === 'done' && tc.predictedBucket === expectedBucket;
                      return (
                        <div key={tc.id} className="glass-subtle rounded-2xl p-3 flex gap-3 items-start text-xs">
                          <img
                            src={tc.previewUrl}
                            alt={tc.file.name}
                            className="w-16 h-16 rounded-xl object-cover shrink-0 border border-slate-300/50 dark:border-slate-700/50"
                          />
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold truncate">{tc.file.name}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  URL.revokeObjectURL(tc.previewUrl);
                                  setEvalCases((prev) => prev.filter((item) => item.id !== tc.id));
                                }}
                                className="text-slate-400 hover:text-rose-500"
                                aria-label="Remove sample"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <select
                              value={tc.groundTruth}
                              onChange={(e) => {
                                const nextGt = e.target.value as EvalGroundTruth;
                                setEvalCases((prev) =>
                                  prev.map((item) => (item.id === tc.id ? { ...item, groundTruth: nextGt } : item))
                                );
                              }}
                              className="glass-input w-full rounded-lg px-2 py-1 text-[11px] font-medium"
                            >
                              <option value="SCIENTIFIC_CALCULATOR">{tr(lang, 'Máy tính cầm tay', 'Handheld Calculator')}</option>
                              <option value="BASIC_CALCULATOR">{tr(lang, 'Máy tính cơ bản', 'Basic Calculator')}</option>
                              <option value="SMARTPHONE_FRONT">{tr(lang, 'Điện thoại (Mặt trước)', 'Smartphone (Front)')}</option>
                              <option value="SMARTPHONE_REAR">{tr(lang, 'Điện thoại (Mặt sau)', 'Smartphone (Rear)')}</option>
                              <option value="OTHER_OR_UNKNOWN">{tr(lang, 'Thiết bị chưa rõ / Khác', 'Unknown / Other')}</option>
                            </select>
                            {tc.status === 'done' ? (
                              <div className="space-y-0.5 font-mono text-[10.5px]">
                                <div className={isMatch ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold'}>
                                  {isMatch ? '✓ MATCH' : '✕ MISMATCH'}: {tc.predictedBucket} ({Math.round((tc.confidence || 0) * 100)}% · {tc.inferenceMs}ms)
                                </div>
                                {tc.visualEvidence && tc.visualEvidence.length > 0 && (
                                  <div className="text-slate-500 dark:text-slate-400 truncate">
                                    {tc.visualEvidence.join(', ')}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-400">
                                {tr(lang, 'Chờ chạy đánh giá...', 'Pending evaluation...')}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </>
        )}
      </GlassCard>
    </div>
  );
}
