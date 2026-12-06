// Get account creation form elements
const form = document.getElementById("register-form");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const confirmPasswordInput = document.getElementById("confirm-password");
const statusMessage = document.getElementById("status-message");
const submitButton = document.getElementById("submit-button");

// Clear previous status messages when the user edits the form
form.addEventListener("input", () => {
    statusMessage.textContent = "";
    statusMessage.className = "";
});

// Handle account creation form submission
form.addEventListener("submit", async (event) => {
    // Prevent the page from refreshing
    event.preventDefault();

    // Retrieve the entered account credentials
    const username = usernameInput.value;
    const password = passwordInput.value;
    const confirmPassword = confirmPasswordInput.value;

    // Clear previous status messages
    statusMessage.textContent = "";
    statusMessage.className = "";

    // Validate the entered account credentials
    const validationError = validateAccount(username, password, confirmPassword);

    if (validationError) {
        statusMessage.textContent = validationError;
        statusMessage.className = "error";
        return;
    }

    // Prevent multiple account creation requests
    submitButton.disabled = true;
    statusMessage.textContent = "Creating user account...";

    try {
        // Send account credentials to the backend
        const response = await fetch("/api/register", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                username: username,
                password: password
            })
        });

        // Retrieve the backend response
        const data = await response.json();

        // Handle unsuccessful account creation
        if (!response.ok) {
            statusMessage.textContent = data.error || "Could not create user account.";
            statusMessage.className = "error";
            return;
        }

        // Redirect the newly authenticated user to the dashboard
        window.location.href = "/dashboard";

    } catch (error) {
        statusMessage.textContent = "Could not connect to the server.";
        statusMessage.className = "error";
    } finally {
        submitButton.disabled = false;
    }
});