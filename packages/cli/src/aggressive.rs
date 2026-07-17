use std::{
    collections::{BTreeMap, BTreeSet},
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
};

use serde_json::Value;
use tempfile::{Builder, TempDir};

use crate::{
    cleanup::{
        cleanup_shell_configuration, execute_targets, merge_outcome, provider_evidence,
        relevant_homebrew_targets, remove_bun_globals, remove_fnm_data_root,
        remove_fnm_multishell_root, remove_known_path, remove_nvm_root,
    },
    command::{CommandResult, CommandSpec, inherited_proxy_env, redact},
    context::AppContext,
    error::{AppError, Result},
    fs::{atomic_write, read_optional, remove_file_safe},
    inventory::{
        GlobalInventory, detect_references, inspect_environment, inventory_legacy_globals,
    },
    model::{
        CleanupAction, CleanupTarget, GlobalCandidate, GlobalResult, GlobalStatus, ManagerKind,
        NODE_MIRROR, PACKAGE_REGISTRY, PNPM_VERSIONS, ReferenceFact, StageOutcome, TOOLCHAINS,
        VITE_PLUS_INSTALLER_URL,
    },
    nrm::configure_taobao_and_zz,
    platform::{executable_candidates, first_executable},
    shell::{reconcile_vite_loader, shell_config_plan, validate_zdotdir},
};

#[derive(Clone, Debug)]
pub struct VitePlusInstall {
    pub vp: PathBuf,
    pub home: PathBuf,
    pub version: String,
    pub default_node: String,
    pub default_pnpm: String,
}

#[derive(Clone, Debug)]
pub struct GlobalStage {
    pub inventory: GlobalInventory,
    pub results: Vec<GlobalResult>,
}

#[derive(Clone, Debug)]
pub struct AggressiveCleanupPlan {
    pub targets: Vec<CleanupTarget>,
    pub nvm_roots: Vec<PathBuf>,
    pub fnm_data_roots: Vec<PathBuf>,
    pub fnm_multishell_roots: Vec<PathBuf>,
    pub fnm_launchers: Vec<PathBuf>,
    pub cargo_fnm: bool,
    pub bun_packages: Vec<String>,
    pub references: Vec<ReferenceFact>,
    pub unaffected_reference_count: usize,
    pub global_failures: Vec<GlobalResult>,
}

pub fn install(context: &AppContext<'_>) -> Result<VitePlusInstall> {
    let home = context.home.vite_plus_home();
    let vp = home.join("bin/vp");
    let environment = vite_environment(context, &home);
    let version = progress_step(context, 1, "准备 Vite+", || {
        match usable_vp(context, &vp, &environment) {
            Some(version) => Ok(version),
            None => install_vp(context, &home, &environment),
        }
    })?;

    let bootstrap = TempDir::new_in(&context.home.temp_root)
        .map_err(|error| AppError::io("create Vite+ bootstrap directory", None, error))?;
    let node = home.join("bin/node");
    let default_node = progress_step(context, 2, "初始化 default Node", || {
        run_vp(
            context,
            &vp,
            &environment,
            bootstrap.path(),
            ["env", "setup"],
            "setup Vite+ default environment",
        )?;
        require_version(
            run_program(
                context,
                &node,
                &environment,
                Some(bootstrap.path()),
                ["--version"],
            )?,
            "verify Vite+ default Node",
        )
    })?;
    let pnpm = home.join("bin/pnpm");
    let default_pnpm = progress_step(context, 3, "安装 default pnpm", || {
        run_vp(
            context,
            &vp,
            &environment,
            bootstrap.path(),
            ["install", "-g", "pnpm"],
            "install Vite+ default pnpm",
        )?;
        require_version(
            run_program(
                context,
                &pnpm,
                &environment,
                Some(bootstrap.path()),
                ["--version"],
            )?,
            "verify Vite+ default pnpm",
        )
    })?;

    for (index, pair) in TOOLCHAINS.iter().enumerate() {
        progress_step(
            context,
            index + 4,
            &format!("预装 Node {}", pair.node),
            || {
                if std::env::consts::OS == "macos"
                    && std::env::consts::ARCH == "aarch64"
                    && pair.node == "14.21.3"
                {
                    install_node14_x64(
                        context,
                        &vp,
                        &home,
                        &environment,
                        &version,
                        bootstrap.path(),
                    )
                } else {
                    run_vp(
                        context,
                        &vp,
                        &environment,
                        bootstrap.path(),
                        ["env", "install", pair.node],
                        &format!("preinstall Node {}", pair.node),
                    )
                    .map(|_| ())
                }
            },
        )?;
    }
    for (index, version) in PNPM_VERSIONS.iter().enumerate() {
        progress_step(
            context,
            index + 9,
            &format!("预热 pnpm {version}"),
            || prewarm_pnpm(context, &pnpm, &environment, version),
        )?;
    }
    progress_step(context, 12, "安装 nrm", || {
        run_vp(
            context,
            &vp,
            &environment,
            bootstrap.path(),
            ["install", "-g", "nrm"],
            "install Vite+ nrm",
        )
        .map(|_| ())
    })?;
    Ok(VitePlusInstall {
        vp,
        home,
        version,
        default_node,
        default_pnpm,
    })
}

fn progress_step<T>(
    context: &AppContext<'_>,
    step: usize,
    message: &str,
    run: impl FnOnce() -> Result<T>,
) -> Result<T> {
    let message = format!("[{step}/12] {message}");
    context.prompt.start_progress(&message)?;
    match run() {
        Ok(value) => {
            context
                .prompt
                .finish_progress(&format!("{message}：完成"))?;
            Ok(value)
        }
        Err(error) => {
            let _ = context.prompt.fail_progress(&format!("{message}：失败"));
            Err(error)
        }
    }
}

