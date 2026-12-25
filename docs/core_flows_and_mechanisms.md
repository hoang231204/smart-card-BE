# Luồng Hoạt Động & Cơ Chế Chi Tiết Hệ Thống Smart Student Card

Tài liệu mô tả chi tiết kiến trúc, cơ chế bảo mật và luồng xử lý xuyên suốt 4 tầng:
**Giao diện (Admin Web / User App)** $\rightarrow$ **Backend (Routes / Middlewares / Controllers / Services)** $\rightarrow$ **Model / Database (Sequelize / MySQL)** $\rightarrow$ **Java Card Simulator (APDU)**

cho 5 nghiệp vụ cốt lõi:
1. Phát hành thẻ (Card Issuance & Provisioning)
2. Cơ chế Mã hóa & Chữ ký số (AES-256-GCM Envelope Encryption, PBKDF2, ECDSA secp256r1)
3. Xác thực PIN, Mở khóa hồ sơ & Đổi PIN
4. Sinh viên điểm danh bằng thẻ thông minh
5. Sinh viên thanh toán bằng thẻ thông minh

---

## Tổng quan 4 tầng xử lý

| Tầng | Thành phần chính | Vai trò |
| :--- | :--- | :--- |
| **Giao diện (UI)** | `admin-web` (Admin / Operator / Teacher), `user-app` (Student) | Thu thập thao tác người dùng, gửi HTTP request kèm JWT (`Authorization: Bearer ...`), hiển thị trạng thái & kết quả. |
| **Backend (BE)** | `routes/`, `middlewares/`, `validations/`, `controllers/`, `services/`, `utils/` | Xác thực JWT, kiểm tra phân quyền (`requirePermission` / `authenticateClient`), validate dữ liệu, điều phối nghiệp vụ, mã hóa/giải mã, đóng gói/giải mã APDU, xác minh chữ ký ECDSA. |
| **Model / DB** | Sequelize Models (`User`, `Student`, `Card`, `Wallet`, `Order`, `PaymentChallenge`, `Transaction`, `LedgerEntry`, `Classroom`, `AttendanceSession`, `ClassroomAttendance`, `ApduLog`, `AuditLog`) trên MySQL | Nguồn quyết định cuối về trạng thái nghiệp vụ, lưu dữ liệu mã hóa, khóa dòng (`SELECT ... FOR UPDATE`) đảm bảo toàn vẹn giao dịch, lưu nhật ký APDU & kiểm toán. |
| **Simulator (Sim)** | Java Card Simulator (HTTP API bọc `StudentCardApplet`) | Quản lý phiên thẻ ảo (`session`), lưu private key ECDSA bên trong chip (không bao giờ xuất ra ngoài), quản lý PIN/bộ đếm `counter`, thực thi lệnh APDU. |

---

## 1. Luồng Phát hành thẻ (Card Issuance & Provisioning)

### 1.1. API & Thành phần tham gia
- **Endpoint:**
  - Phát hành mới: `POST /api/v1/admin/cards/issue` (quyền `card_create`)
  - Thử lại khi lỗi giữa chừng: `POST /api/v1/admin/cards/:id/retry-provision`
  - Cấp lại thẻ mới (hủy thẻ cũ): `POST /api/v1/admin/cards/:id/reissue`
- **Service:** `card.service.ts` (`issueCard`, `executeProvisionPipeline`, `retryProvisionCard`), `apdu.service.ts`, `studentCrypto.service.ts`.
- **Model:** `Student`, `Card`, `ApduLog`.

### 1.2. Sơ đồ luồng (UI → BE → Model → Simulator)

