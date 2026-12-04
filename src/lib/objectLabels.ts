import type { PhoneSurfaceAnalysis, PhoneSurfaceSide } from './phoneSurfaceAnalyzer';

const COCO_VI_LABELS: Record<string, string> = {
  person: 'Người',
  'cell phone': 'Điện thoại',
  laptop: 'Laptop / Máy tính',
  keyboard: 'Bàn phím',
  mouse: 'Chuột máy tính',
  monitor: 'Màn hình học tập',
  book: 'Sách / Vở',
  notebook: 'Sổ tay / Vở viết',
  binder: 'Kẹp tài liệu / Vở',
  paper: 'Giấy / Tài liệu học tập',
  backpack: 'Ba lô / Cặp sách',
  handbag: 'Túi xách / Làm đẹp',
  bottle: 'Chai / Bình nước',
  cup: 'Cốc / Ly',
  bowl: 'Bát / Tô',
  chair: 'Ghế ngồi',
  couch: 'Ghế sofa',
  bed: 'Giường',
  'dining table': 'Bàn học / Bàn',
  'table lamp': 'Đèn bàn học',
  tv: 'Màn hình TV',
  remote: 'Điều khiển từ xa',
  clock: 'Đồng hồ',
  hourglass: 'Đồng hồ cát / Hẹn giờ',
  scissors: 'Kéo thủ công',
  glasses: 'Kính mắt',
  pen: 'Bút viết',
  pencil: 'Bút chì',
  highlighter: 'Bút đánh dấu',
  'pencil case': 'Hộp bút',
  'pencil sharpener': 'Gọt bút chì',
  ruler: 'Thước kẻ',
  eraser: 'Tẩy / Gôm',
  paintbrush: 'Bút vẽ / Cọ vẽ',
  calculator: 'Máy tính cầm tay',
  compass: 'Compa / La bàn',
  magnifying_glass: 'Kính lúp',
  apple: 'Quả táo / Đồ ăn',
  banana: 'Chuối / Đồ ăn',
  orange: 'Cam / Đồ ăn',
  sandwich: 'Bánh mì / Đồ ăn',
  'hot dog': 'Xúc xích / Đồ ăn',
  pizza: 'Bánh Pizza / Đồ ăn',
  donut: 'Bánh Donut / Đồ ăn',
  cake: 'Bánh ngọt',
  fork: 'Nĩa / Đồ ăn',
  spoon: 'Thìa / Đồ ăn',
  knife: 'Dao / Đồ ăn',
  'wine glass': 'Ly rượu / Đồ uống',
  broccoli: 'Rau / Đồ ăn',
  carrot: 'Cà rốt / Đồ ăn',
  cat: 'Mèo / Thú cưng',
  dog: 'Chó / Thú cưng',
  bird: 'Chim / Thú cưng',
  teddy: 'Thú bông / Đồ chơi',
  'teddy bear': 'Gấu bông / Đồ chơi',
  'sports ball': 'Bóng thể thao / Đồ chơi',
  frisbee: 'Đĩa bay / Đồ chơi',
  kite: 'Diều / Đồ chơi',
  'baseball bat': 'Gậy thể thao / Đồ chơi',
  'baseball glove': 'Găng thể thao / Đồ chơi',
  skateboard: 'Ván trượt / Giải trí',
  surfboard: 'Ván lướt / Giải trí',
  'tennis racket': 'Vợt thể thao / Giải trí',
  skis: 'Ván trượt / Giải trí',
  snowboard: 'Ván trượt / Giải trí',
  bicycle: 'Xe đạp',
  motorcycle: 'Xe máy',
  'hair drier': 'Máy sấy tóc / Làm đẹp',
  toothbrush: 'Bàn chải / Đồ cá nhân',
  umbrella: 'Ô / Dù',
  tie: 'Cà vạt / Phụ kiện',
  suitcase: 'Vali',
  vase: 'Lọ hoa',
  'potted plant': 'Chậu cây',
  headphones: 'Tai nghe giải trí',
  camera: 'Máy ảnh',
  watch: 'Đồng hồ đeo tay',
  wallet: 'Ví cầm tay',
  joystick: 'Tay cầm chơi game',
  microphone: 'Micro',
  speaker: 'Loa',
  hat: 'Mũ / Nón',
  shoe: 'Giày / Dép',
  sunglasses: 'Kính râm',
  car: 'Ô tô',
  truck: 'Xe tải',
  bus: 'Xe buýt',
  bench: 'Ghế dài',
  microwave: 'Lò vi sóng',
  toaster: 'Máy nướng bánh',
  refrigerator: 'Tủ lạnh',
  sink: 'Bồn rửa',
  toilet: 'Thiết bị vệ sinh',
  'traffic light': 'Đèn tín hiệu',
  'fire hydrant': 'Trụ cứu hỏa',
  'stop sign': 'Biển báo',
};

