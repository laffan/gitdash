# GitDash

A small Tauri 2 desktop dashboard for GitHub. Search by repository, owner, description or language. Select a name to open GitHub in your default browser.

![Dashboard with illustrative demo data](docs/dashboard.png)

[Dark mode preview](docs/dark.png)

## Run locally

Install [Tauri's platform prerequisites](https://v2.tauri.app/start/prerequisites/), stable Rust and Node.js 24. On Linux, also install the D-Bus development headers (libdbus-1-dev on Debian) and use a desktop with an unlocked Secret Service keyring.

```sh
npm ci
npm run tauri dev
```

The first launch shows sample data. Open the settings gear and enter a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new). Select the repositories you want to track and grant **Contents** read access. Metadata read access is included. Organization approval may be required.

GitDash lists repositories available through the authenticated user's GitHub API, including accessible collaborations and organization repositories. Fine-grained tokens are scoped to a resource owner. The desktop app stores the token in the system credential store and uses it in memory for requests to api.github.com. Disconnect in Settings to remove it. Disconnecting leaves the encrypted local project data and sync settings available when you reconnect the same account.

## Use

The first successful refresh fills an encrypted repository cache. On subsequent launches you can work with the saved list while the refresh icon spins. GitDash checks GitHub in the background and writes only changed repository records. Notes, pins and keys live separately and stay editable during refresh.

