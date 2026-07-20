use std::{
    ffi::OsString,
    fs::{self, File, OpenOptions, Permissions},
    io::Write,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
};

use semver::Version;
use serde_json::Value;
use tempfile::TempDir;

use crate::{
    command::{
        CommandSpec, OutputMode, fnm_exec_spec, inherited_proxy_env, nvm_exec_spec,
        require_exact_version,
    },
    context::AppContext,
    error::{AppError, Result},
    inventory::detect_managers,
    model::{
        ManagerFact, ManagerKind, NODE_MIRROR, PACKAGE_REGISTRY, PROJECT_TOOLCHAINS,
        VITE_PLUS_HOME_DIR,
    },
};

const NODE_VERSION_LINK: &str = ".nvmrc";

#[derive(Clone, Debug, Eq, PartialEq)]
struct SelectedToolchain {
    node: String,
    pnpm: String,
}

#[derive(Clone, Debug)]
enum FileState {
    Absent,
    Regular {
        bytes: Vec<u8>,
        permissions: Permissions,
    },
}

impl FileState {
    fn bytes(&self) -> Option<&[u8]> {
        match self {
            Self::Absent => None,
            Self::Regular { bytes, .. } => Some(bytes),
        }
    }

    fn same_state(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Absent, Self::Absent) => true,
            (
                Self::Regular {
                    bytes: left,
                    permissions: left_permissions,
                },
                Self::Regular {
                    bytes: right,
                    permissions: right_permissions,
                },
            ) => left == right && left_permissions.mode() == right_permissions.mode(),
            _ => false,
        }
    }
}

#[derive(Clone, Debug)]
enum NodeVersionState {
    Absent,
    Regular { bytes: Vec<u8> },
    Link { target: PathBuf },
}

impl NodeVersionState {
    fn already_canonical(&self) -> bool {
        matches!(self, Self::Link { target } if target == Path::new(NODE_VERSION_LINK))
    }
}

#[derive(Debug)]
struct ProjectSnapshot {
    root: PathBuf,
    nvmrc: FileState,
    node_version: NodeVersionState,
    package_json: FileState,
    package: Value,
}

#[derive(Clone, Debug)]
enum ProjectExecutor {
    VitePlus { executable: PathBuf },
    Manager(ManagerFact),
}

impl ProjectExecutor {
    fn label(&self) -> String {
        match self {
            Self::VitePlus { .. } => "Vite+".to_owned(),
            Self::Manager(manager) => format!("{} exact pair", manager.kind),
        }
    }
}

