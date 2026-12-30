use crate::models::AppSettings;
use std::fs;
use std::path::Path;

pub fn read_settings(data_dir: &Path, fallback_port: u16) -> AppSettings {
    let path = data_dir.join("settings.json");
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
            let port = parsed
                .get("port")
                .and_then(|v| v.as_u64())
                .filter(|&p| (1024..=65535).contains(&p))
                .map(|p| p as u16)
                .unwrap_or(fallback_port);
            let guide_seen = parsed
                .get("guideSeen")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let default_passthrough_url = parsed
                .get("defaultPassthroughUrl")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().trim_end_matches('/').to_string())
                .unwrap_or_default();
            let log_storage_mode = parsed
                .get("logStorageMode")
                .and_then(|v| v.as_str())
                .filter(|&s| s == "memory" || s == "sqlite")
                .unwrap_or("sqlite")
                .to_string();
            let log_max_count = parsed
                .get("logMaxCount")
                .and_then(|v| v.as_u64())
                .map(|n| n.clamp(20, 2000) as u32)
                .unwrap_or(500);
            let log_retention_days = parsed
                .get("logRetentionDays")
                .and_then(|v| v.as_u64())
                .map(|n| n.clamp(0, 365) as u32)
                .unwrap_or(0);
            return AppSettings {
                port,
                guide_seen,
                default_passthrough_url,
                log_storage_mode,
                log_max_count,
                log_retention_days,
            };
        }
    }
    AppSettings {
        port: fallback_port,
        guide_seen: false,
        default_passthrough_url: String::new(),
        log_storage_mode: "sqlite".to_string(),
        log_max_count: 500,
        log_retention_days: 0,
    }
}

pub fn write_settings(
    data_dir: &Path,
    port: Option<u16>,
    guide_seen: Option<bool>,
    default_passthrough_url: Option<String>,
    log_storage_mode: Option<String>,
    log_max_count: Option<u32>,
    log_retention_days: Option<u32>,
    fallback_port: u16,
) -> AppSettings {
    let current = read_settings(data_dir, fallback_port);
    let next_port = port
        .map(|p| p.clamp(1024, 65535))
        .unwrap_or(current.port);
    let next_guide_seen = guide_seen.unwrap_or(current.guide_seen);
    let next_passthrough = default_passthrough_url
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .unwrap_or(current.default_passthrough_url);
    let next_log_mode = log_storage_mode
        .filter(|s| s == "memory" || s == "sqlite")
        .unwrap_or(current.log_storage_mode);
    let next_log_max = log_max_count
        .map(|n| n.clamp(20, 2000))
        .unwrap_or(current.log_max_count);
    let next_log_days = log_retention_days
        .map(|n| n.clamp(0, 365))
        .unwrap_or(current.log_retention_days);

    let _ = fs::create_dir_all(data_dir);
    let merged = AppSettings {
        port: next_port,
        guide_seen: next_guide_seen,
        default_passthrough_url: next_passthrough,
        log_storage_mode: next_log_mode,
        log_max_count: next_log_max,
        log_retention_days: next_log_days,
    };

    if let Ok(json) = serde_json::to_string_pretty(&merged) {
        let _ = fs::write(data_dir.join("settings.json"), json);
    }

    merged
}
