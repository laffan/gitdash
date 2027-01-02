mod icloud;
mod luna;
mod storage;
mod sync_file;
use keyring::{Entry, Error};

fn credential(name: &str) -> Result<Entry, String> {
    Entry::new("io.natelaffan.gitdash", name).map_err(storage_error)
}

fn storage_error(_: Error) -> String {
    "Cannot access the system credential store. Check that it is unlocked.".into()
}

#[tauri::command]
async fn load_token() -> Result<Option<String>, String> {
    read_secret("github")
}
fn read_secret(name: &str) -> Result<Option<String>, String> {
    match credential(name)?.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(Error::NoEntry) => Ok(None),
        Err(err) => Err(storage_error(err)),
    }
}

#[tauri::command]
async fn save_token(token: Option<String>) -> Result<(), String> {
    store_secret("github", token)
}
fn store_secret(name: &str, token: Option<String>) -> Result<(), String> {
    let entry = credential(name)?;
    match token {
        Some(value) => entry.set_password(&value).map_err(storage_error),
        None => match entry.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(err) => Err(storage_error(err)),
        },
    }
}

/// Have iOS match a theme chosen in GitDash. Otherwise the clock and battery
/// are drawn for the system's theme and can vanish into the page.
#[tauri::command]
fn set_appearance(window: tauri::WebviewWindow, theme: Option<tauri::Theme>) {
    #[cfg(target_os = "ios")]
    let _ = window.with_webview(move |webview| {
        use objc2_ui_kit::{UIUserInterfaceStyle, UIViewController};
        let style = match theme {
            Some(tauri::Theme::Dark) => UIUserInterfaceStyle::Dark,
            Some(_) => UIUserInterfaceStyle::Light,
            None => UIUserInterfaceStyle::Unspecified,
        };
        let controller = webview.view_controller().cast::<UIViewController>();
        if let Some(controller) = unsafe { controller.as_ref() } {
            match controller.view().and_then(|view| view.window()) {
                Some(window) => window.setOverrideUserInterfaceStyle(style),
                None => controller.setOverrideUserInterfaceStyle(style),
            }
        }
    });
    #[cfg(not(target_os = "ios"))]
    let _ = (window, theme);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            luna::has_openai_key,
            luna::save_openai_key,
            luna::test_openai_key,
            luna::list_models,
            luna::copy_key,
            luna::select_icon,
            load_token,
            save_token,
            set_appearance,
            icloud::sync_support,
            icloud::read_icloud,
            icloud::write_icloud,
            storage::device_key,
            storage::choose_folder,
            storage::read_sync,
            storage::write_sync
        ])
        .run(tauri::generate_context!())
        .expect("failed to run GitDash");
}
