const test = require("node:test");
const assert = require("node:assert/strict");

const { createNextcloudAdministrator, createNextcloudUser } = require("../server/nextcloud");

//unit test, checks for invalid usernames
test("Rejects invalid Nextcloud usernames", async() => {
    //try creating an admin with an invalid username
    await assert.rejects(
        createNextcloudAdministrator(
            "invalid username@*", 
            "Testpassword123!"
        ),
            /Invalid Nextcloud username/
        );
});

// Test that regular user creation rejects invalid usernames
test("Rejects invalid regular Nextcloud usernames", async () => {
    await assert.rejects(
        createNextcloudUser(
            "invalid username@*",
            "Testpassword123!"
        ),
        {
            code: "ERR_006",
            message: "Invalid Nextcloud username."
        }
    );
});

// Test that regular user creation rejects an empty username
test("Rejects empty regular Nextcloud username", async () => {
    await assert.rejects(
        createNextcloudUser("", "Testpassword123!"),
        {
            code: "ERR_006",
            message: "Username and password are required."
        }
    );
});

// Test that regular user creation rejects an empty password
test("Rejects empty regular Nextcloud password", async () => {
    await assert.rejects(
        createNextcloudUser("testuser", ""),
        {
            code: "ERR_006",
            message: "Username and password are required."
        }
    );
});

// Test that regular user creation rejects a non-string username
test("Rejects non-string regular Nextcloud username", async () => {
    await assert.rejects(
        createNextcloudUser(12345, "Testpassword123!"),
        {
            code: "ERR_006",
            message: "Username and password are required."
        }
    );
});

// Test that regular user creation rejects a non-string password
test("Rejects non-string regular Nextcloud password", async () => {
    await assert.rejects(
        createNextcloudUser("testuser", 12345),
        {
            code: "ERR_006",
            message: "Username and password are required."
        }
    );
});

// Test that regular user creation rejects newline characters
test("Rejects newline characters in regular Nextcloud passwords", async () => {
    await assert.rejects(
        createNextcloudUser("testuser", "Test\npassword123!"),
        {
            code: "ERR_006",
            message: "Password contains invalid characters."
        }
    );
});

// Test that regular user creation rejects carriage return characters
test("Rejects carriage return characters in regular Nextcloud passwords", async () => {
    await assert.rejects(
        createNextcloudUser("testuser", "Test\rpassword123!"),
        {
            code: "ERR_006",
            message: "Password contains invalid characters."
        }
    );
});

// Test that regular user creation rejects null characters
test("Rejects null characters in regular Nextcloud passwords", async () => {
    await assert.rejects(
        createNextcloudUser("testuser", "Test\0password123!"),
        {
            code: "ERR_006",
            message: "Password contains invalid characters."
        }
    );
});

// Test that regular user creation rejects an undefined username
test("Rejects undefined regular Nextcloud username", async () => {
    await assert.rejects(
        createNextcloudUser(undefined, "Testpassword123!"),
        {
            code: "ERR_006",
            message: "Username and password are required."
        }
    );
});

// Test that regular user creation rejects a null password
test("Rejects null regular Nextcloud password", async () => {
    await assert.rejects(
        createNextcloudUser("testuser", null),
        {
            code: "ERR_006",
            message: "Username and password are required."
        }
    );
});

// Test that regular user creation rejects trailing newlines in usernames
test("Rejects trailing newline in regular Nextcloud username", async () => {
    await assert.rejects(
        createNextcloudUser("testuser\n", "Testpassword123!"),
        {
            code: "ERR_006",
            message: "Invalid Nextcloud username."
        }
    );
});

// Load a separate instance of the Nextcloud module in mock mode
function loadMockNextcloud() {
    const modulePath = require.resolve("../server/nextcloud");
    const originalModule = require.cache[modulePath];
    const originalMode = process.env.NEXTCLOUD_MODE;

    try {
        process.env.NEXTCLOUD_MODE = "mock";
        delete require.cache[modulePath];

        return require("../server/nextcloud");
    } finally {
        // Restore the original environment variable
        if (originalMode === undefined) {
            delete process.env.NEXTCLOUD_MODE;
        } else {
            process.env.NEXTCLOUD_MODE = originalMode;
        }

        // Restore the original module
        delete require.cache[modulePath];

        if (originalModule) {
            require.cache[modulePath] = originalModule;
        }
    }
}

// Test successful regular user creation in mock mode
test("Creates regular Nextcloud user with valid credentials", async () => {
    const mockNextcloud = loadMockNextcloud();

    const result = await mockNextcloud.createNextcloudUser(
        "testuser",
        "Testpassword123!"
    );

    assert.equal(result, true);
});

// Test usernames containing allowed special characters
test("Accepts allowed characters in regular Nextcloud usernames", async () => {
    const mockNextcloud = loadMockNextcloud();

    const result = await mockNextcloud.createNextcloudUser(
        "test_user-123.name",
        "Testpassword123!"
    );

    assert.equal(result, true);
});

// Test passwords containing allowed special characters
test("Accepts allowed special characters in regular Nextcloud passwords", async () => {
    const mockNextcloud = loadMockNextcloud();

    const result = await mockNextcloud.createNextcloudUser(
        "testuser",
        "Testpassword!@#$%^&*"
    );

    assert.equal(result, true);
});