use std::{
    cell::RefCell,
    io::{BufRead, Write},
};

use crate::error::{AppError, Result};

pub const HELP: &str = "nlab-node-env-init\n\nInteractive Node/pnpm toolchain initializer.\n\nUsage:\n  nlab-node-env-init\n  nlab-node-env-init zz\n  nlab-node-env-init --help\n  nlab-node-env-init --version\n\nCommands:\n  zz  Write the project Node/pnpm contract and install dependencies";

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Entry {
    Run,
    Zz,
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
        [argument] if argument == "zz" => Ok(Entry::Zz),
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

    fn input(&mut self, _title: &str) -> Result<String> {
        Err(AppError::Invalid("text input is not supported".to_owned()))
    }

    fn intro(&self, _title: &str) -> Result<()> {
        Ok(())
    }

    fn note(&self, _title: &str, _message: &str) -> Result<()> {
        Ok(())
    }

    fn cancel(&self, _message: &str) -> Result<()> {
        Ok(())
    }

    fn start_progress(&self, _message: &str) -> Result<()> {
        Ok(())
    }

    fn finish_progress(&self, _message: &str) -> Result<()> {
        Ok(())
    }

    fn fail_progress(&self, _message: &str) -> Result<()> {
        Ok(())
    }
}

#[derive(Default)]
pub struct TerminalPrompter {
    progress: RefCell<Option<cliclack::ProgressBar>>,
}

impl Prompter for TerminalPrompter {
    fn select(&mut self, title: &str, choices: &[&str]) -> Result<usize> {
        if choices.is_empty() {
            return Err(AppError::Invalid("no selectable option".to_owned()));
        }
        let mut prompt = choices
            .iter()
            .enumerate()
            .fold(cliclack::select(title), |prompt, (index, choice)| {
                prompt.item(index, choice, "")
            });
        prompt
            .interact()
            .map_err(|error| AppError::io("read selection", None, error))
    }

    fn confirm(&mut self, question: &str) -> Result<bool> {
        cliclack::confirm(question)
            .initial_value(false)
            .interact()
            .map_err(|error| AppError::io("read confirmation", None, error))
    }

    fn input(&mut self, title: &str) -> Result<String> {
        cliclack::input(title)
            .interact()
            .map_err(|error| AppError::io("read text input", None, error))
    }

    fn intro(&self, title: &str) -> Result<()> {
        cliclack::intro(title).map_err(|error| AppError::io("render intro", None, error))
    }

    fn note(&self, title: &str, message: &str) -> Result<()> {
        cliclack::note(title, message).map_err(|error| AppError::io("render note", None, error))
    }

    fn cancel(&self, message: &str) -> Result<()> {
        cliclack::outro_cancel(message)
            .map_err(|error| AppError::io("render cancellation", None, error))
    }

    fn start_progress(&self, message: &str) -> Result<()> {
        let progress = cliclack::spinner();
        progress.start(message);
        self.progress.replace(Some(progress));
        Ok(())
    }

    fn finish_progress(&self, message: &str) -> Result<()> {
        if let Some(progress) = self.progress.borrow_mut().take() {
            progress.stop(message);
        }
        Ok(())
    }

    fn fail_progress(&self, message: &str) -> Result<()> {
        if let Some(progress) = self.progress.borrow_mut().take() {
            progress.error(message);
        }
        Ok(())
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
    fn parses_only_supported_entries() {
        assert_eq!(parse_args(Vec::<String>::new()).unwrap(), Entry::Run);
        assert_eq!(parse_args(["zz"]).unwrap(), Entry::Zz);
        assert_eq!(parse_args(["--help"]).unwrap(), Entry::Help);
        assert_eq!(parse_args(["-V"]).unwrap(), Entry::Version);
        assert_eq!(parse_args(["zz", "extra"]).unwrap_err().exit_code(), 2);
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
