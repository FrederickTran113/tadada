import type { ObjectPrimaryGroup, ObjectRole } from '../types';
import type { PhoneSurfaceAnalysis, PhoneSurfaceSide } from './phoneSurfaceAnalyzer';

const COCO_VI_LABELS: Record<string, string> = {
  person: 'Người',
  // Study items (Dụng cụ học tập)
  pen: 'Bút bi',
  pencil: 'Bút chì',
  'marker pen': 'Bút lông',
  eraser: 'Cục tẩy',
  'pencil sharpener': 'Đồ gọt bút chì',
  'colored pencil': 'Bút màu',
  highlighter: 'Bút nhớ dòng',
  'correction pen': 'Bút xóa',
  ruler: 'Thước kẻ',
  book: 'Sách giáo khoa',
  notebook: 'Vở ghi',
  paper: 'Giấy trắng',
  dictionary: 'Từ điển',
  workbook: 'Sách bài tập',
  flashcard: 'Thẻ học tập',
  compass: 'Compa',
  protractor: 'Thước đo góc',
  'set square': 'Ê ke',
  'geometry set': 'Bộ thước hình học',
  computer: 'Máy tính',
  'stencil ruler': 'Thước vẽ hình',
  scissors: 'Kéo',
  glue: 'Keo dán',
  tape: 'Băng dính',
  stapler: 'Dập ghim',
  paperclip: 'Kẹp giấy',
  'pencil case': 'Hộp bút',
  backpack: 'Ba lô',
  'stationery set': 'Bộ dụng cụ học tập',
  'modeling clay': 'Đất nặn',
  laptop: 'Laptop',
  tablet: 'Máy tính bảng',
  calculator: 'Máy tính khoa học',
  'usb drive': 'USB',
  mouse: 'Chuột máy tính',
  keyboard: 'Bàn phím',
  monitor: 'Màn hình máy tính',
  binder: 'Bìa kẹp tài liệu',
  paintbrush: 'Cọ vẽ',
  magnifying_glass: 'Kính lúp',
  glasses: 'Kính mắt',

  // Decor items (Đồ trang trí - An toàn nền)
  'potted plant': 'Chậu cây',
  painting: 'Bức tranh',
  vase: 'Lọ hoa',
  candle: 'Nến trang trí',
  'figurine decor': 'Đồ trang trí',

  // Household items (Đồ gia dụng - An toàn nền / xét ngữ cảnh)
  chair: 'Ghế ngồi',
  couch: 'Ghế sofa',
  bed: 'Giường',
  'dining table': 'Bàn học / Bàn',
  'table lamp': 'Đèn bàn',
  clock: 'Đồng hồ treo tường',
  'wall clock': 'Đồng hồ treo tường',
  hourglass: 'Đồng hồ cát',
  bottle: 'Bình nước',
  cup: 'Cốc / Ly nước',
  bowl: 'Bát / Tô',
  fan: 'Quạt bàn',
  pillow: 'Gối tựa',
  router: 'Bộ phát Wi-Fi',
  umbrella: 'Ô / Dù',
  tv: 'Màn hình TV',
  microwave: 'Lò vi sóng',
  toaster: 'Máy nướng bánh',
  refrigerator: 'Tủ lạnh',
  sink: 'Bồn rửa',
  toilet: 'Thiết bị vệ sinh',

  // Distractor items (Vật dụng dễ gây mất tập trung)
  'cell phone': 'Điện thoại',
  'game console': 'Máy chơi game',
  joystick: 'Máy chơi game',
  'wireless earbuds': 'Tai nghe không dây',
  headphones: 'Tai nghe chụp tai',
  smartwatch: 'Đồng hồ thông minh',
  watch: 'Đồng hồ thông minh',
  'music player': 'Máy nghe nhạc',
  'rubik cube': 'Khối Rubik',
  'toy car': 'Xe đồ chơi',
  'toy figure': 'Mô hình đồ chơi',
  'fidget spinner': 'Con quay Fidget',
  'pop it': 'Đồ chơi Pop It',
  'playing cards': 'Bộ bài',
  teddy: 'Thú nhồi bông',
  'teddy bear': 'Thú nhồi bông',
  slime: 'Đồ chơi Slime',
  'puzzle toy': 'Đồ chơi xếp hình',
  'snack packet': 'Bánh snack',
  candy: 'Kẹo',
  chocolate: 'Sô cô la',
  'soda bottle': 'Nước ngọt',
  'milk tea': 'Trà sữa',
  'instant noodles': 'Mì ăn liền',
  magazine: 'Tạp chí giải trí',
  'comic book': 'Truyện tranh',
  novel: 'Tiểu thuyết',
  'makeup mirror': 'Gương trang điểm',
  cosmetic: 'Đồ trang điểm',
  'hand mirror': 'Gương cầm tay',

  // Other everyday COCO objects
  remote: 'Điều khiển từ xa',
  camera: 'Máy ảnh',
  speaker: 'Loa',
  microphone: 'Micro',
  wallet: 'Ví cầm tay',
  handbag: 'Túi xách',
  suitcase: 'Vali',
  'hair drier': 'Máy sấy / Làm đẹp',
  toothbrush: 'Bàn chải cá nhân',
  'sports ball': 'Bóng thể thao',
  frisbee: 'Đĩa bay đồ chơi',
  kite: 'Diều đồ chơi',
  skateboard: 'Ván trượt',
  'tennis racket': 'Vợt thể thao',
  apple: 'Quả táo',
  banana: 'Chuối',
  orange: 'Cam',
  sandwich: 'Bánh mì',
  'hot dog': 'Xúc xích',
  pizza: 'Bánh Pizza',
  donut: 'Bánh Donut',
  cake: 'Bánh ngọt',
  cat: 'Mèo',
  dog: 'Chó',
  bird: 'Chim',
  hat: 'Mũ / Nón',
  shoe: 'Giày / Dép',
  sunglasses: 'Kính râm',
};

