# Biểu đồ Luồng Hoạt động — Smart Student Card Backend

Tài liệu trực quan hóa kiến trúc tổng thể và các luồng nghiệp vụ cốt lõi của hệ thống Backend (chia 2 phân hệ: **Admin Web** `/api/v1/admin/*` và **User App** `/api/v1/*`).

---

## 1. Kiến trúc tổng thể & Luồng xử lý Request

```mermaid
flowchart LR
    AdminUI["Admin Web (ADMIN / OPERATOR / TEACHER)"] -->|HTTPS + JWT| AdminAPI["Express Router (/api/v1/admin/*)"]
    ClientUI["User App (STUDENT)"] -->|HTTPS + JWT| ClientAPI["Express Router (/api/v1/*)"]

    AdminAPI --> Audit["adminAuditMiddleware"]
    Audit --> RBAC["authenticateJWT + requirePermission"]
    ClientAPI --> ClientAuth["authenticateClient (JWT + STUDENT)"]

    RBAC --> Validation["Validations (admin/* & client/*)"]
    ClientAuth --> Validation
    Validation --> Services["Business Services<br/>(Card / Wallet / Payment / VNPay / VietQR / Attendance)"]

    Services --> Lock["SessionLock (Mutex theo sessionId)"]
    Lock --> ApduSvc["APDU Service + Codec (14+ lệnh + Mask Log)"]
    ApduSvc -->|Bearer SIMULATOR_SERVICE_TOKEN| Sim["Java Card Simulator (jCardSim :8080)"]

    Services --> Crypto["Crypto Module<br/>(AES-256-GCM 2 lớp + PBKDF2 + ECDSA secp256r1)"]
    Services --> External["Cổng thanh toán<br/>(VNPay Sandbox / VietQR + SePay)"]
    Services --> DB[("MySQL (22 bảng + SELECT ... FOR UPDATE)")]
    ApduSvc -->|Ghi apdu_logs đã che PIN| DB
    Audit -->|Ghi audit_logs| DB
```

---

## 2. Luồng Phát hành thẻ & Retry Provisioning (`POST /api/v1/admin/cards/issue`)

```mermaid
sequenceDiagram
    actor Admin
    participant BE as Backend (/api/v1/admin)
    participant DB as MySQL
    participant Sim as Java Card Simulator

    Admin->>BE: POST /api/v1/admin/cards/issue (studentId, initialPin, appletAid?)
    BE->>DB: Kiểm tra Student & tạo bản ghi Card (cardStatus=PENDING, cardNumber)
    BE->>Sim: POST /sessions (createSession theo cardId)
    Sim-->>BE: sessionId, status=READY
    BE->>Sim: POST /applet/install & APDU SELECT (00 A4 04 00 Lc AID)
    Sim-->>BE: SW=9000

    BE->>Sim: APDU GET_CARD_STATUS (80 12 00 00 06)
    Note over BE: Kiểm tra trạng thái chip để hỗ trợ retry bỏ qua bước đã xong

    BE->>Sim: APDU INITIALIZE_CARD (80 10 ... cardId | studentId | initialPin)
    Sim-->>BE: SW=9000
    BE->>DB: Lưu apdu_logs (80100000[MASKED])

    BE->>Sim: APDU GENERATE_KEY_PAIR (80 30 00 00)
    Note over Sim: Sinh cặp khóa ECDSA secp256r1 (Private Key giữ kín trong chip)
    Sim-->>BE: SW=9000

    BE->>Sim: APDU GET_PUBLIC_KEY (80 31 00 00 43)
    Sim-->>BE: 65B Public Key (04||X||Y) + SW=9000
    BE->>BE: Convert 65B Uncompressed -> SPKI PEM
    BE->>DB: Card.update(publicKeyHex, publicKeyPem)

    BE->>Sim: APDU VERIFY_PIN -> SET_PROFILE (chunks) -> WRITE_PHOTO (chunks)
    Sim-->>BE: SW=9000

    BE->>BE: Bọc Master Key SV theo PIN (PBKDF2-HMAC-SHA256 -> mkPinWrapped)
    BE->>DB: Student.update(mkPinWrapped, mkPinSalt) & Card.update(cardStatus=ACTIVE)
    BE-->>Admin: 201 Created (cardId, cardNumber, cardStatus=ACTIVE)

    Note over BE,DB: Nếu lỗi giữa chừng -> giữ cardStatus=PENDING + trả failedStep<br/>Admin gọi POST /api/v1/admin/cards/:id/retry-provision để tiếp tục
```

---

## 3. Luồng Xác thực PIN, Đổi PIN & Giải mã hồ sơ 2 lớp (AES-256-GCM + PBKDF2)

