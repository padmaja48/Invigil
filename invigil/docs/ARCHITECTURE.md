# Invigil Enterprise — System Architecture

> **Online Assessment & AI Proctoring Platform** (NOT an LMS)

## 1. Executive Summary

Invigil is a multi-tenant SaaS for secure online assessments with AI-powered proctoring, targeting enterprise hiring, universities, government exams, and certification bodies. Designed for **1,000–10,000 concurrent candidates** using stateless APIs, Redis, BullMQ workers, and horizontal pod autoscaling.

## 2. High-Level Architecture (HLD)

```mermaid
flowchart TB
  subgraph clients [Clients]
    WEB[Next.js Web App]
    MOB[Mobile Browser]
  end

  subgraph edge [Edge Layer]
    CDN[CDN / CloudFront]
    LB[Load Balancer / Ingress]
    WAF[WAF + Rate Limit]
  end

  subgraph app [Application Layer]
    API[NestJS API - Stateless]
    WS[Socket.IO Gateway]
    WORKER[BullMQ Workers]
    JUDGE[Code Judge Worker]
    AI[AI Proctor Worker]
  end

  subgraph data [Data Layer]
    PG[(PostgreSQL)]
    REDIS[(Redis)]
    MINIO[(MinIO S3)]
    MEILI[(Meilisearch)]
  end

  subgraph obs [Observability]
    PROM[Prometheus]
    GRAF[Grafana]
    LOKI[Loki]
  end

  WEB --> CDN --> LB --> API
  WEB --> WS
  API --> PG
  API --> REDIS
  API --> MINIO
  API --> MEILI
  WS --> REDIS
  WORKER --> PG
  WORKER --> REDIS
  JUDGE --> MINIO
  AI --> MINIO
  API --> PROM
  PROM --> GRAF
  API --> LOKI
```

## 3. Microservice Boundaries (Logical — MVP as Modular Monolith)

| Module | Responsibility | Scale Strategy |
|--------|----------------|----------------|
| **Identity** | JWT, OAuth, OTP, RBAC | Stateless replicas |
| **Organizations** | Multi-tenancy, branding | Read-heavy, cache |
| **Assessments** | CRUD, question bank, pools | Cache question payloads |
| **Scheduling** | Sessions, batches, invites | Queue bulk enroll |
| **Delivery** | Attempts, autosave, timers | Redis session state |
| **Proctoring** | AI events, identity, recordings | Dedicated AI workers |
| **Evaluation** | Auto-grade, coding judge, AI essay | BullMQ job queue |
| **Analytics** | Dashboards, exports | Read replicas + cache |
| **Notifications** | Email, push, mock SMS/WhatsApp | Async queue |
| **Integrations** | Webhooks, REST API | Rate-limited |

**Future extraction:** Code Judge → separate service; AI Proctor → GPU worker pool; Notification → standalone service.

## 4. Low-Level Design (LLD) — Core Domains

### 4.1 Assessment Aggregate
```
Organization → Assessment → Sections → Questions (via QuestionBank)
                ↓
            AssessmentSession → Enrollments → Attempts → Answers
```

### 4.2 Proctoring Pipeline
```
WebRTC/Webcam → Browser Proctor SDK (TensorFlow.js + MediaPipe)
       ↓
  Client Events (tab, paste, blur, VM hints)
       ↓
  Socket.IO → Proctor Gateway → ProctorEvent table
       ↓
  AI Worker (OpenCV/MediaPipe server-side for review queue)
       ↓
  Cheating Score + Invigilator Review Queue
```

### 4.3 Coding Evaluation
```
Candidate submits code → BullMQ job → Judge Worker (Docker sandbox)
       ↓
  Public + Hidden test cases → stdout/stderr/time/memory
       ↓
  Plagiarism hash compare → Score persisted
```

## 5. Authentication Flow

