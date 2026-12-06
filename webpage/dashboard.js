const usernameDisplay = document.getElementById("username");
const dashboardHeading = document.getElementById("dashboard-heading");
const adminCards = document.querySelectorAll(".admin-only");
const serverStatus = document.getElementById("server-status");

const logoutButton = document.getElementById("logout-button");
const startButton = document.getElementById("start-button");
const stopButton = document.getElementById("stop-button");
const restartButton = document.getElementById("restart-button");

const filesLink = document.getElementById("files-link");
const serverMessage = document.getElementById("server-message");

const tailscaleStatus = document.getElementById("tailscale-status");
const remoteIp = document.getElementById("remote-ip");
const remoteUrl = document.getElementById("remote-url");

//Tailscale authentication elements
const tailscaleSetupSection = document.getElementById("tailscale-setup-section");
const tailscaleSetupButton = document.getElementById("tailscale-setup-button");
const tailscaleSetupMessage = document.getElementById("tailscale-setup-message");
const tailscaleAuthLink = document.getElementById("tailscale-auth-link");

let tailscaleAuthenticationPending = false;

const connectDeviceButton = document.getElementById("connect-device-button");
const manageDevicesButton = document.getElementById("manage-devices-button");

const connectionInstructions = document.getElementById("connection-instructions");
const deviceSection = document.getElementById("device-section");
const deviceList = document.getElementById("device-list");

//storage info
const storageDevice = document.getElementById("storage-device");
const storageFilesystem = document.getElementById("storage-filesystem");
const storageUsed = document.getElementById("storage-used");
const storageTotal = document.getElementById("storage-total");
const storageAvailable = document.getElementById("storage-available");
const storagePercentage = document.getElementById("storage-percentage");
const storageBarFill = document.getElementById("storage-bar-fill");
const storageMessage = document.getElementById("storage-message");

//diagnostic info
const nextcloudStatus = document.getElementById("nextcloud-status");
const nextcloudUptime = document.getElementById("nextcloud-uptime");

const tailscaleContainerStatus = document.getElementById("tailscale-container-status");
const tailscaleUptime = document.getElementById("tailscale-uptime");

const nodeStatus = document.getElementById("node-status");
const nodeUptime = document.getElementById("node-uptime");

const localIP = document.getElementById("local-ip");
const diagnosticsMessage = document.getElementById("diagnostics-message");

//default server control to false until permissions are confirmed
let canControlServer = false;

// Default to regular user permissions until the role is confirmed
let isAdministrator = false;

//update the displayed server status and available buttons
function updateServerStatus(status) {
    serverStatus.classList.remove("online", "offline", "pending");

    if (status === "running") {
        serverStatus.textContent = "● Online";
        serverStatus.classList.add("online");

        startButton.disabled = true;
        stopButton.disabled = false;
        restartButton.disabled = false;
    }
    else if (status === "exited") {
        serverStatus.textContent = "● Offline";
        serverStatus.classList.add("offline");

        startButton.disabled = false;
        stopButton.disabled = true;
        restartButton.disabled = true;
    }
    else {
        serverStatus.textContent = status;

        startButton.disabled = true;
        stopButton.disabled = true;
        restartButton.disabled = true;
    }

    //disable server controls for remote connections
    if (!canControlServer) {
        startButton.disabled = true;
        stopButton.disabled = true;
        restartButton.disabled = true;

        serverMessage.textContent =
            "Server controls are only available on the local network.";
    }
}

//retrieve the current Nextcloud server status
async function loadServerStatus() {
    try {
        const response = await fetch("/api/server/status");

        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }

        if (!response.ok) {
            throw new Error("Could not retrieve server status.");
        }

        const data = await response.json();

        updateServerStatus(data.status);
    } catch (error) {
        updateServerStatus("Unable to retrieve status");
        serverMessage.textContent = error.message;
    }
}

