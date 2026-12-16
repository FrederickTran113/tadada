// ============================================================================
// KHO NẠP & QUẢN LÝ MÔ HÌNH MEDIAPIPE (AI MODEL REGISTRY)
// Gồm các phần:
//   PHẦN 1: Đường dẫn WASM, URL các mô hình và biến cache dùng chung
//   PHẦN 2: Nhóm nạp mô hình chế độ Ảnh tĩnh (IMAGE) cho Chatbox phân tích
//   PHẦN 3: Nhóm nạp mô hình chế độ Video (VIDEO) & Nạp sẵn chạy nền (Prewarm)
// ============================================================================

import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  ImageClassifier,
  ObjectDetector,
} from '@mediapipe/tasks-vision';

// ----------------------------------------------------------------------------
// PHẦN 1: ĐƯỜNG DẪN WASM, URL MÔ HÌNH & BIẾN CACHE DÙNG CHUNG
// ----------------------------------------------------------------------------

// Mục 1.1: Thư mục WASM cục bộ và danh sách mô hình chuẩn từ MediaPipe
const WASM_BASE = '/wasm';

const FACE_LANDMARKER_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const OBJECT_DETECTOR_URLS = [
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/latest/efficientdet_lite2.tflite',
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/latest/efficientdet_lite0.tflite',
];
const HAND_LANDMARKER_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const IMAGE_CLASSIFIER_URLS = [
  'https://storage.googleapis.com/mediapipe-models/image_classifier/efficientnet_lite2/float32/1/efficientnet_lite2.tflite',
  'https://storage.googleapis.com/mediapipe-models/image_classifier/efficientnet_lite0/float32/1/efficientnet_lite0.tflite',
];

type VisionFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

// Mục 1.2: Các biến cache singleton cho chế độ IMAGE và VIDEO
let sharedFilesetPromise: Promise<VisionFileset> | null = null;

let imageDetectorPromise: Promise<ObjectDetector> | null = null;
let imageClassifierPromise: Promise<ImageClassifier | null> | null = null;
let imageHandLandmarkerPromise: Promise<HandLandmarker | null> | null = null;

// Cache các thực thể VIDEO dùng lại để bật camera tức thì và nạp sẵn chạy nền
let videoFaceCache: { key: string; promise: Promise<FaceLandmarker> } | null = null;
let videoObjectCache: { key: string; promise: Promise<ObjectDetector | null> } | null = null;
let videoHandCache: { key: string; promise: Promise<HandLandmarker | null> } | null = null;
let videoClassifierCache: { key: string; promise: Promise<ImageClassifier | null> } | null = null;
let prewarmPromise: { key: string; promise: Promise<void> } | null = null;

/** Khởi tạo và dùng chung bộ runtime WASM MediaPipe Vision */
export async function getVisionFileset(): Promise<VisionFileset> {
  if (!sharedFilesetPromise) {
    sharedFilesetPromise = FilesetResolver.forVisionTasks(WASM_BASE);
  }
  try {
    return await sharedFilesetPromise;
  } catch (err) {
    sharedFilesetPromise = null;
    throw err;
  }
}

// ----------------------------------------------------------------------------
// PHẦN 2: NHÓM NẠP MÔ HÌNH CHẾ ĐỘ ẢNH TĨNH (IMAGE) CHO CHATBOX PHÂN TÍCH
// ----------------------------------------------------------------------------

// Mục 2.1: Mô hình phát hiện vật thể trên ảnh tải lên (ưu tiên GPU, dự phòng CPU & bản nhẹ)
/** Nạp ObjectDetector chạy chế độ IMAGE (tái sử dụng theo singleton) */
export async function getImageObjectDetector(): Promise<ObjectDetector> {
  if (imageDetectorPromise) return imageDetectorPromise;

  imageDetectorPromise = (async () => {
    const fileset = await getVisionFileset();
    for (const modelAssetPath of OBJECT_DETECTOR_URLS) {
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          return await ObjectDetector.createFromOptions(fileset, {
            baseOptions: { modelAssetPath, delegate },
            runningMode: 'IMAGE',
            scoreThreshold: 0.12,
            maxResults: 30,
          });
        } catch {
          // Thử sang CPU hoặc mô hình EfficientDet nhẹ hơn nếu GPU không khả dụng
        }
      }
    }
    throw new Error('Không thể nạp mô hình nhận diện đồ vật.');
  })();

  try {
    return await imageDetectorPromise;
  } catch (err) {
    imageDetectorPromise = null;
    throw err;
  }
}

