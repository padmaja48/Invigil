# Invigil Enterprise

> **Important:** The new UI is in `apps/web` (Next.js). Run `npm run dev` from the **repo root**.
> Do **not** use `cd web && npm start` — that was the old legacy UI (now on port **3001**).

**Online Assessment & AI Proctoring Platform** — not an LMS. Focused on secure exams for hiring, universities, government, and certification.

**Supported platforms:** Windows 10/11, macOS (Intel & Apple Silicon), Linux (Ubuntu/Debian and other distros with Docker + Node 20).

## Architecture

| Layer | Stack |
|-------|-------|
| Frontend | Next.js 14, React, TypeScript, Tailwind, Shadcn-style UI, React Query |
| Backend | NestJS, Prisma, PostgreSQL, Redis, BullMQ, Socket.IO |
| Storage | MinIO (S3-compatible) |
| Search | Meilisearch |
| Monitoring | Prometheus, Grafana, Loki (optional profile) |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATABASE.md](docs/DATABASE.md), [docs/API.md](docs/API.md), [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Quick start (Windows / macOS / Linux)

### Prerequisites

- **Node.js 20+** and **npm 10+** ([nodejs.org](https://nodejs.org/) or [nvm](https://github.com/nvm-sh/nvm))
- **Docker Desktop** (Windows/macOS) or **Docker Engine + Compose** (Linux)

Check your environment:

```bash
npm run check
```

### One-command setup

```bash
npm run setup:full
npm run dev
```

This will:

1. Create `apps/api/.env` and `apps/web/.env.local` from examples
2. Install dependencies
3. Start Postgres, Redis, MinIO, Meilisearch in Docker
4. Run Prisma migrations and seed demo data
5. Start API + Web dev servers

### Manual setup (step by step)

```bash
npm run setup              # env files + npm install
npm run dev:infra          # Docker services
npm run setup:db           # migrate + seed
npm run dev                # API :4000 + Web :3000
```

| Service | URL |
|---------|-----|
| Web | http://localhost:3000 |
| API | http://localhost:4000/v1 |
| Swagger | http://localhost:4000/docs |

### Windows (PowerShell / Terminal)

```powershell
npm run setup:full
npm run dev
```

Use **Docker Desktop with WSL2** for best performance. All scripts are Node-based — no Bash required.

### macOS

```bash
npm run setup:full
npm run dev
```

Install Docker Desktop for Mac. Grant camera access when testing proctoring in the browser.

### Linux

```bash
npm run setup:full
npm run dev
```

Ensure your user is in the `docker` group, or run Docker with appropriate permissions.

### Demo accounts (after seed)

| Email | Password | Role |
|-------|----------|------|
| admin@invigil.dev | admin1234 | SUPER_ADMIN |
| trainer@invigil.dev | admin1234 | TRAINER |
| invigilator@invigil.dev | admin1234 | INVIGILATOR |
| evaluator@invigil.dev | admin1234 | EVALUATOR |
| priya@example.com | Candidate@123 | CANDIDATE |

## Legacy MVP

The original JSON-file Express demo remains at `api/` and `web/`. Use the enterprise monorepo (`apps/api`, `apps/web`) for new development.

```bash
# Legacy — works on all platforms
cd api && npm install && npm start
cd web && npm install && npm start
```

## Monorepo layout

```
invigil/
├── apps/
│   ├── api/          # NestJS + Prisma
│   └── web/          # Next.js
├── scripts/          # Cross-platform setup helpers
├── docs/             # HLD, LLD, API, schema
├── k8s/              # Kubernetes manifests
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## Production deployment

```bash
npm run docker:up
# or
kubectl apply -f k8s/
```

Configure secrets: `JWT_SECRET`, `DATABASE_URL`, `REDIS_URL`, MinIO credentials.

## Scale targets

- Stateless API replicas behind load balancer
- Redis for cache, sessions, BullMQ, Socket.IO adapter
- HPA in `k8s/deployment.yaml` (3–50 API pods)
- Question load &lt;500ms via Redis + Meilisearch indexing
- Autosave &lt;300ms with debounced PATCH + offline buffer

## License

Demo / MVP — open-source stack only.
