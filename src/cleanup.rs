use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
};

use crate::{
    command::CommandSpec,
    context::AppContext,
    fs::{atomic_write, read_optional, remove_dir_all_safe, remove_file_safe},
    model::{
        CleanupAction, CleanupTarget, FormulaFact, PnpmProvider, PnpmProviderKind, StageOutcome,
    },
    platform::first_executable,
    shell::{cleanup_legacy_toolchain_content, remove_pnpm_home_lines, shell_config_paths},
};

pub fn conservative_targets(
    providers: &[PnpmProvider],
    selected_pairs: &BTreeMap<String, PnpmProviderKind>,
) -> Vec<CleanupTarget> {
    let mut targets = Vec::new();
    for provider in providers {
        let action = match provider.kind {
            PnpmProviderKind::Homebrew => CleanupAction::RemoveHomebrewFormula("pnpm".to_owned()),
            PnpmProviderKind::Standalone => provider
                .prefix
                .clone()
                .map(CleanupAction::RemovePnpmHome)
                .unwrap_or(CleanupAction::ReportOnly),
            PnpmProviderKind::Unknown => CleanupAction::ReportOnly,
            PnpmProviderKind::Corepack | PnpmProviderKind::NpmGlobal => {
                match provider
                    .node_version
                    .as_ref()
                    .and_then(|version| selected_pairs.get(version))
                {
                    Some(kind) if *kind == provider.kind => CleanupAction::Keep,
                    Some(_) => CleanupAction::ReportOnly,
                    None => CleanupAction::Keep,
                }
            }
        };
        targets.push(CleanupTarget {
            label: format!("{} ({})", provider.pnpm_path.display(), provider.kind),
            action,
            evidence: provider_evidence(provider),
            affected_packages: provider.globals.clone(),
        });
    }
    deduplicate_targets(&mut targets);
    targets
}

pub fn provider_evidence(provider: &PnpmProvider) -> String {
    let mut facts = vec![provider.detail.clone()];
    if let Some(real_path) = &provider.real_path {
        facts.push(format!("realpath={}", real_path.display()));
    }
    if let Some(version) = &provider.version {
        facts.push(format!("version={version}"));
    }
    if let Some(node) = &provider.node_version {
        facts.push(format!("node={node}"));
    }
    if let Some(pnpx) = &provider.pnpx_path {
        facts.push(format!("pnpx={}", pnpx.display()));
    }
    facts.join("; ")
}

pub fn relevant_homebrew_targets(formulas: &[FormulaFact]) -> Vec<CleanupTarget> {
    formulas
        .iter()
        .filter(|formula| {
            matches!(formula.name.as_str(), "pnpm" | "fnm" | "nvm" | "node")
                || formula.name.starts_with("node@")
                || !formula.relevant_files.is_empty()
        })
        .map(|formula| {
            let mut evidence = if formula.installed_dependents.is_empty() {
                "no installed Homebrew dependents reported".to_owned()
            } else {
                format!(
                    "installed dependents: {}",
                    formula.installed_dependents.join(", ")
                )
            };
            if !formula.relevant_files.is_empty() {
                evidence.push_str(&format!(
                    "; provides: {}",
                    formula.relevant_files.join(", ")
                ));
            }
            CleanupTarget {
                label: match &formula.version {
                    Some(version) => format!("Homebrew {} {version}", formula.name),
                    None => format!("Homebrew {}", formula.name),
                },
                action: CleanupAction::RemoveHomebrewFormula(formula.name.clone()),
                evidence,
                affected_packages: Vec::new(),
            }
        })
        .collect()
}

