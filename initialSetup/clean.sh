#!/bin/bash

set -euo pipefail

# Require root permissions.
if [[ $EUID -ne 0 ]]; then
    echo "Error: Run this script with sudo."
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"


DASHBOARD_SERVICE="mycloud-dashboard.service"
DASHBOARD_SERVICE_FILE="/etc/systemd/system/$DASHBOARD_SERVICE"

PURGE=false

show_help() {
    cat <<EOF
Usage: sudo $0 [OPTION]

Options:
  --purge      Also delete Tailscale authentication and certificates.
  --help, -h   Display this help message.

Without arguments:
  Stop all project services.
  Disable dashboard autostart.
  Remove project containers and networks.
  Delete all Nextcloud data.
  Remove all Tailscale Serve configurations.
  Preserve Tailscale authentication and certificates.
EOF
}

if (( $# > 1 )); then
    echo "Error: Too many arguments."
    show_help
    exit 1
fi

case "${1:-}" in
    --purge)
        PURGE=true
        ;;

    --help|-h)
        show_help
        exit 0
        ;;

    "")
        ;;

    *)
        echo "Error: Unknown argument: $1"
        show_help
        exit 1
        ;;
esac

echo "WARNING: This will permanently delete all Nextcloud data."
echo "All project containers and networks will be removed."
echo "Dashboard autostart will be disabled."
echo "All Tailscale Serve configurations will be removed."

if [[ "$PURGE" == true ]]; then
    echo "Tailscale authentication and certificates will also be deleted."
else
    echo "Tailscale authentication and certificates will be preserved."
fi

echo
read -r -p "Type DELETE to continue: " CONFIRM

if [[ "$CONFIRM" != "DELETE" ]]; then
    echo "Cleanup cancelled."
    exit 0
fi

echo
echo "Starting Docker Engine..."

systemctl start docker

# Validate Compose configuration before modifying anything.
docker compose config --quiet

# Identify persistent volumes using the Compose configuration.
COMPOSE_CONFIG=$(docker compose config --format json)

NEXTCLOUD_VOLUME=$(jq -er \
    '.volumes.nextcloud_data.name' <<< "$COMPOSE_CONFIG")

TAILSCALE_VOLUME=$(jq -er \
    '.volumes.tailscale_data.name' <<< "$COMPOSE_CONFIG")

if [[ -z "$NEXTCLOUD_VOLUME" || -z "$TAILSCALE_VOLUME" ]]; then
    echo "Error: Could not identify persistent volumes."
    exit 1
fi

if [[ "$NEXTCLOUD_VOLUME" == "$TAILSCALE_VOLUME" ]]; then
    echo "Error: Nextcloud and Tailscale share a volume."
    exit 1
fi

# Reset Tailscale Serve before removing its container.
if docker volume inspect "$TAILSCALE_VOLUME" >/dev/null 2>&1; then

    echo
    echo "Starting Tailscale for configuration cleanup..."

    docker compose up -d --no-deps tailscale

    TAILSCALE_READY=false

    for ((attempt=0; attempt<30; attempt++)); do
        if docker exec tailscale tailscale status --json \
            >/dev/null 2>&1; then

            TAILSCALE_READY=true
            break
        fi

        sleep 1
    done

    if [[ "$TAILSCALE_READY" != true ]]; then
        echo "Error: Tailscale failed to initialize."
        exit 1
    fi

    echo "Removing Tailscale Serve configurations..."

    docker exec tailscale tailscale serve reset

    if [[ "$PURGE" == true ]]; then
        echo "Logging out of Tailscale..."

        docker exec tailscale tailscale logout
    fi

else
    echo "No existing Tailscale state found."
fi

echo
echo "Stopping all project services..."

bash "$SCRIPT_DIR/stop.sh"

echo
echo "Removing dashboard autostart configuration..."

if [[ -f "$DASHBOARD_SERVICE_FILE" ]]; then
    systemctl disable --now "$DASHBOARD_SERVICE"

    rm -f "$DASHBOARD_SERVICE_FILE"

    systemctl daemon-reload

    echo "Dashboard autostart removed."
else
    echo "Dashboard systemd service is not installed."
fi

echo
echo "Deleting Nextcloud data..."

if docker volume inspect "$NEXTCLOUD_VOLUME" >/dev/null 2>&1; then
    docker volume rm "$NEXTCLOUD_VOLUME"

    echo "Nextcloud data deleted."
else
    echo "No existing Nextcloud data found."
fi

if [[ "$PURGE" == true ]]; then

    echo
    echo "Deleting Tailscale state..."

    if docker volume inspect "$TAILSCALE_VOLUME" >/dev/null 2>&1; then
        docker volume rm "$TAILSCALE_VOLUME"

        echo "Tailscale state deleted."
    else
        echo "No existing Tailscale state found."
    fi

fi

# ADD WEBPAGE INFO TO BE CLEANED HERE, LIKE ACCOUNT INFO
rm -f "$SCRIPT_DIR/../server/user-accounts.json"
rm -f "$SCRIPT_DIR/../server/admin-account.json"


echo
echo "========================================"
echo "        Factory Reset Complete!"
echo "========================================"
echo
echo "Nextcloud data deleted."
echo "Project containers and networks removed."
echo "Dashboard autostart disabled."
echo "Tailscale Serve configurations removed."
echo "Docker images preserved."
echo "Docker Engine and dependencies preserved."

if [[ "$PURGE" == true ]]; then
    echo "Tailscale authentication and certificates deleted."
else
    echo "Tailscale authentication and certificates preserved."
fi

echo
echo "Run install.sh to reinstall the project."
