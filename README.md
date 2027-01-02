# GitDash

A small Tauri 2 dashboard for GitHub on Mac, iPad, iPhone, Windows and Linux. Search by repository, owner, description or language. Select a name to open GitHub in your default browser.

![Dashboard with illustrative demo data](docs/dashboard.png)

[Dark mode preview](docs/dark.png)

## Run locally

Install [Tauri's platform prerequisites](https://v2.tauri.app/start/prerequisites/), stable Rust and Node.js 24. On Linux, also install the D-Bus development headers (libdbus-1-dev on Debian) and use a desktop with an unlocked Secret Service keyring.

```sh
npm ci
npm run tauri dev
```

The first launch shows sample data. Open the settings gear and enter a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new). Select the repositories you want to track and grant **Contents** read access. Metadata read access is included. Organization approval may be required. **Test token** tries the token you typed, or the saved one if the field is empty. It signs in, lists your repositories and reads the commits of one, a private one if there is any.

GitDash lists repositories available through the authenticated user's GitHub API, including accessible collaborations and organization repositories. Fine-grained tokens are scoped to a resource owner. The app stores the token in the system credential store and uses it in memory for requests to api.github.com. Disconnect in Settings to remove it. Disconnecting leaves the encrypted local project data and sync settings available when you reconnect the same account.

## Use

The first successful refresh fills an encrypted repository cache. On subsequent launches you can work with the saved list while the refresh icon spins. GitDash checks GitHub in the background and writes only changed repository records. Notes, pins and keys live separately and stay editable during refresh.

