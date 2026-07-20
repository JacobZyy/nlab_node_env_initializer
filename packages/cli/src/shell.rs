use std::{
    collections::BTreeMap,
    ffi::OsString,
    path::{Path, PathBuf},
};

use crate::{
    error::{AppError, Result},
    model::{ManagerFact, ManagerKind, VITE_PLUS_HOME_DIR},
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
const MANAGER_OPEN: &str = "# >>> nlab-node-env-init node-auto-switch >>>";
const MANAGER_CLOSE: &str = "# <<< nlab-node-env-init node-auto-switch <<<";
const LEGACY_MANAGER_CLOSE: &str = "# <<< nlab-node-env-init <<<";
const LEGACY_MANAGER_OPENS: [&str; 2] = [
    "# >>> nlab-node-env-init fnm >>>",
    "# >>> nlab-node-env-init nvm-auto-switch >>>",
];

impl ShellKind {
    pub fn label(self) -> &'static str {
        match self {
            Self::Zsh => "zsh",
            Self::Bash => "bash",
            Self::Fish => "fish",
        }
    }
}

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

pub fn manager_block(shell: ShellKind, manager: &ManagerFact) -> Result<String> {
    let snippet = match manager.kind {
        ManagerKind::Fnm => {
            let executable = manager.executable.as_ref().ok_or_else(|| {
                AppError::Invalid("fnm executable is required for shell setup".to_owned())
            })?;
            let executable = quote_for_shell(executable, shell);
            match shell {
                ShellKind::Zsh | ShellKind::Bash => format!(
                    "eval \"$({executable} env --use-on-cd --shell {})\"",
                    shell.label()
                ),
                ShellKind::Fish => {
                    format!("{executable} env --use-on-cd --shell fish | source")
                }
            }
        }
        ManagerKind::Nvm => nvm_auto_switch_block(shell, &manager.root),
    };
    Ok(format!("{MANAGER_OPEN}\n{snippet}\n{MANAGER_CLOSE}"))
}

pub fn upsert_manager_block_last(
    content: &str,
    shell: ShellKind,
    manager: &ManagerFact,
) -> Result<String> {
    let without = remove_manager_block(content);
    let without = without.trim_end();
    let block = manager_block(shell, manager)?;
    Ok(if without.is_empty() {
        format!("{block}\n")
    } else {
        format!("{without}\n\n{block}\n")
    })
}

pub fn remove_manager_block(content: &str) -> String {
    remove_owned_blocks(
        content,
        &[
            (MANAGER_OPEN, MANAGER_CLOSE),
            (LEGACY_MANAGER_OPENS[0], LEGACY_MANAGER_CLOSE),
            (LEGACY_MANAGER_OPENS[1], LEGACY_MANAGER_CLOSE),
        ],
    )
}

fn remove_owned_blocks(content: &str, markers: &[(&str, &str)]) -> String {
    let lines = content.lines().collect::<Vec<_>>();
    let mut result = Vec::new();
    let mut index = 0;
    while index < lines.len() {
        let trimmed = lines[index].trim();
        let Some((_, close)) = markers.iter().find(|(open, _)| trimmed == *open) else {
            result.push(lines[index]);
            index += 1;
            continue;
        };
        let Some(end) = lines[index + 1..]
            .iter()
            .position(|line| line.trim() == *close)
            .map(|offset| index + 1 + offset)
        else {
            result.push(lines[index]);
            index += 1;
            continue;
        };
        index = end + 1;
    }
    result.join("\n")
}

fn nvm_auto_switch_block(shell: ShellKind, root: &Path) -> String {
    let root = quote_for_shell(root, shell);
    match shell {
        ShellKind::Zsh => format!(
            r#"export NVM_DIR={root}
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
__nlab_nvm_auto_switch() {{
  if command -v nvm >/dev/null 2>&1 && command -v nvm_find_nvmrc >/dev/null 2>&1 && [ -n "$(nvm_find_nvmrc 2>/dev/null)" ]; then
    nvm use --silent >/dev/null
  fi
}}
autoload -U add-zsh-hook
add-zsh-hook -d chpwd __nlab_nvm_auto_switch 2>/dev/null || true
add-zsh-hook chpwd __nlab_nvm_auto_switch
__nlab_nvm_auto_switch"#
        ),
        ShellKind::Bash => format!(
            r#"export NVM_DIR={root}
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
__nlab_nvm_auto_switch() {{
  if command -v nvm >/dev/null 2>&1 && command -v nvm_find_nvmrc >/dev/null 2>&1 && [ -n "$(nvm_find_nvmrc 2>/dev/null)" ]; then
    nvm use --silent >/dev/null
  fi
}}
case ";${{PROMPT_COMMAND:-}};" in
  *";__nlab_nvm_auto_switch;"*) ;;
  *) PROMPT_COMMAND="__nlab_nvm_auto_switch${{PROMPT_COMMAND:+;$PROMPT_COMMAND}}" ;;
esac
__nlab_nvm_auto_switch"#
        ),
        ShellKind::Fish => format!(
            r#"set -gx NVM_DIR {root}
function __nlab_nvm_find_nvmrc
  set -l dir $PWD
  while test "$dir" != "/"
    if test -f "$dir/.nvmrc"
      echo "$dir/.nvmrc"
      return 0
    end
    set dir (string replace -r '/[^/]+/?$' '' -- "$dir")
    test -n "$dir"; or set dir /
  end
  return 1
end
function __nlab_nvm_auto_switch --on-variable PWD
  set -l nvmrc (__nlab_nvm_find_nvmrc); or return 0
  set -l version (string replace -r '^v' '' -- (string trim < "$nvmrc"))
  if type -q nvm
    nvm use --silent "$version" >/dev/null
    return $status
  end
  set -l target "$NVM_DIR/versions/node/v$version/bin"
  test -x "$target/node"; or set target "$NVM_DIR/versions/node/$version/bin"
  if not test -x "$target/node"
    echo "nlab-node-env-init: Node $version is not installed under $NVM_DIR" >&2
    return 1
  end
  set -l kept
  for entry in $PATH
    if not string match -q -- "$NVM_DIR/versions/node/*/bin" "$entry"
      set -a kept "$entry"
    end
  end
  set -gx PATH "$target" $kept
end
__nlab_nvm_auto_switch"#
        ),
    }
}

