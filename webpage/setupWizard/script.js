const accountForm = document.getElementById("account-form");
const errorMessage = document.getElementById("error-message");

const accountStep = document.getElementById("account-step");

const installStep = document.getElementById("install-step");
const installBackButton = document.getElementById("install-back-button");
const installButton = document.getElementById("install-button");
const installStatus = document.getElementById("install-status");
const summaryUsername = document.getElementById("summary-username");

accountForm.addEventListener("submit", function(event){

    event.preventDefault();

    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    const confirmPassword = document.getElementById("confirm-password").value;

    errorMessage.textContent = "";

    const validationError = validateAccount(username, password, confirmPassword);

    if(validationError){
        errorMessage.textContent = validationError;

        return;
    }
    
    summaryUsername.textContent = username;

    accountStep.hidden = true;
    installStep.hidden = false;

});

installBackButton.addEventListener("click", function(){
    installStep.hidden = true;
    accountStep.hidden = false;
});

installButton.addEventListener("click", async function(){
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;

    installButton.disabled = true;
    installBackButton.disabled = true;

    installStatus.textContent = "Creating administrator account...";

    try{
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

        if(!response.ok) {
            //retrieve the error code and desc
            const errorCode = result.code || "ERR_013";
            const errorDesc = result.error || "Account creation failed.";

            //combine the error code and description for the user
            throw new Error(`${errorCode}: ${errorDesc}`);
        }

        installStatus.textContent = result.message;

        //redirect to dashboard after successful creation
        window.location.href = "/dashboard";
    } catch(error){
        //check whether the frontend failed to communicate with the backend
        if (error instanceof TypeError){
            installStatus.textContent = "ERR_001: Could not connect to the server. Please check your connection and try again.";
        }

        //handle invalid or unexpected JSON responses from the backend
        else if (error instanceof SyntaxError){
            installStatus.textContent = "ERR_016: Recieved and invalid response from the server.";
        }

        //display error code and desc from the backend
        else{
            installStatus.textContent = error.message;
        }

        //re-enable buttons
        installButton.disabled = false;
        installBackButton.disabled = false;
    }
});

//retrive password visibility buttons
const passwordToggleButtons = document.querySelectorAll(".password-toggle");

//add event listener to each visibility button
passwordToggleButtons.forEach(button => {
    button.addEventListener("click", () => {
        //retrive the password field for the button
        const passwordInput = document.getElementById(button.dataset.target);

        //retrieve closed eye icon
        const closedEye = button.querySelector(".closed-eye");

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