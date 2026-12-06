#!/bin/bash

set -euo pipefail

# Configuration
CONTAINER="tailscale"
TAILSCALE_HOSTNAME="mycloud"
LOGIN_TIMEOUT=300
POLL_INTERVAL=3
SERVE_RETRIES=3

# Dashboard configuration
DASHBOARD_URL="http://127.0.0.1:3000"
NEXTCLOUD_URL="http://127.0.0.1:8080"

check_requirements() {
    # Require root permissions for Docker commands.
    if [[ $EUID -ne 0 ]]; then
        echo "Error: Run this script with sudo."
        exit 1
    fi

    # Verify required commands are installed.
    for cmd in docker jq curl; do
        if ! command -v "$cmd" >/dev/null 2>&1; then
            echo "Error: $cmd is required."
            exit 1
        fi
    done

    # Ensure the Tailscale container is running.
    if [[ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" != "true" ]]; then
        echo "Error: Tailscale container is not running."
        exit 1
    fi

    # Ensure nextcloud configuration script is available.
    SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

    if [[ ! -f "$SCRIPT_DIR/configure-nextcloud.sh" ]]; then
        echo "Error: configure-nextcloud.sh not found"
        return 1
    fi

    # Verify dashboard connectivity from the host.
    echo "Checking dashboard connectivity..."

    if ! curl -fsS --connect-timeout 5 \
        --max-time 10 "$DASHBOARD_URL" >/dev/null; then

        echo "Error: Cannot reach dashboard at $DASHBOARD_URL"
        echo "Check that:"
        echo "  1. Your Node.js dashboard is running."
        echo "  2. Your dashboard is listening on port 3000."
        return 1
    fi

    echo "Dashboard is reachable!"

}


# Run Tailscale commands inside the Docker container.
ts() {
    docker exec "$CONTAINER" tailscale "$@"
}


# Retrieve Tailscale's status as JSON.
get_status() {
    ts status --json
}


# Determine whether Tailscale has successfully connected.
is_connected() {
    [[ "$(get_status | jq -r '.BackendState')" == "Running" ]]
}


# Start browser authentication and wait for the user to sign in.
configure_login() {
    if is_connected; then
        echo "Tailscale is already connected."
        return 0
    fi

    echo "Starting Tailscale authentication..."

    local login_log login_pid
    login_log=$(mktemp)

    # Run authentication in the background.
    ts up \
       --hostname="$TAILSCALE_HOSTNAME" \
       --accept-dns=false \
       --timeout=5m \
       >"$login_log" 2>&1 &

    login_pid=$!

    local elapsed=0
    local auth_url=""
    local previous_url=""
    local status

    # Poll Tailscale until authentication succeeds or times out.
    while (( elapsed < LOGIN_TIMEOUT )); do

        if status=$(get_status 2>/dev/null); then

            # Continue setup once connected.
            if [[ "$(jq -r '.BackendState' <<< "$status")" == "Running" ]]; then
                echo "Tailscale connected successfully!"
                wait "$login_pid" || true
                rm -f "$login_log"
                return 0
            fi

            # Retrieve browser authentication URL.
            auth_url=$(jq -r '.AuthURL // empty' <<< "$status")

            # Only display URL when it changes.
            if [[ -n "$auth_url" && "$auth_url" != "$previous_url" ]]; then
                echo
                echo "Open this URL to connect your server:"
                echo "$auth_url"
                echo
                previous_url="$auth_url"
            fi
        fi

        # Stop waiting if authentication command fails.
        if ! kill -0 "$login_pid" 2>/dev/null; then
            if ! wait "$login_pid"; then
                echo "Error: Tailscale authentication failed."
                cat "$login_log"
                rm -f "$login_log"
                return 1
            fi
        fi

        sleep "$POLL_INTERVAL"
        ((elapsed+=POLL_INTERVAL))
    done

    # Stop background command if authentication times out.
    echo "Error: Authentication timed out."

    kill "$login_pid" 2>/dev/null || true
    wait "$login_pid" 2>/dev/null || true

    cat "$login_log"
    rm -f "$login_log"

    return 1
}


# Configure Tailscale Serve to forward HTTPS traffic to the dashboard.
configure_serve() {
    local attempt output

    echo
    echo "Configuring secure dashboard access..."

    # Remove previous Tailscale Serve routes.
    echo "Resetting previous Tailscale Serve configuration..."

    ts serve reset || return 1

    for ((attempt=1; attempt<=SERVE_RETRIES; attempt++)); do

        if output=$(
		ts serve --bg --https=443 "$DASHBOARD_URL" &&
		ts serve --bg --https=8080 "$NEXTCLOUD_URL"
		) 2>&1; then

            echo "$output"
            echo "Tailscale Serve configured successfully!"
            return 0
        fi

        echo "$output"
        echo

        if (( attempt == SERVE_RETRIES )); then
            break
        fi

        read -r -p "Resolve the issue above and press Enter to retry..."
    done

    echo "Error: Could not configure Tailscale Serve."
    return 1
}

# Remove all existing Tailscale Serve configurations.
reset_serve() {
    echo "Removing existing Tailscale Serve configurations..."

    if ! ts serve reset; then
        echo "Error: Failed to reset Tailscale Serve."
        return 1
    fi

    echo "All Tailscale Serve configurations removed."
    echo

    ts serve status
}

# Remove Serve configurations and log out of Tailscale.
reset_tailscale() {
    echo "Resetting Tailscale configuration..."

    reset_serve || return 1

    echo "Logging out of Tailscale..."

    if ! ts logout; then
        echo "Error: Failed to log out of Tailscale."
        return 1
    fi

    echo
    echo "Tailscale reset successfully."
    echo "Run this script again to authenticate and configure Tailscale."
}

# Run the complete Tailscale setup process.
main() {

    check_requirements || return 1

    configure_login || return 1

    configure_serve || return 1

    echo
    echo "Checking Tailscale Serve..."

    ts serve status || return 1

    # Configure Nextcloud trusted domains.
    source "$SCRIPT_DIR/configure-nextcloud.sh"

    configure_tailscale_domain || return 1

    local hostname

    hostname=$(get_status | jq -r '.Self.DNSName // empty') || return 1

    hostname="${hostname%.}"

    if [[ -z "$hostname" ]]; then
        echo "Error: Could not determine Tailscale hostname."
        return 1
    fi

    echo
    echo "========================================"
    echo "          Setup Complete!"
    echo "========================================"
    echo
    echo "Dashboard HTTPS address:"
    echo "https://$hostname"
    echo
    echo "Dashboard backend:"
    echo "$DASHBOARD_URL"
    echo
    echo "Nextcloud local address:"
    echo "http://localhost:8080"
    echo
}

# Display script usage information.
show_help() {
    cat <<EOF
Usage: sudo $0 [OPTION]

Options:
  --reset         Remove Serve routes and log out of Tailscale.
  --reset-serve   Remove Serve routes without logging out.
  --status        Display current Serve routes.
  --help, -h      Display this help message.

Without arguments, run the complete setup.
EOF
}

# Run setup only when script is executed directly.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then

    if (( $# > 1 )); then
        echo "Error: Too many arguments." >&2
        echo
        show_help
        exit 1
    fi

    case "${1:-}" in
        --reset)
            reset_tailscale
            ;;

        --reset-serve)
            reset_serve
            ;;

        --status)
            ts serve status
            ;;

        --help|-h)
            show_help
            ;;

        "")
            main
            ;;

        *)
            echo "Error: Unknown argument: $1" >&2
            echo
            show_help
            exit 1
            ;;
    esac
fi
