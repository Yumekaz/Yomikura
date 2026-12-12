// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(all(windows, feature = "windows-startup-probe"))]
mod startup_probe;

fn main() {
    #[cfg(all(windows, feature = "windows-startup-probe"))]
    if let Some(status) = startup_probe::dispatch(std::env::args_os().skip(1)) {
        std::process::exit(status);
    }

    app_lib::run();
}
