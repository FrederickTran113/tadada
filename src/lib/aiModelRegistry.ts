import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  ImageClassifier,
  ObjectDetector,
} from '@mediapipe/tasks-vision';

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

let sharedFilesetPromise: Promise<VisionFileset> | null = null;

let imageDetectorPromise: Promise<ObjectDetector> | null = null;
let imageClassifierPromise: Promise<ImageClassifier | null> | null = null;
let imageHandLandmarkerPromise: Promise<HandLandmarker | null> | null = null;

// Cached reusable VIDEO-mode singletons for instant camera startup & background prewarming
let videoFaceCache: { key: string; promise: Promise<FaceLandmarker> } | null = null;
let videoObjectCache: { key: string; promise: Promise<ObjectDetector | null> } | null = null;
let videoHandCache: { key: string; promise: Promise<HandLandmarker | null> } | null = null;
let videoClassifierCache: { key: string; promise: Promise<ImageClassifier | null> } | null = null;
let prewarmPromise: { key: string; promise: Promise<void> } | null = null;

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
          // Try CPU or lighter EfficientDet fallback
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
            // Try CPU or lite0 fallback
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
          // Try CPU fallback
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  return imageHandLandmarkerPromise;
}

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
            // Fallback to next candidate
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
          // Fallback to CPU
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
            // Fallback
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

/**
 * Quietly prewarms WASM runtime & VIDEO vision models in the background so clicking
 * "Bật camera" attaches cached AI models near-instantly without blocking the video feed.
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
      // Ignore background prewarm failures; live session retries cleanly
    }
  })();

  prewarmPromise = { key, promise };
  return promise;
}
