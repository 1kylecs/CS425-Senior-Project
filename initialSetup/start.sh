#!/bin/bash

set -euo pipefail

# Require root permissions.
if [[ $EUID -ne 0 ]]; then
    echo "Error: Run this script with sudo."
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Specify the environment file used by Docker Compose.
export COMPOSE_ENV_FILES="$SCRIPT_DIR/default-creds.env"

DASHBOARD_SERVICE="mycloud-dashboard.service"
DASHBOARD_URL="http://127.0.0.1:3000"
STARTUP_TIMEOUT=60

# Ensure the dashboard service has been installed.
if [[ ! -f "/etc/systemd/system/$DASHBOARD_SERVICE" ]]; then
    echo "Error: Dashboard systemd service not found."
    echo "Run install.sh first."
    exit 1
fi

echo "Starting Docker Engine..."

systemctl start docker

echo
echo "Starting Docker containers..."

docker compose up -d

echo
echo "Starting Node.js dashboard..."

systemctl start "$DASHBOARD_SERVICE"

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

    journalctl -u "$DASHBOARD_SERVICE" -n 30 --no-pager

    exit 1
fi

echo "Dashboard started successfully."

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
echo "========================================"
echo "     All project services started!"
echo "========================================"
