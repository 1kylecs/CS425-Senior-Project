#!/bin/bash

set -euo pipefail

if [[ $EUID -ne 0 ]]; then
    echo "Error: Run this script with sudo."
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
export COMPOSE_ENV_FILES="$SCRIPT_DIR/default-creds.env"

DASHBOARD_URL="http://127.0.0.1:3000"
STARTUP_TIMEOUT=60

DASHBOARD_DIR="$SCRIPT_DIR/../server"
DASHBOARD_FILE="$DASHBOARD_DIR/server.js"

LOG_DIR="$SCRIPT_DIR/logs"
DASHBOARD_LOG="$LOG_DIR/dashboard.log"

mkdir -p "$LOG_DIR"

echo "Starting Docker Engine..."

systemctl start docker
docker compose up -d

echo
echo "Starting Node.js dashboard..."

if curl -fsS --connect-timeout 2 \
    --max-time 5 "$DASHBOARD_URL" >/dev/null 2>&1; then

    echo "Dashboard is already running."

else
    if [[ ! -f "$DASHBOARD_FILE" ]]; then
        echo "Error: Dashboard file not found: $DASHBOARD_FILE"
        exit 1
    fi

    # Start Node.js independently of the current terminal.
    (
        cd "$DASHBOARD_DIR"

        nohup env HOST=0.0.0.0 node "$DASHBOARD_FILE" \
            >>"$DASHBOARD_LOG" 2>&1 </dev/null &
    )

    echo "Waiting for dashboard..."

    DASHBOARD_READY=false

    for ((elapsed=0; elapsed<STARTUP_TIMEOUT; elapsed++)); do
        if curl -fsS --connect-timeout 2 \
            --max-time 5 "$DASHBOARD_URL" >/dev/null 2>&1; then

            DASHBOARD_READY=true
            break
        fi

        sleep 1
    done

    if [[ "$DASHBOARD_READY" != true ]]; then
        echo "Error: Dashboard failed to start."
        echo "Check logs: $DASHBOARD_LOG"
        exit 1
    fi

    echo "Dashboard started successfully."
    echo "Dashboard log: $DASHBOARD_LOG"
fi

echo
echo "Waiting for Nextcloud..."

source "$SCRIPT_DIR/configure-nextcloud.sh"

wait_for_nextcloud || exit 1

echo
echo "Checking Docker containers..."

docker compose ps

echo
echo "Checking Tailscale status..."

if STATUS=$(docker exec tailscale tailscale status --json); then
    BACKEND_STATE=$(jq -r '.BackendState' <<< "$STATUS")

    if [[ "$BACKEND_STATE" == "Running" ]]; then
        echo "Tailscale is connected."

        docker exec tailscale tailscale serve status
    else
        echo "Warning: Tailscale is not connected."
        echo "Run configure-tailscale.sh to authenticate."
    fi
else
    echo "Warning: Could not retrieve Tailscale status."
fi

echo
echo "All local project services started."
