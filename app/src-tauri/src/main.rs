#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().any(|a| a == "--asset-server") {
        fm27_studio_lib::run_headless_asset_server();
        return;
    }
    fm27_studio_lib::run()
}