#[derive(Debug)]
struct MigrationPlan {
    selected: SelectedToolchain,
    nvmrc_bytes: Vec<u8>,
    package_bytes: Vec<u8>,
    preview: String,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum MigrationStatus {
    Cancelled,
    Completed,
    Partial,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MigrationSummary {
    pub status: MigrationStatus,
    pub node: String,
    pub pnpm: String,
    pub failure: Option<String>,
    pub completed_commands: Vec<String>,
    pub not_run_commands: Vec<String>,
}

#[derive(Debug)]
struct PackageManagerOutcome {
    completed: Vec<String>,
    not_run: Vec<String>,
    failure: Option<String>,
}

impl MigrationSummary {
    pub fn exit_code(&self) -> i32 {
        if self.status == MigrationStatus::Partial {
            1
        } else {
            0
        }
    }
}

pub fn run(context: &mut AppContext<'_>) -> Result<MigrationSummary> {
    context.prompt.intro("nlab-node-env-init zz")?;
    let snapshot = ProjectSnapshot::read(context)?;
    let selected = choose_toolchain(context.prompt)?;
    let needs_approval = pnpm_requires_approval(&selected.pnpm)?;
    let executor = choose_executor(context, &selected)?;
    let plan = MigrationPlan::build(&snapshot, selected, needs_approval, &executor.label())?;

    context.prompt.note("项目迁移预览", &plan.preview)?;
    if !context.prompt.confirm("确认写入项目声明并安装依赖吗？")? {
        context.prompt.cancel("已取消；项目未作修改。")?;
        return Ok(MigrationSummary {
            status: MigrationStatus::Cancelled,
            node: plan.selected.node,
            pnpm: plan.selected.pnpm,
            failure: None,
            completed_commands: Vec::new(),
            not_run_commands: Vec::new(),
        });
    }

    apply_declarations(&snapshot, &plan)?;

    let package_manager = run_package_manager(
        context,
        &snapshot,
        &plan.selected,
        needs_approval,
        &executor,
    )?;
    let status = if package_manager.failure.is_some() {
        MigrationStatus::Partial
    } else {
        MigrationStatus::Completed
    };

    Ok(MigrationSummary {
        status,
        node: plan.selected.node,
        pnpm: plan.selected.pnpm,
        failure: package_manager.failure,
        completed_commands: package_manager.completed,
        not_run_commands: package_manager.not_run,
    })
}

pub fn print_final(summary: &MigrationSummary) {
    match summary.status {
        MigrationStatus::Cancelled => {
            println!("结果：已取消，未修改项目。");
        }
        MigrationStatus::Completed => {
            println!("\n项目迁移完成");
            println!("- Node {}", summary.node);
            println!("- pnpm {}", summary.pnpm);
            println!("- 已写入 .nvmrc、.node-version 与 package.json#packageManager");
            println!("- 本地安装与 frozen install 复验通过");
            println!("请提交声明、lockfile 与 pnpm build policy 的实际变化。");
        }
        MigrationStatus::Partial => {
            println!("\n项目迁移部分完成");
            println!(
                "- 已写入 Node {} / pnpm {} 项目声明",
                summary.node, summary.pnpm
            );
            println!("- package manager 已产生的 lockfile、policy 或依赖内容不会自动回滚");
            if let Some(failure) = &summary.failure {
                println!("失败：{failure}");
            }
            for command in &summary.completed_commands {
                println!("完成：{command}");
            }
            for command in &summary.not_run_commands {
                println!("未执行：{command}");
            }
        }
    }
}

impl ProjectSnapshot {
    fn read(context: &AppContext<'_>) -> Result<Self> {
        let root = context.home.cwd.canonicalize().map_err(|error| {
            AppError::io(
                "resolve project root",
                Some(context.home.cwd.clone()),
                error,
            )
        })?;
        if !root.is_dir() {
            return Err(AppError::Invalid(format!(
                "project root is not a directory: {}",
                root.display()
            )));
        }

        let nvmrc = inspect_regular_file(&root.join(".nvmrc"), false, ".nvmrc")?;
        let node_version = inspect_node_version(&root.join(".node-version"))?;
        let package_json = inspect_regular_file(&root.join("package.json"), true, "package.json")?;
        let package_bytes = package_json
            .bytes()
            .expect("required package.json was checked");
        let package: Value =
            serde_json::from_slice(package_bytes).map_err(|error| AppError::Decode {
                action: "decode package.json".to_owned(),
                detail: error.to_string(),
            })?;
        if !package.is_object() {
            return Err(AppError::Decode {
                action: "decode package.json".to_owned(),
                detail: "root value must be an object".to_owned(),
            });
        }
        Ok(Self {
            root,
            nvmrc,
            node_version,
            package_json,
            package,
        })
    }
}

fn choose_executor(
    context: &mut AppContext<'_>,
    selected: &SelectedToolchain,
) -> Result<ProjectExecutor> {
    let fixture = TempDir::new_in(&context.home.temp_root)
        .map_err(|error| AppError::io("create executor probe directory", None, error))?;
    let mut candidates = Vec::new();
    let mut diagnostics = Vec::new();

    let vite_plus_home = match context.env("VP_HOME") {
        Some(value) => {
            let path = PathBuf::from(value);
            if path.is_absolute() {
                Some(path)
            } else {
                diagnostics.push("VP_HOME is not absolute".to_owned());
                None
            }
        }
        None => Some(context.home.home.join(VITE_PLUS_HOME_DIR)),
    };
    if let Some(home) = vite_plus_home {
        let executable = home.join("bin/vp");
        let ready = fs::metadata(&executable)
            .map(|metadata| metadata.is_file() && metadata.permissions().mode() & 0o111 != 0)
            .unwrap_or(false);
        if ready {
            let mut probe = CommandSpec::new(&executable, ["--version"]).cwd(fixture.path());
            add_project_environment(&mut probe, context);
            match context
                .runner
                .run(&probe)
                .and_then(|result| result.require_success("verify Vite+ executor", &[]))
            {
                Ok(()) => candidates.push(ProjectExecutor::VitePlus { executable }),
                Err(error) => diagnostics.push(format!("Vite+ unavailable: {error}")),
            }
        }
    }

    for manager in detect_managers(context) {
        match verify_manager_pair(context, &manager, selected, fixture.path()) {
            Ok(()) => candidates.push(ProjectExecutor::Manager(manager)),
            Err(error) => {
                diagnostics.push(format!("{} exact pair unavailable: {error}", manager.kind))
            }
        }
    }

    match candidates.len() {
        0 => {
            let detail = if diagnostics.is_empty() {
                "no Vite+, nvm, or fnm executor was detected".to_owned()
            } else {
                diagnostics.join("; ")
            };
            Err(AppError::Invalid(format!(
                "no executor provides Node {} / pnpm {} before project mutation: {detail}. Run the machine initializer or prepare the exact pair first",
                selected.node, selected.pnpm
            )))
        }
        1 => Ok(candidates.remove(0)),
        _ => {
            let labels = candidates
                .iter()
                .map(ProjectExecutor::label)
                .collect::<Vec<_>>();
            let choices = labels.iter().map(String::as_str).collect::<Vec<_>>();
            let index = context.prompt.select("选择项目依赖执行器", &choices)?;
            candidates
                .get(index)
                .cloned()
                .ok_or_else(|| AppError::Invalid("invalid project executor selection".to_owned()))
        }
    }
}

fn verify_manager_pair(
    context: &AppContext<'_>,
    manager: &ManagerFact,
    selected: &SelectedToolchain,
    cwd: &Path,
) -> Result<()> {
    let node = manager_command(
        context,
        manager,
        &selected.node,
        "node",
        &["--version"],
        cwd,
    )?;
    let result = context.runner.run(&node)?;
    require_exact_version(
        result,
        &selected.node,
        &format!("verify {} Node {}", manager.kind, selected.node),
    )?;

    let pnpm = manager_command(
        context,
        manager,
        &selected.node,
        "pnpm",
        &["--version"],
        cwd,
    )?;
    let result = context.runner.run(&pnpm)?;
    require_exact_version(
        result,
        &selected.pnpm,
        &format!("verify {} pnpm {}", manager.kind, selected.pnpm),
    )
}

fn manager_command(
    context: &AppContext<'_>,
    manager: &ManagerFact,
    node: &str,
    program: &str,
    arguments: &[&str],
    cwd: &Path,
) -> Result<CommandSpec> {
    let mut command = match manager.kind {
        ManagerKind::Nvm => nvm_exec_spec(&manager.root, node, program, arguments),
        ManagerKind::Fnm => fnm_exec_spec(
            manager.executable.as_deref().ok_or_else(|| {
                AppError::Invalid("fnm executable disappeared before project command".to_owned())
            })?,
            node,
            program,
            arguments,
        ),
    }
    .cwd(cwd);
    add_project_environment(&mut command, context);
    Ok(command)
}

fn add_project_environment(command: &mut CommandSpec, context: &AppContext<'_>) {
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
    command
        .env
        .entry(OsString::from("VP_NODE_DIST_MIRROR"))
        .or_insert_with(|| OsString::from(NODE_MIRROR));
}

impl MigrationPlan {
    fn build(
        snapshot: &ProjectSnapshot,
        selected: SelectedToolchain,
        needs_approval: bool,
        executor: &str,
    ) -> Result<Self> {
        let nvmrc_bytes = format!("{}\n", selected.node).into_bytes();
        let mut package = snapshot.package.clone();
        package
            .as_object_mut()
            .expect("package root checked during preflight")
            .insert(
                "packageManager".to_owned(),
                Value::String(format!("pnpm@{}", selected.pnpm)),
            );
        let mut package_bytes =
            serde_json::to_vec_pretty(&package).map_err(|error| AppError::Decode {
                action: "encode package.json".to_owned(),
                detail: error.to_string(),
            })?;
        package_bytes.push(b'\n');

        let nvmrc_action = file_action(&snapshot.nvmrc, &nvmrc_bytes);
        let package_action = file_action(&snapshot.package_json, &package_bytes);
        let node_version_action = if snapshot.node_version.already_canonical() {
            "保持现有相对 symlink"
        } else {
            match snapshot.node_version {
                NodeVersionState::Absent => "创建相对 symlink",
                NodeVersionState::Regular { .. } | NodeVersionState::Link { .. } => {
                    "替换为相对 symlink"
                }
            }
        };
        let approval = if needs_approval {
            "install（记录 pending builds） -> pnpm approve-builds（本机逐项决策） -> frozen install"
        } else {
            "pnpm install -> frozen install（该 pnpm 无 approve-builds 阶段）"
        };
        let before = snapshot
            .package
            .get("packageManager")
            .and_then(Value::as_str)
            .unwrap_or("未声明");
        let preview = format!(
            "项目：{}\n- .nvmrc：{nvmrc_action}为 {}\n- .node-version：{node_version_action} -> .nvmrc\n- package.json：{package_action} packageManager（{before} -> pnpm@{}）\n- 执行器：{executor}\n- 本地依赖：{approval}\n- 服务端：只运行 pnpm install --frozen-lockfile\n- package manager 生成的 lockfile/policy/node_modules 不在自动回滚范围",
            snapshot.root.display(),
            selected.node,
            selected.pnpm,
        );

        Ok(Self {
            selected,
            nvmrc_bytes,
            package_bytes,
            preview,
        })
    }
}

fn choose_toolchain(prompt: &mut dyn crate::cli::Prompter) -> Result<SelectedToolchain> {
    let mut node_labels = PROJECT_TOOLCHAINS
        .iter()
        .map(|toolchain| format!("Node {}（推荐 pnpm {}）", toolchain.node, toolchain.pnpm))
        .collect::<Vec<_>>();
    node_labels.push("自定义 exact Node version".to_owned());
    let node_choices = node_labels.iter().map(String::as_str).collect::<Vec<_>>();
    let node_choice = prompt.select("选择项目 Node 版本", &node_choices)?;
    let (node, recommended_pnpm) = if let Some(toolchain) = PROJECT_TOOLCHAINS.get(node_choice) {
        (toolchain.node.to_owned(), toolchain.pnpm.to_owned())
    } else if node_choice == PROJECT_TOOLCHAINS.len() {
        let node = read_exact_version(prompt, "输入 exact Node version（例如 20.11.1）")?;
        let recommended = recommended_pnpm(&Version::parse(&node).expect("validated semver"));
        (node, recommended.to_owned())
    } else {
        return Err(AppError::Invalid("invalid Node selection".to_owned()));
    };

    let pnpm_labels = [
        format!("使用推荐 pnpm {recommended_pnpm}"),
        "输入自定义 exact pnpm version".to_owned(),
    ];
    let pnpm_choices = pnpm_labels.iter().map(String::as_str).collect::<Vec<_>>();
    let pnpm = match prompt.select("选择项目 pnpm 版本", &pnpm_choices)? {
        0 => recommended_pnpm,
        1 => read_exact_version(prompt, "输入 exact pnpm version（例如 10.12.4）")?,
        _ => return Err(AppError::Invalid("invalid pnpm selection".to_owned())),
    };

    Ok(SelectedToolchain { node, pnpm })
}

fn read_exact_version(prompt: &mut dyn crate::cli::Prompter, title: &str) -> Result<String> {
    loop {
        let input = prompt.input(title)?;
        match Version::parse(input.trim()) {
            Ok(version) => return Ok(version.to_string()),
            Err(_) => prompt.note(
                "输入无效",
                "请输入 exact semver，例如 20.11.1；不接受 20、lts/* 或 ^20。",
            )?,
        }
    }
}

fn recommended_pnpm(node: &Version) -> &'static str {
    match node.major {
        0..=16 => PROJECT_TOOLCHAINS[0].pnpm,
        17..=20 => PROJECT_TOOLCHAINS[1].pnpm,
        _ => PROJECT_TOOLCHAINS[2].pnpm,
    }
}

fn pnpm_requires_approval(version: &str) -> Result<bool> {
    let version = Version::parse(version)
        .map_err(|error| AppError::Invalid(format!("invalid selected pnpm version: {error}")))?;
    if version.major == 10 && version < Version::new(10, 1, 0) {
        return Err(AppError::Invalid(
            "pnpm 10 versions before stable 10.1.0 have no approve-builds command; choose pnpm 10.1.0 or newer"
                .to_owned(),
        ));
    }
    Ok(version.major >= 10)
}

fn file_action(state: &FileState, next: &[u8]) -> &'static str {
    match state {
        FileState::Absent => "创建并写入",
        FileState::Regular { bytes, .. } if bytes == next => "保持",
        FileState::Regular { .. } => "原子更新为",
    }
}

