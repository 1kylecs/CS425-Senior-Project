//this unit test verifies: 
//createAdministrator() succesfully creates an admin account,
//administratorExists() confirms the account file was created,
//verifyAministrator() verifies correct admin credentials

const test = require("node:test"); //defines unit test
const assert = require("node:assert/strict"); //check result
const fs = require("node:fs/promises");
const os = require("node:os"); //find computers temporary directory
const path = require("node:path");

async function setupTestEnviornment() {
    //make temp folder for test
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "account-test-"));

    //find the original account.js file
    const sourceFile = path.join(__dirname, "../server/accounts.js");

    //copy original into temp for isolated test
    const testFile = path.join(tempDir, "account.js");
    await fs.copyFile(sourceFile, testFile);

    //load copy
    const accounts = require(testFile);

    return { accounts, tempDir };
}

//unit tests

//test account creation and account existence after creation
test("Creates an administrator account successfully", async() => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try{
        const result = await accounts.createAdministrator(
            "testadmin",
            "Testpassword123!"
        );

        assert.equal(result, "Administrator account created");

        //check to make sure the account exists
        const exists = await accounts.administratorExists();

        assert.equal(exists, true);
    } finally{
        await fs.rm(tempDir, { recursive: true, force: true }); //delete all files in the test dir
    }
});

//test admin credentials
test("Verify admin credentials", async() => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try{
        //create test admin
        await accounts.createAdministrator(
            "testadmin",
            "Testpassword123!"
        );

        //verify creds
        const valid = await accounts.verifyAdministrator(
            "testadmin",
            "Testpassword123!"
        );

        assert.equal(valid, true);

        //verify incorrect creds gets rejected
        const invalid = await accounts.verifyAdministrator(
            "testadmin",
            "Badpassword123!"
        );

        assert.equal(invalid, false);
    } finally{
        await fs.rm(tempDir, { recursive: true, force: true }); //delete test files
    }
});

// Test regular user account creation
test("Creates a regular user account successfully", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        const result = await accounts.createUser(
            "testuser",
            "Testpassword123!"
        );

        assert.equal(result, "User account created");
        assert.equal(await accounts.userExists("testuser"), true);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test valid regular user credentials
test("Verifies correct regular user credentials", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createUser("testuser", "Testpassword123!");

        const valid = await accounts.verifyUser(
            "testuser",
            "Testpassword123!"
        );

        assert.equal(valid, true);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test incorrect regular user password
test("Rejects incorrect regular user passwords", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createUser("testuser", "Testpassword123!");

        const valid = await accounts.verifyUser(
            "testuser",
            "Badpassword123!"
        );

        assert.equal(valid, false);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test nonexistent regular user
test("Rejects credentials for nonexistent regular users", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        const valid = await accounts.verifyUser(
            "nonexistentuser",
            "Testpassword123!"
        );

        assert.equal(valid, false);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test nonexistent user account storage
test("Returns false when no regular users exist", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        assert.equal(await accounts.userExists("testuser"), false);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test duplicate usernames
test("Rejects duplicate regular user accounts", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createUser("testuser", "Testpassword123!");

        await assert.rejects(
            accounts.createUser("testuser", "Anotherpassword123!"),
            { code: "ERR_018" }
        );

        // Verify the original password still works
        assert.equal(
            await accounts.verifyUser("testuser", "Testpassword123!"),
            true
        );

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test duplicate usernames with different capitalization
test("Rejects case-insensitive duplicate usernames", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createUser("testuser", "Testpassword123!");

        await assert.rejects(
            accounts.createUser("TestUser", "Anotherpassword123!"),
            { code: "ERR_018" }
        );

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test administrator username detection
test("Detects the existing administrator username", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createAdministrator(
            "testadmin",
            "Testpassword123!"
        );

        assert.equal(
            await accounts.administratorUsernameExists("testadmin"),
            true
        );

        assert.equal(
            await accounts.administratorUsernameExists("TestAdmin"),
            true
        );

        assert.equal(
            await accounts.administratorUsernameExists("testuser"),
            false
        );

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test administrator username conflicts
test("Prevents regular users from using the administrator username", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createAdministrator(
            "testadmin",
            "Testpassword123!"
        );

        await assert.rejects(
            accounts.createUser("TestAdmin", "Anotherpassword123!"),
            { code: "ERR_018" }
        );

        assert.equal(await accounts.userExists("testadmin"), false);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test multiple regular user accounts
test("Stores multiple regular user accounts", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createUser("userone", "PasswordOne123!");
        await accounts.createUser("usertwo", "PasswordTwo123!");

        assert.equal(
            await accounts.verifyUser("userone", "PasswordOne123!"),
            true
        );

        assert.equal(
            await accounts.verifyUser("usertwo", "PasswordTwo123!"),
            true
        );

        assert.equal(
            await accounts.verifyUser("userone", "PasswordTwo123!"),
            false
        );

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test secure password storage
test("Stores password hashes instead of plaintext passwords", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        const password = "Testpassword123!";

        await accounts.createUser("testuser", password);

        const data = await fs.readFile(
            path.join(tempDir, "user-accounts.json"),
            "utf8"
        );

        const users = JSON.parse(data);

        assert.equal(users.length, 1);
        assert.equal(users[0].username, "testuser");
        assert.equal(users[0].salt.length, 32);
        assert.equal(users[0].passwordHash.length, 128);
        assert.equal(users[0].password, undefined);
        assert.equal(data.includes(password), false);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test unique password salts
test("Generates unique salts for regular user accounts", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createUser("userone", "Testpassword123!");
        await accounts.createUser("usertwo", "Testpassword123!");

        const data = await fs.readFile(
            path.join(tempDir, "user-accounts.json"),
            "utf8"
        );

        const users = JSON.parse(data);

        assert.notEqual(users[0].salt, users[1].salt);
        assert.notEqual(
            users[0].passwordHash,
            users[1].passwordHash
        );

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test simultaneous account creation
test("Preserves accounts during simultaneous user creation", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await Promise.all([
            accounts.createUser("userone", "PasswordOne123!"),
            accounts.createUser("usertwo", "PasswordTwo123!"),
            accounts.createUser("userthree", "PasswordThree123!")
        ]);

        assert.equal(await accounts.userExists("userone"), true);
        assert.equal(await accounts.userExists("usertwo"), true);
        assert.equal(await accounts.userExists("userthree"), true);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test simultaneous duplicate account creation
test("Prevents simultaneous creation of duplicate accounts", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        const results = await Promise.allSettled([
            accounts.createUser("testuser", "Testpassword123!"),
            accounts.createUser("TestUser", "Anotherpassword123!")
        ]);

        const successful = results.filter(
            result => result.status === "fulfilled"
        );

        const rejected = results.filter(
            result => result.status === "rejected"
        );

        assert.equal(successful.length, 1);
        assert.equal(rejected.length, 1);
        assert.equal(rejected[0].reason.code, "ERR_018");

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});

// Test account creation after a failed request
test("Allows account creation after a duplicate request fails", async () => {
    const { accounts, tempDir } = await setupTestEnviornment();

    try {
        await accounts.createUser("userone", "PasswordOne123!");

        await assert.rejects(
            accounts.createUser("userone", "PasswordOne123!"),
            { code: "ERR_018" }
        );

        await accounts.createUser("usertwo", "PasswordTwo123!");

        assert.equal(await accounts.userExists("userone"), true);
        assert.equal(await accounts.userExists("usertwo"), true);

    } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
});