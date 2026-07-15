use std::{collections::BTreeMap, ffi::OsString, path::Path};

use crate::{
    cleanup::{conservative_targets, execute_targets},
    command::{CommandResult, CommandSpec, inherited_proxy_env},
    context::AppContext,
    error::{AppError, Result},
    inventory::inspect_environment,
    model::{
        CleanupTarget, ManagerFact, ManagerKind, NODE_MIRROR, PACKAGE_REGISTRY, PnpmProviderKind,
        StageOutcome, TOOLCHAINS,
    },
    platform::first_executable,
};

const NVM_INSTALL_SCRIPT: &str =
    "source \"$NVM_DIR/nvm.sh\" --no-use && nvm install \"$NLAB_NODE_VERSION\"";
const NVM_EXEC_SCRIPT: &str =
    "source \"$NVM_DIR/nvm.sh\" --no-use && nvm exec --silent \"$NLAB_NODE_VERSION\" \"$@\"";
const COREPACK_OWNERSHIP_SCRIPT: &str = r#"
const fs=require('fs');
const path=require('path');
const bin=path.dirname(process.execPath);
const owned=['pnpm','pnpx'].every((name)=>{
  try { return /(^|[\\/])corepack([\\/]|$)/.test(fs.realpathSync(path.join(bin,name))); }
  catch { return false; }
});
process.stdout.write(owned ? 'owned' : 'not-owned');
"#;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PairSelection {
    pub node: String,
    pub provider: PnpmProviderKind,
}

pub fn preflight(context: &AppContext<'_>) -> Result<()> {
    let curl = first_executable("curl", &context.environment).ok_or_else(|| {
        AppError::Invalid("curl is required for conservative network preflight".to_owned())
    })?;
    for (label, url) in [
        ("Node mirror", format!("{NODE_MIRROR}index.json")),
        ("npm registry", format!("{PACKAGE_REGISTRY}-/ping")),
    ] {
        let mut command = CommandSpec::new(
            &curl,
            [
                "--fail",
                "--silent",
                "--show-error",
                "--location",
                "--connect-timeout",
                "10",
                "--max-time",
                "30",
                "--output",
                "/dev/null",
                url.as_str(),
            ],
        );
        command
            .env
            .extend(inherited_proxy_env(&context.environment));
        let result = context.runner.run(&command)?;
        result.require_success(&format!("preflight {label}"), &[])?;
    }
    Ok(())
}

pub fn install_pairs(
    context: &AppContext<'_>,
    manager: &ManagerFact,
) -> Result<Vec<PairSelection>> {
    preflight(context)?;
    let adapter = ManagerAdapter { context, manager };
    let mut selections = Vec::new();
    for pair in TOOLCHAINS {
        if !manager_has_version(manager, pair.node) {
            adapter.install_node(pair.node)?;
        }
        let actual = adapter.exec(pair.node, "node", ["--version"])?;
        require_version(actual, pair.node, &format!("verify Node {}", pair.node))?;
        let provider = adapter.reconcile_pnpm(pair.node, pair.pnpm)?;
        selections.push(PairSelection {
            node: pair.node.to_owned(),
            provider,
        });
    }
    Ok(selections)
}

pub fn cleanup_plan(context: &AppContext<'_>, selections: &[PairSelection]) -> Vec<CleanupTarget> {
    let retain = selections
        .iter()
        .map(|selection| (selection.node.clone(), selection.provider))
        .collect::<BTreeMap<_, _>>();
    let environment = inspect_environment(context);
    conservative_targets(&environment.pnpm_providers, &retain)
}

pub fn execute_cleanup(context: &AppContext<'_>, targets: &[CleanupTarget]) -> StageOutcome {
    execute_targets(context, targets)
}

pub fn selection_map(selections: &[PairSelection]) -> BTreeMap<String, PnpmProviderKind> {
    selections
        .iter()
        .map(|selection| (selection.node.clone(), selection.provider))
        .collect()
}

pub fn fnm_exec_spec(
    executable: &Path,
    version: &str,
    program: &str,
    args: &[&str],
) -> CommandSpec {
    CommandSpec::new(
        executable,
        [
            vec!["exec", "--using", version, "--", program],
            args.to_vec(),
        ]
        .concat(),
    )
}