/**
 * Extra ImageNet-1000 mappings covering small stationery, decor, household, and distractor items.
 */
const IMAGENET_EXTRA_VI: Record<string, { category: string; labelVi: string }> = {
  // Decor & Paintings & Plants
  flowerpot: { category: 'potted plant', labelVi: 'Chậu cây' },
  pot: { category: 'potted plant', labelVi: 'Chậu cây' },
  daisy: { category: 'potted plant', labelVi: 'Chậu cây / Hoa' },
  vase: { category: 'vase', labelVi: 'Lọ hoa' },
  'picture frame': { category: 'painting', labelVi: 'Bức tranh' },
  frame: { category: 'painting', labelVi: 'Bức tranh' },
  jigsaw: { category: 'puzzle toy', labelVi: 'Đồ chơi xếp hình' },
  'jigsaw puzzle': { category: 'puzzle toy', labelVi: 'Đồ chơi xếp hình' },
  candle: { category: 'candle', labelVi: 'Nến trang trí' },

  // Household items
  'table lamp': { category: 'table lamp', labelVi: 'Đèn bàn' },
  lampshade: { category: 'table lamp', labelVi: 'Đèn bàn' },
  'analog clock': { category: 'wall clock', labelVi: 'Đồng hồ treo tường' },
  'wall clock': { category: 'wall clock', labelVi: 'Đồng hồ treo tường' },
  hourglass: { category: 'hourglass', labelVi: 'Đồng hồ cát' },
  'water bottle': { category: 'bottle', labelVi: 'Bình nước' },
  'water jug': { category: 'bottle', labelVi: 'Bình nước' },
  'coffee mug': { category: 'cup', labelVi: 'Cốc / Ly nước' },
  'measuring cup': { category: 'cup', labelVi: 'Cốc chia vạch' },
  'folding chair': { category: 'chair', labelVi: 'Ghế ngồi' },
  'rocking chair': { category: 'chair', labelVi: 'Ghế ngồi' },
  'barber chair': { category: 'chair', labelVi: 'Ghế xoay' },
  'studio couch': { category: 'couch', labelVi: 'Ghế sofa' },
  'electric fan': { category: 'fan', labelVi: 'Quạt bàn' },
  fan: { category: 'fan', labelVi: 'Quạt bàn' },
  pillow: { category: 'pillow', labelVi: 'Gối tựa' },
  modem: { category: 'router', labelVi: 'Bộ phát Wi-Fi' },

  // Study tools (including small items)
  ballpoint: { category: 'pen', labelVi: 'Bút bi' },
  'ballpoint pen': { category: 'pen', labelVi: 'Bút bi' },
  ballpen: { category: 'pen', labelVi: 'Bút bi' },
  'fountain pen': { category: 'pen', labelVi: 'Bút bi / Bút mực' },
  quill: { category: 'pencil', labelVi: 'Bút chì / Bút viết' },
  'rubber eraser': { category: 'eraser', labelVi: 'Cục tẩy' },
  'pencil sharpener': { category: 'pencil sharpener', labelVi: 'Đồ gọt bút chì' },
  'pencil box': { category: 'pencil case', labelVi: 'Hộp bút' },
  'pencil case': { category: 'pencil case', labelVi: 'Hộp bút' },
  rule: { category: 'ruler', labelVi: 'Thước kẻ' },
  'slide rule': { category: 'ruler', labelVi: 'Thước kẻ' },
  protractor: { category: 'protractor', labelVi: 'Thước đo góc' },
  'magnetic compass': { category: 'compass', labelVi: 'Compa' },
  notebook: { category: 'notebook', labelVi: 'Vở ghi' },
  binder: { category: 'workbook', labelVi: 'Sách bài tập / Bìa kẹp' },
  'ring-binder': { category: 'workbook', labelVi: 'Sách bài tập / Bìa kẹp' },
  'book jacket': { category: 'book', labelVi: 'Sách giáo khoa' },
  bookcase: { category: 'book', labelVi: 'Sách giáo khoa' },
  envelope: { category: 'paper', labelVi: 'Giấy trắng' },
  'crossword puzzle': { category: 'workbook', labelVi: 'Sách bài tập' },
  abacus: { category: 'calculator', labelVi: 'Máy tính khoa học' },
  paintbrush: { category: 'colored pencil', labelVi: 'Bút lông / Cọ vẽ' },
  'desktop computer': { category: 'computer', labelVi: 'Máy tính' },
  monitor: { category: 'monitor', labelVi: 'Màn hình máy tính' },
  screen: { category: 'computer', labelVi: 'Máy tính' },
  'computer keyboard': { category: 'keyboard', labelVi: 'Bàn phím' },
  'typewriter keyboard': { category: 'keyboard', labelVi: 'Bàn phím' },
  laptop: { category: 'laptop', labelVi: 'Laptop' },
  'hard disc': { category: 'usb drive', labelVi: 'USB / Ổ cứng' },
  'memory stick': { category: 'usb drive', labelVi: 'USB' },
  mailbag: { category: 'backpack', labelVi: 'Ba lô' },
  backpack: { category: 'backpack', labelVi: 'Ba lô' },
  loupe: { category: 'magnifying_glass', labelVi: 'Kính lúp' },

  // Distractor items (exact requested list)
  'cellular telephone': { category: 'cell phone', labelVi: 'Điện thoại' },
  'dial telephone': { category: 'cell phone', labelVi: 'Điện thoại' },
  'pay-phone': { category: 'cell phone', labelVi: 'Điện thoại' },
  'hand-held computer': { category: 'tablet', labelVi: 'Máy tính bảng' },
  'handheld computer': { category: 'tablet', labelVi: 'Máy tính bảng' },
  ipod: { category: 'music player', labelVi: 'Máy nghe nhạc' },
  'tape player': { category: 'music player', labelVi: 'Máy nghe nhạc' },
  'cd player': { category: 'music player', labelVi: 'Máy nghe nhạc' },
  joystick: { category: 'game console', labelVi: 'Máy chơi game' },
  'digital watch': { category: 'smartwatch', labelVi: 'Đồng hồ thông minh' },
  stopwatch: { category: 'smartwatch', labelVi: 'Đồng hồ thông minh' },
  stethoscope: { category: 'headphones', labelVi: 'Tai nghe chụp tai' },
  'comic book': { category: 'comic book', labelVi: 'Truyện tranh' },
  packet: { category: 'snack packet', labelVi: 'Bánh snack' },
  'pop bottle': { category: 'soda bottle', labelVi: 'Nước ngọt' },
  'beer bottle': { category: 'soda bottle', labelVi: 'Nước ngọt / Chai' },
  'chocolate sauce': { category: 'chocolate', labelVi: 'Sô cô la' },
  ice_cream: { category: 'candy', labelVi: 'Kẹo / Kem' },
  'soup bowl': { category: 'instant noodles', labelVi: 'Mì ăn liền' },
  'hot pot': { category: 'instant noodles', labelVi: 'Mì ăn liền' },
  lipstick: { category: 'cosmetic', labelVi: 'Đồ trang điểm' },
  'face powder': { category: 'makeup mirror', labelVi: 'Gương trang điểm' },
  perfume: { category: 'cosmetic', labelVi: 'Đồ trang điểm' },
  lotion: { category: 'cosmetic', labelVi: 'Đồ trang điểm' },
  'hair spray': { category: 'cosmetic', labelVi: 'Đồ trang điểm' },
  sunscreen: { category: 'cosmetic', labelVi: 'Đồ trang điểm' },
  'hair slide': { category: 'cosmetic', labelVi: 'Đồ trang điểm / Kẹp tóc' },
  'sports car': { category: 'toy car', labelVi: 'Xe đồ chơi' },
  racer: { category: 'toy car', labelVi: 'Xe đồ chơi' },
  convertible: { category: 'toy car', labelVi: 'Xe đồ chơi' },
  minivan: { category: 'toy car', labelVi: 'Xe đồ chơi' },
  loudspeaker: { category: 'speaker', labelVi: 'Loa' },
  radio: { category: 'music player', labelVi: 'Máy nghe nhạc' },
  wallet: { category: 'wallet', labelVi: 'Ví cầm tay' },
  purse: { category: 'cosmetic', labelVi: 'Túi đồ trang điểm' },
  lighter: { category: 'fidget spinner', labelVi: 'Vật nhỏ / Đồ chơi cầm tay' },
};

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
 * 1. Explicit Study Tools (Dụng cụ học tập -> Luôn an toàn & tập trung)
 */