```mermaid
sequenceDiagram
    actor Student as Sinh viên
    participant BE as Backend (/api/v1)
    participant DB as MySQL
    participant Sim as Java Card Simulator

    Student->>BE: POST /api/v1/cards/:id/verify-pin (pin)
    BE->>DB: Kiểm tra trạng thái BE (chặn PENDING / SUSPENDED / BLOCKED / REVOKED)
    BE->>Sim: APDU VERIFY_PIN (80 20 ... pin)
    BE->>DB: Lưu apdu_logs (80200000[MASKED])

    alt PIN đúng (SW = 9000)
        Sim-->>BE: SW=9000 (pinValidated = 1)
        BE->>DB: Cập nhật pinAttemptsRemaining=3, pinBlocked=false
        BE-->>Student: 200 OK (verified: true)
    else PIN sai (SW = 63Cx)
        Sim-->>BE: SW=63Cx (còn x lần)
        BE->>DB: Cập nhật pinAttemptsRemaining=x (nếu x=0 -> cardStatus=BLOCKED)
        BE-->>Student: 401 WRONG_PIN (attemptsRemaining: x)
    else Bị khóa (SW = 6983 hoặc 9A02)
        Sim-->>BE: SW=6983 / 9A02
        BE->>DB: Cập nhật pinBlocked=true, cardStatus=BLOCKED
        BE-->>Student: 423 PIN_BLOCKED / CARD_BLOCKED
    end

    Student->>BE: POST /api/v1/cards/:id/unlock-details (pin)
    BE->>Sim: Xác thực PIN trên chip (VERIFY_PIN -> SW=9000)
    BE->>DB: Đọc profile_ciphertext, mk_pin_wrapped, mk_pin_salt
    BE->>BE: KEK_PIN = PBKDF2(pin, salt, 100.000) -> unwrap MK -> AES-256-GCM decrypt -> zeroize RAM
    BE-->>Student: 200 OK (Hồ sơ sinh viên giải mã)

    Student->>BE: POST /api/v1/cards/:id/change-pin (oldPin, newPin)
    BE->>BE: Chặn newPin === oldPin (400 PIN_SAME_AS_OLD)
    BE->>Sim: APDU CHANGE_PIN (80 21 ... oldPin | newPin)
    Sim-->>BE: SW=9000
    BE->>BE: Giải bọc MK bằng oldPin -> bọc lại MK bằng newPin + salt mới
    BE->>DB: Student.update(mkPinWrapped, mkPinSalt)
    BE-->>Student: 200 OK (changed: true)
```

---

## 4. Luồng Sinh viên Điểm danh bằng Thẻ thông minh (`AUTHENTICATE_CARD`)

```mermaid
sequenceDiagram
    actor User as Giảng viên / Sinh viên
    participant BE as Backend (/api/v1)
    participant DB as MySQL
    participant Sim as Java Card Simulator

    User->>BE: POST .../sessions/:sessionId/tap (phase: CHECK_IN | CHECK_OUT, cardId / studentCode)
    BE->>DB: Kiểm tra Classroom & AttendanceSession (ACTIVE, không LOCKED)
    BE->>BE: Kiểm tra ngày học & khung giờ điểm danh (trừ khi enforceTimeWindow=false)
    BE->>DB: Tìm bản ghi ClassroomAttendance của SV trong ca học
    BE->>DB: Kiểm tra Card ACTIVE & có publicKeyPem

    BE->>BE: Sinh challenge ngẫu nhiên 32B
    BE->>Sim: APDU AUTHENTICATE_CARD (80 52 00 00 20 + challenge32B)
    Note over Sim: Ký ECDSA trên 63B ("SSC:AUTH:V1" || cardId || challenge || counter)
    Sim-->>BE: counter(4B) + signature(64B R||S) + SW=9000
    BE->>DB: Lưu apdu_logs (AUTHENTICATE_CARD)

    BE->>BE: verifyCardAuthSignature() bằng publicKeyPem
    alt Chữ ký hợp lệ
        BE->>BE: Tính trạng thái (ON_TIME / LATE / CHECKED_OUT / LEFT_EARLY / completed)
        BE->>DB: ClassroomAttendance.update(time, status, counter, signatureHex, completed)
        BE-->>User: 200 OK (Điểm danh thành công, cardVerifiedByChip=true)
    else Chữ ký sai
        BE-->>User: 401 SIGNATURE_VERIFICATION_FAILED
    end
```

---

## 5. Luồng Thanh toán bằng Chữ ký số ECDSA, Chống phát lại & Kế toán kép