```mermaid
sequenceDiagram
    autonumber
    participant UI as Giao diện (Admin Web)
    participant BE as Backend (Card Controller / Service)
    participant DB as Model / MySQL
    participant Sim as Java Card Simulator

    UI->>BE: POST /api/v1/admin/cards/issue { studentId, initialPin, appletAid? }
    BE->>BE: Validate JWT, quyền card_create, định dạng PIN (4-8 ký tự) & AID
    BE->>DB: Student.findByPk(studentId)
    DB-->>BE: Thông tin Student (hồ sơ mã hóa + photoBase64)
    BE->>DB: Card.create({ cardId: UUID, cardNumber, appletAid, cardStatus: 'PENDING' })
    DB-->>BE: Bản ghi Card ở trạng thái PENDING

    BE->>Sim: POST /sessions (tạo phiên thẻ ảo theo cardId)
    Sim-->>BE: { sessionId, status: 'READY', expiresAt }
    BE->>DB: Card.update({ simulatorSessionId, simulatorStatus: 'READY' })

    BE->>Sim: POST /sessions/:sid/install { appletAid }
    Sim-->>BE: { status: 'APPLET_INSTALLED' }
    BE->>Sim: APDU SELECT (00 A4 04 00 Lc AID)
    Sim-->>BE: SW 9000
    BE->>DB: ApduLog.create(SELECT)

    BE->>Sim: APDU GET_CARD_STATUS (80 12 00 00 06)
    Sim-->>BE: state=0 (UNINITIALIZED), keyInitialized=0

    BE->>Sim: APDU INITIALIZE_CARD (80 10 00 00 Lc proto|cardId(16B)|studentId|initialPin)
    Sim-->>BE: SW 9000 (Applet chuyển state=1 INITIALIZED)
    BE->>DB: ApduLog.create(INITIALIZE_CARD - đã mask PIN)

    BE->>Sim: APDU GENERATE_KEY_PAIR (80 30 00 00)
    Sim-->>BE: SW 9000 (Sinh cặp khóa ECDSA secp256r1 trong chip, state=2 ACTIVE)
    BE->>Sim: APDU GET_PUBLIC_KEY (80 31 00 00 43)
    Sim-->>BE: 65B uncompressed public key (04 || X || Y)
    BE->>BE: Chuyển 65B hex -> SPKI PEM (uncompressedPublicKeyToPem)
    BE->>DB: Card.update({ publicKeyHex, publicKeyPem })

    BE->>Sim: APDU VERIFY_PIN (80 20 ... initialPin)
    Sim-->>BE: SW 9000 (pinValidated=1)
    BE->>BE: Giải mã hồ sơ SV bằng Admin KEK, đóng gói chunk SET_PROFILE & WRITE_PHOTO
    BE->>Sim: APDU SET_PROFILE (chunks) & WRITE_PHOTO (chunks)
    Sim-->>BE: SW 9000

    BE->>BE: Bọc Master Key của SV theo PIN khởi tạo (PBKDF2 -> mkPinWrapped)
    BE->>DB: Student.update({ mkPinWrapped, mkPinSalt, mkKdfIterations })
    BE->>DB: Card.update({ cardStatus: 'ACTIVE', simulatorStatus: 'ACTIVE' })
    DB-->>BE: Cập nhật thành công
    BE-->>UI: 201 Created { cardId, cardNumber, cardStatus: 'ACTIVE', publicKeyHex, ... }
```

### 1.3. Cơ chế đảm bảo an toàn & phục hồi lỗi
- **Idempotent & Retry có kiểm soát:** Bản ghi `Card` được tạo ở trạng thái `PENDING` trước khi gọi Simulator. Nếu lỗi xảy ra ở bất kỳ bước nào (mất kết nối Simulator, lỗi APDU), thẻ **giữ nguyên `PENDING`** (không chuyển `ACTIVE`) và trả về `failedStep`. Khi Admin gọi `retry-provision`, BE đọc `GET_CARD_STATUS` để bỏ qua các bước đã xong (chấp nhận `9A0B` nếu đã init, `9A05` nếu đã sinh khóa) và tiếp tục từ bước lỗi.
- **Bảo mật nhật ký:** Mọi lệnh APDU nhạy cảm (`INITIALIZE_CARD`, `VERIFY_PIN`, `CHANGE_PIN`) đều bị che payload (`80100000[MASKED]`) trước khi ghi vào bảng `apdu_logs`.
- **Trạng thái BE là nguồn quyết định cuối:** `PENDING` $\rightarrow$ `ACTIVE` $\rightarrow$ (`SUSPENDED` / `BLOCKED`) $\rightarrow$ `REVOKED` (hủy vĩnh viễn; cấp lại thẻ sẽ tạo bản ghi `Card` mới).

---

## 2. Cơ chế Mã hóa & Chữ ký số

