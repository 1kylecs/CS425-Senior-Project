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

echo "Stopping Node.js dashboard..."

# Only stop the project's dashboard service.
if [[ -f "/etc/systemd/system/$DASHBOARD_SERVICE" ]]; then
    systemctl stop "$DASHBOARD_SERVICE"

    echo "Dashboard stopped."
else
    echo "Dashboard service is not installed."
fi

echo
echo "Stopping and removing Docker containers..."

# Remove project containers and networks.
# Preserve persistent volumes and Docker images.
docker compose down --remove-orphans

echo
echo "========================================"
echo "      All project services stopped!"
echo "========================================"
echo
echo "Nextcloud data preserved."
echo "Tailscale authentication preserved."
echo "Tailscale certificates preserved."
echo "Tailscale Serve configurations preserved."
