//! GitDash's iCloud container. Each device writes one encrypted file of its
//! own and reads everyone else's, so iCloud never has to choose between two
//! versions of the same file. src/merge.ts puts them together.
//!
//! Asking for the container can take a while, so none of this may run on the
//! main thread. The commands are async for that reason.

use super::sync_file;
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[path = "icloud_apple.rs"]
mod apple;
#[cfg(not(any(target_os = "macos", target_os = "ios")))]
#[path = "icloud_other.rs"]
mod apple;

// Also named in icloud/*.plist. tests/apple.test.mjs checks that they agree.
#[cfg(any(target_os = "macos", target_os = "ios"))]
const CONTAINER: &str = "iCloud.io.natelaffan.gitdash";

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Availability {
    /// Not an Apple system.
    #[cfg_attr(any(target_os = "macos", target_os = "ios"), allow(dead_code))]
    Unavailable,
    /// A build without the iCloud entitlement.
    #[cfg_attr(not(any(target_os = "macos", target_os = "ios")), allow(dead_code))]
    Unsigned,
    /// Signed out, or iCloud Drive is off for GitDash.
    #[cfg_attr(not(any(target_os = "macos", target_os = "ios")), allow(dead_code))]
    Off,
    #[cfg_attr(not(any(target_os = "macos", target_os = "ios")), allow(dead_code))]
    Ready,
}

#[derive(Serialize)]
pub struct Support {
    icloud: Availability,
    folders: bool,
    /// Tells this hardware from a device that was restored from its backup.
    host: String,
}

#[tauri::command]
pub async fn sync_support(app: AppHandle) -> Support {
    Support {
        icloud: apple::availability(),
        folders: cfg!(desktop),
        host: apple::host(&app).unwrap_or_default(),
    }
}

#[derive(Serialize, Default, Debug)]
pub struct Found {
    /// Contents by device.
    files: BTreeMap<String, String>,
    /// Files that iCloud has listed but not delivered in their latest version.
    waiting: usize,
    /// Whether iCloud has this device's file. None when it won't say.
    uploaded: Option<bool>,
    /// Why it doesn't, in the system's words.
    problem: Option<String>,
}

fn folder() -> Result<PathBuf, String> {
    if apple::availability() != Availability::Ready {
        return Err("iCloud Drive is not available to GitDash. Check that you are signed in and that it is on for GitDash.".into());
    }
    let container = apple::container().ok_or("iCloud Drive is not available to GitDash.")?;
    // Only files under Documents appear in iCloud Drive.
    Ok(container.join("Documents"))
}

#[tauri::command]
pub async fn read_icloud(app: AppHandle, account: u64, device: String) -> Result<Found, String> {
    apple::watch(&app);
    collect(&folder()?, account, &device)
}

#[tauri::command]
pub async fn write_icloud(account: u64, device: String, contents: String) -> Result<(), String> {
    store(&folder()?, account, &device, &contents)
}

fn file_name(account: u64, device: &str) -> Result<String, String> {
    if device.is_empty() || !device.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return Err("Invalid device ID.".into());
    }
    Ok(format!("gitdash-{account}-{device}.json"))
}

fn store(folder: &Path, account: u64, device: &str, contents: &str) -> Result<(), String> {
    let name = file_name(account, device)?;
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    sync_file::stage(folder, contents)?
        .persist(folder.join(name))
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn collect(folder: &Path, account: u64, device: &str) -> Result<Found, String> {
    let mut found = Found::default();
    let entries = match std::fs::read_dir(folder) {
        Ok(entries) => entries,
        // Nothing has been synced yet.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(found),
        Err(e) => return Err(e.to_string()),
    };
    let prefix = format!("gitdash-{account}-");
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        // Before iOS 17 and macOS 14, a file that isn't here is listed as
        // .name.icloud.
        let missing = name.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud"));
        let name = missing.unwrap_or(&name);
        let Some(owner) = name.strip_prefix(&prefix).and_then(|n| n.strip_suffix(".json")) else {
            continue;
        };
        if file_name(account, owner).is_err() {
            continue;
        }
        let path = folder.join(name);
        // Reading a file whose contents aren't here would block until they are.
        let here = missing.is_none() && entry.metadata().is_ok_and(|m| !apple::is_dataless(&m));
        if owner == device {
            found.uploaded = apple::is_uploaded(&path);
            found.problem = apple::upload_error(&path);
        }
        if !here || !apple::is_current(&path) {
            apple::start_download(&path);
            found.waiting += 1;
        }
        if !here {
            continue;
        }
        // An older version is still worth reading. The next one only adds to it.
        if let Ok(Some(contents)) = sync_file::read(&path) {
            found.files.insert(owner.to_owned(), contents);
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn devices_find_each_other_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        // The folder doesn't exist until the first device writes to it.
        let folder = dir.path().join("Documents");
        assert!(collect(&folder, 42, "mac").unwrap().files.is_empty());
        store(&folder, 42, "mac", "one").unwrap();
        store(&folder, 42, "phone", "two").unwrap();
        store(&folder, 42, "mac", "three").unwrap();
        store(&folder, 7, "mac", "another account").unwrap();
        for other in ["gitdash-42.json", "gitdash-42-mac 2.json", "gitdash-42-.json", "notes.txt"] {
            std::fs::write(folder.join(other), "not a device's file").unwrap();
        }
        std::fs::write(folder.join(".gitdash-42-pad.json.icloud"), "placeholder").unwrap();
        let found = collect(&folder, 42, "mac").unwrap();
        let files: Vec<_> = found.files.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
        assert_eq!(files, [("mac", "three"), ("phone", "two")]);
        assert_eq!(found.waiting, 1);
        assert!(store(&folder, 42, "../mac", "").is_err());
        assert!(store(&folder, 42, "", "").is_err());
    }
}
