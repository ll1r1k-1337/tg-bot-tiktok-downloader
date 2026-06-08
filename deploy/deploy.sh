#!/usr/bin/env bash
set -euo pipefail

# One-command local Kubernetes deploy for the TikTok bot.
# Builds the image, loads it into your local cluster (context auto-detected),
# and installs/upgrades the Helm release. Reads BOT_TOKEN from .env or the env.
#
# Override defaults via env vars: RELEASE, NAMESPACE, IMAGE_REPO, IMAGE_TAG.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
CHART_DIR="$SCRIPT_DIR/helm/tiktok-bot"

RELEASE="${RELEASE:-tiktok-bot}"
NAMESPACE="${NAMESPACE:-default}"
IMAGE_REPO="${IMAGE_REPO:-tiktok-bot}"
IMAGE_TAG="${IMAGE_TAG:-local}"
IMAGE="$IMAGE_REPO:$IMAGE_TAG"

err()  { echo "Error: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || err "'$1' is required but not found in PATH."; }

need docker
need kubectl
need helm

# --- Resolve BOT_TOKEN (env wins, else .env) ---
if [ -z "${BOT_TOKEN:-}" ] && [ -f "$ROOT_DIR/.env" ]; then
  BOT_TOKEN="$(grep -E '^BOT_TOKEN=' "$ROOT_DIR/.env" | head -n1 | cut -d= -f2- | tr -d '\r')"
fi
[ -n "${BOT_TOKEN:-}" ] || err "BOT_TOKEN not set. Put it in .env or run: BOT_TOKEN=... ./deploy/deploy.sh"

# --- Build ---
echo "==> Building image $IMAGE"
docker build -t "$IMAGE" "$ROOT_DIR"

# --- Load image into the local cluster (auto-detect) ---
CTX="$(kubectl config current-context)"
echo "==> Kube context: $CTX"
case "$CTX" in
  docker-desktop|docker-for-desktop)
    echo "==> Docker Desktop shares the Docker daemon; no image load needed." ;;
  minikube)
    need minikube; minikube image load "$IMAGE" ;;
  kind-*)
    need kind; kind load docker-image "$IMAGE" --name "${CTX#kind-}" ;;
  k3d-*)
    need k3d; k3d image import "$IMAGE" -c "${CTX#k3d-}" ;;
  *)
    echo "WARNING: unknown context '$CTX' — assuming the image is reachable (e.g. a registry)." >&2 ;;
esac

# --- Deploy ---
echo "==> helm upgrade --install $RELEASE"
helm upgrade --install "$RELEASE" "$CHART_DIR" \
  --namespace "$NAMESPACE" --create-namespace \
  --set image.repository="$IMAGE_REPO" \
  --set image.tag="$IMAGE_TAG" \
  --set-string botToken="$BOT_TOKEN" \
  --wait --timeout 120s

echo "==> Done. Logs: kubectl -n $NAMESPACE logs -f deploy/$RELEASE"
