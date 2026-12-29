//! What the system knows about the container and the files in it.

use super::{Availability, CONTAINER};
use block2::RcBlock;
use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::AnyObject;
use objc2_foundation::*;
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::ptr::NonNull;
use std::sync::{Mutex, Once};
use tauri::{AppHandle, Emitter};

/// Whether this build was made with icloud/Info.plist, which goes with the
/// entitlements.
fn build_has_container() -> bool {
    NSBundle::mainBundle()
        .objectForInfoDictionaryKey(&NSString::from_str("NSUbiquitousContainers"))
        .is_some()
}

/// A Mac build that isn't signed for iCloud, such as `tauri dev`, can still use
/// the folder iCloud Drive keeps for the container once a signed build, on any
/// device, has made one. Never create it here: iCloud would know nothing of it.
#[cfg(target_os = "macos")]
fn unsigned_folder() -> Option<PathBuf> {
    let folder = PathBuf::from(std::env::var_os("HOME")?)
        .join("Library/Mobile Documents")
        .join(CONTAINER.replace('.', "~"));
    std::fs::read_dir(&folder).ok().map(|_| folder)
}
#[cfg(target_os = "ios")]
fn unsigned_folder() -> Option<PathBuf> {
    None
}

/// Asking also lets this process into the container. Remember only success,
/// because iCloud can be turned on while GitDash runs.
pub fn container() -> Option<PathBuf> {
    static FOUND: Mutex<Option<PathBuf>> = Mutex::new(None);
    let mut found = FOUND.lock().unwrap_or_else(|e| e.into_inner());
    if found.is_none() {
        *found = if build_has_container() {
            autoreleasepool(|_| {
                NSFileManager::defaultManager()
                    .URLForUbiquityContainerIdentifier(Some(&NSString::from_str(CONTAINER)))
                    .and_then(|url| url.path())
                    .map(|path| PathBuf::from(path.to_string()))
            })
        } else {
            unsigned_folder()
        };
    }
    found.clone()
}

pub fn availability() -> Availability {
    let signed = build_has_container();
    let signed_in = || NSFileManager::defaultManager().ubiquityIdentityToken().is_some();
    if signed && (!signed_in() || container().is_none()) {
        Availability::Off
    } else if container().is_some() {
        Availability::Ready
    } else {
        Availability::Unsigned
    }
}

#[cfg(target_os = "ios")]
pub fn host(app: &AppHandle) -> Option<String> {
    let (send, receive) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let id = objc2::MainThreadMarker::new()
            .and_then(|main| objc2_ui_kit::UIDevice::currentDevice(main).identifierForVendor())
            .map(|id| id.UUIDString().to_string());
        let _ = send.send(id);
    })
    .ok()?;
    receive.recv().ok()?
}
#[cfg(target_os = "macos")]
pub fn host(_app: &AppHandle) -> Option<String> {
    extern "C" {
        // <unistd.h>. The second argument is a struct timespec.
        fn gethostuuid(id: *mut u8, wait: *const [i64; 2]) -> i32;
    }
    let mut id = [0u8; 16];
    let wait = [1i64, 0];
    (unsafe { gethostuuid(id.as_mut_ptr(), &wait) } == 0)
        .then(|| id.iter().map(|byte| format!("{byte:02x}")).collect())
}

/// Emit `icloud-changed` when a device's file arrives or changes. The query
/// also keeps iCloud delivering while the app is open. There is no folder
/// watcher on iOS.
pub fn watch(app: &AppHandle) {
    static STARTED: Once = Once::new();
    STARTED.call_once(|| {
        let handle = app.clone();
        // A query reports to the run loop of the thread that starts it.
        let _ = app.run_on_main_thread(move || {
            // Without news GitDash still checks every 30 seconds, so a refused
            // query must not take the app down.
            let _ = objc2::exception::catch(AssertUnwindSafe(|| unsafe { start_query(handle) }));
        });
    });
}

unsafe fn start_query(app: AppHandle) {
    let query = NSMetadataQuery::new();
    query.setSearchScopes(&NSArray::from_slice(&[
        NSMetadataQueryUbiquitousDocumentsScope as &AnyObject
    ]));
    query.setPredicate(Some(&NSPredicate::predicateWithFormat_argumentArray(
        &NSString::from_str("%K LIKE 'gitdash-*.json'"),
        Some(&NSArray::from_slice(&[NSMetadataItemFSNameKey as &AnyObject])),
    )));
    let changed = RcBlock::new(move |_: NonNull<NSNotification>| {
        let _ = app.emit("icloud-changed", ());
    });
    for name in [
        NSMetadataQueryDidFinishGatheringNotification,
        NSMetadataQueryDidUpdateNotification,
    ] {
        // Both run for as long as GitDash does, so nothing removes them.
        std::mem::forget(
            NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
                Some(name),
                Some(&query),
                None,
                &changed,
            ),
        );
    }
    query.startQuery();
    std::mem::forget(query);
}

/// SF_DATALESS in <sys/stat.h>: the file is listed but its bytes aren't here.
pub fn is_dataless(meta: &std::fs::Metadata) -> bool {
    #[cfg(target_os = "ios")]
    use std::os::ios::fs::MetadataExt;
    #[cfg(target_os = "macos")]
    use std::os::macos::fs::MetadataExt;
    meta.st_flags() & 0x4000_0000 != 0
}

fn url(file: &Path) -> Retained<NSURL> {
    NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy()))
}

fn about(file: &Path, key: &NSURLResourceKey) -> Option<Retained<AnyObject>> {
    let mut value = None;
    unsafe { url(file).getResourceValue_forKey_error(&mut value, key) }.ok()?;
    value
}

/// Is what is here the newest version iCloud has told this device about?
pub fn is_current(file: &Path) -> bool {
    autoreleasepool(|_| unsafe {
        about(file, NSURLUbiquitousItemDownloadingStatusKey)
            .and_then(|status| status.downcast::<NSString>().ok())
            // Not one of iCloud's files, so there is nothing to wait for.
            .is_none_or(|status| &*status == NSURLUbiquitousItemDownloadingStatusCurrent)
    })
}

pub fn is_uploaded(file: &Path) -> Option<bool> {
    autoreleasepool(|_| {
        about(file, unsafe { NSURLUbiquitousItemIsUploadedKey })
            .and_then(|value| value.downcast::<NSNumber>().ok())
            .map(|value| value.boolValue())
    })
}

pub fn upload_error(file: &Path) -> Option<String> {
    autoreleasepool(|_| {
        about(file, unsafe { NSURLUbiquitousItemUploadingErrorKey })
            .and_then(|value| value.downcast::<NSError>().ok())
            .map(|error| error.localizedDescription().to_string())
    })
}

pub fn start_download(file: &Path) {
    autoreleasepool(|_| {
        let _ = NSFileManager::defaultManager().startDownloadingUbiquitousItemAtURL_error(&url(file));
    })
}
