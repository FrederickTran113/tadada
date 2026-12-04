# BÁO CÁO KỸ THUẬT & HỆ THỐNG: FOCUSCHANGE AI

**Tài liệu mô tả đầy đủ chức năng, kiến trúc vận hành, luồng hoạt động, mã nguồn và thuật toán xử lý của ứng dụng FocusChange AI.**

---

## 1. TỔNG QUAN HỆ THỐNG & CÔNG NGHỆ NỀN TẢNG

**FocusChange AI** là ứng dụng web phân tích mức độ tập trung học tập theo thời gian thực dựa trên Thị giác máy tính (Computer Vision) kết hợp lưu trữ đám mây đa người dùng.

| Thành phần | Công nghệ sử dụng | Vai trò trong hệ thống |
|---|---|---|
| **Frontend Framework** | React 19, TypeScript, Vite | Giao diện SPA phân module, tối ưu luồng render thời gian thực |
| **UI & Animation** | Tailwind CSS 4, Lucide React, Motion | Hệ thống Design System Dark/Light Glassmorphism, hiệu ứng mượt tôn trọng `prefers-reduced-motion` |
| **Thị giác máy tính (AI & YOLO)** | `@mediapipe/tasks-vision` (`FaceLandmarker` + `ObjectDetector`) | Nhận diện 478 điểm mốc khuôn mặt 3D, blendshapes và phát hiện đa vật thể COCO |
| **Xác thực & Cơ sở dữ liệu** | Firebase Authentication (Google) & Cloud Firestore | Đăng nhập bắt buộc bằng Google, đồng bộ realtime từng hồ sơ, phân quyền RBAC Chủ kho / Giáo viên |
| **Backend Server** | Node.js + Express (`server.ts`) | Phục vụ Vite/SPA, cung cấp endpoint lấy Public Link (`/api/public-info`) và kiểm tra trạng thái link (`/api/check-public-link`) |
| **Tiện ích chia sẻ** | `qrcode` + Web Audio API + SVG | Tạo mã QR truy cập đa thiết bị, âm thanh cảnh báo, vẽ đồ thị và bảng viết tay vector |

---

## 2. SƠ ĐỒ MÃ NGUỒN (ARCHITECTURE MAP)

### 2.1. Tầng giao diện (`src/components/` & `src/App.tsx`)
- `src/App.tsx`: Trung tâm điều phối toàn bộ ứng dụng (Google Auth, lắng nghe Cloud Firestore, chuyển đổi kho chung Giáo viên, chạy ngầm Background Bot mỗi 25s, lớp hình nền, điều hướng tab, Toast cảnh báo mốc 5 lần).
- `src/components/AuthGate.tsx`: Cổng đăng nhập Google bắt buộc (hỗ trợ Dark/Light mode trước khi đăng nhập và mở QR/Public Link).
- `src/components/OverviewView.tsx`: Bảng điều khiển tổng quan (KPI Cards, biểu đồ xu hướng SEI từ dữ liệu thật, trạng thái Camera, đồng bộ Cloud, nhật ký hoạt động, form tạo hồ sơ nhanh).
- `src/components/CameraView.tsx`: Buồng đo Camera AI thời gian thực (Webcam + Chế độ Mô phỏng, overlay Canvas 60FPS, điều khiển ngữ cảnh lớp học, phím tắt `F/Y/O/G/H/N/V`, lệnh giọng nói, khóa 1-1 từng học sinh, bộ đếm 5 lần).
- `src/components/StudentsAnalysisViews.tsx`:
  - `StudentsView`: Quản lý danh sách học sinh, tìm kiếm, lọc trạng thái, xem hồ sơ chi tiết, thêm/sửa/xóa (Owner-only), nhập/xuất CSV.
  - `AnalysisView`: Biểu đồ sinh trắc học (SEI, EAR/MAR, Gaze, Head Pose, PERCLOS), so sánh phiên, lọc theo thời gian và **Chatbox AI chạy ngầm** (vẽ đồ thị đường/cột + phân tích ảnh đồ vật).
- `src/components/StorageView.tsx`: Kho dữ liệu Storage (thống kê dung lượng, trung tâm mời Giáo viên qua Gmail, chỉnh ngưỡng thói quen cá nhân, ghi chú nghiên cứu + bảng viết tay SVG, log cảnh báo, lịch sử phiên đo, kho vật thể YOLO, sao lưu/khôi phục JSON).
- `src/components/AlertsReportsSettingsViews.tsx`:
  - `AlertsView`: Trung tâm thông báo mốc 5 lần mất tập trung (lọc theo người, mức độ, chưa xem).
  - `ReportsView`: Phiếu báo cáo phiên/ngày/tuần/phụ huynh, liệt kê vật thể gây xao nhãng `>= 2s`, in PDF và xuất CSV.
  - `SettingsBenchmarkView`: Public Link & QR inline, tải hình nền từ máy tính + chọn Preset cực quang + thanh trượt Blur/Dim, thiết lập ngôn ngữ/theme/ngưỡng và Benchmark thiết bị.