export const STUDY_TOOL_CATEGORIES = new Set([
  'person',
  'pen',
  'pencil',
  'marker pen',
  'eraser',
  'pencil sharpener',
  'colored pencil',
  'highlighter',
  'correction pen',
  'ruler',
  'book',
  'notebook',
  'paper',
  'dictionary',
  'workbook',
  'flashcard',
  'compass',
  'protractor',
  'set square',
  'geometry set',
  'computer',
  'stencil ruler',
  'scissors',
  'glue',
  'tape',
  'stapler',
  'paperclip',
  'pencil case',
  'backpack',
  'stationery set',
  'modeling clay',
  'calculator',
  'usb drive',
  'mouse',
  'keyboard',
  'monitor',
  'binder',
  'paintbrush',
  'magnifying_glass',
  'glasses',
]);

/**
 * 2. Dual-Purpose Tech Devices evaluated by Background Bot context (Laptop, Máy tính bảng)
 */
export const AMBIGUOUS_STUDY_OR_DISTRACTOR_CATEGORIES = new Set(['laptop', 'tablet']);

/**
 * 3. Background Decor (Đồ trang trí -> KHÔNG phải vật gây mất tập trung)
 */
export const DECOR_CATEGORIES = new Set([
  'potted plant',
  'painting',
  'vase',
  'candle',
  'figurine decor',
]);

