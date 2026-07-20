use crate::{
    aggressive, conservative,
    context::AppContext,
    error::Result,
    inventory::detect_managers,
    model::{
        CleanupAction, CleanupTarget, ManagerFact, ManagerKind, Mode, StageOutcome, StageReport,
        StageStatus, TOOLCHAINS,
    },
    platform::supported_platform,
};

#[derive(Clone, Debug, Default)]
pub struct RunSummary {
    pub outcome: StageOutcome,
    pub stages: Vec<StageReport>,
    pub cancelled_before_mutation: bool,
}

impl RunSummary {
    pub fn exit_code(&self) -> i32 {
        i32::from(self.outcome.incomplete)
    }
}

pub fn run(context: &mut AppContext<'_>) -> Result<RunSummary> {
    supported_platform()?;
    context.prompt.intro("nlab-node-env-init")?;
    let managers = detect_managers(context);
    let Some((mode, manager)) = choose_mode(context, &managers)? else {
        return Ok(RunSummary {
            cancelled_before_mutation: true,
            ..RunSummary::default()
        });
    };
    context
        .prompt
        .note("计划预览", &initial_preview(mode, manager.as_ref()))?;
    if !context.prompt.confirm("以上是首次计划；确认开始吗？")? {
        context.prompt.cancel("已取消；尚未修改环境。")?;
        return Ok(RunSummary {
            cancelled_before_mutation: true,
            ..RunSummary::default()
        });
    }
    match mode {
        Mode::Conservative => run_conservative(context, manager.expect("selected manager")),
        Mode::Aggressive => run_aggressive(context),
    }
}

fn choose_mode(
    context: &mut AppContext<'_>,
    managers: &[ManagerFact],
) -> Result<Option<(Mode, Option<ManagerFact>)>> {
    let selected = context.prompt.select(
        "选择初始化模式",
        &[
            "保守：复用已有 nvm/fnm，只安装固定 Node/pnpm pairs",
            "激进：使用 Vite+，迁移 global 后清理旧环境",
        ],
    )?;
    if selected == 1 {
        return Ok(Some((Mode::Aggressive, None)));
    }
    let candidates = managers
        .iter()
        .filter(|manager| matches!(manager.kind, ManagerKind::Nvm | ManagerKind::Fnm))
        .cloned()
        .collect::<Vec<_>>();
    if candidates.is_empty() {
        println!("未检测到 nvm/fnm；保守模式不能安装新的 manager。");
        if context.prompt.confirm("改用激进模式（Vite+）吗？")? {
            return Ok(Some((Mode::Aggressive, None)));
        }
        return Ok(None);
    }
    if candidates.len() == 1 {
        return Ok(Some((Mode::Conservative, candidates.into_iter().next())));
    }
    let choices = candidates
        .iter()
        .map(|manager| match manager.kind {
            ManagerKind::Nvm => "nvm",
            ManagerKind::Fnm => "fnm",
        })
        .collect::<Vec<_>>();
    let index = context.prompt.select("选择保守模式 manager", &choices)?;
    Ok(Some((Mode::Conservative, candidates.get(index).cloned())))
}

fn run_conservative(context: &mut AppContext<'_>, manager: ManagerFact) -> Result<RunSummary> {
    println!("开始保守模式：{}", manager.kind);
    let shell_plan = conservative::plan_shell_hooks(context, &manager)?;
    let selections = conservative::install_pairs(context, &manager)?;
    let shell_updates = conservative::apply_shell_hooks(context, shell_plan)?;
    println!("五组 Node/pnpm 已安装；开始 fresh 探测 pnpm provider。");
    let targets = conservative::cleanup_plan(context, &selections);
    render_cleanup_preview(&targets, &[], 0, &[]);
    if !context
        .prompt
        .confirm("确认清理以上非保留 pnpm provider 吗？")?
    {
        let mut outcome = StageOutcome::success("保守模式安装已完成");
        record_shell_updates(&mut outcome, &shell_updates);
        outcome.failure("用户拒绝后续 pnpm provider 清理；新安装保持，旧 provider 未改动");
        return Ok(RunSummary {
            outcome,
            stages: Vec::new(),
            cancelled_before_mutation: false,
        });
    }
    let mut outcome = conservative::execute_cleanup(context, &targets);
    record_shell_updates(&mut outcome, &shell_updates);
    let residual = conservative::cleanup_plan(context, &selections);
    if residual
        .iter()
        .any(|target| !matches!(target.action, CleanupAction::Keep))
    {
        outcome.failure("fresh provider 探测仍发现待清理或未知 pnpm provider".to_owned());
    }
    Ok(RunSummary {
        outcome,
        stages: Vec::new(),
        cancelled_before_mutation: false,
    })
}