- `src/components/PublicLinkModal.tsx`: Modal xuất Public Link chuẩn `https://ais-pre-...`, kiểm tra HTTP live và tải ảnh QR PNG.
- `src/components/DashboardPrimitives.tsx` & `src/components/GlassTouch.tsx`: Các component tái sử dụng (`KpiCard`, `SectionHeader`, `EmptyState`, `ModalShell`, `SkeletonView`, `GlassButton`, `GlassCard`).

### 2.2. Tầng thuật toán & nghiệp vụ (`src/lib/` & `src/types.ts`)
- `src/lib/visionEngine.ts`: Toàn bộ thuật toán hình học khuôn mặt, trích xuất 24 tỷ lệ nhận diện 3D, theo dõi không gian 1-1, máy trạng thái Ngáp/Mắt nhắm/Cúi đầu >10s, chấm điểm SEI và vẽ Canvas Overlay.
- `src/lib/objectLabels.ts`: Từ điển nhãn COCO tiếng Việt, tập luật phân tách **Đồ dùng học tập** vs **Vật gây mất tập trung**, thuật toán `pickBestObjectCategory` chống nhận nhầm thành điện thoại.
- `src/lib/objectRecognition.ts`: Bộ nhận diện vật thể từ tệp ảnh tải lên (`ObjectDetector` chế độ `IMAGE` + IoU NMS).
- `src/lib/backgroundBot.ts`: Trí tuệ phân tích chạy ngầm (hồi quy tuyến tính xu hướng SEI, độ lệch chuẩn, dựng điểm đồ thị đường + cột cảnh báo, tự viết mô tả vào Storage, xử lý câu lệnh Chatbox).
- `src/lib/firestoreStorage.ts`: Giao tiếp Cloud Firestore (chuẩn hóa/kiểm tra dữ liệu, CRUD `students`, `sessions`, `alerts`, `analyses`, `objects`, `teacherInvites`, `members`).
- `src/lib/storageClient.ts`: Cập nhật `habitBaseline` theo trung bình trượt mũ, tạo âm thanh cảnh báo Web Audio, xuất CSV/JSON.
- `src/lib/wallpaperStore.ts`: Nén ảnh hình nền (WebP/JPEG tối đa 1920x1080) và lưu cấu hình hình nền theo UID.
- `src/lib/firebaseClient.ts` & `src/lib/i18n.ts`: Khởi tạo Firebase SDK + Google OAuth Popup và song ngữ Việt/Anh.

---

## 3. CÁC CHỨC NĂNG CHÍNH CỦA ỨNG DỤNG

