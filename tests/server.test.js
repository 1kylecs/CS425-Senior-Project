const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsPromise = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

// Enable mock mode for backend API testing
process.env.NEXTCLOUD_MODE = "mock";

// Create isolated administrator account storage
const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "server-test-")
);

const testAccountFile = path.join(tempDir, "admin-account.json");
process.env.ADMIN_ACCOUNT_FILE = testAccountFile;

const testUsersFile = path.join(tempDir, "user-accounts.json");
process.env.USERS_ACCOUNT_FILE = testUsersFile;

const server = require("../server/server");
const { createSession, deleteSession } = require("../server/sessions");
const { createAdministrator, userExists, verifyUser } = require("../server/accounts");

// Remove temporary account storage after all tests finish
test.after(async () => {
    await fsPromise.rm(tempDir, {
        recursive: true,
        force: true
    });

    delete process.env.ADMIN_ACCOUNT_FILE;
    delete process.env.USERS_ACCOUNT_FILE;
});

//unit test to make sure user is logged in to access information
test("Unauthenticated users cannot access information", async() => {
    //start serevre on a temporary port
    await new Promise(resolve => {
        server.listen(0, "127.0.0.1", resolve);
    });

    try{
        const port = server.address().port;

        //request account info withnout a session cookie
        const response = await fetch(`http://127.0.0.1:${port}/api/me`);

        const result = await response.json();

        //verify the server rejects the req
        assert.equal(response.status, 401);
        assert.equal(result.error, "Not authenticated");
    } finally{
        //stop server after test
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
});

// Helper function for testing the backend API
async function withTestServer(authenticated, callback, role = "admin") {
    // Remove any previous temporary regular user accounts
    await fsPromise.rm(testUsersFile, {
        recursive: true,
        force: true
    });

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
            const username = role === "admin" ? "testadmin" : "testuser";
            token = createSession(username, role);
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

        // Remove temporary regular user accounts
        await fsPromise.rm(testUsersFile, {
            recursive: true,
            force: true
        });
    }
}

// Helper function for testing self-registration
async function withRegistrationServer(adminExists, callback) {
    // Remove any previous temporary administrator account
    await fsPromise.rm(testAccountFile, { force: true });

    try {
        // Simulate completed administrator setup if needed
        if (adminExists) {
            await createAdministrator(
                "testadmin",
                "Testpassword123!"
            );
        }

        // Start the server without an authenticated session
        await withTestServer(false, callback);

    } finally {
        // Remove the temporary administrator account
        await fsPromise.rm(testAccountFile, { force: true });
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

// Test administrator account information
test("Administrator account information includes the admin role", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/me`, {
            headers: headers
        });

        const result = await response.json();

        assert.equal(response.status, 200);
        assert.equal(result.username, "testadmin");
        assert.equal(result.role, "admin");
    });
});

// Test regular user account information
test("Regular user account information includes the user role", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/me`, {
            headers: headers
        });

        const result = await response.json();

        assert.equal(response.status, 200);
        assert.equal(result.username, "testuser");
        assert.equal(result.role, "user");
    }, "user");
});

// Test administrator access to the dashboard
test("Administrators can access the dashboard", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/dashboard`, {
            headers: headers,
            redirect: "manual"
        });

        assert.equal(response.status, 200);
    });
});

// Test regular user access to the dashboard
test("Regular users can access the dashboard", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/dashboard`, {
            headers: headers,
            redirect: "manual"
        });

        assert.equal(response.status, 200);
    }, "user");
});

// Test unauthenticated dashboard access
test("Unauthenticated users cannot access the dashboard", async () => {
    await withTestServer(false, async (baseURL) => {
        const response = await fetch(`${baseURL}/dashboard`, {
            redirect: "manual"
        });

        assert.equal(response.status, 302);
        assert.equal(response.headers.get("location"), "/login");
    });
});

// Test administrator access to the user creation page
test("Administrators can access the user creation page", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/create-user`, {
            headers: headers,
            redirect: "manual"
        });

        assert.equal(response.status, 200);
    });
});

// Test regular user access to the user creation page
test("Regular users cannot access the user creation page", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/create-user`, {
            headers: headers,
            redirect: "manual"
        });

        const result = await response.text();

        assert.equal(response.status, 403);
        assert.equal(result, "Administrator privileges are required.");
    }, "user");
});

// Test regular user access to the account creation endpoint
test("Regular users cannot create accounts through the admin endpoint", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "anotheruser",
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 403);
        assert.equal(
            result.error,
            "Administrator privileges are required."
        );
    }, "user");
});