fn inspect_regular_file(path: &Path, required: bool, label: &str) -> Result<FileState> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() => Err(AppError::UnsafePath(format!(
            "refuse to replace symlinked {label}: {}",
            path.display()
        ))),
        Ok(metadata) if metadata.is_file() => {
            let bytes = fs::read(path).map_err(|error| {
                AppError::io("read project file", Some(path.to_path_buf()), error)
            })?;
            Ok(FileState::Regular {
                bytes,
                permissions: metadata.permissions(),
            })
        }
        Ok(_) => Err(AppError::UnsafePath(format!(
            "{label} must be a regular file: {}",
            path.display()
        ))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound && !required => {
            Ok(FileState::Absent)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Err(AppError::Invalid(format!(
                "{label} is required in the project root: {}",
                path.display()
            )))
        }
        Err(error) => Err(AppError::io(
            "inspect project file",
            Some(path.to_path_buf()),
            error,
        )),
    }
}

fn inspect_node_version(path: &Path) -> Result<NodeVersionState> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            let target = fs::read_link(path).map_err(|error| {
                AppError::io(
                    "read .node-version symlink",
                    Some(path.to_path_buf()),
                    error,
                )
            })?;
            Ok(NodeVersionState::Link { target })
        }
        Ok(metadata) if metadata.is_file() => {
            let bytes = fs::read(path).map_err(|error| {
                AppError::io("read .node-version", Some(path.to_path_buf()), error)
            })?;
            Ok(NodeVersionState::Regular { bytes })
        }
        Ok(_) => Err(AppError::UnsafePath(format!(
            ".node-version must be a file or symlink: {}",
            path.display()
        ))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(NodeVersionState::Absent),
        Err(error) => Err(AppError::io(
            "inspect .node-version",
            Some(path.to_path_buf()),
            error,
        )),
    }
}

fn apply_declarations(snapshot: &ProjectSnapshot, plan: &MigrationPlan) -> Result<()> {
    let nvmrc_path = snapshot.root.join(".nvmrc");
    let package_path = snapshot.root.join("package.json");
    let node_version_path = snapshot.root.join(".node-version");
    let nvmrc_changed = snapshot.nvmrc.bytes() != Some(plan.nvmrc_bytes.as_slice());
    let package_changed = snapshot.package_json.bytes() != Some(plan.package_bytes.as_slice());

    if nvmrc_changed {
        atomic_write_project(
            &snapshot.root,
            &nvmrc_path,
            &snapshot.nvmrc,
            &plan.nvmrc_bytes,
        )?;
    }
    if package_changed
        && let Err(error) = atomic_write_project(
            &snapshot.root,
            &package_path,
            &snapshot.package_json,
            &plan.package_bytes,
        )
    {
        return Err(with_rollback(
            error,
            rollback_file(
                &snapshot.root,
                &nvmrc_path,
                &plan.nvmrc_bytes,
                &snapshot.nvmrc,
                nvmrc_changed,
            ),
        ));
    }
    if !snapshot.node_version.already_canonical()
        && let Err(error) =
            replace_node_version_link(&snapshot.root, &node_version_path, &snapshot.node_version)
    {
        let package_rollback = rollback_file(
            &snapshot.root,
            &package_path,
            &plan.package_bytes,
            &snapshot.package_json,
            package_changed,
        );
        let nvmrc_rollback = rollback_file(
            &snapshot.root,
            &nvmrc_path,
            &plan.nvmrc_bytes,
            &snapshot.nvmrc,
            nvmrc_changed,
        );
        return Err(with_rollbacks(error, [package_rollback, nvmrc_rollback]));
    }
    Ok(())
}