1. **Đăng nhập Google & Cô lập Storage theo tài khoản:** Mỗi tài khoản Google có kho dữ liệu riêng (`users/{uid}`) với các phân hệ tách biệt hoàn toàn.
2. **Chia sẻ kho dữ liệu cho Giáo viên qua Gmail (RBAC):** Chủ kho (`owner`) mời đồng nghiệp qua Gmail; khi đồng nghiệp đăng nhập và chấp nhận lời mời, họ trở thành `teacher` và có thể đo Camera, cập nhật thói quen, ghi phiên đo, xem đồ thị & báo cáo trên kho chung (quyền xóa dữ liệu gốc và thu hồi lời mời vẫn thuộc `owner`).
3. **Đo Camera AI đa khuôn mặt thời gian thực:** Hỗ trợ tối đa cấu hình nhiều người cùng lúc (`maxFaces`), khóa danh tính **1 người – 1 hồ sơ**, tự động học và tạo hồ sơ mới cho người chưa có trong kho (nếu bật `autoEnrollNew`).
4. **Nhận diện & phân biệt đồ vật YOLO (Quy tắc 2 giây):** Phân biệt rõ từng món đồ (sách, laptop, điện thoại, điều khiển, túi xách, gấu bông, đồ ăn...). Chỉ bỏ qua đồ dùng học tập; mọi vật gây xao nhãng xuất hiện liên tục **2.0 giây** sẽ tính **1 lần mất tập trung**, hiện tên vật lên màn hình và lưu vào Báo cáo + Kho vật thể.
5. **Phát hiện mất tập trung đa điều kiện:** Cúi đầu liên tục **> 10 giây**, ngáp rộng **>= 0.5 giây**, nhắm mắt buồn ngủ **>= 2.0 giây**, quay đầu (`Yaw`), lệch ánh nhìn (`Gaze`), tỉ lệ khép mí (`PERCLOS`) cao.
6. **Chu kỳ cảnh báo 5 lần:** Mỗi học sinh có bộ đếm độc lập; cứ tích lũy đủ 5 lần mất tập trung sẽ phát thông báo mốc (`#5, #10, #15...`), phát tiếng bíp, hiện Toast nổi và lưu vào Storage.
7. **Chatbox chạy ngầm tự động đánh giá & vẽ biểu đồ:** Không phụ thuộc API LLM ngoài; tự động chạy mỗi khi dữ liệu thay đổi hoặc mỗi 25 giây để viết mô tả từng học sinh vào Storage, vẽ đồ thị đường SEI kèm cột cảnh báo, biểu đồ cột và nhận diện đồ vật qua ảnh tải lên.
8. **Hồ sơ thói quen & Ghi chú viết tay SVG:** Lưu ngưỡng sinh trắc học riêng, ghi chú nghiên cứu gắn thẻ và bảng viết tay bằng chuột/cảm ứng/bút.
9. **Báo cáo PDF/CSV & Sao lưu JSON:** In phiếu tổng hợp hoặc phiếu phụ huynh, xuất CSV phiên đo/học sinh, sao lưu và khôi phục toàn bộ kho bằng JSON.
10. **Tùy biến giao diện, Hình nền & Chia sẻ Public Link / QR:** Đổi Dark/Light mode, tải hình nền từ máy tính, chọn hiệu ứng cực quang, chia sẻ link `ais-pre` và mã QR cho nhiều máy tính/điện thoại.

---

## 4. CÁCH THỨC VẬN HÀNH, LUỒNG HOẠT ĐỘNG, CODE & THUẬT TOÁN TỪNG PHẦN

---

### PHẦN 1: Xác thực Google, Đồng bộ Realtime Cloud Firestore & Phân quyền Giáo viên (RBAC)

#### Hoạt động & Luồng vận hành:
1. Khi mở ứng dụng, `App.tsx` lắng nghe `onAuthStateChanged(auth, ...)` từ `src/lib/firebaseClient.ts`.
2. Nếu chưa đăng nhập → hiển thị `AuthGate.tsx`. Khi bấm **Đăng nhập bằng Google**, `signInWithGoogle()` gọi `signInWithPopup(auth, googleProvider)`.
3. Khi đã có `user`, `App.tsx` gọi:
   - `ensureUserRoot(user)`: tạo document gốc `users/{uid}` nếu tài khoản mới vào lần đầu (0 học sinh).
   - `subscribeSentTeacherInvites` & `subscribeReceivedTeacherInvites`: theo dõi lời mời gửi đi và lời mời nhận theo email.
   - `subscribeUserStorage(targetStorageUid, ...)`: đăng ký **6 listener `onSnapshot` song song** tới: `users/{uid}`, `students`, `sessions`, `alerts`, `analyses`, `objects`. Chỉ khi cả 6 nhánh tải xong (`emit()`), giao diện mới cập nhật `StorageSnapshot`.
4. **Luồng chia sẻ Gmail (`firestoreStorage.ts` & `firestore.rules`):**
   - Chủ kho gọi `inviteTeacherByGmail` → tạo bản ghi trong `teacherInvites` với `status: 'pending'`, `role: 'teacher'`.
   - Giáo viên được mời đăng nhập bằng đúng Gmail đó (`request.auth.token.email_verified == true`), nhấn Chấp nhận → `acceptTeacherInvite` dùng `writeBatch` vừa cập nhật invite sang `status: 'active'`, vừa ghi document thành viên tại `users/{ownerUid}/members/{teacherUid}`.
   - Luật bảo mật `firestore.rules` kiểm tra `isOwner(userId) || isAuthorizedTeacher(userId)` ở tầng server cho mọi thao tác đọc/ghi kho chung, đồng thời chặn `teacher` thực hiện `delete` trên `students`/`sessions`/`alerts`/`objects`.

#### Đoạn code & logic tiêu biểu (`src/lib/firestoreStorage.ts` & `firestore.rules`):
```ts
// src/lib/firestoreStorage.ts - Đồng bộ 6 luồng dữ liệu cùng lúc
const emit = () => {
  if (rootLoaded && studentsLoaded && sessionsLoaded && alertsLoaded && analysesLoaded && objectsLoaded) {
    onChange({ ...state, updatedAt: new Date().toISOString() });
  }
};
```
```javascript
// firestore.rules - Kiểm tra quyền Giáo viên hợp lệ trên kho chung
function isAuthorizedTeacher(userId) {
  return isVerified() &&
    exists(/databases/$(database)/documents/users/$(userId)/members/$(request.auth.uid)) &&
    get(/databases/$(database)/documents/users/$(userId)/members/$(request.auth.uid)).data.role == 'teacher' &&
    get(/databases/$(database)/documents/users/$(userId)/members/$(request.auth.uid)).data.ownerId == userId;
}
```

