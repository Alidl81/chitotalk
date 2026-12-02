use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};

use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};
use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, HANDLE};
use windows_sys::Win32::Security::Cryptography::{
    BCryptGenRandom, CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB,
    BCRYPT_USE_SYSTEM_PREFERRED_RNG, CRYPTPROTECT_UI_FORBIDDEN,
};
use windows_sys::Win32::System::Threading::{
    CreateMutexW, ReleaseMutex, WaitForSingleObject, INFINITE,
};

const STORAGE_KEY_BYTES: usize = 32;
const MAX_PROTECTED_KEY_BYTES: u64 = 16 * 1024;
const MUTEX_NAME: &str = r"Local\ir.chitoproject.chitotalk.matrix-storage-key.v1";
const STORAGE_DIRECTORY: &str = "matrix-crypto";
// windows-sys 0.61 no longer re-exports these wait-result constants from the
// Threading module. They are stable Win32 values from WaitForSingleObject.
const WAIT_OBJECT_0: u32 = 0x0000_0000;
const WAIT_ABANDONED: u32 = 0x0000_0080;
const WAIT_FAILED: u32 = 0xFFFF_FFFF;

struct NamedMutex {
    handle: HANDLE,
    acquired: bool,
}

impl NamedMutex {
    fn acquire() -> Result<Self, String> {
        let name = MUTEX_NAME
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect::<Vec<_>>();
        let handle = unsafe { CreateMutexW(null(), 0, name.as_ptr()) };
        if handle.is_null() {
            return Err(format!(
                "Could not create the storage-key lock: {}",
                std::io::Error::last_os_error()
            ));
        }

        match unsafe { WaitForSingleObject(handle, INFINITE) } {
            WAIT_OBJECT_0 | WAIT_ABANDONED => Ok(Self { handle, acquired: true }),
            WAIT_FAILED => {
                let error = std::io::Error::last_os_error();
                unsafe {
                    CloseHandle(handle);
                }
                Err(format!("Could not acquire the storage-key lock: {error}"))
            }
            status => {
                unsafe {
                    CloseHandle(handle);
                }
                Err(format!("Could not acquire the storage-key lock (status {status})."))
            }
        }
    }
}

impl Drop for NamedMutex {
    fn drop(&mut self) {
        if self.acquired {
            unsafe {
                ReleaseMutex(self.handle);
                CloseHandle(self.handle);
            }
        }
    }
}

struct DpapiOutput(CRYPT_INTEGER_BLOB);

impl DpapiOutput {
    fn empty() -> Self {
        Self(CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: null_mut(),
        })
    }

    fn copy_bytes(&self) -> Result<Vec<u8>, String> {
        if self.0.pbData.is_null() || self.0.cbData == 0 {
            return Err("Windows returned an empty protected storage key.".into());
        }
        let bytes = unsafe { std::slice::from_raw_parts(self.0.pbData, self.0.cbData as usize) };
        Ok(bytes.to_vec())
    }
}

impl Drop for DpapiOutput {
    fn drop(&mut self) {
        if !self.0.pbData.is_null() {
            unsafe {
                // The unprotect result contains the plaintext key. Clear the
                // DPAPI-owned buffer before releasing it with LocalFree.
                std::ptr::write_bytes(self.0.pbData, 0, self.0.cbData as usize);
                LocalFree(self.0.pbData.cast());
            }
        }
    }
}

pub(super) fn load_or_create(app: &AppHandle, database_prefix: &str) -> Result<Vec<u8>, String> {
    let (_data_dir, key_path, temp_path) = storage_paths(app, database_prefix)?;

    // Serialize access across multiple app processes. A single key must be
    // used for every initialization of this Matrix IndexedDB store.
    let _lock = NamedMutex::acquire()?;

    match fs::metadata(&key_path) {
        Ok(metadata) => {
            if metadata.len() == 0 || metadata.len() > MAX_PROTECTED_KEY_BYTES {
                return Err(
                    "The protected Matrix storage key file is invalid; it was not replaced."
                        .into(),
                );
            }
            let protected = fs::read(&key_path)
                .map_err(|error| format!("Could not read the protected Matrix storage key: {error}"))?;
            unprotect_key(&protected)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            create_key(&temp_path, &key_path)
        }
        Err(error) => Err(format!("Could not inspect the protected Matrix storage key: {error}")),
    }
}

