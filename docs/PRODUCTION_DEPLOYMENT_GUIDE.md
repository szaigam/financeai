# FinAI Suite – Complete Production Deployment & Operations Runbook

## 1. System Architecture Overview

FinAI Suite is structured as a high-security, multi-tenant enterprise Financial SaaS platform consisting of four synchronized microservices:

```
                            [ Reverse Proxy / Load Balancer ]
                                            |
                    +-----------------------+-----------------------+
                    |                                               |
             [Port 3000]                                     [Port 4000]
         Next.js Web Frontend                            NestJS API Gateway
         (@finance-ai/web)                               (@finance-ai/api)
                    |                                               |
                    |                 +-----------------------------+
                    |                 |                             |
                    v                 v                             v
            [Port 3306]          [Port 8001]                   [Port 8002]
         MariaDB / MySQL       FastAPI Calculation Engine    FastAPI AI Microservice
         (ACID Ledger DB)      (Deterministic Math Core)     (FinAI-PIP / 13 Personas)
```

### Microservices Port & Protocol Specification
| Service | Name | Runtime | Port | Health Check |
| :--- | :--- | :--- | :--- | :--- |
| **Web Frontend** | `web` | Node.js 24 LTS / Next.js 16 (Turbopack) | `3000` | HTTP GET `/` |
| **API Gateway** | `api` | Node.js 24 LTS / NestJS | `4000` | HTTP GET `/api/health/liveness` |
| **Calculation Engine** | `calc` | Python 3.12 / FastAPI (Uvicorn) | `8001` | HTTP GET `/health` |
| **AI Intelligence Service** | `ai` | Python 3.12 / FastAPI (FinAI-PIP) | `8002` | HTTP GET `/health` |
| **Primary Relational Database** | `mysql` | MariaDB 10.4+ / MySQL 8.4+ | `3306` | `mysqladmin ping` |

---

## 2. Production Security & Environment Hardening

### 2.1 Generating Cryptographic Secrets
Run the following commands in an isolated terminal to generate production-grade 256-bit cryptographic keys:

```bash
# JWT Session Secret
openssl rand -hex 32

# Shared Secret between API and Python Calculation Engine
openssl rand -hex 32

# Master Data Encryption Key (AES-256) for PII and Connector Secrets
openssl rand -hex 32

# Database Password
openssl rand -base64 24
```

### 2.2 Security Checklist
- [x] **Strict Float Rejection:** `services/calc` uses `Decimal(19,4)` and `money.py` for all accounting, currency conversions, and DCF/LBO valuations.
- [x] **Tenant Scoping:** All SQL queries enforce `tenant_id` and role permissions (`ledger.read`, `ledger.write`, `admin.configure`).
- [x] **Maker-Checker Segregation:** Journal approvals, account write-offs, bank revaluations, and debt facilities require two distinct actors.
- [x] **Encrypted Secrets:** All database-stored API keys (Stripe, Razorpay, Zoho, Plaid) are sealed using AES-256.
- [x] **AI Read-Only Guardrails:** AI Copilot personas can only execute read tools (`list_periods`, `get_trial_balance`, etc.). Write or post tools are forbidden.

---

## 3. Deployment Method A: Docker Compose (Recommended)

### Step 1: Clone Repository and Configure `.env`
```bash
git clone <repository_url> /srv/financeai
cd /srv/financeai
cp .env.example .env
nano .env
```
Ensure all variables (`MYSQL_PASSWORD`, `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, `CALC_SHARED_SECRET`) are filled.

### Step 2: Build and Launch Containers
```bash
docker compose up -d --build
```

### Step 3: Verify Container Health
```bash
docker compose ps
```
All containers (`mysql`, `calc`, `ai`, `api`, `web`) should show status `Up (healthy)`.

### Step 4: Bootstrap the Initial Super Admin
```bash
docker compose exec api npm run operator:create
```

---

## 4. Deployment Method B: Native Bare-Metal / Systemd

### Step 1: System Dependencies
```bash
# Ubuntu / Debian
sudo apt update
sudo apt install -y nodejs npm python3 python3-venv mariadb-server openssl

# Node.js 24 LTS verification
node --version # v24.x.x
```

### Step 2: Database Initialization
```sql
CREATE DATABASE financeai CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'finance'@'localhost' IDENTIFIED BY 'YOUR_STRONG_PASSWORD';
GRANT ALL PRIVILEGES ON financeai.* TO 'finance'@'localhost';
FLUSH PRIVILEGES;
```

### Step 3: Install Dependencies & Run Database Migrations
```bash
cd /srv/financeai
npm ci

# Python Virtual Environment for Calculation & AI Engines
cd services/calc
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
deactivate

cd ../..
npm run migrate
```

### Step 4: Build Monorepo Workspaces
```bash
npm run build
```

### Step 5: Bootstrap Initial Super Admin Operator
```bash
export OPERATOR_EMAIL="admin@yourdomain.com"
export OPERATOR_NAME="Executive Super Admin"
export OPERATOR_PASSWORD="YourSecurePassword123!"
npm run operator:create -w apps/api
```

### Step 6: Start All Services via Production Daemon
```bash
npm start
```
*(Or configure Systemd services for `calc.service`, `ai.service`, `api.service`, and `web.service`)*.

---

## 5. Reverse Proxy Configuration (Nginx SSL)

Create `/etc/nginx/sites-available/financeai.conf`:

```nginx
server {
    listen 80;
    server_name finance.yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name finance.yourdomain.com;

    ssl_certificate /etc/letsencrypt/live/finance.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/finance.yourdomain.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    # Frontend Web Application
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Backend API Routing & Webhooks
    location /api/ {
        proxy_pass http://127.0.0.1:4000/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_read_timeout 120s;
    }
}
```

---

## 6. Verification and Health Checks

Execute the following commands to confirm production readiness:

```bash
# 1. Calculation Engine Health
curl -s http://127.0.0.1:8001/health
# Expected: {"status":"healthy"}

# 2. AI Platform Health
curl -s http://127.0.0.1:8002/health
# Expected: {"status":"healthy","service":"FinAI-PIP","runtime":"CPU_LOCAL"}

# 3. API Gateway Liveness & Readiness
curl -s http://127.0.0.1:4000/api/health/liveness
curl -s http://127.0.0.1:4000/api/health/readiness
# Expected: HTTP 200 {"status":"ok"}

# 4. Web Application Health
curl -I http://127.0.0.1:3000/
# Expected: HTTP 200 OK
```

---

## 7. Disaster Recovery & Database Backup Policy

### Automated Nightly Logical Backup
```bash
#!/bin/bash
BACKUP_DIR="/var/backups/financeai"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
mkdir -p "$BACKUP_DIR"

mysqldump --single-transaction --quick --lock-tables=false \
  -u finance -p"${MYSQL_PASSWORD}" financeai \
  | gzip > "${BACKUP_DIR}/financeai_${TIMESTAMP}.sql.gz"

# Retain last 30 daily backups
find "$BACKUP_DIR" -type f -name "*.sql.gz" -mtime +30 -delete
```

### Encryption Key Rotation Procedure
If `DATA_ENCRYPTION_KEY` must be rotated:
1. Append the current key to `DATA_ENCRYPTION_KEYS_PREVIOUS` in `.env`.
2. Generate a new 64-character hex key for `DATA_ENCRYPTION_KEY`.
3. Restart the API service.
4. Run the re-encryption command:
   ```bash
   npm run keys:rotate -w apps/api
   ```
5. Remove the old key from `DATA_ENCRYPTION_KEYS_PREVIOUS` and restart the service.
