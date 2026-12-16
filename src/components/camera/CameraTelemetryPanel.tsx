/**
 * TỆP: src/components/camera/CameraTelemetryPanel.tsx
 * VAI TRÒ: Bảng hiển thị thông số sinh trắc học thời gian thực và danh sách vật thể YOLO trong khung hình.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Khai báo Props & lọc danh sách dụng cụ học tập an toàn
 *   - PHẦN 2: Thanh trạng thái cảnh báo trực tiếp & bộ đếm giữ tư thế (ngáp, cúi đầu, quay mặt)
 *   - PHẦN 3: Lưới thông số sinh trắc học (EAR, MAR, Gaze, Yaw/Pitch, PERCLOS)
 *   - PHẦN 4: Danh sách vật thể YOLO theo thời gian thực & thanh tiến trình 2 giây
 */
import { AlertTriangle, Box, Eye } from 'lucide-react';
import type { LiveDetectedObject, LiveFaceMetrics } from '../../types';
import { tr } from '../../lib/i18n';
import {
  DISTRACTOR_OBJECT_HOLD_TARGET_MS,
  HEAD_DOWN_HOLD_TARGET_MS,
  LOOK_AWAY_HOLD_TARGET_MS,
  YAWN_HOLD_TARGET_MS,
} from '../../lib/visionEngine';

// PHẦN 1: Khai báo Props & lọc danh sách dụng cụ học tập an toàn
interface CameraTelemetryPanelProps {
  lang: 'vi' | 'en';
  mode: 'idle' | 'webcam' | 'simulation';
  primaryMetric: LiveFaceMetrics | null;
  liveObjects: LiveDetectedObject[];
  savedObjectsCount: number;
}

