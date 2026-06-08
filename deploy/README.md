# Deploying the bot

## Kubernetes (Helm) — recommended

**Prereqs on the machine:** `docker`, `kubectl`, `helm`, and a running local
Kubernetes (Docker Desktop, minikube, kind, or k3d).

1. Put your token in `.env` (repo root):

   ```env
   BOT_TOKEN=123456:ABC...
   ```

2. One command:

   ```bash
   # Linux / macOS
   ./deploy/deploy.sh
   # or:
   make deploy
   ```

   ```powershell
   # Windows (PowerShell)
   .\deploy\deploy.ps1
   ```

   It builds the image (`tiktok-bot:local`), **auto-detects** your cluster from
   the current kube-context and loads the image into it (Docker Desktop /
   minikube / kind / k3d), then runs `helm upgrade --install`.

3. Watch it / tear it down:

   ```bash
   kubectl rollout status deploy/tiktok-bot
   kubectl logs -f deploy/tiktok-bot
   helm uninstall tiktok-bot        # or: make undeploy
   ```

### Overrides

Environment variables understood by the deploy scripts:
`RELEASE`, `NAMESPACE`, `IMAGE_REPO`, `IMAGE_TAG`, `BOT_TOKEN`.

Helm values you may want to set (`--set ...`): `port`, `nodeEnv`,
`resources.*`, `image.repository`, `image.tag`, `image.pullPolicy`.

### Notes & constraints

- **Single replica by design.** The chart hard-pins `replicas: 1` with a
  `Recreate` strategy: a long-polling Telegram bot must run exactly one instance,
  or Telegram returns `409 getUpdates Conflict`. Do **not** add a `replicaCount`
  or an HPA.
- **No registry needed for local.** The image is built locally as
  `tiktok-bot:local` and loaded into the cluster; `imagePullPolicy: IfNotPresent`
  makes the cluster use it. The bot does not accept inbound traffic, so there is
  no Ingress.
- **Deploying to a remote cluster?** Push the image to a registry and override:

  ```bash
  IMAGE_REPO=ghcr.io/<you>/tiktok-bot IMAGE_TAG=v1 ./deploy/deploy.sh
  ```

  (You'll also need the image actually pushed; the local-load step is skipped for
  unknown contexts.)
- **Token handling.** `BOT_TOKEN` is stored in a Kubernetes `Secret`; it is read
  from `.env`/env at deploy time and never committed.

## docker-compose (fallback)

```bash
cp .env.example .env   # set BOT_TOKEN
docker compose up --build
# or: make up
```
