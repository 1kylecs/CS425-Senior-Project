const http = require("node:http");

const fs = require("node:fs");
const path = require("node:path");
const webpageFolder = path.join(__dirname, "../webpage");
const fsPromise = require("node:fs/promises");

const { getSessionToken } = require("./cookies");

const { validateAccount } = require("../webpage/setupWizard/validation");

const {
    createAdministrator,
    verifyAdministrator,
    administratorExists,
    administratorUsernameExists,
    userExists,
    createUser,
    verifyUser
} = require("./accounts");

const {
    createSession,
    getSession,
    deleteSession
} = require("./sessions");

const {
    createNextcloudAdministrator,
    createNextcloudUser,
    checkNextcloud,
    rollbackNextcloudAccount
} = require("./nextcloud");

const {
    getServerStatus,
    startServer,
    stopServer,
    restartServer,
    getTailscaleStatus,
    startTailscaleAuthentication,
    getTailscaleAuthentication,
    configureTailscaleServe,
    getStorageStatus,
    getServerDiagnostics,
    isLocalConnection
} = require("./services");


//track whether an admin setup reqauest is running to prevent multiple requests causing interference
let setupInProgress = false;

// Track usernames currently being registered
const pendingUsernames = new Set();

//track whether a server operation is currently running
let serverOperationInProgress = false;

//prevent simultaneous Tailscale setup requests
let tailscaleSetupInProgress = false;