fn record_shell_updates(outcome: &mut StageOutcome, updates: &[conservative::ShellHookUpdate]) {
    for update in updates {
        outcome.note(format!(
            "已配置 {} 自动切换 {}；请在 {} 中执行：{}",
            update.shell.label(),
            update.path.display(),
            update.shell.label(),
            update.source_command
        ));
    }
}

fn run_aggressive(context: &mut AppContext<'_>) -> Result<RunSummary> {
    let mut stages = Vec::new();
    println!("阶段 1/4：安装 Vite+、默认工具链与版本集合。");
    let install = match aggressive::install(context) {
        Ok(install) => install,
        Err(error) => {
            return Ok(aggressive_failure(
                stages,
                "安装 Vite+ 与工具链",
                error,
                &["配置 nrm 与 shell", "迁移 globals", "清理旧环境"],
                "安装阶段已完成的 additive mutation 保留，未执行 destructive cleanup",
            ));
        }
    };
    stages.push(StageReport {
        name: "安装 Vite+ 与工具链".to_owned(),
        status: StageStatus::Completed,
        detail: format!(
            "Vite+ {}；default Node {}；pnpm {}",
            install.version, install.default_node, install.default_pnpm
        ),
    });
    println!(
        "Vite+ {} 就绪；default Node {}，pnpm {}。",
        install.version, install.default_node, install.default_pnpm
    );
    println!("阶段 2/4：配置 nrm taobao/zz 与 Vite+ shell block。");
    if let Err(error) = aggressive::configure(context, &install) {
        return Ok(aggressive_failure(
            stages,
            "配置 nrm 与 shell",
            error,
            &["迁移 globals", "清理旧环境"],
            "Vite+ 与已安装 runtime/package 保留；配置错误详情含条件回滚结果",
        ));
    }
    stages.push(StageReport {
        name: "配置 nrm 与 shell".to_owned(),
        status: StageStatus::Completed,
        detail: "nrm taobao/zz 与 Vite+ shell block 已配置".to_owned(),
    });
    println!("阶段 3/4：fresh 探测旧 globals，并只发一条批量 vp install -g。 ");
    let globals = match aggressive::configure_global_environment(context, &install) {
        Ok(globals) => globals,
        Err(error) => {
            return Ok(aggressive_failure(
                stages,
                "迁移 globals",
                error,
                &["清理旧环境"],
                "Vite+/runtime/nrm/shell 与已成功安装的 global 保留，未执行旧环境清理",
            ));
        }
    };
    render_globals(&globals);
    let failed_globals = globals
        .results
        .iter()
        .filter(|result| result.status != crate::model::GlobalStatus::Installed)
        .count();
    stages.push(StageReport {
        name: "迁移 globals".to_owned(),
        status: if failed_globals == 0 {
            StageStatus::Completed
        } else {
            StageStatus::Partial
        },
        detail: format!(
            "{} 个候选，{} 个未达到目标；仍进入 cleanup preview",
            globals.results.len(),
            failed_globals
        ),
    });
    println!("阶段 4/4：fresh 探测旧环境与删除范围。");
    let plan = aggressive::cleanup_plan(context, &globals);
    render_cleanup_preview(
        &plan.targets,
        &plan.references,
        plan.unaffected_reference_count,
        &plan.global_failures,
    );
    let confirmed = match context.prompt.confirm("确认清理以上旧环境吗？") {
        Ok(confirmed) => confirmed,
        Err(error) => {
            return Ok(aggressive_failure(
                stages,
                "清理旧环境",
                error,
                &[],
                "未取得 cleanup 授权；新旧环境均保留",
            ));
        }
    };
    if !confirmed {
        let mut outcome = StageOutcome::success("Vite+ 安装、配置与 global 迁移已完成");
        outcome.failure("用户拒绝 old-env cleanup；新环境保留，旧环境未删除");
        stages.push(StageReport {
            name: "清理旧环境".to_owned(),
            status: StageStatus::Skipped,
            detail: "用户拒绝 destructive cleanup；旧环境未删除".to_owned(),
        });
        return Ok(RunSummary {
            outcome,
            stages,
            cancelled_before_mutation: false,
        });
    }
    let outcome = aggressive::execute_cleanup(context, &plan);
    stages.push(StageReport {
        name: "清理旧环境".to_owned(),
        status: if outcome.incomplete {
            StageStatus::Partial
        } else {
            StageStatus::Completed
        },
        detail: format!(
            "{} 项完成，{} 项未完成；destructive mutation 不回滚",
            outcome.completed.len(),
            outcome.failures.len()
        ),
    });
    Ok(RunSummary {
        outcome,
        stages,
        cancelled_before_mutation: false,
    })
}

