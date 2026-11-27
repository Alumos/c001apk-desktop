#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if c001apk_desktop_lib::try_run_portable_update_helper() {
        return;
    }
    c001apk_desktop_lib::run();
}
