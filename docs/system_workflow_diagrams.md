# Biểu đồ Luồng Hoạt động — Smart Student Card Backend

Tài liệu trực quan hóa kiến trúc và 4 luồng nghiệp vụ chính của hệ thống Backend (`/api/v1`).

---

## 1. Kiến trúc tổng thể & Luồng xử lý Request

```mermaid
flowchart LR
    Client["Client (FE / Postman)"] -->|HTTPS + JWT Bearer| API["Express API (/api/v1)"]
    API --> Auth["Auth & RBAC Middleware"]
    Auth --> Services["Business Services (Card / Wallet / Payment)"]

    Services --> Lock["SessionLock (Mutex theo sessionId)"]
    Lock --> ApduSvc["APDU Service + Codec (11 lệnh + Mask Log)"]
    ApduSvc -->|Bearer SIMULATOR_SERVICE_TOKEN| Sim["Java Card Simulator (jCardSim :8080)"]

    Services --> Crypto["Crypto Module (AES-256-GCM & ECDSA secp256r1)"]
    Services --> DB[("MySQL cardcvdb (10 bảng + FOR UPDATE)")]
    ApduSvc -->|Ghi apdu_logs đã che PIN| DB
```

---

## 2. Luồng Phát hành thẻ ảo (`POST /api/v1/cards/issue`)

```mermaid
sequenceDiagram
    actor Admin
    participant BE as Backend (/api/v1)
    participant DB as MySQL
    participant Sim as Java Card Simulator

    Admin->>BE: POST /api/v1/cards/issue (studentId, initialPin)
    BE->>DB: Kiểm tra Student tồn tại
    BE->>Sim: POST /api/v1/simulators (createSession)
    Sim-->>BE: sessionId, status=READY
    BE->>DB: Lưu Card (status=INIT, sessionId)

    BE->>Sim: POST /applet/install (AID: A00000000101)
    Sim-->>BE: status=APPLET_INSTALLED

    BE->>Sim: APDU SELECT (00 A4 04 00 06 A00000000101)
    Sim-->>BE: SW=9000

    BE->>Sim: APDU INITIALIZE_CARD (80 10 ... PIN)
    Sim-->>BE: SW=9000
    BE->>DB: Lưu apdu_logs (80100000[MASKED])

    BE->>Sim: APDU GENERATE_KEY_PAIR (80 30 00 00)
    Note over Sim: Sinh cặp khóa ECDSA secp256r1 (Private Key giữ kín trong thẻ)
    Sim-->>BE: SW=9000

    BE->>Sim: APDU GET_PUBLIC_KEY (80 31 00 00 43)
    Sim-->>BE: 01 41 + 65B Public Key (04||X||Y) + SW=9000

    BE->>BE: Convert 65B Uncompressed -> SPKI PEM
    BE->>DB: Cập nhật Card (publicKeyPem, status=ACTIVE)
    BE-->>Admin: 201 Created (cardId, sessionId, publicKeyPem)
```

---

## 3. Luồng Xác thực PIN & Xem hồ sơ mã hóa AES

