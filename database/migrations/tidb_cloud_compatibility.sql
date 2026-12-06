-- Upgrade the existing TiDB Cloud schema for the current Spring services.
-- TiDB accepts IF [NOT] EXISTS on ALTER operations, so no stored procedures are needed.
-- Keep existing business rows and provider settings.
SET NAMES utf8mb4;

USE smart_cafe_identity_db;
ALTER TABLE OTP_Logs ADD COLUMN IF NOT EXISTS locked_until DATETIME(6) NULL;

USE smart_cafe_store_db;
ALTER TABLE Leave_Requests ADD COLUMN IF NOT EXISTS decision_note TEXT NULL;
ALTER TABLE Schedules ADD COLUMN IF NOT EXISTS confirmed_at DATETIME NULL;
ALTER TABLE Schedules
    MODIFY COLUMN status ENUM('Scheduled', 'Completed', 'Absent', 'Leave', 'Cancelled')
    NOT NULL DEFAULT 'Scheduled';
CREATE INDEX IF NOT EXISTS idx_schedules_staff_date ON Schedules (staff_id, work_date);
ALTER TABLE Schedules DROP INDEX IF EXISTS uq_staff_work_date;

USE smart_cafe_inventory_db;
ALTER TABLE Ingredients ADD COLUMN IF NOT EXISTS average_cost DECIMAL(10,2) NULL;
ALTER TABLE Outbox_Events ADD COLUMN IF NOT EXISTS error_message TEXT NULL;
ALTER TABLE Outbox_Events ADD COLUMN IF NOT EXISTS routing_key VARCHAR(100) NULL;
UPDATE Outbox_Events
SET routing_key = CASE event_type
    WHEN 'VariantAvailabilityChanged' THEN 'inventory.variant.availability.changed'
    WHEN 'PurchaseOrderCompleted' THEN 'inventory.purchase_order.completed'
    ELSE event_type
END
WHERE routing_key IS NULL;
ALTER TABLE Outbox_Events MODIFY COLUMN routing_key VARCHAR(100) NOT NULL;
ALTER TABLE Processed_Events MODIFY COLUMN event_id VARCHAR(64) NOT NULL;
ALTER TABLE Purchase_Orders
    MODIFY COLUMN status ENUM('Draft', 'Ordered', 'Partially_Received', 'Received', 'Cancelled', 'Pending', 'Completed')
    NOT NULL DEFAULT 'Draft';

USE smart_cafe_engagement_db;
ALTER TABLE Notifications
    ADD COLUMN IF NOT EXISTS event_id VARCHAR(36) NULL,
    ADD COLUMN IF NOT EXISTS recipient VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS purpose VARCHAR(40) NULL,
    ADD COLUMN IF NOT EXISTS attempt_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_error VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS expires_at DATETIME(6) NULL,
    ADD COLUMN IF NOT EXISTS updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
UPDATE Notifications SET event_id = UUID() WHERE event_id IS NULL;
ALTER TABLE Notifications MODIFY COLUMN event_id VARCHAR(36) NOT NULL;
ALTER TABLE Notifications MODIFY COLUMN user_id VARCHAR(36) NULL;
ALTER TABLE Notifications MODIFY COLUMN status VARCHAR(20) NOT NULL DEFAULT 'Pending';
CREATE UNIQUE INDEX IF NOT EXISTS uk_notifications_event_id ON Notifications (event_id);
ALTER TABLE Voucher_Redemptions ADD COLUMN IF NOT EXISTS request_hash VARCHAR(64) NULL;

-- Additive migration; preserves OTP, vouchers and loyalty data.
CREATE TABLE IF NOT EXISTS order_benefit_state (
    order_id BIGINT PRIMARY KEY,
    user_id VARCHAR(36) NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'Active',
    CONSTRAINT chk_benefit_state CHECK (status IN ('Active','Completed','Reversed'))
);

USE smart_cafe_catalog_db;
ALTER TABLE Products ADD COLUMN IF NOT EXISTS vat_rate DECIMAL(5,2) NOT NULL DEFAULT 8.00;

