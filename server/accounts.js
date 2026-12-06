const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

// Use a custom account file for testing if one is provided
const accountFile = process.env.ADMIN_ACCOUNT_FILE ||
    path.join(__dirname, "admin-account.json");

// File used to store regular user accounts
const usersFile = process.env.USERS_ACCOUNT_FILE ||
    path.join(__dirname, "user-accounts.json");

// Prevent simultaneous modifications to regular user storage
let userCreationQueue = Promise.resolve();

async function createAdministrator(username, password) {
    //check whether or not an admin account already exists
    try {
        await fs.access(accountFile);
        throw new Error("An admin account already exists.");
    } catch (error) {
        if (error.code !== "ENOENT") { //error no entry error
            throw error;
        }
    }

    //generate random salt for pw
    const salt = crypto.randomBytes(16).toString("hex");

    //hash the password
    const passwordHash = await new Promise((resolve, reject) => {
        crypto.scrypt(password, salt, 64, (error, derivedKey) => {
            if (error) {
                reject(error);
                return;
            }

            resolve(derivedKey.toString("hex"));
        });
    });


    //store account info using password hash
    const account = {
        username: username,
        salt: salt,
        passwordHash: passwordHash
    };

    //track whether the setup attempt created the account file
    //"wx" prevents overwriting an existing account file
    const file = await fs.open(accountFile, "wx", 0o600);

    try {
        //write the admin account info
        await file.writeFile(JSON.stringify(account, null, 2));

        //close the file after successfully writing
        await file.close();
    } catch (error) {
        //close the file before attempting cleanup
        await file.close().catch(() => { });

        //remove the incomplete account file created
        try{
            await fs.unlink(accountFile);
        } catch(cleanupError){
            //notify the backend that cleanup failed
            console.error("Local account cleanup failed:", cleanupError.code || cleanupError.name);

            const rollbackError = new Error(
                "Could not undo account creation."
            );

            rollbackError.code = "ERR_021";
            throw rollbackError;
        }

        //return the original error to the backend
        throw error;
    }

    return "Administrator account created";

}

async function verifyAdministrator(username, password) {
    //read the admin account file
    const data = await fs.readFile(accountFile, "utf8");

    //convert the JSON string to a js object
    const account = JSON.parse(data);

    //hash the provided pw using the stored salt
    const passwordHash = await new Promise((resolve, reject) => {
        crypto.scrypt(password, account.salt, 64, (error, derivedKey) => {
            if (error) {
                reject(error);
                return;
            }

            resolve(derivedKey);
        });
    });

    const storedHash = Buffer.from(account.passwordHash, "hex"); //convert store pw hash to a buffer

    //compare the username and pw hash
    const usernameMatches = username === account.username;

    const passwordMatches = storedHash.length === passwordHash.length &&
        crypto.timingSafeEqual(storedHash, passwordHash);

    return usernameMatches && passwordMatches;

}

//check if an admin exists
async function administratorExists() {
    try {
        await fs.access(accountFile);
        return true;
    } catch (error) {
        if (error.code === "ENOENT") {
            return false;
        }

        throw error;
    }
}

// Check whether a username belongs to the administrator
async function administratorUsernameExists(username) {
    try {
        const data = await fs.readFile(accountFile, "utf8");
        const account = JSON.parse(data);

        return account.username.toLowerCase() === username.toLowerCase();

    } catch (error) {
        if (error.code === "ENOENT") {
            return false;
        }

        throw error;
    }
}

// Read existing regular user accounts
async function readUsers() {
    try {
        const data = await fs.readFile(usersFile, "utf8");

        return JSON.parse(data);
    } catch (error) {
        // Return an empty array if no users have been created
        if (error.code === "ENOENT") {
            return [];
        }

        throw error;
    }
}

// Check whether a regular user account already exists
async function userExists(username) {
    const users = await readUsers();

    return users.some(user =>
        user.username.toLowerCase() === username.toLowerCase()
    );
}

// Create a local regular user account
async function createUser(username, password) {
    const operation = userCreationQueue.then(async () => {
        // Prevent duplicate usernames
        if (await administratorUsernameExists(username) ||
            await userExists(username)) {

            const error = new Error("This username already exists.");
            error.code = "ERR_018";

            throw error;
        }

        // Generate a random salt for the password
        const salt = crypto.randomBytes(16).toString("hex");

        // Hash the password
        const passwordHash = await new Promise((resolve, reject) => {
            crypto.scrypt(password, salt, 64, (error, derivedKey) => {
                if (error) {
                    reject(error);
                    return;
                }

                resolve(derivedKey.toString("hex"));
            });
        });

        // Store account information
        const account = {
            username: username,
            salt: salt,
            passwordHash: passwordHash
        };

        // Retrieve existing regular user accounts
        const users = await readUsers();

        // Add the new account
        users.push(account);

        // Write to a temporary file before replacing the account file
        const tempFile = usersFile + "." +
            crypto.randomBytes(8).toString("hex") + ".tmp";

        try {
            await fs.writeFile(
                tempFile,
                JSON.stringify(users, null, 2),
                { flag: "wx", mode: 0o600 }
            );

            await fs.rename(tempFile, usersFile);

        } finally {
            // Clean up any remaining temporary file
            await fs.rm(tempFile, { force: true }).catch(error => {
                console.error(
                    "[Accounts] Temporary file cleanup failed:",
                    error.code || error.name
                );
            });
        }

        return "User account created";
    });

    // Allow future registrations even if an account creation fails
    userCreationQueue = operation.catch(() => {});

    return operation;
}

// Verify regular user account credentials
async function verifyUser(username, password) {
    // Retrieve existing regular user accounts
    const users = await readUsers();

    // Find the account matching the provided username
    const account = users.find(user =>
        user.username === username
    );

    // Reject the login if the account does not exist
    if (!account) {
        return false;
    }

    // Hash the provided password using the stored salt
    const passwordHash = await new Promise((resolve, reject) => {
        crypto.scrypt(password, account.salt, 64, (error, derivedKey) => {
            if (error) {
                reject(error);
                return;
            }

            resolve(derivedKey);
        });
    });

    // Convert the stored password hash to a buffer
    const storedHash = Buffer.from(account.passwordHash, "hex");

    // Compare the provided password hash with the stored hash
    const passwordMatches = storedHash.length === passwordHash.length &&
        crypto.timingSafeEqual(storedHash, passwordHash);

    return passwordMatches;
}

module.exports = {
    createAdministrator,
    verifyAdministrator,
    administratorExists,
    administratorUsernameExists,
    userExists,
    createUser,
    verifyUser
};