pub(super) fn delete(app: &AppHandle, database_prefix: &str) -> Result<(), String> {
    let (_data_dir, key_path, temp_path) = storage_paths(app, database_prefix)?;
    let _lock = NamedMutex::acquire()?;

    remove_key_file(&key_path)?;
    remove_key_file(&temp_path)?;
    Ok(())
}

fn storage_paths(
    app: &AppHandle,
    database_prefix: &str,
) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    if database_prefix.is_empty() || database_prefix.len() > 4096 {
        return Err("The Matrix crypto database prefix is invalid.".into());
    }
    let data_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("Could not resolve the per-user app data directory: {error}"))?
        .join(STORAGE_DIRECTORY);
    fs::create_dir_all(&data_dir)
        .map_err(|error| format!("Could not create the local crypto-key directory: {error}"))?;

    // Hash the prefix so filenames do not disclose the server or Matrix user.
    let digest = Sha256::digest(database_prefix.as_bytes());
    let filename = digest
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let key_path = data_dir.join(format!("{filename}.dpapi"));
    let temp_path = data_dir.join(format!("{filename}.dpapi.tmp"));
    Ok((data_dir, key_path, temp_path))
}

fn remove_key_file(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("Could not remove a local Matrix key file: {error}")),
    }
}

fn create_key(temp_path: &Path, key_path: &Path) -> Result<Vec<u8>, String> {
    let mut key = [0u8; STORAGE_KEY_BYTES];
    let status = unsafe {
        BCryptGenRandom(
            null_mut(),
            key.as_mut_ptr(),
            key.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status != 0 {
        return Err(format!(
            "Windows could not generate the Matrix storage key (NTSTATUS 0x{:08X}).",
            status as u32
        ));
    }

    let protected = protect_key(&key)?;
    let mut temp_file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(temp_path)
        .map_err(|error| format!("Could not create the protected Matrix storage key file: {error}"))?;
    temp_file
        .write_all(&protected)
        .and_then(|()| temp_file.sync_all())
        .map_err(|error| format!("Could not save the protected Matrix storage key: {error}"))?;
    drop(temp_file);
    fs::rename(temp_path, key_path)
        .map_err(|error| format!("Could not publish the protected Matrix storage key: {error}"))?;

    Ok(key.to_vec())
}

fn protect_key(key: &[u8; STORAGE_KEY_BYTES]) -> Result<Vec<u8>, String> {
    let input = CRYPT_INTEGER_BLOB { cbData: key.len() as u32, pbData: key.as_ptr() as *mut u8 };
    let mut output = DpapiOutput::empty();

    // No CRYPTPROTECT_LOCAL_MACHINE flag is set: DPAPI uses CurrentUser scope.
    let success = unsafe {
        CryptProtectData(
            &input,
            null(),
            null(),
            null(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output.0,
        )
    };
    if success == 0 {
        return Err(format!(
            "Windows could not protect the Matrix storage key: {}",
            std::io::Error::last_os_error()
        ));
    }
    output.copy_bytes()
}

fn unprotect_key(protected: &[u8]) -> Result<Vec<u8>, String> {
    if protected.len() > MAX_PROTECTED_KEY_BYTES as usize {
        return Err("The protected Matrix storage key file is too large; it was not replaced.".into());
    }
    let input = CRYPT_INTEGER_BLOB { cbData: protected.len() as u32, pbData: protected.as_ptr() as *mut u8 };
    let mut output = DpapiOutput::empty();
    let success = unsafe {
        CryptUnprotectData(
            &input,
            null_mut(),
            null(),
            null(),
            null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output.0,
        )
    };
    if success == 0 {
        return Err(format!(
            "Windows could not unlock the Matrix storage key. The key file was not replaced: {}",
            std::io::Error::last_os_error()
        ));
    }

    let key = output.copy_bytes()?;
    if key.len() != STORAGE_KEY_BYTES {
        return Err("The protected Matrix storage key has the wrong length; it was not replaced.".into());
    }
    Ok(key)
}