- Press **/** to search. Use **Filter** to show pinned or active repositories, repositories with notes, or just private or public repositories. Clear the search and select **All repositories** to see the cards again.
- Select the lightning bolt on a repository row to mark it **Active**. Active repositories have their own list between the pinned cards and the other repositories. A repository is either pinned or active, so choosing one replaces the other. Marks sync with your pins. Update all devices before marking repositories active because older builds cannot read those files. Files without active repositories stay compatible.
- Drag the bottom edge of any pinned card to make all of them taller or shorter. Double-click the edge to restore the default. With the keyboard, focus the first card’s edge and use the up and down arrows. The height stays on the device.
- Choose **New project** for a standalone title and notes card. You can reorder it alongside repositories and delete it with the trash button. It lives in GitDash and syncs with your other project data. Update all devices before syncing standalone projects because older builds cannot read those files.
- Notes format Markdown inline. The current line reveals its markup while you edit. Headings are bold at the normal text size. In expanded notes, **New line** inserts a line break at the caret.
- In **Settings → Appearance**, choose **Light**, **Dark** or **Match system** (default). This preference stays on the device.
- Pinned cards open on **Notes**. Type directly on the card. Edits save after a short pause or when you leave the field. Use the lower-right expand button for a larger editor. Choose **Commits** for the three newest default-branch commits. The latest release stays visible on all three tabs.
- **Files** loads the default branch’s root when you first open the tab. Expand a folder to fetch its contents or select a file to open it on GitHub. Use the lower-right expand button to browse a larger view with the same folders open. Listings stay in memory while the card is mounted and reset on refresh.
- Inline and expanded notes autosave as you type. Cards and rows with notes have a tinted background. **Copy** keeps the note intact. **Use** copies the full Markdown to the clipboard and archives a copy before clearing the note. If copying or archiving fails, the note stays in the editor. Undo restores it while the editor is open. **Done** closes the editor. At 840 pixels wide or less, the editor fills the window and the controls stay at the bottom while you scroll.
- Open **Archive** in the header to browse used notes, newest first. Tap an entry to expand it and select text. Swipe right to copy the full note or left to delete it. The buttons offer the same actions. **Clear archive** asks for confirmation and leaves active notes alone.
- The archive is encrypted per connected account on this device. It stays outside the sync file and survives sync reviews. Demo archives last only for the session.
- Drag a card by its dotted handle to open a space at the drop position, or choose **Reorder** and use the arrow buttons.
- Use the refresh button to reload repositories, commits and releases.
- Use the notebook icon on a repository row to edit **Notes**. Existing bug fixes and revision notes appear together in one text box.
- Use the key icon to manage **API keys** separately. The copy button above each populated field works while the value stays masked. Unpinning keeps notes and keys.

## Luna icons

In **Settings → Luna**, save an OpenAI API key to enable icon discovery for existing and new pins. The key stays in the system credential store, outside the sync file. OpenAI usage is billed to that key. Removing the key disables automatic lookup. Manually chosen images remain available.

GitDash scans the GitHub file tree locally. For a repository with suitable images, Luna sends up to 24 generic hints such as `tauri icon 128x128 png` to OpenAI’s `gpt-4.1-mini`. This also applies to private repositories. Automatic prompts exclude raw paths, repository names, source code, images, notes and project keys. The model can select a candidate by number. GitDash fetches the image from GitHub and falls back to its built-in symbols if discovery fails. Automatic selections are checked again after seven days.

Downloaded icons are encrypted and saved on this device. They appear immediately when GitDash opens and are downloaded again only when the selected image changes.

Click a pinned repository’s icon to change it.

- **Ask Luna** sends your instructions to OpenAI along with image hints. Try “Use the dark iOS app icon.” Avoid including secrets.
- **File path** uses the exact path from the default branch, such as `src-tauri/icons/128x128.png`. Only GitHub receives the path. This works without an OpenAI key. Supported files are PNG, SVG, ICO, JPEG and WebP.
- **Use original icon** restores the built-in symbol for this repository. Choose **Use repository icon** to switch back. Corrections and icon preferences are saved per account and repository on this device, outside the shared sync file.

## iPad trackpad input

The iOS build uses native indirect input and Tao’s single-window scene lifecycle. Rebuild the native app after changing `src-tauri/Info.ios.plist`. On an iPad, check vertical scrolling on the dashboard and inside Settings after rotating between portrait and both landscape orientations.

## Sync between computers

1. In **Settings → File sync**, enter a strong, unique passphrase of at least 12 characters. Save it in your password manager.
2. Choose a folder that your cloud provider keeps available locally, such as Dropbox or iCloud Drive. GitDash creates an encrypted `gitdash-<GitHub account ID>.json` file if none exists.
3. Wait for the provider to finish syncing. On another computer, connect the same GitHub account, enter the same passphrase and choose the corresponding folder. The local paths can differ.
4. An orange dot on the Settings gear signals pending changes or a sync error. Open Settings to go straight to **File sync** and select **Review changes** to compare versions. **Keep this device** replaces the file with the local version. **Use sync file** adopts the file on this computer. Each choice applies to all pins, standalone projects, notes and keys together. Close the comparison to defer the decision.

![Reviewing two versions of sample project data](docs/sync.png)

GitDash checks after account loading, when the window regains focus and every 30 seconds while visible. Local edits save to this computer first. GitDash publishes them automatically only when the shared file still matches the previous local data. Divergent versions require review, regardless of file timestamps. If a file changes during review, select **Check again**. Missing or unreadable files leave local edits intact. **Stop sync** keeps both copies and removes this device’s sync configuration.

The desktop app uses regular filesystem paths on macOS, Windows and Linux. The cloud provider handles transfers and may create conflict copies during concurrent offline edits. Let syncing finish before switching computers. The folder picker is currently desktop-only.

### Storage

- The system credential store holds a random device key for each connected account. GitDash uses AES-256-GCM to protect local project data and sync settings in webview storage. Existing local pins migrate on first use.
- GitDash stores repository metadata and icons in IndexedDB, encrypted with a key derived from your GitHub token. Disconnecting clears this cache.
- The shared file contains encrypted pin order, active repositories, repository IDs, project titles, notes and API keys. It excludes GitHub login tokens, local paths and sync passphrases. Each write uses a new random salt and nonce with PBKDF2-HMAC-SHA-256 (600,000 iterations) and AES-256-GCM. The file size limit is 4 MiB.
- Keep a backup before clearing webview storage or removing credentials. If you lose your sync passphrase, the shared file alone cannot restore your projects. A device with readable local data can create a new file in a different folder.

## Development

- `npm run dev` runs a browser preview with sample activity. Demo projects, notes and active marks are temporary. API keys, GitHub authentication and file sync require the desktop app.
- `npm test` runs the GitHub client and dashboard logic tests.
- `npm run build` checks TypeScript and builds the frontend.
- `npm run tauri build` creates a desktop bundle for the current platform.