fn atomic_write_project(
    root: &Path,
    path: &Path,
    expected: &FileState,
    content: &[u8],
) -> Result<()> {
    ensure_direct_child(root, path)?;
    let current = inspect_regular_file(path, false, "project target")?;
    if !current.same_state(expected) {
        return Err(AppError::Invalid(format!(
            "refuse to overwrite concurrently changed file: {}",
            path.display()
        )));
    }

    let temp = unique_temp_path(path)?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|error| {
            AppError::io("create temporary project file", Some(temp.clone()), error)
        })?;
    if let Err(error) = file.write_all(content).and_then(|_| file.sync_all()) {
        let _ = fs::remove_file(&temp);
        return Err(AppError::io(
            "write temporary project file",
            Some(temp),
            error,
        ));
    }
    if let FileState::Regular { permissions, .. } = expected
        && let Err(error) = fs::set_permissions(&temp, permissions.clone())
    {
        let _ = fs::remove_file(&temp);
        return Err(AppError::io(
            "preserve project file permissions",
            Some(temp),
            error,
        ));
    }
    if let Err(error) = fs::rename(&temp, path) {
        let _ = fs::remove_file(&temp);
        return Err(AppError::io(
            "replace project file",
            Some(path.to_path_buf()),
            error,
        ));
    }
    sync_parent_best_effort(root);
    Ok(())
}

fn replace_node_version_link(root: &Path, path: &Path, expected: &NodeVersionState) -> Result<()> {
    ensure_direct_child(root, path)?;
    let current = inspect_node_version(path)?;
    if !same_node_version_state(&current, expected) {
        return Err(AppError::Invalid(format!(
            "refuse to overwrite concurrently changed file: {}",
            path.display()
        )));
    }
    let temp = unique_temp_path(path)?;
    std::os::unix::fs::symlink(NODE_VERSION_LINK, &temp).map_err(|error| {
        AppError::io(
            "create temporary .node-version symlink",
            Some(temp.clone()),
            error,
        )
    })?;
    if let Err(error) = fs::rename(&temp, path) {
        let _ = fs::remove_file(&temp);
        return Err(AppError::io(
            "replace .node-version symlink",
            Some(path.to_path_buf()),
            error,
        ));
    }
    sync_parent_best_effort(root);
    Ok(())
}

fn sync_parent_best_effort(root: &Path) {
    let _ = File::open(root).and_then(|directory| directory.sync_all());
}

fn same_node_version_state(left: &NodeVersionState, right: &NodeVersionState) -> bool {
    match (left, right) {
        (NodeVersionState::Absent, NodeVersionState::Absent) => true,
        (NodeVersionState::Regular { bytes: left }, NodeVersionState::Regular { bytes: right }) => {
            left == right
        }
        (NodeVersionState::Link { target: left }, NodeVersionState::Link { target: right }) => {
            left == right
        }
        _ => false,
    }
}

fn rollback_file(
    root: &Path,
    path: &Path,
    written: &[u8],
    original: &FileState,
    changed: bool,
) -> Result<()> {
    if !changed {
        return Ok(());
    }
    let current = inspect_regular_file(path, false, "rollback target")?;
    if current.bytes() != Some(written) {
        return Err(AppError::Invalid(format!(
            "rollback skipped because file changed again: {}",
            path.display()
        )));
    }
    match original {
        FileState::Absent => fs::remove_file(path).map_err(|error| {
            AppError::io("rollback new project file", Some(path.to_path_buf()), error)
        }),
        FileState::Regular { bytes, .. } => atomic_write_project(root, path, &current, bytes),
    }
}

fn with_rollback(error: AppError, rollback: Result<()>) -> AppError {
    with_rollbacks(error, [rollback])
}

fn with_rollbacks<const N: usize>(error: AppError, rollbacks: [Result<()>; N]) -> AppError {
    let failures = rollbacks
        .into_iter()
        .filter_map(Result::err)
        .map(|failure| failure.to_string())
        .collect::<Vec<_>>();
    if failures.is_empty() {
        error
    } else {
        AppError::Invalid(format!(
            "{error}; declaration rollback incomplete: {}",
            failures.join("; ")
        ))
    }
}

fn ensure_direct_child(root: &Path, path: &Path) -> Result<()> {
    if path.parent() != Some(root) {
        return Err(AppError::UnsafePath(format!(
            "project mutation target is not a direct child: {}",
            path.display()
        )));
    }
    Ok(())
}

fn unique_temp_path(path: &Path) -> Result<PathBuf> {
    let parent = path
        .parent()
        .ok_or_else(|| AppError::Invalid(format!("file has no parent: {}", path.display())))?;
    let name = path
        .file_name()
        .ok_or_else(|| AppError::Invalid(format!("file has no name: {}", path.display())))?
        .to_string_lossy();
    for nonce in 0..1000 {
        let candidate = parent.join(format!(".{name}.nlab-{}-{nonce}", std::process::id()));
        match fs::symlink_metadata(&candidate) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(candidate),
            Ok(_) => {}
            Err(error) => {
                return Err(AppError::io(
                    "inspect temporary project path",
                    Some(candidate),
                    error,
                ));
            }
        }
    }
    Err(AppError::Invalid(format!(
        "cannot allocate temporary sibling for {}",
        path.display()
    )))
}

fn run_package_manager(
    context: &mut AppContext<'_>,
    snapshot: &ProjectSnapshot,
    selected: &SelectedToolchain,
    needs_approval: bool,
    executor: &ProjectExecutor,
) -> Result<PackageManagerOutcome> {
    let mut commands = Vec::new();
    if needs_approval {
        commands.push((
            "安装依赖并记录待授权构建脚本",
            project_command(
                context,
                executor,
                selected,
                &snapshot.root,
                &["install", "--", "--config.strict-dep-builds=false"],
                &["install", "--config.strict-dep-builds=false"],
            )?,
        ));
        commands.push((
            "逐项处理依赖构建授权",
            project_command(
                context,
                executor,
                selected,
                &snapshot.root,
                &["pm", "approve-builds"],
                &["approve-builds"],
            )?,
        ));
    } else {
        commands.push((
            "安装项目依赖",
            project_command(
                context,
                executor,
                selected,
                &snapshot.root,
                &["install"],
                &["install"],
            )?,
        ));
    }
    commands.push((
        "以 frozen lockfile 复验",
        project_command(
            context,
            executor,
            selected,
            &snapshot.root,
            &["install", "--frozen-lockfile"],
            &["install", "--frozen-lockfile"],
        )?,
    ));

    let mut completed = Vec::new();
    for (index, (label, command)) in commands.iter().enumerate() {
        context.prompt.note("项目依赖", label)?;
        let result = context
            .runner
            .run(command)
            .and_then(|result| result.require_success(label, &[]));
        if let Err(error) = result {
            return Ok(PackageManagerOutcome {
                completed,
                not_run: commands[index + 1..]
                    .iter()
                    .map(|(label, _)| (*label).to_owned())
                    .collect(),
                failure: Some(format!("{label}：{error}")),
            });
        }
        completed.push((*label).to_owned());
    }
    Ok(PackageManagerOutcome {
        completed,
        not_run: Vec::new(),
        failure: None,
    })
}

