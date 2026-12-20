use std::io::Write;
use std::process::{Command, Stdio};

const SERVICE: &str = "dayline";
const ACCOUNT: &str = "github";
const GH_PATHS: [&str; 2] = ["/opt/homebrew/bin/gh", "/usr/local/bin/gh"];

// The token is kept through Apple's own `security` tool, as GitHub's gh does, never by Dayline itself. The Keychain
// asks before handing a secret to a program it has not been told to trust, and it recognises Dayline only by the
// exact build, so every update asked again. `security` stays the same program across every update, so once trusted
// it stays trusted. An item `security` creates trusts only `security`; one Dayline made before asks one last time.
const SECURITY: &str = "/usr/bin/security";
/// `security`'s exit code when there is no such item.
pub const NOT_FOUND: i32 = 44;

/// The line `security -i` reads to store the token: the token goes in on stdin, never in a command line other
/// programs can see. GitHub tokens are letters, digits and underscores, and anything else is refused, so nothing in
/// the token can change what the line does.
pub fn save_line(token: &str) -> Result<String, String> {
    let token = token.trim();
    if token.is_empty() || !token.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("That is not a GitHub token".to_string());
    }
    Ok(format!("add-generic-password -U -s {SERVICE} -a {ACCOUNT} -w {token}\n"))
}

/// What `security find-generic-password -w` returned: the token, `None` when there is none, or an error.
pub fn read_outcome(code: Option<i32>, stdout: &[u8]) -> Result<Option<String>, String> {
    match code {
        Some(0) => {
            let token = String::from_utf8_lossy(stdout).trim().to_string();
            Ok(if token.is_empty() { None } else { Some(token) })
        }
        Some(NOT_FOUND) => Ok(None),
        _ => Err("Could not read the Keychain".to_string()),
    }
}

/// What `security delete-generic-password` returned; no item to delete is fine.
pub fn delete_outcome(code: Option<i32>) -> Result<(), String> {
    match code {
        Some(0) | Some(NOT_FOUND) => Ok(()),
        _ => Err("Could not remove the token from the Keychain".to_string()),
    }
}

fn read() -> Result<Option<String>, String> {
    let out = Command::new(SECURITY)
        .args(["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"])
        .stderr(Stdio::null())
        .output()
        .map_err(|_| "Keychain is unavailable".to_string())?;
    read_outcome(out.status.code(), &out.stdout)
}

/// Stores the token, then reads it back: `security -i` can end well even when the line inside it failed.
fn save(token: &str) -> Result<(), String> {
    let failed = || "Could not save the token to the Keychain".to_string();
    let line = save_line(token)?;
    let mut child = Command::new(SECURITY)
        .arg("-i")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| failed())?;
    child.stdin.take().ok_or_else(failed)?.write_all(line.as_bytes()).map_err(|_| failed())?;
    child.wait().map_err(|_| failed())?;
    match read() {
        Ok(Some(saved)) if saved == token.trim() => Ok(()),
        _ => Err(failed()),
    }
}

fn delete() -> Result<(), String> {
    let status = Command::new(SECURITY)
        .args(["delete-generic-password", "-s", SERVICE, "-a", ACCOUNT])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|_| "Keychain is unavailable".to_string())?;
    delete_outcome(status.code())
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

/// `Ok(None)` means signed out; any other Keychain failure is an error, so the
/// UI does not mistake it for signed out.
#[tauri::command(async)]
pub fn token_get() -> Result<Option<String>, String> {
    read()
}

/// Tells the page whether it is signed in without reading the token into it.
#[tauri::command(async)]
pub fn token_exists() -> Result<bool, String> {
    token_get().map(|t| t.is_some())
}

#[tauri::command(async)]
pub fn token_save(token: String) -> Result<(), String> {
    save(&token)
}

#[tauri::command(async)]
pub fn token_delete() -> Result<(), String> {
    delete()
}

/// The app's PATH is minimal, so gh is looked up at its usual install paths.
/// Errors never carry command output, which could contain a token.
#[tauri::command(async)]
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
    fn save_line_stores_the_token_through_security() {
        assert_eq!(
            save_line(" ghp_abc123\n"),
            Ok("add-generic-password -U -s dayline -a github -w ghp_abc123\n".to_string())
        );
        assert!(save_line("github_pat_11AB_cd").is_ok());
    }

    #[test]
    fn save_line_refuses_what_is_not_a_token() {
        for bad in ["", "  ", "ghp_a b", "ghp_a'b", "ghp_a\nb", "ghp_a;rm", "gh\"p"] {
            assert!(save_line(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn a_found_token_is_read_trimmed() {
        assert_eq!(read_outcome(Some(0), b"ghp_abc\n"), Ok(Some("ghp_abc".to_string())));
    }

    #[test]
    fn no_item_or_an_empty_one_reads_as_signed_out() {
        assert_eq!(read_outcome(Some(NOT_FOUND), b""), Ok(None));
        assert_eq!(read_outcome(Some(0), b"\n"), Ok(None));
    }

    #[test]
    fn any_other_failure_reading_is_an_error() {
        assert!(read_outcome(Some(51), b"").is_err());
        assert!(read_outcome(Some(128), b"").is_err());
        assert!(read_outcome(None, b"").is_err());
    }

    #[test]
    fn deleting_a_missing_item_is_fine() {
        assert_eq!(delete_outcome(Some(0)), Ok(()));
        assert_eq!(delete_outcome(Some(NOT_FOUND)), Ok(()));
        assert!(delete_outcome(Some(51)).is_err());
        assert!(delete_outcome(None).is_err());
    }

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
