#!/usr/bin/env bash

set -euo pipefail

# Require root permissions.
if [[ $EUID -ne 0 ]]; then
    echo "Error: Run this script using sudo."
    exit 1
fi

# Get the directory containing this script.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Verify required project files before installing anything.
for file in default-creds.env compose.yaml start.sh configure-nextcloud.sh; do
    if [[ ! -f "$SCRIPT_DIR/$file" ]]; then
        echo "Error: $file not found in $SCRIPT_DIR"
        exit 1
    fi
done

# Ensure APT is available.
if ! command -v apt-get >/dev/null 2>&1; then
    echo "Error: APT package manager not found."
    exit 1
fi

# Ensure the system is running Ubuntu.
source /etc/os-release

if [[ "$ID" != "ubuntu" ]]; then
    echo "Error: This installer requires Ubuntu."
    exit 1
fi

echo
echo "-------------------------------------------------------"
echo "Updating packages and installing dependencies..."
echo "-------------------------------------------------------"

apt-get update

apt-get install -y \
    ca-certificates \
    curl \
    jq \
    iproute2 \
    nodejs

# Install Docker only if Docker Engine or Compose is missing.
if ! command -v docker >/dev/null 2>&1 ||
   ! docker compose version >/dev/null 2>&1; then

    echo
    echo "-------------------------------------------------------"
    echo "Configuring Docker's package repository..."
    echo "-------------------------------------------------------"

    UBUNTU_RELEASE="${UBUNTU_CODENAME:-$VERSION_CODENAME}"

    # Create the directory for trusted APT signing keys.
    install -m 0755 -d /etc/apt/keyrings

    # Download Docker's official signing key.
    curl -fsSL \
        "https://download.docker.com/linux/ubuntu/gpg" \
        -o /etc/apt/keyrings/docker.asc

    chmod a+r /etc/apt/keyrings/docker.asc

    # Register Docker's official Ubuntu repository.
    cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${UBUNTU_RELEASE}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

    echo
    echo "-------------------------------------------------------"
    echo "Installing Docker Engine and Docker Compose..."
    echo "-------------------------------------------------------"

    apt-get update

    apt-get install -y \
        docker-ce \
        docker-ce-cli \
        containerd.io \
        docker-buildx-plugin \
        docker-compose-plugin

else
    echo
    echo "Docker Engine and Docker Compose are already installed."
fi

echo
echo "-------------------------------------------------------"
echo "Enabling Docker service..."
echo "-------------------------------------------------------"

# Start Docker and enable it automatically on boot.
systemctl enable --now docker

echo
echo "-------------------------------------------------------"
echo "Verifying installed dependencies..."
echo "-------------------------------------------------------"

docker info >/dev/null

docker --version
docker compose version
node --version
jq --version

echo
echo "-------------------------------------------------------"
echo "Validating Docker Compose configuration..."
echo "-------------------------------------------------------"

# Verify Compose configuration and required environment variables.
docker compose --env-file "$SCRIPT_DIR/default-creds.env" config --quiet

echo
echo "-------------------------------------------------------"
echo "Configuring dashboard systemd service..."
echo "-------------------------------------------------------"

DASHBOARD_DIR="$(realpath "$SCRIPT_DIR/../server")"
NODE_BIN="$(command -v node)"

cat > /etc/systemd/system/mycloud-dashboard.service <<EOF
[Unit]
Description=MyCloud Node.js Dashboard
After=network.target docker.service

[Service]
Type=simple
WorkingDirectory=$DASHBOARD_DIR
Environment=HOST=0.0.0.0
ExecStart=$NODE_BIN $DASHBOARD_DIR/server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable mycloud-dashboard.service

echo
echo "-------------------------------------------------------"
echo "Starting project services..."
echo "-------------------------------------------------------"

# Start Docker containers and the Node.js dashboard.
bash "$SCRIPT_DIR/start.sh"

echo
echo "-------------------------------------------------------"
echo "Configuring Nextcloud trusted LAN domains..."
echo "-------------------------------------------------------"

source "$SCRIPT_DIR/configure-nextcloud.sh"

configure_LAN_domain || exit 1

echo
echo "-------------------------------------------------------"
echo "Installation complete!"
echo "-------------------------------------------------------"

echo
echo "Dashboard address:"
echo "http://localhost:3000"

echo
echo "Nextcloud backend:"
echo "http://localhost:8080"

echo
echo "To configure secure remote access, run:"
echo "sudo $SCRIPT_DIR/configure-tailscale.sh"

echo
echo "To manage project services:"
echo "  sudo $SCRIPT_DIR/start.sh"
echo "  sudo $SCRIPT_DIR/stop.sh"
echo "  sudo $SCRIPT_DIR/restart.sh"

echo
echo "To perform a factory reset:"
echo "  sudo $SCRIPT_DIR/clean.sh"
