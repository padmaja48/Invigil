# Environment Variables

## Cross-platform support

All setup uses Node.js scripts in `scripts/` — no Bash, `cp`, or OS-specific commands.

| OS | Docker | Notes |
|----|--------|-------|
| Windows 10/11 | Docker Desktop + WSL2 | PowerShell, CMD, Git Bash all supported |
| macOS | Docker Desktop | Intel & Apple Silicon |
| Linux | Docker Engine + Compose plugin | Add user to `docker` group |

See [DEVELOPMENT.md](./DEVELOPMENT.md) for per-platform troubleshooting.

## API (`apps/api/.env`)

| Variable | Description | Example |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://invigil:invigil@localhost:5432/invigil` |
| `REDIS_URL` | Redis for cache, BullMQ, Socket.IO adapter | `redis://localhost:6379` |
| `JWT_SECRET` | Access/refresh token signing secret | `change-me-in-production` |
| `CORS_ORIGIN` | Allowed frontend origin | `http://localhost:3000` |
| `PORT` | API listen port | `4000` |
| `MINIO_ENDPOINT` | S3-compatible storage host | `localhost` |
| `MINIO_PORT` | MinIO port | `9000` |
| `MINIO_ACCESS_KEY` | MinIO access key | `minioadmin` |
| `MINIO_SECRET_KEY` | MinIO secret key | `minioadmin` |
| `MEILI_HOST` | Meilisearch URL | `http://localhost:7700` |
| `GOOGLE_CLIENT_ID` | Google OAuth (optional) | — |
| `GOOGLE_CLIENT_SECRET` | Google OAuth (optional) | — |

## Web (`apps/web/.env.local`)

| Variable | Description | Example |
|----------|-------------|---------|
| `NEXT_PUBLIC_API_URL` | REST API base (no `/v1`) | `http://localhost:4000` |
| `NEXT_PUBLIC_WS_URL` | Socket.IO server URL | `http://localhost:4000` |

## Docker Compose

Services expose:

- PostgreSQL: `5432`
- Redis: `6379`
- MinIO API: `9000`, Console: `9001`
- Meilisearch: `7700`
- API: `4000`
- Web: `3000`
- Grafana (profile `monitoring`): `3001`
- Prometheus: `9090`

## Production checklist

1. Rotate `JWT_SECRET` and database credentials
2. Enable HTTPS termination at load balancer
3. Configure Redis cluster for Socket.IO adapter (multi-replica)
4. Set organization `ipAllowlist` for IP restriction
5. Configure MinIO bucket lifecycle for recording retention
6. Enable Prometheus scraping + Grafana dashboards
