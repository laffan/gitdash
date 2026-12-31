use keyring::{Entry, Error};
use std::path::PathBuf;
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
pub async fn device_key(account: u64, candidate: Option<String>) -> Result<String, String> {
    let entry = Entry::new("io.natelaffan.gitdash", &format!("local-{account}"))
        .map_err(super::storage_error)?;
    match entry.get_password() {
        Ok(key) => Ok(key),
        Err(Error::NoEntry) => {
            let key =
                candidate.ok_or("Unlock the original credential store to access local data.")?;
            entry.set_password(&key).map_err(super::storage_error)?;
            Ok(key)
        }
        Err(e) => Err(super::storage_error(e)),
    }
}

#[cfg(mobile)]
#[tauri::command]
pub async fn choose_folder() -> Result<Option<PathBuf>, String> {
    Err("Choosing a sync folder is only supported on desktop.".into())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn choose_folder(app: tauri::AppHandle) -> Result<Option<PathBuf>, String> {
    app.dialog()
        .file()
        .set_title("Choose a GitDash sync folder")
        .blocking_pick_folder()
        .map(|file| file.into_path().map_err(|e| e.to_string()))
        .transpose()
}

#[tauri::command]
pub async fn read_sync(folder: PathBuf, account: u64) -> Result<Option<String>, String> {
    super::sync_file::read_sync(folder, account)
}

#[tauri::command]
pub async fn write_sync(
    folder: PathBuf,
    account: u64,
    expected: Option<String>,
    contents: String,
) -> Result<(), String> {
    super::sync_file::write_sync(folder, account, expected, contents)
}
