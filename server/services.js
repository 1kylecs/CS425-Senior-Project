//status, start, stop, reset functions

const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { isIPv4 } = require("node:net");

const os = require("node:os");

const execFileAsync = promisify(execFile);

//execute a restricted docker command using group permissions
async function runDockerCommand(args) {
    const { stdout } = await execFileAsync(
        "/usr/bin/docker",
        args,
        { timeout: 60000 }
    );

    return stdout.trim();
}

//status check function (nextcloud)
async function getServerStatus() {
    return await runDockerCommand([
        "inspect",
        "nextcloud",
        "--format",
        "{{.State.Status}}"
    ]);
}

//retrieve container status and uptime
async function getContainerDiagnostics(containerName) {
    const output = await runDockerCommand([
        "inspect",
        containerName,
        "--format",
        "{{json .State}}"
    ]);

    const data = JSON.parse(output);

    let uptime = 0;

    if (data.Status === "running") {
        const startedAt = new Date(data.StartedAt).getTime();

        uptime = Math.max(
            0,
            Math.floor((Date.now() - startedAt) / 1000)
        );
    }

    return {
        status: data.Status,
        uptime: uptime
    };
}

//retrieve Node.js backend status and uptime
function getNodeDiagnostics() {
    return {
        status: "running",
        uptime: Math.floor(process.uptime())
    };
}

//retrieve the server's local IPv4 address
function getLocalIPAddress() {
    const interfaces = os.networkInterfaces();

    for (const [name, addresses] of Object.entries(interfaces)) {
        if (!name.startsWith("eth") &&
            !name.startsWith("en") &&
            !name.startsWith("wl")) {
            continue;
        }

        for (const address of addresses) {
            if (address.family === "IPv4" && !address.internal) {
                return address.address;
            }
        }
    }

    return null;
}

//retrieve all server diagnostics
async function getServerDiagnostics() {
    const nextcloud = await getContainerDiagnostics("nextcloud");
    const tailscale = await getContainerDiagnostics("tailscale");

    return {
        nextcloud: nextcloud,
        tailscale: tailscale,
        node: getNodeDiagnostics(),
        localIP: getLocalIPAddress()
    };
}

//start nextcloud and restore taislcales connection after stop/restart
async function startServer() {
    await runDockerCommand([
        "start",
        "nextcloud"
    ]);

    await runDockerCommand([
        "restart",
        "tailscale"
    ]);

    return await getServerStatus();
}

//stop nextcloud
async function stopServer() {
    await runDockerCommand([
        "stop",
        "nextcloud"
    ]);
    return await getServerStatus();
}

//restart nextcloud
async function restartServer() {
    await runDockerCommand([
        "restart",
        "nextcloud"
    ]);

    await runDockerCommand([
        "restart",
        "tailscale"
    ]);

    return await getServerStatus();
}

//retrieve tailscale connection status and remote access address
async function getTailscaleStatus() {
    const output = await runDockerCommand([
        "exec",
        "tailscale",
        "tailscale",
        "status",
        "--json"
    ]);

    const data = JSON.parse(output);

    const connected = data.BackendState === "Running" &&
        data.Self?.Online === true;  //?. optional chaining, return undefined if not availible

    const ip = data.TailscaleIPs?.find(isIPv4) || null;

    //retrieve visible devices connected to the vpn
    const devices = Object.values(data.Peer || {}).map(device => ({
        name: device.HostName || "Unknown Device",
        os: device.OS || "Unknown",
        ip: device.TailscaleIPs?.find(isIPv4) || null,
        online: device.Online === true
    }));

    return {
        connected: connected,
        ip: ip,
        remoteUrl: connected && ip ? `http://${ip}:3000` : null,
        devices: devices
    };
}

//storage capacity and usage info using df
async function getStorageStatus() {
    const { stdout } = await execFileAsync(
        "/usr/bin/df",
        ["-B1", "--output=source,fstype,size,used,avail,pcent,target", "/"],
        { timeout: 5000 }
    );

    //skip header and separate each value
    const lines = stdout.trim().split("\n");

    //assign df values to variable
    const [device, filesystem, total, used, available, percentage, mountPoint] = lines[1].trim().split(/\s+/); //line[1] is the data we want, line[0] is just headers

    //typecast number from string so we can convert later
    return {
        device,
        filesystem,
        mountPoint,
        total: Number(total),
        used: Number(used),
        available: Number(available),
        percentage: parseInt(percentage, 10)
    };
}

module.exports = {
    getServerStatus,
    getContainerDiagnostics,
    getNodeDiagnostics,
    getLocalIPAddress,
    getServerDiagnostics,
    startServer,
    stopServer,
    restartServer,
    getTailscaleStatus,
    getStorageStatus
};