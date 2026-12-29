use std::fs::File;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
const LIMIT: u64 = 4 * 1024 * 1024;

fn path(folder: &Path, account: u64) -> Result<PathBuf, String> {
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("Sync folder unavailable. Check your cloud drive.".into());
    }
    Ok(folder.join(format!("gitdash-{account}.json")))
}

pub fn read(path: &Path) -> Result<Option<String>, String> {
    let file = match File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let mut data = String::new();
    file.take(LIMIT + 1)
        .read_to_string(&mut data)
        .map_err(|e| e.to_string())?;
    if data.len() as u64 > LIMIT {
        return Err("Sync file exceeds 4 MiB.".into());
    }
    Ok(Some(data))
}

pub fn read_sync(folder: PathBuf, account: u64) -> Result<Option<String>, String> {
    read(&path(&folder, account)?)
}

/// Write everything beside its destination, so that readers never see a part.
pub fn stage(folder: &Path, contents: &str) -> Result<tempfile::NamedTempFile, String> {
    if contents.len() as u64 > LIMIT {
        return Err("Sync file exceeds 4 MiB.".into());
    }
    let mut tmp = tempfile::NamedTempFile::new_in(folder).map_err(|e| e.to_string())?;
    tmp.write_all(contents.as_bytes())
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    Ok(tmp)
}

pub fn write_sync(
    folder: PathBuf,
    account: u64,
    expected: Option<String>,
    contents: String,
) -> Result<(), String> {
    let dest = path(&folder, account)?;
    let tmp = stage(&folder, &contents)?;
    // Check again after staging so a stale review cannot replace a newer version.
    if read(&dest)? != expected {
        return Err("File changed again. Check for changes and review the latest version.".into());
    }
    if expected.is_some() {
        tmp.persist(dest)
    } else {
        tmp.persist_noclobber(dest)
    }
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_replace_and_reject_stale_writes() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().to_path_buf();
        let write = |expected: Option<&str>, value: &str| {
            write_sync(
                folder.clone(),
                42,
                expected.map(String::from),
                value.to_owned(),
            )
        };
        assert_eq!(read_sync(folder.clone(), 42).unwrap(), None);
        write(None, "original").unwrap();
        assert!(write(None, "duplicate").is_err());
        write(Some("original"), "updated").unwrap();
        assert!(write(Some("original"), "stale").is_err());
        assert_eq!(
            read_sync(folder.clone(), 42).unwrap().as_deref(),
            Some("updated")
        );
        assert_eq!(read_sync(folder.clone(), 43).unwrap(), None);
        assert_eq!(folder.read_dir().unwrap().count(), 1);
    }
}