/**
 * Extra ImageNet-1000 object translations for universal everyday recognition ("nhận diện mọi vật thể").
 */
const IMAGENET_EXTRA_VI: Record<string, { category: string; labelVi: string }> = {
  'coffee mug': { category: 'cup', labelVi: 'Cốc / Ly nước' },
  'measuring cup': { category: 'cup', labelVi: 'Cốc chia vạch' },
  'water bottle': { category: 'bottle', labelVi: 'Bình nước' },
  'water jug': { category: 'bottle', labelVi: 'Bình nước lớn' },
  'pop bottle': { category: 'bottle', labelVi: 'Chai nước ngọt' },
  'beer bottle': { category: 'bottle', labelVi: 'Chai thủy tinh' },
  'pill bottle': { category: 'bottle', labelVi: 'Lọ / Hộp nhỏ' },
  'table lamp': { category: 'table lamp', labelVi: 'Đèn bàn học' },
  lampshade: { category: 'table lamp', labelVi: 'Chao đèn bàn' },
  monitor: { category: 'monitor', labelVi: 'Màn hình máy tính' },
  screen: { category: 'monitor', labelVi: 'Màn hình học tập' },
  crt_screen: { category: 'monitor', labelVi: 'Màn hình' },
  'analog clock': { category: 'clock', labelVi: 'Đồng hồ kim' },
  'wall clock': { category: 'clock', labelVi: 'Đồng hồ treo tường' },
  'digital clock': { category: 'clock', labelVi: 'Đồng hồ điện tử' },
  hourglass: { category: 'hourglass', labelVi: 'Đồng hồ cát học tập' },
  'digital watch': { category: 'watch', labelVi: 'Đồng hồ đeo tay' },
  stopwatch: { category: 'watch', labelVi: 'Đồng hồ bấm giờ' },
  joystick: { category: 'joystick', labelVi: 'Tay cầm chơi game' },
  'reflex camera': { category: 'camera', labelVi: 'Máy ảnh DSLR' },
  'polaroid camera': { category: 'camera', labelVi: 'Máy ảnh chụp lấy ngay' },
  'lens cap': { category: 'camera', labelVi: 'Nắp ống kính máy ảnh' },
  tripod: { category: 'tripod', labelVi: 'Chân máy / Giá đỡ' },
  microphone: { category: 'microphone', labelVi: 'Micro thu âm' },
  loudspeaker: { category: 'speaker', labelVi: 'Loa phát nhạc' },
  radio: { category: 'speaker', labelVi: 'Đài / Loa cầm tay' },
  'tape player': { category: 'speaker', labelVi: 'Máy nghe nhạc' },
  'cd player': { category: 'speaker', labelVi: 'Đầu phát nhạc' },
  modem: { category: 'router', labelVi: 'Bộ phát Wi-Fi / Modem' },
  'hard disc': { category: 'hard disc', labelVi: 'Ổ cứng di động' },
  printer: { category: 'printer', labelVi: 'Máy in' },
  projector: { category: 'projector', labelVi: 'Máy chiếu' },
  wallet: { category: 'wallet', labelVi: 'Ví cầm tay' },
  purse: { category: 'handbag', labelVi: 'Túi ví nhỏ' },
  mailbag: { category: 'backpack', labelVi: 'Túi đeo học tập' },
  'plastic bag': { category: 'handbag', labelVi: 'Túi ni-lông' },
  'folding chair': { category: 'chair', labelVi: 'Ghế xếp' },
  'rocking chair': { category: 'chair', labelVi: 'Ghế tựa' },
  'barber chair': { category: 'chair', labelVi: 'Ghế xoay' },
  'studio couch': { category: 'couch', labelVi: 'Ghế dài / Sofa' },
  'running shoe': { category: 'shoe', labelVi: 'Giày thể thao' },
  sandal: { category: 'shoe', labelVi: 'Dép' },
  sweatshirt: { category: 'clothing', labelVi: 'Áo nỉ' },
  cardigan: { category: 'clothing', labelVi: 'Áo khoác len' },
  jean: { category: 'clothing', labelVi: 'Quần jean' },
  'cowboy hat': { category: 'hat', labelVi: 'Mũ rộng vành' },
  mortarboard: { category: 'hat', labelVi: 'Mũ tốt nghiệp' },
  'hair slide': { category: 'hair clip', labelVi: 'Kẹp tóc / Làm đẹp' },
  'hair spray': { category: 'cosmetic', labelVi: 'Xịt tóc / Mỹ phẩm' },
  sunscreen: { category: 'cosmetic', labelVi: 'Kem chống nắng / Mỹ phẩm' },
  lotion: { category: 'cosmetic', labelVi: 'Kem dưỡng / Mỹ phẩm' },
  lipstick: { category: 'cosmetic', labelVi: 'Son môi / Làm đẹp' },
  'face powder': { category: 'cosmetic', labelVi: 'Phấn trang điểm / Làm đẹp' },
  perfume: { category: 'cosmetic', labelVi: 'Nước hoa / Làm đẹp' },
  lighter: { category: 'lighter', labelVi: 'Bật lửa / Vật nhỏ' },
  packet: { category: 'snack packet', labelVi: 'Gói bánh / Đồ ăn vặt' },
  ice_cream: { category: 'cake', labelVi: 'Kem / Đồ ăn vặt' },
  candle: { category: 'candle', labelVi: 'Nến' },
  pillow: { category: 'pillow', labelVi: 'Gối tựa' },
  fan: { category: 'fan', labelVi: 'Quạt mini / Quạt bàn' },
  acoustic_guitar: { category: 'musical instrument', labelVi: 'Đàn Guitar' },
  electric_guitar: { category: 'musical instrument', labelVi: 'Đàn Guitar điện' },
  piano: { category: 'musical instrument', labelVi: 'Đàn Piano' },
  violin: { category: 'musical instrument', labelVi: 'Đàn Violin' },
};