---

### PHẦN 2: Vòng lặp Camera AI thời gian thực & Tối ưu hiệu năng (`CameraView.tsx`)

#### Hoạt động & Luồng vận hành:
1. Khi bấm **Mở Camera**, `startWebcam()` xin luồng video qua `navigator.mediaDevices.getUserMedia` theo độ phân giải cấu hình (`auto = 640px`, hoặc `320..1280px`).
2. Nạp bộ giải WASM tại `/wasm` (`FilesetResolver.forVisionTasks('/wasm')`) và khởi tạo song song 2 mô hình AI:
   - `FaceLandmarker` (`face_landmarker.task` bản `float16`, `numFaces: maxFaces`, bật `outputFaceBlendshapes: true`, ngưỡng tin cậy `0.42`).
   - `ObjectDetector` (`efficientdet_lite2` bản `float16`, tự fallback sang `efficientdet_lite0` và `CPU` nếu thiết bị không hỗ trợ GPU, ngưỡng `0.28`, tối đa `16` vật thể).
3. Trong vòng lặp `requestAnimationFrame`:
   - Mỗi frame video chạy `landmarker.detectForVideo(vid, now)` để lấy 478 điểm mốc từng khuôn mặt và điểm `jawOpen` từ blendshape.
   - Bộ đếm vật thể (`objectDetector.detectForVideo`) chạy theo chu kỳ quét cấu hình (`scanRate`) để giảm tải CPU/GPU.
   - Độ sáng và độ nét khung hình (`brightness`, `sharpness`) được tính trên canvas phụ kích thước nhỏ (`probeCanvasRef`).
   - **Tách luồng render để đạt hiệu năng cao:** Vẽ overlay khung/điểm mặt/nhãn vật thể lên `<canvas>` diễn ra ngay trong `RAF` ở tốc độ khung hình đầy đủ, trong khi cập nhật state React (`setLiveList`, `setLiveObjects`, `setFps`) được **throttle mỗi 250ms (~4Hz)** nhằm tránh giật UI.

---

### PHẦN 3: Thuật toán Sinh trắc học Khuôn mặt & Chấm điểm Tập trung SEI (`visionEngine.ts`)

#### 3.1. Công thức tính các chỉ số sinh trắc học:

1. **EAR (Eye Aspect Ratio — Độ mở mắt):**
   Dùng 6 điểm mốc quanh mắt trái (`[33, 160, 158, 133, 153, 144]`) và mắt phải (`[362, 385, 387, 263, 373, 380]`):
   $$\text{EAR} = \frac{\|p_2 - p_6\| + \|p_3 - p_5\|}{2 \cdot \|p_1 - p_4\|}$$
   - Khi mắt mở bình thường: `EAR ≈ 0.27 – 0.34`. Khi nhắm mắt (`closed`): `earAvg < 0.235`.

2. **MAR (Mouth Aspect Ratio — Độ mở miệng):**
   Dùng môi trên (`13`), môi dưới (`14`), hai khóe miệng (`78`, `308`):
   $$\text{MAR} = \frac{\|p_{13} - p_{14}\|}{\|p_{78} - p_{308}\|}$$

3. **Tư thế đầu Head Pose (`computeHeadPose`):**
   - **Yaw (quay trái/phải):** $\text{yaw} = \frac{\text{nose.x} - \text{faceMidX}}{0.5 \cdot \text{faceW}} \times 42^\circ$
   - **Pitch (cúi/ngẩng đầu):** $\text{pitch} = \left(\frac{\text{nose.y} - \text{faceMidY}}{0.5 \cdot \text{faceH}} - 0.08\right) \times 38^\circ$ (Pitch dương lớn nghĩa là đầu cúi xuống).
   - **Roll (nghiêng đầu):** $\text{roll} = \text{atan2}(p_{263}.y - p_{33}.y, p_{263}.x - p_{33}.x) \times \frac{180}{\pi}$.

4. **Hướng nhìn Gaze (`computeGaze`):**
   Dùng tâm mống mắt trái (`468`) chuẩn hóa vào khung hốc mắt (`[33, 133, 159, 145]`):
   $$\text{gazeH} = \frac{\text{iris.x} - c_x}{w_{\text{eye}}}, \quad \text{gazeV} = \frac{\text{iris.y} - c_y}{h_{\text{eye}}}$$

