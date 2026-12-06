const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

//unit test

//test normal behaviour
test("Dashboard displays admin username", async () => {
    const elements = {};

    // Mock administrator-only dashboard cards
    const adminCards = [
        { hidden: true },
        { hidden: true },
        { hidden: true },
        { hidden: true }
    ];

    function getElement(id) {
        if (!elements[id]) {
            elements[id] = {
                style: {},
                textContent: "",
                disabled: false,
                href: "",
                classList: {
                    add() { },
                    remove() { },
                    toggle() { }
                },
                replaceChildren() { },
                addEventListener(event, callback) {
                    this[event] = callback;
                }
            };
        }

        return elements[id];
    }

    const context = {
        setInterval: () => 1, //mock the timer

        document: {
            getElementById: getElement,
            querySelectorAll: (selector) => {
                return selector === ".admin-only" ? adminCards : [];
            }
        },
        window: {
            location: {
                protocol: "http:",
                hostname: "localhost",
                href: "/dashboard"
            }
        },
        fetch: async (url) => {
            if (url === "/api/me") {
                return {
                    ok: true,
                    json: async () => ({
                        username: "testadmin",
                        role: "admin",
                        canControlServer: true
                    })
                };
            }

            if (url === "/api/server/status") {
                return {
                    ok: true,
                    json: async () => ({
                        status: "running"
                    })
                };
            }

            if (url === "/api/tailscale/status") {
                return {
                    ok: true,
                    json: async () => ({
                        connected: true,
                        serveConfigured: true,
                        ip: "100.64.0.1",
                        remoteUrl: "https://mycloud.example.ts.net",
                        devices: []
                    })
                };
            }

            if (url === "/api/storage/status") {
                return {
                    ok: true,
                    json: async () => ({
                        device: "/dev/mmcblk0p2",
                        filesystem: "ext4",
                        mountPoint: "/",
                        total: 100 * 1024 ** 3,
                        used: 25 * 1024 ** 3,
                        available: 75 * 1024 ** 3,
                        percentage: 25
                    })
                };
            }

            if (url === "/api/server/diagnostics") {
                return {
                    ok: true,
                    json: async () => ({
                        nextcloud: {
                            status: "running",
                            uptime: 10800
                        },
                        tailscale: {
                            status: "running",
                            uptime: 7200
                        },
                        node: {
                            status: "running",
                            uptime: 600
                        },
                        localIP: "192.168.1.100"
                    })
                };
            }

            throw new Error(`Unexpected API request: ${url}`);
        }
    };

    const scriptPath = path.join(
        __dirname,
        "../webpage/dashboard.js"
    );

    const script = fs.readFileSync(scriptPath, "utf8");

    vm.runInNewContext(script, context);

    //wait for dashboard req to finish
    await vm.runInContext("loadDashboard()", context);

    //verify the admin info is displayed
    assert.equal(getElement("username").textContent, "testadmin");
    // Verify administrator dashboard heading
    assert.equal(
        getElement("dashboard-heading").textContent,
        "Administrator Dashboard"
    );

    // Verify administrator-only cards are visible
    adminCards.forEach(card => {
        assert.equal(card.hidden, false);
    });
    assert.equal(getElement("server-status").textContent, "● Online");
    assert.equal(elements["tailscale-status"].textContent, "● Remote Access Ready");

    assert.equal(getElement("start-button").disabled, true);
    assert.equal(getElement("stop-button").disabled, false);
    assert.equal(getElement("restart-button").disabled, false);

    assert.equal(getElement("storage-device").textContent, "/dev/mmcblk0p2");
    assert.equal(getElement("storage-filesystem").textContent, "ext4");
    assert.equal(getElement("storage-used").textContent, "25.0 GiB");
    assert.equal(getElement("storage-total").textContent, "100.0 GiB");
    assert.equal(getElement("storage-available").textContent, "75.0 GiB available");
    assert.equal(getElement("storage-percentage").textContent, "25% used");
    assert.equal(getElement("storage-bar-fill").style.width, "25%");

    //verify server diagnostic statuses
    assert.equal(elements["nextcloud-status"].textContent, "● Running");
    assert.equal(elements["tailscale-container-status"].textContent, "● Running");
    assert.equal(elements["node-status"].textContent, "● Running");

    //verify formatted uptimes
    assert.equal(elements["nextcloud-uptime"].textContent, "Uptime: 3h 0m");
    assert.equal(elements["tailscale-uptime"].textContent, "Uptime: 2h 0m");
    assert.equal(elements["node-uptime"].textContent, "Uptime: 10m");

    //verify local IP address
    assert.equal(elements["local-ip"].textContent, "192.168.1.100");
});

