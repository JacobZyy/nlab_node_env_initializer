use std::path::{Path, PathBuf};

use crate::model::VITE_PLUS_HOME_DIR;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ShellKind {
    Zsh,
    Bash,
    Fish,
}

const OPEN: &str = "# >>> nlab-node-env-init vite-plus >>>";
const CLOSE: &str = "# <<< nlab-node-env-init vite-plus <<<";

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
    let without_block = remove_marker_block(content);
    let without = without_block.trim_end();
    let block = vite_block(shell);
    if without.is_empty() {
        format!("{block}\n")
    } else {
        format!("{without}\n\n{block}\n")
    }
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

pub fn remove_legacy_toolchain_lines(content: &str) -> String {
    let mut lines = Vec::new();
    let mut skip_nvm_function = false;
    let without_block = remove_marker_block(content);
    for line in without_block.lines() {
        let trimmed = line.trim();
        if trimmed.contains("PROTO_HOME") || trimmed.contains(".proto/") {
            lines.push(line);
            continue;
        }
        if trimmed.contains("nvm.sh")
            || trimmed.starts_with("export NVM_DIR=")
            || trimmed.starts_with("eval \"$(fnm env")
            || (trimmed.starts_with("fnm env") && trimmed.contains("source"))
            || trimmed.contains("FNM_MULTISHELL_PATH")
            || trimmed.contains("PNPM_HOME")
            || trimmed.contains("/opt/homebrew/opt/node@")
            || trimmed.contains("/usr/local/opt/node@")
        {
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
    upsert_vite_block_last(&remove_legacy_toolchain_lines(content), shell)
}

pub fn remove_pnpm_home_lines(content: &str) -> String {
    content
        .lines()
        .filter(|line| !line.contains("PNPM_HOME"))
        .collect::<Vec<_>>()
        .join("\n")
        .trim_end()
        .to_owned()
        + "\n"
}

pub fn shell_config_paths(home: &Path) -> Vec<(ShellKind, PathBuf)> {
    vec![
        (ShellKind::Zsh, home.join(".zshrc")),
        (ShellKind::Zsh, home.join(".zprofile")),
        (ShellKind::Bash, home.join(".bashrc")),
        (ShellKind::Bash, home.join(".bash_profile")),
        (ShellKind::Bash, home.join(".profile")),
        (ShellKind::Fish, home.join(".config/fish/config.fish")),
        (ShellKind::Fish, home.join(".config/fish/conf.d/fnm.fish")),
    ]
}

#[cfg(test)]
mod tests {
    use super::{
        ShellKind, cleanup_legacy_toolchain_content, remove_legacy_toolchain_lines,
        remove_pnpm_home_lines, upsert_vite_block_last,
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
    fn legacy_cleanup_preserves_proto_line() {
        let next = remove_legacy_toolchain_lines(
            "export NVM_DIR=\"$HOME/.nvm\"\nexport PROTO_HOME=$HOME/.proto\n",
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
    fn pnpm_only_cleanup_keeps_other_shell_content() {
        let next = remove_pnpm_home_lines("export PNPM_HOME=$HOME/Library/pnpm\nexport KEEP=1\n");

        assert!(!next.contains("PNPM_HOME"));
        assert!(next.contains("KEEP=1"));
    }
}
