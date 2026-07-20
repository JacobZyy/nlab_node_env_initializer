pub mod aggressive;
pub mod app;
pub mod cleanup;
pub mod cli;
pub mod command;
pub mod conservative;
pub mod context;
pub mod error;
pub mod fs;
pub mod inventory;
pub mod model;
pub mod nrm;
pub mod platform;
pub mod quick_migrate;
pub mod shell;

use std::io::IsTerminal;

use cli::{Entry, HELP, TerminalPrompter};
use command::{SystemRunner, os_env};
use context::AppContext;
use platform::HomePaths;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn run_from_env() -> i32 {
    let arguments = std::env::args_os().skip(1);
    match cli::parse_args(arguments) {
        Ok(Entry::Help) => {
            println!("{HELP}");
            0
        }
        Ok(Entry::Version) => {
            println!("{VERSION}");
            0
        }
        Ok(Entry::Run | Entry::Zz) if !std::io::stdin().is_terminal() => {
            eprintln!("第一版仅支持交互运行。");
            1
        }
        Ok(entry @ (Entry::Run | Entry::Zz)) => {
            let environment = os_env();
            let home = match HomePaths::from_environment(&environment) {
                Ok(home) => home,
                Err(error) => {
                    eprintln!("{error}");
                    return error.exit_code();
                }
            };
            let runner = SystemRunner;
            let mut prompt = TerminalPrompter::default();
            let mut context = AppContext {
                runner: &runner,
                prompt: &mut prompt,
                home,
                environment,
            };
            match entry {
                Entry::Run => match app::run(&mut context) {
                    Ok(summary) => {
                        app::print_final(&summary);
                        summary.exit_code()
                    }
                    Err(error) => {
                        eprintln!("{error}");
                        error.exit_code()
                    }
                },
                Entry::Zz => match quick_migrate::run(&mut context) {
                    Ok(summary) => {
                        quick_migrate::print_final(&summary);
                        summary.exit_code()
                    }
                    Err(error) => {
                        eprintln!("{error}");
                        error.exit_code()
                    }
                },
                Entry::Help | Entry::Version => {
                    unreachable!("help and version return before context creation")
                }
            }
        }
        Err(error) => {
            eprintln!("{error}");
            error.exit_code()
        }
    }
}
