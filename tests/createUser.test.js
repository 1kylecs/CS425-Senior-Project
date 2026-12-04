const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const { validateAccount } = require("../webpage/setupWizard/validation");

// Helper function for testing the user creation page
function setupCreateUser(fetchFunction) {
    const elements = {};

    // Simulate HTML elements
    function getElement(id) {
        if (!elements[id]) {
            elements[id] = {
                textContent: "",
                className: "",
                disabled: false,
                value: "",

                addEventListener(event, callback) {
                    this[event] = callback;
                },

                reset() {
                    getElement("username").value = "";
                    getElement("password").value = "";
                    getElement("confirm-password").value = "";
                }
            };
        }

        return elements[id];
    }

    // Create a simulated browser environment
    const context = {
        document: {
            getElementById: getElement
        },
        validateAccount: validateAccount,
        fetch: fetchFunction
    };

    // Load the user creation script
    const scriptPath = path.join(
        __dirname, "../webpage/createUser.js"
    );

    const script = fs.readFileSync(scriptPath, "utf8");

    vm.runInNewContext(script, context);

    // Enter valid credentials by default
    getElement("username").value = "testuser";
    getElement("password").value = "Testpassword123!";
    getElement("confirm-password").value = "Testpassword123!";

    return {
        getElement,
        submit: () => getElement("create-user-form").submit({
            preventDefault() {}
        })
    };
}

// Test successful user account creation
test("Successful user creation displays success message", async () => {
    const { getElement, submit } = setupCreateUser(
        async (url, options) => {
            assert.equal(url, "/api/users");
            assert.equal(options.method, "POST");
            assert.equal(
                options.headers["Content-Type"],
                "application/json"
            );

            const body = JSON.parse(options.body);

            assert.equal(body.username, "testuser");
            assert.equal(body.password, "Testpassword123!");
            assert.equal(body.confirmPassword, undefined);

            return {
                ok: true,
                json: async () => ({
                    message: "User account created successfully."
                })
            };
        }
    );

    await submit();

    assert.equal(
        getElement("status-message").textContent,
        "User account created successfully."
    );

    assert.equal(getElement("status-message").className, "success");
    assert.equal(getElement("submit-button").disabled, false);
});

// Test missing username
test("Missing username displays validation error", async () => {
    let requestSent = false;

    const { getElement, submit } = setupCreateUser(async () => {
        requestSent = true;
    });

    getElement("username").value = "";

    await submit();

    assert.equal(
        getElement("status-message").textContent,
        "A username is required."
    );

    assert.equal(getElement("status-message").className, "error");
    assert.equal(requestSent, false);
});

// Test missing password
test("Missing password displays validation error", async () => {
    let requestSent = false;

    const { getElement, submit } = setupCreateUser(async () => {
        requestSent = true;
    });

    getElement("password").value = "";

    await submit();

    assert.match(
        getElement("status-message").textContent,
        /Password requires/
    );

    assert.equal(getElement("status-message").className, "error");
    assert.equal(requestSent, false);
});

// Test weak password
test("Weak password displays validation error", async () => {
    let requestSent = false;

    const { getElement, submit } = setupCreateUser(async () => {
        requestSent = true;
    });

    getElement("password").value = "abc";
    getElement("confirm-password").value = "abc";

    await submit();

    assert.match(
        getElement("status-message").textContent,
        /Password requires/
    );

    assert.equal(getElement("status-message").className, "error");
    assert.equal(requestSent, false);
});

// Test mismatched passwords
test("Mismatched passwords display validation error", async () => {
    let requestSent = false;

    const { getElement, submit } = setupCreateUser(async () => {
        requestSent = true;
    });

    getElement("confirm-password").value = "Differentpassword123!";

    await submit();

    assert.equal(
        getElement("status-message").textContent,
        "Passwords do not match."
    );

    assert.equal(getElement("status-message").className, "error");
    assert.equal(requestSent, false);
});

// Test backend error response
test("Backend account creation error is displayed", async () => {
    const { getElement, submit } = setupCreateUser(async () => ({
        ok: false,
        json: async () => ({
            error: "This Nextcloud username already exists."
        })
    }));

    await submit();

    assert.equal(
        getElement("status-message").textContent,
        "This Nextcloud username already exists."
    );

    assert.equal(getElement("status-message").className, "error");
    assert.equal(getElement("submit-button").disabled, false);
});

// Test network connection failure
test("Network failure displays connection error", async () => {
    const { getElement, submit } = setupCreateUser(async () => {
        throw new Error("Network failure");
    });

    await submit();

    assert.equal(
        getElement("status-message").textContent,
        "Could not connect to the server."
    );

    assert.equal(getElement("status-message").className, "error");
    assert.equal(getElement("submit-button").disabled, false);
});

// Test submit button while request is processing
test("Submit button is disabled during account creation", async () => {
    let resolveRequest;

    const { getElement, submit } = setupCreateUser(() => {
        return new Promise(resolve => {
            resolveRequest = resolve;
        });
    });

    // Begin submitting the form
    const pendingRequest = submit();

    assert.equal(getElement("submit-button").disabled, true);

    assert.equal(
        getElement("status-message").textContent,
        "Creating user account..."
    );

    // Complete the backend request
    resolveRequest({
        ok: true,
        json: async () => ({
            message: "User account created successfully."
        })
    });

    await pendingRequest;

    assert.equal(getElement("submit-button").disabled, false);
});

// Test form reset after successful account creation
test("Successful account creation clears the form", async () => {
    const { getElement, submit } = setupCreateUser(async () => ({
        ok: true,
        json: async () => ({
            message: "User account created successfully."
        })
    }));

    await submit();

    assert.equal(getElement("username").value, "");
    assert.equal(getElement("password").value, "");
    assert.equal(getElement("confirm-password").value, "");
});

// Test clearing previous status messages
test("Editing the form clears previous error messages", async () => {
    const { getElement, submit } = setupCreateUser(async () => ({
        ok: false,
        json: async () => ({
            error: "This Nextcloud username already exists."
        })
    }));

    await submit();

    assert.equal(getElement("status-message").className, "error");

    // Simulate editing the username
    getElement("username").value = "newuser";
    getElement("create-user-form").input();

    assert.equal(getElement("status-message").textContent, "");
    assert.equal(getElement("status-message").className, "");
});