pub fn execute_targets(context: &AppContext<'_>, targets: &[CleanupTarget]) -> StageOutcome {
    let mut outcome = StageOutcome::default();
    let mut remove_pnpm_shell_entries = false;
    for target in targets {
        match &target.action {
            CleanupAction::Keep => outcome.note(format!("保留 {}", target.label)),
            CleanupAction::ReportOnly => {
                outcome.failure(format!("未清理 {}：{}", target.label, target.evidence))
            }
            CleanupAction::RemoveHomebrewFormula(formula) => {
                if let Err(error) = uninstall_homebrew(context, formula) {
                    outcome.failure(format!("卸载 Homebrew {formula} 失败：{error}"));
                } else {
                    outcome.note(format!("已卸载 Homebrew {formula}"));
                }
            }
            CleanupAction::RemovePnpmHome(path) => {
                match cleanup_pnpm_home(&context.home.home, path) {
                    Err(error) => outcome.failure(format!("清理 {} 失败：{error}", path.display())),
                    Ok(remaining) if remaining.is_empty() => {
                        outcome.note(format!("已清理 PNPM_HOME {}", path.display()));
                        remove_pnpm_shell_entries = true;
                    }
                    Ok(remaining) => {
                        remove_pnpm_shell_entries = true;
                        outcome.failure(format!(
                            "PNPM_HOME {} 已清理已知 globals，但保留未知内容：{}",
                            path.display(),
                            remaining.join(", ")
                        ));
                    }
                }
            }
            CleanupAction::RemovePath(path) => {
                if let Err(error) = remove_known_path(&context.home.home, path) {
                    outcome.failure(format!("删除 {} 失败：{error}", path.display()));
                } else {
                    outcome.note(format!("已删除 {}", path.display()));
                }
            }
            CleanupAction::RemoveNpmGlobal { node, package } => outcome.failure(format!(
                "{} 的 npm-global 冲突未在安装阶段收敛：{}",
                node, package
            )),
            CleanupAction::DisableCorepack { node } => {
                outcome.failure(format!("{} 的 Corepack 冲突未在安装阶段收敛", node))
            }
        }
    }
    if remove_pnpm_shell_entries {
        merge_outcome(&mut outcome, cleanup_pnpm_home_shell_entries(context));
    }
    outcome
}

pub fn cleanup_shell_configuration(context: &AppContext<'_>) -> StageOutcome {
    let mut outcome = StageOutcome::default();
    for (shell, path) in shell_config_paths(&context.home.home) {
        let Ok(current) = read_optional(&path) else {
            outcome.failure(format!("读取 shell 配置失败：{}", path.display()));
            continue;
        };
        let Some(current) = current else { continue };
        let source = String::from_utf8_lossy(&current);
        let next = cleanup_legacy_toolchain_content(&source, shell);
        if next.as_bytes() == current.as_slice() {
            continue;
        }
        match atomic_write(&context.home.home, &path, Some(&current), next.as_bytes()) {
            Ok(()) => outcome.note(format!("已清理 shell 配置 {}", path.display())),
            Err(error) => {
                outcome.failure(format!("更新 shell 配置 {} 失败：{error}", path.display()))
            }
        }
    }
    outcome
}

fn cleanup_pnpm_home_shell_entries(context: &AppContext<'_>) -> StageOutcome {
    let mut outcome = StageOutcome::default();
    for (_, path) in shell_config_paths(&context.home.home) {
        let Ok(current) = read_optional(&path) else {
            outcome.failure(format!("读取 shell 配置失败：{}", path.display()));
            continue;
        };
        let Some(current) = current else { continue };
        let next = remove_pnpm_home_lines(&String::from_utf8_lossy(&current));
        if next.as_bytes() == current.as_slice() {
            continue;
        }
        match atomic_write(&context.home.home, &path, Some(&current), next.as_bytes()) {
            Ok(()) => outcome.note(format!("已移除 PNPM_HOME shell 入口 {}", path.display())),
            Err(error) => {
                outcome.failure(format!("更新 shell 配置 {} 失败：{error}", path.display()))
            }
        }
    }
    outcome
}