fn project_command(
    context: &AppContext<'_>,
    executor: &ProjectExecutor,
    selected: &SelectedToolchain,
    root: &Path,
    vite_arguments: &[&str],
    pnpm_arguments: &[&str],
) -> Result<CommandSpec> {
    let mut command = match executor {
        ProjectExecutor::VitePlus { executable } => {
            let mut command = CommandSpec::new(
                executable,
                vite_arguments
                    .iter()
                    .map(|argument| OsString::from(*argument)),
            )
            .cwd(root);
            add_project_environment(&mut command, context);
            command
        }
        ProjectExecutor::Manager(manager) => manager_command(
            context,
            manager,
            &selected.node,
            "pnpm",
            pnpm_arguments,
            root,
        )?,
    };
    command.output = OutputMode::Inherit;
    Ok(command)
}

#[cfg(test)]
mod tests {
    use std::{
        collections::{BTreeMap, VecDeque},
        ffi::OsString,
        fs,
        os::unix::fs::{MetadataExt, PermissionsExt},
        path::{Path, PathBuf},
        sync::Mutex,
    };

    use semver::Version;
    use tempfile::TempDir;

    use super::{
        MigrationStatus, atomic_write_project, inspect_regular_file, pnpm_requires_approval,
        recommended_pnpm, run,
    };
    use crate::{
        cli::Prompter,
        command::{CommandResult, CommandSpec, Runner},
        context::AppContext,
        error::Result,
        model::PACKAGE_REGISTRY,
        platform::HomePaths,
    };

    #[derive(Default)]
    struct ScriptedPrompt {
        selections: VecDeque<usize>,
        inputs: VecDeque<String>,
        confirmations: VecDeque<bool>,
        mutate_before_confirm: Option<(PathBuf, Vec<u8>)>,
    }

    impl Prompter for ScriptedPrompt {
        fn select(&mut self, _: &str, _: &[&str]) -> Result<usize> {
            Ok(self.selections.pop_front().unwrap())
        }

        fn confirm(&mut self, _: &str) -> Result<bool> {
            if let Some((path, bytes)) = self.mutate_before_confirm.take() {
                fs::write(path, bytes).unwrap();
            }
            Ok(self.confirmations.pop_front().unwrap())
        }

        fn input(&mut self, _: &str) -> Result<String> {
            Ok(self.inputs.pop_front().unwrap())
        }

        fn note(&self, _: &str, _: &str) -> Result<()> {
            Ok(())
        }
    }

    struct FakeRunner {
        calls: Mutex<Vec<CommandSpec>>,
        fail_at: Option<usize>,
        manager_pair: Option<(String, String)>,
    }

    impl FakeRunner {
        fn successful() -> Self {
            Self {
                calls: Mutex::new(Vec::new()),
                fail_at: None,
                manager_pair: None,
            }
        }

        fn with_manager_pair(node: &str, pnpm: &str) -> Self {
            Self {
                calls: Mutex::new(Vec::new()),
                fail_at: None,
                manager_pair: Some((node.to_owned(), pnpm.to_owned())),
            }
        }
    }

    impl Runner for FakeRunner {
        fn run(&self, command: &CommandSpec) -> Result<CommandResult> {
            let mut calls = self.calls.lock().unwrap();
            calls.push(command.clone());
            let status = if self.fail_at == Some(calls.len() - 1) {
                17
            } else {
                0
            };
            let stdout = self
                .manager_pair
                .as_ref()
                .and_then(|(node, pnpm)| {
                    let arguments = command
                        .args
                        .iter()
                        .map(|argument| argument.to_string_lossy())
                        .collect::<Vec<_>>();
                    if arguments.iter().any(|argument| argument == "node")
                        && arguments.iter().any(|argument| argument == "--version")
                    {
                        Some(format!("v{node}\n"))
                    } else if arguments.iter().any(|argument| argument == "pnpm")
                        && arguments.iter().any(|argument| argument == "--version")
                    {
                        Some(format!("{pnpm}\n"))
                    } else {
                        None
                    }
                })
                .unwrap_or_default();
            Ok(CommandResult {
                status,
                stdout,
                stderr: String::new(),
            })
        }
    }

    struct Fixture {
        _temp: TempDir,
        home: PathBuf,
        project: PathBuf,
        vp_home: PathBuf,
    }

    impl Fixture {
        fn new(package_json: &str) -> Self {
            let temp = tempfile::tempdir().unwrap();
            let home = temp.path().join("home");
            let project = temp.path().join("project");
            let vp_home = home.join(".vite-plus");
            fs::create_dir_all(vp_home.join("bin")).unwrap();
            fs::create_dir_all(&project).unwrap();
            fs::write(vp_home.join("bin/vp"), "fixture").unwrap();
            let mut vp_permissions = fs::metadata(vp_home.join("bin/vp")).unwrap().permissions();
            vp_permissions.set_mode(0o755);
            fs::set_permissions(vp_home.join("bin/vp"), vp_permissions).unwrap();
            fs::write(project.join("package.json"), package_json).unwrap();
            Self {
                _temp: temp,
                home,
                project,
                vp_home,
            }
        }

