# Biểu đồ Cơ sở dữ liệu (ERD) — Smart Student Card

Cơ sở dữ liệu MySQL (InnoDB / `utf8mb4_unicode_ci`) gồm **22 bảng** được ánh xạ từ `src/api/v1/models/`, chia thành 4 nhóm nghiệp vụ chính:
1. **Tài khoản, Phân quyền & Danh mục đào tạo:** `roles`, `users`, `students`, `teachers`, `faculties`, `majors`, `student_classes`, `rooms`
2. **Thẻ thông minh & Nhật ký:** `cards`, `apdu_logs`, `audit_logs`
3. **Ví điện tử, Nạp tiền & Thanh toán ký số:** `wallets`, `orders`, `payment_challenges`, `transactions`, `ledger_entries`, `deposit_orders`, `vietqr_deposits`
4. **Điểm danh lớp học:** `classrooms`, `classroom_students`, `attendance_sessions`, `classroom_attendances`

---

## 1. Sơ đồ quan hệ thực thể (Entity-Relationship Diagram)

```mermaid
erDiagram
    roles ||--o{ users : "1:N SET NULL (role_id)"
    users ||--o| students : "1:1 RESTRICT (user_id)"
    users ||--o| teachers : "1:1 CASCADE (user_id)"
    students ||--o{ cards : "1:N RESTRICT (student_id)"
    students ||--o| wallets : "1:1 RESTRICT (student_id)"

    faculties ||--o{ majors : "1:N CASCADE (faculty_id)"
    majors ||--o{ student_classes : "1:N CASCADE (major_id)"

    users ||--o{ orders : "1:N operator/admin (staff_id)"
    students ||--o{ orders : "1:N (student_id)"
    orders ||--o{ payment_challenges : "1:N (order_id)"
    cards ||--o{ payment_challenges : "1:N (card_id)"

    students ||--o{ transactions : "1:N (student_id)"
    cards ||--o{ transactions : "1:N (card_id)"
    orders ||--o{ transactions : "1:N (order_id)"
    users ||--o{ transactions : "1:N actor (actor_user_id)"
    transactions ||--o{ ledger_entries : "1:N RESTRICT (transaction_id)"

    students ||--o{ deposit_orders : "1:N VNPay (student_id)"
    transactions |o--o| deposit_orders : "1:1 SET NULL (transaction_id)"
    students ||--o{ vietqr_deposits : "1:N VietQR (student_id)"
    transactions |o--o| vietqr_deposits : "1:1 SET NULL (transaction_id)"

    cards ||--o{ apdu_logs : "1:N audit (card_id)"

    rooms ||--o{ classrooms : "1:N SET NULL (room_id)"
    users ||--o{ classrooms : "1:N teacher (teacher_id)"
    classrooms ||--o{ classroom_students : "1:N CASCADE (classroom_id)"
    classrooms ||--o{ attendance_sessions : "1:N CASCADE (classroom_id)"
    attendance_sessions ||--o{ classroom_attendances : "1:N CASCADE (session_id)"
    classrooms ||--o{ classroom_attendances : "1:N CASCADE (classroom_id)"

    roles {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR title "VARCHAR(100)"
        TEXT description
        JSON permissions "Danh sách mã quyền"
        INT count_permissions "UNSIGNED DEFAULT 0"
        BOOLEAN deleted "DEFAULT false"
        DATETIME created_at
        DATETIME updated_at
    }

    users {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR username UK "VARCHAR(50) NOT NULL"
        VARCHAR password_hash "VARCHAR(255) bcrypt"
        ENUM role "STUDENT | ADMIN | OPERATOR | TEACHER"
        BIGINT role_id FK "NULLABLE -> roles.id"
        BOOLEAN is_active "DEFAULT true"
        DATETIME created_at
        DATETIME updated_at
    }

    students {
        VARCHAR student_id PK "VARCHAR(32) VD: SV001"
        BIGINT user_id FK,UK "UNSIGNED -> users.id"
        TEXT profile_ciphertext "AES-256-GCM base64 (mã hóa bằng DEK)"
        CHAR profile_iv "CHAR(24) 12B HEX"
        CHAR profile_auth_tag "CHAR(32) 16B HEX"
        TEXT mk_admin_wrapped "DEK bọc bằng ADMIN_KEK (AAD=student_id)"
        TEXT mk_pin_wrapped "DEK bọc bằng PBKDF2(PIN)"
        CHAR mk_pin_salt "CHAR(32) 16B HEX"
        INT mk_kdf_iterations "UNSIGNED DEFAULT 100000"
        MEDIUMTEXT photo_base64 "Ảnh thẻ SV"
        DATETIME created_at
        DATETIME updated_at
    }

    teachers {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT user_id FK,UK "-> users.id"
        VARCHAR teacher_code UK "VARCHAR(32)"
        VARCHAR full_name "VARCHAR(150)"
        VARCHAR email "VARCHAR(150)"
        VARCHAR phone "VARCHAR(32)"
        VARCHAR department "VARCHAR(128)"
        ENUM status "ACTIVE | LOCKED"
        DATETIME created_at
        DATETIME updated_at
    }

    faculties {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR code UK "VARCHAR(32)"
        VARCHAR name "VARCHAR(150)"
        ENUM status "ACTIVE | LOCKED"
        DATETIME created_at
        DATETIME updated_at
    }

    majors {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT faculty_id FK "-> faculties.id"
        VARCHAR name "VARCHAR(150)"
        ENUM status "ACTIVE | LOCKED"
        DATETIME created_at
        DATETIME updated_at
    }

    student_classes {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT major_id FK "-> majors.id"
        VARCHAR name "VARCHAR(100)"
        ENUM status "ACTIVE | LOCKED"
        DATETIME created_at
        DATETIME updated_at
    }

    rooms {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR code UK "VARCHAR(64)"
        VARCHAR name "VARCHAR(150)"
        VARCHAR building "VARCHAR(128)"
        INT capacity "UNSIGNED DEFAULT 60"
        ENUM status "ACTIVE | LOCKED"
        DATETIME created_at
        DATETIME updated_at
    }

    cards {
        CHAR card_id PK "CHAR(36) UUID v4"
        VARCHAR card_number UK "Số thẻ hiển thị"
        VARCHAR student_id FK "-> students.student_id"
        VARCHAR applet_aid "DEFAULT A00000000101"
        TEXT public_key_pem "SPKI PEM secp256r1"
        CHAR public_key_hex "CHAR(130) 65B 04||X||Y"
        INT last_counter "UNSIGNED Anti-Replay"
        ENUM card_status "PENDING | ACTIVE | SUSPENDED | BLOCKED | REVOKED"
        BOOLEAN pin_blocked "DEFAULT false"
        TINYINT pin_attempts_remaining "UNSIGNED DEFAULT 3"
        VARCHAR simulator_session_id "idx_cards_session"
        ENUM simulator_status "READY | APPLET_INSTALLED | ACTIVE | TERMINATED"
        DATETIME session_expires_at
        DATETIME created_at
        DATETIME updated_at
    }

    wallets {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR student_id FK,UK "-> students.student_id"
        BIGINT balance "UNSIGNED VND DEFAULT 0"
        DATETIME updated_at
    }

    orders {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR order_code UK "VARCHAR(32)"
        BIGINT staff_id FK "-> users.id"
        VARCHAR student_id FK "NULLABLE -> students.student_id"
        BIGINT total_amount "UNSIGNED min=1"
        VARCHAR description "VARCHAR(255) Mô tả khoản thu"
        ENUM status "PENDING | PAID | FAILED | CANCELLED"
        DATETIME created_at
        DATETIME updated_at
    }

    payment_challenges {
        CHAR payment_id PK "CHAR(36) UUID v4"
        BIGINT order_id FK "-> orders.id"
        CHAR card_id FK "-> cards.card_id"
        BIGINT amount "UNSIGNED"
        CHAR currency "CHAR(3) DEFAULT VND"
        CHAR merchant_hash_hex "CHAR(64) 32B SHA-256"
        CHAR challenge_hex UK "CHAR(64) 32B random nonce"
        CHAR raw_payload_hex "CHAR(232) 116B APDU payload"
        BIGINT expires_at_unix "UNSIGNED 8B timestamp"
        ENUM status "PENDING | USED | EXPIRED | REJECTED"
        DATETIME created_at
    }

    transactions {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        CHAR tx_code UK "CHAR(36) UUID v4"
        VARCHAR idempotency_key UK "Chống trùng nạp VNPay/VietQR"
        VARCHAR student_id FK "-> students.student_id"
        CHAR card_id FK "NULLABLE với TOP_UP"
        BIGINT order_id FK "NULLABLE với TOP_UP"
        BIGINT actor_user_id FK "-> users.id"
        ENUM tx_type "TOP_UP | PAYMENT"
        BIGINT amount "UNSIGNED min=1"
        BIGINT balance_before "UNSIGNED"
        BIGINT balance_after "UNSIGNED"
        INT card_counter "UNSIGNED UK(card_id, card_counter)"
        CHAR signature_hex "CHAR(128) 64B R||S"
        ENUM verify_status "NOT_APPLICABLE | VERIFIED | INVALID_SIGNATURE | REJECTED"
        VARCHAR failure_reason "VARCHAR(255)"
        DATETIME created_at
    }

    ledger_entries {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT transaction_id FK "-> transactions.id"
        ENUM account_type "SYSTEM_CASH | STUDENT_WALLET | MERCHANT_REVENUE"
        VARCHAR student_id "NULLABLE"
        ENUM entry_type "DEBIT | CREDIT"
        BIGINT amount "UNSIGNED min=1"
        BIGINT balance_after "UNSIGNED NULLABLE"
        DATETIME created_at
    }

    deposit_orders {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR vnp_txn_ref UK "VARCHAR(64)"
        VARCHAR student_id FK "-> students.student_id"
        BIGINT actor_user_id FK "-> users.id"
        CHAR card_id "NULLABLE"
        BIGINT amount "UNSIGNED"
        ENUM status "PENDING | SUCCESS | FAILED | EXPIRED"
        VARCHAR vnp_transaction_no "Mã GD VNPay"
        VARCHAR vnp_bank_code "Mã ngân hàng"
        VARCHAR vnp_response_code "VD: 00"
        BIGINT transaction_id FK "NULLABLE -> transactions.id"
        JSON raw_ipn_payload
        DATETIME expires_at
        DATETIME created_at
        DATETIME updated_at
    }

    vietqr_deposits {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR txn_ref UK "VARCHAR(64)"
        VARCHAR student_id FK "-> students.student_id"
        BIGINT actor_user_id FK "-> users.id"
        CHAR card_id "NULLABLE"
        BIGINT amount "UNSIGNED"
        VARCHAR transfer_content "Nội dung CK khớp webhook"
        VARCHAR bank_id
        VARCHAR account_no
        ENUM status "PENDING | SUCCESS | FAILED | EXPIRED"
        VARCHAR sepay_tx_id UK "ID giao dịch SePay"
        BIGINT paid_amount "UNSIGNED"
        BIGINT transaction_id FK "NULLABLE -> transactions.id"
        JSON raw_webhook_payload
        DATETIME expires_at
        DATETIME created_at
        DATETIME updated_at
    }

    classrooms {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR name "VARCHAR(255)"
        ENUM status "ACTIVE | LOCKED"
        BIGINT room_id FK "NULLABLE -> rooms.id"
        BIGINT teacher_id FK "-> users.id"
        INT check_in_early_minutes "DEFAULT 15"
        INT late_grace_minutes "DEFAULT 15"
        INT check_out_early_minutes "DEFAULT 45"
        INT check_out_late_minutes "DEFAULT 15"
        INT total_sessions "DEFAULT 10"
        INT max_excused_absences "DEFAULT 2"
        DATETIME created_at
        DATETIME updated_at
    }

    classroom_students {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT classroom_id FK "-> classrooms.id"
        VARCHAR student_code "UK(classroom_id, student_code)"
        VARCHAR full_name "VARCHAR(150)"
        VARCHAR class_name "VARCHAR(64)"
        VARCHAR card_number "VARCHAR(64)"
        CHAR card_id "CHAR(36)"
        DATETIME created_at
        DATETIME updated_at
    }

    attendance_sessions {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT classroom_id FK "-> classrooms.id"
        VARCHAR title "VARCHAR(150)"
        ENUM status "ACTIVE | LOCKED"
        VARCHAR room "VARCHAR(128)"
        DATE session_date
        VARCHAR start_time "HH:mm"
        VARCHAR end_time "HH:mm"
        INT late_grace_minutes "DEFAULT 10"
        BOOLEAN enforce_time_window "DEFAULT true"
        BIGINT created_by FK "-> users.id"
        DATETIME created_at
        DATETIME updated_at
    }

    classroom_attendances {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT classroom_id FK "-> classrooms.id"
        BIGINT session_id FK "-> attendance_sessions.id"
        VARCHAR student_code "UK(session_id, student_code)"
        VARCHAR full_name
        CHAR card_id
        VARCHAR check_in_time
        ENUM check_in_status "ON_TIME | LATE | ABSENT | EXCUSED"
        INT late_minutes "DEFAULT 0"
        BIGINT check_in_counter "Counter từ AUTHENTICATE_CARD"
        CHAR check_in_signature_hex "64B ECDSA"
        VARCHAR check_out_time
        ENUM check_out_status "CHECKED_OUT | LEFT_EARLY | NOT_CHECKED_OUT"
        BIGINT check_out_counter
        CHAR check_out_signature_hex "64B ECDSA"
        BOOLEAN completed "ON_TIME && CHECKED_OUT"
        DATETIME created_at
        DATETIME updated_at
    }

    apdu_logs {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR session_id "idx_apdu_session"
        CHAR card_id FK "NULLABLE"
        VARCHAR command_name "VARCHAR(32)"
        VARCHAR command_hex_masked "Đã che PIN [MASKED]"
        CHAR status_word "CHAR(4) VD: 9000, 63C2, 9A02"
        INT execution_time_ms "UNSIGNED"
        DATETIME created_at
    }

    audit_logs {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT actor_user_id "NULLABLE"
        VARCHAR actor_username "VARCHAR(64)"
        VARCHAR actor_role "VARCHAR(32)"
        VARCHAR action "VARCHAR(64)"
        ENUM severity "INFO | MEDIUM | HIGH | CRITICAL"
        VARCHAR student_id "NULLABLE"
        CHAR card_id "NULLABLE"
        ENUM result "SUCCESS | FAILED"
        VARCHAR ip_addr "VARCHAR(64)"
        VARCHAR description "VARCHAR(500)"
        JSON metadata
        DATETIME created_at
    }
```