pub fn remove_nvm_root(home: &Path, root: &Path) -> Result<(), String> {
    if !root.join("nvm.sh").is_file() || !root.join("versions/node").is_dir() {
        return Err("not a verified nvm root".to_owned());
    }
    remove_dir_all_safe(home, root).map_err(|error| error.to_string())
}

pub fn remove_fnm_data_root(home: &Path, root: &Path) -> Result<(), String> {
    if !root.join("node-versions").is_dir() {
        return Err("not a verified fnm data root".to_owned());
    }
    remove_dir_all_safe(home, root).map_err(|error| error.to_string())
}

pub fn remove_fnm_multishell_root(home: &Path, root: &Path) -> Result<(), String> {
    if root
        .file_name()
        .is_none_or(|name| name != "fnm_multishells")
        || !root.is_dir()
    {
        return Err("not a verified fnm multishell root".to_owned());
    }
    remove_dir_all_safe(home, root).map_err(|error| error.to_string())
}

pub fn remove_known_path(home: &Path, path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path).map_err(|error| error.to_string())?;
    if metadata.file_type().is_symlink() || metadata.is_file() {
        remove_file_safe(home, path).map_err(|error| error.to_string())
    } else {
        Err("refuse non-file launcher target".to_owned())
    }
}

pub fn remove_bun_globals(context: &AppContext<'_>, packages: &[String]) -> StageOutcome {
    let mut outcome = StageOutcome::default();
    let bun = context
        .env("BUN_INSTALL")
        .map(PathBuf::from)
        .map(|root| root.join("bin/bun"))
        .filter(|path| path.is_file())
        .or_else(|| first_executable("bun", &context.environment));
    let Some(bun) = bun else {
        if !packages.is_empty() {
            outcome.failure("无法找到 Bun，所有已检测 Bun global 均未删除".to_owned());
        }
        return outcome;
    };
    for package in packages.iter().collect::<BTreeSet<_>>() {
        let result = context.runner.run(&CommandSpec::new(
            &bun,
            ["remove", "--global", package.as_str()],
        ));
        match result.and_then(|result| {
            result.require_success("remove Bun global", &[])?;
            Ok(())
        }) {
            Ok(()) => outcome.note(format!("已删除 Bun global {package}")),
            Err(error) => outcome.failure(format!("删除 Bun global {package} 失败：{error}")),
        }
    }
    outcome
}

pub fn merge_outcome(into: &mut StageOutcome, next: StageOutcome) {
    into.completed.extend(next.completed);
    into.failures.extend(next.failures);
    into.incomplete |= next.incomplete;
}

fn cleanup_pnpm_home(home: &Path, pnpm_home: &Path) -> Result<Vec<String>, String> {
    let candidates = [
        pnpm_home.join("global"),
        pnpm_home.join("pnpm"),
        pnpm_home.join("pnpx"),
    ];
    if !candidates.iter().any(|path| path.exists()) {
        return Err("PNPM_HOME lacks verified global layout".to_owned());
    }
    for path in candidates {
        if !path.exists() {
            continue;
        }
        let metadata = fs::symlink_metadata(&path).map_err(|error| error.to_string())?;
        if metadata.is_dir() {
            remove_dir_all_safe(home, &path).map_err(|error| error.to_string())?;
        } else {
            remove_file_safe(home, &path).map_err(|error| error.to_string())?;
        }
    }
    let remaining = fs::read_dir(pnpm_home)
        .map_err(|error| error.to_string())?
        .flatten()
        .map(|entry| entry.file_name())
        .collect::<Vec<_>>();
    if remaining.is_empty() {
        remove_dir_all_safe(home, pnpm_home).map_err(|error| error.to_string())?;
    }
    Ok(remaining
        .into_iter()
        .map(|name| name.to_string_lossy().into_owned())
        .collect())
}