5. **Khoảng cách ngồi (`computeDistanceCm`):**
   Ước lượng dựa trên khoảng cách hai khóe mắt ngoài (`33` và `263`, chuẩn giải phẫu người ≈ `6.3 cm`):
   $$\text{distanceCm} = \text{clamp}\left(25,\ 140,\ \text{round}\left(\frac{6.3 \times \text{frameW} \times 0.92}{\text{iodPx}}\right)\right)$$

6. **PERCLOS & BPM:**
   - $\text{PERCLOS} = \frac{\text{closedFrames}}{\text{totalFrames}}$ (số khung hình có `earAvg < 0.235`).
   - $\text{BPM} = \text{clamp}(4, 45, \text{round}(\text{blinkCount} / \text{elapsedMin}))$.

#### 3.2. Thuật toán tính điểm tập trung SEI (`scoreFaceMetrics`):
- Hệ số độ nhạy `sensMult` lấy từ cài đặt (`[1.05, 0.84, 0.68, 0.54]`), kết hợp với ngữ cảnh lớp học (`group_work` nới lỏng Yaw `×1.4`, `note_taking` nới lỏng Pitch `×1.3`) và `habitBaseline` riêng của từng học sinh.
- Tính tổng điểm phạt `penalty` theo thứ tự ưu tiên:
  - Ngáp (`yawnActive`): `+22` (`YAWN`)
  - Cúi đầu `> 10s` (`headDownActive`): `+26` (`HEAD_DOWN`)
  - Mắt nhắm dưới ngưỡng (`earAvg < earMin`): `+34` (`DROWSY`)
  - `PERCLOS > thrPerclos`: `+22` (`PERCLOS_HIGH`)
  - Quay/ngẩng đầu quá giới hạn: `+24` (`LOOK_AWAY`)
  - Lệch hướng nhìn ngang (`|gazeH|`): `+14` (`VISUAL_DRIFT`)
  - Bắt đầu cúi nhẹ `>= 400ms`: `+8`
- Công thức xuất **SEI** (giới hạn `12 – 99`):
```ts
const sei = Math.max(12, Math.min(99, Math.round(94 - penalty - Math.abs(yaw) * 0.22)));
```

---

### PHẦN 4: Thuật toán Nhận diện & Khóa danh tính 1-1 đa khuôn mặt (`visionEngine.ts`)

#### Vấn đề giải quyết:
MediaPipe có thể đổi thứ tự mảng khuôn mặt giữa các frame hoặc biểu cảm mặt thay đổi khi ngáp/nói. Hệ thống xử lý qua **3 bước toán học**:

1. **Trích xuất chữ ký khuôn mặt 24 tỷ lệ 3D (`extractFaceSignature`):**
   Đo khoảng cách 3D giữa 24 cặp điểm mốc xương mặt ổn định (hốc mắt, chân mày, sống mũi, gò má, xương hàm, cằm) rồi chia cho khoảng cách liên hốc mắt `iod = dist3d(pts[33], pts[263])`. Vector 24 chiều này **bất biến theo kích thước/khoảng cách xa gần** và **hạn chế nhiễu biểu cảm**.

2. **Hàm khoảng cách so khớp (`studentDistanceToSig`):**
   Với mỗi học sinh có tối đa 14 mẫu khuôn mặt đã lưu, tính khoảng cách kết hợp Euclid + Cosine với tâm cụm (`centroid`):
   $$\text{dist} = 0.55 \times \text{minSample} + 0.30 \times \text{centroidDist} + 0.15 \times \text{cosDist}$$

3. **Theo dõi không gian & Khóa 1-1 toàn cục (`matchFacesToPersistentTracks` + `assignFacesOneToOne`):**
   - Ghép khuôn mặt hiện tại với `prevTracks` (nhớ trong `3200ms`) theo hàm chi phí:
     $$\text{cost} = \text{spDist} \times 1.4 + \text{sigDist} \times 0.45 + \text{sizeRatio} \times 0.15$$
   - Khi ghép danh tính vào `StudentProfile`:
     - **Ưu tiên 1:** Gán thủ công (`manualOverridesByTrack[trackId]`).
     - **Ưu tiên 2:** Ghép toàn cục không trùng lặp (`usedStudentIds` đảm bảo 2 khuôn mặt trong cùng 1 frame **không bao giờ** nhận chung 1 tên). Áp dụng `inertiaBonus` (tối đa `0.042`) cho track đang khóa để chống nhấp nháy tên.
     - **Ưu tiên 3:** Giữ khóa liên tục nếu học sinh chỉ quay đầu/chớp mắt thoáng qua (`spDist <= 0.11`, `sigDist <= 0.24`).
   - **Tự động đăng ký không trùng lặp:** Thu thập đủ 12 mẫu ổn định từ `PendingFaceSlot`, kiểm tra lại qua `findAnyMatchingStudent(..., 0.175)` để chắc chắn chưa tồn tại trong kho rồi mới gọi `onAutoRegisterPerson`.
   - **Tự làm giàu mẫu (`shouldEnrichStudentSignature`):** Tự động bổ sung góc mặt/ánh sáng mới (`0.032 <= minD <= 0.135`, tối đa 14 mẫu) sau mỗi 12 giây.

