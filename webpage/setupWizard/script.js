const accountForm = document.getElementById("account-form");
const errorMessage = document.getElementById("error-message");


const installButton = document.getElementById("install-button");
const installStatus = document.getElementById("install-status");

accountForm.addEventListener("submit", async function (event) {

    event.preventDefault();

    if (installButton.disabled) {
        return;
    }

    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    const confirmPassword = document.getElementById("confirm-password").value;

    errorMessage.textContent = "";
    installStatus.textContent = "";

    const validationError = validateAccount(username, password, confirmPassword);

    if (validationError) {
        errorMessage.textContent = validationError;
        return;
    }

    installButton.disabled = true;
    installStatus.textContent = "Creating administrator account...";

    try {
        const response = await fetch("/api/setup", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                username: username,
                password: password
            })
        });

        const result = await response.json();

        if (!response.ok) {
            const errorCode = result.code || "ERR_013";
            const errorDesc = result.error || "Account creation failed.";

            throw new Error(`${errorCode}: ${errorDesc}`);
        }

        installStatus.textContent = result.message;

        //redirect to dashboard after successful creation
        window.location.href = "/dashboard";

    } catch (error) {

        if (error instanceof TypeError) {
            installStatus.textContent = "ERR_001: Could not connect to the server. Please check your connection and try again.";
        }

        else if (error instanceof SyntaxError) {
            installStatus.textContent = "ERR_016: Received an invalid response from the server.";
        }

        else {
            installStatus.textContent = error.message;
        }

        //re-enable button after failed account creation
        installButton.disabled = false;
    }
});

//retrive password visibility buttons
const passwordToggleButtons = document.querySelectorAll(".password-toggle");

//add event listener to each visibility button
passwordToggleButtons.forEach(button => {
    button.addEventListener("click", () => {
        //retrive the password field for the button
        const passwordInput = document.getElementById(button.dataset.target);

        //retrieve the diagonal line across the eye
        const eyeSlash = button.querySelector(".eye-slash");

        //check if the pw is hidden
        const isHidden = passwordInput.type === "password";

        //toggle visibility
        passwordInput.type = isHidden ? "text" : "password";

        //hide or display the diagonal line across the eye
        eyeSlash.style.display = isHidden ? "none" : "";

        //update info
        button.setAttribute("aria-pressed", String(isHidden));
    });
});

const nextcloudLink = document.getElementById("nextcloud-link");

nextcloudLink.href = `${window.location.protocol}//${window.location.hostname}:8080`;