//tests the setup wizard
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const { validateAccount } = require("../webpage/setupWizard/validation");

//unit tests

//test 1
test("Valid credentials create administrator account and redirect to dashboard", async () => {
    const elements = {};
    let requestUrl;
    let requestOptions;

    function getElement(id) {
        if (!elements[id]) {
            elements[id] = {
                value: "",
                textContent: "",
                hidden: false,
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
            getElementById: getElement,

            //simulate retrieving password visibility button
            querySelectorAll() {
                return [];
            }
        },
        window: {
            location: {
                protocol: "http:",
                hostname: "localhost"
            }
        },

        fetch: async (url, options) => {
            requestUrl = url;
            requestOptions = options;

            return {
                ok: true,
                json: async () => ({
                    message: "Administrator account created successfully."
                })
            };
        },

        validateAccount
    };

    const scriptPath = path.join(
        __dirname,
        "../webpage/setupWizard/script.js"
    );

    const script = fs.readFileSync(scriptPath, "utf8");

    vm.runInNewContext(script, context);

    getElement("username").value = "testadmin";
    getElement("password").value = "Testpassword123!";
    getElement("confirm-password").value = "Testpassword123!";

    await getElement("account-form").submit({
        preventDefault() { }
    });

    //verify the API request
    assert.equal(requestUrl, "/api/setup");
    assert.equal(requestOptions.method, "POST");
    assert.equal(requestOptions.headers["Content-Type"], "application/json");

    //verify the credentials sent to the backend
    const requestBody = JSON.parse(requestOptions.body);

    assert.equal(requestBody.username, "testadmin");
    assert.equal(requestBody.password, "Testpassword123!");

    //verify successful account creation
    assert.equal(
        getElement("install-status").textContent,
        "Administrator account created successfully."
    );

    assert.equal(context.window.location.href, "/dashboard");
    assert.equal(getElement("error-message").textContent, "");
});

//test 2, test invalid creds
test("Invalid credentials prevent administrator account creation", async () => {
    const elements = {};
    let fetchCalled = false;

    function getElement(id) {
        if (!elements[id]) {
            elements[id] = {
                value: "",
                textContent: "",
                hidden: false,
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
            getElementById: getElement,

            querySelectorAll() {
                return [];
            }
        },
        window: {
            location: {
                protocol: "http:",
                hostname: "localhost"
            }
        },
        fetch: async () => {
            fetchCalled = true;
            throw new Error("Fetch should not be called with invalid credentials");
        },

        validateAccount
    };

    const scriptPath = path.join(
        __dirname,
        "../webpage/setupWizard/script.js"
    );

    const script = fs.readFileSync(scriptPath, "utf8");

    vm.runInNewContext(script, context);

    //create invalid creds
    getElement("username").value = "testadmin";
    getElement("password").value = "password123";
    getElement("confirm-password").value = "password123";

    //submit the form
    await getElement("account-form").submit({
        preventDefault() { }
    });

    //verify the backend was not contacted
    assert.equal(fetchCalled, false);

    //verify the submit button remains enabled
    assert.equal(getElement("install-button").disabled, false);

    //verify the user was not redirected
    assert.equal(context.window.location.href, undefined);

    //verify an error message appears
    assert.match(
        getElement("error-message").textContent,
        /Password requires an uppercase letter, lowercase letter, special character, and must be at least 8 characters long./
    )

});