```mermaid
sequenceDiagram
  participant C as Candidate
  participant W as Next.js
  participant A as Auth API
  participant R as Redis
  participant P as PostgreSQL

  C->>W: Login (email / Google / OTP)
  W->>A: POST /auth/login
  A->>P: Verify credentials
  A->>R: Store refresh token family
  A-->>W: accessToken (15m) + refreshToken (7d)
  W-->>C: Dashboard

  Note over W,A: Access token in memory; refresh in httpOnly cookie
  W->>A: API calls with Bearer token
  A->>A: RBAC guard per route
```

## 6. Candidate Journey

1. Receive invite email → Login (OTP/OAuth/password)
2. System compatibility check (webcam, mic, browser, bandwidth)
3. Identity verification (selfie + ID upload → MinIO)
4. Environment scan (360° room check)
5. Consent + rules acknowledgment
6. Enter fullscreen → Assessment delivery (sections, timer, autosave)
7. AI proctoring active (face, gaze, audio, tab lockdown)
8. Submit → Provisional score (objective) / pending (subjective/coding)
9. Integrity report visible → Dispute workflow
10. Published results + certificate (if enabled)

## 7. Invigilator Workflow

1. Login → Live session dashboard (Socket.IO)
2. Candidate grid: status, integrity score, AI alerts
3. Click candidate → live webcam snapshot + event timeline
4. Actions: warn, pause, resume, force submit, disqualify
5. Hybrid mode: review AI-flagged events, dismiss/uphold
6. Post-session: export reports, publish results

## 8. WebRTC Flow (Live Invigilation)

```mermaid
sequenceDiagram
  participant Cand as Candidate Browser
  participant Sig as Signaling (Socket.IO)
  participant Inv as Invigilator Browser
  participant TURN as TURN Server (coturn)

  Cand->>Sig: join attempt room
  Inv->>Sig: join session monitor room
  Sig-->>Cand: ICE candidates exchange
  Cand->>TURN: Media relay (if NAT)
  Cand-->>Inv: WebRTC peer connection (optional live view)
  Cand->>Sig: periodic snapshots (fallback)
```

MVP uses **snapshot streaming** via Socket.IO + MinIO; full WebRTC peer mesh scales with dedicated TURN in production.

## 9. Performance Strategy (1K–10K concurrent)

| Technique | Target |
|-----------|--------|
| Question payload cache (Redis) | Load < 500ms |
| Debounced autosave + Redis buffer | Save < 300ms |
| Admission control per session | Reject + waitlist at capacity |
| Stateless API pods | HPA on CPU + connection count |
| Socket.IO Redis adapter | Multi-replica gateway |
| CDN for static assets | Global edge |
| Connection resume | Offline answer buffer + sync |
| DB connection pooling (PgBouncer) | 10K connections |

## 10. Security Strategy

- TLS everywhere (Ingress termination)
- JWT short-lived + rotating refresh tokens
- Argon2 password hashing
- RBAC at guard + row-level org isolation
- Rate limiting (Redis sliding window)
- Audit log append-only table
- PII encryption at rest (ID images in MinIO with SSE)
- CSP headers, SRI, XSS sanitization
- IP allowlist per organization (optional)
- VPN/datacenter IP heuristics (mock in MVP)

## 11. Deployment Diagram

```mermaid
flowchart LR
  subgraph k8s [Kubernetes Cluster]
    ING[Ingress NGINX]
    API1[API Pod x N]
    WEB1[Web Pod x N]
    WS1[Socket Gateway x N]
    WRK[Worker Pod x N]
  end

  ING --> API1
  ING --> WEB1
  ING --> WS1
  API1 --> RDS[(Managed PostgreSQL)]
  API1 --> ElastiCache[(Redis)]
  WRK --> S3[(MinIO / S3)]
```

## 12. Future Roadmap

- Phase 1 (MVP): Modular monolith, Docker Compose demo
- Phase 2: Extract code judge + AI workers, Meilisearch full-text
- Phase 3: Multi-region, active-active, dedicated TURN fleet
- Phase 4: On-prem air-gapped deployment for government
- Phase 5: Custom ML models for phone/book detection
