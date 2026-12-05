const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

//unit test

//test normal behaviour
test("Dashboard displays admin username", async () => {
    const elements = {};

    function getElement(id) {
        if (!elements[id]) {
            elements[id] = {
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
        document: {
            getElementById: getElement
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
                        username: "testadmin"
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
                        ip: "100.64.0.1",
                        remoteUrl: "http://100.64.0.1:3000",
                        devices: []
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
    assert.equal(getElement("server-status").textContent, "● Online");
    assert.equal(getElement("tailscale-status").textContent, "● VPN Online");

    assert.equal(getElement("start-button").disabled, true);
    assert.equal(getElement("stop-button").disabled, false);
    assert.equal(getElement("restart-button").disabled, false);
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
        document: {
            getElementById: getElement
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