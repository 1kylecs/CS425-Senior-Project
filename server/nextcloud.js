const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

//helper function to execute restricted docker command without a pw
function execDocker(args, options = {}){
    return execFileAsync(
        "/usr/bin/docker",
        args,
        options
    );
}

const developmentMode = process.env.NEXTCLOUD_MODE === "mock";

//create custom error code and description to identify specific setup failiures
function createNextcloudError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
}

//check whether nextcloud is running
async function checkNextcloud() {

    //simulate nextcloud during development
    if (developmentMode) {
        console.log("[MOCK] Checking Nextcloud stauts...");
        return true;
    }

    //check the real nextcloud docker container
    try {
        const { stdout } = await execDocker([
            "exec",
            "-u",
            "www-data",
            "nextcloud",
            "php",
            "occ",
            "status",
            "--output=json"
        ], { timeout: 10000 });

        const status = JSON.parse(stdout);

        return status.installed === true;
    } catch (error) {
        console.error("Nextcloud status check failed:", error.message);
        return false;
    }
}

//check whehter the requested username already exists in nextcloud
async function nextcloudUserExists(username) {
    try {
        //retrieve existing nextcloud accounts
        const { stdout } = await execDocker([
            "exec",
            "-u", "www-data",
            "nextcloud",
            "php", "occ",
            "user:list",
            "--output=json"
        ], { timeout: 10000 });

        //convert the returned JSON into an object
        const users = JSON.parse(stdout);

        //compare the requested username against existsing usernames
        return Object.keys(users).some(
            existingUsername =>
                existingUsername.toLowerCase() === username.toLowerCase()
        );
    } catch (error) {
        console.error("[Nextcloud] Account check failed:", error.code || error.name);

        throw createNextcloudError(
            "ERR_019",
            "Could not verify existing Nextcloud accounts."
        );
    }
}

//remove newly created account if setup fails
async function rollbackNextcloudAccount(username) {
    if (developmentMode) {
        return;
    }

    console.log("[Nextcloud] Rolling back account creation...");

    try {
        await execDocker([
            "exec",
            "-u", "www-data",
            "nextcloud",
            "php", "occ",
            "user:delete",
            "--",
            username
        ], { timeout: 60000 });

        console.log("[Nextcloud] Account rollback successful.");
    } catch (error) {
        console.error("[Nextcloud] Account rollback failed.", error.code || error.name);

        throw createNextcloudError(
            "ERR_021",
            "Could not undo account creation."
        );
    }
}

async function createNextcloudAdministrator(username, password) {

    //simulate account creation during development
    if (developmentMode) {
        console.log(`[MOCK] Creating Nextcloud admin: ${username}`);
        return true;
    }

    //validate the username before passing it to Nextcloud
    if (!/^[a-zA-Z0-9_.-]+$/.test(username)) { //validate that it contains only allowed characters with regex
        throw createNextcloudError(
            "ERR_006",
            "Invalid Nextcloud username."
        );
    }

    //check whether the requested nextcloud account already exists
    if (await nextcloudUserExists(username)) {
        throw createNextcloudError(
            "ERR_018",
            "This Nextcloud username already exists."
        );
    }

    //log the nextcloud account creation
    console.log("[Nextcloud] Creating account...");

    //create the customer account in the existing Nextcloud container
    await new Promise((resolve, reject) => {
        const child = spawn("/usr/bin/docker", [
            "exec",
            "-i",
            "-u", "www-data",
            "nextcloud",
            "sh", "-c",
            'IFS= read -r OC_PASS; export OC_PASS; exec php occ user:add --password-from-env "$1"',
            "sh",
            username
        ], {
            stdio: ["pipe", "pipe", "pipe"],
            timeout: 60000 //add 60 second timeout
        });

        //prevent output pipes from filling up
        child.stdout.resume();

        //capture nextcloud error output for specific failiures
        let errorOutput = "";

        //capture standard output
        child.stdout.on("data", (data) => {
            errorOutput += data.toString();
        });

        //capture standard error output
        child.stderr.on("data", (data) => {
            errorOutput += data.toString();
        });

        //handle errors when starting or running docker
        child.on("error", (error) => {
            console.error("[Nextcloud] Docker process error:", error.code || error.name);

            reject(createNextcloudError(
                "ERR_003",
                "Could not start the Nextcloud user creation process."
            ));
        });

        //handle errors when sending password to docker, prevents unhandled input stream error from crashing the backend
        child.stdin.on("error", (error) => {
            console.error("[Nextcloud] Password input stream error:", error.code || error.name);

            reject(createNextcloudError(
                "ERR_004",
                "Could not send credentials to Nextcloud."
            ));
        });

        child.on("close", (code, signal) => {
            //check to see if process was terminated by timeout (SIGTERM)
            if (signal === "SIGTERM") {
                console.error("[Nextcloud] User creation process terminated.");

                reject(createNextcloudError(
                    "ERR_007",
                    "Nextcloud user creation timed out or was terminated."
                ));
            } else if (code === 0) {
                //successful account creation
                resolve();
            } else if (errorOutput.toLowerCase().includes("compromised")) {
                //handle passwords rejected by nextcloud policy
                reject(createNextcloudError(
                    "ERR_020",
                    "This password has been flagged as a compromised password, enter a new password."
                ));
            }
            else {
                //log the exit code for backend troublshooting
                console.error("[Nextcloud] User creation failed. Exit code:", code);

                reject(createNextcloudError(
                    "ERR_005",
                    "Nextcloud could not create the user account."
                ));
            }
        });

        //send the password through standard input
        child.stdin.end(password + "\n");
    });

    //confirm that nextcloud user creation command completed
    console.log("[Nextcloud] User account created successfully");

    //log the beginnning of admin privelege assignment
    console.log("[Nextcloud] Assigning administrator privileges to account...");

    //give the customer administrator privileges (60 second timeout grace period)
    try {
        await execDocker([
            "exec",
            "-u", "www-data",
            "nextcloud",
            "php", "occ",
            "group:adduser",
            "admin",
            username
        ], { timeout: 60000 });
    } catch (error) {
        //log the error info
        console.error("[Nextcloud] Administrator privileges assignment failed:", error.code || error.name);

        //remove newly created account if privilege assingment fails
        await rollbackNextcloudAccount(username);

        //check if node terminated the process using SIGTERM
        if (error.killed && error.signal === "SIGTERM") {
            throw createNextcloudError(
                "ERR_009",
                "Administrator pivilege assignmnet timed out or was terminated."
            );
        }

        //handle other failures
        throw createNextcloudError(
            "ERR_008",
            "Could not assign administrator pivileges."
        );
    }

    //confirm account creation was successful, diplay username
    console.log(`Nextcloud administrator created: ${username}`);

    return true;
}