// Test registration before administrator setup
test("Rejects registration before administrator setup", async () => {
    await withRegistrationServer(false, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 403);
        assert.equal(
            result.error,
            "Administrator setup must be completed before registration."
        );
    });
});

// Test successful self-registration
test("Users can register after administrator setup", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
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

// Test registration without authentication
test("Self-registration does not require authentication", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        assert.equal(headers.Cookie, undefined);

        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(response.status, 201);
    });
});

// Test missing username
test("Rejects registration with missing username", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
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
test("Rejects registration with missing password", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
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
test("Rejects registration with invalid username", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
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
test("Rejects registration with weak password", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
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
test("Rejects malformed JSON registration requests", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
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
test("Rejects registration with incorrect content type", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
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

// Test oversized registration request
test("Rejects oversized registration requests", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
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

// Test registration with a client-supplied administrator role
test("Registration does not grant an administrator session", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const originalAccount = await fsPromise.readFile(
            testAccountFile, "utf8"
        );

        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!",
                role: "admin"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 201);
        assert.equal(result.username, "testuser");

        const cookie = response.headers.get("set-cookie");
        assert.ok(cookie);

        const sessionCookie = cookie.split(";")[0];

        try {
            const accountResponse = await fetch(`${baseURL}/api/me`, {
                headers: {
                    Cookie: sessionCookie
                }
            });

            const account = await accountResponse.json();

            assert.equal(accountResponse.status, 200);
            assert.equal(account.username, "testuser");
            assert.equal(account.role, "user");

            const currentAccount = await fsPromise.readFile(
                testAccountFile, "utf8"
            );

            assert.equal(currentAccount, originalAccount);
        } finally {
            await fetch(`${baseURL}/api/logout`, {
                method: "POST",
                headers: {
                    Cookie: sessionCookie
                }
            });
        }
    });
});

// Test that registration automatically logs in regular users
test("Successful registration creates a regular user session", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(response.status, 201);

        const cookie = response.headers.get("set-cookie");
        assert.ok(cookie);

        const sessionCookie = cookie.split(";")[0];

        try {
            const accountResponse = await fetch(`${baseURL}/api/me`, {
                headers: {
                    Cookie: sessionCookie
                }
            });

            const account = await accountResponse.json();

            assert.equal(accountResponse.status, 200);
            assert.equal(account.username, "testuser");
            assert.equal(account.role, "user");
        } finally {
            await fetch(`${baseURL}/api/logout`, {
                method: "POST",
                headers: {
                    Cookie: sessionCookie
                }
            });
        }
    });
});

// Test dashboard access immediately after registration
test("Newly registered users can access the dashboard", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(response.status, 201);

        const cookie = response.headers.get("set-cookie");
        assert.ok(cookie);

        const sessionCookie = cookie.split(";")[0];

        try {
            const dashboardResponse = await fetch(`${baseURL}/dashboard`, {
                headers: {
                    Cookie: sessionCookie
                },
                redirect: "manual"
            });

            assert.equal(dashboardResponse.status, 200);
        } finally {
            await fetch(`${baseURL}/api/logout`, {
                method: "POST",
                headers: {
                    Cookie: sessionCookie
                }
            });
        }
    });
});

// Test that unsuccessful registration does not authenticate users
test("Failed registration does not create a login session", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "weak"
            })
        });

        assert.equal(response.status, 400);
        assert.equal(response.headers.get("set-cookie"), null);

        const accountResponse = await fetch(`${baseURL}/api/me`);

        assert.equal(accountResponse.status, 401);
        assert.equal(await userExists("testuser"), false);
    });
});

// Test logout after automatic registration login
test("Logout invalidates the registration session", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(response.status, 201);

        const cookie = response.headers.get("set-cookie");
        assert.ok(cookie);

        const sessionCookie = cookie.split(";")[0];

        const logoutResponse = await fetch(`${baseURL}/api/logout`, {
            method: "POST",
            headers: {
                Cookie: sessionCookie
            }
        });

        assert.equal(logoutResponse.status, 200);

        const accountResponse = await fetch(`${baseURL}/api/me`, {
            headers: {
                Cookie: sessionCookie
            }
        });

        assert.equal(accountResponse.status, 401);
    });
});