/**
 * Scene / background ImageNet classes that are NOT discrete physical handheld/desk objects.
 */
const IMAGENET_BACKGROUND_NOISE = new Set([
  'bookshop',
  'toyshop',
  'shoe shop',
  'barbershop',
  'library',
  'theater curtain',
  'window shade',
  'window screen',
  'fire screen',
  'stone wall',
  'web site',
  'menu',
  'shower curtain',
]);

/**
 * ALL study tools & classroom items are ALWAYS treated as SAFE and count as actively FOCUSED.
 */
export const STUDY_ALLOWED_CATEGORIES = new Set([
  'person',
  'book',
  'notebook',
  'binder',
  'paper',
  'laptop',
  'keyboard',
  'mouse',
  'monitor',
  'table lamp',
  'backpack',
  'chair',
  'dining table',
  'pen',
  'pencil',
  'highlighter',
  'pencil case',
  'pencil sharpener',
  'ruler',
  'eraser',
  'paintbrush',
  'calculator',
  'scissors',
  'glasses',
  'clock',
  'hourglass',
  'bottle',
  'cup',
  'compass',
  'magnifying_glass',
]);

/**
 * COCO categories frequently confused with a pen/pencil/ruler/eraser OR with front/back smartphone!
 */
export const PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES = new Set([
  'toothbrush',
  'remote',
  'knife',
  'fork',
  'spoon',
  'baseball bat',
  'skis',
  'snowboard',
  'tennis racket',
  'hair drier',
  'tie',
  'cell phone',
  'scissors',
  'book',
  'handbag',
  'suitcase',
  'tv',
  'clock',
  'mouse',
]);

// Keep backward-compatible export name as alias
export const PEN_CONFUSABLE_COCO_CATEGORIES = PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES;