const server = http.createServer(async (req, res) => {

    //check to see if frontend requested admin setup
    if (req.method === "POST" && req.url === "/api/setup") {

        let body = "";

        //recieve info sent by frontend
        req.on("data", chunk => {
            body += chunk;
        });

        //when info is recieved
        req.on("end", () => {
            try {
                const { username, password } = JSON.parse(body) ?? {}; //if someone submits null as their request, return ERR_014 rather than a server error

                //check for provided credentials
                if (typeof username !== "string" || typeof password !== "string") {
                    res.writeHead(400, {
                        "Content-Type": "application/json"
                    });

                    res.end(JSON.stringify({
                        code: "ERR_014",
                        error: "A username and password are required."
                    }));
                    return;
                }

                //validate the username contains only allowed characters
                if (!/^[a-zA-Z0-9_.-]+$/.test(username.trim())) {
                    res.writeHead(400, {
                        "Content-Type": "application/json"
                    });

                    //return a specific error code for invalid usernames
                    res.end(JSON.stringify({
                        code: "ERR_006",
                        error: "Invalid username. Make sure to use only letters, numbers, underscores (_), periods (.), and hyphens (-)."
                    }));

                    return;
                }

                //validate username and password requirements
                const validationError = validateAccount(username, password, password);

                if (validationError) {
                    res.writeHead(400, {
                        "Content-Type": "application/json"
                    });

                    res.end(JSON.stringify({
                        code: "ERR_011",
                        error: validationError
                    }));
                    return;
                }

                //prevent multiple setup requests
                if (setupInProgress) {
                    res.writeHead(409, {
                        "Content-Type": "application/json"
                    });

                    res.end(JSON.stringify({
                        code: "ERR_017",
                        error: "Administrator setup is already in progress."
                    }));

                    return;
                }

                //lock the setup process until account creation is done
                setupInProgress = true;

                //check whether or not and admin account already exists
                administratorExists()
                    .then((exists) => {
                        //prevent another admin from being created if the server has already been configured
                        if (exists) {
                            console.error("[Setup] Administrator account already exists.");

                            const error = new Error(
                                "An admin account already exists."
                            );

                            error.code = "ERR_002";
                            throw error;
                        }

                        //confirm the server has not been configured
                        console.log("[Setup] No existing local administrator account exists.");

                        //check whether nextloud is availible
                        return checkNextcloud();
                    })
                    .then((availible) => {
                        //prevent account creation if nextcloud isnt reachable
                        if (!availible) {
                            console.error("[Setup] Nextcloud is unavailible.");

                            const error = new Error(
                                "Nextcloud is unavailible, try again later."
                            );

                            error.code = "ERR_012";
                            throw error;
                        }

                        //confirm that nextcloud is availible
                        console.log("[Setup] Nextcloud is availible.");

                        //create the nextcloud admin account
                        return createNextcloudAdministrator(username.trim(), password);
                    })
                    .then(async () => {
                        //create the dashboard admin after nextcloud succeeds
                        console.log("[Setup] Creating local administrator account...");

                        try {
                            const message = await createAdministrator(username.trim(), password);

                            //confirm that local admin account was created
                            console.log("[Setup] Local administrator account created successfully.");

                            return message;
                        } catch (error) {
                            if (error.code === "EEXIST" ||
                                error.message === "An admin account already exists."
                            ) {
                                throw error;
                            }

                            //log the original error code
                            console.error("[Setup] Local administrator creation failed:", error.code || error.name);

                            if (error.code === "ERR_021") {
                                throw error;
                            }

                            //remove nextcloud account if local account creation fails
                            await rollbackNextcloudAccount(username.trim());

                            //assign error code and desc
                            const storageError = new Error(
                                "Could not save the local administrator account."
                            );

                            storageError.code = "ERR_010";

                            throw storageError;
                        }
                    })
                    .then((message) => {
                        //automaticaly log in hte new admin
                        const token = createSession(username.trim(), "admin");

                        res.writeHead(200, {
                            "Content-Type": "application/json",
                            "Set-Cookie": `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`
                        });

                        res.end(JSON.stringify({
                            message: message
                        }));
                    })
                    .catch((error) => {
                        //log the error code/type to identify why account creation failed
                        console.error("Administrator account creation failed:",
                            error.code || error.name);

                        //check to see if an admin account already exists
                        const accountExists =
                            error.code === "ERR_002" ||
                            error.message === "An admin account already exists." ||
                            error.code === "EEXIST";

                        //define default values for unexpected backend errors
                        let statusCode = 500;
                        let errorCode = "ERR_013";
                        let errorMessage = "An unexpected server error occurred.";

                        //handle an existing administrator account
                        if (accountExists) {
                            statusCode = 409;
                            errorCode = "ERR_002";
                            errorMessage = "An administrator account already exists.";
                        }

                        //handle the custom Nextcloud error codes
                        else if ([
                            "ERR_003",
                            "ERR_004",
                            "ERR_005",
                            "ERR_006",
                            "ERR_007",
                            "ERR_008",
                            "ERR_009",
                            "ERR_010",
                            "ERR_012",
                            "ERR_018",
                            "ERR_019",
                            "ERR_020",
                            "ERR_021"
                        ].includes(error.code)) {

                            //use the error code and safe message defined in nextcloud.js
                            errorCode = error.code;
                            errorMessage = error.message;

                            //invalid username is a client error rather than a server error
                            if (errorCode === "ERR_006") {
                                statusCode = 400; //http bad request
                            }

                            //return service unavailible if nextcloud is not reachable
                            else if (errorCode === "ERR_012") {
                                statusCode = 503; //http 503 -> service unavailible
                            }

                            else if (errorCode === "ERR_018") {
                                statusCode = 409; //http 409, account conflict
                            }

                            else if (errorCode === "ERR_020") {
                                statusCode = 400; //bad request if nextcloud rejects password
                            }
                        }

                        //send the appropriate HTTP status code to the frontend
                        res.writeHead(statusCode, {
                            "Content-Type": "application/json"
                        });

                        //send the specific error code and description to the frontend
                        res.end(JSON.stringify({
                            code: errorCode,
                            error: errorMessage
                        }));
                    }).finally(() => {
                        //release the setup lock (success doesnt matter)
                        setupInProgress = false;
                    });
            } catch (error) {

                //log the error
                console.error("Administrator setup error:", error.code || error.name);

                //determine if the request constains malformed JSON
                const invalidRequest = error instanceof SyntaxError;

                //return 400 for malformed, 500 for unexpected errors
                res.writeHead(invalidRequest ? 400 : 500, {
                    "Content-Type": "application/json"
                });

                //return the appropriate error code and desc
                res.end(JSON.stringify({
                    code: invalidRequest ? "ERR_015" : "ERR_013",
                    error: invalidRequest ?
                        "Invalid administrator setup request." :
                        "An unexpected server error occured."
                }));
            }
        });

        return;
    }

    // Handle administrator and regular user login
    if (req.method === "POST" && req.url === "/api/login") {

        let body = "";

        //recieve login info from frontend
        req.on("data", chunk => {
            body += chunk;
        });

        req.on("end", async () => {
            try {
                const { username, password } = JSON.parse(body);

                console.log("Login request received:", {
                    username: username,
                    passwordProvided: typeof password === "string"
                });

                //validate provided creds
                if (typeof username !== "string" || typeof password !== "string") {
                    res.writeHead(400, {
                        "Content-Type": "application/json"
                    });

                    res.end(JSON.stringify({
                        error: "A username and password are required."
                    }));

                    return;
                }

                // Determine which type of account is attempting to log in
                let role;
                let valid;

                // Verify administrator credentials
                if (await administratorUsernameExists(username.trim())) {
                    role = "admin";
                    valid = await verifyAdministrator(username.trim(), password);

                } else {
                    // Verify regular user credentials
                    role = "user";
                    valid = await verifyUser(username.trim(), password);
                }

                if (!valid) {
                    res.writeHead(401, {
                        "Content-Type": "application/json"
                    });

                    res.end(JSON.stringify({
                        error: "Invalid username or password"
                    }));

                    return;
                }

                //create session after succesful login
                const token = createSession(username.trim(), role);

                //Set-Cookie remembers the token
                res.writeHead(200, {
                    "Content-Type": "application/json",
                    "Set-Cookie": `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`
                });

                res.end(JSON.stringify({
                    message: "Login successful"
                }));

            } catch (error) {
                console.error("Account login error:", error);

                res.writeHead(500, {
                    "Content-Type": "application/json"
                });

                res.end(JSON.stringify({
                    error: "Could not process request"
                }));
            }
        });

        return;
    }

    if (req.method === "POST" && req.url === "/api/logout") {
        const token = getSessionToken(req);

        if (token) {
            deleteSession(token);
        }

        //remove the browsers session cookie
        res.writeHead(200, {
            "Content-Type": "application/json",
            "Set-Cookie": "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"
        });

        res.end(JSON.stringify({
            message: "Logged out successfully"
        }));

        return;
    }

    //check whether or not the current user is logged in
    if (req.method === "GET" && req.url === "/api/me") {
        const token = getSessionToken(req);
        const session = getSession(token);

        if (!session) {
            res.writeHead(401, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Not authenticated"
            }));

            return;
        }

        res.writeHead(200, {
            "Content-Type": "application/json"
        });

        res.end(JSON.stringify({
            username: session.username,
            role: session.role,
            canControlServer: session.role === "admin" &&
                isLocalConnection(req.socket.remoteAddress)
        }));

        return;
    }

    //get the current status of the Nextcloud container
    if (req.method === "GET" && req.url === "/api/server/status") {
        const token = getSessionToken(req);
        const session = getSession(token);

        //only allow authenticated admins
        if (!session) {
            res.writeHead(401, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Not authenticated"
            }));

            return;
        }

        try {
            const status = await getServerStatus();

            res.writeHead(200, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                status: status
            }));
        } catch (error) {
            console.error("[Server] Could not retrieve status:", error.message);

            res.writeHead(500, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Could not retrieve server status."
            }));
        }

        return;
    }

    //handle server control requests
    if (req.method === "POST" && [
        "/api/server/start",
        "/api/server/stop",
        "/api/server/restart"
    ].includes(req.url)) {

        const token = getSessionToken(req);
        const session = getSession(token);

        //check if the user is authenticated, if no session not authenticated and throw error
        if (!session) {
            res.writeHead(401, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Not authenticated"
            }));

            return;
        }

        // Only allow administrators to access this endpoint
        if (session.role !== "admin") {
            res.writeHead(403, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Administrator access is required."
            }));

            return;
        }

        //only allow server controls from the local network
        if (!isLocalConnection(req.socket.remoteAddress)) {
            res.writeHead(403, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Server controls are only available on the local network."
            }));

            return;
        }

        //reject requests without the required server control header
        if (req.headers["x-server-control"] !== "true") {
            res.writeHead(403, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Invalid server control request."
            }));

            return;
        }

        //prevent simultaneous server and Tailscale operations
        if (serverOperationInProgress || tailscaleSetupInProgress) {
            res.writeHead(409, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Another server operation is already in progress."
            }));

            return;
        }

        serverOperationInProgress = true;

        try {
            //wait to assign value, depending on the API endpoint being req
            let status;

            //execute the server operation being req
            if (req.url === "/api/server/start") {
                status = await startServer();
            }
            else if (req.url === "/api/server/stop") {
                status = await stopServer();
            }
            else if (req.url === "/api/server/restart") {
                status = await restartServer();
            }

            //return the updated server status
            res.writeHead(200, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                status: status
            }));
        } catch (error) {
            console.error("[Server] Server operation failed:", error.message);

            res.writeHead(500, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Could not perform server operation."
            }));
        } finally {
            serverOperationInProgress = false;
        }

        return;
    }

    //handle Tailscale authentication and remote access configuration
    if (
        (req.method === "POST" && req.url === "/api/tailscale/setup") ||
        (req.method === "GET" && req.url === "/api/tailscale/auth") ||
        (req.method === "POST" && req.url === "/api/tailscale/configure")
    ) {
        const token = getSessionToken(req);
        const session = getSession(token);

        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");

        if (!session) {
            res.writeHead(401);
            res.end(JSON.stringify({
                error: "Unauthorized"
            }));
            return;
        }

        // Only allow administrators to access this endpoint
        if (session.role !== "admin") {
            res.writeHead(403, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Administrator access is required."
            }));

            return;
        }

        //restrict authentication to direct local connections
        const remoteAddress = req.socket.remoteAddress || "";
        const ip = remoteAddress.replace(/^::ffff:/, "");

        if (!isLocalConnection(remoteAddress) ||
            ip === "127.0.0.1" || ip === "::1") {
            res.writeHead(403);
            res.end(JSON.stringify({
                error: "VPN setup requires a local network connection."
            }));
            return;
        }

        //retrieve authentication status
        if (req.method === "GET") {
            try {
                const status = await getTailscaleAuthentication();

                res.writeHead(200);
                res.end(JSON.stringify(status));
            } catch (error) {
                res.writeHead(500);
                res.end(JSON.stringify({
                    error: "Unable to retrieve authentication status."
                }));
            }

            return;
        }

        //protect against unauthorized cross-origin requests
        if (req.headers["x-server-control"] !== "true") {
            res.writeHead(403);
            res.end(JSON.stringify({
                error: "Invalid request."
            }));
            return;
        }

        if (tailscaleSetupInProgress || serverOperationInProgress) {
            res.writeHead(409);
            res.end(JSON.stringify({
                error: "Another operation is in progress."
            }));
            return;
        }

        tailscaleSetupInProgress = true;

        try {
            if (req.url === "/api/tailscale/configure") {
                await configureTailscaleServe();

                res.writeHead(200);
                res.end(JSON.stringify({
                    success: true
                }));
            } else {
                const result = await startTailscaleAuthentication();

                res.writeHead(200);
                res.end(JSON.stringify(result));
            }
        } catch (error) {
            res.writeHead(500);
            res.end(JSON.stringify({
                error: req.url === "/api/tailscale/configure"
                    ? "Unable to configure remote access."
                    : "Unable to initiate Tailscale authentication."
            }));
        } finally {
            tailscaleSetupInProgress = false;
        }

        return;
    }

    //retrieve tailscale connection status
    if (req.method === "GET" && req.url === "/api/tailscale/status") {
        const token = getSessionToken(req);
        const session = getSession(token);

        if (!session) {
            res.writeHead(401, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Unauthorized"
            }));

            return;
        }

        // Only allow administrators to access this endpoint
        if (session.role !== "admin") {
            res.writeHead(403, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Administrator access is required."
            }));

            return;
        }

        try {
            const status = await getTailscaleStatus();

            res.writeHead(200, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify(status));
        } catch (error) {
            console.error("Failed to retrieve Tailscale status:", error);

            res.writeHead(500, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Unable to retrieve remote access status"
            }));
        }

        return;
    }

    //get storage device info and usage
    if (req.method === "GET" && req.url === "/api/storage/status") {
        const token = getSessionToken(req);
        const session = getSession(token);

        if (!session) {
            res.writeHead(401, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Unauthorized"
            }));

            return;
        }

        // Only allow administrators to access this endpoint
        if (session.role !== "admin") {
            res.writeHead(403, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Administrator access is required."
            }));

            return;
        }

        try {
            const status = await getStorageStatus();

            res.writeHead(200, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify(status));

        } catch (error) {
            console.error("Failed to retrieve storage status:", error);

            res.writeHead(500, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Unable to retrieve storage status"
            }));
        }

        return;
    }

    //retrieve server diagnostics
    if (req.method === "GET" && req.url === "/api/server/diagnostics") {
        const token = getSessionToken(req);
        const session = getSession(token);

        if (!session) {
            res.writeHead(401, {
                "Content-Type": "application/json"
            });
            res.end(JSON.stringify({
                error: "Unauthorized"
            }));
            return;
        }

        // Only allow administrators to access this endpoint
        if (session.role !== "admin") {
            res.writeHead(403, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Administrator access is required."
            }));

            return;
        }

        try {
            const diagnostics = await getServerDiagnostics();

            res.writeHead(200, {
                "Content-Type": "application/json"
            });
            res.end(JSON.stringify(diagnostics));
        } catch (error) {
            console.error("Failed to retrieve server diagnostics:", error);

            res.writeHead(500, {
                "Content-Type": "application/json"
            });
            res.end(JSON.stringify({
                error: "Unable to retrieve server diagnostics"
            }));
        }

        return;
    }

    // Handle regular user registration
    if (req.method === "POST" && req.url === "/api/register") {

        // Require JSON content for user creation requests
        const contentType = req.headers["content-type"] || "";

        if (contentType.split(";")[0].trim().toLowerCase() !== "application/json") {
            res.writeHead(415, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                error: "Content-Type must be application/json."
            }));

            return;
        }

        const chunks = [];
        let bodySize = 0;
        const MAX_BODY_SIZE = 16 * 1024;

        // Receive account information from the frontend
        req.on("data", chunk => {
            if (res.writableEnded) {
                return;
            }

            bodySize += chunk.length;

            // Prevent excessively large requests
            if (bodySize > MAX_BODY_SIZE) {
                res.writeHead(413, {
                    "Content-Type": "application/json"
                });

                res.end(JSON.stringify({
                    error: "Request body is too large."
                }));

                return;
            }

            chunks.push(chunk);
        });

        // Handle errors while receiving the request
        req.on("error", (error) => {
            console.error("[Users] Request error:", error.code || error.name);

            if (!res.writableEnded && !res.destroyed) {
                res.writeHead(400, {
                    "Content-Type": "application/json"
                });

                res.end(JSON.stringify({
                    error: "Could not receive account information."
                }));
            }
        });

        // Process the received account information
        req.on("end", async () => {
            // Stop processing if a response has already been sent
            if (res.writableEnded) {
                return;
            }

            try {
                const body = Buffer.concat(chunks).toString("utf8");
                const { username, password } = JSON.parse(body) ?? {};

                // Only allow self-registration after administrator setup
                if (setupInProgress || !(await administratorExists())) {
                    res.writeHead(403, {
                        "Content-Type": "application/json"
                    });

                    res.end(JSON.stringify({
                        error: "Administrator setup must be completed before registration."
                    }));

                    return;
                }

                // Check that valid credentials were provided
                if (typeof username !== "string" ||
                    typeof password !== "string" ||
                    !username.trim() || !password) {

                    res.writeHead(400, {
                        "Content-Type": "application/json"
                    });

                    res.end(JSON.stringify({
                        code: "ERR_014",
                        error: "A username and password are required."
                    }));

                    return;
                }

                // Validate username and password requirements
                const validationError = validateAccount(username, password, password);

                if (validationError) {
                    res.writeHead(400, {
                        "Content-Type": "application/json"
                    });

                    res.end(JSON.stringify({
                        code: "ERR_011",
                        error: validationError
                    }));

                    return;
                }

                // Normalize username for duplicate checking
                const usernameKey = username.toLowerCase();

                // Prevent simultaneous creation of the same username
                if (pendingUsernames.has(usernameKey)) {
                    const error = new Error(
                        "Account creation for this username is already in progress."
                    );

                    error.code = "ERR_018";
                    throw error;
                }

                // Lock account creation for this username
                pendingUsernames.add(usernameKey);

                try {
                    // Check for existing local accounts
                    if (await administratorUsernameExists(username) ||
                        await userExists(username)) {

                        const error = new Error("This username already exists.");
                        error.code = "ERR_018";

                        throw error;
                    }

                    // Check whether Nextcloud is available
                    if (!(await checkNextcloud())) {
                        res.writeHead(503, {
                            "Content-Type": "application/json"
                        });

                        res.end(JSON.stringify({
                            code: "ERR_012",
                            error: "Nextcloud is currently unavailable."
                        }));

                        return;
                    }

                    // Create the regular Nextcloud user account
                    await createNextcloudUser(username, password);

                    // Create the local regular user account
                    try {
                        await createUser(username, password);

                    } catch (error) {
                        console.error(
                            "[Users] Local account creation failed:",
                            error.code || error.name
                        );

                        // Remove the newly created Nextcloud account
                        await rollbackNextcloudAccount(username);

                        const storageError = new Error(
                            "Could not save the local user account."
                        );

                        storageError.code = "ERR_010";
                        throw storageError;
                    }

                } finally {
                    // Release the username lock
                    pendingUsernames.delete(usernameKey);
                }

                // Automatically log in newly registered users
                const token = createSession(username, "user");

                res.writeHead(201, {
                    "Content-Type": "application/json",
                    "Set-Cookie": `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`
                });

                res.end(JSON.stringify({
                    message: "User account created successfully.",
                    username: username
                }));

            } catch (error) {
                console.error("[Users] Account creation failed:", error.code || error.name);

                // Define default values for unexpected errors
                let statusCode = 500;
                let errorCode = "ERR_013";
                let errorMessage = "An unexpected server error occurred.";

                // Handle malformed JSON requests
                if (error instanceof SyntaxError) {
                    statusCode = 400;
                    errorCode = "ERR_015";
                    errorMessage = "Invalid JSON request.";
                }

                // Handle custom account creation error codes
                else if ([
                    "ERR_003",
                    "ERR_004",
                    "ERR_005",
                    "ERR_006",
                    "ERR_007",
                    "ERR_010",
                    "ERR_018",
                    "ERR_019",
                    "ERR_020",
                    "ERR_021"
                ].includes(error.code)) {
                    errorCode = error.code;
                    errorMessage = error.message;

                    if (errorCode === "ERR_006" ||
                        errorCode === "ERR_020") {
                        statusCode = 400;
                    } else if (errorCode === "ERR_018") {
                        statusCode = 409;
                    }
                }

                // Send the error response to the frontend
                res.writeHead(statusCode, {
                    "Content-Type": "application/json"
                });

                res.end(JSON.stringify({
                    code: errorCode,
                    error: errorMessage
                }));
            }
        });

        return;
    }

    const loginFiles = {
        "/login": "login.html",
        "/login.css": "login.css",
        "/login.js": "login.js",
        "/dashboard": "dashboard.html",
        "/dashboard.css": "dashboard.css",
        "/dashboard.js": "dashboard.js",
        "/register": "register.html",
        "/register.css": "register.css",
        "/register.js": "register.js"
    };

    // Redirect to setup if no administrator account exists
    if (req.method === "GET" &&
        (req.url === "/login" ||
            req.url === "/dashboard" ||
            req.url === "/register")) {
        try {
            const accountExists = await administratorExists();

            if (!accountExists) {
                res.writeHead(302, {
                    "Location": "/"
                });

                res.end();

                return;
            }
        } catch (error) {
            console.error("Could not check admin account", error);

            res.writeHead(500);
            res.end("Could not determine server setup status");

            return;
        }
    }

    // Only allow authenticated users to access the dashboard
    if (req.method === "GET" && req.url === "/dashboard") {
        const token = getSessionToken(req);
        const session = getSession(token);

        // Redirect unauthenticated users to the login page
        if (!session) {
            res.writeHead(302, {
                "Location": "/login"
            });

            res.end();

            return;
        }
    }

    if (req.method === "GET" && loginFiles[req.url]) {
        const filePath = path.join(webpageFolder, loginFiles[req.url]);

        try {
            const content = await fsPromise.readFile(filePath);

            const contentType = filePath.endsWith(".css")
                ? "text/css"
                : filePath.endsWith(".js")
                    ? "application/javascript"
                    : "text/html";

            res.writeHead(200, {
                "Content-Type": contentType
            });

            res.end(content);
        } catch (error) {
            res.writeHead(404);
            res.end("File not found");
        }

        return;
    }

    //decide which page to display when visiting the server
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
        try {
            const accountExists = await administratorExists();

            //if no admin account exists, run the setup wizard
            if (!accountExists) {
                req.url = "/index.html";
            }
            else {
                const token = getSessionToken(req);
                const session = getSession(token);

                //admin already exists, redirect to the dashboard/login
                res.writeHead(302, {
                    "Location": session ? "/dashboard" : "/login"
                });

                res.end();

                return;
            }
        } catch (error) {
            console.error("Could not check admin account", error);

            res.writeHead(500);
            res.end("Could not determine server setup status");

            return;
        }
    }

    const files = {
        "/": ["index.html", "text/html"],
        "/index.html": ["index.html", "text/html"],
        "/style.css": ["style.css", "text/css"],
        "/script.js": ["script.js", "text/javascript"],
        "/validation.js": ["validation.js", "text/javascript"]
    };

    const requestedFile = files[req.url];

    if (req.method === "GET" && requestedFile) {
        const filePath = path.join(
            __dirname,
            "..",
            "webpage",
            "setupWizard",
            requestedFile[0])

        fs.readFile(filePath, (error, data) => {
            if (error) {
                res.writeHead(500);
                res.end("Could not load webpage.");
                return;
            }

            res.writeHead(200, {
                "Content-Type": requestedFile[1]
            });

            res.end(data);
        });

        return;
    }

    res.writeHead(404);
    res.end("Not found");
});

const HOST = process.env.HOST || "127.0.0.1";

if (require.main === module) {
    server.listen(3000, HOST, () => {
        console.log(`Backend running at http://${HOST}:3000`);
    });
}

module.exports = server;