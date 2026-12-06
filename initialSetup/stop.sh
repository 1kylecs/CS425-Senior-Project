#!/bin/bash

set -euo pipefail

if [[ $EUID -ne 0 ]]; then
    echo "Error: Run this script with sudo."
    exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
export COMPOSE_ENV_FILES="$SCRIPT_DIR/default-creds.env"

echo "Stopping Node.js dashboard..."

# Assumes this machine is dedicated to the project.
# Terminates all Node.js processes.
if pgrep -x node >/dev/null; then
    pkill -TERM -x node

    for ((attempt=0; attempt<10; attempt++)); do
        if ! pgrep -x node >/dev/null; then
            break
        fi

        sleep 1
    done

    if pgrep -x node >/dev/null; then
        pkill -KILL -x node
    fi

    echo "Node.js stopped."
else
    echo "Node.js is not running."
fi

echo
echo "Stopping and removing Docker containers..."

# Remove project containers and networks.
# Preserve all persistent volumes and images.
docker compose --env-file "$SCRIPT_DIR/default-creds.env" down --remove-orphans
echo
echo "All project services stopped."
echo "Persistent data preserved."