const IMAGENET_TO_STUDY_CATEGORY: Record<string, string> = {
  ballpoint: 'pen',
  'ballpoint pen': 'pen',
  ballpen: 'pen',
  biro: 'pen',
  'fountain pen': 'pen',
  quill: 'pen',
  'quill pen': 'pen',
  'pencil box': 'pencil case',
  'pencil case': 'pencil case',
  'pencil sharpener': 'pencil sharpener',
  'rubber eraser': 'eraser',
  rule: 'ruler',
  'slide rule': 'ruler',
  ruler: 'ruler',
  notebook: 'notebook',
  binder: 'binder',
  'ring-binder': 'binder',
  'book jacket': 'book',
  'comic book': 'book',
  'crossword puzzle': 'paper',
  bookcase: 'book',
  envelope: 'paper',
  paintbrush: 'paintbrush',
  abacus: 'calculator',
  laptop: 'laptop',
  'desktop computer': 'laptop',
  'computer keyboard': 'keyboard',
  'typewriter keyboard': 'keyboard',
  mouse: 'mouse',
  monitor: 'monitor',
  screen: 'monitor',
  'table lamp': 'table lamp',
  lampshade: 'table lamp',
  backpack: 'backpack',
  mailbag: 'backpack',
  desk: 'dining table',
  'folding chair': 'chair',
  'rocking chair': 'chair',
  'analog clock': 'clock',
  'wall clock': 'clock',
  hourglass: 'hourglass',
  'water bottle': 'bottle',
  'water jug': 'bottle',
  'coffee mug': 'cup',
  'measuring cup': 'cup',
  cup: 'cup',
  sunglass: 'glasses',
  sunglasses: 'glasses',
  loupe: 'magnifying_glass',
  'magnetic compass': 'compass',
};

const IMAGENET_PEN_AFFINITY_CLUES = new Set([
  'letter opener',
  'syringe',
  'matchstick',
  'chopstick',
  'drumstick',
  'screwdriver',
]);

const IMAGENET_FRONT_PHONE_CLUES = new Set([
  'cellular telephone',
  'dial telephone',
  'pay-phone',
  'ipod',
  'hand-held computer',
  'handheld computer',
]);

const IMAGENET_REAR_PHONE_CLUES = new Set([
  'remote control',
  'hard disc',
  'modem',
  'lens cap',
  'polaroid camera',
  'reflex camera',
  'wallet',
  'holster',
  'switch',
  'cassette',
  'cd player',
  'tape player',
  'lighter',
  'digital clock',
  'soap dispenser',
  'magnetic compass',
]);

const IMAGENET_DISTRACTOR_CONFIRMATIONS: Record<string, string> = {
  'cellular telephone': 'cell phone',
  'dial telephone': 'cell phone',
  'pay-phone': 'cell phone',
  ipod: 'cell phone',
  'hand-held computer': 'cell phone',
  'remote control': 'remote',
  'hair dryer': 'hair drier',
  joystick: 'joystick',
  'reflex camera': 'camera',
  'polaroid camera': 'camera',
  banana: 'banana',
  'granny smith': 'apple',
  pizza: 'pizza',
};

const ENTERTAINMENT_PLAY_CATEGORIES = new Set([
  'teddy',
  'teddy bear',
  'sports ball',
  'frisbee',
  'kite',
  'baseball bat',
  'baseball glove',
  'skateboard',
  'surfboard',
  'tennis racket',
  'skis',
  'snowboard',
  'tv',
  'remote',
  'joystick',
  'camera',
  'tripod',
  'speaker',
  'musical instrument',
  'bicycle',
  'motorcycle',
  'cat',
  'dog',
  'bird',
]);

const BEAUTY_PERSONAL_CATEGORIES = new Set([
  'hair drier',
  'toothbrush',
  'handbag',
  'wallet',
  'hair clip',
  'cosmetic',
  'tie',
  'umbrella',
  'suitcase',
  'watch',
  'hat',
  'shoe',
  'clothing',
]);

const DEVICE_DISTRACTION_CATEGORIES = new Set(['cell phone', 'headphones']);

const FOOD_SNACK_CATEGORIES = new Set([
  'apple',
  'banana',
  'orange',
  'sandwich',
  'hot dog',
  'pizza',
  'donut',
  'cake',
  'snack packet',
  'fork',
  'spoon',
  'knife',
  'bowl',
  'wine glass',
  'broccoli',
  'carrot',
]);

export function normalizeObjectCategory(raw: string): string {
  return String(raw || 'object').trim().toLowerCase().slice(0, 48);
}

export function toObjectStorageKey(category: string): string {
  const norm = normalizeObjectCategory(category)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return norm.length >= 2 ? `obj_${norm}` : 'obj_unknown';
}

export function translateObjectLabelVi(category: string): string {
  const norm = normalizeObjectCategory(category);
  if (COCO_VI_LABELS[norm]) return COCO_VI_LABELS[norm];
  const normalizedSpace = norm.replace(/_/g, ' ');
  if (COCO_VI_LABELS[normalizedSpace]) return COCO_VI_LABELS[normalizedSpace];
  if (IMAGENET_EXTRA_VI[norm]) return IMAGENET_EXTRA_VI[norm].labelVi;
  if (IMAGENET_EXTRA_VI[normalizedSpace]) return IMAGENET_EXTRA_VI[normalizedSpace].labelVi;
  const cleaned = normalizedSpace.split(',')[0].trim();
  return (cleaned.charAt(0).toUpperCase() + cleaned.slice(1)).slice(0, 64);
}