export function CameraTelemetryPanel({
  lang,
  mode,
  primaryMetric,
  liveObjects,
  savedObjectsCount,
}: CameraTelemetryPanelProps) {
  const safeStudyNames = Array.from(
    new Set(
      liveObjects
        .filter((o) => !o.isDistractor && o.category !== 'person')
        .map((o) => o.labelVi)
    )
  );

  return (
    <>
      {/* PHẦN 2: Thanh trạng thái cảnh báo trực tiếp & bộ đếm giữ tư thế */}
      <div className="space-y-2">
        <div className="text-xs font-medium px-3.5 py-2.5 rounded-xl glass-subtle flex items-center gap-2">
          <Eye className="w-4 h-4 shrink-0 text-blue-600 dark:text-cyan-400" />
          <span>
            {primaryMetric?.alertMessage
              ? primaryMetric.alertMessage
              : mode === 'idle'
                ? tr(
                    lang,
                    'Bấm Bật camera hoặc Mô phỏng để đo đồng thời nhiều người.',
                    'Turn on Camera or Simulation to measure multiple people.'
                  )
                : safeStudyNames.length > 0
                  ? `${tr(
                      lang,
                      'An toàn · Đang tập trung với đồ dùng học tập:',
                      'Safe · Focused with study items:'
                    )} ${safeStudyNames.join(', ')}.`
                  : tr(
                      lang,
                      'Trạng thái mắt, miệng và tư thế đang trong ngưỡng tập trung.',
                      'Eyes, mouth, and posture are within focus range.'
                    )}
          </span>
        </div>

        {primaryMetric && primaryMetric.yawnHoldMs > 60 && (
          <div className="px-3.5 py-2 rounded-xl glass-subtle space-y-1">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                {tr(lang, 'Đang mở miệng / ngáp', 'Mouth wide / Yawn timer')}
              </span>
              <span>
                {(primaryMetric.yawnHoldMs / 1000).toFixed(2)}s / {(YAWN_HOLD_TARGET_MS / 1000).toFixed(1)}s
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{
                  width: `${Math.min(100, (primaryMetric.yawnHoldMs / YAWN_HOLD_TARGET_MS) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {primaryMetric && (primaryMetric.headDownHoldMs || 0) >= 400 && (
          <div className="px-3.5 py-2 rounded-xl glass-subtle space-y-1">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                {tr(
                  lang,
                  'Đang cúi đầu (quá 3 phút = +1 lần mất TT)',
                  'Head bowed (>3 min = +1 distraction)'
                )}
              </span>
              <span>
                {((primaryMetric.headDownHoldMs || 0) / 1000).toFixed(1)}s /{' '}
                {(HEAD_DOWN_HOLD_TARGET_MS / 1000).toFixed(0)}s
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-rose-500 transition-all"
                style={{
                  width: `${Math.min(
                    100,
                    ((primaryMetric.headDownHoldMs || 0) / HEAD_DOWN_HOLD_TARGET_MS) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {primaryMetric && (primaryMetric.lookAwayHoldMs || 0) >= 400 && (
          <div className="px-3.5 py-2 rounded-xl glass-subtle space-y-1">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                {tr(
                  lang,
                  'Đang quay mặt >35° (quá 45s = +1 lần mất TT)',
                  'Looking away >35° (>45s = +1 distraction)'
                )}
              </span>
              <span>
                {((primaryMetric.lookAwayHoldMs || 0) / 1000).toFixed(1)}s /{' '}
                {(LOOK_AWAY_HOLD_TARGET_MS / 1000).toFixed(0)}s
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{
                  width: `${Math.min(
                    100,
                    ((primaryMetric.lookAwayHoldMs || 0) / LOOK_AWAY_HOLD_TARGET_MS) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {primaryMetric?.ticStatus?.alertActive && (
          <div className="px-3.5 py-2.5 rounded-xl border border-yellow-400 bg-yellow-400/20 text-yellow-950 dark:bg-yellow-500/20 dark:border-yellow-400/80 dark:text-yellow-100 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs font-bold">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 text-yellow-600 dark:text-yellow-300" />
                {tr(lang, 'Có dấu hiệu bệnh tic (4–5 phút)', 'Possible Tic Signs Observed (4–5 min)')}
              </span>
              <span className="font-mono text-[11px] shrink-0">
                {primaryMetric.ticStatus.burstCount} {tr(lang, 'đợt', 'bouts')}
              </span>
            </div>
            <p className="text-[11px] leading-snug">
              {primaryMetric.ticStatus.messageVi ||
                tr(
                  lang,
                  `Biểu hiện lặp lại: ${primaryMetric.ticStatus.windowSignsVi}. Chỉ mang tính theo dõi tham khảo.`,
                  `Repeated signs: ${primaryMetric.ticStatus.windowSignsVi}. Reference observation only.`
                )}
            </p>
          </div>
        )}

        {primaryMetric?.ticStatus &&
          !primaryMetric.ticStatus.alertActive &&
          primaryMetric.ticStatus.burstCount > 0 && (
            <div className="px-3.5 py-2 rounded-xl border border-yellow-400/45 bg-yellow-400/10 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                <span className="font-semibold text-yellow-700 dark:text-yellow-300 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {tr(lang, 'Theo dõi dấu hiệu Tic (4–5 phút)', 'Tic Observation (4–5 min)')}
                </span>
                <span className="text-yellow-800 dark:text-yellow-200">
                  {primaryMetric.ticStatus.burstCount} {tr(lang, 'đợt', 'bouts')} ·{' '}
                  {Math.floor(primaryMetric.ticStatus.windowElapsedMs / 60000)}:
                  {String(Math.floor((primaryMetric.ticStatus.windowElapsedMs % 60000) / 1000)).padStart(2, '0')} / 4:00
                </span>
              </div>
              {(primaryMetric.ticStatus.recentSignsVi || primaryMetric.ticStatus.windowSignsVi) && (
                <div className="text-[10.5px] text-yellow-800 dark:text-yellow-200 truncate">
                  {tr(lang, 'Biểu hiện:', 'Signs:')}{' '}
                  {primaryMetric.ticStatus.recentSignsVi || primaryMetric.ticStatus.windowSignsVi}
                </div>
              )}
              <div className="h-1.5 rounded-full bg-yellow-200/60 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-yellow-400 transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((primaryMetric.ticStatus.windowElapsedMs / 240000) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}
      </div>

      {/* PHẦN 3: Lưới thông số sinh trắc học (EAR, MAR, Gaze, Head Pose, PERCLOS) */}
      <div className="grid grid-cols-2 gap-2.5 text-xs">
        {[
          {
            label: tr(lang, 'EAR (Mở mắt T/P)', 'EAR (Eye L/R)'),
            value: primaryMetric ? `${primaryMetric.earLeft} / ${primaryMetric.earRight}` : '--',
          },
          {
            label: tr(lang, 'MAR / Ngáp (7s)', 'MAR / Yawns (7s)'),
            value: primaryMetric ? `${primaryMetric.mar} · ${primaryMetric.yawnCount}x` : '--',
          },
          {
            label: tr(lang, 'Chớp mắt · BPM', 'Blinks · BPM'),
            value: primaryMetric ? `${primaryMetric.blinkCount} · ${primaryMetric.bpm}/ph` : '--',
          },
          {
            label: tr(lang, 'Góc đầu (Yaw/Pitch · ±35°)', 'Head (Yaw/Pitch · ±35°)'),
            value: primaryMetric ? `${primaryMetric.yawDeg}° / ${primaryMetric.pitchDeg}°` : '--',
          },
          {
            label: tr(lang, 'Hướng nhìn (H/V)', 'Gaze (H/V)'),
            value: primaryMetric ? `${primaryMetric.gazeH} / ${primaryMetric.gazeV}` : '--',
          },
          {
            label: tr(lang, 'Khoảng cách', 'Distance'),
            value: primaryMetric ? `${primaryMetric.distanceCm} cm` : '--',
          },
          {
            label: 'PERCLOS',
            value: primaryMetric ? `${(primaryMetric.perclos * 100).toFixed(1)}%` : '--',
          },
          {
            label: tr(lang, 'Mất tập trung phiên', 'Session Distractions'),
            value: primaryMetric
              ? `${primaryMetric.sessionDistractions} (${primaryMetric.distractionStreak}/5)`
              : '--',
          },
        ].map((item) => (
          <div key={item.label} className="glass-subtle rounded-xl p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</div>
            <div className="mt-1 text-sm font-bold font-mono tabular-nums">{item.value}</div>
          </div>
        ))}
      </div>

      {/* PHẦN 4: Danh sách vật thể YOLO trực tiếp & phân loại Học tập / Trang trí / Xao nhãng */}
      <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
        <div className="flex items-center justify-between text-xs font-semibold text-blue-600 dark:text-cyan-400">
          <span className="inline-flex items-center gap-1.5">
            <Box className="w-4 h-4" />
            <span>
              {tr(
                lang,
                'Vật thể YOLO (2s vật gây mất TT = +1 lần)',
                'YOLO Objects (2s distractor = +1 episode)'
              )}
            </span>
          </span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {liveObjects.length} {tr(lang, 'hiện tại', 'live')} · {savedObjectsCount}{' '}
            {tr(lang, 'đã lưu', 'saved')}
          </span>
        </div>

        {liveObjects.length > 0 ? (
          <div className="space-y-2">
            <div className="divide-y divide-slate-200/60 dark:divide-slate-700/50 rounded-xl glass-subtle px-3 py-1">
              {liveObjects.map((obj, oIdx) => {
                const sec = ((obj.holdMs || 0) / 1000).toFixed(1);
                const pct = Math.round(obj.confidence * 100);
                const isNeutralSafe =
                  !obj.isDistractor &&
                  (obj.objectRole === 'decor' ||
                    obj.objectRole === 'household' ||
                    obj.usageStatus === 'unused_background');
                return (
                  <div
                    key={`${obj.key}-${oIdx}`}
                    className="py-1.5 space-y-0.5 text-xs font-mono tabular-nums"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={
                            !obj.isDistractor
                              ? isNeutralSafe
                                ? 'text-sky-600 dark:text-sky-400 font-bold'
                                : 'text-emerald-600 dark:text-emerald-400 font-bold'
                              : obj.triggeredDistraction || obj.isPhone
                                ? 'text-rose-600 dark:text-rose-400 font-bold'
                                : 'text-amber-600 dark:text-amber-400 font-bold'
                          }
                        >
                          {!obj.isDistractor ? (isNeutralSafe ? '🏠' : '✓') : '⚠'}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {obj.labelVi}
                        </span>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">{pct}%</span>
                        {obj.interactionZone && (
                          <>
                            <span className="text-slate-400" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-[10.5px] font-sans text-slate-500 dark:text-slate-400">
                              {obj.interactionZone === 'hand'
                                ? tr(lang, 'Trên tay', 'Hand')
                                : obj.interactionZone === 'face'
                                  ? tr(lang, 'Vùng mặt', 'Face')
                                  : tr(lang, 'Trên bàn', 'Desk')}
                            </span>
                          </>
                        )}
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-semibold ${
                          !obj.isDistractor
                            ? isNeutralSafe
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                            : obj.triggeredDistraction || obj.isPhone
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {!obj.isDistractor
                          ? obj.objectRole === 'decor'
                            ? tr(lang, 'Trang trí · An toàn', 'Decor · Safe')
                            : obj.objectRole === 'household'
                              ? tr(lang, 'Gia dụng · An toàn', 'Household · Safe')
                              : obj.usageStatus === 'unused_background'
                                ? tr(lang, 'Nền · Chưa dùng', 'Idle Background')
                                : tr(lang, 'Học tập · Tập trung', 'Study · Focused')
                          : obj.triggeredDistraction
                            ? tr(lang, 'MẤT TẬP TRUNG +1', 'DISTRACTED +1')
                            : `${sec}s / 2.0s`}
                      </span>
                    </div>
                    {obj.usageVerdictVi && (
                      <div className="text-[10.5px] font-sans text-slate-500 dark:text-slate-400 pl-5 truncate flex items-center gap-1.5">
                        {obj.evaluatedBy === 'gemini_prompt' && (
                          <span className="px-1.5 py-0.2 rounded bg-blue-500/15 text-blue-600 dark:text-cyan-300 font-semibold text-[9.5px] shrink-0">
                            AI Prompt
                          </span>
                        )}
                        <span className="truncate">{obj.usageVerdictVi}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {liveObjects
              .filter((o) => o.isDistractor && !o.triggeredDistraction && (o.holdMs || 0) > 0)
              .map((o) => (
                <div key={`prog-${o.key}`} className="px-3 py-1.5 rounded-xl glass-subtle space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      {tr(lang, 'Đang giữ vật gây mất tập trung:', 'Distractor timer:')} {o.labelVi}
                    </span>
                    <span>{((o.holdMs || 0) / 1000).toFixed(1)}s / 2.0s</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all"
                      style={{
                        width: `${Math.min(100, ((o.holdMs || 0) / DISTRACTOR_OBJECT_HOLD_TARGET_MS) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
          </div>
        ) : (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {mode === 'idle'
              ? tr(
                  lang,
                  'Bật camera hoặc Mô phỏng — đồ dùng học tập (bút, sách, vở, laptop...) được xem là an toàn & đang tập trung.',
                  'Turn on Camera or Simulation — study items (pen, book, laptop...) count as Safe & Focused.'
                )
              : tr(lang, 'Chưa phát hiện vật thể nào đang lọt vào khung hình.', 'No objects currently visible in frame.')}
          </p>
        )}
      </div>
    </>
  );
}
