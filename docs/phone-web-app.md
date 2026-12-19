# Use DmzBot on a phone or another computer

DmzBot is a web app served by your company's server. Every device reaches the same
bots, conversations and memory by opening the workspace's **HTTPS web link** and
signing in with your own account; nothing is copied from one device to another.
On a phone the same page adapts to the narrow window, and it can be added to the
Home Screen so it opens in its own window.

1. Open your workspace's **HTTPS web link** in Safari on iPhone or Chrome on
   Android, and sign in with your account. If you have none, ask a person who
   manages the server to invite you.
2. On iPhone, open Safari's **Share** menu, choose **Add to Home Screen**, keep
   **Open as Web App** enabled if Safari offers it, then tap **Add**. On Android,
   open Chrome's menu and choose **Install app** or **Add to Home screen**.
3. Open **DmzBot** from the Home Screen. If that browser keeps Home Screen
   apps in separate storage, sign in in this new window too. Installation does
   not grant access to a workspace by itself.

The installed start address is the workspace root; no sign-in token is saved in
the manifest. Signing in again is all it takes if access expires or the device is
revoked. See [self-hosting](self-hosting.md) for how the server is reached.

Your server must be running and reachable. This web app does not add offline
chat, push notifications or native phone computer control.
