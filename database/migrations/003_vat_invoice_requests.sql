-- ============================================================================
-- Migration 003: VAT E-Invoice Request Workflow, Provider Config & Per-Item Tax
-- Idempotent migration for existing & fresh Smart Café AI MySQL databases
-- ============================================================================

-- 1. Catalog: Per-product VAT rate (avoids hardcoded global tax rate)
USE smart_cafe_catalog_db;

SET @col_exists := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = 'smart_cafe_catalog_db' AND TABLE_NAME = 'Products' AND COLUMN_NAME = 'vat_rate'
);
SET @sql := IF(@col_exists = 0,
    'ALTER TABLE Products ADD COLUMN vat_rate DECIMAL(5,2) NOT NULL DEFAULT 8.00 COMMENT ''Applicable VAT rate (%) for this product'' AFTER status',
    'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 2. Payment DB: Table Session link on Payments + VAT Invoice Requests, History, Provider Config & Extended Invoices
USE smart_cafe_payment_db;

SET @col_exists := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = 'smart_cafe_payment_db' AND TABLE_NAME = 'Payments' AND COLUMN_NAME = 'table_session_id'
);
SET @sql := IF(@col_exists = 0,
    'ALTER TABLE Payments ADD COLUMN table_session_id BIGINT NULL COMMENT ''Table session settled by this payment (when multi-order dine-in)'' AFTER branch_id, ADD INDEX idx_payments_table_session (table_session_id)',
    'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS Invoice_Requests (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    request_code VARCHAR(40) NOT NULL UNIQUE,
    payment_id BIGINT NOT NULL,
    active_payment_lock BIGINT NULL UNIQUE COMMENT 'Set to payment_id while request is active/issued; NULL when REJECTED/CANCELLED',
    branch_id INT NOT NULL,
    table_session_id BIGINT NULL,
    customer_id VARCHAR(36) NULL,
    guest_access_token_hash VARCHAR(128) NULL COMMENT 'SHA-256 hash of one-time token for QR guest ownership verification',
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
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING, NEED_INFORMATION, PROCESSING, ISSUED, FAILED, REJECTED, CANCELLED',
    rejection_reason VARCHAR(500) NULL,
    information_required_reason VARCHAR(500) NULL,
    failure_reason VARCHAR(500) NULL,
    provider_attempt_ref VARCHAR(100) NULL,
    email_status VARCHAR(30) NOT NULL DEFAULT 'NOT_SENT' COMMENT 'NOT_SENT, PENDING, SENT, FAILED',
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
    INDEX idx_inv_req_tax_code (tax_code),
    INDEX idx_inv_req_company (company_name(100))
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
    branch_id INT NULL COMMENT 'NULL = system-wide default',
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
    mock_mode VARCHAR(40) NOT NULL DEFAULT 'SUCCESS' COMMENT 'SUCCESS, FAIL, TIMEOUT_WITHOUT_ISSUE, TIMEOUT_ALREADY_ISSUED',
    timeout_ms INT NOT NULL DEFAULT 10000,
    updated_by VARCHAR(50) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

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
ON DUPLICATE KEY UPDATE provider_name = VALUES(provider_name);

-- Extend Invoices table idempotently
DELIMITER //
DROP PROCEDURE IF EXISTS migrate_invoices_003 //
CREATE PROCEDURE migrate_invoices_003()
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'invoice_request_id') THEN
        ALTER TABLE Invoices ADD COLUMN invoice_request_id BIGINT NULL AFTER id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'payment_id') THEN
        ALTER TABLE Invoices ADD COLUMN payment_id BIGINT NULL AFTER invoice_request_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'branch_id') THEN
        ALTER TABLE Invoices ADD COLUMN branch_id INT NULL AFTER payment_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'company_name') THEN
        ALTER TABLE Invoices ADD COLUMN company_name VARCHAR(255) NULL AFTER template_code;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'buyer_phone') THEN
        ALTER TABLE Invoices ADD COLUMN buyer_phone VARCHAR(30) NULL AFTER email;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'seller_name') THEN
        ALTER TABLE Invoices ADD COLUMN seller_name VARCHAR(255) NULL AFTER buyer_phone;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'seller_tax_code') THEN
        ALTER TABLE Invoices ADD COLUMN seller_tax_code VARCHAR(30) NULL AFTER seller_name;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'seller_address') THEN
        ALTER TABLE Invoices ADD COLUMN seller_address VARCHAR(500) NULL AFTER seller_tax_code;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'seller_phone') THEN
        ALTER TABLE Invoices ADD COLUMN seller_phone VARCHAR(30) NULL AFTER seller_address;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'provider_name') THEN
        ALTER TABLE Invoices ADD COLUMN provider_name VARCHAR(50) NULL AFTER lookup_code;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'provider_reference') THEN
        ALTER TABLE Invoices ADD COLUMN provider_reference VARCHAR(100) NULL UNIQUE AFTER provider_name;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'invoice_type') THEN
        ALTER TABLE Invoices ADD COLUMN invoice_type VARCHAR(30) NULL DEFAULT 'ORIGINAL' AFTER provider_reference;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'xml_url') THEN
        ALTER TABLE Invoices ADD COLUMN xml_url VARCHAR(255) NULL AFTER pdf_url;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'lookup_url') THEN
        ALTER TABLE Invoices ADD COLUMN lookup_url VARCHAR(255) NULL AFTER xml_url;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'is_simulated') THEN
        ALTER TABLE Invoices ADD COLUMN is_simulated BOOLEAN NOT NULL DEFAULT TRUE AFTER lookup_url;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'email_status') THEN
        ALTER TABLE Invoices ADD COLUMN email_status VARCHAR(30) NOT NULL DEFAULT 'NOT_SENT' AFTER relation_type;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'email_sent_at') THEN
        ALTER TABLE Invoices ADD COLUMN email_sent_at DATETIME NULL AFTER email_status;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'email_last_error') THEN
        ALTER TABLE Invoices ADD COLUMN email_last_error VARCHAR(500) NULL AFTER email_sent_at;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'issued_by') THEN
        ALTER TABLE Invoices ADD COLUMN issued_by VARCHAR(50) NULL AFTER issued_at;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'created_by') THEN
        ALTER TABLE Invoices ADD COLUMN created_by VARCHAR(50) NULL AFTER issued_by;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'updated_at') THEN
        ALTER TABLE Invoices ADD COLUMN updated_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoices' AND COLUMN_NAME = 'active_original_payment_lock') THEN
        ALTER TABLE Invoices ADD COLUMN active_original_payment_lock BIGINT NULL UNIQUE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoice_Items' AND COLUMN_NAME = 'product_id') THEN
        ALTER TABLE Invoice_Items ADD COLUMN product_id INT NULL AFTER line_no;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoice_Items' AND COLUMN_NAME = 'subtotal_amount') THEN
        ALTER TABLE Invoice_Items ADD COLUMN subtotal_amount DECIMAL(15,0) NULL AFTER unit_price;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Invoice_Items' AND COLUMN_NAME = 'vat_amount') THEN
        ALTER TABLE Invoice_Items ADD COLUMN vat_amount DECIMAL(15,0) NULL AFTER vat_rate;
    END IF;
END //
DELIMITER ;

CALL migrate_invoices_003();
DROP PROCEDURE IF EXISTS migrate_invoices_003;