// Test local storage for administrator-created accounts
test("Administrator-created accounts are stored locally", async () => {
    await withTestServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/users`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(response.status, 201);
        assert.equal(await userExists("testuser"), true);

        assert.equal(
            await verifyUser("testuser", "Testpassword123!"),
            true
        );
    });
});

// Test local storage for self-registered accounts
test("Self-registered accounts are stored locally", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(response.status, 201);
        assert.equal(await userExists("testuser"), true);

        assert.equal(
            await verifyUser("testuser", "Testpassword123!"),
            true
        );
    });
});

// Test duplicate registration
test("Rejects duplicate registration requests", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const firstResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(firstResponse.status, 201);

        const secondResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Anotherpassword123!"
            })
        });

        const result = await secondResponse.json();

        assert.equal(secondResponse.status, 409);
        assert.equal(result.code, "ERR_018");

        // Verify the original credentials were not changed
        assert.equal(
            await verifyUser("testuser", "Testpassword123!"),
            true
        );
    });
});

// Test case-insensitive duplicate registration
test("Rejects registration with different capitalization of an existing username", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const firstResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(firstResponse.status, 201);

        const secondResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "TestUser",
                password: "Anotherpassword123!"
            })
        });

        const result = await secondResponse.json();

        assert.equal(secondResponse.status, 409);
        assert.equal(result.code, "ERR_018");
    });
});

// Test administrator username conflicts
test("Rejects registration using the administrator username", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "TestAdmin",
                password: "Anotherpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 409);
        assert.equal(result.code, "ERR_018");
        assert.equal(await userExists("testadmin"), false);
    });
});

// Test duplicate usernames across account creation endpoints
test("Prevents duplicate accounts across both creation endpoints", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const token = createSession("testadmin", "admin");

        try {
            const firstResponse = await fetch(`${baseURL}/api/users`, {
                method: "POST",
                headers: {
                    ...headers,
                    Cookie: `session=${token}`
                },
                body: JSON.stringify({
                    username: "testuser",
                    password: "Testpassword123!"
                })
            });

            assert.equal(firstResponse.status, 201);

            const secondResponse = await fetch(`${baseURL}/api/register`, {
                method: "POST",
                headers: headers,
                body: JSON.stringify({
                    username: "testuser",
                    password: "Anotherpassword123!"
                })
            });

            const result = await secondResponse.json();

            assert.equal(secondResponse.status, 409);
            assert.equal(result.code, "ERR_018");

        } finally {
            deleteSession(token);
        }
    });
});

// Test simultaneous duplicate registrations
test("Prevents simultaneous registration of duplicate accounts", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const responses = await Promise.all([
            fetch(`${baseURL}/api/register`, {
                method: "POST",
                headers: headers,
                body: JSON.stringify({
                    username: "testuser",
                    password: "Testpassword123!"
                })
            }),
            fetch(`${baseURL}/api/register`, {
                method: "POST",
                headers: headers,
                body: JSON.stringify({
                    username: "TestUser",
                    password: "Anotherpassword123!"
                })
            })
        ]);

        const statuses = responses.map(response => response.status);

        assert.deepEqual(statuses.sort(), [201, 409]);

        const users = JSON.parse(
            await fsPromise.readFile(testUsersFile, "utf8")
        );

        assert.equal(users.length, 1);
    });
});

// Test local account storage failure and recovery
test("Handles local account storage failure and allows registration retry", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const originalRename = fsPromise.rename;

        // Simulate a failure when saving the local account
        fsPromise.rename = async (source, destination) => {
            if (destination === testUsersFile) {
                const error = new Error("Simulated storage failure");
                error.code = "EACCES";
                throw error;
            }

            return originalRename(source, destination);
        };

        try {
            const response = await fetch(`${baseURL}/api/register`, {
                method: "POST",
                headers: headers,
                body: JSON.stringify({
                    username: "testuser",
                    password: "Testpassword123!"
                })
            });

            const result = await response.json();

            assert.equal(response.status, 500);
            assert.equal(result.code, "ERR_010");
            assert.equal(await userExists("testuser"), false);

        } finally {
            // Restore normal file operations
            fsPromise.rename = originalRename;
        }

        // Retry registration after the storage failure
        const retryResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(retryResponse.status, 201);
        assert.equal(await userExists("testuser"), true);
    });
});

// Test successful administrator login
test("Administrators can log in with valid credentials", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testadmin",
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 200);
        assert.equal(result.message, "Login successful");

        const cookie = response.headers.get("set-cookie");
        assert.ok(cookie);

        const sessionCookie = cookie.split(";")[0];

        const accountResponse = await fetch(`${baseURL}/api/me`, {
            headers: {
                Cookie: sessionCookie
            }
        });

        const account = await accountResponse.json();

        assert.equal(accountResponse.status, 200);
        assert.equal(account.username, "testadmin");
        assert.equal(account.role, "admin");

        await fetch(`${baseURL}/api/logout`, {
            method: "POST",
            headers: { Cookie: sessionCookie }
        });
    });
});

// Test successful regular user login
test("Regular users can register and log in with valid credentials", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const registrationResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(registrationResponse.status, 201);

        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 200);
        assert.equal(result.message, "Login successful");

        const cookie = response.headers.get("set-cookie");
        assert.ok(cookie);

        const sessionCookie = cookie.split(";")[0];

        const accountResponse = await fetch(`${baseURL}/api/me`, {
            headers: {
                Cookie: sessionCookie
            }
        });

        const account = await accountResponse.json();

        assert.equal(accountResponse.status, 200);
        assert.equal(account.username, "testuser");
        assert.equal(account.role, "user");

        await fetch(`${baseURL}/api/logout`, {
            method: "POST",
            headers: { Cookie: sessionCookie }
        });
    });
});

// Test incorrect administrator password
test("Rejects administrator login with an incorrect password", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testadmin",
                password: "Wrongpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 401);
        assert.equal(result.error, "Invalid username or password");
        assert.equal(response.headers.get("set-cookie"), null);
    });
});

// Test incorrect regular user password
test("Rejects regular user login with an incorrect password", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const registrationResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(registrationResponse.status, 201);

        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Wrongpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 401);
        assert.equal(result.error, "Invalid username or password");
        assert.equal(response.headers.get("set-cookie"), null);
    });
});

// Test login with a nonexistent username
test("Rejects login for nonexistent accounts", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "nonexistentuser",
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 401);
        assert.equal(result.error, "Invalid username or password");
        assert.equal(response.headers.get("set-cookie"), null);
    });
});

// Test login with missing username
test("Rejects login requests with missing username", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                password: "Testpassword123!"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 400);
        assert.equal(result.error, "A username and password are required.");
        assert.equal(response.headers.get("set-cookie"), null);
    });
});

// Test login with missing password
test("Rejects login requests with missing password", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser"
            })
        });

        const result = await response.json();

        assert.equal(response.status, 400);
        assert.equal(result.error, "A username and password are required.");
        assert.equal(response.headers.get("set-cookie"), null);
    });
});

// Test role manipulation and administrator permissions
test("Regular user login cannot grant administrator privileges", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const registrationResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(registrationResponse.status, 201);

        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!",
                role: "admin"
            })
        });

        assert.equal(response.status, 200);

        const cookie = response.headers.get("set-cookie");
        assert.ok(cookie);

        const sessionCookie = cookie.split(";")[0];

        try {
            const accountResponse = await fetch(`${baseURL}/api/me`, {
                headers: {
                    Cookie: sessionCookie
                }
            });

            const account = await accountResponse.json();

            assert.equal(accountResponse.status, 200);
            assert.equal(account.role, "user");

            // Verify access to the dashboard
            const dashboardResponse = await fetch(`${baseURL}/dashboard`, {
                headers: {
                    Cookie: sessionCookie
                },
                redirect: "manual"
            });

            assert.equal(dashboardResponse.status, 200);

            // Verify administrator page is restricted
            const pageResponse = await fetch(`${baseURL}/create-user`, {
                headers: {
                    Cookie: sessionCookie
                },
                redirect: "manual"
            });

            assert.equal(pageResponse.status, 403);

            // Verify administrator API is restricted
            const createResponse = await fetch(`${baseURL}/api/users`, {
                method: "POST",
                headers: {
                    ...headers,
                    Cookie: sessionCookie
                },
                body: JSON.stringify({
                    username: "anotheruser",
                    password: "Testpassword123!"
                })
            });

            assert.equal(createResponse.status, 403);

        } finally {
            await fetch(`${baseURL}/api/logout`, {
                method: "POST",
                headers: { Cookie: sessionCookie }
            });
        }
    });
});

// Test logout after successful regular user login
test("Regular user logout invalidates the login session", async () => {
    await withRegistrationServer(true, async (baseURL, headers) => {
        const registrationResponse = await fetch(`${baseURL}/api/register`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(registrationResponse.status, 201);

        const response = await fetch(`${baseURL}/api/login`, {
            method: "POST",
            headers: headers,
            body: JSON.stringify({
                username: "testuser",
                password: "Testpassword123!"
            })
        });

        assert.equal(response.status, 200);

        const cookie = response.headers.get("set-cookie");
        assert.ok(cookie);

        const sessionCookie = cookie.split(";")[0];

        const logoutResponse = await fetch(`${baseURL}/api/logout`, {
            method: "POST",
            headers: {
                Cookie: sessionCookie
            }
        });

        assert.equal(logoutResponse.status, 200);

        // Attempt to reuse the deleted session
        const accountResponse = await fetch(`${baseURL}/api/me`, {
            headers: {
                Cookie: sessionCookie
            }
        });

        assert.equal(accountResponse.status, 401);
    });
});