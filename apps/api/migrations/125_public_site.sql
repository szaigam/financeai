-- The public website: enquiries from the contact form, one-time links for password reset and email verification, and
-- the settings they use. Nothing here holds invented company details: the contact inbox and the legal name start empty
-- and the site says so until a Super Admin fills them in.
CREATE TABLE contact_inquiry_types (
  code VARCHAR(16) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  sort_order INT NOT NULL
) ENGINE=InnoDB;
-- @@
INSERT INTO contact_inquiry_types (code, label, sort_order) VALUES
  ('SALES', 'Sales and pricing', 1), ('SUPPORT', 'Product support', 2), ('PARTNERSHIP', 'Partnerships', 3), ('GENERAL', 'General enquiry', 4);
-- @@
CREATE TABLE contact_inquiries (
  id CHAR(36) PRIMARY KEY,
  type_code VARCHAR(16) NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL,
  company VARCHAR(160) NULL,
  subject VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'NEW',
  notification_status VARCHAR(16) NOT NULL,
  ip_hash CHAR(64) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_inquiry_status CHECK (status IN ('NEW','RESPONDED','CLOSED')),
  CONSTRAINT fk_inquiry_type FOREIGN KEY (type_code) REFERENCES contact_inquiry_types (code),
  INDEX idx_inquiry_created (status, created_at)
) ENGINE=InnoDB;
-- @@
CREATE TABLE account_tokens (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  purpose VARCHAR(12) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL,
  CONSTRAINT chk_account_token_purpose CHECK (purpose IN ('RESET','VERIFY')),
  CONSTRAINT fk_account_token_user FOREIGN KEY (user_id) REFERENCES users (id),
  INDEX idx_account_token_user (user_id, purpose, used_at)
) ENGINE=InnoDB;
-- @@
ALTER TABLE users ADD COLUMN email_verified_at DATETIME(3) NULL;
-- @@
INSERT IGNORE INTO platform_settings (setting_key, value, description) VALUES
  ('password_reset_minutes', '60', 'Minutes a password reset link stays valid'),
  ('email_verification_hours', '48', 'Hours an email verification link stays valid'),
  ('contact_inbox_email', '', 'Address that receives website enquiries by email (blank: stored for the Super Admin only)'),
  ('site_legal_entity', '', 'Legal name of the company operating this service, shown in the legal pages (blank: not yet provided)'),
  ('site_contact_email', '', 'Public contact address shown on the website (blank: not shown)'),
  ('public_requests_per_hour', '5', 'Contact and password-reset requests accepted per address per hour');
-- @@
-- Unauthenticated requests counted per hashed address, for the hourly limit on contact and reset requests.
CREATE TABLE public_request_log (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  kind VARCHAR(16) NOT NULL,
  ip_hash CHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  INDEX idx_public_request (kind, ip_hash, created_at)
) ENGINE=InnoDB;