Hệ thống kết hợp **Mã hóa đối xứng 2 lớp (Envelope Encryption)** cho dữ liệu hồ sơ sinh viên và **Mật mã bất đối xứng (ECDSA)** cho xác thực thẻ & giao dịch.

### 2.1. Mã hóa hồ sơ sinh viên 2 lớp (AES-256-GCM + PBKDF2-HMAC-SHA256)
Triển khai tại `aesCrypto.ts` và `studentCrypto.service.ts`:

```mermaid
flowchart TD
    MK["Master Key (DEK) 256-bit ngẫu nhiên cho từng SV"]
    PROFILE["Hồ sơ sinh viên JSON (fullName, email, phone, ...)"]

    PROFILE -->|AES-256-GCM + IV 12B ngẫu nhiên| CIPHER["DB: profile_ciphertext, profile_iv, profile_auth_tag"]
    MK --> CIPHER

    ADMIN_KEK["ADMIN_KEK_AES_KEY (32B trong .env)"]
    MK -->|AES-256-GCM wrap + AAD = studentId| WRAP_ADMIN["DB: mk_admin_wrapped (v1:iv:tag:ct)"]
    ADMIN_KEK --> WRAP_ADMIN

    PIN["Mã PIN thẻ của Sinh viên"] -->|PBKDF2-HMAC-SHA256<br/>salt 16B, 100.000 vòng| PIN_KEK["KEK_PIN (32B)"]
    MK -->|AES-256-GCM wrap + AAD = studentId| WRAP_PIN["DB: mk_pin_wrapped + mk_pin_salt"]
    PIN_KEK --> WRAP_PIN
```

- **Tại sao dùng 2 lớp bọc khóa (Envelope Encryption)?**
  1. Mỗi sinh viên có một **Master Key (DEK)** 32 byte riêng biệt; dữ liệu hồ sơ `profile_ciphertext` được mã hóa trực tiếp bằng DEK với **AES-256-GCM** (vừa bảo mật vừa chống sửa đổi nhờ `authTag`).
  2. DEK được bọc bằng 2 đường độc lập, cả 2 đều gắn `AAD = studentId` (chống tráo khóa giữa 2 sinh viên):
     - **Đường Sinh viên (`mk_pin_wrapped`):** Dùng `KEK_PIN = PBKDF2-HMAC-SHA256(pin, salt_16B, 100_000, 32B)`. Khi sinh viên đổi PIN, BE chỉ giải bọc DEK bằng PIN cũ rồi bọc lại bằng PIN mới + salt mới (`rewrapStudentMasterKeyOnPinChange`) mà **không cần mã hóa lại hồ sơ**.
     - **Đường Quản trị (`mk_admin_wrapped`):** Dùng `ADMIN_KEK_AES_KEY` trong môi trường server để Admin xem/sửa hồ sơ và khôi phục DEK khi sinh viên quên PIN (Admin reset PIN).
  3. **Xóa khóa khỏi RAM (`zeroize`):** Mọi `Buffer` chứa `MK` và `KEK` đều được ghi đè bằng byte `0` trong khối `finally` ngay sau khi dùng xong.

### 2.2. Chữ ký số thẻ thông minh (ECDSA secp256r1 + SHA-256)
Triển khai tại `ecdsaCrypto.ts` và `apduCodec.ts`:
- **Sinh khóa trong chip:** Cặp khóa **ECDSA P-256 (`secp256r1`)** được sinh trực tiếp bên trong Java Card Applet (`GENERATE_KEY_PAIR`, `INS=0x30`). Private Key **không bao giờ rời khỏi thẻ**.
- **Lưu Public Key ở BE:** BE lấy 65 byte public key dạng uncompressed (`04 || X(32B) || Y(32B)`), ghép tiền tố ASN.1 SPKI DER của `secp256r1` thành chuẩn PEM và lưu trong bảng `cards`.
- **2 cơ chế ký số (định dạng chữ ký IEEE P1363 64 byte `R || S`):**
  1. **Xác thực thẻ điểm danh (`AUTHENTICATE_CARD`, `INS=0x52`):** Thẻ ký SHA-256 trên đúng **63 byte**:
     $$\text{"SSC:AUTH:V1" (11B)} \parallel \text{cardId (16B)} \parallel \text{challenge (32B)} \parallel \text{counter (4B big-endian)}$$
  2. **Ký giao dịch thanh toán (`SIGN_TRANSACTION`, `INS=0x50`):** Thẻ ký SHA-256 trên đúng **120 byte**:
     $$\text{payload116 (116B)} \parallel \text{counter (4B big-endian)}$$
     Trong đó `payload116` gồm: `proto(1B) || paymentId(16B) || cardId(16B) || amount(8B) || currency(3B) || merchantHash(32B) || challenge(32B) || expiresAtUnix(8B)`.

