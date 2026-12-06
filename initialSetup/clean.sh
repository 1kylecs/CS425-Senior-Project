#!/bin/bash

set -euo pipefail

if [[ $EUID -ne 0 ]]; then
    echo "Error: Run this script with sudo."
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PURGE=false

case "${1:-}" in
    --purge)
        PURGE=true
        ;;
    --help|-h)
        echo "Usage: sudo $0 [--purge]"
        echo
        echo "Default: Delete Nextcloud data and Tailscale Serve routes."
        echo "         Preserve Tailscale authentication and certificates."
        echo "--purge: Also delete Tailscale authentication and certificates."
        exit 0
        ;;
    "")
        ;;
    *)
        echo "Error: Unknown argument: $1"
        exit 1
        ;;
esac

echo "WARNING: This will permanently delete all Nextcloud data."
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

# Identify persistent volumes before removing containers.
NEXTCLOUD_VOLUME=$(docker inspect nextcloud \
    --format '{{range .Mounts}}{{if eq .Destination "/var/www/html"}}{{.Name}}{{end}}{{end}}')

TAILSCALE_VOLUME=$(docker inspect tailscale \
    --format '{{range .Mounts}}{{if eq .Destination "/var/lib/tailscale"}}{{.Name}}{{end}}{{end}}')

if [[ -z "$NEXTCLOUD_VOLUME" || -z "$TAILSCALE_VOLUME" ]]; then
    echo "Error: Could not identify persistent volumes."
    exit 1
fi

if [[ "$NEXTCLOUD_VOLUME" == "$TAILSCALE_VOLUME" ]]; then
    echo "Error: Nextcloud and Tailscale share a volume."
    exit 1
fi

# Ensure Tailscale is running before resetting its configuration.
docker start tailscale >/dev/null

echo "Removing Tailscale Serve configurations..."

docker exec tailscale tailscale serve reset

if [[ "$PURGE" == true ]]; then
    echo "Logging out of Tailscale..."
    docker exec tailscale tailscale logout
fi

# Stop all project services.
bash "$SCRIPT_DIR/stop.sh"

echo "Deleting Nextcloud data..."

docker volume rm "$NEXTCLOUD_VOLUME"

if [[ "$PURGE" == true ]]; then
    echo "Deleting Tailscale state..."
    docker volume rm "$TAILSCALE_VOLUME"
fi

echo
echo "Factory reset complete."

if [[ "$PURGE" == false ]]; then
    echo "Tailscale authentication and certificates preserved."
fi

echo "Run install.sh to reinstall and configure the project."
