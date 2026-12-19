# GitDash

A small Tauri 2 desktop dashboard for GitHub. Search by repository, owner, description or language. Select a name to open GitHub in your default browser.

![Dashboard with illustrative demo data](docs/dashboard.png)

## Run locally

Install [Tauri's platform prerequisites](https://v2.tauri.app/start/prerequisites/), stable Rust and Node.js 24. On Linux, also install the D-Bus development headers (libdbus-1-dev on Debian) and use a desktop with an unlocked Secret Service keyring.

```sh
npm ci
npm run tauri dev
```

The first launch shows sample data. Choose **Connect GitHub** or the settings gear and enter a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new). Select the repositories you want to track and grant **Contents** read access. Metadata read access is included. Organization approval may be required.

GitDash lists repositories available through the authenticated user's GitHub API, including accessible collaborations and organization repositories. Fine-grained tokens are scoped to a resource owner. The desktop app stores the token in the system credential store and uses it in memory for requests to api.github.com. Disconnect in Settings to remove it. Only pin IDs and their order are saved in local storage, per account.

## Use

- Press **/** to search. Clear the search to see pinned cards again.
- Pin a row to show its three newest default-branch commits and latest published release. Select **Releases** for the complete history.
- Drag a card by its dotted handle, or choose **Reorder** and use the arrow buttons.
- Use the refresh button to reload repositories, commits and releases.

## Development

- `npm run dev` runs a browser preview with sample activity. Token entry is desktop-only.
- `npm test` runs the GitHub client and dashboard logic tests.
- `npm run build` checks TypeScript and builds the frontend.
- `npm run tauri build` creates a desktop bundle for the current platform.
