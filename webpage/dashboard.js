const usernameDisplay = document.getElementById("username");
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

        serverMessage.textContent = "Operation completed successfully.";
    } catch (error) {
        await loadServerStatus();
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

        tailscaleStatus.textContent = data.connected
            ? "● VPN Online"
            : "● VPN Offline";

        //dynamically toggle status color based on online class
        tailscaleStatus.classList.toggle("online", data.connected);
        tailscaleStatus.classList.toggle("offline", !data.connected);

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

//check if the admin is logged in
async function loadDashboard() {
    try {
        const response = await fetch("/api/me");

        if (!response.ok) {
            window.location.href = "/login";
            return;
        }

        const data = await response.json();

        //display admin username
        usernameDisplay.textContent = data.username;

        //retrieve current nextcloud and tailscale server status
        await loadServerStatus();
        await loadTailscaleStatus();
        await loadStorageStatus();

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
    deviceSection.hidden = !deviceSection.hidden;
    connectionInstructions.hidden = true;

    if (!deviceSection.hidden) {
        await loadTailscaleStatus();
    }
});

//set nextcloud url based on the servers address
if (filesLink) {
    filesLink.href = `${window.location.protocol}//${window.location.hostname}:8080`;
}

//run when dashbaord loads
loadDashboard();