---

### PHẦN 5: Máy trạng thái Phát hiện mất tập trung & Chu kỳ 5 lần (`visionEngine.ts` & `CameraView.tsx`)

Mỗi khuôn mặt có bộ đếm trạng thái độc lập (`FaceAccumulator`):

| Hành vi | Hàm xử lý | Điều kiện kích hoạt | Thời gian giữ | Cooldown | Hành động |
|---|---|---|---|---|---|
| **Ngáp rộng** | `evaluateYawnHold` | `mar >= 0.41` hoặc `(mar >= 0.34 && jawOpen >= 0.44)` | `500 ms` (`0.5s`) | `1800 ms` | Tăng `+1` lần mất tập trung, tăng `yawnCount` |
| **Cúi đầu lâu** | `evaluateHeadDown` | `pitchDeg >= headDownThreshold` | `10000 ms` (`10s`) | `5000 ms` | Tăng `+1` lần mất tập trung, phát tiếng bíp (`level 2`) |
| **Ngủ gật / Nhắm mắt** | `evaluateEyeClosure` | `earAvg < 0.235` | `2000 ms` (`2.0s`) | `5000 ms` | Tăng `+1` lần mất tập trung (`DROWSY`) |
| **Quay đầu / Lệch nhìn / PERCLOS** | Vòng lấy mẫu `1s` | `alertCode` nằm trong `DISTRACT_CODES` | Tại nhịp `1000 ms` | `1800 ms` | Tăng `+1` lần mất tập trung theo trạng thái |

**Cơ chế Chu kỳ 5 lần (`triggerDistractionEpisode`):**
```ts
activeAcc.sessionDistractions += 1;
activeAcc.streak += 1;
if (activeAcc.streak >= 5) {
  activeAcc.streak = 0; // Reset về 0 cho vòng 5 lần tiếp theo
  activeAcc.alertsTriggered += 1;
  const milestone = (activeAcc.initialAlertCount + activeAcc.alertsTriggered) * 5;
  // Tạo AlertRecord (level 3), phát beep, hiện Toast và lưu vào Firestore
  void onTriggerFiveEpisodeAlert(matchedStudent, alertRecord, 0, delta);
}
```

---

### PHẦN 6: Thuật toán YOLO / Nhận diện vật thể & Quy tắc 2 giây (`objectLabels.ts`, `objectRecognition.ts`, `CameraView.tsx`)

#### 6.1. Thuật toán phân biệt đồ vật chính xác (`pickBestObjectCategory` & `boxIoU`):
- Thay vì gắn nhãn vội vàng top-1 là `cell phone` khi điểm tự tin thấp hoặc hộp bao có tỉ lệ bất thường, thuật toán kiểm tra hình học:
  ```ts
  const area = normBox ? normBox.width * normBox.height : 0;
  const aspect = normBox ? normBox.width / Math.max(0.01, normBox.height) : 1;
  const geometryUnlikelyPhone = area > 0.22 || aspect > 1.75;
  ```
  Nếu hộp bao quá lớn hoặc quá dẹt ngang (`geometryUnlikelyPhone`) hoặc `score < 0.62`, hệ thống chọn ứng viên hợp lý hơn (như sách, điều khiển, laptop, chuột, túi xách...) nếu chênh lệch điểm `<= 0.17`.
- Trong chế độ phân tích ảnh tải lên (`objectRecognition.ts`), áp dụng thuật toán **IoU Non-Maximum Suppression (NMS)** với ngưỡng `iou >= 0.56` (hoặc `iou >= 0.32` nếu cùng nhãn) để loại bỏ khung nhận diện trùng lặp.