/**
 * 4. Background Household Furniture & Utility (Đồ gia dụng -> KHÔNG gây mất tập trung khi không lạm dụng)
 */
export const HOUSEHOLD_CATEGORIES = new Set([
  'chair',
  'couch',
  'bed',
  'dining table',
  'table lamp',
  'clock',
  'wall clock',
  'hourglass',
  'bottle',
  'cup',
  'bowl',
  'fan',
  'pillow',
  'router',
  'umbrella',
  'tv',
  'microwave',
  'toaster',
  'refrigerator',
  'sink',
  'toilet',
]);

/**
 * 5. Explicit Distractor Items (Vật dụng dễ gây mất tập trung)
 */
export const EXPLICIT_DISTRACTOR_CATEGORIES = new Set([
  'cell phone',
  'game console',
  'joystick',
  'wireless earbuds',
  'headphones',
  'smartwatch',
  'watch',
  'music player',
  'rubik cube',
  'toy car',
  'toy figure',
  'fidget spinner',
  'pop it',
  'playing cards',
  'teddy',
  'teddy bear',
  'slime',
  'puzzle toy',
  'snack packet',
  'candy',
  'chocolate',
  'soda bottle',
  'milk tea',
  'instant noodles',
  'magazine',
  'comic book',
  'novel',
  'makeup mirror',
  'cosmetic',
  'hand mirror',
  'hair drier',
  'remote',
  'apple',
  'banana',
  'orange',
  'sandwich',
  'hot dog',
  'pizza',
  'donut',
  'cake',
  'sports ball',
  'frisbee',
  'kite',
  'skateboard',
  'tennis racket',
]);

export const STUDY_ALLOWED_CATEGORIES = new Set([
  ...STUDY_TOOL_CATEGORIES,
  ...AMBIGUOUS_STUDY_OR_DISTRACTOR_CATEGORIES,
  ...DECOR_CATEGORIES,
  ...HOUSEHOLD_CATEGORIES,
]);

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
  'bottle',
  'cup',
  'bowl',
  'car',
  'truck',
  'teddy bear',
  'potted plant',
  'vase',
]);

export const PEN_CONFUSABLE_COCO_CATEGORIES = PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES;