fn aggressive_failure(
    mut stages: Vec<StageReport>,
    name: &str,
    error: crate::error::AppError,
    skipped: &[&str],
    retained: &str,
) -> RunSummary {
    stages.push(StageReport {
        name: name.to_owned(),
        status: StageStatus::Failed,
        detail: error.to_string(),
    });
    stages.extend(skipped.iter().map(|name| StageReport {
        name: (*name).to_owned(),
        status: StageStatus::Skipped,
        detail: "前置阶段失败，未执行".to_owned(),
    }));
    let mut outcome = StageOutcome::default();
    outcome.failure(format!("{name}失败：{error}"));
    outcome.note(retained);
    RunSummary {
        outcome,
        stages,
        cancelled_before_mutation: false,
    }
}

pub fn print_final(summary: &RunSummary) {
    if summary.cancelled_before_mutation {
        return;
    }
    if !summary.stages.is_empty() {
        println!("\n阶段结果");
        for stage in &summary.stages {
            println!(
                "  - {}：{}；{}",
                stage.name,
                stage_status_label(stage.status),
                stage.detail
            );
        }
    }
    for line in &summary.outcome.completed {
        println!("完成：{line}");
    }
    for line in &summary.outcome.failures {
        eprintln!("未完成：{line}");
    }
    if summary.outcome.incomplete {
        eprintln!("结果：部分完成（新安装不会因后续清理失败而回滚）。");
    } else {
        println!("结果：完成。");
    }
}

fn stage_status_label(status: StageStatus) -> &'static str {
    match status {
        StageStatus::Completed => "完成",
        StageStatus::Failed => "失败",
        StageStatus::Skipped => "未执行",
        StageStatus::Partial => "部分完成",
    }
}

fn initial_preview(mode: Mode, manager: Option<&ManagerFact>) -> String {
    let mut lines = Vec::new();
    match mode {
        Mode::Conservative => {
            lines.push(format!(
                "模式：保守；复用 {}。",
                manager.expect("manager").kind
            ));
            for pair in TOOLCHAINS {
                lines.push(format!("Node {} / pnpm {}", pair.node, pair.pnpm));
            }
            lines.push(format!(
                "配置 {} 的 zsh/Fish/bash .nvmrc 自动切换 hook。",
                manager.expect("manager").kind
            ));
            lines.push("安装完成后 fresh 探测 pnpm provider，再单独确认清理。".to_owned());
        }
        Mode::Aggressive => {
            lines.push("模式：激进；Vite+ 安装、配置、迁移 globals、最后清理旧环境。".to_owned());
            lines.push("默认 npm registry：https://registry.npmmirror.com/".to_owned());
            lines.push("最终清理不可回滚，届时按 fresh 事实再次确认。".to_owned());
        }
    }
    lines.join("\n")
}