#### 6.2. Phân loại Đồ dùng học tập vs. Vật gây mất tập trung (`objectLabels.ts`):
- **`STUDY_ALLOWED_CATEGORIES` (Bỏ qua):** `person`, `book`, `laptop`, `keyboard`, `mouse`, `backpack`, `chair`, `dining table`, `pen`, `scissors`, `glasses`, `clock`, `bottle`, `cup`.
- **Các nhóm gây mất tập trung (`isDistractorObject`):**
  - *Thiết bị giải trí / liên lạc:* `cell phone`, `headphones`.
  - *Vui chơi / giải trí:* `tv`, `remote`, `teddy bear`, `sports ball`, `skateboard`, `tennis racket`, `cat`, `dog`,...
  - *Làm đẹp / cá nhân:* `hair drier`, `handbag`, `toothbrush`, `tie`, `umbrella`, `suitcase`.
  - *Đồ ăn / thức uống khác:* `apple`, `banana`, `sandwich`, `pizza`, `donut`, `cake`,...

#### 6.3. Quy tắc 2.0 giây & Đồng bộ Kho vật thể (`CameraView.tsx`):
1. Mỗi vật gây mất tập trung lọt vào khung hình được theo dõi thời gian tồn tại liên tục trong `distractorHoldRef`. Nếu vật rời khung dưới `1.2s` rồi xuất hiện lại thì giữ nhịp; quá `1.2s` thì reset bộ đếm.
2. Khi `holdMs >= 2000` (`DISTRACTOR_OBJECT_HOLD_TARGET_MS`):
   - Đánh dấu `triggeredDistraction = true`, kích hoạt cooldown `10000ms` (nếu vật vẫn nằm nguyên trên bàn sẽ đếm lại chu kỳ mới sau 10s).
   - Cộng **`+1` lần mất tập trung** cho học sinh chính (`primaryAcc`), nếu đủ mốc 5 thì tạo `AlertRecord` loại `PHONE_DETECTED` hoặc `OBJECT_DISTRACTION`.
   - Hiển thị banner trực tiếp trên màn hình Camera: `⚠ Vật gây mất tập trung: <Tên vật thể>`.
   - Ghi nhận vào tài liệu vật thể trong Cloud Firestore (`upsertDetectedObjectDoc`) và chuyển trạng thái `currentlyInFrame = false` khi vật rời khung (`markDetectedObjectExitedDoc`).

---

### PHẦN 7: Chatbox AI Chạy Ngầm & Hệ thống Đồ thị Thời gian (`backgroundBot.ts` + `App.tsx`)

#### Hoạt động & Cơ chế kích hoạt tự động:
- Không phụ thuộc API Gemini bên ngoài; toàn bộ logic phân tích chạy cục bộ, nhanh và không tốn chi phí token.
- Trong `App.tsx`, hệ thống tạo chữ ký trạng thái toàn cục `storageEvalFingerprint` (dựa trên số học sinh, số phiên, số cảnh báo, vật thể, ngôn ngữ).
- **2 cơ chế chạy ngầm:**
  1. **Debounce 2.5 giây** ngay khi phát hiện dữ liệu thay đổi (`storageEvalFingerprint` đổi).
  2. **Quét định kỳ mỗi 25 giây** (`setInterval(..., 25_000)`).
- So sánh chữ ký từng học sinh (`computeStudentEvalSignature`) để **chỉ cập nhật những học sinh có dữ liệu mới**, tránh ghi thừa lên Firestore.

#### Thuật toán phân tích & Vẽ biểu đồ:
1. **Phân tích xu hướng bằng Hồi quy tuyến tính (`linearTrendSlope`) & Độ lệch chuẩn (`stdDev`):**
   $$\text{slope} = \frac{n \sum (i \cdot y_i) - (\sum i)(\sum y_i)}{n \sum i^2 - (\sum i)^2}$$
   - `slope >= 2.2` → `improving` (Đang tiến bộ).
   - `slope <= -2.2` → `declining` (Giảm dần).
   - `stdDev >= 13` → `mixed` (Dao động).
   - Ngược lại → `stable` (Ổn định).
2. **Dựng chuỗi đồ thị (`buildTimelinePointsWithAlerts`):**
   - Nếu học sinh có 1 phiên đo: lấy chuỗi `series` chi tiết từng điểm bên trong phiên, ánh xạ số cảnh báo rơi vào từng khoảng thời gian tương ứng.
   - Nếu có nhiều phiên đo: sắp xếp theo thời gian kết thúc `endedAt` (tối đa 28 phiên gần nhất), ghép cặp `avgSei` với số cảnh báo của phiên đó.
   - Hiển thị trong `AnalysisView` dưới cả 2 dạng: **Đồ thị đường SEI kèm cột cảnh báo** và **Biểu đồ cột SEI**.