```mermaid
sequenceDiagram
    actor Student as Sinh viên
    participant BE as Backend (/api/v1)
    participant DB as MySQL
    participant Sim as Java Card Simulator

    Student->>BE: POST /api/v1/cards/:id/verify-pin (pin)
    BE->>Sim: APDU VERIFY_PIN (80 20 ... pin)
    BE->>DB: Lưu apdu_logs (80200000[MASKED])

    alt PIN đúng (SW = 9000)
        Sim-->>BE: SW=9000 (validated = 1)
        BE->>DB: Cập nhật pinAttemptsRemaining=3, pinBlocked=false
        BE-->>Student: 200 OK (verified: true)
    else PIN sai (SW = 63Cx)
        Sim-->>BE: SW=63Cx (còn x lần)
        BE->>DB: Cập nhật pinAttemptsRemaining=x
        BE-->>Student: 401 WRONG_PIN (attemptsRemaining: x)
    else Sai quá 3 lần (SW = 6983)
        Sim-->>BE: SW=6983 (khóa thẻ)
        BE->>DB: Cập nhật pinBlocked=true, cardStatus=BLOCKED
        BE-->>Student: 423 PIN_BLOCKED
    end

    Student->>BE: GET /api/v1/students/:studentId/profile
    BE->>Sim: APDU GET_CARD_STATUS (80 12 00 00 06)
    Sim-->>BE: state, pinBlocked, attempts, validated, ...

    alt validated == 1
        BE->>DB: Lấy profileCiphertext, iv, authTag
        BE->>BE: Giải mã AES-256-GCM (PROFILE_AES_KEY)
        BE-->>Student: 200 OK (fullName, className, faculty)
    else validated == 0
        BE-->>Student: 403 PIN_NOT_VERIFIED
    end
```

---

## 4. Luồng Thanh toán căn tin bằng Chữ ký số ECDSA & Chống phát lại

```mermaid
sequenceDiagram
    actor Staff as Nhân viên căn tin / SV
    participant BE as Backend (/api/v1)
    participant DB as MySQL
    participant Sim as Java Card Simulator

    Staff->>BE: 1. POST /api/v1/orders (items)
    BE->>DB: Tạo Order (PENDING) + OrderItems
    BE-->>Staff: 201 Created (orderId, totalAmount)

    Staff->>BE: 2. POST /api/v1/payments/initiate (orderId, cardId)
    BE->>BE: Sinh paymentId(16B), challenge(32B), merchantHash(32B), expiresAt(8B)
    BE->>BE: Đóng gói đúng 116 bytes (rawPayloadHex)
    BE->>DB: Lưu payment_challenges (status=PENDING)
    BE-->>Staff: 201 Created (paymentId, rawPayloadHex, expiresAtUnix)

    Staff->>BE: 3. POST /api/v1/payments/confirm (paymentId, pin?)
    BE->>DB: Kiểm tra challenge PENDING & chưa hết hạn
    BE->>Sim: VERIFY_PIN (nếu có pin) hoặc GET_CARD_STATUS (validated=1)

    BE->>Sim: APDU SIGN_TRANSACTION (80 50 00 00 74 + 116B payload)
    Note over Sim: Tăng counter nội bộ + ký ECDSA trên 120B (116B || 4B counter)
    Sim-->>BE: counter(4B) + 40 + signature(64B R||S) + SW=9000

    BE->>BE: Ghép 120B (116B gốc từ DB || 4B counter)
    BE->>BE: Verify ECDSA secp256r1 (ieee-p1363) bằng publicKeyPem

    alt Chữ ký KHÔNG hợp lệ (TC05)
        BE->>DB: Đánh dấu challenge=REJECTED + Ghi transactions (INVALID_SIGNATURE)
        BE-->>Staff: 400 INVALID_SIGNATURE (Không trừ tiền)
    else Chữ ký hợp lệ
        BE->>DB: BEGIN TRANSACTION + SELECT ... FOR UPDATE (challenge, order, card, wallet)
        Note over BE,DB: Kiểm tra: counter > lastCounter (Anti-Replay) & balance >= amount
        alt Đủ điều kiện
            BE->>DB: Trừ wallet.balance, cập nhật card.lastCounter, challenge=USED, order=PAID
            BE->>DB: Insert transactions (txType=PAYMENT, verifyStatus=VERIFIED)
            BE->>DB: COMMIT
            BE-->>Staff: 200 OK (balanceAfter, cardCounter, orderStatus=PAID)
        else Thiếu tiền hoặc trùng counter (TC04 / TC06)
            BE->>DB: ROLLBACK toàn bộ
            BE-->>Staff: 400 INSUFFICIENT_BALANCE / 409 REPLAY_DETECTED
        end
    end
```
