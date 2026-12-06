#!/bin/bash

set -euo pipefail

if [[ $EUID -ne 0 ]]; then
    echo "Error: Run this script with sudo."
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "========================================"
echo "       Restarting Project Services"
echo "========================================"
echo

bash "$SCRIPT_DIR/stop.sh"

echo

bash "$SCRIPT_DIR/start.sh"

echo
echo "========================================"
echo "          Restart Complete!"
echo "========================================"
echo
echo "Nextcloud data preserved."
echo "Tailscale authentication preserved."
echo "Tailscale certificates preserved."
echo "Tailscale Serve configurations preserved."
