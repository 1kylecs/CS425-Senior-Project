const test = require("node:test");
const assert = require("node:assert/strict");

// Enable mock mode for backend API testing
process.env.NEXTCLOUD_MODE = "mock";

const server = require("../server/server");
const { createSession, deleteSession } = require("../server/sessions");

//unit test to make sure user is logged in to access information
test("Unauthenticated users cannot access information", async () => {
    //start serevre on a temporary port
    await new Promise(resolve => {
        server.listen(0, "127.0.0.1", resolve);
    });

    try {
        const port = server.address().port;

        //request account info withnout a session cookie
        const response = await fetch(`http://127.0.0.1:${port}/api/me`);

        const result = await response.json();

        //verify the server rejects the req
        assert.equal(response.status, 401);
        assert.equal(result.error, "Not authenticated");
    } finally {
        //stop server after test
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
});

// Helper function for testing the backend API
async function withTestServer(authenticated, callback) {
    // Start the server on a temporary port
    await new Promise(resolve => {
        server.listen(0, "127.0.0.1", resolve);
    });

    let token;

    try {
        const port = server.address().port;
        const baseURL = `http://127.0.0.1:${port}`;

        // Create a temporary authenticated session if needed
        if (authenticated) {
            token = createSession("testadmin");
        }

        const headers = {
            "Content-Type": "application/json"
        };

        if (token) {
            headers.Cookie = `session=${token}`;
        }

        // Run the test
        await callback(baseURL, headers);

    } finally {
        // Remove the temporary session
        if (token) {
            deleteSession(token);
        }

        // Stop the server after the test
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
}

// Test successful regular user account creation
test("Authenticated administrators can create regular users", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 201);
        assert.equal(result.message, "User account created successfully.");
        assert.equal(result.username, "testuser");
    });
});

// Test unauthenticated account creation requests
test("Unauthenticated users cannot create regular users", async () => {
    await withTestServer(false, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 401);
        assert.equal(result.error, "Not authenticated");
    });
});

// Test missing username
test("Rejects user creation requests with missing username", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 400);
        assert.equal(result.code, "ERR_014");
    });
});

// Test missing password
test("Rejects user creation requests with missing password", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 400);
        assert.equal(result.code, "ERR_014");
    });
});

// Test invalid username
test("Rejects user creation requests with invalid usernames", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "invalid username@*",
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 400);
        assert.equal(result.code, "ERR_006");
    });
});

// Test weak password
test("Rejects user creation requests with weak passwords", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "abc"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 400);
        assert.equal(result.code, "ERR_011");
    });
});

// Test malformed JSON
test("Rejects malformed JSON user creation requests", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: '{"username":'
        });

        const result = await response.json();

        assert.equal(response.status, 400);
        assert.equal(result.code, "ERR_015");
    });
});

// Test incorrect content type
test("Rejects user creation requests with incorrect content type", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: {
                ...headers,
                "Content-Type": "text/plain"
            },
            body: "Invalid request"
        });

        const result = await response.json();

        assert.equal(response.status, 415);
        assert.equal(
            result.error,
            "Content-Type must be application/json."
        );
    });
});

// Test oversized request body
test("Rejects oversized user creation requests", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "A".repeat(20000) + "a!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 413);
        assert.equal(result.error, "Request body is too large.");
    });
});

// Test unauthorized access to the account creation page
test("Unauthenticated users cannot access the user creation page", async () => {
    await withTestServer(false, async (baseURL) => {
        const response = await fetch(`${baseURL}/create-user`, {
            redirect: "manual"
        });

        assert.equal(response.status, 302);
        assert.equal(response.headers.get("location"), "/login");
    });
});

//reject unauthenticated Tailscale status requests
test("Unauthenticated users cannot retrieve Tailscale authentication", async () => {
    await withTestServer(false, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/tailscale/auth`, {
            headers: headers
        });

        const result = await response.json();

        assert.equal(response.status, 401);
        assert.equal(result.error, "Unauthorized");
    });
});

//reject unauthenticated Tailscale setup requests
test("Unauthenticated users cannot initiate Tailscale setup", async () => {
    await withTestServer(false, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/tailscale/setup`, {
            method: "POST",
            headers: {
                ...headers,
                "X-Server-Control": "true"
            }
        });

        const result = await response.json();

        assert.equal(response.status, 401);
        assert.equal(result.error, "Unauthorized");
    });
});

//reject authentication status requests through loopback
test("Loopback connections cannot retrieve Tailscale authentication", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/tailscale/auth`, {
            headers: headers
        });

        const result = await response.json();

        assert.equal(response.status, 403);
        assert.equal(
            result.error,
            "VPN setup requires a local network connection."
        );
    });
});

//reject Tailscale setup requests through loopback
test("Loopback connections cannot initiate Tailscale setup", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/tailscale/setup`, {
            method: "POST",
            headers: {
                ...headers,
                "X-Server-Control": "true"
            }
        });

        const result = await response.json();

        assert.equal(response.status, 403);
        assert.equal(
            result.error,
            "VPN setup requires a local network connection."
        );
    });
});

//reject unauthenticated remote access configuration requests
test("Unauthenticated users cannot configure Tailscale Serve", async () => {
    await withTestServer(false, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/tailscale/configure`, {
            method: "POST",
            headers: {
                ...headers,
                "X-Server-Control": "true"
            }
        });

        const result = await response.json();

        assert.equal(response.status, 401);
        assert.equal(result.error, "Unauthorized");
    });
});

//reject remote access configuration requests through loopback
test("Loopback connections cannot configure Tailscale Serve", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/tailscale/configure`, {
            method: "POST",
            headers: {
                ...headers,
                "X-Server-Control": "true"
            }
        });

        const result = await response.json();

        assert.equal(response.status, 403);
        assert.equal(
            result.error,
            "VPN setup requires a local network connection."
        );
    });
});