fn quote_for_shell(path: &Path, shell: ShellKind) -> String {
    let value = path.to_string_lossy();
    match shell {
        ShellKind::Fish => format!("'{}'", value.replace('\\', "\\\\").replace('\'', "\\'")),
        ShellKind::Zsh | ShellKind::Bash => {
            format!("'{}'", value.replace('\'', "'\"'\"'"))
        }
    }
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
    let without_block = remove_manager_block(&remove_vite_loaders(content));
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
            home.join(".config/fish/conf.d/nlab-node-env-init.fish"),
        ),
        (
            ShellKind::Fish,
            home.join(".config/fish/conf.d/vite-plus.fish"),
        ),
    ]
}

pub fn manager_shell_config_plan(
    home: &Path,
    environment: &BTreeMap<OsString, OsString>,
) -> Result<Vec<(ShellKind, PathBuf)>> {
    validate_zdotdir(home, environment)?;
    let current_shell = value(environment, "SHELL");
    let mut plan = Vec::new();
    let zsh = first_executable("zsh", environment).is_some()
        || current_shell
            .as_deref()
            .is_some_and(|shell| shell.ends_with("zsh"));
    if zsh {
        let zsh_dir = value(environment, "ZDOTDIR")
            .filter(|value| !value.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| home.to_path_buf());
        plan.push((ShellKind::Zsh, zsh_dir.join(".zshrc")));
    }

    let fish = first_executable("fish", environment).is_some()
        || current_shell
            .as_deref()
            .is_some_and(|shell| shell.ends_with("fish"));
    if fish {
        plan.push((
            ShellKind::Fish,
            home.join(".config/fish/conf.d/nlab-node-env-init.fish"),
        ));
    }

    let bash = first_executable("bash", environment).is_some()
        || current_shell
            .as_deref()
            .is_some_and(|shell| shell.ends_with("bash"));
    let bash_targets = [
        home.join(".bashrc"),
        home.join(".bash_profile"),
        home.join(".profile"),
    ];
    if bash
        && let Some(path) = bash_targets
            .iter()
            .find(|path| path.exists())
            .cloned()
            .or_else(|| {
                current_shell
                    .as_deref()
                    .is_some_and(|shell| shell.ends_with("bash"))
                    .then(|| home.join(".bashrc"))
            })
    {
        plan.push((ShellKind::Bash, path));
    }
    Ok(plan)
}