//send a server control req to the backend, use action to select which
async function controlServer(action) {

    if (!canControlServer) {
        return;
    }
    //disable the buttons while running
    startButton.disabled = true;
    stopButton.disabled = true;
    restartButton.disabled = true;

    serverMessage.textContent = "Please wait...";

    serverStatus.classList.remove("online", "offline");
    serverStatus.classList.add("pending");

    if (action === "start") {
        serverStatus.textContent = "● Starting...";
    }
    else if (action === "stop") {
        serverStatus.textContent = "● Stopping...";
    }
    else if (action === "restart") {
        serverStatus.textContent = "● Restarting...";
    }

    try {
        const response = await fetch(`/api/server/${action}`, {
            method: "POST",
            headers: {
                "X-Server-Control": "true"
            }
        });

        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Server operation failed.");
        }

        updateServerStatus(data.status);
        await loadServerDiagnostics();
        await loadTailscaleStatus();

        serverMessage.textContent = "Operation completed successfully.";
    } catch (error) {
        await loadServerStatus();
        await loadServerDiagnostics();
        await loadTailscaleStatus();
        serverMessage.textContent = error.message;
    }
}

//display visible VPN devices
function renderDevices(devices) {
    deviceList.replaceChildren();

    if (devices.length === 0) {
        deviceList.textContent = "No VPN devices found.";
        return;
    }

    for (const device of devices) {
        const card = document.createElement("div");
        card.className = "device-card";

        const info = document.createElement("div");
        info.className = "device-info";

        const name = document.createElement("div");
        name.className = "device-name";
        name.textContent = device.name;

        const details = document.createElement("div");
        details.className = "device-details";
        details.textContent = `${device.os} · ${device.ip || "No IP"}`;

        const status = document.createElement("span");
        status.className = device.online
            ? "device-status online"
            : "device-status offline";

        status.textContent = device.online
            ? "Online"
            : "Offline";

        info.append(name, details);
        card.append(info, status);
        deviceList.append(card);
    }
}

//retrieve and monitor Tailscale authentication
async function checkTailscaleAuthentication(attempt = 0) {
    if (!tailscaleAuthenticationPending) {
        return;
    }

    try {
        const response = await fetch("/api/tailscale/auth");

        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error);
        }

        //authentication completed successfully
        if (data.backendState === "Running") {
            await configureRemoteAccessServe();

            tailscaleAuthenticationPending = false;

            await loadTailscaleStatus();
            return;
        }
        //display the authentication link
        if (data.authUrl) {
            const url = new URL(data.authUrl);

            if (url.protocol !== "https:" ||
                url.hostname !== "login.tailscale.com") {
                throw new Error("Invalid authentication URL.");
            }

            tailscaleAuthLink.href = url.href;
            tailscaleAuthLink.hidden = false;

            tailscaleSetupMessage.textContent =
                "Complete authentication using the link below.";
        }

        //stop checking after approximately five minutes
        if (attempt >= 100) {
            throw new Error("Authentication timed out. Please try again.");
        }

        //check authentication again after three seconds
        setTimeout(() => {
            checkTailscaleAuthentication(attempt + 1);
        }, 3000);

    } catch (error) {
        tailscaleAuthenticationPending = false;
        tailscaleSetupButton.disabled = !canControlServer;
        tailscaleAuthLink.hidden = true;
        tailscaleSetupMessage.textContent = error.message;
    }
}

//configure secure remote access after authentication
async function configureRemoteAccessServe() {
    tailscaleAuthLink.hidden = true;

    tailscaleSetupMessage.textContent =
        "Configuring secure remote access...";

    const response = await fetch("/api/tailscale/configure", {
        method: "POST",
        headers: {
            "X-Server-Control": "true"
        }
    });

    if (response.status === 401) {
        window.location.href = "/login";
        throw new Error("Session expired.");
    }

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error ||
            "Unable to configure remote access.");
    }

    tailscaleSetupMessage.textContent =
        "Remote access configuration completed.";
}