fn render_cleanup_preview(
    targets: &[CleanupTarget],
    references: &[crate::model::ReferenceFact],
    unaffected_reference_count: usize,
    global_failures: &[crate::model::GlobalResult],
) {
    println!("\n清理预览（基于 fresh 探测）");
    if targets.is_empty() {
        println!("  未发现可自动清理的 provider。 ");
    }
    for target in targets {
        println!("  - {}：{}", target.label, target.action);
        if !target.affected_packages.is_empty() {
            println!(
                "    将丢失 globals：{}",
                target.affected_packages.join(", ")
            );
        }
        println!("    依据：{}", target.evidence);
    }
    for reference in references {
        println!(
            "  - {}旧 runtime 引用：{}：{}",
            reference_impact_label(reference.impact),
            reference.location,
            reference.excerpt
        );
        println!("    依据：{}", reference.evidence);
    }
    if unaffected_reference_count > 0 {
        println!("  - 已过滤 {unaffected_reference_count} 条不受 cleanup 影响的引用候选。");
    }
    for failed in global_failures {
        println!(
            "  - 警告：{}@{} 未迁移成功，清理后旧副本仍会丢失。",
            failed.name, failed.expected_version
        );
    }
}

fn reference_impact_label(impact: crate::model::ReferenceImpact) -> &'static str {
    match impact {
        crate::model::ReferenceImpact::Affected => "将受影响的",
        crate::model::ReferenceImpact::Uncertain => "影响待确认的",
    }
}

fn render_globals(stage: &aggressive::GlobalStage) {
    println!("\nVite+ global 迁移结果");
    for candidate in &stage.inventory.candidates {
        let origins = candidate
            .origins
            .iter()
            .map(|origin| origin.provider.as_str())
            .collect::<Vec<_>>();
        println!(
            "  - {}@{} ← {}",
            candidate.name,
            candidate.version,
            origins.join(", ")
        );
    }
    for package in &stage.inventory.unreconstructable {
        println!(
            "  - 仅报告，无法可靠重建：{}@{} ({})",
            package.name,
            package.version,
            package_source_label(&package.source)
        );
    }
    for result in &stage.results {
        println!(
            "  - {}@{}：{}{}",
            result.name,
            result.expected_version,
            global_status_label(result.status),
            result
                .detail
                .as_ref()
                .map(|detail| format!(" ({detail})"))
                .unwrap_or_default()
        );
    }
}

fn global_status_label(status: crate::model::GlobalStatus) -> &'static str {
    match status {
        crate::model::GlobalStatus::Installed => "已迁移",
        crate::model::GlobalStatus::Failed => "失败",
        crate::model::GlobalStatus::NotAttempted => "未执行",
    }
}

fn package_source_label(source: &crate::model::PackageSource) -> &'static str {
    match source {
        crate::model::PackageSource::Registry => "registry",
        crate::model::PackageSource::Git => "git",
        crate::model::PackageSource::File => "本地 file",
        crate::model::PackageSource::Link => "本地 link",
        crate::model::PackageSource::Workspace => "workspace",
        crate::model::PackageSource::Unknown => "来源未知",
    }
}

#[cfg(test)]
mod tests {
    use std::{
        collections::BTreeMap,
        ffi::OsString,
        sync::atomic::{AtomicUsize, Ordering},
    };

    use tempfile::tempdir;

    use crate::{
        cli::Prompter,
        command::{CommandResult, CommandSpec, Runner},
        conservative::ShellHookUpdate,
        context::AppContext,
        error::Result,
        model::{
            CleanupAction, CleanupTarget, ManagerFact, ManagerKind, Mode, StageOutcome, StageStatus,
        },
        platform::HomePaths,
        shell::ShellKind,
    };

    use super::{
        RunSummary, global_status_label, initial_preview, package_source_label,
        record_shell_updates, run,
    };

    #[test]
    fn first_cancel_is_success_and_has_no_incomplete_state() {
        let summary = RunSummary {
            cancelled_before_mutation: true,
            ..RunSummary::default()
        };

        assert_eq!(summary.exit_code(), 0);
    }