// Create a regular Nextcloud user account
async function createNextcloudUser(username, password) {

    // Check that a username and password were provided
    if(typeof username !== "string" ||
       typeof password !== "string" ||
       !username || !password) {
        throw createNextcloudError(
            "ERR_006",
            "Username and password are required."
        );
    }

    // Check that the username contains only allowed characters
    if (/[^a-zA-Z0-9_.-]/.test(username)) {
        throw createNextcloudError(
            "ERR_006",
            "Invalid Nextcloud username."
        );
    }

    // Prevent invalid characters in the password
    if (/[\r\n\0]/.test(password)) {
        throw createNextcloudError(
            "ERR_006",
            "Password contains invalid characters."
        );
    }

    // Simulate user account creation during development
    if (developmentMode) {
        console.log(`[MOCK] Creating Nextcloud user: ${username}`);
        return true;
    }

    // Check whether the requested username already exists
    if (await nextcloudUserExists(username)) {
        throw createNextcloudError(
            "ERR_018",
            "This Nextcloud username already exists."
        );
    }

    // Create the regular Nextcloud user account
    console.log("[Nextcloud] Creating user account...");

    await new Promise((resolve, reject) => {
        const child = spawn("/usr/bin/docker", [
            "exec", "-i", "-u", "www-data", "nextcloud", "sh", "-c",
            'IFS= read -r OC_PASS; export OC_PASS; exec php occ user:add --password-from-env -- "$1"',
            "sh", username
        ], { stdio: ["pipe", "pipe", "pipe"], timeout: 60000 });

        child.stdout.resume();

        let errorOutput = "";

        child.stdout.on("data", (data) => {
            errorOutput += data.toString();
        });

        child.stderr.on("data", (data) => {
            errorOutput += data.toString();
        });

        // Handle Docker process errors
        child.on("error", (error) => {
            console.error("[Nextcloud] Docker process error:", error.code || error.name);

            reject(createNextcloudError(
                "ERR_003",
                "Could not start the Nextcloud user creation process."
            ));
        });

        // Handle password input errors
        child.stdin.on("error", (error) => {
            console.error("[Nextcloud] Password input stream error:", error.code || error.name);

            reject(createNextcloudError(
                "ERR_004",
                "Could not send credentials to Nextcloud."
            ));
        });

        // Handle the completion of the user creation process
        child.on("close", (code, signal) => {
            if (signal === "SIGTERM") {
                console.error("[Nextcloud] User creation process terminated.");

                reject(createNextcloudError(
                    "ERR_007",
                    "Nextcloud user creation timed out or was terminated."
                ));
            } else if (code === 0) {
                resolve();
            } else if (errorOutput.toLowerCase().includes("compromised")) {
                reject(createNextcloudError(
                    "ERR_020",
                    "This password has been flagged as a compromised password, enter a new password."
                ));
            } else {
                console.error("[Nextcloud] User creation failed. Exit code:", code);

                reject(createNextcloudError(
                    "ERR_005",
                    "Nextcloud could not create the user account."
                ));
            }
        });

        // Send the password to Nextcloud through standard input
        child.stdin.end(password + "\n");
    });

    // Confirm successful user account creation
    console.log(`Nextcloud user created: ${username}`);

    return true;
}

module.exports = {
    checkNextcloud,
    createNextcloudAdministrator,
    createNextcloudUser,
    rollbackNextcloudAccount
};