export function formatPhoneLabelWithSide(
  surfaceSide?: PhoneSurfaceSide,
  lang: 'vi' | 'en' = 'vi'
): string {
  if (lang === 'en') {
    if (surfaceSide === 'front') return 'Phone (Front Screen)';
    if (surfaceSide === 'back') return 'Phone (Back / Case)';
    return 'Cell Phone';
  }
  if (surfaceSide === 'front') return 'Điện thoại (Mặt trước)';
  if (surfaceSide === 'back') return 'Điện thoại (Mặt sau / Ốp lưng)';
  return 'Điện thoại';
}

export function isPhoneObject(category: string): boolean {
  return normalizeObjectCategory(category) === 'cell phone';
}

export function isStudyAllowedObject(category: string): boolean {
  return STUDY_ALLOWED_CATEGORIES.has(normalizeObjectCategory(category));
}

export function isDistractorObject(category: string): boolean {
  return !isStudyAllowedObject(category);
}

export function getDistractorGroupVi(category: string, lang: 'vi' | 'en' = 'vi'): string {
  const norm = normalizeObjectCategory(category);
  if (isStudyAllowedObject(norm)) {
    return lang === 'en' ? 'Study item (Safe · Focused)' : 'Đồ dùng học tập (An toàn · Tập trung)';
  }
  if (DEVICE_DISTRACTION_CATEGORIES.has(norm)) {
    return lang === 'en' ? 'Entertainment / Phone' : 'Thiết bị giải trí / Liên lạc';
  }
  if (ENTERTAINMENT_PLAY_CATEGORIES.has(norm)) {
    return lang === 'en' ? 'Play / Entertainment' : 'Vui chơi / Giải trí';
  }
  if (BEAUTY_PERSONAL_CATEGORIES.has(norm)) {
    return lang === 'en' ? 'Beauty / Personal' : 'Làm đẹp / Cá nhân';
  }
  if (FOOD_SNACK_CATEGORIES.has(norm)) {
    return lang === 'en' ? 'Food / Snack' : 'Đồ ăn / Đồ uống khác';
  }
  return lang === 'en' ? 'Everyday object (Non-study)' : 'Đồ vật khác (Không phải học tập)';
}

export function mapImageNetToStudyCategory(rawCategory: string): string | null {
  const norm = normalizeObjectCategory(rawCategory).replace(/_/g, ' ').split(',')[0].trim();
  if (IMAGENET_TO_STUDY_CATEGORY[norm]) {
    return IMAGENET_TO_STUDY_CATEGORY[norm];
  }
  for (const [key, mapped] of Object.entries(IMAGENET_TO_STUDY_CATEGORY)) {
    if (norm === key || norm.includes(key)) {
      return mapped;
    }
  }
  return null;
}

export function mapImageNetToDistractorCategory(rawCategory: string): string | null {
  const norm = normalizeObjectCategory(rawCategory).replace(/_/g, ' ').split(',')[0].trim();
  if (IMAGENET_DISTRACTOR_CONFIRMATIONS[norm]) {
    return IMAGENET_DISTRACTOR_CONFIRMATIONS[norm];
  }
  return null;
}

export function extractStudyItemFromImageNet(
  categories: { categoryName?: string; score?: number }[],
  minScore = 0.11
): { category: string; score: number } | null {
  if (!categories || categories.length === 0) return null;

  let bestDistractorScore = 0;
  let bestStudy: { category: string; score: number } | null = null;

  for (const c of categories.slice(0, 6)) {
    const raw = c.categoryName || '';
    const score = Number(c.score || 0);
    if (score <= 0) continue;

    const distractorHit = mapImageNetToDistractorCategory(raw);
    if (distractorHit && score > bestDistractorScore) {
      bestDistractorScore = score;
    }

    const studyHit = mapImageNetToStudyCategory(raw);
    if (studyHit && score >= minScore && (!bestStudy || score > bestStudy.score)) {
      bestStudy = { category: studyHit, score };
    }
  }

  if (!bestStudy) return null;
  if (bestDistractorScore >= bestStudy.score * 1.45 && bestDistractorScore >= 0.28) {
    return null;
  }
  return bestStudy;
}

