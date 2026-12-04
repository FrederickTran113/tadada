export interface WallpaperPrefs {
  imageDataUrl: string;
  presetId: 'default' | 'aurora_indigo' | 'emerald_mist' | 'sunset_rose' | 'midnight_cosmos';
  dimOpacity: number; // 0.15 .. 0.85 scrim opacity for readability
  blurPx: number; // 0 .. 18 backdrop image blur
  motionEffects: boolean;
}

export const DEFAULT_WALLPAPER_PREFS: WallpaperPrefs = {
  imageDataUrl: '',
  presetId: 'default',
  dimOpacity: 0.42,
  blurPx: 2,
  motionEffects: true,
};

export interface WallpaperPresetOption {
  id: WallpaperPrefs['presetId'];
  nameVi: string;
  nameEn: string;
  previewClass: string;
}

export const WALLPAPER_PRESETS: WallpaperPresetOption[] = [
  {
    id: 'default',
    nameVi: 'Mặc định hệ thống',
    nameEn: 'System Default',
    previewClass: 'bg-gradient-to-br from-indigo-100 via-sky-50 to-teal-100 dark:from-slate-950 dark:via-indigo-950 dark:to-slate-900',
  },
  {
    id: 'aurora_indigo',
    nameVi: 'Cực quang Indigo',
    nameEn: 'Indigo Aurora',
    previewClass: 'bg-gradient-to-br from-indigo-500/35 via-sky-400/25 to-violet-500/35',
  },
  {
    id: 'emerald_mist',
    nameVi: 'Sương ngọc lục bảo',
    nameEn: 'Emerald Mist',
    previewClass: 'bg-gradient-to-br from-emerald-500/30 via-teal-400/25 to-cyan-500/35',
  },
  {
    id: 'sunset_rose',
    nameVi: 'Hoàng hôn dịu mắt',
    nameEn: 'Warm Sunset',
    previewClass: 'bg-gradient-to-br from-amber-400/30 via-rose-400/25 to-indigo-500/30',
  },
  {
    id: 'midnight_cosmos',
    nameVi: 'Đêm tinh vân',
    nameEn: 'Midnight Cosmos',
    previewClass: 'bg-gradient-to-br from-slate-900 via-indigo-900 to-cyan-900',
  },
];

function storageKey(uid?: string | null): string {
  return `focuschange_wallpaper_${uid || 'guest'}`;
}

export function loadWallpaperPrefs(uid?: string | null): WallpaperPrefs {
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (!raw) return DEFAULT_WALLPAPER_PREFS;
    const parsed = JSON.parse(raw) as Partial<WallpaperPrefs>;
    return {
      imageDataUrl: typeof parsed.imageDataUrl === 'string' ? parsed.imageDataUrl : '',
      presetId: parsed.presetId || 'default',
      dimOpacity:
        typeof parsed.dimOpacity === 'number'
          ? Math.max(0.1, Math.min(0.88, parsed.dimOpacity))
          : DEFAULT_WALLPAPER_PREFS.dimOpacity,
      blurPx:
        typeof parsed.blurPx === 'number'
          ? Math.max(0, Math.min(20, parsed.blurPx))
          : DEFAULT_WALLPAPER_PREFS.blurPx,
      motionEffects:
        typeof parsed.motionEffects === 'boolean'
          ? parsed.motionEffects
          : DEFAULT_WALLPAPER_PREFS.motionEffects,
    };
  } catch {
    return DEFAULT_WALLPAPER_PREFS;
  }
}

export function saveWallpaperPrefs(uid: string | null | undefined, prefs: WallpaperPrefs): boolean {
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

/**
 * Downscales and compresses a user-selected image file so it fits fast & reliably in localStorage.
 */
export function compressWallpaperFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WebP...).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp hình nền từ máy tính.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Tệp hình ảnh bị lỗi hoặc không được trình duyệt hỗ trợ.'));
      img.onload = () => {
        const maxW = 1920;
        const maxH = 1080;
        const scale = Math.min(1, maxW / Math.max(1, img.width), maxH / Math.max(1, img.height));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);

        let compressed = canvas.toDataURL('image/webp', 0.84);
        if (!compressed.startsWith('data:image/webp')) {
          compressed = canvas.toDataURL('image/jpeg', 0.84);
        }
        // If still larger than ~1.8MB, step down quality slightly
        if (compressed.length > 1_800_000) {
          compressed = canvas.toDataURL('image/jpeg', 0.72);
        }
        resolve(compressed);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