pub fn nvm_exec_spec(root: &Path, version: &str, program: &str, args: &[&str]) -> CommandSpec {
    let mut command = CommandSpec::new(
        "bash",
        [
            vec!["-lc", NVM_EXEC_SCRIPT, "nlab-nvm-exec", program],
            args.to_vec(),
        ]
        .concat(),
    );
    command = command
        .env("NVM_DIR", root.as_os_str())
        .env("NLAB_NODE_VERSION", version)
        .env("NVM_NODEJS_ORG_MIRROR", NODE_MIRROR)
        .env("NPM_CONFIG_REGISTRY", PACKAGE_REGISTRY)
        .env("npm_config_registry", PACKAGE_REGISTRY);
    command
}

struct ManagerAdapter<'context, 'app, 'manager> {
    context: &'context AppContext<'app>,
    manager: &'manager ManagerFact,
}

impl ManagerAdapter<'_, '_, '_> {
    fn install_node(&self, version: &str) -> Result<()> {
        let mut command = match self.manager.kind {
            ManagerKind::Fnm => CommandSpec::new(
                self.manager
                    .executable
                    .as_ref()
                    .ok_or_else(|| AppError::Invalid("fnm executable disappeared".to_owned()))?,
                ["install", version],
            )
            .env("FNM_NODE_DIST_MIRROR", NODE_MIRROR),
            ManagerKind::Nvm => CommandSpec::new("bash", ["-lc", NVM_INSTALL_SCRIPT])
                .env("NVM_DIR", self.manager.root.as_os_str())
                .env("NLAB_NODE_VERSION", version)
                .env("NVM_NODEJS_ORG_MIRROR", NODE_MIRROR),
        };
        add_network_environment(&mut command, self.context);
        let result = self.context.runner.run(&command)?;
        result.require_success(&format!("install Node {version}"), &[])
    }

    fn exec<const N: usize>(
        &self,
        version: &str,
        program: &str,
        args: [&str; N],
    ) -> Result<CommandResult> {
        let mut command = match self.manager.kind {
            ManagerKind::Fnm => fnm_exec_spec(
                self.manager
                    .executable
                    .as_ref()
                    .ok_or_else(|| AppError::Invalid("fnm executable disappeared".to_owned()))?,
                version,
                program,
                &args,
            ),
            ManagerKind::Nvm => nvm_exec_spec(&self.manager.root, version, program, &args),
        };
        add_network_environment(&mut command, self.context);
        self.context.runner.run(&command)
    }

    fn reconcile_pnpm(&self, node: &str, pnpm: &str) -> Result<PnpmProviderKind> {
        if node.starts_with("14.") || node.starts_with("16.") {
            self.disable_corepack(node);
            return self.install_npm_global(node, pnpm);
        }

        let _ = self.exec(node, "npm", ["rm", "-g", "pnpm", "@pnpm/exe"]);
        let corepack_ready = self
            .exec(node, "corepack", ["enable", "pnpm"])
            .and_then(|result| result.require_success("enable Corepack pnpm", &[]))
            .and_then(|_| {
                self.exec(
                    node,
                    "corepack",
                    ["prepare", &format!("pnpm@{pnpm}"), "--activate"],
                )
                .and_then(|result| result.require_success("prepare Corepack pnpm", &[]))
            })
            .and_then(|_| self.corepack_owns_shims(node))
            .and_then(|owned| {
                if owned {
                    let result = self.exec(node, "pnpm", ["--version"])?;
                    require_version(result, pnpm, &format!("verify Corepack pnpm {pnpm}"))?;
                    Ok(true)
                } else {
                    Ok(false)
                }
            })
            .unwrap_or(false);
        if corepack_ready {
            return Ok(PnpmProviderKind::Corepack);
        }
        self.disable_corepack(node);
        self.install_npm_global(node, pnpm)
    }

    fn install_npm_global(&self, node: &str, pnpm: &str) -> Result<PnpmProviderKind> {
        let _ = self.exec(node, "npm", ["rm", "-g", "pnpm", "@pnpm/exe"]);
        let result = self.exec(
            node,
            "npm",
            [
                "install",
                "-g",
                &format!("pnpm@{pnpm}"),
                "--registry",
                PACKAGE_REGISTRY,
            ],
        )?;
        result.require_success(&format!("install pnpm {pnpm} for Node {node}"), &[])?;
        let result = self.exec(node, "pnpm", ["--version"])?;
        require_version(result, pnpm, &format!("verify npm-global pnpm {pnpm}"))?;
        Ok(PnpmProviderKind::NpmGlobal)
    }

    fn disable_corepack(&self, node: &str) {
        let _ = self
            .exec(node, "corepack", ["disable", "pnpm"])
            .and_then(|result| result.require_success("disable Corepack pnpm", &[]));
    }

    fn corepack_owns_shims(&self, node: &str) -> Result<bool> {
        let result = self.exec(node, "node", ["-e", COREPACK_OWNERSHIP_SCRIPT])?;
        result.require_success("inspect Corepack ownership", &[])?;
        Ok(result.stdout.trim() == "owned")
    }
}

