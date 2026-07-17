use std::{
    collections::BTreeMap,
    ffi::OsString,
    path::{Path, PathBuf},
};

use crate::{
    error::{AppError, Result},
    model::VITE_PLUS_HOME_DIR,
    platform::{first_executable, value},
};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ShellKind {
    Zsh,
    Bash,
    Fish,
}

const OPEN: &str = "# >>> nlab-node-env-init vite-plus >>>";
const CLOSE: &str = "# <<< nlab-node-env-init vite-plus <<<";
const UPSTREAM_OPEN: &str = "# Vite+ bin (https://viteplus.dev)";

pub fn vite_block(shell: ShellKind) -> String {
    match shell {
        ShellKind::Fish => format!(
            "{OPEN}\nset -q VP_HOME; or set -gx VP_HOME \"$HOME/{VITE_PLUS_HOME_DIR}\"\ntest -s \"$VP_HOME/env.fish\"; and source \"$VP_HOME/env.fish\"\n{CLOSE}"
        ),
        ShellKind::Zsh | ShellKind::Bash => format!(
            "{OPEN}\nexport VP_HOME=\"${{VP_HOME:-$HOME/{VITE_PLUS_HOME_DIR}}}\"\n[ -s \"$VP_HOME/env\" ] && . \"$VP_HOME/env\"\n{CLOSE}"
        ),
    }
}

pub fn upsert_vite_block_last(content: &str, shell: ShellKind) -> String {
    let without_block = remove_vite_loaders(content);
    let without = without_block.trim_end();
    let block = vite_block(shell);
    if without.is_empty() {
        format!("{block}\n")
    } else {
        format!("{without}\n\n{block}\n")
    }
}

pub fn reconcile_vite_loader(content: &str, shell: ShellKind, enabled: bool) -> String {
    if enabled {
        upsert_vite_block_last(content, shell)
    } else {
        let next = remove_vite_loaders(content);
        if next.is_empty() {
            next
        } else {
            next.trim_end().to_owned() + "\n"
        }
    }
}

pub fn remove_vite_loaders(content: &str) -> String {
    let without_block = remove_marker_block(content);
    let lines = without_block.lines().collect::<Vec<_>>();
    let mut result = Vec::new();
    let mut index = 0;
    while index < lines.len() {
        let line = lines[index];
        let trimmed = line.trim();
        if trimmed == UPSTREAM_OPEN
            && lines
                .get(index + 1)
                .is_some_and(|next| is_vite_source_line(next.trim()))
        {
            index += 2;
            continue;
        }
        if is_vite_source_line(trimmed) {
            index += 1;
            continue;
        }
        result.push(line);
        index += 1;
    }
    result.join("\n")
}

fn is_vite_source_line(line: &str) -> bool {
    let source =
        line.starts_with(". ") || line.starts_with("source ") || line.contains("; and source ");
    source && (line.contains(".vite-plus/env") || line.contains("$VP_HOME/env"))
}

pub fn remove_marker_block(content: &str) -> String {
    let lines = content.lines().collect::<Vec<_>>();
    let mut result = Vec::new();
    let mut skipping = false;
    for line in lines {
        if line.trim() == OPEN {
            skipping = true;
            continue;
        }
        if skipping && line.trim() == CLOSE {
            skipping = false;
            continue;
        }
        if !skipping {
            result.push(line);
        }
    }
    result.join("\n")
}

fn is_legacy_toolchain_line(trimmed: &str) -> bool {
    if trimmed.contains("PROTO_HOME") || trimmed.contains(".proto/") {
        return false;
    }
    trimmed.contains("nvm.sh")
        || trimmed.starts_with("export NVM_DIR=")
        || trimmed.starts_with("set -gx NVM_DIR ")
        || trimmed.starts_with("eval \"$(fnm env")
        || (trimmed.starts_with("fnm env") && trimmed.contains("source"))
        || trimmed.contains("FNM_DIR")
        || trimmed.contains("FNM_MULTISHELL_PATH")
        || trimmed.contains("PNPM_HOME")
        || trimmed.contains("/opt/homebrew/opt/node@")
        || trimmed.contains("/usr/local/opt/node@")
}