USE smart_cafe_payment_db;
ALTER TABLE Payments ADD COLUMN IF NOT EXISTS table_session_id BIGINT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_table_session ON Payments (table_session_id);

CREATE TABLE IF NOT EXISTS Invoice_Requests (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    request_code VARCHAR(40) NOT NULL UNIQUE,
    payment_id BIGINT NOT NULL,
    active_payment_lock BIGINT NULL UNIQUE COMMENT 'Set to payment_id while active/issued; NULL when REJECTED/CANCELLED',
    branch_id INT NOT NULL,
    table_session_id BIGINT NULL,
    customer_id VARCHAR(36) NULL,
    guest_access_token_hash VARCHAR(128) NULL,
    company_name VARCHAR(255) NOT NULL,
    tax_code VARCHAR(20) NOT NULL,
    company_address VARCHAR(500) NOT NULL,
    buyer_name VARCHAR(255) NULL,
    email VARCHAR(150) NOT NULL,
    phone VARCHAR(30) NULL,
    note VARCHAR(500) NULL,
    subtotal_amount DECIMAL(15,0) NOT NULL,
    tax_amount DECIMAL(15,0) NOT NULL,
    total_amount DECIMAL(15,0) NOT NULL,
    items_snapshot_json LONGTEXT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    rejection_reason VARCHAR(500) NULL,
    information_required_reason VARCHAR(500) NULL,
    failure_reason VARCHAR(500) NULL,
    provider_attempt_ref VARCHAR(100) NULL,
    email_status VARCHAR(30) NOT NULL DEFAULT 'NOT_SENT',
    email_sent_at DATETIME NULL,
    email_last_error VARCHAR(500) NULL,
    requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    accepted_by VARCHAR(50) NULL,
    processed_by VARCHAR(50) NULL,
    processed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT fk_invoice_requests_payment FOREIGN KEY (payment_id) REFERENCES Payments(id) ON DELETE RESTRICT,
    INDEX idx_inv_req_branch_status (branch_id, status, requested_at),
    INDEX idx_inv_req_payment (payment_id),
    INDEX idx_inv_req_customer (customer_id, created_at),
    INDEX idx_inv_req_tax_code (tax_code)
);

CREATE TABLE IF NOT EXISTS Invoice_Status_Histories (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    invoice_request_id BIGINT NOT NULL,
    previous_status VARCHAR(30) NULL,
    new_status VARCHAR(30) NOT NULL,
    action VARCHAR(50) NULL,
    changed_by VARCHAR(50) NOT NULL,
    changed_by_role VARCHAR(30) NULL,
    reason VARCHAR(500) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_inv_history_request FOREIGN KEY (invoice_request_id) REFERENCES Invoice_Requests(id) ON DELETE CASCADE,
    INDEX idx_inv_history_request (invoice_request_id, created_at)
);

CREATE TABLE IF NOT EXISTS Invoice_Provider_Configs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    provider_code VARCHAR(40) NOT NULL UNIQUE,
    provider_name VARCHAR(120) NOT NULL,
    branch_id INT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    is_active_default BOOLEAN NOT NULL DEFAULT FALSE,
    api_base_url VARCHAR(255) NULL,
    seller_name VARCHAR(255) NOT NULL,
    seller_tax_code VARCHAR(30) NOT NULL,
    seller_address VARCHAR(500) NOT NULL,
    seller_phone VARCHAR(30) NULL,
    seller_email VARCHAR(150) NULL,
    invoice_symbol VARCHAR(20) NOT NULL DEFAULT '1C26TAA',
    template_code VARCHAR(20) NOT NULL DEFAULT '1/001',
    default_food_vat_rate DECIMAL(5,2) NOT NULL DEFAULT 8.00,
    default_service_vat_rate DECIMAL(5,2) NOT NULL DEFAULT 8.00,
    mock_mode VARCHAR(40) NOT NULL DEFAULT 'SUCCESS',
    timeout_ms INT NOT NULL DEFAULT 10000,
    updated_by VARCHAR(50) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

