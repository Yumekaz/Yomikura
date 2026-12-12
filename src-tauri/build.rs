fn main() {
    println!("cargo:rustc-check-cfg=cfg(yomi_probe_com)");
    tauri_build::build()
}