---

## 3. Luồng Xác thực PIN, Mở khóa hồ sơ & Đổi PIN

### 3.1. API & Thành phần tham gia
- **Xác thực PIN:** `POST /api/v1/cards/:id/verify-pin` (hoặc `/api/v1/admin/cards/:id/verify-pin`)
- **Mở khóa xem hồ sơ bằng PIN:** `POST /api/v1/cards/:id/unlock-details` và `GET /api/v1/students/:studentId/profile`
- **Đổi PIN:** `POST /api/v1/cards/:id/change-pin`
- **Service:** `card.service.ts` (`verifyCardPin`, `changeCardPin`), `studentCrypto.service.ts`.
- **Model:** `Card`, `Student`, `ApduLog`.

### 3.2. Sơ đồ luồng Xác thực PIN & Đổi PIN

```mermaid
sequenceDiagram
    autonumber
    participant UI as Giao diện (User App / Admin Web)
    participant BE as Backend (Validation / Card Service)
    participant DB as Model / MySQL
    participant Sim as Java Card Simulator

    rect rgb(235, 245, 255)
        Note over UI,Sim: Luồng A: Xác thực PIN (VERIFY_PIN)
        UI->>BE: POST /api/v1/cards/:id/verify-pin { pin }
        BE->>BE: Validate JWT, quyền sở hữu thẻ (STUDENT chỉ thao tác thẻ của mình), PIN 4-8 ký tự
        BE->>DB: Card.findByPk(cardId)
        BE->>BE: assertBackendCardUsable(card) (Chặn nếu PENDING / SUSPENDED / BLOCKED / REVOKED)
        BE->>Sim: Đảm bảo session sống & SELECT Applet
        BE->>Sim: APDU VERIFY_PIN (80 20 00 00 Lc len|pin)
        BE->>DB: ApduLog.create(VERIFY_PIN - đã mask PIN)
        alt SW = 9000 (Đúng PIN)
            Sim-->>BE: SW 9000 (pinValidated = 1 trong phiên thẻ)
            BE->>DB: Card.update({ pinBlocked: false, pinAttemptsRemaining: 3 })
            BE-->>UI: 200 OK { verified: true, attemptsRemaining: 3 }
        else SW = 63Cx (Sai PIN, còn x lần)
            Sim-->>BE: SW 63C2 / 63C1 / 63C0
            BE->>DB: Card.update({ pinAttemptsRemaining: x, pinBlocked: x==0, cardStatus: x==0 ? 'BLOCKED' : giữ nguyên })
            BE-->>UI: 401 WRONG_PIN { attemptsRemaining: x }
        else SW = 6983 hoặc 9A02 (Khóa thẻ do sai 3 lần)
            Sim-->>BE: SW 6983 / 9A02
            BE->>DB: Card.update({ pinBlocked: true, pinAttemptsRemaining: 0, cardStatus: 'BLOCKED' })
            BE-->>UI: 423 PIN_BLOCKED / CARD_BLOCKED
        end
    end

    rect rgb(235, 255, 240)
        Note over UI,Sim: Luồng B: Đổi PIN (CHANGE_PIN) + Bọc lại Master Key
        UI->>BE: POST /api/v1/cards/:id/change-pin { oldPin, newPin }
        BE->>BE: Validate định dạng & chặn newPin === oldPin (400 PIN_SAME_AS_OLD)
        BE->>DB: Card.findByPk(cardId) & assertBackendCardUsable(card)
        BE->>Sim: APDU CHANGE_PIN (80 21 00 00 Lc oldLen|oldPin|newLen|newPin)
        Sim-->>BE: SW 9000
        BE->>DB: Card.update({ pinBlocked: false, pinAttemptsRemaining: 3 })
        BE->>DB: Student.findByPk(card.studentId)
        BE->>BE: Giải bọc MK bằng oldPin -> bọc lại MK bằng newPin + salt mới
        BE->>DB: Student.update({ mkPinWrapped, mkPinSalt, mkKdfIterations })
        BE-->>UI: 200 OK { changed: true }
    end
```