const IMAGENET_TO_STUDY_CATEGORY: Record<string, string> = {
  ballpoint: 'pen',
  'ballpoint pen': 'pen',
  ballpen: 'pen',
  biro: 'pen',
  'fountain pen': 'pen',
  quill: 'pencil',
  'quill pen': 'pencil',
  'pencil box': 'pencil case',
  'pencil case': 'pencil case',
  'pencil sharpener': 'pencil sharpener',
  'rubber eraser': 'eraser',
  rule: 'ruler',
  'slide rule': 'ruler',
  ruler: 'ruler',
  protractor: 'protractor',
  'magnetic compass': 'compass',
  notebook: 'notebook',
  binder: 'workbook',
  'ring-binder': 'workbook',
  'book jacket': 'book',
  'crossword puzzle': 'workbook',
  bookcase: 'book',
  envelope: 'paper',
  paintbrush: 'colored pencil',
  abacus: 'calculator',
  laptop: 'laptop',
  'desktop computer': 'computer',
  'computer keyboard': 'keyboard',
  'typewriter keyboard': 'keyboard',
  mouse: 'mouse',
  monitor: 'monitor',
  screen: 'computer',
  'hard disc': 'usb drive',
  'memory stick': 'usb drive',
  backpack: 'backpack',
  mailbag: 'backpack',
  sunglass: 'glasses',
  sunglasses: 'glasses',
  loupe: 'magnifying_glass',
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
  'lighter',
  'digital clock',
  'soap dispenser',
]);

export const PRIMARY_GROUP_LABELS: Record<ObjectPrimaryGroup, { vi: string; en: string }> = {
  study_tool: { vi: 'Vật dụng học tập', en: 'Study Tools' },
  decor: { vi: 'Đồ trang trí / Gia dụng an toàn', en: 'Safe Decor / Household' },
  distractor: { vi: 'Vật gây mất tập trung', en: 'Distractors' },
};

export function getObjectRole(category: string): ObjectRole {
  const norm = normalizeObjectCategory(category);
  if (STUDY_TOOL_CATEGORIES.has(norm)) return 'study';
  if (AMBIGUOUS_STUDY_OR_DISTRACTOR_CATEGORIES.has(norm)) return 'ambiguous';
  if (DECOR_CATEGORIES.has(norm)) return 'decor';
  if (HOUSEHOLD_CATEGORIES.has(norm)) return 'household';
  if (EXPLICIT_DISTRACTOR_CATEGORIES.has(norm)) return 'distractor';
  return 'distractor';
}

export function getPrimaryObjectCategoryGroup(category: string): ObjectPrimaryGroup {
  const role = getObjectRole(category);
  if (role === 'study' || role === 'ambiguous') return 'study_tool';
  if (role === 'decor' || role === 'household') return 'decor';
  return 'distractor';
}

export function getPrimaryGroupLabelVi(group: ObjectPrimaryGroup, lang: 'vi' | 'en' = 'vi'): string {
  return PRIMARY_GROUP_LABELS[group]?.[lang] || PRIMARY_GROUP_LABELS.study_tool[lang];
}

export interface ObjectClassificationMetadata {
  category: string;
  labelVi: string;
  primaryGroup: ObjectPrimaryGroup;
  subRole: ObjectRole;
  primaryGroupLabelVi: string;
  subRoleLabelVi: string;
  isInherentlySafe: boolean;
  roleDescriptionVi: string;
}

