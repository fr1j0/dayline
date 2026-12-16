mod token;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            token::token_get,
            token::token_exists,
            token::token_save,
            token::token_delete,
            token::token_from_gh_cli
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