### 3.3. Cơ chế bảo vệ khi xem hồ sơ (`getStudentProfile` / `unlock-details`)
- Khi sinh viên mở khóa chi tiết thẻ bằng PIN, BE kiểm tra **2 lớp độc lập**:
  1. Xác thực PIN thành công trên chip (`VERIFY_PIN` hoặc `GET_CARD_STATUS` trả `pinValidated = 1`).
  2. Dùng chính PIN vừa xác thực để dẫn xuất `KEK_PIN` qua PBKDF2, giải bọc `mk_pin_wrapped` $\rightarrow$ lấy `MK` $\rightarrow$ giải mã `profile_ciphertext` bằng AES-256-GCM.

---

## 4. Luồng Sinh viên Điểm danh bằng Thẻ thông minh

### 4.1. API & Thành phần tham gia
- **Endpoint:**
  - Giảng viên/Admin quẹt thẻ cho SV: `POST /api/v1/admin/attendance/sessions/:sessionId/tap`
  - Sinh viên tự quẹt điểm danh: `POST /api/v1/attendance/sessions/:sessionId/tap`
- **Service:** `attendance.service.ts` (`tapSessionAttendance`, `tapMySessionAttendance`), `apdu.service.ts`.
- **Model:** `Classroom`, `AttendanceSession`, `ClassroomAttendance`, `Card`, `ApduLog`.

### 4.2. Sơ đồ luồng Điểm danh (Check-in / Check-out)

```mermaid
sequenceDiagram
    autonumber
    participant UI as Giao diện (User App / Admin Web)
    participant BE as Backend (Attendance Service)
    participant DB as Model / MySQL
    participant Sim as Java Card Simulator

    UI->>BE: POST .../sessions/:sessionId/tap { phase: 'CHECK_IN' | 'CHECK_OUT', cardId / studentCode }
    BE->>DB: Tìm AttendanceSession & Classroom theo sessionId
    DB-->>BE: Thông tin ca học (sessionDate, startTime, endTime, lateGraceMinutes, enforceTimeWindow, status)
    BE->>BE: Kiểm tra quyền truy cập lớp, trạng thái ACTIVE (không LOCKED)
    BE->>BE: Kiểm tra ngày & khung giờ điểm danh (giờ VN)<br/>- CHECK_IN: từ (startTime - checkInEarly) đến trước checkOutWindowStart<br/>- CHECK_OUT: từ (endTime - checkOutEarly) đến (endTime + checkOutLate)

    BE->>DB: ClassroomAttendance.findOne({ sessionId, studentCode / cardId / cardNumber })
    DB-->>BE: Bản ghi điểm danh của SV trong ca học
    BE->>BE: Chặn nếu đã EXCUSED (nghỉ phép) hoặc CHECK_OUT khi chưa CHECK_IN

    BE->>DB: Card.findByPk(cardId) (kiểm tra thẻ ACTIVE và có publicKeyPem)
    BE->>BE: Sinh challenge ngẫu nhiên 32 byte (randomHex(32))
    BE->>Sim: SELECT Applet -> APDU AUTHENTICATE_CARD (80 52 00 00 20 challenge32B)
    Sim-->>BE: Trả về counter (4B) + signature64Hex (64B ECDSA) + SW 9000
    BE->>DB: ApduLog.create(AUTHENTICATE_CARD)

    BE->>BE: verifyCardAuthSignature() xác minh chữ ký ECDSA<br/>trên 63B: "SSC:AUTH:V1" || cardId || challenge || counter
    alt Chữ ký không hợp lệ
        BE-->>UI: 401 SIGNATURE_VERIFICATION_FAILED
    else Chữ ký hợp lệ
        BE->>BE: Tính trạng thái điểm danh:<br/>- CHECK_IN: ON_TIME (trễ <= lateGraceMinutes) hoặc LATE (+ lateMinutes)<br/>- CHECK_OUT: CHECKED_OUT hoặc LEFT_EARLY<br/>- completed = (ON_TIME && CHECKED_OUT)
        BE->>DB: ClassroomAttendance.update({ checkIn/OutTime, Status, Counter, SignatureHex, completed })
        DB-->>BE: Lưu thành công
        BE-->>UI: 200 OK { attendanceRow, cardVerifiedByChip: true }
    end
```