// Mục 2.2: Bộ phân loại ảnh EfficientNet bổ trợ phân biệt bút, máy tính cầm tay, Rubik
/** Nạp ImageClassifier chạy chế độ IMAGE (trả về null an toàn nếu lỗi) */
export async function getImageClassifierSafe(): Promise<ImageClassifier | null> {
  if (imageClassifierPromise) return imageClassifierPromise;

  imageClassifierPromise = (async () => {
    try {
      const fileset = await getVisionFileset();
      for (const modelAssetPath of IMAGE_CLASSIFIER_URLS) {
        for (const delegate of ['GPU', 'CPU'] as const) {
          try {
            return await ImageClassifier.createFromOptions(fileset, {
              baseOptions: { modelAssetPath, delegate },
              runningMode: 'IMAGE',
              maxResults: 6,
            });
          } catch {
            // Thử sang CPU hoặc bản lite0 dự phòng
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  return imageClassifierPromise;
}

// Mục 2.3: Mô hình nhận diện khớp bàn tay trên ảnh tĩnh để xác định tay cầm nắm
/** Nạp HandLandmarker chạy chế độ IMAGE (trả về null nếu thất bại) */
export async function getImageHandLandmarkerSafe(): Promise<HandLandmarker | null> {
  if (imageHandLandmarkerPromise) return imageHandLandmarkerPromise;

  imageHandLandmarkerPromise = (async () => {
    try {
      const fileset = await getVisionFileset();
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          return await HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: HAND_LANDMARKER_URL, delegate },
            runningMode: 'IMAGE',
            numHands: 2,
            minHandDetectionConfidence: 0.32,
            minHandPresenceConfidence: 0.32,
          });
        } catch {
          // Chuyển sang CPU nếu khởi tạo GPU thất bại
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  return imageHandLandmarkerPromise;
}

// ----------------------------------------------------------------------------
// PHẦN 3: NHÓM MÔ HÌNH VIDEO CHO CAMERA TRỰC TIẾP & NẠP SẴN CHẠY NỀN
// ----------------------------------------------------------------------------

// Mục 3.1: Nạp mô hình FaceLandmarker 478 điểm mốc cho đa khuôn mặt (VIDEO)
/** Tạo hoặc lấy lại FaceLandmarker chế độ VIDEO theo cấu hình delegate và số khuôn mặt tối đa */
export async function createVideoFaceLandmarker(params: {
  delegate: 'GPU' | 'CPU';
  maxFaces: number;
}): Promise<FaceLandmarker> {
  const key = `${params.delegate}:${params.maxFaces}`;
  if (videoFaceCache && videoFaceCache.key === key) {
    return videoFaceCache.promise;
  }
  if (videoFaceCache && videoFaceCache.key !== key) {
    const oldPromise = videoFaceCache.promise;
    void oldPromise.then((inst) => inst.close()).catch(() => {});
    videoFaceCache = null;
  }

  const promise = (async () => {
    const fileset = await getVisionFileset();
    const candidates: ('GPU' | 'CPU')[] = params.delegate === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];
    let lastError: unknown;
    for (const delegate of candidates) {
      try {
        return await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_LANDMARKER_URL, delegate },
          runningMode: 'VIDEO',
          numFaces: params.maxFaces,
          minFaceDetectionConfidence: 0.38,
          minFacePresenceConfidence: 0.38,
          minTrackingConfidence: 0.44,
          outputFaceBlendshapes: true,
        });
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Failed to load FaceLandmarker');
  })();

  videoFaceCache = { key, promise };
  try {
    return await promise;
  } catch (err) {
    if (videoFaceCache?.promise === promise) {
      videoFaceCache = null;
    }
    throw err;
  }
}

// Mục 3.2: Mô hình phát hiện vật thể trên khung hình Camera (VIDEO)
/** Tạo hoặc lấy lại ObjectDetector chế độ VIDEO */
export async function createVideoObjectDetectorSafe(
  preferredDelegate: 'GPU' | 'CPU'
): Promise<ObjectDetector | null> {
  const key = preferredDelegate;
  if (videoObjectCache && videoObjectCache.key === key) {
    return videoObjectCache.promise;
  }
  if (videoObjectCache && videoObjectCache.key !== key) {
    const oldPromise = videoObjectCache.promise;
    void oldPromise.then((inst) => inst?.close()).catch(() => {});
    videoObjectCache = null;
  }

  const promise = (async () => {
    try {
      const fileset = await getVisionFileset();
      const delegates: ('GPU' | 'CPU')[] = preferredDelegate === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];
      for (const modelAssetPath of OBJECT_DETECTOR_URLS) {
        for (const delegate of delegates) {
          try {
            return await ObjectDetector.createFromOptions(fileset, {
              baseOptions: { modelAssetPath, delegate },
              runningMode: 'VIDEO',
              scoreThreshold: 0.14,
              maxResults: 28,
            });
          } catch {
            // Thử mô hình hoặc bộ xử lý dự phòng tiếp theo
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  videoObjectCache = { key, promise };
  return promise;
}

// Mục 3.3: Mô hình nhận diện tối đa 4 bàn tay đồng thời trong khung hình Camera (VIDEO)
/** Tạo hoặc lấy lại HandLandmarker chế độ VIDEO */
export async function createVideoHandLandmarkerSafe(
  preferredDelegate: 'GPU' | 'CPU'
): Promise<HandLandmarker | null> {
  const key = preferredDelegate;
  if (videoHandCache && videoHandCache.key === key) {
    return videoHandCache.promise;
  }
  if (videoHandCache && videoHandCache.key !== key) {
    const oldPromise = videoHandCache.promise;
    void oldPromise.then((inst) => inst?.close()).catch(() => {});
    videoHandCache = null;
  }

  const promise = (async () => {
    try {
      const fileset = await getVisionFileset();
      const delegates: ('GPU' | 'CPU')[] = preferredDelegate === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];
      for (const delegate of delegates) {
        try {
          return await HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: HAND_LANDMARKER_URL, delegate },
            runningMode: 'VIDEO',
            numHands: 4,
            minHandDetectionConfidence: 0.34,
            minHandPresenceConfidence: 0.34,
            minTrackingConfidence: 0.36,
          });
        } catch {
          // Chuyển sang CPU nếu GPU lỗi
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  videoHandCache = { key, promise };
  return promise;
}

// Mục 3.4: Mô hình phân loại ảnh phụ trợ cho các ROI cắt từ Camera (VIDEO)
/** Tạo hoặc lấy lại ImageClassifier chế độ VIDEO */
export async function createVideoImageClassifierSafe(
  preferredDelegate: 'GPU' | 'CPU'
): Promise<ImageClassifier | null> {
  const key = preferredDelegate;
  if (videoClassifierCache && videoClassifierCache.key === key) {
    return videoClassifierCache.promise;
  }
  if (videoClassifierCache && videoClassifierCache.key !== key) {
    const oldPromise = videoClassifierCache.promise;
    void oldPromise.then((inst) => inst?.close()).catch(() => {});
    videoClassifierCache = null;
  }

  const promise = (async () => {
    try {
      const fileset = await getVisionFileset();
      const delegates: ('GPU' | 'CPU')[] = preferredDelegate === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];
      for (const modelAssetPath of IMAGE_CLASSIFIER_URLS) {
        for (const delegate of delegates) {
          try {
            return await ImageClassifier.createFromOptions(fileset, {
              baseOptions: { modelAssetPath, delegate },
              runningMode: 'VIDEO',
              maxResults: 6,
            });
          } catch {
            // Thử bản mô hình dự phòng
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  videoClassifierCache = { key, promise };
  return promise;
}

// Mục 3.5: Nạp sẵn toàn bộ runtime WASM & mô hình VIDEO chạy nền để bật Camera tức thì
/**
 * Âm thầm nạp sẵn WASM và các mô hình thị giác chạy nền để khi bấm "Bật camera",
 * ứng dụng gắn ngay các mô hình đã cache mà không làm trễ luồng hiển thị video.
 */
export function prewarmCameraVisionModels(params: {
  delegate: 'GPU' | 'CPU';
  maxFaces: number;
}): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const key = `${params.delegate}:${params.maxFaces}`;
  if (prewarmPromise && prewarmPromise.key === key) return prewarmPromise.promise;

  const promise = (async () => {
    try {
      await getVisionFileset();
      await Promise.allSettled([
        createVideoFaceLandmarker(params),
        createVideoObjectDetectorSafe(params.delegate),
        createVideoHandLandmarkerSafe(params.delegate),
        createVideoImageClassifierSafe(params.delegate),
      ]);
    } catch {
      // Bỏ qua lỗi nạp nền; khi mở Camera trực tiếp hệ thống sẽ thử nạp lại
    }
  })();

  prewarmPromise = { key, promise };
  return promise;
}
