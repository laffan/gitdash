# Set up iCloud sync

GitDash keeps pins, active marks, standalone projects, notes and API keys in step between iPhone, iPad and Mac through an iCloud container of its own.

You need a Mac with Xcode, a paid [Apple Developer Program](https://developer.apple.com/programs/) membership, and the Account Holder or Admin role in the team. Apple [limits creating containers to program members](https://developer.apple.com/forums/thread/651070), so a free Apple Account won't do.

| What | Value |
| --- | --- |
| App ID | `io.natelaffan.gitdash` |
| Container | `iCloud.io.natelaffan.gitdash` |
| Service | iCloud Documents |

Parts 1 and 2 are done once. Part 3 is only for the Mac.

## 1. Register the container and the App ID

Sign in to [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) and pick the team that already signs GitDash on your iPad.

**The container**

1. Beside **Identifiers**, select **+**.
2. Choose **iCloud Containers**, then **Continue**.
3. Enter `GitDash` as the description and `iCloud.io.natelaffan.gitdash` as the identifier. Check the spelling. [Apple doesn't let you delete a container](https://help.apple.com/xcode/mac/current/en.lproj/devcae40ccb9.html).
4. **Continue**, then **Register**.

**The App ID**

1. Under **Identifiers**, filter by **App IDs** and open `io.natelaffan.gitdash`. Xcode may have made it already, named something like “XC io natelaffan gitdash”. If it isn't there, select **+**, **App IDs**, **App**, and register it with that explicit bundle ID.
2. Under **Capabilities**, tick **iCloud** and choose **Include CloudKit support**. GitDash doesn't use CloudKit. The other choice is for Xcode 5.
3. Select **Edit** (or **Configure**) beside iCloud, tick `iCloud.io.natelaffan.gitdash`, then **Continue** and **Save**. Confirm the change.

Changing an App ID [invalidates its provisioning profiles](https://developer.apple.com/help/account/identifiers/enable-app-capabilities). Xcode replaces the ones it manages. Generate any you made by hand again.

## 2. iPhone and iPad

```sh
npm ci
npm run ios:setup     # adds iCloud to the iOS project you already have
npm run ios:open      # opens it in Xcode
```

If `src-tauri/gen/apple` doesn't exist on this Mac, run `npm run ios:init` instead of `ios:setup`. Both need XcodeGen (`brew install xcodegen`). `ios:setup` can be run again at any time.

In Xcode:

1. Select the **gitdash** project, the **gitdash_iOS** target, then **Signing & Capabilities**.
2. Tick **Automatically manage signing** and choose your team.
3. Check that the **iCloud** section has **iCloud Documents** ticked and `iCloud.io.natelaffan.gitdash` ticked under **Containers**. If the container is red or missing, select the refresh button below the list.
4. Wait for the signing errors to clear.
5. Connect the iPhone once by cable. On the phone, trust the Mac and turn on **Settings → Privacy & Security → Developer Mode**. In Xcode, open **Window → Devices and Simulators** to pair it. **Connect via network** lets later installs use Wi-Fi.

Quit Xcode, then build and install:

```sh
npm run deploy:iphone                  # the only paired iPhone
npm run deploy:ios -- --device all     # every paired iPhone and iPad
npm run deploy:ios -- --device "Name"  # one of several
```

`npm run deploy:ipad` still works. The new version installs over the old one and keeps its data.

The exception is a build from before the bundle ID changed from `com.laffan.gitdash` to `io.natelaffan.gitdash`. To iOS that is a different app. The new one installs beside it and starts empty, so keep the old one until you have moved its notes.

`npm run ios:setup -- --no-icloud` takes iCloud out of the project again.

## 3. Mac

A Mac build needs a provisioning profile inside the app, and Tauri doesn't make one.

1. **Certificate.** In Xcode, open **Settings → Accounts**, choose your team, then **Manage Certificates**. If there is no **Apple Development** certificate, add one with **+**.
2. **This Mac.** In **Certificates, Identifiers & Profiles → Devices**, check that this Mac is registered. If not, add it as a macOS device with the **Provisioning UDID** from **System Information → Hardware**.
3. **Profile.** Under **Profiles**, select **+**. Under **Development**, choose **macOS App Development**. Choose the App ID `io.natelaffan.gitdash`, your certificate and this Mac. Name it `GitDash Mac`, then **Generate** and **Download**. ([Apple's steps](https://developer.apple.com/help/account/provisioning-profiles/create-a-development-provisioning-profile))
4. **Identity.** This lists the name to use below:

   ```sh
   security find-identity -v -p codesigning
   ```

5. **Build.**

   ```sh
   GITDASH_SIGN_IDENTITY="Apple Development: Your Name (ABCDE12345)" \
   GITDASH_PROVISION_PROFILE=~/Downloads/GitDash_Mac.provisionprofile \
   npm run build:macos
   ```

The script stops with a reason if the profile lacks the container or the app comes out without iCloud. At the end it prints where the app is. Move it to Applications and open it. macOS may ask once whether GitDash can use its keychain items, because the signature is new. Choose **Always Allow**.

This build runs only on the Macs in the profile, and only until the profile expires. After that, generate a new profile and build again.

`npm run tauri dev` and builds without the two variables aren't signed for iCloud. They can still use GitDash's folder in iCloud Drive once a signed build on any of your devices has made it.

## 4. Turn it on

On each device:

1. Check that it is signed in to iCloud and that iCloud Drive is on.
2. Connect GitHub with the same GitHub account.
3. GitDash offers to turn on iCloud. Enter a passphrase of at least 12 characters and select **Turn on iCloud**. Use the same passphrase everywhere. Save it in your password manager.

If you chose **Not now**, or GitHub was already connected, do the same in **Settings → Sync**.

Start with the device that has the most in it. Wait for “Everything on this device is in iCloud” before you go to the next one.

What the devices have is combined. If two of them have different notes for one repository, the note keeps both texts with a line between them.

If a Mac uses folder sync now, turning on iCloud replaces that on the Mac. The old shared file stays where it is.

**A quick test:** type a note on the iPhone and leave the app open until Settings says that everything is in iCloud. Open GitDash on the iPad. The note should arrive without a refresh. How soon is up to iCloud.

## How it works

- Every device writes one file, `gitdash-<GitHub account ID>-<device>.json`, in the **GitDash** folder in iCloud Drive, and reads the others. No two devices write the same file, so iCloud has no conflicts to settle.
- Files are encrypted on the device with your passphrase. GitHub tokens, OpenAI keys, the note archive and repository icons stay out of them.
- Changes merge by field. Edits to different notes, or a pin on one device and a note on another, simply add up. If the same note is edited in two places before they sync, it keeps both texts. For the order of pins, a standalone project's title, or pinned against active, one version wins.
- Everything works offline and syncs later. **Turn off** leaves your data on the device and the files in iCloud.

## When something is wrong

| You see | Try |
| --- | --- |
| “This build isn’t signed for iCloud” | Run `npm run ios:setup` and install again, or use part 3 on a Mac. |
| “Sign in to iCloud on this device…” | Check iCloud Drive in the device's Settings, including the switch for GitDash in the list of apps that use it. Then select **Try again**. |
| “Cannot read the file from another device” | The passphrase differs, or that device has an older or newer GitDash. |
| “iCloud is still downloading…” | Open the Files app and the GitDash folder in iCloud Drive to prompt it. Then try again. |
| “No other device has synced yet” on both | Compare the Apple Account and GitHub account on the two devices. Check that the folder in iCloud Drive has a file from each. |
| No GitDash folder in Files | The folder appears after the first file is written. iOS rereads its name only when the app's version goes up, so raise `version` in `src-tauri/tauri.conf.json`, `package.json` and `src-tauri/Cargo.toml` if you change `src-tauri/icloud/Info.plist`. |
| Xcode: the profile “doesn't include the iCloud capability” | Repeat part 1 for the App ID, then select **Try Again** under Signing & Capabilities. |
| The Mac app won't open | The profile, certificate or this Mac don't match. Generate the profile again with all three, then rebuild. |

**A device you no longer have.** Its file does no harm. You can delete it from the GitDash folder.

**A lost passphrase.** Nothing can read the files without it, but each device still has its own data. Turn off iCloud on every device, delete the files in the GitDash folder, then turn it on again with a new passphrase.

## What has been tested

The merge logic, encryption, settings and scripts have automated tests or were run against stand-ins for iCloud and Apple's tools. The native code compiles for iOS and macOS. No signed build has run against real iCloud yet, so treat the first sync between two devices as a test. Copy anything you can't afford to lose somewhere else first.
