use crate::{
    aggressive, conservative,
    context::AppContext,
    error::Result,
    inventory::detect_managers,
    model::{
        CleanupAction, CleanupTarget, ManagerFact, ManagerKind, Mode, StageOutcome, TOOLCHAINS,
    },
    platform::supported_platform,
};

#[derive(Clone, Debug, Default)]
pub struct RunSummary {
    pub outcome: StageOutcome,
    pub cancelled_before_mutation: bool,
}

impl RunSummary {
    pub fn exit_code(&self) -> i32 {
        i32::from(self.outcome.incomplete)
    }
}

pub fn run(context: &mut AppContext<'_>) -> Result<RunSummary> {
    supported_platform()?;
    let managers = detect_managers(context);
    let Some((mode, manager)) = choose_mode(context, &managers)? else {
        return Ok(RunSummary {
            cancelled_before_mutation: true,
            ..RunSummary::default()
        });
    };
    render_initial_preview(mode, manager.as_ref());
    if !context.prompt.confirm("以上是首次计划；确认开始吗？")? {
        println!("已取消；尚未修改环境。");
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
    let selections = conservative::install_pairs(context, &manager)?;
    println!("五组 Node/pnpm 已安装；开始 fresh 探测 pnpm provider。");
    let targets = conservative::cleanup_plan(context, &selections);
    render_cleanup_preview(&targets, &[], &[]);
    if !context
        .prompt
        .confirm("确认清理以上非保留 pnpm provider 吗？")?
    {
        let mut outcome = StageOutcome::success("保守模式安装已完成");
        outcome.failure("用户拒绝后续 pnpm provider 清理；新安装保持，旧 provider 未改动");
        return Ok(RunSummary {
            outcome,
            cancelled_before_mutation: false,
        });
    }
    let mut outcome = conservative::execute_cleanup(context, &targets);
    let residual = conservative::cleanup_plan(context, &selections);
    if residual
        .iter()
        .any(|target| !matches!(target.action, CleanupAction::Keep))
    {
        outcome.failure("fresh provider 探测仍发现待清理或未知 pnpm provider".to_owned());
    }
    Ok(RunSummary {
        outcome,
        cancelled_before_mutation: false,
    })
}

fn run_aggressive(context: &mut AppContext<'_>) -> Result<RunSummary> {
    println!("阶段 1/4：安装 Vite+、默认工具链与版本集合。");
    let install = aggressive::install(context)?;
    println!(
        "Vite+ {} 就绪；default Node {}，pnpm {}。",
        install.version, install.default_node, install.default_pnpm
    );
    println!("阶段 2/4：配置 nrm taobao/zz 与 Vite+ shell block。");
    aggressive::configure(context, &install)?;
    println!("阶段 3/4：fresh 探测旧 globals，并只发一条批量 vp install -g。 ");
    let globals = aggressive::configure_global_environment(context, &install)?;
    render_globals(&globals);
    println!("阶段 4/4：fresh 探测旧环境与删除范围。");
    let plan = aggressive::cleanup_plan(context, &globals);
    render_cleanup_preview(&plan.targets, &plan.references, &plan.global_failures);
    if !context.prompt.confirm("确认清理以上旧环境吗？")? {
        let mut outcome = StageOutcome::success("Vite+ 安装、配置与 global 迁移已完成");
        outcome.failure("用户拒绝 old-env cleanup；新环境保留，旧环境未删除");
        return Ok(RunSummary {
            outcome,
            cancelled_before_mutation: false,
        });
    }
    let outcome = aggressive::execute_cleanup(context, &plan);
    Ok(RunSummary {
        outcome,
        cancelled_before_mutation: false,
    })
}

pub fn print_final(summary: &RunSummary) {
    if summary.cancelled_before_mutation {
        return;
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

fn render_initial_preview(mode: Mode, manager: Option<&ManagerFact>) {
    println!("\n计划预览");
    match mode {
        Mode::Conservative => {
            println!("  模式：保守；复用 {}。", manager.expect("manager").kind);
            for pair in TOOLCHAINS {
                println!("  - Node {} / pnpm {}", pair.node, pair.pnpm);
            }
            println!("  - 安装完成后 fresh 探测 pnpm provider，再单独确认清理。");
        }
        Mode::Aggressive => {
            println!("  模式：激进；Vite+ 安装、配置、迁移 globals、最后清理旧环境。");
            println!("  - 默认 npm registry：https://registry.npmmirror.com/");
            println!("  - 最终清理不可回滚，届时按 fresh 事实再次确认。");
        }
    }
}

fn render_cleanup_preview(
    targets: &[CleanupTarget],
    references: &[crate::model::ReferenceFact],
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
            "  - 仅警告旧 runtime 引用：{}：{}",
            reference.location, reference.excerpt
        );
    }
    for failed in global_failures {
        println!(
            "  - 警告：{}@{} 未迁移成功，清理后旧副本仍会丢失。",
            failed.name, failed.expected_version
        );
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
        context::AppContext,
        error::Result,
        model::{CleanupAction, CleanupTarget},
        platform::HomePaths,
    };

    use super::{RunSummary, global_status_label, package_source_label, run};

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