- Press **/** to search. Use **Filter** to show pinned or active repositories, repositories with notes, or just private or public repositories. Clear the search with its **X** and select **All repositories** to see the cards again.
- Select the lightning bolt on a repository row to mark it **Active**. Active repositories have their own list between the pinned cards and the other repositories. A repository is either pinned or active, so choosing one replaces the other. Marks sync with your pins. Update all devices before marking repositories active because older builds cannot read those files. Files without active repositories stay compatible.
- Drag the bottom edge of any pinned card to make all of them taller or shorter. Double-click the edge to restore the default. With the keyboard, focus the first card’s edge and use the up and down arrows. The height stays on the device.
- Choose **New project** for a standalone title and notes card. You can reorder it alongside repositories and delete it with the trash button. It lives in GitDash and syncs with your other project data. Update all devices before syncing standalone projects because older builds cannot read those files.
- Notes format Markdown inline. The current line reveals its markup while you edit. Headings are bold at the normal text size. In expanded notes, **New line** starts a new line with a dash and a space at the caret.
- In **Settings → Appearance**, choose **Light**, **Dark** or **Match system** (default). This preference stays on the device.
- **Max pinned columns** in the same place sets how many pinned cards fit side by side: 2, 3 (default) or 4. Narrower windows show fewer, and four need a window at least 1180 pixels wide. It stays on the device too. An iPhone never fits more than two, so the setting is hidden there.
- Pinned cards open on **Notes**. Type directly on the card. Edits save after a short pause or when you leave the field. Use the lower-right expand button for a larger editor. Choose **Commits** for the three newest default-branch commits. The latest release stays visible on all three tabs.
- **Files** loads the default branch’s root when you first open the tab. Expand a folder to fetch its contents or select a file to open it on GitHub. Use the lower-right expand button to browse a larger view with the same folders open. Listings stay in memory while the card is mounted and reset on refresh.
- Inline and expanded notes autosave as you type. Cards and rows with notes have a tinted background. **Copy** keeps the note intact. **Use** copies the full Markdown to the clipboard and archives a copy before clearing the note. On a card, the scissors beside the expand button do the same. If copying or archiving fails, the note stays in the editor. Undo restores it while the editor is open. **Done** closes the editor. At 840 pixels wide or less, or on an iPhone in landscape, the editor fills the window and stays clear of the keyboard.
- Open **Archive** in the header to browse used notes, newest first. Tap an entry to expand it and select text. Swipe right to copy the full note or left to delete it. The buttons offer the same actions. **Clear archive** asks for confirmation and leaves active notes alone.
- The archive is encrypted per connected account on this device. It stays outside sync. Demo archives last only for the session.
- Drag a card by its dotted handle to open a space at the drop position, or choose **Reorder** and use the arrow buttons.
- Use the refresh button to reload repositories, commits and releases.
- Use the notebook icon on a repository row to edit **Notes**. Existing bug fixes and revision notes appear together in one text box.
- Use the key icon to manage **API keys** separately. The small number beside it is how many are saved. The copy button above each populated field works while the value stays masked. Unpinning keeps notes and keys.

## AI icons

In **Settings → AI**, save an OpenAI API key to enable icon discovery for pinned and active repositories. The key stays in the system credential store, outside the sync file. OpenAI usage is billed to that key. Removing the key disables automatic lookup. Manually chosen images remain available.

- **Model** offers the OpenAI models your key can use. The default is `gpt-6-luna`, which is inexpensive and enough for this. A model that OpenAI is about to shut down shows its last day. The choice stays on the device. A restricted key needs permission to read models for the full list.
- **Test key** sends the chosen model one tiny request with the key you typed, or with the saved one if the field is empty. It tells a wrong key from one without credit or without access to the model. OpenAI bills it like any other request.

GitDash scans the GitHub file tree locally. For a repository with suitable images, it sends up to 24 generic hints such as `tauri icon 128x128 png` to the OpenAI model you chose. This also applies to private repositories. Automatic prompts exclude raw paths, repository names, source code, images, notes and project keys. The model can select a candidate by number. GitDash fetches the image from GitHub and falls back to its built-in symbols if discovery fails. Automatic selections are checked again after seven days.

Downloaded icons are encrypted and saved on this device. They appear immediately when GitDash opens and are downloaded again only when the selected image changes.

Click the icon of a pinned or active repository to change it.

- **Ask AI** sends your instructions to OpenAI along with image hints. Try “Use the dark iOS app icon.” Avoid including secrets.
- **File path** suggests the repository’s images as you type, with likely icons first. Use the arrow keys and Return, or click one. You can also enter any exact path from the default branch, such as `src-tauri/icons/128x128.png`. Only GitHub receives the path. This works without an OpenAI key. Supported files are PNG, SVG, ICO, JPEG and WebP.
- **Use original icon** restores the built-in symbol for this repository. Choose **Use repository icon** to switch back. Corrections and icon preferences are saved per account and repository on this device, outside the shared sync file.

## iPhone and iPad

On a Mac with Xcode, `npm run ios:init` makes the iOS project and `npm run ios:open` opens it to choose a signing team. If you already have a project in `src-tauri/gen/apple`, use `npm run ios:setup` to add iCloud to it. [Set up iCloud sync](docs/icloud.md) has the steps in full.

```sh
npm run deploy:iphone                # build and install on the only paired iPhone
npm run deploy:ios -- --device all   # every paired iPhone and iPad
npm run deploy:ipad                  # the only iPad on Wi-Fi
```

On an iPhone, repository rows show the language and date under the name, Settings fills the screen, and only the centred grip at the bottom of a card resizes it.

The iOS build uses native indirect input and Tao’s single-window scene lifecycle. Rebuild the native app after changing `src-tauri/Info.ios.plist`. On an iPad, check vertical scrolling on the dashboard and inside Settings after rotating between portrait and both landscape orientations.

## Sync

Open **Settings → Sync** and choose one method per device. Both encrypt everything with a passphrase of at least 12 characters. Use the same one on each device and save it in your password manager.

### iCloud

For iPhone, iPad and Mac. Changes arrive by themselves and are combined, so there is nothing to review. If one note is edited in two places before they sync, it keeps both texts. GitDash offers to turn it on when you connect GitHub. The build has to be signed for an iCloud container: [Set up iCloud sync](docs/icloud.md).

### A folder

For Mac, Windows and Linux.

1. Under **Folder**, enter the passphrase and choose a folder that your cloud provider keeps available locally, such as Dropbox. GitDash creates an encrypted `gitdash-<GitHub account ID>.json` file if none exists.
2. Wait for the provider to finish syncing. On another computer, connect the same GitHub account, enter the same passphrase and choose the corresponding folder. The local paths can differ.
3. An orange dot on the Settings gear signals pending changes or a sync error. Open Settings to go straight to **Sync** and select **Review changes** to compare versions. **Keep this device** replaces the file with the local version. **Use sync file** adopts the file on this computer. Each choice applies to all pins, standalone projects, notes and keys together. Close the comparison to defer the decision.

![Reviewing two versions of sample project data](docs/sync.png)

GitDash checks after account loading, when the window regains focus and every 30 seconds while visible. Local edits save to this computer first. GitDash publishes them automatically only when the shared file still matches the previous local data. Divergent versions require review, regardless of file timestamps. If a file changes during review, select **Check again**. Missing or unreadable files leave local edits intact. **Stop sync** keeps both copies and removes this device’s sync configuration.

The cloud provider handles transfers and may create conflict copies during concurrent offline edits. Let syncing finish before switching computers.

### Storage

- The system credential store holds a random device key for each connected account. GitDash uses AES-256-GCM to protect local project data and sync settings in webview storage. Existing local pins migrate on first use.
- GitDash stores repository metadata and icons in IndexedDB, encrypted with a key derived from your GitHub token. Disconnecting clears this cache.
- The shared files contain encrypted pin order, active repositories, repository IDs, project titles, notes and API keys. They exclude GitHub login tokens, local paths and sync passphrases. Each write uses a new random nonce with PBKDF2-HMAC-SHA-256 (600,000 iterations) and AES-256-GCM. The folder method also uses a new salt for each write. With iCloud a device keeps its salt while GitDash is open. The file size limit is 4 MiB.
- Keep a backup before clearing webview storage or removing credentials. If you lose your sync passphrase, the shared file alone cannot restore your projects. A device with readable local data can start again with a new passphrase.

## Development

- `npm run dev` runs a browser preview with sample activity. Demo projects, notes and active marks are temporary. API keys, GitHub authentication and sync require the app.
- `npm test` runs the GitHub client and dashboard logic tests.
- `npm run build` checks TypeScript and builds the frontend.
- `npm run tauri build` creates a desktop bundle for the current platform. `npm run build:macos` makes one that is signed for iCloud.
- `cargo test --manifest-path src-tauri/Cargo.toml` runs the tests for the sync files.