fn fish_block_delta(line: &str) -> isize {
    line.split(';').fold(0, |depth, command| {
        let keyword = command.split_whitespace().next().unwrap_or_default();
        match keyword {
            "if" | "for" | "while" | "switch" | "function" | "begin" => depth + 1,
            "end" => depth - 1,
            _ => depth,
        }
    })
}

fn remove_fish_matching_lines(content: &str, should_remove: impl Fn(&str) -> bool) -> String {
    let source = content.lines().collect::<Vec<_>>();
    let mut result = Vec::new();
    let mut index = 0;
    while index < source.len() {
        let line = source[index];
        if !should_remove(line.trim()) {
            result.push(line);
            index += 1;
            continue;
        }

        let mut depth = fish_block_delta(line);
        index += 1;
        while depth > 0 && index < source.len() {
            depth += fish_block_delta(source[index]);
            index += 1;
        }
    }
    result.join("\n")
}

pub fn remove_legacy_toolchain_lines(content: &str, shell: ShellKind) -> String {
    let mut lines = Vec::new();
    let mut skip_nvm_function = false;
    let without_block = remove_vite_loaders(content);
    if shell == ShellKind::Fish {
        return remove_fish_matching_lines(&without_block, is_legacy_toolchain_line)
            .replace("\n\n\n", "\n\n");
    }
    for line in without_block.lines() {
        let trimmed = line.trim();
        if is_legacy_toolchain_line(trimmed) {
            continue;
        }
        if trimmed.starts_with("__nlab_nvm_auto_switch") {
            skip_nvm_function = true;
            continue;
        }
        if skip_nvm_function {
            if trimmed == "}"
                || trimmed.contains("add-zsh-hook")
                || trimmed.starts_with("PROMPT_COMMAND=")
            {
                skip_nvm_function = false;
            }
            continue;
        }
        lines.push(line);
    }
    let joined = lines.join("\n");
    joined.replace("\n\n\n", "\n\n")
}

pub fn cleanup_legacy_toolchain_content(content: &str, shell: ShellKind) -> String {
    upsert_vite_block_last(&remove_legacy_toolchain_lines(content, shell), shell)
}

pub fn remove_pnpm_home_lines(content: &str, shell: ShellKind) -> String {
    let next = if shell == ShellKind::Fish {
        remove_fish_matching_lines(content, |line| line.contains("PNPM_HOME"))
    } else {
        content
            .lines()
            .filter(|line| !line.contains("PNPM_HOME"))
            .collect::<Vec<_>>()
            .join("\n")
    };
    next.trim_end().to_owned() + "\n"
}

pub fn shell_config_paths(home: &Path, zdotdir: Option<&str>) -> Vec<(ShellKind, PathBuf)> {
    let zsh_dir = zdotdir
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .filter(|path| path.is_absolute() && path.starts_with(home))
        .unwrap_or_else(|| home.to_path_buf());
    vec![
        (ShellKind::Zsh, zsh_dir.join(".zshenv")),
        (ShellKind::Zsh, zsh_dir.join(".zshrc")),
        (ShellKind::Zsh, zsh_dir.join(".zprofile")),
        (ShellKind::Bash, home.join(".bashrc")),
        (ShellKind::Bash, home.join(".bash_profile")),
        (ShellKind::Bash, home.join(".profile")),
        (ShellKind::Fish, home.join(".config/fish/config.fish")),
        (ShellKind::Fish, home.join(".config/fish/conf.d/fnm.fish")),
        (
            ShellKind::Fish,
            home.join(".config/fish/conf.d/vite-plus.fish"),
        ),
    ]
}

