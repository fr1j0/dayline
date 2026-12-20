// Declaring the app's commands gives each one a permission (allow-token-get and so on),
// so the dropdown's capability lists exactly the commands it may call.
const COMMANDS: &[&str] = &[
    "token_get",
    "token_exists",
    "token_save",
    "token_delete",
    "token_from_gh_cli",
    "tray_set_attention",
    "dropdown_set_size",
    "dropdown_resized",
    "dropdown_set_pinned",
    "dropdown_show",
    "app_quit",
    "app_restart",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
