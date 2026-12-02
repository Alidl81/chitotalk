#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "windows")]
mod matrix_storage_key;

#[tauri::command]
fn get_matrix_storage_key(
    window: tauri::WebviewWindow,
    database_prefix: String,
) -> Result<Vec<u8>, String> {
    verify_storage_key_caller(&window)?;
    #[cfg(target_os = "windows")]
    {
        use tauri::Manager;
        matrix_storage_key::load_or_create(window.app_handle(), &database_prefix)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = database_prefix;
        Err("The protected Matrix storage key is available only on Windows.".into())
    }
}

#[tauri::command]
fn delete_matrix_storage_key(
    window: tauri::WebviewWindow,
    database_prefix: String,
) -> Result<(), String> {
    verify_storage_key_caller(&window)?;
    #[cfg(target_os = "windows")]
    {
        use tauri::Manager;
        matrix_storage_key::delete(window.app_handle(), &database_prefix)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = database_prefix;
        Err("The protected Matrix storage key is available only on Windows.".into())
    }
}

fn verify_storage_key_caller(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("The Matrix storage key is only available to the main window.".into());
    }

    let origin = window
        .url()
        .map_err(|error| format!("Could not verify the app window origin: {error}"))?;
    let trusted_origin = (origin.scheme() == "https"
        && origin.host_str() == Some("tauri.localhost")
        && origin.port().is_none())
        || (origin.scheme() == "http"
            && origin.host_str() == Some("localhost")
            && origin.port() == Some(5173));
    if !trusted_origin {
        return Err("The Matrix storage key is unavailable to remote pages.".into());
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_matrix_storage_key,
            delete_matrix_storage_key
        ])
        // The frontend calls getUserMedia only after the user explicitly enables
        // the microphone. Other webview permissions remain at the platform default.
        .on_permission_request(|_, kind| match kind {
            tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
            _ => tauri::webview::PermissionResponse::Default,
        })
        .run(tauri::generate_context!())
        .expect("failed to run ChitoTalk");
}