fn add_network_environment(command: &mut CommandSpec, context: &AppContext<'_>) {
    command
        .env
        .extend(inherited_proxy_env(&context.environment));
    command
        .env
        .entry(OsString::from("NPM_CONFIG_REGISTRY"))
        .or_insert_with(|| OsString::from(PACKAGE_REGISTRY));
    command
        .env
        .entry(OsString::from("npm_config_registry"))
        .or_insert_with(|| OsString::from(PACKAGE_REGISTRY));
}

fn manager_has_version(manager: &ManagerFact, version: &str) -> bool {
    match manager.kind {
        ManagerKind::Nvm => {
            manager
                .root
                .join("versions/node")
                .join(format!("v{version}"))
                .join("bin/node")
                .is_file()
                || manager
                    .root
                    .join("versions/node")
                    .join(version)
                    .join("bin/node")
                    .is_file()
        }
        ManagerKind::Fnm => {
            manager
                .root
                .join("node-versions")
                .join(format!("v{version}"))
                .join("installation/bin/node")
                .is_file()
                || manager
                    .root
                    .join("node-versions")
                    .join(version)
                    .join("installation/bin/node")
                    .is_file()
        }
    }
}

fn require_version(result: CommandResult, expected: &str, action: &str) -> Result<()> {
    result.require_success(action, &[])?;
    let actual = result
        .stdout
        .lines()
        .chain(result.stderr.lines())
        .find_map(|line| {
            line.trim()
                .trim_start_matches('v')
                .split_whitespace()
                .next()
        })
        .map(str::to_owned)
        .ok_or_else(|| AppError::Decode {
            action: action.to_owned(),
            detail: "version output is empty".to_owned(),
        })?;
    if actual != expected {
        return Err(AppError::Invalid(format!(
            "{action}: expected {expected}, got {actual}"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeMap, ffi::OsString, fs, path::Path, sync::Mutex};

    use tempfile::tempdir;

    use crate::{
        cli::Prompter,
        command::Runner,
        context::AppContext,
        error::Result,
        model::{ManagerFact, ManagerKind, NODE_MIRROR, PnpmProviderKind},
        platform::HomePaths,
    };

    use super::{fnm_exec_spec, install_pairs, nvm_exec_spec};

    #[test]
    fn fnm_exact_execution_never_uses_ambient_pnpm() {
        let command = fnm_exec_spec(Path::new("/opt/fnm"), "22.21.0", "pnpm", &["--version"]);

        assert_eq!(command.program, Path::new("/opt/fnm"));
        assert_eq!(
            command
                .args
                .iter()
                .map(|value| value.to_string_lossy().into_owned())
                .collect::<Vec<_>>(),
            ["exec", "--using", "22.21.0", "--", "pnpm", "--version"]
        );
    }

    #[test]
    fn nvm_execution_uses_fixed_script_and_environment_not_interpolation() {
        let command = nvm_exec_spec(
            Path::new("/Users/example/.nvm"),
            "20.11.0",
            "npm",
            &["install", "-g", "pnpm@9.7.0"],
        );
        let rendered = command.display();

        assert!(rendered.contains("nlab-nvm-exec"));
        assert!(!rendered.contains("/Users/example/.nvm"));
        assert_eq!(
            command
                .env
                .get(&std::ffi::OsString::from("NVM_NODEJS_ORG_MIRROR")),
            Some(&std::ffi::OsString::from(NODE_MIRROR))
        );
    }

    #[test]
    fn fnm_install_runs_every_target_through_the_selected_manager() {
        let root = tempdir().unwrap();
        let curl = root.path().join("curl");
        let fnm = root.path().join("fnm");
        fs::write(&curl, "").unwrap();
        fs::write(&fnm, "").unwrap();
        let runner = PairRunner::default();
        let mut prompt = NoopPrompt;
        let context = test_context(root.path(), &runner, &mut prompt);
        let manager = ManagerFact {
            kind: ManagerKind::Fnm,
            executable: Some(fnm),
            root: root.path().join("fnm-data"),
        };

        let selections = install_pairs(&context, &manager).unwrap();

        assert_eq!(selections.len(), 5);
        assert!(
            selections
                .iter()
                .all(|selection| selection.provider == PnpmProviderKind::Corepack
                    || selection.provider == PnpmProviderKind::NpmGlobal)
        );
        let commands = runner.commands.lock().unwrap();
        assert!(commands.iter().all(|command| {
            command.program == curl
                || command.program == Path::new("/tmp/fnm")
                || command.program == Path::new("bash")
                || command.program == Path::new("fnm")
                || command.program == Path::new("/dev/null")
                || command.program == manager.executable.clone().unwrap()
        }));
        assert!(
            commands
                .iter()
                .any(|command| { command.args.iter().any(|argument| argument == "--using") })
        );
    }

    #[test]
    fn pair_failure_stops_before_later_targets_and_cleanup() {
        let root = tempdir().unwrap();
        fs::write(root.path().join("curl"), "").unwrap();
        let fnm = root.path().join("fnm");
        fs::write(&fnm, "").unwrap();
        let runner = PairRunner {
            fail_node: Some("16.19.0".to_owned()),
            ..PairRunner::default()
        };
        let mut prompt = NoopPrompt;
        let context = test_context(root.path(), &runner, &mut prompt);
        let manager = ManagerFact {
            kind: ManagerKind::Fnm,
            executable: Some(fnm),
            root: root.path().join("fnm-data"),
        };

        assert!(install_pairs(&context, &manager).is_err());
        let commands = runner.commands.lock().unwrap();
        assert!(
            !commands
                .iter()
                .any(|command| { command.args.iter().any(|argument| argument == "20.11.0") })
        );
    }

    fn test_context<'a>(
        root: &Path,
        runner: &'a PairRunner,
        prompt: &'a mut NoopPrompt,
    ) -> AppContext<'a> {
        let mut environment = BTreeMap::new();
        environment.insert(
            OsString::from("PATH"),
            std::env::join_paths([root]).unwrap(),
        );
        AppContext {
            runner,
            prompt,
            home: HomePaths {
                home: root.join("home"),
                temp_root: root.to_path_buf(),
                cwd: root.to_path_buf(),
            },
            environment,
        }
    }

    #[derive(Default)]
    struct PairRunner {
        commands: Mutex<Vec<crate::command::CommandSpec>>,
        fail_node: Option<String>,
    }

    impl Runner for PairRunner {
        fn run(
            &self,
            command: &crate::command::CommandSpec,
        ) -> Result<crate::command::CommandResult> {
            self.commands.lock().unwrap().push(command.clone());
            let arguments = command
                .args
                .iter()
                .map(|argument| argument.to_string_lossy().into_owned())
                .collect::<Vec<_>>();
            let target = arguments
                .windows(2)
                .find_map(|pair| (pair[0] == "--using").then(|| pair[1].clone()))
                .or_else(|| {
                    arguments
                        .iter()
                        .find(|argument| {
                            argument
                                .chars()
                                .next()
                                .is_some_and(|character| character.is_ascii_digit())
                        })
                        .cloned()
                });
            if target.as_deref() == self.fail_node.as_deref()
                && arguments.iter().any(|argument| argument == "node")
            {
                return Ok(crate::command::CommandResult {
                    status: 1,
                    stdout: String::new(),
                    stderr: "node failed".to_owned(),
                });
            }
            let stdout = if arguments.iter().any(|argument| argument == "node")
                && arguments.iter().any(|argument| argument == "--version")
            {
                format!("v{}\n", target.unwrap_or_else(|| "0.0.0".to_owned()))
            } else if arguments.iter().any(|argument| argument == "pnpm")
                && arguments.iter().any(|argument| argument == "--version")
            {
                let version = if target.as_deref() == Some("14.21.3")
                    || target.as_deref() == Some("16.19.0")
                {
                    "7.4.1"
                } else if target.as_deref() == Some("20.11.0") {
                    "9.7.0"
                } else {
                    "10.12.4"
                };
                format!("{version}\n")
            } else if arguments.iter().any(|argument| argument == "-e") {
                "owned".to_owned()
            } else {
                String::new()
            };
            Ok(crate::command::CommandResult {
                status: 0,
                stdout,
                stderr: String::new(),
            })
        }
    }

    struct NoopPrompt;

    impl Prompter for NoopPrompt {
        fn select(&mut self, _: &str, _: &[&str]) -> Result<usize> {
            Ok(0)
        }

        fn confirm(&mut self, _: &str) -> Result<bool> {
            Ok(true)
        }
    }
}