### 4.3. Điểm nổi bật của cơ chế điểm danh
- **Chống điểm danh hộ bằng thẻ giả:** Không chỉ đọc mã thẻ, BE gửi một `challenge` 32 byte ngẫu nhiên (nonce dùng 1 lần) xuống chip; chỉ thẻ thật giữ Private Key ECDSA mới ký được chữ ký hợp lệ cho `AUTHENTICATE_CARD`.
- **Lưu vết mật mã:** `checkInCounter`, `checkInSignatureHex`, `checkOutCounter`, `checkOutSignatureHex` được lưu trực tiếp trên bảng `classroom_attendances` phục vụ đối chiếu và chống chối bỏ.

---

## 5. Luồng Sinh viên Thanh toán bằng Thẻ thông minh

Thanh toán được tách thành 3 pha rõ ràng: **Tạo yêu cầu thanh toán (Order)** $\rightarrow$ **Khởi tạo phiên thử thách (Initiate)** $\rightarrow$ **Ký số & Khấu trừ nguyên tử (Confirm)**.

### 5.1. API & Thành phần tham gia
- **Tạo yêu cầu thanh toán:** `POST /api/v1/admin/orders` (Operator/Admin) hoặc `POST /api/v1/orders` (Student)
- **Khởi tạo thanh toán:** `POST /api/v1/payments/initiate` (hoặc `/api/v1/admin/payments/initiate`)
- **Xác nhận thanh toán:** `POST /api/v1/payments/confirm` (hoặc `/api/v1/admin/payments/confirm`)
- **Service:** `payment.service.ts` (`initiatePayment`, `confirmPayment`), `card.service.ts`, `apdu.service.ts`.
- **Model:** `Order`, `Card`, `PaymentChallenge`, `Wallet`, `Transaction`, `LedgerEntry`, `ApduLog`.

### 5.2. Sơ đồ luồng Thanh toán (Challenge-Response + ECDSA + Atomic Lock)