    #[test]
    fn first_confirmation_cancel_does_not_run_any_external_command() {
        let root = tempdir().unwrap();
        let home = root.path().join("home");
        std::fs::create_dir(&home).unwrap();
        let runner = NeverRunner::default();
        let mut prompt = ScriptedPrompt {
            selections: vec![1],
            confirmations: vec![false],
        };
        let mut context = AppContext {
            runner: &runner,
            prompt: &mut prompt,
            home: HomePaths {
                home,
                temp_root: root.path().to_path_buf(),
                cwd: root.path().to_path_buf(),
            },
            environment: BTreeMap::from([(OsString::from("PATH"), OsString::new())]),
        };

        let summary = run(&mut context).unwrap();

        assert!(summary.cancelled_before_mutation);
        assert_eq!(runner.calls.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn aggressive_install_failure_returns_complete_stage_report() {
        let root = tempdir().unwrap();
        let home = root.path().join("home");
        let bin = root.path().join("bin");
        std::fs::create_dir(&home).unwrap();
        std::fs::create_dir(&bin).unwrap();
        std::fs::write(bin.join("curl"), "fixture").unwrap();
        let runner = InstallFailureRunner;
        let mut prompt = ScriptedPrompt {
            selections: vec![1],
            confirmations: vec![true],
        };
        let mut context = AppContext {
            runner: &runner,
            prompt: &mut prompt,
            home: HomePaths {
                home,
                temp_root: root.path().to_path_buf(),
                cwd: root.path().to_path_buf(),
            },
            environment: BTreeMap::from([(OsString::from("PATH"), bin.as_os_str().to_os_string())]),
        };

        let summary = run(&mut context).unwrap();

        assert_eq!(summary.exit_code(), 1);
        assert_eq!(summary.stages.len(), 4);
        assert_eq!(summary.stages[0].status, StageStatus::Failed);
        assert!(
            summary.stages[1..]
                .iter()
                .all(|stage| stage.status == StageStatus::Skipped)
        );
        assert!(summary.outcome.failures[0].contains("download Vite+ installer"));
    }

    #[test]
    fn cleanup_actions_are_renderable_for_confirmation() {
        let target = CleanupTarget {
            label: "pnpm".to_owned(),
            action: CleanupAction::ReportOnly,
            evidence: "unknown".to_owned(),
            affected_packages: Vec::new(),
        };

        assert!(target.action.to_string().contains("仅报告"));
    }

    #[test]
    fn report_labels_do_not_expose_internal_enum_debug_values() {
        assert_eq!(
            global_status_label(crate::model::GlobalStatus::Failed),
            "失败"
        );
        assert_eq!(
            package_source_label(&crate::model::PackageSource::Workspace),
            "workspace"
        );
    }

    #[test]
    fn conservative_preview_and_final_report_cover_shell_activation() {
        let manager = ManagerFact {
            kind: ManagerKind::Nvm,
            executable: None,
            root: "/home/me/.nvm".into(),
        };
        let preview = initial_preview(Mode::Conservative, Some(&manager));
        assert!(preview.contains("zsh/Fish/bash .nvmrc 自动切换 hook"));

        let mut outcome = StageOutcome::default();
        record_shell_updates(
            &mut outcome,
            &[ShellHookUpdate {
                shell: ShellKind::Zsh,
                path: "/home/me/.zshrc".into(),
                source_command: "source '/home/me/.zshrc'".to_owned(),
            }],
        );
        assert!(outcome.completed[0].contains("source '/home/me/.zshrc'"));
    }

    #[derive(Default)]
    struct NeverRunner {
        calls: AtomicUsize,
    }

    impl Runner for NeverRunner {
        fn run(&self, _command: &CommandSpec) -> Result<CommandResult> {
            self.calls.fetch_add(1, Ordering::Relaxed);
            panic!("first cancellation must not invoke a command")
        }
    }

    struct InstallFailureRunner;

    impl Runner for InstallFailureRunner {
        fn run(&self, _command: &CommandSpec) -> Result<CommandResult> {
            Ok(CommandResult {
                status: 22,
                stdout: String::new(),
                stderr: "fixture network failure".to_owned(),
            })
        }
    }

    struct ScriptedPrompt {
        selections: Vec<usize>,
        confirmations: Vec<bool>,
    }

    impl Prompter for ScriptedPrompt {
        fn select(&mut self, _title: &str, _choices: &[&str]) -> Result<usize> {
            Ok(self.selections.remove(0))
        }

        fn confirm(&mut self, _question: &str) -> Result<bool> {
            Ok(self.confirmations.remove(0))
        }
    }
}
