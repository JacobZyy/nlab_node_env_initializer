use std::io::{self, BufRead, Write};

use crate::error::{AppError, Result};

pub const HELP: &str = "nlab-node-env-init\n\nInteractive Node/pnpm toolchain initializer.\n\nUsage:\n  nlab-node-env-init\n  nlab-node-env-init --help\n  nlab-node-env-init --version";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Entry {
    Run,
    Help,
    Version,
}

pub fn parse_args<I, T>(arguments: I) -> Result<Entry>
where
    I: IntoIterator<Item = T>,
    T: Into<std::ffi::OsString>,
{
    let arguments = arguments
        .into_iter()
        .map(Into::into)
        .collect::<Vec<std::ffi::OsString>>();
    match arguments.as_slice() {
        [] => Ok(Entry::Run),
        [argument] if argument == "--help" || argument == "-h" => Ok(Entry::Help),
        [argument] if argument == "--version" || argument == "-V" => Ok(Entry::Version),
        _ => Err(AppError::Usage(format!(
            "unsupported argument: {}\n\n{HELP}",
            arguments
                .first()
                .map(|argument| argument.to_string_lossy())
                .unwrap_or_default()
        ))),
    }
}

pub trait Prompter {
    fn select(&mut self, title: &str, choices: &[&str]) -> Result<usize>;
    fn confirm(&mut self, question: &str) -> Result<bool>;
}

#[derive(Default)]
pub struct TerminalPrompter;

impl Prompter for TerminalPrompter {
    fn select(&mut self, title: &str, choices: &[&str]) -> Result<usize> {
        let stdin = io::stdin();
        let mut input = stdin.lock();
        let stdout = io::stdout();
        let mut output = stdout.lock();
        select_from(&mut input, &mut output, title, choices)
    }

    fn confirm(&mut self, question: &str) -> Result<bool> {
        let stdin = io::stdin();
        let mut input = stdin.lock();
        let stdout = io::stdout();
        let mut output = stdout.lock();
        confirm_from(&mut input, &mut output, question)
    }
}

pub fn select_from<R: BufRead, W: Write>(
    input: &mut R,
    output: &mut W,
    title: &str,
    choices: &[&str],
) -> Result<usize> {
    if choices.is_empty() {
        return Err(AppError::Invalid("no selectable option".to_owned()));
    }
    writeln!(output, "\n{title}").map_err(|error| AppError::io("write prompt", None, error))?;
    for (index, choice) in choices.iter().enumerate() {
        writeln!(output, "  {}. {choice}", index + 1)
            .map_err(|error| AppError::io("write prompt", None, error))?;
    }
    loop {
        write!(output, "请输入编号: ")
            .map_err(|error| AppError::io("write prompt", None, error))?;
        output
            .flush()
            .map_err(|error| AppError::io("flush prompt", None, error))?;
        let mut line = String::new();
        let read = input
            .read_line(&mut line)
            .map_err(|error| AppError::io("read prompt", None, error))?;
        if read == 0 {
            return Err(AppError::Invalid("interactive input ended".to_owned()));
        }
        if let Ok(number) = line.trim().parse::<usize>()
            && (1..=choices.len()).contains(&number)
        {
            return Ok(number - 1);
        }
        writeln!(output, "请输入 1 至 {}。", choices.len())
            .map_err(|error| AppError::io("write prompt", None, error))?;
    }
}

pub fn confirm_from<R: BufRead, W: Write>(
    input: &mut R,
    output: &mut W,
    question: &str,
) -> Result<bool> {
    loop {
        write!(output, "{question} [y/N]: ")
            .map_err(|error| AppError::io("write prompt", None, error))?;
        output
            .flush()
            .map_err(|error| AppError::io("flush prompt", None, error))?;
        let mut line = String::new();
        let read = input
            .read_line(&mut line)
            .map_err(|error| AppError::io("read prompt", None, error))?;
        if read == 0 {
            return Ok(false);
        }
        match line.trim().to_ascii_lowercase().as_str() {
            "y" | "yes" => return Ok(true),
            "" | "n" | "no" => return Ok(false),
            _ => writeln!(output, "请输入 y 或 n。")
                .map_err(|error| AppError::io("write prompt", None, error))?,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::{Entry, confirm_from, parse_args, select_from};

    #[test]
    fn parses_only_help_version_or_empty() {
        assert_eq!(parse_args(Vec::<String>::new()).unwrap(), Entry::Run);
        assert_eq!(parse_args(["--help"]).unwrap(), Entry::Help);
        assert_eq!(parse_args(["-V"]).unwrap(), Entry::Version);
        assert_eq!(
            parse_args(["--mode", "aggressive"])
                .unwrap_err()
                .exit_code(),
            2
        );
    }

    #[test]
    fn reads_numbered_selection_after_invalid_input() {
        let mut input = Cursor::new(b"x\n2\n");
        let mut output = Vec::new();
        assert_eq!(
            select_from(&mut input, &mut output, "mode", &["a", "b"]).unwrap(),
            1
        );
        assert!(String::from_utf8(output).unwrap().contains("请输入 1 至 2"));
    }

    #[test]
    fn empty_confirmation_is_no() {
        let mut input = Cursor::new(b"\n");
        let mut output = Vec::new();
        assert!(!confirm_from(&mut input, &mut output, "continue").unwrap());
    }
}
