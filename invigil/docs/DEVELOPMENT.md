# Cross-Platform Development Guide

Invigil runs on **Windows**, **macOS**, and **Linux** using Node.js and Docker. All npm scripts use cross-platform Node helpers — no `cp`, `bash`, or OS-specific shell commands required.

## Requirements

| Tool | Version | Windows | macOS | Linux |
|------|---------|---------|-------|-------|
| Node.js | 20+ | [nodejs.org](https://nodejs.org/) or nvm-windows | nvm / Homebrew / installer | nvm / apt / dnf |
| npm | 10+ | Bundled with Node | Bundled with Node | Bundled with Node |
| Docker | Latest | **Docker Desktop** (WSL2 backend recommended) | **Docker Desktop** | Docker Engine + Compose plugin |
| Git | Any | Git for Windows | Xcode CLI / Homebrew | distro package |

Verify your setup:

```bash
npm run check
```

## Quick start (all platforms)

```bash
git clone <repo-url> invigil
cd invigil
npm run setup:full
npm run dev
```

| Step | Command | What it does |
|------|---------|--------------|
| Setup | `npm run setup` | Check tools, create `.env` files, `npm install` |
| Infrastructure | `npm run dev:infra` | Start Postgres, Redis, MinIO, Meilisearch via Docker |
| Database | `npm run setup:db` | Prisma generate, migrate, seed |
| Dev | `npm run dev` | API (4000) + Web (3000) concurrently |

## Platform notes

### Windows

1. Install **Docker Desktop** and enable **WSL2** (Settings → General → Use WSL2 based engine).
2. Use **PowerShell**, **Windows Terminal**, or **Git Bash** — all work with npm scripts.
3. Run commands from the project root (`invigil\`), not from `C:\` paths with spaces if possible.
4. If port `5432` is taken by local PostgreSQL, stop the Windows service or change the port in `docker-compose.yml`.
5. Firewall may prompt for Node.js — allow private networks for webcam proctoring in the browser.

**PowerShell equivalent** (manual env copy, if needed):

```powershell
Copy-Item apps\api\.env.example apps\api\.env
Copy-Item apps\web\.env.example apps\web\.env.local
```

### macOS

1. Install Docker Desktop for Mac (Apple Silicon or Intel build).
2. Allow camera/microphone permissions in System Settings when running exams in the browser.
3. If `docker compose` fails, run `npm run check` — the script falls back to `docker-compose`.

### Linux

1. Install Docker Engine and the Compose plugin:

   ```bash
   sudo apt install docker.io docker-compose-plugin   # Debian/Ubuntu
   ```

2. Add your user to the `docker` group to avoid `sudo`:

   ```bash
   sudo usermod -aG docker $USER
   ```

3. Native Node.js works without a VM; Docker volumes use bind mounts as on other Unix systems.

## npm scripts reference

| Script | Cross-platform | Description |
|--------|----------------|-------------|
| `npm run setup` | ✓ | Prereq check + env files + install |
| `npm run setup:full` | ✓ | Full bootstrap including Docker + DB |
| `npm run dev` | ✓ | Start API and Web in dev mode |
| `npm run dev:infra` | ✓ | Docker infra only |
| `npm run dev:infra:down` | ✓ | Stop infra containers |
| `npm run docker:up` | ✓ | Full stack in Docker |
| `npm run build` | ✓ | Production build both apps |
| `npm run check` | ✓ | Verify Node/npm/Docker |

## Docker Compose compatibility

The helper at `scripts/docker-compose.mjs` automatically uses:

1. `docker compose` (Docker Desktop / Compose v2 plugin)
2. `docker-compose` (legacy standalone binary)

This covers Windows Docker Desktop, Mac Docker Desktop, and Linux package installs.

## Without Docker

If you cannot run Docker, use local or cloud PostgreSQL and Redis:

1. Set `DATABASE_URL` and `REDIS_URL` in `apps/api/.env`
2. Run `npm run setup:db`
3. Run `npm run dev`

## CI coverage

GitHub Actions runs builds on **ubuntu-latest**, **windows-latest**, and **macos-latest** to catch platform-specific issues.

## Troubleshooting

| Issue | Windows | Mac/Linux |
|-------|---------|-----------|
| `EADDRINUSE` port 3000/4000 | `netstat -ano \| findstr :4000` then kill PID | `lsof -i :4000` |
| Prisma can't connect | Ensure Docker Desktop is running; wait for Postgres healthcheck | `docker compose ps` |
| Webcam blocked | Chrome → Site settings → Camera | Same + macOS Privacy settings |
| Line ending warnings | `.gitattributes` enforces LF for source | `git config core.autocrlf input` |

See also [ENV.md](./ENV.md) and [README.md](../README.md).
