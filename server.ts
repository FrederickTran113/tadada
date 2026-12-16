// ============================================================================
// MÁY CHỦ BACKEND EXPRESS + VITE (SERVER ENTRY)
// Gồm các phần:
//   PHẦN 1: Khởi tạo cấu hình Firebase Project & Hàm xác thực Bearer Token
//   PHẦN 2: Các endpoint công khai (/api/health, /api/public-info, /api/check-public-link)
//   PHẦN 3: API AI phân tích ngữ cảnh vật thể (/api/bot/evaluate-object-context)
//   PHẦN 4: API AI trò chuyện từ dữ liệu Storage (/api/bot/chat)
//   PHẦN 5: Tải tệp Word lịch sử dự án & Phục vụ giao diện Vite / Production SPA
// ============================================================================

import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  createRateLimiter,
  validatePublicCheckUrl,
  verifyFirebaseBearerToken,
} from './server/security.ts';
import type { VerifiedFirebaseUser } from './server/security.ts';
import {
  TIC_EMERGENCY_CALL_E164,
  TIC_EMERGENCY_CALL_NUMBER,
  buildSmsActionUri,
  buildTelActionUri,
  buildTicSmsBody,
  escapeXmlText,
  extractDialablePhone,
  normalizePhoneToE164,
} from './src/lib/ticPhoneUtils.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

// ----------------------------------------------------------------------------
// PHẦN 1: KHỞI TẠO CẤU HÌNH FIREBASE PROJECT & HÀM XÁC THỰC BEARER TOKEN
// ----------------------------------------------------------------------------

// Mục 1.1: Đọc projectId từ tệp cấu hình Firebase để kiểm tra chữ ký JWT
/** Đọc projectId Firebase từ tệp firebase-applet-config.json */
function readFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return String(parsed.projectId || '').trim();
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = readFirebaseProjectId();

// Mục 1.2: Middleware kiểm tra đăng nhập Google hợp lệ qua Firebase ID Token
/** Xác thực Authorization Bearer token của người dùng; trả HTTP 401 nếu thiếu hoặc không hợp lệ */
async function requireFirebaseAuth(
  req: express.Request,
  res: express.Response
): Promise<VerifiedFirebaseUser | null> {
  if (!FIREBASE_PROJECT_ID) {
    res.status(500).json({ ok: false, error: 'Thiếu cấu hình projectId Firebase trên máy chủ.' });
    return null;
  }
  try {
    return await verifyFirebaseBearerToken(req.headers.authorization, FIREBASE_PROJECT_ID);
  } catch (err) {
    res.status(401).json({
      ok: false,
      error:
        err instanceof Error
          ? `Yêu cầu xác thực Google hợp lệ (${err.message})`
          : 'Phiên đăng nhập chưa được xác thực.',
    });
    return null;
  }
}