/**
 * Universal ImageNet extractor: ensures almost ANY physical object ("cái gì cũng nhận diện được")
 * maps cleanly to either a study item (Safe · Focused), a phone, or a translated everyday object.
 */
export function extractUniversalImageNetObject(
  categories: { categoryName?: string; score?: number }[],
  minStudyScore = 0.11,
  minGeneralScore = 0.24
): { category: string; labelVi: string; score: number; isStudy: boolean } | null {
  if (!categories || categories.length === 0) return null;

  const studyHit = extractStudyItemFromImageNet(categories, minStudyScore);
  if (studyHit) {
    return {
      category: studyHit.category,
      labelVi: translateObjectLabelVi(studyHit.category),
      score: studyHit.score,
      isStudy: true,
    };
  }

  for (const c of categories.slice(0, 5)) {
    const raw = normalizeObjectCategory(c.categoryName || '').split(',')[0].trim();
    const score = Number(c.score || 0);
    if (!raw || score < minGeneralScore) continue;
    const spaced = raw.replace(/_/g, ' ');
    if (IMAGENET_BACKGROUND_NOISE.has(raw) || IMAGENET_BACKGROUND_NOISE.has(spaced)) continue;

    if (IMAGENET_FRONT_PHONE_CLUES.has(raw) || IMAGENET_FRONT_PHONE_CLUES.has(spaced)) {
      return {
        category: 'cell phone',
        labelVi: formatPhoneLabelWithSide('front', 'vi'),
        score,
        isStudy: false,
      };
    }

    const mappedDistractor = mapImageNetToDistractorCategory(spaced);
    if (mappedDistractor) {
      return {
        category: mappedDistractor,
        labelVi: translateObjectLabelVi(mappedDistractor),
        score,
        isStudy: isStudyAllowedObject(mappedDistractor),
      };
    }

    const extra = IMAGENET_EXTRA_VI[raw] || IMAGENET_EXTRA_VI[spaced];
    if (extra) {
      return {
        category: extra.category,
        labelVi: extra.labelVi,
        score,
        isStudy: isStudyAllowedObject(extra.category),
      };
    }

    const cleanCat = spaced.slice(0, 48);
    return {
      category: cleanCat,
      labelVi: translateObjectLabelVi(cleanCat),
      score,
      isStudy: isStudyAllowedObject(cleanCat),
    };
  }

  return null;
}

/**
 * Prevents EfficientDet from misclassifying books, remotes, mice, laptops, bottles,
 * cups, handbags, or toys as "cell phone" when geometry mismatches AND there's no phone confirmation.
 */