pub fn validate_zdotdir(home: &Path, environment: &BTreeMap<OsString, OsString>) -> Result<()> {
    let Some(value) = value(environment, "ZDOTDIR").filter(|value| !value.trim().is_empty()) else {
        return Ok(());
    };
    let path = PathBuf::from(value);
    if !path.is_absolute() || !path.starts_with(home) {
        return Err(AppError::UnsafePath(format!(
            "ZDOTDIR must be an absolute path inside HOME: {}",
            path.display()
        )));
    }
    Ok(())
}

pub fn shell_config_plan(
    home: &Path,
    environment: &BTreeMap<OsString, OsString>,
) -> Vec<(ShellKind, PathBuf, bool)> {
    let zdotdir = value(environment, "ZDOTDIR");
    let current_shell = value(environment, "SHELL");
    let configs = shell_config_paths(home, zdotdir.as_deref());
    let zsh = first_executable("zsh", environment).is_some()
        || current_shell
            .as_deref()
            .is_some_and(|shell| shell.ends_with("zsh"));
    let fish = first_executable("fish", environment).is_some()
        || current_shell
            .as_deref()
            .is_some_and(|shell| shell.ends_with("fish"));
    let bash = current_shell
        .as_deref()
        .is_some_and(|shell| shell.ends_with("bash"));
    let existing_bash = configs
        .iter()
        .any(|(shell, path)| *shell == ShellKind::Bash && path.exists());
    configs
        .into_iter()
        .map(|(shell, path)| {
            let file_name = path.file_name().and_then(|name| name.to_str());
            let enabled = match shell {
                ShellKind::Zsh => zsh && file_name == Some(".zshenv"),
                ShellKind::Fish => fish && file_name == Some("vite-plus.fish"),
                ShellKind::Bash => {
                    path.exists() || bash && !existing_bash && file_name == Some(".bashrc")
                }
            };
            (shell, path, enabled)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeMap, ffi::OsString, fs};

    use super::{
        ShellKind, cleanup_legacy_toolchain_content, reconcile_vite_loader,
        remove_legacy_toolchain_lines, remove_pnpm_home_lines, shell_config_paths,
        shell_config_plan, upsert_vite_block_last, validate_zdotdir,
    };

    #[test]
    fn vite_block_moves_to_file_end_idempotently() {
        let original = "export X=1\n# >>> nlab-node-env-init vite-plus >>>\nold\n# <<< nlab-node-env-init vite-plus <<<\nexport Y=2\n";
        let next = upsert_vite_block_last(original, ShellKind::Zsh);

        assert!(next.starts_with("export X=1\nexport Y=2"));
        assert_eq!(next.matches("nlab-node-env-init vite-plus >>>").count(), 1);
        assert_eq!(next, upsert_vite_block_last(&next, ShellKind::Zsh));
    }

    #[test]
    fn vite_upsert_replaces_upstream_and_cli_loaders() {
        let original = "# Vite+ bin (https://viteplus.dev)\n. \"$HOME/.vite-plus/env\"\n# >>> nlab-node-env-init vite-plus >>>\nold\n# <<< nlab-node-env-init vite-plus <<<\n";
        let next = upsert_vite_block_last(original, ShellKind::Zsh);

        assert!(!next.contains("# Vite+ bin"));
        assert_eq!(next.matches("nlab-node-env-init vite-plus >>>").count(), 1);
        assert_eq!(next.matches("$VP_HOME/env").count(), 2);
    }

    #[test]
    fn disabled_vite_target_removes_every_known_loader() {
        let original = "keep\n# Vite+ bin (https://viteplus.dev)\nsource \"$HOME/.vite-plus/env.fish\"\n# >>> nlab-node-env-init vite-plus >>>\nold\n# <<< nlab-node-env-init vite-plus <<<\n";

        assert_eq!(
            reconcile_vite_loader(original, ShellKind::Fish, false),
            "keep\n"
        );
    }

    #[test]
    fn fish_session_targets_zshenv_when_zsh_is_available() {
        let root = tempfile::tempdir().unwrap();
        let home = root.path();
        let bin = home.join("bin");
        fs::create_dir(&bin).unwrap();
        fs::write(bin.join("zsh"), "").unwrap();
        fs::write(bin.join("fish"), "").unwrap();
        let environment = BTreeMap::from([
            (
                OsString::from("SHELL"),
                OsString::from("/opt/homebrew/bin/fish"),
            ),
            (OsString::from("PATH"), bin.as_os_str().to_os_string()),
        ]);
        let plan = shell_config_plan(home, &environment);

        assert!(plan.contains(&(ShellKind::Zsh, home.join(".zshenv"), true)));
        assert!(plan.contains(&(
            ShellKind::Fish,
            home.join(".config/fish/conf.d/vite-plus.fish"),
            true
        )));
        assert!(plan.contains(&(ShellKind::Zsh, home.join(".zshrc"), false)));
    }

    #[test]
    fn shell_paths_respect_safe_zdotdir() {
        let root = tempfile::tempdir().unwrap();
        let home = root.path();
        let zdotdir = home.join("zsh");
        let paths = shell_config_paths(home, zdotdir.to_str());

        assert!(paths.contains(&(ShellKind::Zsh, zdotdir.join(".zshenv"))));
    }

    #[test]
    fn rejects_zdotdir_outside_home() {
        let root = tempfile::tempdir().unwrap();
        let environment =
            BTreeMap::from([(OsString::from("ZDOTDIR"), OsString::from("/outside/zsh"))]);

        assert!(validate_zdotdir(root.path(), &environment).is_err());
    }

    #[test]
    fn legacy_cleanup_preserves_proto_line() {
        let next = remove_legacy_toolchain_lines(
            "export NVM_DIR=\"$HOME/.nvm\"\nexport PROTO_HOME=$HOME/.proto\n",
            ShellKind::Zsh,
        );

        assert!(!next.contains("NVM_DIR"));
        assert!(next.contains("PROTO_HOME"));
    }

    #[test]
    fn cleanup_keeps_a_single_shell_appropriate_vite_block() {
        let next = cleanup_legacy_toolchain_content("export PNPM_HOME=x\n", ShellKind::Fish);

        assert!(!next.contains("PNPM_HOME"));
        assert!(next.contains("env.fish"));
    }

    #[test]
    fn fish_cleanup_removes_pnpm_header_block_without_orphan_end() {
        let source = "# pnpm\nset -gx PNPM_HOME \"$HOME/Library/pnpm\"\nif not string match -q -- \"$PNPM_HOME/bin\" $PATH\n  set -gx PATH \"$PNPM_HOME/bin\" $PATH\nend\n# pnpm end\nset -gx KEEP 1\n";
        let next = cleanup_legacy_toolchain_content(source, ShellKind::Fish);

        assert!(!next.contains("PNPM_HOME"));
        assert!(!next.contains("\nend\n"));
        assert!(next.contains("set -gx KEEP 1"));
        assert!(next.contains("env.fish"));
    }

    #[test]
    fn fish_cleanup_preserves_unrelated_outer_block() {
        let source = "if status is-interactive\n  set -gx PNPM_HOME \"$HOME/Library/pnpm\"\n  echo keep\nend\n";
        let next = remove_pnpm_home_lines(source, ShellKind::Fish);

        assert_eq!(next, "if status is-interactive\n  echo keep\nend\n");
    }

    #[test]
    fn fish_cleanup_removes_nested_block_when_header_is_legacy() {
        let source = "if test -d \"$PNPM_HOME\"\n  if test -x \"$PNPM_HOME/pnpm\"\n    echo old\n  end\nend\necho keep\n";
        let next = remove_pnpm_home_lines(source, ShellKind::Fish);

        assert_eq!(next, "echo keep\n");
    }

    #[test]
    fn pnpm_only_cleanup_keeps_other_shell_content() {
        let next = remove_pnpm_home_lines(
            "export PNPM_HOME=$HOME/Library/pnpm\nexport KEEP=1\n",
            ShellKind::Zsh,
        );

        assert!(!next.contains("PNPM_HOME"));
        assert!(next.contains("KEEP=1"));
    }
}
