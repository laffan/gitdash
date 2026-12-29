//! iCloud on systems that don't have it.

use super::Availability;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

pub fn availability() -> Availability {
    Availability::Unavailable
}
pub fn container() -> Option<PathBuf> {
    None
}
pub fn host(_app: &AppHandle) -> Option<String> {
    None
}
pub fn watch(_app: &AppHandle) {}
pub fn is_dataless(_meta: &std::fs::Metadata) -> bool {
    false
}
pub fn is_current(_file: &Path) -> bool {
    true
}
pub fn is_uploaded(_file: &Path) -> Option<bool> {
    None
}
pub fn upload_error(_file: &Path) -> Option<String> {
    None
}
pub fn start_download(_file: &Path) {}