//initiate Tailscale authentication from the dashboard
async function configureRemoteAccess() {
    if (!canControlServer || tailscaleAuthenticationPending) {
        return;
    }

    tailscaleAuthenticationPending = true;
    tailscaleSetupButton.disabled = true;
    tailscaleAuthLink.hidden = true;

    tailscaleSetupMessage.textContent =
        "Starting Tailscale authentication...";

    try {
        const response = await fetch("/api/tailscale/setup", {
            method: "POST",
            headers: {
                "X-Server-Control": "true"
            }
        });

        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error);
        }

        if (data.alreadyConnected) {
            await configureRemoteAccessServe();

            tailscaleAuthenticationPending = false;

            await loadTailscaleStatus();
            return;
        }

        tailscaleSetupMessage.textContent =
            "Waiting for authentication link...";

        await checkTailscaleAuthentication();

    } catch (error) {
        tailscaleAuthenticationPending = false;
        tailscaleSetupButton.disabled = !canControlServer;
        tailscaleSetupMessage.textContent = error.message;
    }
}

//retrieve remote access information from the backend
async function loadTailscaleStatus() {
    try {
        const response = await fetch("/api/tailscale/status");

        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }

        if (!response.ok) {
            throw new Error("Unable to retrieve VPN status");
        }

        const data = await response.json();

        //connection status message
        if (data.connected && data.serveConfigured) {
            tailscaleStatus.textContent = "● Remote Access Ready";
        } else if (data.connected) {
            tailscaleStatus.textContent =
                "● VPN Connected - Configuration Required";
        } else {
            tailscaleStatus.textContent = "● Server VPN Disconnected";
        }

        //allow local administrators to configure incomplete remote access, dont hide button before configuration is done
        tailscaleSetupSection.hidden =
            !canControlServer ||
            (data.connected && data.serveConfigured &&
                !tailscaleAuthenticationPending);

        tailscaleSetupButton.disabled =
            !canControlServer || tailscaleAuthenticationPending;

        //dynamically toggle status color based on online class
        const remoteAccessReady = data.connected && data.serveConfigured;

        tailscaleStatus.classList.toggle("online", remoteAccessReady);
        tailscaleStatus.classList.toggle("offline", !remoteAccessReady);

        remoteIp.textContent = data.ip || "Unavailable";
        remoteUrl.value = data.remoteUrl || "Remote access unavailable";

        renderDevices(data.devices || []);
    }
    catch (error) {
        tailscaleStatus.textContent = "VPN Status Unavailable";
        tailscaleStatus.classList.remove("online", "offline");

        remoteIp.textContent = "Unavailable";
        remoteUrl.value = "Remote access unavailable";

        deviceList.textContent = "Unable to retrieve devices.";

        console.error(error);
    }
}

//convert bytes to GB
function formatBytes(bytes) {
    const gibibytes = bytes / (1024 ** 3);
    return `${gibibytes.toFixed(1)} GiB`;
}

//get storage information from the backend
async function loadStorageStatus() {
    try {
        const response = await fetch("/api/storage/status");

        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }

        if (!response.ok) {
            throw new Error("Unable to retrieve storage status");
        }

        const data = await response.json();

        storageDevice.textContent = data.device;
        storageFilesystem.textContent = data.filesystem;

        storageUsed.textContent = formatBytes(data.used);
        storageTotal.textContent = formatBytes(data.total);
        storageAvailable.textContent =
            `${formatBytes(data.available)} available`;

        storagePercentage.textContent = `${data.percentage}% used`;
        storageBarFill.style.width = `${data.percentage}%`;

        storageMessage.textContent = "";
    } catch (error) {
        storageMessage.textContent = "Storage information unavailable.";
        console.error(error);
    }
}

//convert uptime in seconds to readable time
function formatUptime(seconds) {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);

    if (days > 0) {
        return `${days}d ${hours}h ${minutes}m`;
    }

    if (hours > 0) {
        return `${hours}h ${minutes}m`;
    }

    if (minutes > 0) {
        return `${minutes}m`;
    }

    return `${seconds}s`;
}

