// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if !desktop_lib::run_git_worker() {
        desktop_lib::run();
    }
}