export function getObjectClassificationMetadata(
  category: string,
  lang: 'vi' | 'en' = 'vi'
): ObjectClassificationMetadata {
  const norm = normalizeObjectCategory(category);
  const labelVi = translateObjectLabelVi(norm);
  const subRole = getObjectRole(norm);
  const primaryGroup = getPrimaryObjectCategoryGroup(norm);
  const primaryGroupLabelVi = getPrimaryGroupLabelVi(primaryGroup, lang);

  let subRoleLabelVi: string;
  let roleDescriptionVi: string;

  if (subRole === 'study') {
    subRoleLabelVi = lang === 'en' ? 'Core Study Stationery / Tech' : 'Dụng cụ học tập cốt lõi';
    roleDescriptionVi =
      lang === 'en'
        ? 'Dedicated learning supply (pen, book, notebook, ruler, calculator, USB, backpack, etc.). Always safe.'
        : 'Đồ dùng phục vụ trực tiếp việc học (bút, sách, vở, thước, máy tính khoa học, USB, ba lô...). Luôn an toàn.';
  } else if (subRole === 'ambiguous') {
    subRoleLabelVi = lang === 'en' ? 'Dual-Use Tech (Laptop / Tablet)' : 'Thiết bị đa năng (Laptop / Máy tính bảng)';
    roleDescriptionVi =
      lang === 'en'
        ? 'Safe for study when paired with study tools or upright focus; distracting only if held casually for entertainment.'
        : 'An toàn khi học cùng sách vở/tư thế tập trung; chỉ tính mất tập trung khi cầm giải trí, không kèm học cụ.';
  } else if (subRole === 'decor') {
    subRoleLabelVi = lang === 'en' ? 'Room Decor (Plant / Art)' : 'Đồ trang trí (Chậu cây / Bức tranh / Lọ hoa)';
    roleDescriptionVi =
      lang === 'en'
        ? 'Static room decoration such as potted plants, wall paintings, vases, or candles. Never triggers false distraction.'
        : 'Vật trang trí không gian như chậu cây, bức tranh, lọ hoa, nến. Không bao giờ báo nhầm mất tập trung.';
  } else if (subRole === 'household') {
    subRoleLabelVi = lang === 'en' ? 'Safe Household Utility' : 'Đồ gia dụng an toàn';
    roleDescriptionVi =
      lang === 'en'
        ? 'Household utility (lamp, chair, table, water cup/bottle, wall clock, fan, TV). Safe unless student stares at TV for entertainment.'
        : 'Đồ gia dụng sinh hoạt (đèn bàn, ghế, bàn, bình/cốc nước, đồng hồ, quạt, TV). An toàn trừ khi nhìn TV giải trí.';
  } else {
    subRoleLabelVi = lang === 'en' ? 'Entertainment / Non-Study Distractor' : 'Vật dễ gây mất tập trung';
    roleDescriptionVi =
      lang === 'en'
        ? 'Distractor item (phone, earbuds, game console, toys, snacks, comics, makeup mirror). Check active usage or shelf-background state.'
        : 'Vật giải trí hoặc ăn vặt (điện thoại, tai nghe, đồ chơi, snack, truyện, gương). Cần xét có đang cầm/dùng hay để nền.';
  }

  return {
    category: norm,
    labelVi,
    primaryGroup,
    subRole,
    primaryGroupLabelVi,
    subRoleLabelVi,
    isInherentlySafe: primaryGroup !== 'distractor',
    roleDescriptionVi,
  };
}

export function buildObjectClassifierPromptGuide(): string {
  return [
    'Phân loại 3 nhóm chính trong FocusChange AI:',
    '1) study_tool (Vật dụng học tập):',
    '   - Dụng cụ học tập cốt lõi (subRole=study): Bút bi, Bút chì, Bút lông, Cục tẩy, Đồ gọt bút chì, Bút màu, Bút nhớ dòng, Bút xóa, Thước kẻ, Sách giáo khoa, Vở ghi, Giấy trắng, Từ điển, Sách bài tập, Thẻ học tập, Compa, Thước đo góc, Ê ke, Bộ thước hình học, Máy tính, Thước vẽ hình, Kéo, Keo dán, Băng dính, Dập ghim, Kẹp giấy, Hộp bút, Ba lô, Bộ dụng cụ học tập, Đất nặn, Máy tính khoa học, USB, Chuột máy tính.',
    '   - Thiết bị đa năng (subRole=ambiguous): Laptop, Máy tính bảng — là study_tool khi học sinh đang học/ghi chép hoặc đặt cạnh sách vở; chỉ chuyển thành distractor nếu cầm ngang/đưa sát mặt để giải trí và không có dụng cụ học tập xung quanh.',
    '2) decor (Đồ trang trí / Gia dụng an toàn):',
    '   - Đồ trang trí (subRole=decor): Chậu cây, Bức tranh, Lọ hoa, Nến trang trí — luôn an toàn nền.',
    '   - Đồ gia dụng an toàn (subRole=household): Đèn bàn, Ghế, Bàn học, Bình/Cốc nước, Đồng hồ treo tường, Quạt, TV — an toàn (trừ khi TV đang bị nhìn chằm chằm giải trí mà không có học cụ).',
    '3) distractor (Vật gây mất tập trung):',
    '   - Điện thoại, Máy chơi game, Tai nghe không dây, Tai nghe chụp tai, Đồng hồ thông minh, Máy nghe nhạc, Khối Rubik, Xe đồ chơi, Mô hình đồ chơi, Con quay Fidget, Pop It, Bộ bài, Thú nhồi bông, Slime, Đồ chơi xếp hình, Bánh snack, Kẹo, Sô cô la, Nước ngọt, Trà sữa, Mì ăn liền, Tạp chí giải trí, Truyện tranh, Tiểu thuyết, Gương trang điểm, Đồ trang điểm, Gương cầm tay.',
    '   - Ngoại lệ thông minh: Đồng hồ thông minh đeo trên cổ tay nhưng học sinh KHÔNG nhìn/không chạm vẫn an toàn (isDistractor=false); đồ chơi/thú nhồi bông đặt yên trên kệ nền phía sau (không cầm, không nhìn) không tính mất tập trung (primaryGroup=decor, isDistractor=false).',
  ].join('\n');
}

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
  const norm = normalizeObjectCategory(category);
  return (
    STUDY_TOOL_CATEGORIES.has(norm) ||
    AMBIGUOUS_STUDY_OR_DISTRACTOR_CATEGORIES.has(norm) ||
    DECOR_CATEGORIES.has(norm) ||
    HOUSEHOLD_CATEGORIES.has(norm)
  );
}