//test unauthrozied access
test("Dashboard redirects unauthorized users to login", async () => {
    const elements = {};

    function getElement(id) {
        if (!elements[id]) {
            elements[id] = {
                textContent: "",
                disabled: false,
                href: "",
                addEventListener(event, callback) {
                    this[event] = callback;
                }
            };
        }

        return elements[id];
    }

    const context = {
        setInterval: () => 1, //mock the timer

        document: {
            getElementById: getElement,
            querySelectorAll: () => []
        },
        window: {
            location: {
                protocol: "http:",
                hostname: "localhost",
                href: "/dashboard"
            }
        },
        fetch: async () => ({
            ok: false,
        })
    };

    const scriptPath = path.join(
        __dirname,
        "../webpage/dashboard.js"
    );

    const script = fs.readFileSync(scriptPath, "utf8");

    vm.runInNewContext(script, context);

    //wait for dashboard req to finish
    await vm.runInContext("loadDashboard()", context);

    //verify the user is redirected to login page
    assert.equal(context.window.location.href, "/login");
});

// Create a simulated regular user dashboard
async function setupRegularUserDashboard() {
    const elements = {};
    const requests = [];
    const adminCards = [
        { hidden: true },
        { hidden: true },
        { hidden: true },
        { hidden: true }
    ];

    let refreshCallback;

    function getElement(id) {
        if (!elements[id]) {
            elements[id] = {
                style: {},
                textContent: "",
                disabled: false,
                href: "",
                classList: {
                    add() { },
                    remove() { },
                    toggle() { }
                },
                replaceChildren() { },
                addEventListener(event, callback) {
                    this[event] = callback;
                }
            };
        }

        return elements[id];
    }

    const context = {
        setInterval: (callback) => {
            refreshCallback = callback;
            return 1;
        },

        document: {
            getElementById: getElement,
            querySelectorAll: (selector) => {
                return selector === ".admin-only" ? adminCards : [];
            }
        },

        window: {
            location: {
                protocol: "http:",
                hostname: "localhost",
                href: "/dashboard"
            }
        },

        fetch: async (url) => {
            requests.push(url);

            if (url === "/api/me") {
                return {
                    ok: true,
                    json: async () => ({
                        username: "testuser",
                        role: "user",
                        canControlServer: false
                    })
                };
            }

            throw new Error(`Unexpected API request: ${url}`);
        }
    };

    const scriptPath = path.join(
        __dirname,
        "../webpage/dashboard.js"
    );

    const script = fs.readFileSync(scriptPath, "utf8");

    vm.runInNewContext(script, context);

    await vm.runInContext("loadDashboard()", context);

    return {
        getElement,
        adminCards,
        requests,
        refreshCallback,
        context
    };
}

// Test regular user dashboard
test("Dashboard displays regular user information and hides administrator cards", async () => {
    const {
        getElement,
        adminCards,
        context
    } = await setupRegularUserDashboard();

    // Verify regular user information
    assert.equal(
        getElement("username").textContent,
        "testuser"
    );

    assert.equal(
        getElement("dashboard-heading").textContent,
        "User Dashboard"
    );

    // Verify administrator-only cards remain hidden
    adminCards.forEach(card => {
        assert.equal(card.hidden, true);
    });

    // Verify the user remains on the dashboard
    assert.equal(context.window.location.href, "/dashboard");

    // Verify the regular user can access Nextcloud
    assert.equal(
        getElement("files-link").href,
        "http://localhost:8080"
    );
});

// Test regular user dashboard API requests
test("Regular user dashboard does not request administrator-only information", async () => {
    const {
        requests,
        refreshCallback
    } = await setupRegularUserDashboard();

    // Verify the dashboard requested account information
    assert.ok(requests.includes("/api/me"));

    // Verify automatic refresh does not request admin information
    assert.equal(typeof refreshCallback, "function");
    await refreshCallback();

    // Verify only account information was requested
    assert.ok(
        requests.every(url => url === "/api/me")
    );
});