ALTER TABLE Invoices
    ADD COLUMN IF NOT EXISTS invoice_request_id BIGINT NULL,
    ADD COLUMN IF NOT EXISTS payment_id BIGINT NULL,
    ADD COLUMN IF NOT EXISTS branch_id INT NULL,
    ADD COLUMN IF NOT EXISTS company_name VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS buyer_phone VARCHAR(30) NULL,
    ADD COLUMN IF NOT EXISTS seller_name VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS seller_tax_code VARCHAR(30) NULL,
    ADD COLUMN IF NOT EXISTS seller_address VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS seller_phone VARCHAR(30) NULL,
    ADD COLUMN IF NOT EXISTS provider_name VARCHAR(50) NULL,
    ADD COLUMN IF NOT EXISTS provider_reference VARCHAR(100) NULL,
    ADD COLUMN IF NOT EXISTS invoice_type VARCHAR(30) NULL DEFAULT 'ORIGINAL',
    ADD COLUMN IF NOT EXISTS xml_url VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS lookup_url VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS email_status VARCHAR(30) NOT NULL DEFAULT 'NOT_SENT',
    ADD COLUMN IF NOT EXISTS email_sent_at DATETIME NULL,
    ADD COLUMN IF NOT EXISTS email_last_error VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS issued_by VARCHAR(50) NULL,
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(50) NULL,
    ADD COLUMN IF NOT EXISTS updated_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS active_original_payment_lock BIGINT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_provider_reference ON Invoices (provider_reference);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_active_original_payment ON Invoices (active_original_payment_lock);
CREATE INDEX IF NOT EXISTS idx_invoices_request ON Invoices (invoice_request_id);
CREATE INDEX IF NOT EXISTS idx_invoices_payment ON Invoices (payment_id);

ALTER TABLE Invoice_Items
    ADD COLUMN IF NOT EXISTS product_id INT NULL,
    ADD COLUMN IF NOT EXISTS subtotal_amount DECIMAL(15,0) NULL,
    ADD COLUMN IF NOT EXISTS vat_amount DECIMAL(15,0) NULL;

INSERT INTO Invoice_Provider_Configs (
    provider_code, provider_name, branch_id, enabled, is_active_default, api_base_url,
    seller_name, seller_tax_code, seller_address, seller_phone, seller_email,
    invoice_symbol, template_code, default_food_vat_rate, default_service_vat_rate, mock_mode, timeout_ms
) VALUES
    ('MOCK', 'Mock E-Invoice Provider (Mô phỏng kiểm thử)', NULL, TRUE, TRUE, 'mock://smartcafe-einvoice',
     'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM', '0318889999', '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh', '02838221199', 'einvoice@smartcafe.vn',
     '1C26TAA', '1/001', 8.00, 8.00, 'SUCCESS', 10000),
    ('MISA_MEINVOICE', 'MISA meInvoice', NULL, FALSE, FALSE, 'https://testapi.meinvoice.vn',
     'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM', '0318889999', '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh', '02838221199', 'einvoice@smartcafe.vn',
     '1C26TMM', '1/001', 8.00, 8.00, 'SUCCESS', 15000),
    ('VIETTEL_SINVOICE', 'Viettel S-Invoice', NULL, FALSE, FALSE, 'https://api-vinvoice.viettel.vn',
     'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM', '0318889999', '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh', '02838221199', 'einvoice@smartcafe.vn',
     '1C26TVT', '1/001', 8.00, 8.00, 'SUCCESS', 15000),
    ('VNPT_INVOICE', 'VNPT Invoice', NULL, FALSE, FALSE, 'https://portaltool-miennam.vnpt-invoice.com.vn',
     'CÔNG TY TNHH SMART CAFÉ AI VIỆT NAM', '0318889999', '68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. Hồ Chí Minh', '02838221199', 'einvoice@smartcafe.vn',
     '1C26TVP', '1/001', 8.00, 8.00, 'SUCCESS', 15000)
ON DUPLICATE KEY UPDATE provider_code = provider_code;