export function pickBestObjectCategory(
  categories: { categoryName?: string; score?: number }[],
  normBox?: { width: number; height: number }
): { category: string; score: number } | null {
  if (!categories || categories.length === 0) return null;
  const sorted = categories
    .map((c) => ({
      category: normalizeObjectCategory(c.categoryName || 'object'),
      score: Number(c.score || 0),
    }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);

  if (sorted.length === 0) return null;
  const top = sorted[0];

  if (top.category === 'cell phone') {
    const area = normBox ? normBox.width * normBox.height : 0;
    const aspect = normBox ? normBox.width / Math.max(0.01, normBox.height) : 1;
    const geometryUnlikelyPhone = area > 0.36 || aspect > 2.4 || aspect < 0.28;
    const alt = sorted.find(
      (c) =>
        c.category !== 'cell phone' &&
        c.category !== 'person' &&
        (c.score >= top.score - 0.16 || (geometryUnlikelyPhone && c.score >= 0.2))
    );
    if (alt && (top.score < 0.52 || geometryUnlikelyPhone)) {
      return alt;
    }
  }

  return top;
}

/**
 * Combines COCO ObjectDetector output + ImageNet 1000-class ROI classification
 * + Hand grip geometry + Dual-Sided Phone Surface Analyzer (Front Screen & Back Camera/Case)
 * to accurately identify:
 *  - Pens, pencils, rulers, erasers, pencil cases, notebooks, calculators -> SAFE & FOCUSED
 *  - Smartphones (Front Screen & Rear Camera/Case) -> PHONE ALERT (with anti-pencil-case guard)
 *  - Almost ANY everyday object from 1000+ ImageNet classes
 */
export function resolveHybridObjectCategory(params: {
  cocoCategories: { categoryName?: string; score?: number }[];
  normBox: { x: number; y: number; width: number; height: number };
  imageNetCategories?: { categoryName?: string; score?: number }[];
  nearHandPinch?: boolean;
  phoneSurface?: PhoneSurfaceAnalysis;
}): {
  category: string;
  score: number;
  surfaceSide?: PhoneSurfaceSide;
  labelViOverride?: string;
  reclassifiedFrom?: string;
} | null {
  const { cocoCategories, normBox, imageNetCategories, nearHandPinch = false, phoneSurface } = params;
  const picked = pickBestObjectCategory(cocoCategories, normBox);
  if (!picked) return null;

  const cocoCat = normalizeObjectCategory(picked.category);
  const aspect = normBox.width / Math.max(0.01, normBox.height);
  const isSlenderShape = aspect >= 2.0 || aspect <= 0.46;
  const confusable = PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES.has(cocoCat);

  const rawCocoPhoneCat = cocoCategories.find(
    (c) => normalizeObjectCategory(c.categoryName || '') === 'cell phone'
  );
  const rawCocoPhoneScore = Number(rawCocoPhoneCat?.score || 0);

  const imgCats = imageNetCategories || [];
  let hasFrontImgPhone = false;
  let frontImgPhoneScore = 0;
  let hasRearImgPhone = false;
  let rearImgPhoneScore = 0;

  for (const c of imgCats.slice(0, 6)) {
    const nm = normalizeObjectCategory(c.categoryName || '').replace(/_/g, ' ').split(',')[0].trim();
    const sc = Number(c.score || 0);
    if (IMAGENET_FRONT_PHONE_CLUES.has(nm) && sc >= 0.08) {
      hasFrontImgPhone = true;
      frontImgPhoneScore = Math.max(frontImgPhoneScore, sc);
    }
    if (IMAGENET_REAR_PHONE_CLUES.has(nm) && sc >= 0.08) {
      hasRearImgPhone = true;
      rearImgPhoneScore = Math.max(rearImgPhoneScore, sc);
    }
  }

  // Strong stationery signal from ImageNet (protects pencil cases, notebooks, rulers, pens, calculators)
  const studyMatch = imgCats.length > 0 ? extractStudyItemFromImageNet(imgCats, confusable ? 0.08 : 0.13) : null;
  const isHardStationery =
    studyMatch &&
    ['pen', 'pencil', 'pencil case', 'pencil sharpener', 'eraser', 'ruler', 'notebook', 'binder', 'book', 'calculator'].includes(
      studyMatch.category
    );

  // 1. Protect genuine stationery against phone/remote misclassification unless strong rear camera bump + COCO phone override
  if (
    isHardStationery &&
    studyMatch &&
    (phoneSurface?.backScore || 0) < 0.66 &&
    rawCocoPhoneScore < 0.58 &&
    frontImgPhoneScore < 0.34
  ) {
    return {
      category: studyMatch.category,
      score: Number(Math.max(picked.score, Math.min(0.95, studyMatch.score * 1.45 + 0.38)).toFixed(3)),
      reclassifiedFrom: cocoCat !== studyMatch.category ? cocoCat : undefined,
    };
  }

  // 2. Dual-Sided Phone Recognition (Front Screen OR Back Camera Island / Protective Case)
  const backScore = phoneSurface?.backScore || 0;
  const frontScore = phoneSurface?.frontScore || 0;
  const phoneAspect = phoneSurface?.isPhoneAspect ?? (aspect >= 0.32 && aspect <= 0.88);

  // 2A. COCO spotted cell phone (even at low 0.14..0.35 score when corroborated by surface/ImageNet/hand)
  if (
    rawCocoPhoneScore >= 0.15 &&
    phoneAspect &&
    (rawCocoPhoneScore >= 0.34 ||
      hasFrontImgPhone ||
      hasRearImgPhone ||
      frontScore >= 0.38 ||
      backScore >= 0.40 ||
      nearHandPinch)
  ) {
    let side: PhoneSurfaceSide = phoneSurface?.surfaceSide || 'unknown';
    if (side === 'unknown') {
      if (hasRearImgPhone && backScore >= 0.25) side = 'back';
      else if (hasFrontImgPhone || frontScore >= 0.34) side = 'front';
    }
    const boosted = Math.max(
      rawCocoPhoneScore,
      side === 'back' ? 0.62 + backScore * 0.3 : 0.62 + frontScore * 0.3,
      hasFrontImgPhone ? 0.72 + frontImgPhoneScore * 0.22 : 0
    );
    return {
      category: 'cell phone',
      surfaceSide: side,
      labelViOverride: formatPhoneLabelWithSide(side, 'vi'),
      score: Number(Math.min(0.97, boosted).toFixed(3)),
      reclassifiedFrom: cocoCat !== 'cell phone' ? cocoCat : undefined,
    };
  }

  // 2B. COCO confused rear/front phone with 'remote', 'book', 'handbag', 'suitcase', 'tv', 'clock', 'mouse', 'scissors'
  const phoneConfusableCoco = new Set(['remote', 'book', 'handbag', 'suitcase', 'tv', 'clock', 'mouse', 'scissors']);
  if (phoneConfusableCoco.has(cocoCat) && phoneAspect && !isHardStationery) {
    const rearConfirmed =
      (backScore >= 0.48 && (nearHandPinch || hasRearImgPhone || cocoCat === 'remote')) || backScore >= 0.62;
    const frontConfirmed =
      (frontScore >= 0.50 && (nearHandPinch || hasFrontImgPhone || cocoCat === 'remote' || cocoCat === 'tv')) ||
      hasFrontImgPhone;

    if (rearConfirmed && backScore >= frontScore) {
      return {
        category: 'cell phone',
        surfaceSide: 'back',
        labelViOverride: formatPhoneLabelWithSide('back', 'vi'),
        score: Number(Math.min(0.94, Math.max(picked.score, 0.58 + backScore * 0.34)).toFixed(3)),
        reclassifiedFrom: cocoCat,
      };
    }
    if (frontConfirmed) {
      return {
        category: 'cell phone',
        surfaceSide: 'front',
        labelViOverride: formatPhoneLabelWithSide('front', 'vi'),
        score: Number(Math.min(0.94, Math.max(picked.score, 0.58 + frontScore * 0.34)).toFixed(3)),
        reclassifiedFrom: cocoCat,
      };
    }
  }

  // 3. Any study item detected in ImageNet inside this ROI
  if (studyMatch) {
    return {
      category: studyMatch.category,
      score: Number(Math.max(picked.score, Math.min(0.95, studyMatch.score * 1.45 + 0.35)).toFixed(3)),
      reclassifiedFrom: cocoCat !== studyMatch.category ? cocoCat : undefined,
    };
  }

  // 4. Slender pen/pencil affinity guard when ImageNet hints pen-like geometry or hand is holding it
  const hasPenAffinity = imgCats.some((c) => {
    const nm = normalizeObjectCategory(c.categoryName || '').replace(/_/g, ' ').split(',')[0].trim();
    return (IMAGENET_PEN_AFFINITY_CLUES.has(nm) || Boolean(mapImageNetToStudyCategory(nm))) && Number(c.score || 0) >= 0.08;
  });
  if (
    (cocoCat === 'toothbrush' || cocoCat === 'knife' || cocoCat === 'fork' || cocoCat === 'spoon' || cocoCat === 'baseball bat') &&
    (nearHandPinch || isSlenderShape || hasPenAffinity) &&
    !hasFrontImgPhone
  ) {
    return {
      category: 'pen',
      score: Number(Math.max(0.68, picked.score).toFixed(3)),
      reclassifiedFrom: cocoCat,
    };
  }

  // 5. Fallback hand-grip geometry guard for slender pen even if ImageClassifier not loaded
  if (
    nearHandPinch &&
    (cocoCat === 'toothbrush' ||
      ((cocoCat === 'knife' || cocoCat === 'fork' || cocoCat === 'spoon' || cocoCat === 'scissors') && picked.score < 0.72) ||
      (cocoCat === 'remote' && picked.score < 0.42 && isSlenderShape))
  ) {
    return {
      category: 'pen',
      score: Number(Math.max(0.64, picked.score).toFixed(3)),
      reclassifiedFrom: cocoCat,
    };
  }

  // 6. Universal ImageNet object upgrade when COCO is uncertain or misses the specific everyday item
  if (imgCats.length > 0 && cocoCat !== 'person') {
    const uni = extractUniversalImageNetObject(imgCats, 0.11, picked.score < 0.45 ? 0.22 : 0.46);
    if (uni && (picked.score < 0.45 || uni.score >= 0.48)) {
      return {
        category: uni.category,
        labelViOverride: uni.labelVi,
        score: Number(Math.max(picked.score, Math.min(0.94, uni.score * 1.2 + 0.36)).toFixed(3)),
        reclassifiedFrom: cocoCat !== uni.category ? cocoCat : undefined,
      };
    }
  }

  return picked;
}