pub fn source_command(shell: ShellKind, path: &Path) -> String {
    format!("source {}", quote_for_shell(path, shell))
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
    use std::{collections::BTreeMap, ffi::OsString, fs, path::PathBuf};

    use super::{
        ShellKind, cleanup_legacy_toolchain_content, manager_block, manager_shell_config_plan,
        reconcile_vite_loader, remove_legacy_toolchain_lines, remove_manager_block,
        remove_pnpm_home_lines, shell_config_paths, shell_config_plan, source_command,
        upsert_manager_block_last, upsert_vite_block_last, validate_zdotdir,
    };
    use crate::model::{ManagerFact, ManagerKind};

    fn manager(kind: ManagerKind, root: PathBuf, executable: Option<PathBuf>) -> ManagerFact {
        ManagerFact {
            kind,
            executable,
            root,
        }
    }

    #[test]
    fn vite_block_moves_to_file_end_idempotently() {
        let original = "export X=1\n# >>> nlab-node-env-init vite-plus >>>\nold\n# <<< nlab-node-env-init vite-plus <<<\nexport Y=2\n";
        let next = upsert_vite_block_last(original, ShellKind::Zsh);

        assert!(next.starts_with("export X=1\nexport Y=2"));
        assert_eq!(next.matches("nlab-node-env-init vite-plus >>>").count(), 1);
        assert_eq!(next, upsert_vite_block_last(&next, ShellKind::Zsh));
    }

    #[test]
    fn fnm_manager_blocks_use_native_auto_switch_for_every_shell() {
        let manager = manager(
            ManagerKind::Fnm,
            PathBuf::from("/home/me/.local/share/fnm"),
            Some(PathBuf::from("/opt/homebrew/bin/fnm")),
        );

        let zsh = manager_block(ShellKind::Zsh, &manager).unwrap();
        let bash = manager_block(ShellKind::Bash, &manager).unwrap();
        let fish = manager_block(ShellKind::Fish, &manager).unwrap();

        assert!(zsh.contains("eval \"$('/opt/homebrew/bin/fnm' env --use-on-cd --shell zsh)\""));
        assert!(bash.contains("eval \"$('/opt/homebrew/bin/fnm' env --use-on-cd --shell bash)\""));
        assert!(fish.contains("'/opt/homebrew/bin/fnm' env --use-on-cd --shell fish | source"));
    }

    #[test]
    fn nvm_manager_blocks_switch_on_directory_change() {
        let manager = manager(ManagerKind::Nvm, PathBuf::from("/home/me/.nvm"), None);

        let zsh = manager_block(ShellKind::Zsh, &manager).unwrap();
        let bash = manager_block(ShellKind::Bash, &manager).unwrap();
        let fish = manager_block(ShellKind::Fish, &manager).unwrap();

        assert!(zsh.contains("add-zsh-hook chpwd __nlab_nvm_auto_switch"));
        assert!(bash.contains("PROMPT_COMMAND=\"__nlab_nvm_auto_switch"));
        assert!(fish.contains("function __nlab_nvm_auto_switch --on-variable PWD"));
        assert!(fish.contains("$NVM_DIR/versions/node/v$version/bin"));
        assert!(fish.contains("if type -q nvm"));
        assert_eq!(fish.matches("function ").count(), 2);
        assert_eq!(fish.lines().map(super::fish_block_delta).sum::<isize>(), 0);
    }

    #[test]
    fn manager_block_is_idempotent_and_replaces_other_manager() {
        let fnm = manager(
            ManagerKind::Fnm,
            PathBuf::from("/home/me/.fnm"),
            Some(PathBuf::from("/home/me/.fnm/bin/fnm")),
        );
        let nvm = manager(ManagerKind::Nvm, PathBuf::from("/home/me/.nvm"), None);
        let first = upsert_manager_block_last("keep\n", ShellKind::Zsh, &fnm).unwrap();

        assert_eq!(
            first,
            upsert_manager_block_last(&first, ShellKind::Zsh, &fnm).unwrap()
        );
        let next = upsert_manager_block_last(&first, ShellKind::Zsh, &nvm).unwrap();
        assert_eq!(next.matches("node-auto-switch >>>").count(), 1);
        assert!(!next.contains("--use-on-cd"));
        assert!(next.contains("nvm use --silent"));
        assert!(next.starts_with("keep\n"));
    }

    #[test]
    fn manager_removal_converges_legacy_and_current_blocks() {
        let content = "keep\n# >>> nlab-node-env-init fnm >>>\nold\n# <<< nlab-node-env-init <<<\n# >>> nlab-node-env-init node-auto-switch >>>\nnew\n# <<< nlab-node-env-init node-auto-switch <<<\nlast\n";

        assert_eq!(remove_manager_block(content), "keep\nlast");
        assert_eq!(
            remove_legacy_toolchain_lines(content, ShellKind::Zsh),
            "keep\nlast"
        );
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
    fn manager_plan_targets_zshrc_and_canonical_fish_file() {
        let root = tempfile::tempdir().unwrap();
        let home = root.path();
        let bin = home.join("bin");
        fs::create_dir(&bin).unwrap();
        fs::write(bin.join("zsh"), "").unwrap();
        fs::write(bin.join("fish"), "").unwrap();
        fs::write(bin.join("bash"), "").unwrap();
        fs::write(home.join(".bash_profile"), "").unwrap();
        let environment = BTreeMap::from([
            (
                OsString::from("SHELL"),
                OsString::from("/opt/homebrew/bin/fish"),
            ),
            (OsString::from("PATH"), bin.as_os_str().to_os_string()),
        ]);

        let plan = manager_shell_config_plan(home, &environment).unwrap();

        assert!(plan.contains(&(ShellKind::Zsh, home.join(".zshrc"))));
        assert!(plan.contains(&(
            ShellKind::Fish,
            home.join(".config/fish/conf.d/nlab-node-env-init.fish")
        )));
        assert!(plan.contains(&(ShellKind::Bash, home.join(".bash_profile"))));
        assert!(!plan.iter().any(|(_, path)| path.ends_with(".zshenv")));
    }

    #[test]
    fn source_hint_quotes_exact_path() {
        assert_eq!(
            source_command(ShellKind::Zsh, std::path::Path::new("/home/a b/.zshrc")),
            "source '/home/a b/.zshrc'"
        );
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
