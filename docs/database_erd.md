# Biểu đồ Cơ sở dữ liệu (ERD) — Smart Student Card

Cơ sở dữ liệu MySQL (`cardcvdb` / InnoDB / `utf8mb4_unicode_ci`) gồm **10 bảng** được ánh xạ từ `src/api/v1/models/`.

---

## 1. Sơ đồ quan hệ thực thể (Entity-Relationship Diagram)

```mermaid
erDiagram
    users ||--o| students : "1:1 (user_id)"
    students ||--o{ cards : "1:N (student_id)"
    students ||--o| wallets : "1:1 (student_id)"
    users ||--o{ orders : "1:N staff tạo đơn (staff_id)"
    students ||--o{ orders : "1:N (student_id)"
    orders ||--|{ order_items : "1:N CASCADE (order_id)"
    menu_items ||--o{ order_items : "1:N (menu_item_id)"
    orders ||--o{ payment_challenges : "1:N (order_id)"
    cards ||--o{ payment_challenges : "1:N (card_id)"
    students ||--o{ transactions : "1:N (student_id)"
    cards ||--o{ transactions : "1:N (card_id)"
    orders ||--o{ transactions : "1:N (order_id)"
    users ||--o{ transactions : "1:N actor (actor_user_id)"
    cards ||--o{ apdu_logs : "1:N audit (card_id)"

    users {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR username UK "VARCHAR(50) NOT NULL"
        VARCHAR password_hash "VARCHAR(255) bcrypt"
        ENUM role "STUDENT | ADMIN | CANTEEN_STAFF"
        BOOLEAN is_active "DEFAULT true"
        DATETIME created_at
        DATETIME updated_at
    }

    students {
        VARCHAR student_id PK "VARCHAR(32) VD: SV001"
        BIGINT user_id FK,UK "UNSIGNED -> users.id"
        TEXT profile_ciphertext "AES-256-GCM base64"
        CHAR profile_iv "CHAR(24) 12B HEX"
        CHAR profile_auth_tag "CHAR(32) 16B HEX"
        DATETIME created_at
        DATETIME updated_at
    }

    cards {
        CHAR card_id PK "CHAR(36) UUID v4"
        VARCHAR student_id FK "-> students.student_id"
        VARCHAR applet_aid "DEFAULT A00000000101"
        TEXT public_key_pem "SPKI PEM secp256r1"
        CHAR public_key_hex "CHAR(130) 65B 04||X||Y"
        INT last_counter "UNSIGNED Anti-Replay"
        ENUM card_status "INIT | ACTIVE | BLOCKED | REVOKED"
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
        DATETIME updated_at "Không dùng created_at"
    }

    menu_items {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR code UK "VARCHAR(32)"
        VARCHAR name "VARCHAR(120)"
        BIGINT price "UNSIGNED min=1"
        BOOLEAN is_available "DEFAULT true"
        DATETIME created_at
        DATETIME updated_at
    }

    orders {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR order_code UK "VARCHAR(32)"
        BIGINT staff_id FK "-> users.id"
        VARCHAR student_id FK "NULLABLE -> students.student_id"
        BIGINT total_amount "UNSIGNED min=1"
        ENUM status "PENDING | PAID | FAILED | CANCELLED"
        DATETIME created_at
        DATETIME updated_at
    }

    order_items {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        BIGINT order_id FK "-> orders.id (CASCADE)"
        BIGINT menu_item_id FK "-> menu_items.id"
        INT quantity "UNSIGNED min=1"
        BIGINT unit_price "UNSIGNED"
        BIGINT line_total "UNSIGNED"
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

    apdu_logs {
        BIGINT id PK "UNSIGNED AUTO_INCREMENT"
        VARCHAR session_id "idx_apdu_session"
        CHAR card_id FK "NULLABLE"
        VARCHAR command_name "VARCHAR(32)"
        VARCHAR command_hex_masked "Đã che PIN [MASKED]"
        CHAR status_word "CHAR(4) VD: 9000, 63C2"
        INT execution_time_ms "UNSIGNED"
        DATETIME created_at
    }
```

---

## 2. Ràng buộc Bảo mật & Chỉ mục (Indexes) quan trọng

| Bảng | Chỉ mục / Ràng buộc | Mục đích |
| :--- | :--- | :--- |
| `transactions` | `UNIQUE uk_card_counter (card_id, card_counter)` | Chống tấn công phát lại (Anti-Replay) tuyệt đối ở tầng DB: 1 thẻ không thể có 2 giao dịch cùng `card_counter`. |
| `transactions` | `INDEX idx_tx_student_created (student_id, created_at)` | Tăng tốc truy vấn lịch sử giao dịch theo sinh viên và thời gian. |
| `payment_challenges` | `UNIQUE (challenge_hex)` | Đảm bảo mỗi nonce 32 bytes là duy nhất, chỉ dùng 1 lần. |
| `wallets`, `orders`, `transactions`, `menu_items` | Kiểu `BIGINT UNSIGNED` | MySQL tự chặn giá trị âm cho tiền tệ (`balance`, `amount`, `price`). |
| `students` | `profile_ciphertext`, `profile_iv`, `profile_auth_tag` | Không lưu họ tên/lớp/khoa dạng rõ; mã hóa bằng `AES-256-GCM`. |
| `apdu_logs` | `INDEX idx_apdu_session (session_id, created_at)` | Tra cứu nhanh nhật ký APDU theo phiên; dữ liệu PIN luôn được mask trước khi ghi. |
| `order_items` | `onDelete: CASCADE` từ `orders` | Xóa đơn hàng tự động dọn chi tiết món; các quan hệ tài chính khác dùng `RESTRICT` để bảo toàn audit. |
