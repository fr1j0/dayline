use std::process::Command;

const SERVICE: &str = "dayline";
const ACCOUNT: &str = "github";
const GH_PATHS: [&str; 2] = ["/opt/homebrew/bin/gh", "/usr/local/bin/gh"];

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, ACCOUNT).map_err(|_| "Keychain is unavailable".to_string())
}

/// Trims `gh auth token` output; empty output is an error.
pub fn parse_gh_output(out: &str) -> Result<String, String> {
    let token = out.trim();
    if token.is_empty() {
        Err("gh returned no token".to_string())
    } else {
        Ok(token.to_string())
    }
}

#[tauri::command]
pub fn token_get() -> Option<String> {
    entry().ok()?.get_password().ok()
}

#[tauri::command]
pub fn token_save(token: String) -> Result<(), String> {
    entry()?
        .set_password(token.trim())
        .map_err(|_| "Could not save the token to the Keychain".to_string())
}

#[tauri::command]
pub fn token_delete() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("Could not remove the token from the Keychain".to_string()),
    }
}

/// The app's PATH is minimal, so gh is looked up at its usual install paths.
/// Errors never carry command output, which could contain a token.
#[tauri::command]
pub fn token_from_gh_cli() -> Result<String, String> {
    for path in GH_PATHS {
        if !std::path::Path::new(path).exists() {
            continue;
        }
        let Ok(output) = Command::new(path).args(["auth", "token"]).output() else {
            continue;
        };
        if !output.status.success() {
            return Err("gh is not signed in. Run gh auth login.".to_string());
        }
        return parse_gh_output(&String::from_utf8_lossy(&output.stdout));
    }
    Err("GitHub CLI (gh) was not found".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trims_gh_output() {
        assert_eq!(parse_gh_output("gho_abc\n"), Ok("gho_abc".to_string()));
    }

    #[test]
    fn empty_output_is_an_error() {
        assert!(parse_gh_output("").is_err());
        assert!(parse_gh_output(" \n").is_err());
    }
}