```mermaid
sequenceDiagram
    actor Actor as Operator / Admin / Sinh viên
    participant BE as Backend (/api/v1)
    participant DB as MySQL
    participant Sim as Java Card Simulator

    Actor->>BE: 1. POST .../orders (amount, studentId?, description?)
    BE->>DB: Tạo Order (status=PENDING)
    BE-->>Actor: 201 Created (orderId, orderCode, totalAmount)

    Actor->>BE: 2. POST .../payments/initiate (orderId, cardId)
    BE->>DB: Kiểm tra Order=PENDING & Card=ACTIVE (không pinBlocked)
    BE->>BE: Sinh paymentId(16B), challenge(32B), merchantHash(32B), expiresAt(+120s)<br/>Đóng gói đúng 116 bytes (rawPayloadHex)
    BE->>DB: Lưu payment_challenges (status=PENDING)
    BE-->>Actor: 201 Created (paymentId, rawPayloadHex, expiresAtUnix)

    Actor->>BE: 3. POST .../payments/confirm (paymentId, pin?)
    BE->>DB: Kiểm tra challenge PENDING & chưa hết hạn, Card ACTIVE
    BE->>Sim: VERIFY_PIN (nếu có pin) hoặc GET_CARD_STATUS (pinValidated=1)

    BE->>Sim: APDU SIGN_TRANSACTION (80 50 00 00 74 + 116B payload)
    Note over Sim: Tăng counter nội bộ + ký ECDSA trên 120B (116B || 4B counter)
    Sim-->>BE: counter(4B) + 40 + signature(64B R||S) + SW=9000

    BE->>BE: Verify ECDSA secp256r1 (ieee-p1363) trên 120B bằng publicKeyPem

    alt Chữ ký KHÔNG hợp lệ
        BE->>DB: challenge=REJECTED + Insert transactions (INVALID_SIGNATURE)
        BE-->>Actor: 400 INVALID_SIGNATURE (Không trừ tiền)
    else Chữ ký hợp lệ
        BE->>DB: BEGIN TRANSACTION + SELECT ... FOR UPDATE (challenge, order, card, wallet)
        Note over BE,DB: Kiểm tra: counter > lastCounter (Anti-Replay) & balance >= amount
        alt Đủ điều kiện
            BE->>DB: Trừ wallet.balance, cập nhật card.lastCounter, challenge=USED, order=PAID
            BE->>DB: Insert transactions (txType=PAYMENT, verifyStatus=VERIFIED)
            BE->>DB: Insert ledger_entries (DEBIT STUDENT_WALLET / CREDIT MERCHANT_REVENUE)
            BE->>DB: COMMIT
            BE-->>Actor: 200 OK (balanceAfter, cardCounter, orderStatus=PAID)
        else Thiếu tiền hoặc trùng counter
            BE->>DB: ROLLBACK toàn bộ
            BE-->>Actor: 400 INSUFFICIENT_BALANCE / 409 REPLAY_DETECTED
        end
    end
```

---

## 6. Luồng Nạp tiền ví qua VNPay & VietQR (SePay)

```mermaid
sequenceDiagram
    actor Student as Sinh viên
    participant BE as Backend (/api/v1/payments)
    participant DB as MySQL
    participant GW as VNPay / SePay

    rect rgb(235, 245, 255)
        Note over Student,GW: Nạp qua VNPay (Return + IPN + QueryDR Reconcile)
        Student->>BE: POST /vnpay/create-deposit (amount)
        BE->>DB: DepositOrder.create (status=PENDING, vnp_txn_ref)
        BE-->>Student: paymentUrl (ký HMAC-SHA512)
        Student->>GW: Thanh toán trên cổng VNPay
        GW-->>Student: Redirect GET /vnpay/return (chỉ hiển thị UI)
        GW->>BE: Webhook GET /vnpay/ipn (Source of Truth)
        BE->>BE: Verify HMAC-SHA512, kiểm tra tồn tại & khớp số tiền
        BE->>DB: BEGIN TX (FOR UPDATE) -> Cộng wallet.balance + Transaction (idempotency_key) + LedgerEntry + DepositOrder=SUCCESS
        BE-->>GW: { RspCode: "00", Message: "Confirm Success" }
        Note over BE,GW: Worker định kỳ 5 phút gọi QueryDR đối soát đơn PENDING quá hạn
    end

    rect rgb(235, 255, 240)
        Note over Student,GW: Nạp qua VietQR + SePay Webhook
        Student->>BE: POST /vietqr/create-deposit (amount)
        BE->>DB: VietqrDeposit.create (status=PENDING, transfer_content, qrUrl)
        BE-->>Student: qrUrl + transfer_content
        Student->>GW: Quét mã QR chuyển khoản ngân hàng
        GW->>BE: POST /vietqr/webhook (Authorization: Apikey)
        BE->>DB: BEGIN TX (FOR UPDATE) -> Khớp transfer_content -> Cộng wallet.balance + Transaction + LedgerEntry + VietqrDeposit=SUCCESS
        BE-->>GW: 200 OK
    end
```