pub fn configure(context: &AppContext<'_>, install: &VitePlusInstall) -> Result<()> {
    validate_zdotdir(&context.home.home, &context.environment)?;
    let environment = vite_environment(context, &install.home);
    let mut snapshots = configuration_snapshots(context)?;
    let configured = (|| {
        configure_taobao_and_zz(
            context.runner,
            &install.home.join("bin/nrm"),
            &environment,
            &context.home.home.join(".nrmrc"),
        )?;
        configure_shell_blocks(context, &mut snapshots)
    })();
    if let Err(error) = configured {
        let rollback = match restore_configuration_snapshots(context, &snapshots) {
            Ok(()) => "shell 配置已按 expected-content guard 回滚".to_owned(),
            Err(rollback_error) => format!("shell 配置回滚失败：{rollback_error}"),
        };
        return Err(AppError::Invalid(format!(
            "{error}；{rollback}；nrm 外部状态未自动回滚"
        )));
    }
    Ok(())
}

pub fn configure_global_environment(
    context: &AppContext<'_>,
    install: &VitePlusInstall,
) -> Result<GlobalStage> {
    let environment_snapshot = inspect_environment(context);
    let inventory = inventory_legacy_globals(context, &environment_snapshot);
    let environment = vite_environment(context, &install.home);
    let fixture = TempDir::new_in(&context.home.temp_root)
        .map_err(|error| AppError::io("create Vite+ global fixture", None, error))?;
    let specs = inventory
        .candidates
        .iter()
        .map(|candidate| format!("{}@{}", candidate.name, candidate.version))
        .collect::<Vec<_>>();
    let bulk_error = if specs.is_empty() {
        None
    } else {
        let mut args = vec!["install".to_owned(), "-g".to_owned()];
        args.extend(specs);
        let result = run_vp_vec(context, &install.vp, &environment, fixture.path(), args)?;
        (!result.success()).then(|| command_detail(&result))
    };
    let listed = run_vp(
        context,
        &install.vp,
        &environment,
        fixture.path(),
        ["list", "-g", "--json"],
        "read Vite+ global packages",
    )?;
    let actual = decode_vp_globals(&listed.stdout)?;
    let results = global_results(&inventory.candidates, &actual, bulk_error.as_deref());
    Ok(GlobalStage { inventory, results })
}

pub fn cleanup_plan(context: &AppContext<'_>, globals: &GlobalStage) -> AggressiveCleanupPlan {
    let environment = inspect_environment(context);
    let mut targets = relevant_homebrew_targets(&environment.formulas);
    for provider in &environment.pnpm_providers {
        match provider.kind {
            crate::model::PnpmProviderKind::Standalone => {
                if let Some(home) = &provider.prefix {
                    targets.push(CleanupTarget {
                        label: format!("PNPM_HOME {}", home.display()),
                        action: CleanupAction::RemovePnpmHome(home.clone()),
                        evidence: provider_evidence(provider),
                        affected_packages: provider.globals.clone(),
                    });
                }
            }
            crate::model::PnpmProviderKind::Unknown => targets.push(CleanupTarget {
                label: format!("unknown pnpm {}", provider.pnpm_path.display()),
                action: CleanupAction::ReportOnly,
                evidence: provider_evidence(provider),
                affected_packages: provider.globals.clone(),
            }),
            _ => {}
        }
    }
    deduplicate_cleanup_targets(&mut targets);
    let nvm_roots: Vec<PathBuf> = environment
        .managers
        .iter()
        .filter(|manager| manager.kind == ManagerKind::Nvm)
        .map(|manager| manager.root.clone())
        .collect();
    let fnm_data_roots: Vec<PathBuf> = environment
        .managers
        .iter()
        .filter(|manager| manager.kind == ManagerKind::Fnm)
        .map(|manager| manager.root.clone())
        .collect();
    let fnm_multishell_roots = fnm_multishell_roots(context);
    let fnm_launchers = fnm_launchers(context);
    let cargo_fnm = cargo_has_fnm(context);
    let bun_packages = globals
        .inventory
        .packages
        .iter()
        .filter(|package| package.provider == "bun")
        .map(|package| package.name.clone())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let remove_nvm = !nvm_roots.is_empty()
        || environment
            .formulas
            .iter()
            .any(|formula| formula.name == "nvm");
    let remove_fnm = !fnm_data_roots.is_empty()
        || environment
            .formulas
            .iter()
            .any(|formula| formula.name == "fnm");
    let remove_pnpm = targets
        .iter()
        .any(|target| matches!(target.action, CleanupAction::RemovePnpmHome(_)));
    let mut reference_roots = nvm_roots
        .iter()
        .chain(&fnm_data_roots)
        .chain(&fnm_multishell_roots)
        .chain(&fnm_launchers)
        .cloned()
        .collect::<Vec<_>>();
    for target in &targets {
        match &target.action {
            CleanupAction::RemovePnpmHome(path) | CleanupAction::RemovePath(path) => {
                reference_roots.push(path.clone());
            }
            _ => {}
        }
    }
    for formula in &environment.formulas {
        if let Some(prefix) = &formula.prefix {
            reference_roots.push(prefix.clone());
        }
        reference_roots.extend(formula.relevant_files.iter().map(PathBuf::from));
    }
    reference_roots.sort();
    reference_roots.dedup();
    let reference_scan = detect_references(
        context,
        &reference_roots,
        remove_nvm,
        remove_fnm,
        remove_pnpm,
    );
    let global_failures = globals
        .results
        .iter()
        .filter(|result| result.status != GlobalStatus::Installed)
        .cloned()
        .collect();
    AggressiveCleanupPlan {
        targets,
        nvm_roots,
        fnm_data_roots,
        fnm_multishell_roots,
        fnm_launchers,
        cargo_fnm,
        bun_packages,
        references: reference_scan.facts,
        unaffected_reference_count: reference_scan.unaffected_count,
        global_failures,
    }
}