---

## 2. Ràng buộc Bảo mật & Chỉ mục (Indexes) quan trọng

| Bảng | Chỉ mục / Ràng buộc | Mục đích |
| :--- | :--- | :--- |
| `transactions` | `UNIQUE uk_card_counter (card_id, card_counter)` | Chống tấn công phát lại (Anti-Replay) tuyệt đối ở tầng DB: 1 thẻ không thể có 2 giao dịch cùng `card_counter`. |
| `transactions` | `UNIQUE (idempotency_key)` | Đảm bảo mỗi đơn nạp VNPay/VietQR chỉ được cộng ví đúng 1 lần dù webhook gọi lặp. |
| `ledger_entries` | Bút toán kép bất biến (`updatedAt: false`) | Lưu cặp `DEBIT` / `CREDIT` cân bằng giữa `SYSTEM_CASH`, `STUDENT_WALLET`, `MERCHANT_REVENUE`. |
| `payment_challenges` | `UNIQUE (challenge_hex)` | Đảm bảo mỗi nonce 32 bytes là duy nhất, chỉ dùng 1 lần. |
| `wallets`, `orders`, `transactions`, `deposit_orders`, `vietqr_deposits` | Kiểu `BIGINT UNSIGNED` | MySQL tự chặn giá trị âm cho tiền tệ (`balance`, `amount`). |
| `students` | `profile_ciphertext`, `mk_admin_wrapped`, `mk_pin_wrapped`, `mk_pin_salt` | Mã hóa hồ sơ 2 lớp (Envelope Encryption: AES-256-GCM + PBKDF2-HMAC-SHA256 100.000 vòng, `AAD = student_id`). |
| `classroom_attendances` | `UNIQUE uq_session_student_code (session_id, student_code)` | Mỗi sinh viên chỉ có 1 bản ghi điểm danh cho mỗi ca học; lưu kèm chữ ký ECDSA + counter. |
| `apdu_logs` | `INDEX idx_apdu_session (session_id, created_at)` | Tra cứu nhanh nhật ký APDU theo phiên; dữ liệu PIN luôn được mask trước khi ghi. |
| `audit_logs` | `idx_audit_action_created`, `idx_audit_severity_created` | Truy vết toàn bộ thao tác quản trị (bất biến, `updatedAt: false`). |