```mermaid
sequenceDiagram
    autonumber
    participant UI as Giao diện (Operator / User App)
    participant BE as Backend (Order & Payment Service)
    participant DB as Model / MySQL
    participant Sim as Java Card Simulator

    rect rgb(245, 245, 255)
        Note over UI,DB: Pha 1: Tạo yêu cầu thanh toán (Order)
        UI->>BE: POST .../orders { amount, studentId?, description? }
        BE->>DB: Order.create({ orderCode, staffId, studentId, totalAmount, status: 'PENDING' })
        DB-->>BE: { id: orderId, orderCode, totalAmount, status: 'PENDING' }
        BE-->>UI: 201 Created { orderId, orderCode, totalAmount }
    end

    rect rgb(255, 248, 235)
        Note over UI,DB: Pha 2: Khởi tạo Payment Challenge 116 byte
        UI->>BE: POST .../payments/initiate { orderId, cardId }
        BE->>DB: Order.findByPk(orderId) & Card.findByPk(cardId)
        BE->>BE: Kiểm tra Order=PENDING, Card=ACTIVE, không bị pinBlocked, có publicKeyPem
        BE->>BE: Sinh paymentId (UUID 16B), challenge (32B), merchantHash (SHA-256), expiresAt (+120s)<br/>Đóng gói chính xác payload116 (116 byte)
        BE->>DB: PaymentChallenge.create({ paymentId, orderId, cardId, amount, rawPayloadHex, expiresAtUnix, status: 'PENDING' })
        DB-->>BE: Lưu challenge thành công
        BE-->>UI: 201 Created { paymentId, amount, expiresAtUnix, status: 'PENDING' }
    end

    rect rgb(235, 255, 240)
        Note over UI,Sim: Pha 3: Xác thực PIN, Ký số ECDSA trên chip & Trừ tiền nguyên tử
        UI->>BE: POST .../payments/confirm { paymentId, pin? }
        BE->>DB: PaymentChallenge.findByPk(paymentId) & Card.findByPk(cardId)
        BE->>BE: Kiểm tra challenge PENDING & chưa hết hạn, Card ACTIVE & không pinBlocked

        alt Có truyền pin
            BE->>Sim: APDU VERIFY_PIN (80 20 ... pin)
            Sim-->>BE: SW 9000
        else Không truyền pin
            BE->>Sim: APDU GET_CARD_STATUS (80 12 00 00 06)
            Sim-->>BE: Xác nhận pinValidated === 1
        end

        BE->>Sim: APDU SIGN_TRANSACTION (80 50 00 00 74 payload116Hex)
        Sim-->>BE: counter (4B tăng dần trong chip) + signature64Hex (64B R||S) + SW 9000
        BE->>DB: ApduLog.create(SIGN_TRANSACTION)

        BE->>BE: verifyTransactionSignature() kiểm tra ECDSA secp256r1<br/>trên 120B = payload116 (116B) || counter (4B)
        alt Chữ ký KHÔNG hợp lệ
            BE->>DB: PaymentChallenge.update({ status: 'REJECTED' })<br/>Transaction.create({ verifyStatus: 'INVALID_SIGNATURE', cardCounter: null })
            BE-->>UI: 400 INVALID_SIGNATURE
        else Chữ ký hợp lệ
            BE->>DB: BEGIN TRANSACTION (SELECT ... FOR UPDATE)
            BE->>DB: Khóa dòng PaymentChallenge, Order, Card, Wallet
            BE->>BE: Kiểm tra Anti-Replay: counter > card.lastCounter<br/>Kiểm tra số dư: wallet.balance >= amount
            BE->>DB: Wallet.update({ balance: balanceBefore - amount })<br/>Card.update({ lastCounter: counter })<br/>PaymentChallenge.update({ status: 'USED' })<br/>Order.update({ status: 'PAID', studentId })<br/>Transaction.create({ txType: 'PAYMENT', verifyStatus: 'VERIFIED', cardCounter, signatureHex })<br/>LedgerEntry.bulkCreate([DEBIT STUDENT_WALLET, CREDIT MERCHANT_REVENUE])
            BE->>DB: COMMIT TRANSACTION
            DB-->>BE: Commit thành công
            BE-->>UI: 200 OK { transactionId, txCode, amount, balanceBefore, balanceAfter, cardCounter, orderStatus: 'PAID' }
        end
    end
```

### 5.3. Các lớp bảo mật chống gian lận trong luồng thanh toán
1. **Chống nghe lén / giả mạo thẻ:** Private key nằm trong chip Java Card, chữ ký ECDSA secp256r1 gắn chặt với `amount`, `orderCode` (`merchantHash`), `cardId`, `challenge` 32 byte và `expiresAt`. Nếu sửa dù chỉ 1 bit của số tiền hay payload, bước `verifyTransactionSignature` sẽ lập tức bác bỏ (`INVALID_SIGNATURE`) và lưu vết vào `transactions`.
2. **Chống phát lại (Anti-Replay Attack):**
   - Mỗi challenge chỉ được dùng 1 lần (`status: PENDING` $\rightarrow$ `USED`) và có thời hạn (`TTL = 120s`).
   - Bộ đếm đơn điệu `counter` trong chip tăng sau mỗi lần ký; BE kiểm tra nghiêm ngặt `decodedSig.counter > lockedCard.lastCounter` (nếu không thỏa, từ chối với `409 REPLAY_DETECTED`).
3. **Chống Race Condition / Trừ tiền âm (Double Spending):** Toàn bộ bước kiểm tra và cập nhật `PaymentChallenge`, `Order`, `Card`, `Wallet` chạy trong một **MySQL Transaction** sử dụng khóa mức dòng (`SELECT ... FOR UPDATE`), đảm bảo 2 request đồng thời trên cùng 1 ví không thể vượt qua kiểm tra số dư.
4. **Toàn vẹn kế toán (Auditability):** Mỗi giao dịch thanh toán đều sinh cặp bút toán kép cân bằng trong `ledger_entries` cùng bản ghi `transactions`.