pub fn execute_cleanup(context: &AppContext<'_>, plan: &AggressiveCleanupPlan) -> StageOutcome {
    let mut outcome = cleanup_shell_configuration(context);
    merge_outcome(&mut outcome, execute_targets(context, &plan.targets));
    for root in &plan.nvm_roots {
        match remove_nvm_root(&context.home.home, root) {
            Ok(()) => outcome.note(format!("已删除 nvm data {}", root.display())),
            Err(error) => {
                outcome.failure(format!("删除 nvm data {} 失败：{error}", root.display()))
            }
        }
    }
    for root in &plan.fnm_data_roots {
        match remove_fnm_data_root(&context.home.home, root) {
            Ok(()) => outcome.note(format!("已删除 fnm data {}", root.display())),
            Err(error) => {
                outcome.failure(format!("删除 fnm data {} 失败：{error}", root.display()))
            }
        }
    }
    for root in &plan.fnm_multishell_roots {
        match remove_fnm_multishell_root(&context.home.home, root) {
            Ok(()) => outcome.note(format!("已删除 fnm multishell {}", root.display())),
            Err(error) => outcome.failure(format!(
                "删除 fnm multishell {} 失败：{error}",
                root.display()
            )),
        }
    }
    for launcher in &plan.fnm_launchers {
        match remove_known_path(&context.home.home, launcher) {
            Ok(()) => outcome.note(format!("已删除 fnm launcher {}", launcher.display())),
            Err(error) => outcome.failure(format!(
                "删除 fnm launcher {} 失败：{error}",
                launcher.display()
            )),
        }
    }
    if plan.cargo_fnm {
        match run_cargo_uninstall_fnm(context) {
            Ok(()) => outcome.note("已执行 cargo uninstall fnm".to_owned()),
            Err(error) => outcome.failure(format!("cargo uninstall fnm 失败：{error}")),
        }
    }
    merge_outcome(
        &mut outcome,
        remove_bun_globals(context, &plan.bun_packages),
    );
    if !plan.references.is_empty() {
        outcome.note(format!(
            "已报告 {} 条旧 runtime 风险引用",
            plan.references.len()
        ));
    }
    if plan.unaffected_reference_count > 0 {
        outcome.note(format!(
            "已过滤 {} 条不受 cleanup 影响的引用候选",
            plan.unaffected_reference_count
        ));
    }
    for failed in &plan.global_failures {
        outcome.failure(format!(
            "Vite+ global 未达到目标：{}@{}",
            failed.name, failed.expected_version
        ));
    }
    outcome
}

pub fn decode_vp_globals(value: &str) -> Result<BTreeMap<String, String>> {
    let value = serde_json::from_str::<Value>(value).map_err(|error| AppError::Decode {
        action: "decode vp list -g --json".to_owned(),
        detail: error.to_string(),
    })?;
    let values = value
        .as_array()
        .or_else(|| value.get("packages").and_then(Value::as_array))
        .ok_or_else(|| AppError::Decode {
            action: "decode vp list -g --json".to_owned(),
            detail: "expected array or packages array".to_owned(),
        })?;
    let mut packages = BTreeMap::new();
    for package in values {
        let Some(name) = package.get("name").and_then(Value::as_str) else {
            continue;
        };
        let Some(version) = package.get("version").and_then(Value::as_str) else {
            continue;
        };
        packages.insert(name.to_owned(), version.to_owned());
    }
    Ok(packages)
}

fn usable_vp(
    context: &AppContext<'_>,
    vp: &Path,
    environment: &BTreeMap<OsString, OsString>,
) -> Option<String> {
    vp.is_file()
        .then(|| run_program(context, vp, environment, None, ["--version"]))
        .transpose()
        .ok()
        .flatten()
        .and_then(|result| result.success().then_some(result))
        .and_then(|result| first_version(&format!("{}\n{}", result.stdout, result.stderr)))
}

fn install_vp(
    context: &AppContext<'_>,
    home: &Path,
    environment: &BTreeMap<OsString, OsString>,
) -> Result<String> {
    let installer = Builder::new()
        .prefix("nlab-vite-plus-")
        .tempfile_in(&context.home.temp_root)
        .map_err(|error| AppError::io("create Vite+ installer file", None, error))?;
    let installer_path = installer.path().to_path_buf();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&installer_path, fs::Permissions::from_mode(0o700)).map_err(
            |error| {
                AppError::io(
                    "set installer permissions",
                    Some(installer_path.clone()),
                    error,
                )
            },
        )?;
    }
    let curl = first_executable("curl", &context.environment)
        .ok_or_else(|| AppError::Invalid("curl is required for Vite+ installation".to_owned()))?;
    let mut download = CommandSpec::new(
        curl,
        [
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--retry",
            "3",
            "--retry-all-errors",
            "--connect-timeout",
            "10",
            "--max-time",
            "300",
            "--output",
            installer_path.to_string_lossy().as_ref(),
            VITE_PLUS_INSTALLER_URL,
        ],
    );
    download.env = environment.clone();
    context
        .runner
        .run(&download)?
        .require_success("download Vite+ installer", &[])?;
    let mut execute = CommandSpec::new("bash", [installer_path.to_string_lossy().as_ref()]);
    execute.env = environment.clone();
    execute.remove_env.extend([
        OsString::from("VP_VERSION"),
        OsString::from("VP_LOCAL_TGZ"),
        OsString::from("VP_PR_VERSION"),
    ]);
    context
        .runner
        .run(&execute)?
        .require_success("run Vite+ upstream installer", &[])?;
    usable_vp(context, &home.join("bin/vp"), environment).ok_or_else(|| {
        AppError::Invalid("upstream installer produced no usable canonical Vite+ CLI".to_owned())
    })
}

