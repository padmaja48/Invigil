# Docker Code Sandbox

`SANDBOX_MODE` controls coding execution:

- `vm` keeps the existing in-process JavaScript VM runner.
- `docker` runs submissions in ephemeral Docker containers.

Docker mode supports:

- `javascript`: define `solution(input)`.
- `python`: define `solution(input)`.
- `java`: provide a complete `Main.java` program that reads JSON from stdin and prints the answer.
- `cpp`: provide a complete C++17 program that reads JSON from stdin and prints the answer.

## Required Host Capabilities

- Docker Engine or Docker Desktop available to the API process as `docker`.
- The API process must be allowed to run `docker run` and `docker rm`.
- Required images must be pre-pulled in production to avoid first-run latency:
  - `node:20-alpine`
  - `python:3.12-alpine`
  - `eclipse-temurin:21-jdk-alpine`
  - `gcc:14`
- Linux production hosts should prefer rootless Docker where possible.
- For stronger isolation, run Docker with gVisor (`runsc`) or Kata Containers and configure the daemon/runtime policy outside the app.

## Environment Variables

```bash
SANDBOX_MODE=vm
SANDBOX_DOCKER_BIN=docker
SANDBOX_DOCKER_TIMEOUT_MS=5000
SANDBOX_DOCKER_CPUS=0.5
SANDBOX_DOCKER_MEMORY=128m
SANDBOX_DOCKER_MEMORY_SWAP=128m
SANDBOX_DOCKER_PIDS_LIMIT=64
SANDBOX_DOCKER_USER=65534:65534
SANDBOX_DOCKER_NODE_IMAGE=node:20-alpine
SANDBOX_DOCKER_PYTHON_IMAGE=python:3.12-alpine
SANDBOX_DOCKER_JAVA_IMAGE=eclipse-temurin:21-jdk-alpine
SANDBOX_DOCKER_CPP_IMAGE=gcc:14
```

## Container Restrictions

Each test case runs in a new container with:

- `--rm`
- `--network none`
- CPU and memory limits
- memory swap capped to memory limit
- PID limit
- `--cap-drop ALL`
- `--security-opt no-new-privileges`
- read-only root filesystem
- tmpfs-mounted `/tmp`
- per-run workspace bind mount
- non-root numeric user by default

## Security Notes

Docker is not a perfect sandbox by itself. Treat Docker mode as safer than the in-process VM, but not as a complete hostile-code boundary unless the host is hardened.

Production concerns to address before broad rollout:

- Use rootless Docker or a hardened container runtime such as gVisor/Kata.
- Keep the Docker daemon socket unavailable to submitted code.
- Do not mount secrets, source code, service credentials, or host paths into sandbox containers.
- Pre-pull and pin trusted image digests instead of floating tags.
- Run judge workers on isolated hosts or nodes separate from the API and database.
- Apply host-level egress controls even though containers are launched with `--network none`.
- Monitor for CPU, memory, process, disk, and container-count exhaustion.

Current tradeoff: Java and C++ submissions are compiled inside the sandbox container, so their temporary workspace is writable. The container root filesystem remains read-only, but the `/workspace` bind mount is read-write for compilation artifacts.