3. **Tự viết mô tả & gắn thẻ vào Storage (`evaluateStudentForStorage`):**
   - Tổng hợp `SEI TB`, `EAR`, `BPM`, khoảng cách ngồi, tổng lần mất tập trung, khung giờ phong độ cao nhất (`peakWindow`), nguyên nhân cảnh báo chính và danh sách vật xao nhãng.
   - Tự sinh thẻ hành vi (`Tập trung cao`, `Cần nghỉ mắt`, `Hay ngáp mỏi`, `Hay cúi đầu (>10s)`, `Ngồi hơi sát màn hình`, `Vật xao nhãng: ...`).
   - Giữ nguyên ghi chú do giáo viên tự nhập, chỉ cập nhật dòng tiền tố `[Bot tự đánh giá]` và trường `autoDescription` rồi đồng bộ lên Firestore.

---

### PHẦN 8: Học Thói quen Cá nhân (Habit Baseline), Ghi chú Viết tay, Hình nền & Public Link

1. **Học thói quen cá nhân (`applySessionToStudent` trong `storageClient.ts`):**
   - Mỗi lần lưu phiên đo, hệ thống cập nhật thói quen cá nhân bằng trung bình trượt mũ (**Exponential Moving Average**):
     $$\text{next} = \text{prev} \times (1 - w) + \text{sessionMetric} \times w \quad (w = 0.25 \text{ hoặc } 0.35)$$
   - Hồ sơ được đánh dấu **Đủ mốc (`ready = true`)** khi đạt tối thiểu `>= 5` phiên đo và `>= 10` phút hợp lệ.
   - Khoảng ổn định SEI cá nhân được đặt là `[meanSei - 9, meanSei + 9]`.

2. **Bảng viết tay vector SVG (`StorageView.tsx`):**
   - Sử dụng Pointer Events (`onPointerDown/Move/Up`) trên `<svg viewBox="0 0 420 160">`, lấy mẫu tọa độ khi dịch chuyển `>= 2px`, lưu thành mảng chuỗi SVG Path (`paths`) cùng màu bút vào `habitBaseline.handwrittenNotes`.

3. **Tùy biến hình nền (`wallpaperStore.ts`):**
   - Ảnh người dùng tải từ máy tính được vẽ lên canvas kích thước tối đa `1920×1080`, nén sang `image/webp` chất lượng `0.84` (tự giảm xuống JPEG `0.72` nếu > 1.8MB) và lưu theo UID trong `localStorage`, kết hợp lớp phủ làm dịu chữ (`dimOpacity`) và làm mờ hậu cảnh (`blurPx`).

4. **Xuất Link Public & QR (`server.ts` + `PublicLinkModal.tsx`):**
   - Backend `/api/public-info` tự động chuẩn hóa URL từ `ais-dev-` sang `ais-pre-` (URL chia sẻ công khai của Cloud Run).
   - Backend `/api/check-public-link` thực hiện HTTP GET probe timeout 5 giây để báo trạng thái link đã bật public hay chưa.
   - `PublicLinkModal.tsx` tạo mã QR chuẩn `ErrorCorrectionLevel: 'H'` kích thước `360px` cho phép tải về PNG hoặc chia sẻ qua Web Share API.

---

## 5. LUỒNG DỮ LIỆU TỔNG THỂ (END-TO-END PIPELINE)

```
[Webcam / Video]
   ├──► MediaPipe FaceLandmarker (478 điểm + Blendshapes)
   │       ├──► extractFaceSignature (24 tỷ lệ 3D) ──► assignFacesOneToOne (Khóa 1-1)
   │       └──► EAR / MAR / HeadPose / Gaze / PERCLOS / SEI
   │               ├──► Yawn >= 0.5s ──┐
   │               ├──► Cúi đầu > 10s ─┼─► +1 Mất tập trung ──► Đủ 5 lần ──► AlertRecord (Firestore) + Toast + Beep
   │               └──► Buồn ngủ >= 2s ┘
   │
   └──► MediaPipe ObjectDetector (COCO Multi-Class)
           └──► pickBestObjectCategory ──► Đồ dùng học tập? ──► Có: Bỏ qua
                                                           └── Không: Giữ >= 2.0s ──► +1 Mất tập trung + Object Vault (Firestore)
   │
   ▼
[Lưu phiên đo (saveSnapshotNow / stopAll)] ──► applySessionToStudent (Cập nhật Habit Baseline) ──► Firestore
   │
   ▼
[Background Focus Bot (Debounce 2.5s / Quét 25s)]
   ├──► Tính Linear Slope & StdDev ──► Cập nhật mô tả & tags vào StudentProfile (Storage)
   └──► Tổng hợp Timeline SEI + Cột cảnh báo ──► Hiển thị Biểu đồ (Overview / Analysis) & Báo cáo PDF/CSV
```