//update a service's diagnostic information
function updateDiagnosticService(statusElement, uptimeElement, service) {
    const running = service.status === "running";

    statusElement.textContent = running
        ? "● Running"
        : `● ${service.status}`;

    statusElement.classList.toggle("online", running);
    statusElement.classList.toggle("offline", !running);

    uptimeElement.textContent = running
        ? `Uptime: ${formatUptime(service.uptime)}`
        : "Uptime: --";
}

//retrieve server diagnostics from the backend
async function loadServerDiagnostics() {
    try {
        const response = await fetch("/api/server/diagnostics");

        if (response.status === 401) {
            window.location.href = "/login";
            return;
        }

        if (!response.ok) {
            throw new Error("Unable to retrieve server diagnostics");
        }

        const data = await response.json();

        updateDiagnosticService(
            nextcloudStatus,
            nextcloudUptime,
            data.nextcloud
        );

        updateDiagnosticService(
            tailscaleContainerStatus,
            tailscaleUptime,
            data.tailscale
        );

        updateDiagnosticService(
            nodeStatus,
            nodeUptime,
            data.node
        );

        localIP.textContent = data.localIP || "Unavailable";
        diagnosticsMessage.textContent = "";

    } catch (error) {
        const unavailable = {
            status: "Unavailable",
            uptime: 0
        };

        updateDiagnosticService(
            nextcloudStatus, nextcloudUptime, unavailable
        );

        updateDiagnosticService(
            tailscaleContainerStatus, tailscaleUptime, unavailable
        );

        updateDiagnosticService(
            nodeStatus, nodeUptime, unavailable
        );

        localIP.textContent = "Unavailable";
        diagnosticsMessage.textContent = "Server diagnostics unavailable.";
        console.error(error);
    }
}

// Check if the user is logged in and load their dashboard
async function loadDashboard() {
    try {
        const response = await fetch("/api/me");

        if (!response.ok) {
            window.location.href = "/login";
            return;
        }

        const data = await response.json();

        // Display the authenticated username
        usernameDisplay.textContent = data.username;

        // Determine the account role
        isAdministrator = data.role === "admin";

        canControlServer = isAdministrator &&
            data.canControlServer === true;

        // Display the appropriate dashboard heading
        dashboardHeading.textContent = isAdministrator
            ? "Administrator Dashboard"
            : "User Dashboard";

        // Show administrator-only cards
        adminCards.forEach(card => {
            card.hidden = !isAdministrator;
        });

        // Retrieve administrator-only dashboard information
        if (isAdministrator) {
            await loadServerStatus();
            await loadTailscaleStatus();
            await loadStorageStatus();
            await loadServerDiagnostics();
        }

    } catch (error) {
        serverStatus.textContent = "Unable to connect";
    }
}

//handle server control button clicks
startButton.addEventListener("click", () => {
    controlServer("start");
});

stopButton.addEventListener("click", () => {
    controlServer("stop");
});

restartButton.addEventListener("click", () => {
    controlServer("restart");
});

//log out when logout button is clicked
logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;

    try {
        await fetch("/api/logout", {
            method: "POST"
        });

        window.location.href = "/login";
    } catch (error) {
        alert("Could not log out, try again");
        logoutButton.disabled = false;
    }
});

//toggle connection instructions
connectDeviceButton.addEventListener("click", () => {
    connectionInstructions.hidden = !connectionInstructions.hidden;
    deviceSection.hidden = true;
});

//toggle VPN device list
manageDevicesButton.addEventListener("click", async () => {
    if (!isAdministrator) {
        return;
    }
    deviceSection.hidden = !deviceSection.hidden;
    connectionInstructions.hidden = true;

    if (!deviceSection.hidden) {
        await loadTailscaleStatus();
    }
});

tailscaleSetupButton.addEventListener("click", configureRemoteAccess);

//set nextcloud url based on the servers address
if (filesLink) {
    filesLink.href = `${window.location.protocol}//${window.location.hostname}:8080`;
}

//run when dashbaord loads
loadDashboard();

// Automatically refresh administrator dashboard information
setInterval(async () => {
    if (isAdministrator) {
        await loadServerDiagnostics();
        await loadTailscaleStatus();
    }
}, 5000);