/** Khởi tạo máy chủ Express, gắn các lớp bảo mật, API và Vite/SPA */
async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  // Giới hạn kích thước payload JSON và thêm header bảo mật HTTP cơ bản
  app.use(express.json({ limit: '4mb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Bộ giới hạn tần suất request riêng cho từng nhóm endpoint
  const publicProbeLimiter = createRateLimiter(30, 60_000);
  const objectEvalLimiter = createRateLimiter(36, 60_000);
  const botChatLimiter = createRateLimiter(24, 60_000);
  const ticNotifyLimiter = createRateLimiter(12, 60_000);

  // --------------------------------------------------------------------------
  // PHẦN 2: CÁC ENDPOINT CÔNG KHAI (HEALTHCHECK, PUBLIC LINK, KIỂM TRA LINK)
  // --------------------------------------------------------------------------

  // Mục 2.1: Kiểm tra trạng thái sống của máy chủ
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // Mục 2.2: Trả về đường dẫn Public (ais-pre-...) để tạo mã QR chia sẻ đa thiết bị
  app.get('/api/public-info', (req, res) => {
    const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
    const proto = forwardedProto || req.protocol || 'https';
    const reqHost =
      (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
      req.get('host') ||
      'localhost:3000';
    const rawEnvUrl =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL.trim()
        : `${proto}://${reqHost}`;

    const toSharedPublicUrl = (urlStr: string): string => {
      try {
        const u = new URL(urlStr);
        if (u.hostname.startsWith('ais-dev-')) {
          u.hostname = u.hostname.replace(/^ais-dev-/, 'ais-pre-');
        }
        return u.origin;
      } catch {
        return urlStr.replace('ais-dev-', 'ais-pre-');
      }
    };

    const sharedEnv =
      process.env.SHARED_APP_URL && process.env.SHARED_APP_URL !== 'MY_APP_URL'
        ? process.env.SHARED_APP_URL.trim()
        : '';

    const publicUrl = sharedEnv || toSharedPublicUrl(rawEnvUrl);

    res.json({
      publicUrl,
      devUrl: rawEnvUrl,
      host: reqHost,
    });
  });

  // Mục 2.3: Kiểm tra kết nối HTTP tới Public Link (đã lọc chống SSRF và rate limit)
  app.get('/api/check-public-link', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    const rl = publicProbeLimiter.consume(clientIp);
    if (!rl.allowed) {
      res.status(429).json({
        reachable: false,
        status: 429,
        reason: 'Bạn kiểm tra quá nhanh, vui lòng đợi vài giây.',
      });
      return;
    }

    const rawTarget = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const reqHost =
      (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
      req.get('host') ||
      '';
    const validation = validatePublicCheckUrl(rawTarget, {
      requestHost: reqHost,
      appUrl: process.env.APP_URL,
      sharedAppUrl: process.env.SHARED_APP_URL,
    });

    if (validation.valid === false) {
      res.status(400).json({ reachable: false, status: 400, reason: validation.reason });
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const probe = await fetch(validation.normalizedOrigin, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      res.json({
        reachable: probe.status >= 200 && probe.status < 400,
        status: probe.status,
      });
    } catch (err) {
      res.json({
        reachable: false,
        status: 0,
        reason: err instanceof Error ? err.message : 'Probe failed',
      });
    }
  });

  // --------------------------------------------------------------------------
  // PHẦN 3: API AI PHÂN TÍCH NGỮ CẢNH VẬT THỂ (/api/bot/evaluate-object-context)
  // --------------------------------------------------------------------------
  app.post('/api/bot/evaluate-object-context', async (req, res) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;

    const rl = objectEvalLimiter.consume(authUser.uid);
    if (!rl.allowed) {
      res.status(429).json({
        ok: false,
        error: 'Giới hạn tần suất phân tích vật thể AI tạm thời, đang dùng bộ lọc ngữ cảnh cục bộ.',
      });
      return;
    }

    const rawKey = process.env.GEMINI_API_KEY?.trim() || '';
    const apiKey = rawKey && rawKey !== 'MY_GEMINI_API_KEY' ? rawKey : '';
    if (!apiKey) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY chưa được cấu hình trên máy chủ.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const category = String(body.category || '').trim().slice(0, 48);
    if (!category) {
      res.status(400).json({ ok: false, error: 'Thiếu trường category để đánh giá vật thể.' });
      return;
    }

    const labelVi = String(body.labelVi || category).trim().slice(0, 64);
    const confidence = Math.max(0, Math.min(1, Number(body.confidence || 0)));
    const defaultPrimaryGroup = String(body.defaultPrimaryGroup || 'study_tool').slice(0, 32);
    const defaultSubRole = String(body.defaultSubRole || 'study').slice(0, 32);
    const classContext = String(body.classContext || 'lecture').slice(0, 32);
    const studentName = String(body.studentName || 'Học sinh').trim().slice(0, 64);
    const surfaceSide = String(body.surfaceSide || 'unknown').slice(0, 16);
    const inputFineGrainedClass = String(body.fineGrainedClass || '').slice(0, 32);
    const inputClassificationStatus = String(body.classificationStatus || '').slice(0, 32);
    const inputVisualEvidence = Array.isArray(body.visualEvidence)
      ? body.visualEvidence.map((v) => String(v).slice(0, 80)).slice(0, 8)
      : [];
    const rawCropUrl = typeof body.imageCropDataUrl === 'string' ? body.imageCropDataUrl.trim() : '';
    const cropMatch = rawCropUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]{100,180000})$/i);
    const lang = body.lang === 'en' ? 'en' : 'vi';
    const promptGuide = String(body.promptGuide || '').slice(0, 2400);
    const signals = (body.signals || {}) as Record<string, unknown>;

    const promptText = [
      'Bạn là Chatbox AI chạy ngầm của hệ thống FocusChange AI, chuyên phân tích ngữ cảnh đồ vật xung quanh bàn học và phân biệt tinh chỉnh (fine-grained) giữa Điện thoại thông minh (SMARTPHONE) và Máy tính cầm tay (HANDHELD_CALCULATOR).',
      promptGuide ? `\nHướng dẫn phân loại 3 nhóm chuẩn:\n${promptGuide}` : '',
      '\nDữ liệu vật thể cần đánh giá ngay bây giờ:',
      `- Tên vật thể: ${labelVi} (category: "${category}", độ tin cậy: ${Math.round(confidence * 100)}%, mặt thiết bị: ${surfaceSide})`,
      inputFineGrainedClass ? `- Dự đoán cục bộ ban đầu: fineGrainedClass="${inputFineGrainedClass}", status="${inputClassificationStatus || 'CONFIRMED'}"` : '',
      inputVisualEvidence.length > 0 ? `- Chứng cứ thị giác cục bộ: ${inputVisualEvidence.join(', ')}` : '',
      `- Phân nhóm mặc định: primaryGroup="${defaultPrimaryGroup}", subRole="${defaultSubRole}"`,
      `- Học sinh đang theo dõi: ${studentName} | Ngữ cảnh tiết học: ${classContext}`,
      '- Tín hiệu tương tác từ Camera (HandLandmarker + Face Pose + Desk Context):',
      `  * Đang cầm/chạm bằng đầu ngón tay hoặc bàn tay (nearHandPinch): ${Boolean(signals.nearHandPinch)}`,
      `  * Nằm ở cổ tay (nearWrist): ${Boolean(signals.nearWrist)}`,
      `  * Đưa lên gần mặt/miệng/tai (nearFaceOrMouth): ${Boolean(signals.nearFaceOrMouth)}`,
      `  * Ánh nhìn/đầu đang hướng về vật thể (gazeDirectedAtObject): ${Boolean(signals.gazeDirectedAtObject)}`,
      `  * Có dụng cụ học tập khác quanh bàn (hasStudyToolsNearby): ${Boolean(signals.hasStudyToolsNearby)}`,
      `  * Học sinh đang giữ đầu tập trung/cúi ghi chép (studentHeadDownOrFocused): ${Boolean(signals.studentHeadDownOrFocused)}`,
      cropMatch ? '- Đính kèm ảnh cắt vùng vật thể (ROI crop) để bạn quan sát trực tiếp đặc điểm bề mặt.' : '',
      '\nQuy tắc phân biệt SMARTPHONE vs HANDHELD_CALCULATOR vs UNKNOWN_ELECTRONIC_DEVICE (bắt buộc):',
      'A. SMARTPHONE: Màn hình cảm ứng lớn chiếm phần lớn mặt trước, biểu tượng ứng dụng/thanh trạng thái/giao diện, HOẶC mặt sau có cụm camera nhiều ống kính + đèn flash + thân kính/kim loại trơn nhẵn (KHÔNG kết luận nhầm điện thoại mặt sau thành máy tính!). Nếu dùng giải trí -> primaryGroup="distractor", isDistractor=true.',
      'B. HANDHELD_CALCULATOR: Có bàn phím vật lý nhiều nút bấm theo hàng/cột (số 0-9, +, -, ×, ÷, =, MODE, SHIFT, ALPHA, AC, DEL, ON/OFF), màn hình LCD nhỏ phía trên hiển thị số/biểu thức khoa học (KHÔNG kết luận nhầm máy tính tối màu/hình chữ nhật thành điện thoại!). Luôn là study_tool, isDistractor=false.',
      'C. UNKNOWN_ELECTRONIC_DEVICE: Thiết bị cầm tay hình chữ nhật bị mờ, khuất hoặc thiếu chứng cứ thị giác rõ ràng -> fineGrainedClass="UNKNOWN_ELECTRONIC_DEVICE", classificationStatus="INSUFFICIENT_EVIDENCE", primaryGroup="study_tool", subRole="ambiguous", isDistractor=false (TUYỆT ĐỐI KHÔNG phát cảnh báo mất tập trung khi chưa đủ chứng cứ).',
      'D. Không đánh giá nhầm chậu cây, bức tranh, lọ hoa, đèn bàn, bình nước, cốc nước, ghế thành vật gây mất tập trung.',
      `E. Viết "reasonVi" ngắn gọn (tối đa 200 ký tự, ngôn ngữ ${lang === 'en' ? 'English' : 'Tiếng Việt'}), nêu rõ đặc điểm quan sát được + học sinh có đang dùng/cách dùng + kết luận an toàn hay mất tập trung.`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const contentsPayload = cropMatch
        ? [
            {
              inlineData: {
                mimeType: cropMatch[1] === 'image/jpg' ? 'image/jpeg' : cropMatch[1],
                data: cropMatch[2],
              },
            },
            promptText,
          ]
        : promptText;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contentsPayload,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              primaryGroup: {
                type: Type.STRING,
                enum: ['study_tool', 'decor', 'distractor'],
              },
              subRole: {
                type: Type.STRING,
                enum: ['study', 'decor', 'household', 'ambiguous', 'distractor'],
              },
              fineGrainedClass: {
                type: Type.STRING,
                enum: ['SMARTPHONE', 'HANDHELD_CALCULATOR', 'UNKNOWN_ELECTRONIC_DEVICE', 'OTHER_OBJECT'],
              },
              classificationStatus: {
                type: Type.STRING,
                enum: ['CONFIRMED', 'UNCERTAIN', 'INSUFFICIENT_EVIDENCE'],
              },
              visualEvidence: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              isDistractor: { type: Type.BOOLEAN },
              isInteracting: { type: Type.BOOLEAN },
              reasonVi: { type: Type.STRING },
            },
            required: [
              'primaryGroup',
              'subRole',
              'fineGrainedClass',
              'classificationStatus',
              'isDistractor',
              'isInteracting',
              'reasonVi',
            ],
          },
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ ok: false, error: 'Gemini không trả về nội dung đánh giá.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        primaryGroup?: string;
        subRole?: string;
        fineGrainedClass?: string;
        classificationStatus?: string;
        visualEvidence?: string[];
        isDistractor?: boolean;
        isInteracting?: boolean;
        reasonVi?: string;
      };

      const validFineGrained =
        parsed.fineGrainedClass === 'SMARTPHONE' ||
        parsed.fineGrainedClass === 'HANDHELD_CALCULATOR' ||
        parsed.fineGrainedClass === 'UNKNOWN_ELECTRONIC_DEVICE' ||
        parsed.fineGrainedClass === 'OTHER_OBJECT'
          ? parsed.fineGrainedClass
          : undefined;

      const validStatus =
        parsed.classificationStatus === 'CONFIRMED' ||
        parsed.classificationStatus === 'UNCERTAIN' ||
        parsed.classificationStatus === 'INSUFFICIENT_EVIDENCE'
          ? parsed.classificationStatus
          : undefined;

      // Áp dụng quy tắc an toàn: thiết bị chưa rõ hoặc thiếu chứng cứ tuyệt đối không tính mất tập trung
      const safeUnknownOverride =
        validFineGrained === 'UNKNOWN_ELECTRONIC_DEVICE' || validStatus === 'INSUFFICIENT_EVIDENCE';

      const validGroup = safeUnknownOverride
        ? 'study_tool'
        : validFineGrained === 'HANDHELD_CALCULATOR'
          ? 'study_tool'
          : parsed.primaryGroup === 'study_tool' ||
              parsed.primaryGroup === 'decor' ||
              parsed.primaryGroup === 'distractor'
            ? parsed.primaryGroup
            : defaultPrimaryGroup === 'decor' || defaultPrimaryGroup === 'distractor'
              ? defaultPrimaryGroup
              : 'study_tool';

      const validSubRole = safeUnknownOverride
        ? 'ambiguous'
        : validFineGrained === 'HANDHELD_CALCULATOR'
          ? 'study'
          : parsed.subRole === 'study' ||
              parsed.subRole === 'decor' ||
              parsed.subRole === 'household' ||
              parsed.subRole === 'ambiguous' ||
              parsed.subRole === 'distractor'
            ? parsed.subRole
            : defaultSubRole === 'decor' ||
                defaultSubRole === 'household' ||
                defaultSubRole === 'ambiguous' ||
                defaultSubRole === 'distractor'
              ? defaultSubRole
              : 'study';

      const finalIsDistractor =
        safeUnknownOverride || validFineGrained === 'HANDHELD_CALCULATOR'
          ? false
          : Boolean(parsed.isDistractor);

      const cleanEvidence = Array.isArray(parsed.visualEvidence)
        ? parsed.visualEvidence.map((e) => String(e).trim().slice(0, 60)).filter(Boolean).slice(0, 6)
        : inputVisualEvidence;

      const cleanReason = String(parsed.reasonVi || `${labelVi}: Đã phân tích ngữ cảnh sử dụng.`)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 220);

      res.json({
        ok: true,
        result: {
          primaryGroup: validGroup,
          subRole: validSubRole,
          fineGrainedClass: validFineGrained,
          classificationStatus: validStatus,
          visualEvidence: cleanEvidence,
          isDistractor: finalIsDistractor,
          isInteracting: Boolean(parsed.isInteracting),
          reasonVi: cleanReason,
          evaluatedBy: 'gemini_prompt',
        },
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Lỗi gọi Gemini AI Prompt từ máy chủ.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // PHẦN 4: API AI TRÒ CHUYỆN TỪ DỮ LIỆU STORAGE (/api/bot/chat)
  // --------------------------------------------------------------------------
  app.post('/api/bot/chat', async (req, res) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;

    const rl = botChatLimiter.consume(authUser.uid);
    if (!rl.allowed) {
      res.status(429).json({
        ok: false,
        error: 'Bạn gửi yêu cầu trợ lý quá nhanh, vui lòng đợi vài giây.',
      });
      return;
    }

    const rawKey = process.env.GEMINI_API_KEY?.trim() || '';
    const apiKey = rawKey && rawKey !== 'MY_GEMINI_API_KEY' ? rawKey : '';
    if (!apiKey) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY chưa được cấu hình trên máy chủ.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const message = String(body.message || '').trim().slice(0, 800);
    if (!message) {
      res.status(400).json({ ok: false, error: 'Vui lòng nhập nội dung câu hỏi cho trợ lý AI.' });
      return;
    }

    const lang = body.lang === 'en' ? 'en' : 'vi';
    const contextSummary = String(body.contextSummary || '').trim().slice(0, 6000);

    const promptText = [
      lang === 'en'
        ? 'You are the FocusChange AI Classroom Assistant helping a teacher analyze verified classroom attention telemetry from Firestore Storage.'
        : 'Bạn là Trợ lý AI FocusChange hỗ trợ giáo viên phân tích số liệu tập trung lớp học đã được xác thực từ Firestore Storage.',
      'QUY TẮC BẮT BUỘC:',
      '1. Chỉ sử dụng số liệu thực tế trong DỮ LIỆU STORAGE dưới đây. Tuyệt đối KHÔNG bịa số liệu, tên học sinh, điểm SEI hoặc cảnh báo không có trong dữ liệu.',
      '2. Nếu dữ liệu còn trống hoặc thiếu thông tin để trả lời một phần câu hỏi, hãy nói rõ phần nào chưa có dữ liệu và đề xuất thao tác thu thập trên Camera.',
      '3. Trả lời súc tích, rõ ràng, chuyên nghiệp (tối đa 160 từ), sử dụng tiếng ' +
        (lang === 'en' ? 'English.' : 'Tiếng Việt.'),
      contextSummary ? `\nDỮ LIỆU STORAGE HIỆN TẠI:\n${contextSummary}` : '\nDỮ LIỆU STORAGE HIỆN TẠI: Chưa có dữ liệu phiên đo.',
      `\nCÂU HỎI CỦA GIÁO VIÊN:\n${message}`,
    ].join('\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptText,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING },
              suggestedChartStudentId: { type: Type.STRING },
            },
            required: ['reply'],
          },
        },
      });

      const rawText = response.text;
      if (!rawText) {
        res.status(502).json({ ok: false, error: 'Gemini không trả về phản hồi.' });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        reply?: string;
        suggestedChartStudentId?: string;
      };

      const cleanReply = String(parsed.reply || '')
        .replace(/\r/g, '')
        .trim()
        .slice(0, 1400);

      if (!cleanReply) {
        res.status(502).json({ ok: false, error: 'Phản hồi AI rỗng.' });
        return;
      }

      res.json({
        ok: true,
        reply: cleanReply,
        suggestedChartStudentId: parsed.suggestedChartStudentId
          ? String(parsed.suggestedChartStudentId).trim().slice(0, 64)
          : undefined,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Lỗi kết nối Gemini từ máy chủ.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // PHẦN 4B: API GỬI TIN NHẮN SMS CÁ NHÂN & GỌI TỚI 0913850939 KHI CÓ DẤU HIỆU TIC
  // --------------------------------------------------------------------------
  app.post('/api/alerts/tic-notify', async (req, res) => {
    const authUser = await requireFirebaseAuth(req, res);
    if (!authUser) return;

    const rl = ticNotifyLimiter.consume(authUser.uid);
    if (!rl.allowed) {
      res.status(429).json({
        ok: false,
        error: 'Giới hạn tần suất gửi tin nhắn/cuộc gọi cảnh báo Tic tạm thời.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const studentName = String(body.studentName || 'Học sinh').replace(/\s+/g, ' ').trim().slice(0, 64);
    const messageVi = String(body.messageVi || 'Có dấu hiệu bệnh tic (quan sát 4–5 phút).')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    const rawStudentPhone = typeof body.studentPhone === 'string' ? body.studentPhone : '';
    const studentPhoneDisplay = extractDialablePhone(rawStudentPhone);
    const studentPhoneE164 = normalizePhoneToE164(rawStudentPhone);

    const smsBody = buildTicSmsBody(studentName, messageVi);
    const smsUri = buildSmsActionUri(studentPhoneDisplay, smsBody);
    const telUri = buildTelActionUri(TIC_EMERGENCY_CALL_NUMBER) || `tel:${TIC_EMERGENCY_CALL_NUMBER}`;

    const accountSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
    const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
    const fromNumber = normalizePhoneToE164(process.env.TWILIO_FROM_NUMBER || '');
    const sidFormatOk = /^[A-Za-z0-9]{16,40}$/.test(accountSid);
    const gatewayConfigured = Boolean(sidFormatOk && authToken && fromNumber);

    if (!gatewayConfigured) {
      res.json({
        ok: true,
        gatewayConfigured: false,
        smsStatus: studentPhoneDisplay ? 'ready_device_sms' : 'missing_student_phone',
        callStatus: 'ready_device_call',
        studentName,
        studentPhoneDisplay,
        callTargetDisplay: TIC_EMERGENCY_CALL_NUMBER,
        smsUri,
        telUri,
        statusSummaryVi: studentPhoneDisplay
          ? `Đã tạo lệnh gửi SMS tới ${studentPhoneDisplay} và gọi ${TIC_EMERGENCY_CALL_NUMBER} (cấu hình TWILIO_* trên máy chủ để tự động gửi ngầm).`
          : `Chưa có SĐT cá nhân trong Storage; sẵn sàng gọi ${TIC_EMERGENCY_CALL_NUMBER} trực tiếp.`,
        statusSummaryEn: studentPhoneDisplay
          ? `SMS to ${studentPhoneDisplay} and call to ${TIC_EMERGENCY_CALL_NUMBER} ready (configure TWILIO_* secrets for background carrier dispatch).`
          : `No saved personal phone in Storage; call to ${TIC_EMERGENCY_CALL_NUMBER} ready.`,
      });
      return;
    }

    const authBasic = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const twilioBase = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}`;
    const postTwilioForm = async (endpoint: 'Messages.json' | 'Calls.json', formParams: Record<string, string>) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetch(`${twilioBase}/${endpoint}`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authBasic}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams(formParams).toString(),
          signal: controller.signal,
        });
        return resp.ok;
      } finally {
        clearTimeout(timer);
      }
    };

    let smsStatus: 'sent' | 'missing_student_phone' | 'failed' = studentPhoneE164 ? 'failed' : 'missing_student_phone';
    let callStatus: 'initiated' | 'failed' = 'failed';
    const errors: string[] = [];

    if (studentPhoneE164 && fromNumber) {
      try {
        const okSms = await postTwilioForm('Messages.json', {
          To: studentPhoneE164,
          From: fromNumber,
          Body: smsBody,
        });
        smsStatus = okSms ? 'sent' : 'failed';
        if (!okSms) errors.push('SMS rejected by carrier gateway');
      } catch (err) {
        smsStatus = 'failed';
        errors.push(err instanceof Error ? err.message : 'SMS dispatch error');
      }
    }

    if (fromNumber) {
      try {
        const twiml = `<Response><Say language="vi-VN">Cảnh báo theo dõi từ hệ thống FocusChange AI. ${escapeXmlText(
          studentName
        )} vừa có dấu hiệu bệnh tic trong khoảng 4 đến 5 phút. Hệ thống đã gửi tin nhắn cảnh báo, vui lòng kiểm tra và hỗ trợ.</Say></Response>`;
        const okCall = await postTwilioForm('Calls.json', {
          To: TIC_EMERGENCY_CALL_E164,
          From: fromNumber,
          Twiml: twiml,
        });
        callStatus = okCall ? 'initiated' : 'failed';
        if (!okCall) errors.push('Call rejected by carrier gateway');
      } catch (err) {
        callStatus = 'failed';
        errors.push(err instanceof Error ? err.message : 'Call dispatch error');
      }
    }

    const smsLabelVi =
      smsStatus === 'sent'
        ? `Đã gửi SMS tới ${studentPhoneDisplay}`
        : smsStatus === 'missing_student_phone'
          ? 'Chưa có SĐT cá nhân trong Storage'
          : `Gửi SMS tự động lỗi (${studentPhoneDisplay})`;
    const callLabelVi =
      callStatus === 'initiated'
        ? `Đã gọi về số ${TIC_EMERGENCY_CALL_NUMBER}`
        : `Gọi tự động ${TIC_EMERGENCY_CALL_NUMBER} chưa thành công`;

    res.json({
      ok: true,
      gatewayConfigured: true,
      smsStatus,
      callStatus,
      studentName,
      studentPhoneDisplay,
      callTargetDisplay: TIC_EMERGENCY_CALL_NUMBER,
      smsUri,
      telUri,
      statusSummaryVi: `${smsLabelVi} · ${callLabelVi}.`,
      statusSummaryEn: `SMS: ${smsStatus} · Call ${TIC_EMERGENCY_CALL_NUMBER}: ${callStatus}.`,
      errorDetail: errors.length ? errors.join('; ') : undefined,
    });
  });

  // --------------------------------------------------------------------------
  // PHẦN 5: TẢI TỆP WORD LỊCH SỬ DỰ ÁN & PHỤC VỤ GIAO DIỆN VITE / SPA
  // --------------------------------------------------------------------------

  // Mục 5.1: Đường dẫn tải trực tiếp file Word lịch sử thay đổi dự án về thư mục Downloads
  app.get(['/LICH_SU_THAY_DOI_DU_AN.docx', '/api/download-changelog'], (_req, res) => {
    const publicPath = path.resolve(__dirname, 'public', 'LICH_SU_THAY_DOI_DU_AN.docx');
    const rootPath = path.resolve(__dirname, 'LICH_SU_THAY_DOI_DU_AN.docx');
    const targetPath = fs.existsSync(publicPath) ? publicPath : rootPath;
    if (!fs.existsSync(targetPath)) {
      res.status(404).send('Changelog Word file not found.');
      return;
    }
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.download(targetPath, 'LICH_SU_THAY_DOI_DU_AN.docx');
  });

  // Mục 5.2: Gắn Vite middleware ở chế độ dev hoặc phục vụ thư mục dist ở production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FocusChange AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
