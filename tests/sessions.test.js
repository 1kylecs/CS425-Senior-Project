const test = require("node:test");
const assert = require("node:assert/strict");

const {
    createSession,
    getSession,
    deleteSession
} = require("../server/sessions");

//unit test
test("Creates, verifies, and deletes an admin session", () => {
    //create session for test admin
    const token = createSession("testadmin", "admin");

    //check to make sure a token was created
    assert.equal(typeof token, "string");

    //check to make sure the session exists
    const session = getSession(token);
    assert.equal(session.username, "testadmin");
    assert.equal(session.role, "admin");

    //delete the session (logout button)
    deleteSession(token);

    //check to verify the session closed
    assert.equal(getSession(token), null);
});

// Test regular user session creation
test("Creates, verifies, and deletes a regular user session", () => {
    const token = createSession("testuser", "user");

    try {
        assert.equal(typeof token, "string");

        const session = getSession(token);

        assert.equal(session.username, "testuser");
        assert.equal(session.role, "user");
    } finally {
        deleteSession(token);
    }

    assert.equal(getSession(token), null);
});

// Test session creation with an invalid role
test("Rejects session creation with an invalid role", () => {
    assert.throws(() => {
        createSession("testuser", "invalid");
    }, {
        message: "Invalid account role."
    });
});

// Test session creation without a role
test("Rejects session creation without an account role", () => {
    assert.throws(() => {
        createSession("testuser");
    }, {
        message: "Invalid account role."
    });
});