fn prewarm_pnpm(
    context: &AppContext<'_>,
    pnpm: &Path,
    environment: &BTreeMap<OsString, OsString>,
    version: &str,
) -> Result<()> {
    let fixture = TempDir::new_in(&context.home.temp_root)
        .map_err(|error| AppError::io("create pnpm fixture", None, error))?;
    let package = serde_json::json!({
        "name": format!("nlab-pnpm-warm-{version}"),
        "private": true,
        "packageManager": format!("pnpm@{version}"),
    });
    fs::write(
        fixture.path().join("package.json"),
        format!(
            "{}\n",
            serde_json::to_string_pretty(&package).expect("serializable fixture")
        ),
    )
    .map_err(|error| AppError::io("write pnpm fixture", None, error))?;
    require_version(
        run_program(
            context,
            pnpm,
            environment,
            Some(fixture.path()),
            ["--version"],
        )?,
        &format!("prewarm pnpm {version}"),
    )?;
    Ok(())
}

fn install_node14_x64(
    context: &AppContext<'_>,
    vp: &Path,
    home: &Path,
    environment: &BTreeMap<OsString, OsString>,
    version: &str,
    workspace: &Path,
) -> Result<()> {
    let curl = first_executable("curl", &context.environment).ok_or_else(|| {
        AppError::Invalid("curl is required for macOS x64 Vite+ bootstrap".to_owned())
    })?;
    let archive = workspace.join("vite-plus-cli-darwin-x64.tgz");
    let unpacked = workspace.join("vite-plus-x64");
    fs::create_dir_all(&unpacked).map_err(|error| {
        AppError::io("create x64 Vite+ directory", Some(unpacked.clone()), error)
    })?;
    let url = format!(
        "{PACKAGE_REGISTRY}@voidzero-dev/vite-plus-cli-darwin-x64/-/vite-plus-cli-darwin-x64-{version}.tgz"
    );
    let mut download = CommandSpec::new(
        curl,
        [
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--retry",
            "3",
            "--output",
            archive.to_string_lossy().as_ref(),
            url.as_str(),
        ],
    );
    download.env = environment.clone();
    context
        .runner
        .run(&download)?
        .require_success("download matching x64 Vite+ CLI", &[])?;
    let mut unpack = CommandSpec::new(
        "tar",
        [
            "-xzf",
            archive.to_string_lossy().as_ref(),
            "--strip-components=1",
            "-C",
            unpacked.to_string_lossy().as_ref(),
        ],
    );
    unpack.env = environment.clone();
    context
        .runner
        .run(&unpack)?
        .require_success("unpack matching x64 Vite+ CLI", &[])?;
    let x64_vp = unpacked.join("vp");
    let mut inspect = CommandSpec::new(
        "arch",
        ["-x86_64", x64_vp.to_string_lossy().as_ref(), "--version"],
    );
    inspect.env = environment.clone();
    let actual = require_version(
        context.runner.run(&inspect)?,
        "verify matching x64 Vite+ CLI",
    )?;
    if actual != version {
        return Err(AppError::Invalid(format!(
            "matching x64 Vite+ CLI version differs: expected {version}, got {actual}"
        )));
    }
    let mut command = CommandSpec::new(
        "arch",
        [
            "-x86_64",
            x64_vp.to_string_lossy().as_ref(),
            "env",
            "install",
            "14.21.3",
        ],
    )
    .cwd(workspace);
    command.env = environment.clone();
    command
        .env
        .insert(OsString::from("VP_HOME"), OsString::from(home.as_os_str()));
    context
        .runner
        .run(&command)?
        .require_success("preinstall Node 14 x64 through matching Vite+ CLI", &[])?;
    let _ = vp;
    Ok(())
}

fn configure_shell_blocks(context: &AppContext<'_>, snapshots: &mut [FileSnapshot]) -> Result<()> {
    for (shell, path, enabled) in shell_config_plan(&context.home.home, &context.environment)
        .into_iter()
        .filter(|(_, path, enabled)| path.exists() || *enabled)
    {
        let snapshot = snapshots
            .iter_mut()
            .find(|snapshot| snapshot.path == path)
            .ok_or_else(|| {
                AppError::Invalid(format!("missing shell snapshot: {}", path.display()))
            })?;
        let current = read_optional(&path)?;
        let text = current
            .as_deref()
            .map(|content| String::from_utf8_lossy(content).into_owned())
            .unwrap_or_default();
        let next = reconcile_vite_loader(&text, shell, enabled);
        if current.as_deref() == Some(next.as_bytes()) || current.is_none() && next.is_empty() {
            continue;
        }
        let expected_written = next.into_bytes();
        atomic_write(
            &context.home.home,
            &path,
            current.as_deref(),
            &expected_written,
        )?;
        snapshot.expected_written = Some(expected_written);
    }
    Ok(())
}

#[derive(Clone)]
struct FileSnapshot {
    path: PathBuf,
    original: Option<Vec<u8>>,
    expected_written: Option<Vec<u8>>,
}

fn configuration_snapshots(context: &AppContext<'_>) -> Result<Vec<FileSnapshot>> {
    shell_config_plan(&context.home.home, &context.environment)
        .into_iter()
        .map(|(_, path, _)| path)
        .map(|path| {
            let original = read_optional(&path)?;
            Ok(FileSnapshot {
                path,
                original,
                expected_written: None,
            })
        })
        .collect()
}