        fn context<'a>(
            &'a self,
            runner: &'a dyn Runner,
            prompt: &'a mut dyn Prompter,
        ) -> AppContext<'a> {
            AppContext {
                runner,
                prompt,
                home: HomePaths {
                    home: self.home.clone(),
                    temp_root: self._temp.path().to_path_buf(),
                    cwd: self.project.clone(),
                },
                environment: BTreeMap::from([(
                    OsString::from("VP_HOME"),
                    self.vp_home.as_os_str().to_os_string(),
                )]),
            }
        }

        fn remove_vite_plus(&self) {
            fs::remove_file(self.vp_home.join("bin/vp")).unwrap();
        }

        fn add_nvm(&self) -> PathBuf {
            let root = self.home.join(".nvm");
            fs::create_dir_all(&root).unwrap();
            fs::write(root.join("nvm.sh"), "fixture").unwrap();
            root
        }

        fn add_fnm(&self) -> (PathBuf, PathBuf) {
            let bin = self.home.join("bin");
            let root = self.home.join(".local/share/fnm");
            fs::create_dir_all(root.join("node-versions")).unwrap();
            fs::create_dir_all(&bin).unwrap();
            let executable = bin.join("fnm");
            fs::write(&executable, "fixture").unwrap();
            (executable, root)
        }
    }

    fn preset_prompt(node_index: usize) -> ScriptedPrompt {
        ScriptedPrompt {
            selections: VecDeque::from([node_index, 0]),
            confirmations: VecDeque::from([true]),
            ..ScriptedPrompt::default()
        }
    }

    #[test]
    fn writes_preset_contract_and_runs_pnpm_10_approval_flow() {
        let fixture = Fixture::new("{\n  \"name\": \"demo\",\n  \"private\": true\n}\n");
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(3);
        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();

        assert_eq!(summary.status, MigrationStatus::Completed);
        assert_eq!(
            fs::read_to_string(fixture.project.join(".nvmrc")).unwrap(),
            "24.15.0\n"
        );
        assert_eq!(
            fs::read_link(fixture.project.join(".node-version")).unwrap(),
            Path::new(".nvmrc")
        );
        let package_text = fs::read_to_string(fixture.project.join("package.json")).unwrap();
        let package: serde_json::Value = serde_json::from_str(&package_text).unwrap();
        assert_eq!(package["name"], "demo");
        assert_eq!(package["private"], true);
        assert_eq!(package["packageManager"], "pnpm@10.12.4");
        assert!(package_text.find("\"name\"").unwrap() < package_text.find("\"private\"").unwrap());
        assert!(
            package_text.find("\"private\"").unwrap()
                < package_text.find("\"packageManager\"").unwrap()
        );

        let calls = runner.calls.lock().unwrap();
        assert_eq!(calls.len(), 4);
        assert_ne!(calls[0].cwd, Some(fixture.project.canonicalize().unwrap()));
        assert_eq!(calls[0].program, fixture.vp_home.join("bin/vp"));
        assert_eq!(calls[0].args, ["--version"]);
        assert_eq!(calls[0].output, crate::command::OutputMode::Capture);
        assert_eq!(
            calls[1].args,
            ["install", "--", "--config.strict-dep-builds=false"]
        );
        assert_eq!(calls[2].args, ["pm", "approve-builds"]);
        assert_eq!(calls[3].args, ["install", "--frozen-lockfile"]);
        assert!(
            calls[1..]
                .iter()
                .all(|call| call.program == fixture.vp_home.join("bin/vp"))
        );
        assert!(
            calls[1..]
                .iter()
                .all(|call| call.output == crate::command::OutputMode::Inherit)
        );
        assert!(calls.iter().all(|call| {
            call.env.get(&OsString::from("NPM_CONFIG_REGISTRY"))
                == Some(&OsString::from(PACKAGE_REGISTRY))
        }));
        assert!(
            calls
                .iter()
                .all(|call| !call.args.iter().any(|arg| arg == "--all"))
        );
    }

    #[test]
    fn pnpm_7_skips_approval() {
        let fixture = Fixture::new("{\"name\":\"demo\"}");
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(0);
        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();

        assert_eq!(summary.pnpm, "7.4.1");
        let calls = runner.calls.lock().unwrap();
        assert_eq!(calls.len(), 3);
        assert_eq!(calls[0].args, ["--version"]);
        assert_eq!(calls[1].args, ["install"]);
        assert_eq!(calls[2].args, ["install", "--frozen-lockfile"]);
    }

    #[test]
    fn pnpm_9_skips_approval() {
        let fixture = Fixture::new("{\"name\":\"demo\"}");
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(1);
        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();

        assert_eq!(summary.pnpm, "9.7.0");
        let calls = runner.calls.lock().unwrap();
        assert_eq!(calls.len(), 3);
        assert_eq!(calls[1].args, ["install"]);
        assert_eq!(calls[2].args, ["install", "--frozen-lockfile"]);
    }

    #[test]
    fn nvm_exact_pair_runs_zz_without_vite_plus() {
        let fixture = Fixture::new("{\"name\":\"demo\"}");
        fixture.remove_vite_plus();
        let nvm_root = fixture.add_nvm();
        let runner = FakeRunner::with_manager_pair("24.15.0", "10.12.4");
        let mut prompt = preset_prompt(3);
        let mut context = fixture.context(&runner, &mut prompt);
        context.environment.clear();

        let summary = run(&mut context).unwrap();

        assert_eq!(summary.status, MigrationStatus::Completed);
        assert_eq!(
            fs::read_to_string(fixture.project.join(".nvmrc")).unwrap(),
            "24.15.0\n"
        );
        let calls = runner.calls.lock().unwrap();
        assert_eq!(calls.len(), 5);
        assert!(calls.iter().all(|call| call.program == Path::new("bash")));
        assert!(
            calls[..2]
                .iter()
                .all(|call| call.output == crate::command::OutputMode::Capture)
        );
        assert!(
            calls[2..]
                .iter()
                .all(|call| call.output == crate::command::OutputMode::Inherit)
        );
        assert!(
            calls[..2]
                .iter()
                .all(|call| call.cwd != Some(fixture.project.canonicalize().unwrap()))
        );
        assert!(
            calls[2..]
                .iter()
                .all(|call| call.cwd == Some(fixture.project.canonicalize().unwrap()))
        );
        assert!(calls.iter().all(|call| {
            call.env.get(&OsString::from("NVM_DIR")) == Some(&nvm_root.as_os_str().to_os_string())
        }));
        let arguments = calls[2]
            .args
            .iter()
            .map(|argument| argument.to_string_lossy().into_owned())
            .collect::<Vec<_>>();
        assert!(arguments.ends_with(&[
            "pnpm".to_owned(),
            "install".to_owned(),
            "--config.strict-dep-builds=false".to_owned()
        ]));
        assert!(
            calls[3]
                .args
                .iter()
                .map(|argument| argument.to_string_lossy())
                .collect::<Vec<_>>()
                .ends_with(&["pnpm".into(), "approve-builds".into()])
        );
        assert!(
            calls[4]
                .args
                .iter()
                .map(|argument| argument.to_string_lossy())
                .collect::<Vec<_>>()
                .ends_with(&["pnpm".into(), "install".into(), "--frozen-lockfile".into()])
        );
        assert!(calls.iter().all(|call| {
            call.env.get(&OsString::from("NPM_CONFIG_REGISTRY"))
                == Some(&OsString::from(PACKAGE_REGISTRY))
                && !call.args.iter().any(|argument| argument == "--all")
        }));
    }

    #[test]
    fn fnm_exact_pair_runs_direct_pnpm_without_vite_plus() {
        let fixture = Fixture::new("{\"name\":\"demo\"}");
        fixture.remove_vite_plus();
        let (fnm, root) = fixture.add_fnm();
        let runner = FakeRunner::with_manager_pair("20.11.0", "9.7.0");
        let mut prompt = preset_prompt(1);
        let mut context = fixture.context(&runner, &mut prompt);
        context.environment = BTreeMap::from([
            (
                OsString::from("PATH"),
                fnm.parent().unwrap().as_os_str().to_os_string(),
            ),
            (OsString::from("FNM_DIR"), root.as_os_str().to_os_string()),
        ]);

        let summary = run(&mut context).unwrap();

        assert_eq!(summary.status, MigrationStatus::Completed);
        let calls = runner.calls.lock().unwrap();
        let exact = calls
            .iter()
            .filter(|call| call.args.iter().any(|argument| argument == "--using"))
            .collect::<Vec<_>>();
        assert_eq!(exact.len(), 4);
        assert!(exact.iter().all(|call| call.program == fnm));
        assert_eq!(
            exact[2]
                .args
                .iter()
                .map(|argument| argument.to_string_lossy().into_owned())
                .collect::<Vec<_>>(),
            ["exec", "--using", "20.11.0", "--", "pnpm", "install"]
        );
        assert_eq!(
            exact[3]
                .args
                .iter()
                .map(|argument| argument.to_string_lossy().into_owned())
                .collect::<Vec<_>>(),
            [
                "exec",
                "--using",
                "20.11.0",
                "--",
                "pnpm",
                "install",
                "--frozen-lockfile"
            ]
        );
    }

    #[test]
    fn no_capable_executor_fails_before_project_mutation() {
        let fixture = Fixture::new("{\"name\":\"demo\"}\n");
        fixture.remove_vite_plus();
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(1);
        let mut context = fixture.context(&runner, &mut prompt);
        context.environment.clear();

        let error = run(&mut context).unwrap_err();

        assert!(
            error
                .to_string()
                .contains("no executor provides Node 20.11.0 / pnpm 9.7.0")
        );
        assert!(!fixture.project.join(".nvmrc").exists());
        assert!(!fixture.project.join(".node-version").exists());
        assert_eq!(
            fs::read_to_string(fixture.project.join("package.json")).unwrap(),
            "{\"name\":\"demo\"}\n"
        );
        assert!(runner.calls.lock().unwrap().is_empty());
    }

    #[test]
    fn multiple_executors_are_selected_explicitly() {
        let fixture = Fixture::new("{}");
        fixture.add_nvm();
        let runner = FakeRunner::with_manager_pair("24.15.0", "10.12.4");
        let mut prompt = ScriptedPrompt {
            selections: VecDeque::from([3, 0, 1]),
            confirmations: VecDeque::from([true]),
            ..ScriptedPrompt::default()
        };

        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();

        assert_eq!(summary.status, MigrationStatus::Completed);
        let calls = runner.calls.lock().unwrap();
        assert_eq!(calls[0].program, fixture.vp_home.join("bin/vp"));
        assert!(
            calls
                .last()
                .is_some_and(|call| call.program == Path::new("bash"))
        );
    }

    #[test]
    fn updating_package_manager_preserves_its_field_position() {
        let fixture = Fixture::new(
            "{\n  \"name\": \"demo\",\n  \"packageManager\": \"pnpm@7.4.1\",\n  \"private\": true\n}\n",
        );
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(1);

        run(&mut fixture.context(&runner, &mut prompt)).unwrap();

        let package = fs::read_to_string(fixture.project.join("package.json")).unwrap();
        assert!(package.find("\"name\"").unwrap() < package.find("\"packageManager\"").unwrap());
        assert!(package.find("\"packageManager\"").unwrap() < package.find("\"private\"").unwrap());
    }

    #[test]
    fn custom_versions_retry_invalid_semver_and_use_custom_pnpm() {
        let fixture = Fixture::new("{}");
        let runner = FakeRunner::successful();
        let mut prompt = ScriptedPrompt {
            selections: VecDeque::from([4, 1]),
            inputs: VecDeque::from([
                "20".to_owned(),
                "18.20.4".to_owned(),
                "latest".to_owned(),
                "9.7.1".to_owned(),
            ]),
            confirmations: VecDeque::from([true]),
            ..ScriptedPrompt::default()
        };

        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();
        assert_eq!(summary.node, "18.20.4");
        assert_eq!(summary.pnpm, "9.7.1");
    }

    #[test]
    fn cancellation_is_zero_mutation_after_read_only_vite_probe() {
        let fixture = Fixture::new("{\"name\":\"demo\"}\n");
        let before = fs::read(fixture.project.join("package.json")).unwrap();
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(1);
        prompt.confirmations = VecDeque::from([false]);

        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();
        assert_eq!(summary.status, MigrationStatus::Cancelled);
        assert_eq!(
            fs::read(fixture.project.join("package.json")).unwrap(),
            before
        );
        assert!(!fixture.project.join(".nvmrc").exists());
        let calls = runner.calls.lock().unwrap();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].args, ["--version"]);
    }

    #[test]
    fn replaces_regular_or_broken_node_version_with_relative_symlink() {
        for target in ["regular", "broken-link"] {
            let fixture = Fixture::new("{}");
            let path = fixture.project.join(".node-version");
            if target == "regular" {
                fs::write(&path, "20.11.0\n").unwrap();
            } else {
                std::os::unix::fs::symlink("missing", &path).unwrap();
            }
            let runner = FakeRunner::successful();
            let mut prompt = preset_prompt(2);
            run(&mut fixture.context(&runner, &mut prompt)).unwrap();
            assert_eq!(fs::read_link(path).unwrap(), Path::new(".nvmrc"));
        }
    }

    #[test]
    fn invalid_package_fails_before_mutation() {
        let fixture = Fixture::new("[]");
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(0);

        assert!(run(&mut fixture.context(&runner, &mut prompt)).is_err());
        assert!(!fixture.project.join(".nvmrc").exists());
        assert!(runner.calls.lock().unwrap().is_empty());
    }

    #[test]
    fn node_version_directory_fails_before_mutation() {
        let fixture = Fixture::new("{}");
        fs::create_dir(fixture.project.join(".node-version")).unwrap();
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(0);

        assert!(run(&mut fixture.context(&runner, &mut prompt)).is_err());
        assert!(!fixture.project.join(".nvmrc").exists());
        assert!(runner.calls.lock().unwrap().is_empty());
    }

    #[test]
    fn existing_canonical_declarations_are_idempotent() {
        let fixture = Fixture::new("{\n  \"packageManager\": \"pnpm@9.7.0\"\n}\n");
        fs::write(fixture.project.join(".nvmrc"), "20.11.0\n").unwrap();
        std::os::unix::fs::symlink(".nvmrc", fixture.project.join(".node-version")).unwrap();
        let link_inode = fs::symlink_metadata(fixture.project.join(".node-version"))
            .unwrap()
            .ino();
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(1);

        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();
        assert_eq!(summary.status, MigrationStatus::Completed);
        assert_eq!(
            fs::read_link(fixture.project.join(".node-version")).unwrap(),
            Path::new(".nvmrc")
        );
        assert_eq!(
            fs::read_to_string(fixture.project.join(".nvmrc")).unwrap(),
            "20.11.0\n"
        );
        assert_eq!(
            fs::symlink_metadata(fixture.project.join(".node-version"))
                .unwrap()
                .ino(),
            link_inode
        );
    }

    #[test]
    fn symlinked_nvmrc_is_rejected_before_mutation() {
        let fixture = Fixture::new("{}");
        fs::write(fixture.project.join("elsewhere"), "20.11.0\n").unwrap();
        std::os::unix::fs::symlink("elsewhere", fixture.project.join(".nvmrc")).unwrap();
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(1);

        assert!(run(&mut fixture.context(&runner, &mut prompt)).is_err());
        assert!(!fixture.project.join(".node-version").exists());
        assert!(runner.calls.lock().unwrap().is_empty());
    }

    #[test]
    fn concurrent_package_change_rolls_back_new_nvmrc() {
        let fixture = Fixture::new("{\"name\":\"before\"}\n");
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(1);
        prompt.mutate_before_confirm = Some((
            fixture.project.join("package.json"),
            b"{\"name\":\"concurrent\"}\n".to_vec(),
        ));

        let error = run(&mut fixture.context(&runner, &mut prompt)).unwrap_err();
        assert!(error.to_string().contains("concurrently changed"));
        assert!(!fixture.project.join(".nvmrc").exists());
        assert_eq!(
            fs::read_to_string(fixture.project.join("package.json")).unwrap(),
            "{\"name\":\"concurrent\"}\n"
        );
        assert_eq!(runner.calls.lock().unwrap().len(), 1);
    }

    #[test]
    fn atomic_write_rejects_concurrent_permission_change() {
        let fixture = Fixture::new("{\"name\":\"demo\"}\n");
        let root = fixture.project.canonicalize().unwrap();
        let path = root.join("package.json");
        let expected = inspect_regular_file(&path, true, "package.json").unwrap();
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        permissions.set_mode(0o600);
        fs::set_permissions(&path, permissions).unwrap();

        let error =
            atomic_write_project(&root, &path, &expected, b"{\"name\":\"changed\"}\n").unwrap_err();

        assert!(error.to_string().contains("concurrently changed"));
        assert_eq!(fs::read_to_string(path).unwrap(), "{\"name\":\"demo\"}\n");
    }

    #[test]
    fn command_failure_stops_the_flow_and_reports_partial() {
        let fixture = Fixture::new("{}");
        let runner = FakeRunner {
            calls: Mutex::new(Vec::new()),
            fail_at: Some(1),
            manager_pair: None,
        };
        let mut prompt = preset_prompt(3);

        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();
        assert_eq!(summary.status, MigrationStatus::Partial);
        assert_eq!(summary.exit_code(), 1);
        assert_eq!(runner.calls.lock().unwrap().len(), 2);
        assert!(summary.completed_commands.is_empty());
        assert_eq!(
            summary.not_run_commands,
            ["逐项处理依赖构建授权", "以 frozen lockfile 复验"]
        );
        assert!(fixture.project.join(".nvmrc").exists());
    }

    #[test]
    fn approval_failure_reports_completed_and_not_run_steps() {
        let fixture = Fixture::new("{}");
        let runner = FakeRunner {
            calls: Mutex::new(Vec::new()),
            fail_at: Some(2),
            manager_pair: None,
        };
        let mut prompt = preset_prompt(3);

        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();

        assert_eq!(summary.status, MigrationStatus::Partial);
        assert_eq!(summary.completed_commands, ["安装依赖并记录待授权构建脚本"]);
        assert_eq!(summary.not_run_commands, ["以 frozen lockfile 复验"]);
        assert_eq!(runner.calls.lock().unwrap().len(), 3);
    }

    #[test]
    fn pnpm_11_uses_the_same_local_approval_flow() {
        let fixture = Fixture::new("{}");
        let runner = FakeRunner::successful();
        let mut prompt = ScriptedPrompt {
            selections: VecDeque::from([3, 1]),
            inputs: VecDeque::from(["11.11.0".to_owned()]),
            confirmations: VecDeque::from([true]),
            ..ScriptedPrompt::default()
        };

        let summary = run(&mut fixture.context(&runner, &mut prompt)).unwrap();
        assert_eq!(summary.status, MigrationStatus::Completed);
        let calls = runner.calls.lock().unwrap();
        assert_eq!(calls.len(), 4);
        assert_eq!(
            calls[1].args,
            ["install", "--", "--config.strict-dep-builds=false"]
        );
        assert_eq!(calls[2].args, ["pm", "approve-builds"]);
    }

    #[test]
    fn rejects_pnpm_10_0_before_project_mutation() {
        let fixture = Fixture::new("{}");
        let runner = FakeRunner::successful();
        let mut prompt = ScriptedPrompt {
            selections: VecDeque::from([3, 1]),
            inputs: VecDeque::from(["10.0.0".to_owned()]),
            confirmations: VecDeque::new(),
            ..ScriptedPrompt::default()
        };

        let error = run(&mut fixture.context(&runner, &mut prompt)).unwrap_err();
        assert!(error.to_string().contains("10.1.0"));
        assert!(!fixture.project.join(".nvmrc").exists());
        assert!(runner.calls.lock().unwrap().is_empty());
    }

    #[test]
    fn non_executable_or_broken_vite_fails_before_mutation() {
        let fixture = Fixture::new("{}");
        let mut permissions = fs::metadata(fixture.vp_home.join("bin/vp"))
            .unwrap()
            .permissions();
        permissions.set_mode(0o644);
        fs::set_permissions(fixture.vp_home.join("bin/vp"), permissions).unwrap();
        let runner = FakeRunner::successful();
        let mut prompt = preset_prompt(0);

        assert!(run(&mut fixture.context(&runner, &mut prompt)).is_err());
        assert!(runner.calls.lock().unwrap().is_empty());
        assert!(!fixture.project.join(".nvmrc").exists());

        let fixture = Fixture::new("{}");
        let runner = FakeRunner {
            calls: Mutex::new(Vec::new()),
            fail_at: Some(0),
            manager_pair: None,
        };
        let mut prompt = preset_prompt(0);
        assert!(run(&mut fixture.context(&runner, &mut prompt)).is_err());
        assert_eq!(runner.calls.lock().unwrap().len(), 1);
        assert!(!fixture.project.join(".nvmrc").exists());
    }

    #[test]
    fn recommendation_follows_supported_major_bands() {
        assert_eq!(
            recommended_pnpm(&Version::parse("16.20.0").unwrap()),
            "7.4.1"
        );
        assert_eq!(
            recommended_pnpm(&Version::parse("18.20.4").unwrap()),
            "9.7.0"
        );
        assert_eq!(
            recommended_pnpm(&Version::parse("22.0.0").unwrap()),
            "10.12.4"
        );
        assert!(pnpm_requires_approval("10.0.9").is_err());
        assert!(pnpm_requires_approval("10.1.0-alpha.1").is_err());
        assert!(pnpm_requires_approval("10.1.0").unwrap());
    }
}