export function isDistractorObject(category: string): boolean {
  return !isStudyAllowedObject(category);
}

export function getDistractorGroupVi(category: string, lang: 'vi' | 'en' = 'vi'): string {
  const norm = normalizeObjectCategory(category);
  const role = getObjectRole(norm);
  if (role === 'study') {
    return lang === 'en' ? 'Study Tool (Safe · Focused)' : 'Vật dụng học tập (An toàn · Tập trung)';
  }
  if (role === 'decor') {
    return lang === 'en' ? 'Decor Item (Safe Background)' : 'Đồ trang trí (An toàn nền)';
  }
  if (role === 'household') {
    return lang === 'en' ? 'Household Item (Safe)' : 'Đồ gia dụng an toàn';
  }
  if (role === 'ambiguous') {
    return lang === 'en' ? 'Dual-Use Tech (Context Check)' : 'Thiết bị đa năng (Xét ngữ cảnh)';
  }
  if (['cell phone', 'game console', 'joystick', 'wireless earbuds', 'headphones', 'smartwatch', 'watch', 'music player'].includes(norm)) {
    return lang === 'en' ? 'Entertainment Tech / Phone' : 'Thiết bị giải trí / Điện thoại';
  }
  if (['rubik cube', 'toy car', 'toy figure', 'fidget spinner', 'pop it', 'playing cards', 'teddy', 'teddy bear', 'slime', 'puzzle toy', 'sports ball', 'frisbee'].includes(norm)) {
    return lang === 'en' ? 'Toys / Play Distractor' : 'Đồ chơi gây mất tập trung';
  }
  if (['snack packet', 'candy', 'chocolate', 'soda bottle', 'milk tea', 'instant noodles', 'apple', 'banana', 'orange', 'pizza', 'donut', 'cake', 'sandwich'].includes(norm)) {
    return lang === 'en' ? 'Food / Snacks' : 'Đồ ăn vặt / Nước ngọt';
  }
  if (['magazine', 'comic book', 'novel'].includes(norm)) {
    return lang === 'en' ? 'Leisure Reading' : 'Truyện / Tạp chí giải trí';
  }
  if (['makeup mirror', 'cosmetic', 'hand mirror', 'hair drier'].includes(norm)) {
    return lang === 'en' ? 'Mirror / Cosmetics' : 'Gương / Đồ trang điểm';
  }
  return lang === 'en' ? 'Other Distractor' : 'Vật gây mất tập trung';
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

export function mapImageNetToMappedItem(rawCategory: string): { category: string; labelVi: string } | null {
  const norm = normalizeObjectCategory(rawCategory).replace(/_/g, ' ').split(',')[0].trim();
  if (IMAGENET_EXTRA_VI[norm]) return IMAGENET_EXTRA_VI[norm];
  const underscore = norm.replace(/ /g, '_');
  if (IMAGENET_EXTRA_VI[underscore]) return IMAGENET_EXTRA_VI[underscore];
  return null;
}

export function extractStudyItemFromImageNet(
  categories: { categoryName?: string; score?: number }[],
  minScore = 0.10
): { category: string; score: number } | null {
  if (!categories || categories.length === 0) return null;

  let bestDistractorScore = 0;
  let bestStudy: { category: string; score: number } | null = null;

  for (const c of categories.slice(0, 6)) {
    const raw = c.categoryName || '';
    const score = Number(c.score || 0);
    if (score <= 0) continue;

    const mapped = mapImageNetToMappedItem(raw);
    if (mapped && getObjectRole(mapped.category) === 'distractor' && score > bestDistractorScore) {
      bestDistractorScore = score;
    }

    const studyHit = mapImageNetToStudyCategory(raw);
    if (studyHit && score >= minScore && (!bestStudy || score > bestStudy.score)) {
      bestStudy = { category: studyHit, score };
    }
  }

  if (!bestStudy) return null;
  if (bestDistractorScore >= bestStudy.score * 1.4 && bestDistractorScore >= 0.28) {
    return null;
  }
  return bestStudy;
}

export function extractUniversalImageNetObject(
  categories: { categoryName?: string; score?: number }[],
  minStudyScore = 0.10,
  minGeneralScore = 0.20,
  normBox?: { x: number; y: number; width: number; height: number }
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

  const area = normBox ? normBox.width * normBox.height : 0.2;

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

    // Wall art / framed painting heuristic when rectangular upper background frame appears
    if (
      (spaced.includes('frame') || spaced.includes('altar') || spaced.includes('brass')) &&
      normBox &&
      normBox.y < 0.52
    ) {
      return {
        category: 'painting',
        labelVi: 'Bức tranh',
        score,
        isStudy: true,
      };
    }

    const extra = IMAGENET_EXTRA_VI[raw] || IMAGENET_EXTRA_VI[spaced];
    if (extra) {
      // Distinguish real full-sized cars outdoors vs small toy cars inside a desk/hand ROI
      if (extra.category === 'toy car' && area > 0.48) {
        continue;
      }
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

  let cocoCat = normalizeObjectCategory(picked.category);
  const aspect = normBox.width / Math.max(0.01, normBox.height);
  const area = normBox.width * normBox.height;
  const isSlenderShape = aspect >= 1.9 || aspect <= 0.48;
  const confusable = PEN_OR_PHONE_CONFUSABLE_COCO_CATEGORIES.has(cocoCat);

  // Small COCO 'car' / 'truck' inside classroom desk or hand is a Toy Car (Xe đồ chơi)
  if ((cocoCat === 'car' || cocoCat === 'truck') && (nearHandPinch || area < 0.25)) {
    cocoCat = 'toy car';
  }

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

  // 1. Protect genuine study stationery (including small erasers, sharpeners, USBs, rulers, pencil cases)
  const studyMatch = imgCats.length > 0 ? extractStudyItemFromImageNet(imgCats, confusable ? 0.08 : 0.12) : null;
  const isHardStationery =
    studyMatch &&
    STUDY_TOOL_CATEGORIES.has(studyMatch.category);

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

  if (
    rawCocoPhoneScore >= 0.14 &&
    phoneAspect &&
    (rawCocoPhoneScore >= 0.32 ||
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

  // 3. Large tablet check: COCO 'tv' or 'book' or 'laptop' that ImageNet identifies as hand-held tablet
  const tabletHit = imgCats.some((c) => {
    const nm = normalizeObjectCategory(c.categoryName || '').replace(/_/g, ' ').split(',')[0].trim();
    return (nm === 'hand-held computer' || nm === 'handheld computer' || nm === 'ipod') && Number(c.score || 0) >= 0.14;
  });
  if (tabletHit && area >= 0.045) {
    return {
      category: 'tablet',
      labelViOverride: 'Máy tính bảng',
      score: Number(Math.max(0.7, picked.score).toFixed(3)),
      reclassifiedFrom: cocoCat,
    };
  }

  // 4. Slender pen/pencil affinity guard (protects small pens/pencils/rulers from toothbrush/knife/fork/spoon mistakes)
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
      score: Number(Math.max(0.7, picked.score).toFixed(3)),
      reclassifiedFrom: cocoCat,
    };
  }

  if (
    nearHandPinch &&
    (cocoCat === 'toothbrush' ||
      ((cocoCat === 'knife' || cocoCat === 'fork' || cocoCat === 'spoon' || cocoCat === 'scissors') && picked.score < 0.72) ||
      (cocoCat === 'remote' && picked.score < 0.42 && isSlenderShape))
  ) {
    return {
      category: 'pen',
      score: Number(Math.max(0.66, picked.score).toFixed(3)),
      reclassifiedFrom: cocoCat,
    };
  }

  // 5. Universal ImageNet refinement (decor/paintings/plants, snacks/comic books, small stationery, gadgets)
  if (imgCats.length > 0 && cocoCat !== 'person') {
    const uni = extractUniversalImageNetObject(imgCats, 0.10, picked.score < 0.45 ? 0.19 : 0.42, normBox);
    if (uni && (picked.score < 0.45 || uni.score >= 0.44 || (cocoCat === 'book' && ['comic book', 'magazine', 'novel', 'workbook', 'notebook'].includes(uni.category)))) {
      return {
        category: uni.category,
        labelViOverride: uni.labelVi,
        score: Number(Math.max(picked.score, Math.min(0.94, uni.score * 1.2 + 0.36)).toFixed(3)),
        reclassifiedFrom: cocoCat !== uni.category ? cocoCat : undefined,
      };
    }
  }

  return {
    category: cocoCat,
    score: picked.score,
  };
}
