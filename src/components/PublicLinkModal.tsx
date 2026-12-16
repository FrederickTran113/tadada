/**
 * TỆP: src/components/PublicLinkModal.tsx
 * VAI TRÒ: Hộp thoại xuất Link Public cho máy tính và mã QR cho điện thoại/máy tính bảng.
 * CẤU TRÚC CÁC PHẦN:
 *   - PHẦN 1: Khai báo Props, state QR & kiểm tra kết nối link public
 *   - PHẦN 2: Sinh mã QR, sao chép liên kết, tải ảnh QR và chia sẻ hệ thống
 *   - PHẦN 3: Giao diện thẻ Link Public, khung QR và hướng dẫn truy cập đa thiết bị
 */
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Monitor,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import type { Lang } from '../lib/i18n';
import { tr } from '../lib/i18n';
import { ModalShell } from './DashboardPrimitives';
import { GlassButton } from './GlassTouch';

// PHẦN 1: Khai báo Props, state QR & kiểm tra kết nối link public
interface PublicLinkModalProps {
  open: boolean;
  onClose: () => void;
  publicUrl: string;
  lang: Lang;
}

export function PublicLinkModal({ open, onClose, publicUrl, lang }: PublicLinkModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [checkingReach, setCheckingReach] = useState(false);
  const [reachStatus, setReachStatus] = useState<{ checked: boolean; ok: boolean; code: number }>({
    checked: false,
    ok: false,
    code: 0,
  });
  const inputRef = useRef<HTMLInputElement | null>(null);

  const normalizedUrl = publicUrl.replace(/^https:\/\/ais-dev-/, 'https://ais-pre-');

  const checkPublicReachability = async () => {
    if (!normalizedUrl || checkingReach) return;
    setCheckingReach(true);
    try {
      const resp = await fetch(`/api/check-public-link?url=${encodeURIComponent(normalizedUrl)}`);
      if (resp.ok) {
        const data = (await resp.json()) as { reachable: boolean; status: number };
        setReachStatus({ checked: true, ok: Boolean(data.reachable), code: Number(data.status || 0) });
      } else {
        setReachStatus({ checked: true, ok: false, code: resp.status });
      }
    } catch {
      setReachStatus({ checked: true, ok: false, code: 0 });
    } finally {
      setCheckingReach(false);
    }
  };

  // PHẦN 2: Sinh mã QR, sao chép liên kết, tải ảnh QR và chia sẻ hệ thống
  useEffect(() => {
    if (!open || !normalizedUrl) return;
    QRCode.toDataURL(normalizedUrl, {
      width: 360,
      margin: 3,
      errorCorrectionLevel: 'H',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [open, normalizedUrl]);

  const copyLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(normalizedUrl);
      } else if (inputRef.current) {
        inputRef.current.select();
        document.execCommand('copy');
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
        try {
          document.execCommand('copy');
          setCopied(true);
          setTimeout(() => setCopied(false), 2400);
        } catch {
          // Bỏ qua nếu trình duyệt chặn thao tác sao chép dự phòng
        }
      }
    }
  };

  const downloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = 'FocusChange-AI-QR.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleNativeShare = async () => {
    if (!navigator.share) {
      await copyLink();
      return;
    }
    try {
      await navigator.share({
        title: 'FocusChange AI',
        text: tr(
          lang,
          'Mở FocusChange AI trên máy tính hoặc điện thoại và đăng nhập Google để đo tập trung:',
          'Open FocusChange AI on PC or phone and sign in with Google:'
        ),
        url: normalizedUrl,
      });
    } catch {
      // Người dùng tự đóng bảng chia sẻ của trình duyệt
    }
  };

  // PHẦN 3: Giao diện thẻ Link Public, khung QR và hướng dẫn truy cập đa thiết bị
  return (
    <ModalShell open={open} onClose={onClose} maxWidth="max-w-2xl">
      <div className="max-h-[82dvh] overflow-y-auto space-y-5 pr-1">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-cyan-400 flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Xuất Link Public cho Máy tính & Mã QR', 'PC Public Link & Multi-Device QR')}</span>
            </p>
            <h2 className="text-xl font-bold mt-0.5">
              {tr(lang, 'Mở trực tiếp trên Máy tính (Windows / Mac) & Điện thoại', 'Open on Any PC (Windows / Mac) & Phone')}
            </h2>
          </div>
          <GlassButton
            onClick={onClose}
            aria-label={tr(lang, 'Đóng', 'Close')}
            className="min-h-[40px] min-w-[40px] rounded-xl"
          >
            <X className="w-5 h-5" />
          </GlassButton>
        </div>

        {/* Mục 3.1: Thẻ Link Public dành riêng cho máy tính */}
        <div className="glass-subtle rounded-2xl p-4 sm:p-5 space-y-3 border border-blue-500/25">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <Monitor className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              <span>{tr(lang, 'Link Public chính thức dùng cho Máy tính', 'Official Public Link for Desktop PC')}</span>
            </div>
            <GlassButton
              onClick={() => void checkPublicReachability()}
              disabled={checkingReach}
              className="min-h-[34px] px-3 py-1 rounded-xl text-xs font-semibold"
            >
              {checkingReach ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
              <span>{checkingReach ? tr(lang, 'Đang kiểm tra...', 'Checking...') : tr(lang, 'Kiểm tra link', 'Check status')}</span>
            </GlassButton>
          </div>

          <input
            ref={inputRef}
            type="text"
            readOnly
            value={normalizedUrl}
            onFocus={(e) => e.currentTarget.select()}
            onClick={(e) => e.currentTarget.select()}
            className="glass-input w-full rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-mono select-all"
          />

          {reachStatus.checked && (
            <div
              className={`rounded-xl px-3 py-2 text-xs font-medium flex items-center gap-2 ${
                reachStatus.ok
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/30'
              }`}
            >
              <span>
                {reachStatus.ok
                  ? tr(
                      lang,
                      `Link Public đang hoạt động bình thường (HTTP ${reachStatus.code}). Bất kỳ máy tính nào cũng mở được ngay!`,
                      `Public Link is live (HTTP ${reachStatus.code}). Any PC can open it now!`
                    )
                  : tr(
                      lang,
                      `Link Public trả về mã ${reachStatus.code || 'chưa mở'} — hãy bấm nút Share / Deploy ở góc trên bên phải Google AI Studio và chọn "Anyone with the link" để kích hoạt.`,
                      `Public Link returned ${reachStatus.code || 'unreachable'} — click Share / Deploy in top-right of Google AI Studio to publish publicly.`
                    )}
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <GlassButton
              variant="primary"
              onClick={() => void copyLink()}
              className="min-h-[44px] flex-1 px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? tr(lang, 'Đã sao chép Link!', 'Link Copied!') : tr(lang, 'Sao chép Link Máy tính', 'Copy PC Link')}</span>
            </GlassButton>
            <GlassButton
              onClick={() => void handleNativeShare()}
              className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              <span>{tr(lang, 'Chia sẻ', 'Share')}</span>
            </GlassButton>
            <a
              href={normalizedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 py-2 rounded-xl glass-subtle hover:bg-blue-500/10 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" />
              {tr(lang, 'Mở trên trình duyệt', 'Open in Browser')}
            </a>
          </div>
        </div>

        {/* Mục 3.2: Thẻ mã QR độ tương phản cao và hướng dẫn quét */}
        <div className="glass-subtle rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-5">
          <div className="shrink-0 flex flex-col items-center gap-2.5">
            <div className="bg-white p-3 rounded-2xl shadow-md border border-slate-200">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QR Code FocusChange AI Public Link"
                  className="w-40 h-40 rounded-lg block"
                />
              ) : (
                <div className="w-40 h-40 flex items-center justify-center text-xs text-slate-500">
                  {tr(lang, 'Đang tạo mã QR...', 'Generating QR...')}
                </div>
              )}
            </div>
            <GlassButton
              onClick={downloadQr}
              disabled={!qrDataUrl}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold w-full justify-center"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tr(lang, 'Tải ảnh mã QR', 'Download QR PNG')}</span>
            </GlassButton>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2 font-bold">
              <Smartphone className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
              <span>{tr(lang, 'Hướng dẫn dùng chung trên nhiều máy tính & điện thoại', 'How to share across PCs & phones')}</span>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <li>
                ·{' '}
                {tr(
                  lang,
                  'Trên máy tính (Windows / Mac): Dán Link Public phía trên vào Chrome, Edge hoặc Safari rồi cho phép dùng Camera.',
                  'On PC (Windows / Mac): Paste the Public Link above into Chrome, Edge, or Safari and allow Camera access.'
                )}
              </li>
              <li>
                ·{' '}
                {tr(
                  lang,
                  'Trên điện thoại: Mở Camera (iPhone / Android) hoặc Zalo quét mã QR để vào thẳng trang web.',
                  'On phone: Scan with your iOS/Android Camera app to open directly.'
                )}
              </li>
              <li>
                ·{' '}
                {tr(
                  lang,
                  'Mỗi người đăng nhập bằng tài khoản Google riêng và có Storage lưu khuôn mặt, thói quen, vật thể tách biệt hoàn toàn.',
                  'Each visitor signs in with their own Google account with isolated Storage for faces, habits, and objects.'
                )}
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Monitor className="w-3.5 h-3.5" /> Windows / Mac
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5" /> iOS / Android
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> Google Auth
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Globe className="w-3.5 h-3.5" /> Public HTTPS
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          {tr(
            lang,
            'Mẹo xử lý nhanh nếu báo "404 Page not found" trên máy tính: bấm nút Share (Chia sẻ) hoặc Deploy ở góc trên bên phải trình duyệt Google AI Studio và bật quyền công khai (Anyone with the link). Sau đó link Public và mã QR này sẽ truy cập ổn định 24/7 trên mọi máy tính.',
            'Quick tip if a PC sees "404 Page not found": click Share or Deploy in the top-right bar of Google AI Studio and set access to public. Once published, this link & QR will stay live 24/7 on every PC.'
          )}
        </div>
      </div>
    </ModalShell>
  );
}
