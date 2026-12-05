import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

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

  app.get('/api/check-public-link', async (req, res) => {
    const rawTarget = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    try {
      const targetUrl = new URL(rawTarget);
      if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') {
        res.status(400).json({ reachable: false, status: 400, reason: 'Invalid URL protocol' });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const probe = await fetch(targetUrl.origin, {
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

  app.post('/api/bot/evaluate-object-context', async (req, res) => {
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
    const lang = body.lang === 'en' ? 'en' : 'vi';
    const promptGuide = String(body.promptGuide || '').slice(0, 2400);
    const signals = (body.signals || {}) as Record<string, unknown>;

    const promptText = [
      'Bạn là Chatbox AI chạy ngầm của hệ thống FocusChange AI, chuyên phân tích ngữ cảnh đồ vật xung quanh bàn học.',
      promptGuide ? `\nHướng dẫn phân loại 3 nhóm chuẩn:\n${promptGuide}` : '',
      '\nDữ liệu vật thể cần đánh giá ngay bây giờ:',
      `- Tên vật thể: ${labelVi} (category: "${category}", độ tin cậy: ${Math.round(confidence * 100)}%, mặt thiết bị: ${surfaceSide})`,
      `- Phân nhóm mặc định: primaryGroup="${defaultPrimaryGroup}", subRole="${defaultSubRole}"`,
      `- Học sinh đang theo dõi: ${studentName} | Ngữ cảnh tiết học: ${classContext}`,
      '- Tín hiệu tương tác từ Camera (HandLandmarker + Face Pose + Desk Context):',
      `  * Đang cầm/chạm bằng đầu ngón tay hoặc bàn tay (nearHandPinch): ${Boolean(signals.nearHandPinch)}`,
      `  * Nằm ở cổ tay (nearWrist): ${Boolean(signals.nearWrist)}`,
      `  * Đưa lên gần mặt/miệng/tai (nearFaceOrMouth): ${Boolean(signals.nearFaceOrMouth)}`,
      `  * Ánh nhìn/đầu đang hướng về vật thể (gazeDirectedAtObject): ${Boolean(signals.gazeDirectedAtObject)}`,
      `  * Có dụng cụ học tập khác quanh bàn (hasStudyToolsNearby): ${Boolean(signals.hasStudyToolsNearby)}`,
      `  * Học sinh đang giữ đầu tập trung/cúi ghi chép (studentHeadDownOrFocused): ${Boolean(signals.studentHeadDownOrFocused)}`,
      '\nQuy tắc suy luận bắt buộc:',
      '1. Xác định rõ vật thuộc 1 trong 3 primaryGroup: "study_tool" (Vật dụng học tập), "decor" (Đồ trang trí / Gia dụng an toàn), hoặc "distractor" (Vật gây mất tập trung).',
      '2. Tách rõ subRole: "study", "decor", "household", "ambiguous", hoặc "distractor". Không đánh giá nhầm chậu cây, bức tranh, lọ hoa, đèn bàn, bình nước, cốc nước, ghế thành vật gây mất tập trung.',
      '3. Với thiết bị đa năng (laptop, tablet) hoặc đồng hồ thông minh, đồ chơi đặt trên kệ nền, TV: đánh giá xem học sinh CÓ ĐANG SỬ DỤNG hay không và sử dụng NHƯ THẾ NÀO trước khi kết luận isDistractor.',
      `4. Viết "reasonVi" ngắn gọn (tối đa 200 ký tự, ngôn ngữ ${lang === 'en' ? 'English' : 'Tiếng Việt'}), nêu rõ: vật thuộc nhóm nào + học sinh có đang dùng/cách dùng + kết luận an toàn hay mất tập trung.`,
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

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptText,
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
              isDistractor: { type: Type.BOOLEAN },
              isInteracting: { type: Type.BOOLEAN },
              reasonVi: { type: Type.STRING },
            },
            required: ['primaryGroup', 'subRole', 'isDistractor', 'isInteracting', 'reasonVi'],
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
        isDistractor?: boolean;
        isInteracting?: boolean;
        reasonVi?: string;
      };

      const validGroup =
        parsed.primaryGroup === 'study_tool' ||
        parsed.primaryGroup === 'decor' ||
        parsed.primaryGroup === 'distractor'
          ? parsed.primaryGroup
          : defaultPrimaryGroup === 'decor' || defaultPrimaryGroup === 'distractor'
            ? defaultPrimaryGroup
            : 'study_tool';

      const validSubRole =
        parsed.subRole === 'study' ||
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

      const cleanReason = String(parsed.reasonVi || `${labelVi}: Đã phân tích ngữ cảnh sử dụng.`)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 220);

      res.json({
        ok: true,
        result: {
          primaryGroup: validGroup,
          subRole: validSubRole,
          isDistractor: Boolean(parsed.isDistractor),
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