fn restore_configuration_snapshots(
    context: &AppContext<'_>,
    snapshots: &[FileSnapshot],
) -> Result<()> {
    for snapshot in snapshots {
        let Some(expected) = &snapshot.expected_written else {
            continue;
        };
        let current = read_optional(&snapshot.path)?;
        if current.as_deref() != Some(expected.as_slice()) {
            continue;
        }
        match (&snapshot.original, current.as_deref()) {
            (None, Some(_)) => remove_file_safe(&context.home.home, &snapshot.path)?,
            (Some(original), _) => {
                atomic_write(&context.home.home, &snapshot.path, Some(expected), original)?
            }
            (None, None) => {}
        }
    }
    Ok(())
}

fn vite_environment(context: &AppContext<'_>, home: &Path) -> BTreeMap<OsString, OsString> {
    let mut environment = inherited_proxy_env(&context.environment);
    environment.insert(OsString::from("VP_HOME"), home.as_os_str().to_os_string());
    environment.insert(
        OsString::from("VP_NODE_DIST_MIRROR"),
        OsString::from(NODE_MIRROR),
    );
    environment.insert(
        OsString::from("NPM_CONFIG_REGISTRY"),
        OsString::from(PACKAGE_REGISTRY),
    );
    environment.insert(
        OsString::from("npm_config_registry"),
        OsString::from(PACKAGE_REGISTRY),
    );
    let inherited_path = context.env("PATH").unwrap_or_default();
    let path = std::env::join_paths(
        std::iter::once(home.join("bin"))
            .chain(std::env::split_paths(&OsString::from(inherited_path))),
    )
    .unwrap_or_default();
    environment.insert(OsString::from("PATH"), path);
    environment.insert(OsString::from("CI"), OsString::from("true"));
    environment
}

fn run_vp<const N: usize>(
    context: &AppContext<'_>,
    vp: &Path,
    environment: &BTreeMap<OsString, OsString>,
    cwd: &Path,
    args: [&str; N],
    action: &str,
) -> Result<CommandResult> {
    let result = run_program(context, vp, environment, Some(cwd), args)?;
    result.require_success(action, &[])?;
    Ok(result)
}

fn run_vp_vec(
    context: &AppContext<'_>,
    vp: &Path,
    environment: &BTreeMap<OsString, OsString>,
    cwd: &Path,
    args: Vec<String>,
) -> Result<CommandResult> {
    let mut command = CommandSpec::new(vp, args);
    command.cwd = Some(cwd.to_path_buf());
    command.env = environment.clone();
    context.runner.run(&command)
}

fn run_program<const N: usize>(
    context: &AppContext<'_>,
    program: &Path,
    environment: &BTreeMap<OsString, OsString>,
    cwd: Option<&Path>,
    args: [&str; N],
) -> Result<CommandResult> {
    let mut command = CommandSpec::new(program, args);
    command.env = environment.clone();
    command.cwd = cwd.map(Path::to_path_buf);
    context.runner.run(&command)
}

fn require_version(result: CommandResult, action: &str) -> Result<String> {
    result.require_success(action, &[])?;
    first_version(&format!("{}\n{}", result.stdout, result.stderr)).ok_or_else(|| {
        AppError::Decode {
            action: action.to_owned(),
            detail: "no exact semver in output".to_owned(),
        }
    })
}

fn first_version(value: &str) -> Option<String> {
    value
        .split(|character: char| {
            !(character.is_ascii_alphanumeric() || character == '.' || character == '-')
        })
        .find_map(|token| {
            let token = token.trim_start_matches('v');
            semver::Version::parse(token)
                .ok()
                .filter(|parsed| parsed.to_string() == token)
                .map(|_| token.to_owned())
        })
}

fn global_results(
    candidates: &[GlobalCandidate],
    actual: &BTreeMap<String, String>,
    bulk_error: Option<&str>,
) -> Vec<GlobalResult> {
    candidates
        .iter()
        .map(|candidate| {
            let actual_version = actual.get(&candidate.name);
            let status = if actual_version == Some(&candidate.version) {
                GlobalStatus::Installed
            } else {
                GlobalStatus::Failed
            };
            let detail = match (status, actual_version, bulk_error) {
                (GlobalStatus::Installed, _, _) => None,
                (_, Some(actual), _) => {
                    Some(format!("expected {}, got {actual}", candidate.version))
                }
                (_, None, Some(error)) => Some(error.to_owned()),
                (_, None, None) => Some("missing from vp list -g --json".to_owned()),
            };
            GlobalResult {
                name: candidate.name.clone(),
                expected_version: candidate.version.clone(),
                status,
                detail,
            }
        })
        .collect()
}

fn command_detail(result: &CommandResult) -> String {
    let detail = result
        .stderr
        .lines()
        .rev()
        .find(|line| !line.trim().is_empty())
        .or_else(|| {
            result
                .stdout
                .lines()
                .rev()
                .find(|line| !line.trim().is_empty())
        })
        .unwrap_or("vp install -g returned non-zero")
        .trim()
        .to_owned();
    redact(&detail, &[])
}

fn fnm_multishell_roots(context: &AppContext<'_>) -> Vec<PathBuf> {
    let mut roots = BTreeSet::new();
    for candidate in [
        context.env("FNM_MULTISHELL_PATH").map(PathBuf::from),
        Some(context.home.home.join(".local/state/fnm_multishells")),
        Some(context.home.home.join("Library/Caches/fnm_multishells")),
        context
            .env("XDG_RUNTIME_DIR")
            .map(|root| PathBuf::from(root).join("fnm_multishells")),
        context
            .env("XDG_STATE_HOME")
            .map(|root| PathBuf::from(root).join("fnm_multishells")),
    ] {
        if let Some(root) = candidate
            .filter(|path| path.is_dir())
            .and_then(|path| fnm_multishell_root(&path))
        {
            roots.insert(root);
        }
    }
    roots.into_iter().collect()
}

