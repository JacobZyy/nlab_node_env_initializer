use std::process::Command;

fn binary() -> Command {
    Command::new(env!("CARGO_BIN_EXE_nlab-node-env-init"))
}

#[test]
fn help_and_version_are_noninteractive_entry_points() {
    let help = binary().arg("--help").output().unwrap();
    assert!(help.status.success());
    assert!(String::from_utf8_lossy(&help.stdout).contains("Usage:"));

    let version = binary().arg("--version").output().unwrap();
    assert!(version.status.success());
    assert_eq!(String::from_utf8_lossy(&version.stdout).trim(), "2.0.2");
}

#[test]
fn business_flags_and_positionals_are_usage_errors() {
    for arguments in [
        ["--mode", "aggressive"].as_slice(),
        ["unexpected"].as_slice(),
        ["zz", "extra"].as_slice(),
    ] {
        let output = binary().args(arguments).output().unwrap();
        assert_eq!(output.status.code(), Some(2));
    }
}

#[test]
fn zz_is_recognized_but_requires_a_tty() {
    let output = binary().arg("zz").output().unwrap();
    assert_eq!(output.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&output.stderr).contains("仅支持交互"));
}
