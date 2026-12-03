# CS425-Senior-Project
Kyle Kaiser, Kobe Kaiser, Miles Rasmussen 
UNR senior project


Project is a self-hosted cloud server than runs off of a raspberry pi or other home device. 
Would allow for a non-technical person to use with minimal setup to create the cloud server
and connect their other devices. 

INSTRUCTIONS TO RUN FOR PROTOTYPE:
1. On the server VM, navigate to the initialSetup folder and run: sudo bash install.sh to install and start required services.

2. Get the server's IP using: hostname -I (will return something like 10.0.2.3)

4. On the client VM, open the browser (tested on mozilla), and navigate to http://"server's ip address":3000

5. Follow the setup wizard to create an admin account by entering a username and password (i've been super busy so I haven't implemented the correct password requirements), password need to have uppercase, lowercase, special symbol and be more than 8 characters.

6. After creating the account, the user will be redirected to the dashboard. Click Open Files to access Nextcloud and log in using the newly created credentials.

7. The user can log out of the dashboard and log back in using the same creds.

Note: The server and client must be connected to the same network, and Nextcloud must be configured to trust the server's IP address.

To enable Tailscale:
1. Run initialSetup/configure-tailscale.sh
2. Sign into tailscale account at the given URL
3. If success, will display the new tailscale URL for nextcloud
4. Sign in from another device. 



##Setup Error Codes

The setup wizard displays specific error codes when administrator account creation fails. These codes can be used to identify the cause of a failure and determine how to resolve it.

Error Codes:

ERR_001

Could not connect to the backend server.

ERR_002

A local administrator account already exists.

ERR_003

Could not start the Nextcloud user creation process.

ERR_004

Could not send administrator credentials to Nextcloud.

ERR_005

Nextcloud could not create the user account.

ERR_006

Invalid Nextcloud username.

ERR_007

Nextcloud user creation timed out or was terminated.

ERR_008

Could not assign administrator privileges.

ERR_009

Administrator privilege assignment timed out or was terminated.

ERR_010

Could not save the local administrator account.

ERR_011

Password does not meet the required password requirements.

ERR_012

Nextcloud is unavailable or not installed.

ERR_013

An unexpected backend error occurred.

ERR_014

Missing or invalid administrator credentials.

ERR_015

Invalid JSON received by the backend.

ERR_016

Invalid JSON response received from the backend.

ERR_017

Another administrator setup request is already in progress.

ERR_018

The requested Nextcloud username already exists.

ERR_019

Could not verify existing Nextcloud accounts.

ERR_020

The password has been flagged as a compromised password.

ERR_021

Could not complete account rollback. Manual troubleshooting may be required