fn fnm_multishell_root(candidate: &Path) -> Option<PathBuf> {
    candidate
        .ancestors()
        .find(|path| {
            path.file_name()
                .is_some_and(|name| name == "fnm_multishells")
        })
        .map(Path::to_path_buf)
}

fn fnm_launchers(context: &AppContext<'_>) -> Vec<PathBuf> {
    let mut launchers = BTreeSet::new();
    for candidate in [
        context.home.home.join(".fnm/bin/fnm"),
        context.home.home.join(".local/share/fnm/fnm"),
        context.home.home.join(".local/bin/fnm"),
        context.home.home.join(".cargo/bin/fnm"),
    ] {
        if candidate.is_file() || candidate.is_symlink() {
            launchers.insert(candidate);
        }
    }
    for candidate in executable_candidates("fnm", &context.environment) {
        if candidate.starts_with(&context.home.home) {
            launchers.insert(candidate);
        }
    }
    launchers.into_iter().collect()
}

fn cargo_has_fnm(context: &AppContext<'_>) -> bool {
    let Some(cargo) = first_executable("cargo", &context.environment) else {
        return false;
    };
    context
        .runner
        .run(&CommandSpec::new(cargo, ["install", "--list"]))
        .map(|result| {
            result.success()
                && result
                    .stdout
                    .lines()
                    .any(|line| line.trim_start().starts_with("fnm v"))
        })
        .unwrap_or(false)
}

fn run_cargo_uninstall_fnm(context: &AppContext<'_>) -> Result<()> {
    let cargo = first_executable("cargo", &context.environment)
        .ok_or_else(|| AppError::Invalid("cargo disappeared during fnm cleanup".to_owned()))?;
    let result = context
        .runner
        .run(&CommandSpec::new(cargo, ["uninstall", "fnm"]))?;
    result.require_success("cargo uninstall fnm", &[])
}

fn deduplicate_cleanup_targets(targets: &mut Vec<CleanupTarget>) {
    let mut seen = BTreeSet::new();
    targets.retain(|target| seen.insert(format!("{}\0{}", target.label, target.action)));
}

#[cfg(test)]
mod tests {
    use std::{
        cell::RefCell,
        collections::BTreeMap,
        ffi::OsString,
        fs,
        path::{Path, PathBuf},
        sync::Mutex,
    };

    use tempfile::tempdir;

    use crate::{
        cli::Prompter,
        command::{CommandResult, CommandSpec, Runner},
        context::AppContext,
        error::{AppError, Result},
        model::{
            GlobalCandidate, GlobalPackage, GlobalStatus, NODE_MIRROR, PACKAGE_REGISTRY,
            PackageSource,
        },
        platform::HomePaths,
    };

    use super::{
        FileSnapshot, VitePlusInstall, configuration_snapshots, configure_global_environment,
        configure_shell_blocks, decode_vp_globals, fnm_multishell_root, global_results, install_vp,
        progress_step, restore_configuration_snapshots, vite_environment,
    };

    #[test]
    fn normalizes_fnm_session_path_to_multishell_root() {
        let root = Path::new("/home/me/.local/state/fnm_multishells");
        let session = root.join("12345/bin");

        assert_eq!(fnm_multishell_root(&session).as_deref(), Some(root));
        assert_eq!(fnm_multishell_root(Path::new("/home/me/.fnm")), None);
    }

    #[test]
    fn progress_step_reports_success_and_failure() {
        let root = tempdir().unwrap();
        let runner = GlobalRunner::default();
        let mut prompt = ProgressPrompt::default();
        {
            let context = AppContext {
                runner: &runner,
                prompt: &mut prompt,
                home: HomePaths {
                    home: root.path().join("home"),
                    temp_root: root.path().to_path_buf(),
                    cwd: root.path().to_path_buf(),
                },
                environment: BTreeMap::new(),
            };

            assert_eq!(
                progress_step(&context, 4, "预装 Node", || Ok(42)).unwrap(),
                42
            );
            assert!(
                progress_step(&context, 5, "预装 Node", || -> Result<()> {
                    Err(AppError::Invalid("failed".to_owned()))
                })
                .is_err()
            );
        }

        assert_eq!(
            prompt.events.into_inner(),
            [
                "start:[4/12] 预装 Node",
                "finish:[4/12] 预装 Node：完成",
                "start:[5/12] 预装 Node",
                "fail:[5/12] 预装 Node：失败",
            ]
        );
    }

    #[test]
    fn installer_file_survives_download_and_execution() {
        let root = tempdir().unwrap();
        let home = root.path().join("home/.vite-plus");
        let path_bin = root.path().join("bin");
        fs::create_dir_all(home.join("bin")).unwrap();
        fs::create_dir_all(&path_bin).unwrap();
        fs::write(path_bin.join("curl"), "").unwrap();
        fs::write(home.join("bin/vp"), "").unwrap();
        let environment =
            BTreeMap::from([(OsString::from("PATH"), path_bin.as_os_str().to_os_string())]);
        let runner = InstallerRunner;
        let mut prompt = NoopPrompt;
        let context = AppContext {
            runner: &runner,
            prompt: &mut prompt,
            home: HomePaths {
                home: root.path().join("home"),
                temp_root: root.path().to_path_buf(),
                cwd: root.path().to_path_buf(),
            },
            environment: environment.clone(),
        };

        assert_eq!(install_vp(&context, &home, &environment).unwrap(), "1.2.3");
    }