fn uninstall_homebrew(context: &AppContext<'_>, formula: &str) -> crate::error::Result<()> {
    let brew = first_executable("brew", &context.environment)
        .ok_or_else(|| crate::error::AppError::Invalid("Homebrew is unavailable".to_owned()))?;
    let result = context
        .runner
        .run(&CommandSpec::new(brew, ["uninstall", formula]))?;
    result.require_success(&format!("brew uninstall {formula}"), &[])
}

fn deduplicate_targets(targets: &mut Vec<CleanupTarget>) {
    let mut seen = BTreeSet::new();
    targets.retain(|target| {
        let key = format!("{}\0{}", target.label, target.action);
        seen.insert(key)
    });
}

#[cfg(test)]
mod tests {
    use std::{collections::BTreeMap, fs};

    use tempfile::tempdir;

    use crate::model::{FormulaFact, PnpmProvider, PnpmProviderKind};

    use super::{
        cleanup_pnpm_home, conservative_targets, provider_evidence, relevant_homebrew_targets,
    };

    #[test]
    fn standalone_is_removed_but_unknown_is_report_only() {
        let providers = vec![
            provider(PnpmProviderKind::Standalone, Some("/home/a/pnpm")),
            provider(PnpmProviderKind::Unknown, None),
        ];
        let targets = conservative_targets(&providers, &BTreeMap::new());

        assert!(
            targets
                .iter()
                .any(|target| target.action.to_string().contains("删除"))
        );
        assert!(
            targets
                .iter()
                .any(|target| target.action.to_string().contains("仅报告"))
        );
    }

    #[test]
    fn pnpm_cleanup_preserves_unknown_content_and_generic_store() {
        let home = tempdir().unwrap();
        let pnpm = home.path().join("Library/pnpm");
        fs::create_dir_all(pnpm.join("global/5")).unwrap();
        fs::write(pnpm.join("pnpm"), "launcher").unwrap();
        fs::create_dir_all(pnpm.join("store")).unwrap();

        let preserved = cleanup_pnpm_home(home.path(), &pnpm).unwrap();

        assert!(pnpm.join("store").is_dir());
        assert!(!pnpm.join("global").exists());
        assert!(!pnpm.join("pnpm").exists());
        assert_eq!(preserved, ["store"]);
    }

    #[test]
    fn formula_with_verified_toolchain_binary_is_a_cleanup_target() {
        let targets = relevant_homebrew_targets(&[FormulaFact {
            name: "company-node-tools".to_owned(),
            version: Some("1.2.3".to_owned()),
            prefix: None,
            installed_dependents: vec!["consumer".to_owned()],
            relevant_files: vec![
                "/opt/homebrew/Cellar/company-node-tools/1.2.3/bin/pnpm".to_owned(),
            ],
        }]);

        assert_eq!(targets.len(), 1);
        assert!(targets[0].evidence.contains("consumer"));
        assert!(targets[0].evidence.contains("/bin/pnpm"));
    }

    #[test]
    fn provider_evidence_carries_realpath_version_and_node() {
        let mut fact = provider(PnpmProviderKind::Standalone, Some("/home/a/pnpm"));
        fact.real_path = Some("/real/pnpm".into());
        fact.version = Some("10.12.4".to_owned());
        fact.node_version = Some("24.15.0".to_owned());
        fact.pnpx_path = Some("/home/a/pnpx".into());

        let evidence = provider_evidence(&fact);

        assert!(evidence.contains("realpath=/real/pnpm"));
        assert!(evidence.contains("version=10.12.4"));
        assert!(evidence.contains("node=24.15.0"));
        assert!(evidence.contains("pnpx=/home/a/pnpx"));
    }

    fn provider(kind: PnpmProviderKind, prefix: Option<&str>) -> PnpmProvider {
        PnpmProvider {
            kind,
            pnpm_path: "/bin/pnpm".into(),
            pnpx_path: None,
            real_path: None,
            version: None,
            node_version: None,
            prefix: prefix.map(Into::into),
            globals: Vec::new(),
            detail: "test".to_owned(),
        }
    }
}