    #[test]
    fn vp_json_decoder_ignores_extra_fields() {
        let packages =
            decode_vp_globals(r#"[{"name":"eslint","version":"9.10.0","path":"/ignored"}]"#)
                .unwrap();

        assert_eq!(packages.get("eslint").map(String::as_str), Some("9.10.0"));
    }

    #[test]
    fn global_readback_marks_bulk_partial_results_without_retry() {
        let candidates = vec![
            candidate("eslint", "9.10.0"),
            candidate("typescript", "5.6.3"),
        ];
        let actual = BTreeMap::from([("eslint".to_owned(), "9.10.0".to_owned())]);
        let results = global_results(&candidates, &actual, Some("network failed"));

        assert_eq!(results[0].status, GlobalStatus::Installed);
        assert_eq!(results[1].status, GlobalStatus::Failed);
    }

    #[test]
    fn vite_calls_get_taobao_mirror_and_only_standard_proxy_environment() {
        let root = tempdir().unwrap();
        let runner = GlobalRunner::default();
        let mut prompt = NoopPrompt;
        let context = AppContext {
            runner: &runner,
            prompt: &mut prompt,
            home: HomePaths {
                home: root.path().join("home"),
                temp_root: root.path().to_path_buf(),
                cwd: root.path().to_path_buf(),
            },
            environment: BTreeMap::from([
                (OsString::from("PATH"), OsString::from("/usr/bin")),
                (
                    OsString::from("HTTPS_PROXY"),
                    OsString::from("http://127.0.0.1:7890"),
                ),
                (OsString::from("UNRELATED"), OsString::from("ignored")),
            ]),
        };

        let environment = vite_environment(&context, Path::new("/work/.vite-plus"));

        assert_eq!(
            environment.get(&OsString::from("NPM_CONFIG_REGISTRY")),
            Some(&OsString::from(PACKAGE_REGISTRY))
        );
        assert_eq!(
            environment.get(&OsString::from("VP_NODE_DIST_MIRROR")),
            Some(&OsString::from(NODE_MIRROR))
        );
        assert!(environment.contains_key(&OsString::from("HTTPS_PROXY")));
        assert!(!environment.contains_key(&OsString::from("UNRELATED")));
        assert!(
            environment
                .get(&OsString::from("PATH"))
                .is_some_and(|path| path.to_string_lossy().starts_with("/work/.vite-plus/bin"))
        );
    }

    #[test]
    fn configuration_restore_only_replaces_the_expected_managed_shell_content() {
        let root = tempdir().unwrap();
        let home = root.path().join("home");
        fs::create_dir(&home).unwrap();
        let config = home.join(".zshrc");
        fs::write(&config, "original\n").unwrap();
        let runner = GlobalRunner::default();
        let mut prompt = NoopPrompt;
        let context = AppContext {
            runner: &runner,
            prompt: &mut prompt,
            home: HomePaths {
                home: home.clone(),
                temp_root: root.path().to_path_buf(),
                cwd: root.path().to_path_buf(),
            },
            environment: BTreeMap::new(),
        };
        let snapshot = FileSnapshot {
            path: config.clone(),
            original: Some(b"original\n".to_vec()),
            expected_written: Some(b"managed\n".to_vec()),
        };

        fs::write(&config, "user changed\n").unwrap();
        restore_configuration_snapshots(&context, std::slice::from_ref(&snapshot)).unwrap();
        assert_eq!(fs::read_to_string(&config).unwrap(), "user changed\n");

        fs::write(&config, "managed\n").unwrap();
        restore_configuration_snapshots(&context, &[snapshot]).unwrap();
        assert_eq!(fs::read_to_string(config).unwrap(), "original\n");
    }

    #[test]
    fn fish_configuration_creates_zshenv_and_converges_duplicate_loaders() {
        let root = tempdir().unwrap();
        let home = root.path().join("home");
        let bin = root.path().join("bin");
        fs::create_dir_all(home.join(".config/fish/conf.d")).unwrap();
        fs::create_dir(&bin).unwrap();
        fs::write(bin.join("zsh"), "").unwrap();
        fs::write(bin.join("fish"), "").unwrap();
        fs::write(
            home.join(".zshrc"),
            "keep-zsh\n# Vite+ bin (https://viteplus.dev)\n. \"$HOME/.vite-plus/env\"\n",
        )
        .unwrap();
        fs::write(
            home.join(".config/fish/config.fish"),
            "keep-fish\n# >>> nlab-node-env-init vite-plus >>>\nold\n# <<< nlab-node-env-init vite-plus <<<\n",
        )
        .unwrap();
        fs::write(
            home.join(".config/fish/conf.d/vite-plus.fish"),
            "# Vite+ bin (https://viteplus.dev)\nsource \"$HOME/.vite-plus/env.fish\"\n",
        )
        .unwrap();
        let runner = GlobalRunner::default();
        let mut prompt = NoopPrompt;
        let context = AppContext {
            runner: &runner,
            prompt: &mut prompt,
            home: HomePaths {
                home: home.clone(),
                temp_root: root.path().to_path_buf(),
                cwd: root.path().to_path_buf(),
            },
            environment: BTreeMap::from([
                (
                    OsString::from("SHELL"),
                    OsString::from("/opt/homebrew/bin/fish"),
                ),
                (OsString::from("PATH"), bin.as_os_str().to_os_string()),
            ]),
        };
        let mut snapshots = configuration_snapshots(&context).unwrap();

        configure_shell_blocks(&context, &mut snapshots).unwrap();

        let zshenv = fs::read_to_string(home.join(".zshenv")).unwrap();
        let zshrc = fs::read_to_string(home.join(".zshrc")).unwrap();
        let fish_config = fs::read_to_string(home.join(".config/fish/config.fish")).unwrap();
        let fish_snippet =
            fs::read_to_string(home.join(".config/fish/conf.d/vite-plus.fish")).unwrap();
        assert!(zshenv.contains("nlab-node-env-init vite-plus"));
        assert!(zshenv.contains("$VP_HOME/env"));
        assert_eq!(zshrc, "keep-zsh\n");
        assert_eq!(fish_config, "keep-fish\n");
        assert!(fish_snippet.contains("nlab-node-env-init vite-plus"));
        assert_eq!(fish_snippet.matches("env.fish").count(), 2);
    }

    #[test]
    fn bulk_failure_still_reads_once_and_uses_actual_vp_global_list() {
        let root = tempdir().unwrap();
        let home = root.path().join("home");
        let package = home.join(".bun/install/global/node_modules/eslint/package.json");
        fs::create_dir_all(package.parent().unwrap()).unwrap();
        fs::write(
            &package,
            r#"{"name":"eslint","version":"9.10.0","bin":{"eslint":"bin/eslint.js"}}"#,
        )
        .unwrap();
        let runner = GlobalRunner::default();
        let mut prompt = NoopPrompt;
        let mut environment = BTreeMap::new();
        environment.insert(OsString::from("PATH"), OsString::from("/usr/bin"));
        let context = AppContext {
            runner: &runner,
            prompt: &mut prompt,
            home: HomePaths {
                home: home.clone(),
                temp_root: root.path().to_path_buf(),
                cwd: root.path().to_path_buf(),
            },
            environment,
        };
        let install = VitePlusInstall {
            vp: PathBuf::from("/nlab/vp"),
            home: home.join(".vite-plus"),
            version: "1.2.3".to_owned(),
            default_node: "22.0.0".to_owned(),
            default_pnpm: "10.0.0".to_owned(),
        };

        let stage = configure_global_environment(&context, &install).unwrap();

        assert_eq!(stage.results[0].status, GlobalStatus::Installed);
        let commands = runner.commands.lock().unwrap();
        assert_eq!(
            commands
                .iter()
                .filter(|command| command.args.first().is_some_and(|arg| arg == "install"))
                .count(),
            1
        );
        assert_eq!(
            commands
                .iter()
                .filter(|command| command.args.first().is_some_and(|arg| arg == "list"))
                .count(),
            1
        );
    }

    fn candidate(name: &str, version: &str) -> GlobalCandidate {
        GlobalCandidate {
            name: name.to_owned(),
            version: version.to_owned(),
            origins: vec![GlobalPackage {
                name: name.to_owned(),
                version: version.to_owned(),
                source: PackageSource::Registry,
                provider: "test".to_owned(),
                node_version: None,
                bins: Vec::new(),
            }],
        }
    }

    #[derive(Default)]
    struct GlobalRunner {
        commands: Mutex<Vec<CommandSpec>>,
    }

    impl Runner for GlobalRunner {
        fn run(&self, command: &CommandSpec) -> Result<CommandResult> {
            self.commands.lock().unwrap().push(command.clone());
            let first = command
                .args
                .first()
                .map(|value| value.to_string_lossy())
                .unwrap_or_default();
            if first == "install" {
                return Ok(CommandResult {
                    status: 1,
                    stdout: String::new(),
                    stderr: "simulated partial failure".to_owned(),
                });
            }
            if first == "list" {
                return Ok(CommandResult {
                    status: 0,
                    stdout: r#"[{"name":"eslint","version":"9.10.0","extra":true}]"#.to_owned(),
                    stderr: String::new(),
                });
            }
            Ok(CommandResult {
                status: 0,
                stdout: String::new(),
                stderr: String::new(),
            })
        }
    }

    struct NoopPrompt;

    #[derive(Default)]
    struct ProgressPrompt {
        events: RefCell<Vec<String>>,
    }

    impl Prompter for ProgressPrompt {
        fn select(&mut self, _: &str, _: &[&str]) -> Result<usize> {
            unreachable!()
        }

        fn confirm(&mut self, _: &str) -> Result<bool> {
            unreachable!()
        }

        fn start_progress(&self, message: &str) -> Result<()> {
            self.events.borrow_mut().push(format!("start:{message}"));
            Ok(())
        }

        fn finish_progress(&self, message: &str) -> Result<()> {
            self.events.borrow_mut().push(format!("finish:{message}"));
            Ok(())
        }

        fn fail_progress(&self, message: &str) -> Result<()> {
            self.events.borrow_mut().push(format!("fail:{message}"));
            Ok(())
        }
    }

    struct InstallerRunner;

    impl Runner for InstallerRunner {
        fn run(&self, command: &CommandSpec) -> Result<CommandResult> {
            match command
                .program
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or_default()
            {
                "curl" => {
                    assert!(command.args.iter().any(|arg| arg == "--retry-all-errors"));
                    assert!(
                        command
                            .args
                            .windows(2)
                            .any(|args| args[0] == "--retry" && args[1] == "3")
                    );
                    let output = command
                        .args
                        .iter()
                        .position(|arg| arg == "--output")
                        .map(|index| PathBuf::from(&command.args[index + 1]))
                        .unwrap();
                    assert!(output.is_file());
                }
                "bash" => assert!(PathBuf::from(&command.args[0]).is_file()),
                "vp" => {
                    return Ok(CommandResult {
                        status: 0,
                        stdout: "vp 1.2.3".to_owned(),
                        stderr: String::new(),
                    });
                }
                program => panic!("unexpected command: {program}"),
            }
            Ok(CommandResult {
                status: 0,
                stdout: String::new(),
                stderr: String::new(),
            })
        }
    }

    impl Prompter for NoopPrompt {
        fn select(&mut self, _: &str, _: &[&str]) -> Result<usize> {
            Ok(0)
        }

        fn confirm(&mut self, _: &str) -> Result<bool> {
            Ok(true)
        }
    }
}
