use crate::db::{
    map_endpoint, map_environment, map_http_request, map_log, map_project, map_rule,
    seed_demo_project_for_user,
};
use crate::matcher::{
    find_best_matching_endpoint, normalize_path, select_matching_rule, IncomingRequestContext,
};
use crate::mcp;
use crate::models::{
    BodyCondition, Endpoint, EndpointWithCount, Environment, HeaderCondition, HttpAuthConfig,
    KeyValueItem, Project, QueryCondition, RequestLog, ResponseRule, SavedHttpRequest,
};
use crate::settings::{read_settings, write_settings};
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, Uri};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, patch, post, put};
use axum::{Json, Router};
use chrono::Utc;
use futures_util::stream::Stream;
use include_dir::{include_dir, Dir};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::convert::Infallible;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tokio::sync::{broadcast, mpsc};
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;
use tower_http::cors::CorsLayer;
use uuid::Uuid;

static CLIENT_DIST: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../client/dist");
const LOCAL_USER_ID: &str = "local-user";

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Mutex<Connection>>,
    pub data_dir: PathBuf,
    pub active_port: Arc<AtomicU16>,
    pub log_tx: broadcast::Sender<RequestLog>,
    pub http_client: reqwest::Client,
    pub port_change_tx: mpsc::UnboundedSender<u16>,
    pub memory_logs: Arc<Mutex<HashMap<String, Vec<RequestLog>>>>,
}

const MAX_LOG_BODY_CHARS: usize = 65_536;

fn truncate_log_text(text: &str) -> String {
    if text.len() <= MAX_LOG_BODY_CHARS {
        return text.to_string();
    }
    let mut end = MAX_LOG_BODY_CHARS;
    while !text.is_char_boundary(end) && end > 0 {
        end -= 1;
    }
    format!(
        "{}\n... [truncated {} bytes]",
        &text[..end],
        text.len() - end
    )
}

fn prune_sqlite_logs(
    conn: &Connection,
    project_id: &str,
    source: &str,
    max_count: u32,
    retention_days: u32,
) {
    if retention_days > 0 {
        let cutoff = (Utc::now() - chrono::Duration::days(retention_days as i64)).to_rfc3339();
        let _ = conn.execute(
            "DELETE FROM request_logs WHERE project_id = ? AND source = ? AND created_at < ?",
            params![project_id, source, cutoff],
        );
    }
    let _ = conn.execute(
        "DELETE FROM request_logs WHERE project_id = ? AND source = ? AND id NOT IN (SELECT id FROM request_logs WHERE project_id = ? AND source = ? ORDER BY created_at DESC LIMIT ?)",
        params![project_id, source, project_id, source, max_count as i64],
    );
}

fn record_project_log(state: &AppState, mut entry: RequestLog) {
    let active = state.active_port.load(Ordering::SeqCst);
    let settings = read_settings(&state.data_dir, active);
    let max_count = settings.log_max_count.clamp(20, 2000) as usize;
    entry.request_body = truncate_log_text(&entry.request_body);
    entry.response_body = truncate_log_text(&entry.response_body);

    if settings.log_storage_mode == "memory" {
        let key = format!("{}:{}", entry.project_id, entry.source);
        if let Ok(mut map) = state.memory_logs.lock() {
            let list = map.entry(key).or_default();
            list.insert(0, entry.clone());
            if list.len() > max_count {
                list.truncate(max_count);
            }
        }
        let _ = state.log_tx.send(entry);
        return;
    }

    if let Ok(conn) = lock_db(&state.db) {
        let _ = conn.execute(
            "INSERT INTO request_logs (id, project_id, source, endpoint_id, rule_id, rule_name, method, path, full_url, request_headers, request_query, request_body, response_status, response_headers, response_body, delay_ms, duration_ms, matched, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                entry.id,
                entry.project_id,
                entry.source,
                entry.endpoint_id,
                entry.rule_id,
                entry.rule_name,
                entry.method,
                entry.path,
                entry.full_url,
                serde_json::to_string(&entry.request_headers).unwrap_or_else(|_| "{}".to_string()),
                serde_json::to_string(&entry.request_query).unwrap_or_else(|_| "{}".to_string()),
                entry.request_body,
                entry.response_status,
                serde_json::to_string(&entry.response_headers).unwrap_or_else(|_| "{}".to_string()),
                entry.response_body,
                entry.delay_ms,
                entry.duration_ms,
                if entry.matched { 1 } else { 0 },
                entry.created_at
            ],
        );
        prune_sqlite_logs(
            &conn,
            &entry.project_id,
            &entry.source,
            settings.log_max_count,
            settings.log_retention_days,
        );
    }
    let _ = state.log_tx.send(entry);
}

#[derive(Debug)]
struct AppError(StatusCode, String);

impl AppError {
    fn bad_request(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, msg.into())
    }
    fn not_found(msg: impl Into<String>) -> Self {
        Self(StatusCode::NOT_FOUND, msg.into())
    }
    fn conflict(msg: impl Into<String>) -> Self {
        Self(StatusCode::CONFLICT, msg.into())
    }
    fn internal(msg: impl Into<String>) -> Self {
        Self(StatusCode::INTERNAL_SERVER_ERROR, msg.into())
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        Self::internal(format!("Database error: {}", err))
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

type ApiResult<T> = Result<T, AppError>;

fn lock_db(db: &Arc<Mutex<Connection>>) -> ApiResult<MutexGuard<'_, Connection>> {
    db.lock()
        .map_err(|_| AppError::internal("Database lock poisoned"))
}

pub fn build_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(60))
        .build()
        .expect("failed to build reqwest client")
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/settings", get(get_settings).put(update_settings))
        .route("/api/projects", get(list_projects).post(create_project))
        .route(
            "/api/projects/{project_id}",
            patch(update_project).delete(delete_project),
        )
        .route(
            "/api/projects/{project_id}/endpoints",
            get(list_endpoints).post(create_endpoint),
        )
        .route(
            "/api/projects/{project_id}/endpoints/reorder",
            put(reorder_endpoints),
        )
        .route(
            "/api/projects/{project_id}/import",
            post(import_endpoints),
        )
        .route(
            "/api/endpoints/{endpoint_id}",
            patch(update_endpoint).delete(delete_endpoint),
        )
        .route(
            "/api/projects/{project_id}/folders",
            get(list_folders).post(create_folder).delete(delete_folder),
        )
        .route(
            "/api/projects/{project_id}/folders/rename",
            patch(rename_folder),
        )
        .route(
            "/api/endpoints/{endpoint_id}/rules",
            get(list_rules).post(create_rule),
        )
        .route(
            "/api/rules/{rule_id}",
            patch(update_rule).delete(delete_rule),
        )
        .route(
            "/api/projects/{project_id}/logs",
            get(list_logs).delete(clear_logs),
        )
        .route("/api/projects/{project_id}/logs/stream", get(stream_logs))
        .route("/api/http-client/execute", post(execute_http_client))
        .route(
            "/api/projects/{project_id}/environments",
            get(list_environments).post(create_environment),
        )
        .route(
            "/api/environments/{env_id}",
            patch(update_environment).delete(delete_environment),
        )
        .route(
            "/api/projects/{project_id}/http-requests",
            get(list_http_requests).post(create_http_request),
        )
        .route(
            "/api/projects/{project_id}/http-requests/reorder",
            put(reorder_http_requests),
        )
        .route(
            "/api/projects/{project_id}/http-folders",
            get(list_http_folders)
                .post(create_http_folder)
                .delete(delete_http_folder),
        )
        .route(
            "/api/projects/{project_id}/http-folders/rename",
            patch(rename_http_folder),
        )
        .route(
            "/api/http-requests/{request_id}",
            patch(update_http_request).delete(delete_http_request),
        )
        .route(
            "/api/projects/{project_id}/http-examples",
            get(list_http_examples),
        )
        .route(
            "/api/http-requests/{request_id}/examples",
            post(create_http_example),
        )
        .route(
            "/api/http-examples/{example_id}",
            patch(update_http_example).delete(delete_http_example),
        )
        .route("/api/export/default-dir", get(get_default_export_dir))
        .route("/api/export/pick-path", post(pick_export_path))
        .route("/api/export/save-file", post(save_export_file))
        .route(
            "/mcp",
            post(mcp::handle_mcp_post)
                .get(mcp::handle_mcp_get)
                .delete(mcp::handle_mcp_delete),
        )
        .route("/m/{slug}", any(handle_mock_root))
        .route("/m/{slug}/{*rest}", any(handle_mock_wildcard))
        .fallback(serve_static)
        .layer(CorsLayer::very_permissive())
        .with_state(state)
}

fn slugify(input: &str) -> String {
    let lower = input.trim().to_lowercase();
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in lower.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' {
            if ch == '-' {
                if !prev_dash && !out.is_empty() {
                    out.push('-');
                }
                prev_dash = true;
            } else {
                out.push(ch);
                prev_dash = false;
            }
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        format!("project-{}", &Uuid::new_v4().to_string()[..5])
    } else {
        trimmed
    }
}

fn is_valid_method(m: &str) -> bool {
    matches!(m, "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ANY")
}

fn require_owned_project(conn: &Connection, project_id: &str) -> ApiResult<Project> {
    conn.query_row(
        "SELECT * FROM projects WHERE id = ? AND owner_id = ?",
        params![project_id, LOCAL_USER_ID],
        map_project,
    )
    .optional()?
    .ok_or_else(|| AppError::not_found("Project not found"))
}

fn require_owned_endpoint(conn: &Connection, endpoint_id: &str) -> ApiResult<Endpoint> {
    conn.query_row(
        "SELECT e.* FROM endpoints e JOIN projects p ON p.id = e.project_id WHERE e.id = ? AND p.owner_id = ?",
        params![endpoint_id, LOCAL_USER_ID],
        map_endpoint,
    )
    .optional()?
    .ok_or_else(|| AppError::not_found("Endpoint not found"))
}

fn require_owned_rule(conn: &Connection, rule_id: &str) -> ApiResult<ResponseRule> {
    conn.query_row(
        "SELECT r.* FROM response_rules r JOIN endpoints e ON e.id = r.endpoint_id JOIN projects p ON p.id = e.project_id WHERE r.id = ? AND p.owner_id = ?",
        params![rule_id, LOCAL_USER_ID],
        map_rule,
    )
    .optional()?
    .ok_or_else(|| AppError::not_found("Rule not found"))
}

fn detect_local_ip() -> String {
    #[cfg(target_os = "macos")]
    {
        for iface in ["en0", "en1"] {
            if let Ok(output) = std::process::Command::new("ipconfig")
                .args(["getifaddr", iface])
                .output()
            {
                if output.status.success() {
                    let ip = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    if !ip.is_empty() && ip != "127.0.0.1" {
                        return ip;
                    }
                }
            }
        }
    }

    if let Ok(socket) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if socket.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = socket.local_addr() {
                if let std::net::IpAddr::V4(ip) = addr.ip() {
                    if !ip.is_loopback() {
                        return ip.to_string();
                    }
                }
            }
        }
    }
    String::new()
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
async fn get_settings(State(state): State<AppState>) -> impl IntoResponse {
    let active = state.active_port.load(Ordering::SeqCst);
    let settings = read_settings(&state.data_dir, active);
    Json(json!({
        "port": active,
        "isDesktop": true,
        "guideSeen": settings.guide_seen,
        "defaultPassthroughUrl": settings.default_passthrough_url,
        "logStorageMode": settings.log_storage_mode,
        "logMaxCount": settings.log_max_count,
        "logRetentionDays": settings.log_retention_days,
        "localIp": detect_local_ip(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateSettingsReq {
    port: Option<Value>,
    guide_seen: Option<bool>,
    default_passthrough_url: Option<String>,
    log_storage_mode: Option<String>,
    log_max_count: Option<u32>,
    log_retention_days: Option<u32>,
}

async fn update_settings(
    State(state): State<AppState>,
    Json(body): Json<UpdateSettingsReq>,
) -> ApiResult<Json<Value>> {
    let active = state.active_port.load(Ordering::SeqCst);
    let parsed_port = if let Some(val) = body.port {
        let num = val
            .as_i64()
            .filter(|&p| (1024..=65535).contains(&p))
            .ok_or_else(|| {
                AppError::bad_request("Port must be an integer between 1024 and 65535")
            })?;
        Some(num as u16)
    } else {
        None
    };

    let saved = write_settings(
        &state.data_dir,
        parsed_port,
        body.guide_seen,
        body.default_passthrough_url,
        body.log_storage_mode,
        body.log_max_count,
        body.log_retention_days,
        active,
    );

    if saved.log_storage_mode == "sqlite" && saved.log_retention_days > 0 {
        if let Ok(conn) = lock_db(&state.db) {
            let cutoff =
                (Utc::now() - chrono::Duration::days(saved.log_retention_days as i64)).to_rfc3339();
            let _ = conn.execute(
                "DELETE FROM request_logs WHERE created_at < ?",
                params![cutoff],
            );
        }
    }

    if let Some(new_port) = parsed_port {
        if new_port != active {
            let tx = state.port_change_tx.clone();
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(80)).await;
                let _ = tx.send(new_port);
            });
        }
    }

    Ok(Json(json!({
        "port": saved.port,
        "guideSeen": saved.guide_seen,
        "defaultPassthroughUrl": saved.default_passthrough_url,
        "logStorageMode": saved.log_storage_mode,
        "logMaxCount": saved.log_max_count,
        "logRetentionDays": saved.log_retention_days,
        "isDesktop": true,
        "redirectUrl": format!("http://localhost:{}", saved.port),
    })))
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------
async fn list_projects(State(state): State<AppState>) -> ApiResult<Json<Vec<Project>>> {
    let conn = lock_db(&state.db)?;
    seed_demo_project_for_user(&conn, LOCAL_USER_ID)?;
    let mut stmt =
        conn.prepare("SELECT * FROM projects WHERE owner_id = ? ORDER BY created_at ASC")?;
    let rows = stmt
        .query_map(params![LOCAL_USER_ID], map_project)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateProjectReq {
    name: Option<String>,
    slug: Option<String>,
    description: Option<String>,
    passthrough_url: Option<String>,
}

async fn create_project(
    State(state): State<AppState>,
    Json(body): Json<CreateProjectReq>,
) -> ApiResult<(StatusCode, Json<Project>)> {
    let name = body.name.unwrap_or_default().trim().to_string();
    if name.is_empty() {
        return Err(AppError::bad_request("Project name is required"));
    }
    let slug = match body.slug {
        Some(s) if !s.trim().is_empty() => slugify(&s),
        _ => slugify(&name),
    };
    let description = body.description.unwrap_or_default().trim().to_string();
    let passthrough_url = body
        .passthrough_url
        .unwrap_or_default()
        .trim()
        .trim_end_matches('/')
        .to_string();
    let id = Uuid::new_v4().to_string();
    let created_at = Utc::now().to_rfc3339();

    let conn = lock_db(&state.db)?;
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM projects WHERE slug = ?)",
        params![slug],
        |r| r.get(0),
    )?;
    if exists {
        return Err(AppError::conflict(format!(
            "Slug \"{}\" is already in use",
            slug
        )));
    }

    conn.execute(
        "INSERT INTO projects (id, owner_id, name, slug, description, passthrough_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        params![id, LOCAL_USER_ID, name, slug, description, passthrough_url, created_at],
    )?;

    let created = conn.query_row("SELECT * FROM projects WHERE id = ?", params![id], map_project)?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProjectReq {
    name: Option<String>,
    slug: Option<String>,
    description: Option<String>,
    passthrough_url: Option<String>,
}

async fn update_project(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<UpdateProjectReq>,
) -> ApiResult<Json<Project>> {
    let conn = lock_db(&state.db)?;
    let existing = require_owned_project(&conn, &project_id)?;

    let name = body
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.name);
    let slug = body
        .slug
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| slugify(&s))
        .unwrap_or(existing.slug);
    let description = body
        .description
        .map(|s| s.trim().to_string())
        .unwrap_or(existing.description);
    let passthrough_url = body
        .passthrough_url
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .unwrap_or(existing.passthrough_url);

    let conflict: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM projects WHERE slug = ? AND id != ?)",
        params![slug, project_id],
        |r| r.get(0),
    )?;
    if conflict {
        return Err(AppError::conflict(format!(
            "Slug \"{}\" is already in use",
            slug
        )));
    }

    conn.execute(
        "UPDATE projects SET name = ?, slug = ?, description = ?, passthrough_url = ? WHERE id = ? AND owner_id = ?",
        params![name, slug, description, passthrough_url, project_id, LOCAL_USER_ID],
    )?;

    let updated = conn.query_row(
        "SELECT * FROM projects WHERE id = ?",
        params![project_id],
        map_project,
    )?;
    Ok(Json(updated))
}

async fn delete_project(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> ApiResult<Json<Value>> {
    let conn = lock_db(&state.db)?;
    let changes = conn.execute(
        "DELETE FROM projects WHERE id = ? AND owner_id = ?",
        params![project_id, LOCAL_USER_ID],
    )?;
    if changes == 0 {
        return Err(AppError::not_found("Project not found"));
    }
    Ok(Json(json!({ "deleted": true })))
}

// ---------------------------------------------------------------------------
// Endpoints & Folders
// ---------------------------------------------------------------------------
async fn list_endpoints(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> ApiResult<Json<Vec<EndpointWithCount>>> {
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let mut stmt = conn.prepare(
        "SELECT * FROM endpoints WHERE project_id = ? ORDER BY position ASC, created_at ASC",
    )?;
    let eps = stmt
        .query_map(params![project_id], map_endpoint)?
        .collect::<Result<Vec<_>, _>>()?;

    let mut out = Vec::with_capacity(eps.len());
    for ep in eps {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM response_rules WHERE endpoint_id = ?",
            params![ep.id],
            |r| r.get(0),
        )?;
        out.push(EndpointWithCount {
            endpoint: ep,
            rules_count: count,
        });
    }
    Ok(Json(out))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateEndpointReq {
    folder: Option<String>,
    method: Option<String>,
    path: Option<String>,
    name: Option<String>,
    enabled: Option<bool>,
    passthrough: Option<bool>,
}

async fn create_endpoint(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<CreateEndpointReq>,
) -> ApiResult<(StatusCode, Json<EndpointWithCount>)> {
    let raw_path = body
        .path
        .ok_or_else(|| AppError::bad_request("Endpoint path is required"))?;
    let method = body
        .method
        .unwrap_or_else(|| "GET".to_string())
        .to_uppercase();
    if !is_valid_method(&method) {
        return Err(AppError::bad_request("Invalid HTTP method"));
    }

    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let ep_id = Uuid::new_v4().to_string();
    let folder = body.folder.unwrap_or_default().trim().to_string();
    let norm_path = normalize_path(&raw_path);
    let name = body
        .name
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| format!("{} {}", method, norm_path));
    let enabled: i64 = if body.enabled == Some(false) { 0 } else { 1 };
    let passthrough: i64 = if body.passthrough == Some(true) { 1 } else { 0 };
    let now = Utc::now().to_rfc3339();

    let tx = conn.unchecked_transaction()?;
    let max_pos: i64 = tx.query_row(
        "SELECT COALESCE(MAX(position), -1) FROM endpoints WHERE project_id = ?",
        params![project_id],
        |r| r.get(0),
    )?;
    let position = max_pos + 1;

    tx.execute(
        "INSERT INTO endpoints (id, project_id, folder, position, method, path, name, enabled, passthrough, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![ep_id, project_id, folder, position, method, norm_path, name, enabled, passthrough, now],
    )?;

    if !folder.is_empty() {
        tx.execute(
            "INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
            params![Uuid::new_v4().to_string(), project_id, folder, now],
        )?;
    }

    tx.execute(
        "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            Uuid::new_v4().to_string(),
            ep_id,
            "Default Response",
            1,
            1,
            "all",
            "[]",
            "[]",
            "[]",
            200,
            r#"{"Content-Type":"application/json"}"#,
            serde_json::to_string_pretty(&json!({ "ok": true, "message": "Mock response" })).unwrap_or_default(),
            0,
            0,
            now
        ],
    )?;
    tx.commit()?;

    let created = conn.query_row(
        "SELECT * FROM endpoints WHERE id = ?",
        params![ep_id],
        map_endpoint,
    )?;
    Ok((
        StatusCode::CREATED,
        Json(EndpointWithCount {
            endpoint: created,
            rules_count: 1,
        }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateEndpointReq {
    folder: Option<String>,
    method: Option<String>,
    path: Option<String>,
    name: Option<String>,
    enabled: Option<bool>,
    passthrough: Option<bool>,
}

async fn update_endpoint(
    State(state): State<AppState>,
    Path(endpoint_id): Path<String>,
    Json(body): Json<UpdateEndpointReq>,
) -> ApiResult<Json<Endpoint>> {
    let conn = lock_db(&state.db)?;
    let existing = require_owned_endpoint(&conn, &endpoint_id)?;

    let folder = body
        .folder
        .map(|s| s.trim().to_string())
        .unwrap_or(existing.folder);
    let method = body
        .method
        .map(|s| s.to_uppercase())
        .filter(|s| is_valid_method(s))
        .unwrap_or(existing.method);
    let ep_path = body
        .path
        .map(|s| normalize_path(&s))
        .unwrap_or(existing.path);
    let name = body
        .name
        .map(|s| s.trim().to_string())
        .unwrap_or(existing.name);
    let enabled: i64 = if body.enabled.unwrap_or(existing.enabled) {
        1
    } else {
        0
    };
    let passthrough: i64 = if body.passthrough.unwrap_or(existing.passthrough) {
        1
    } else {
        0
    };

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE endpoints SET folder = ?, method = ?, path = ?, name = ?, enabled = ?, passthrough = ? WHERE id = ?",
        params![folder, method, ep_path, name, enabled, passthrough, endpoint_id],
    )?;

    if !folder.is_empty() {
        tx.execute(
            "INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
            params![
                Uuid::new_v4().to_string(),
                existing.project_id,
                folder,
                Utc::now().to_rfc3339()
            ],
        )?;
    }
    tx.commit()?;

    let updated = conn.query_row(
        "SELECT * FROM endpoints WHERE id = ?",
        params![endpoint_id],
        map_endpoint,
    )?;
    Ok(Json(updated))
}

async fn delete_endpoint(
    State(state): State<AppState>,
    Path(endpoint_id): Path<String>,
) -> ApiResult<Json<Value>> {
    let conn = lock_db(&state.db)?;
    require_owned_endpoint(&conn, &endpoint_id)?;
    let changes = conn.execute("DELETE FROM endpoints WHERE id = ?", params![endpoint_id])?;
    if changes == 0 {
        return Err(AppError::not_found("Endpoint not found"));
    }
    Ok(Json(json!({ "deleted": true })))
}

#[derive(Deserialize)]
struct ReorderItem {
    id: String,
    folder: Option<String>,
    position: f64,
}

#[derive(Deserialize)]
struct ReorderReq {
    items: Option<Vec<ReorderItem>>,
}

async fn reorder_endpoints(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<ReorderReq>,
) -> ApiResult<Json<Value>> {
    let items = body
        .items
        .ok_or_else(|| AppError::bad_request("items array is required"))?;
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let tx = conn.unchecked_transaction()?;
    {
        let mut stmt = tx.prepare(
            "UPDATE endpoints SET folder = ?, position = ? WHERE id = ? AND project_id = ?",
        )?;
        for item in items {
            let folder = item.folder.unwrap_or_default().trim().to_string();
            let pos = item.position.round() as i64;
            stmt.execute(params![folder, pos, item.id, project_id])?;
        }
    }
    tx.commit()?;
    Ok(Json(json!({ "reordered": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportRuleReq {
    name: Option<String>,
    status_code: Option<i64>,
    response_headers: Option<HashMap<String, String>>,
    response_body: Option<String>,
    is_default: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportEndpointReq {
    folder: Option<String>,
    method: Option<String>,
    path: String,
    name: Option<String>,
    rules: Option<Vec<ImportRuleReq>>,
}

#[derive(Deserialize)]
struct ImportEndpointsReq {
    endpoints: Option<Vec<ImportEndpointReq>>,
}

async fn import_endpoints(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<ImportEndpointsReq>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let items = body
        .endpoints
        .filter(|v| !v.is_empty())
        .ok_or_else(|| AppError::bad_request("endpoints array is required"))?;

    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let tx = conn.unchecked_transaction()?;
    let max_pos: i64 = tx.query_row(
        "SELECT COALESCE(MAX(position), -1) FROM endpoints WHERE project_id = ?",
        params![project_id],
        |r| r.get(0),
    )?;
    let now = Utc::now().to_rfc3339();
    let mut imported_count: usize = 0;

    for (position, raw) in (max_pos + 1..).zip(items) {
        let upper_method = raw
            .method
            .unwrap_or_else(|| "GET".to_string())
            .to_uppercase();
        let method = if is_valid_method(&upper_method) {
            upper_method
        } else {
            "ANY".to_string()
        };
        let norm_path = normalize_path(&raw.path);
        let folder = raw.folder.unwrap_or_default().trim().to_string();
        let name = raw
            .name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("{} {}", method, norm_path));
        let ep_id = Uuid::new_v4().to_string();

        tx.execute(
            "INSERT INTO endpoints (id, project_id, folder, position, method, path, name, enabled, passthrough, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?)",
            params![ep_id, project_id, folder, position, method, norm_path, name, now],
        )?;

        if !folder.is_empty() {
            tx.execute(
                "INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
                params![Uuid::new_v4().to_string(), project_id, folder, now],
            )?;
        }

        let rules = raw.rules.unwrap_or_default();
        if rules.is_empty() {
            tx.execute(
                "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, 1, 1, 'all', '[]', '[]', '[]', 200, ?, ?, 0, 0, ?)",
                params![
                    Uuid::new_v4().to_string(),
                    ep_id,
                    "Default Response",
                    r#"{"Content-Type":"application/json"}"#,
                    serde_json::to_string_pretty(&json!({ "ok": true, "message": "Mock response" })).unwrap_or_default(),
                    now
                ],
            )?;
        } else {
            let has_default = rules.iter().any(|r| r.is_default == Some(true));
            for (idx, rule) in rules.into_iter().enumerate() {
                let rule_name = rule
                    .name
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| format!("Example {}", idx + 1));
                let status_code = rule
                    .status_code
                    .filter(|&c| (100..=599).contains(&c))
                    .unwrap_or(200);
                let headers = rule.response_headers.unwrap_or_else(|| {
                    HashMap::from([("Content-Type".to_string(), "application/json".to_string())])
                });
                let headers_json = serde_json::to_string(&headers)
                    .unwrap_or_else(|_| r#"{"Content-Type":"application/json"}"#.to_string());
                let resp_body = rule.response_body.unwrap_or_default();
                let is_default: i64 = if has_default {
                    if rule.is_default == Some(true) { 1 } else { 0 }
                } else if idx == 0 {
                    1
                } else {
                    0
                };

                tx.execute(
                    "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, ?, ?, 'all', '[]', '[]', '[]', ?, ?, ?, 0, 0, ?)",
                    params![
                        Uuid::new_v4().to_string(),
                        ep_id,
                        rule_name,
                        (idx as i64) + 1,
                        is_default,
                        status_code,
                        headers_json,
                        resp_body,
                        now
                    ],
                )?;
            }
        }
        imported_count += 1;
    }

    tx.commit()?;
    Ok((StatusCode::CREATED, Json(json!({ "importedCount": imported_count }))))
}

async fn list_folders(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> ApiResult<Json<Vec<String>>> {
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;
    let mut stmt = conn.prepare("SELECT name FROM folders WHERE project_id = ? ORDER BY name ASC")?;
    let names = stmt
        .query_map(params![project_id], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(names))
}

#[derive(Deserialize)]
struct CreateFolderReq {
    name: Option<String>,
}

async fn create_folder(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<CreateFolderReq>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let name = body.name.unwrap_or_default().trim().to_string();
    if name.is_empty() {
        return Err(AppError::bad_request("Folder name is required"));
    }
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM folders WHERE project_id = ? AND name = ?)",
        params![project_id, name],
        |r| r.get(0),
    )?;
    if exists {
        return Err(AppError::conflict(format!(
            "Folder \"{}\" already exists",
            name
        )));
    }
    conn.execute(
        "INSERT INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
        params![
            Uuid::new_v4().to_string(),
            project_id,
            name,
            Utc::now().to_rfc3339()
        ],
    )?;
    Ok((StatusCode::CREATED, Json(json!({ "name": name }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenameFolderReq {
    old_name: Option<String>,
    new_name: Option<String>,
}

async fn rename_folder(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<RenameFolderReq>,
) -> ApiResult<Json<Value>> {
    let old_name = body
        .old_name
        .unwrap_or_default()
        .trim()
        .trim_matches('/')
        .to_string();
    let new_name = body
        .new_name
        .unwrap_or_default()
        .trim()
        .trim_matches('/')
        .to_string();
    if old_name.is_empty() || new_name.is_empty() {
        return Err(AppError::bad_request(
            "Both oldName and newName are required",
        ));
    }
    if old_name == new_name {
        return Ok(Json(
            json!({ "renamed": true, "oldName": old_name, "newName": new_name }),
        ));
    }
    let old_prefix = format!("{old_name}/");
    let old_len = old_name.chars().count() as i64;
    let prefix_len = old_prefix.chars().count() as i64;
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE OR IGNORE folders SET name = ? || substr(name, ?) WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)",
        params![new_name, old_len + 1, project_id, old_name, prefix_len, old_prefix],
    )?;
    if !new_name.starts_with(&old_prefix) {
        tx.execute(
            "DELETE FROM folders WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)",
            params![project_id, old_name, prefix_len, old_prefix],
        )?;
    }
    tx.execute(
        "UPDATE endpoints SET folder = ? || substr(folder, ?) WHERE project_id = ? AND (folder = ? OR substr(folder, 1, ?) = ?)",
        params![new_name, old_len + 1, project_id, old_name, prefix_len, old_prefix],
    )?;
    tx.commit()?;
    Ok(Json(
        json!({ "renamed": true, "oldName": old_name, "newName": new_name }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteFolderReq {
    folder_name: Option<String>,
}

async fn delete_folder(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<DeleteFolderReq>,
) -> ApiResult<Json<Value>> {
    let folder_name = body
        .folder_name
        .unwrap_or_default()
        .trim()
        .trim_matches('/')
        .to_string();
    if folder_name.is_empty() {
        return Err(AppError::bad_request("folderName is required"));
    }
    let prefix = format!("{folder_name}/");
    let prefix_len = prefix.chars().count() as i64;
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "DELETE FROM folders WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)",
        params![project_id, folder_name, prefix_len, prefix],
    )?;
    let deleted_endpoints = tx.execute(
        "DELETE FROM endpoints WHERE project_id = ? AND (folder = ? OR substr(folder, 1, ?) = ?)",
        params![project_id, folder_name, prefix_len, prefix],
    )?;
    tx.commit()?;
    Ok(Json(
        json!({ "deleted": true, "deletedEndpoints": deleted_endpoints }),
    ))
}

// ---------------------------------------------------------------------------
// Response Rules
// ---------------------------------------------------------------------------
async fn list_rules(
    State(state): State<AppState>,
    Path(endpoint_id): Path<String>,
) -> ApiResult<Json<Vec<ResponseRule>>> {
    let conn = lock_db(&state.db)?;
    require_owned_endpoint(&conn, &endpoint_id)?;
    let mut stmt = conn.prepare(
        "SELECT * FROM response_rules WHERE endpoint_id = ? ORDER BY is_default ASC, priority ASC, created_at ASC",
    )?;
    let rules = stmt
        .query_map(params![endpoint_id], map_rule)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(rules))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateRuleReq {
    name: Option<String>,
    priority: Option<i64>,
    is_default: Option<bool>,
    match_mode: Option<String>,
    match_headers: Option<Vec<HeaderCondition>>,
    match_query: Option<Vec<QueryCondition>>,
    match_body: Option<Vec<BodyCondition>>,
    status_code: Option<i64>,
    response_headers: Option<HashMap<String, String>>,
    response_body: Option<String>,
    delay_enabled: Option<bool>,
    delay_ms: Option<i64>,
}

async fn create_rule(
    State(state): State<AppState>,
    Path(endpoint_id): Path<String>,
    Json(body): Json<CreateRuleReq>,
) -> ApiResult<(StatusCode, Json<ResponseRule>)> {
    let conn = lock_db(&state.db)?;
    require_owned_endpoint(&conn, &endpoint_id)?;

    let tx = conn.unchecked_transaction()?;
    let max_p: i64 = tx.query_row(
        "SELECT COALESCE(MAX(priority), 0) FROM response_rules WHERE endpoint_id = ?",
        params![endpoint_id],
        |r| r.get(0),
    )?;

    let id = Uuid::new_v4().to_string();
    let name = body
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "New Response Rule".to_string());
    let priority = body.priority.unwrap_or(max_p + 1);
    let is_default: i64 = if body.is_default == Some(true) { 1 } else { 0 };
    let match_mode = if body.match_mode.as_deref() == Some("any") {
        "any"
    } else {
        "all"
    };
    let match_headers =
        serde_json::to_string(&body.match_headers.unwrap_or_default()).unwrap_or_else(|_| "[]".to_string());
    let match_query =
        serde_json::to_string(&body.match_query.unwrap_or_default()).unwrap_or_else(|_| "[]".to_string());
    let match_body =
        serde_json::to_string(&body.match_body.unwrap_or_default()).unwrap_or_else(|_| "[]".to_string());
    let status_code = body.status_code.unwrap_or(200);
    let default_headers = HashMap::from([("Content-Type".to_string(), "application/json".to_string())]);
    let response_headers = serde_json::to_string(&body.response_headers.unwrap_or(default_headers))
        .unwrap_or_else(|_| r#"{"Content-Type":"application/json"}"#.to_string());
    let response_body = body.response_body.unwrap_or_else(|| "{}".to_string());
    let delay_enabled: i64 = if body.delay_enabled == Some(true) { 1 } else { 0 };
    let delay_ms = body.delay_ms.unwrap_or(0).clamp(0, 30000);
    let now = Utc::now().to_rfc3339();

    if is_default == 1 {
        tx.execute(
            "UPDATE response_rules SET is_default = 0 WHERE endpoint_id = ?",
            params![endpoint_id],
        )?;
    }

    tx.execute(
        "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            id,
            endpoint_id,
            name,
            priority,
            is_default,
            match_mode,
            match_headers,
            match_query,
            match_body,
            status_code,
            response_headers,
            response_body,
            delay_enabled,
            delay_ms,
            now
        ],
    )?;
    tx.commit()?;

    let created = conn.query_row("SELECT * FROM response_rules WHERE id = ?", params![id], map_rule)?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn update_rule(
    State(state): State<AppState>,
    Path(rule_id): Path<String>,
    Json(body): Json<CreateRuleReq>,
) -> ApiResult<Json<ResponseRule>> {
    let conn = lock_db(&state.db)?;
    let existing = require_owned_rule(&conn, &rule_id)?;

    let name = body
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.name);
    let priority = body.priority.unwrap_or(existing.priority);
    let is_default: i64 = if body.is_default.unwrap_or(existing.is_default) {
        1
    } else {
        0
    };
    let match_mode = match body.match_mode.as_deref() {
        Some("any") => "any".to_string(),
        Some("all") => "all".to_string(),
        _ => existing.match_mode,
    };
    let match_headers = body.match_headers.unwrap_or(existing.match_headers);
    let match_query = body.match_query.unwrap_or(existing.match_query);
    let match_body = body.match_body.unwrap_or(existing.match_body);
    let status_code = body
        .status_code
        .filter(|&c| (100..=599).contains(&c))
        .unwrap_or(existing.status_code);
    let response_headers = body.response_headers.unwrap_or(existing.response_headers);
    let response_body = body.response_body.unwrap_or(existing.response_body);
    let delay_enabled: i64 = if body.delay_enabled.unwrap_or(existing.delay_enabled) {
        1
    } else {
        0
    };
    let delay_ms = body.delay_ms.unwrap_or(existing.delay_ms).clamp(0, 30000);

    let tx = conn.unchecked_transaction()?;
    if is_default == 1 {
        tx.execute(
            "UPDATE response_rules SET is_default = 0 WHERE endpoint_id = ? AND id != ?",
            params![existing.endpoint_id, rule_id],
        )?;
    }

    tx.execute(
        "UPDATE response_rules SET name = ?, priority = ?, is_default = ?, match_mode = ?, match_headers = ?, match_query = ?, match_body = ?, status_code = ?, response_headers = ?, response_body = ?, delay_enabled = ?, delay_ms = ? WHERE id = ?",
        params![
            name,
            priority,
            is_default,
            match_mode,
            serde_json::to_string(&match_headers).unwrap_or_else(|_| "[]".to_string()),
            serde_json::to_string(&match_query).unwrap_or_else(|_| "[]".to_string()),
            serde_json::to_string(&match_body).unwrap_or_else(|_| "[]".to_string()),
            status_code,
            serde_json::to_string(&response_headers).unwrap_or_else(|_| "{}".to_string()),
            response_body,
            delay_enabled,
            delay_ms,
            rule_id
        ],
    )?;
    tx.commit()?;

    let updated = conn.query_row(
        "SELECT * FROM response_rules WHERE id = ?",
        params![rule_id],
        map_rule,
    )?;
    Ok(Json(updated))
}

async fn delete_rule(
    State(state): State<AppState>,
    Path(rule_id): Path<String>,
) -> ApiResult<Json<Value>> {
    let conn = lock_db(&state.db)?;
    require_owned_rule(&conn, &rule_id)?;
    let changes = conn.execute("DELETE FROM response_rules WHERE id = ?", params![rule_id])?;
    if changes == 0 {
        return Err(AppError::not_found("Rule not found"));
    }
    Ok(Json(json!({ "deleted": true })))
}

// ---------------------------------------------------------------------------
// Logs & SSE Stream
// ---------------------------------------------------------------------------
#[derive(Deserialize)]
struct LogsQuery {
    limit: Option<i64>,
    source: Option<String>,
}

fn normalize_log_source(source: Option<&str>) -> &'static str {
    if source == Some("http_client") {
        "http_client"
    } else {
        "mock"
    }
}

async fn list_logs(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Query(q): Query<LogsQuery>,
) -> ApiResult<Json<Vec<RequestLog>>> {
    let limit = q.limit.unwrap_or(100).clamp(1, 2000) as usize;
    let source = normalize_log_source(q.source.as_deref());
    let active = state.active_port.load(Ordering::SeqCst);
    let settings = read_settings(&state.data_dir, active);

    {
        let conn = lock_db(&state.db)?;
        require_owned_project(&conn, &project_id)?;
        if settings.log_storage_mode == "sqlite" && settings.log_retention_days > 0 {
            let cutoff =
                (Utc::now() - chrono::Duration::days(settings.log_retention_days as i64))
                    .to_rfc3339();
            let _ = conn.execute(
                "DELETE FROM request_logs WHERE project_id = ? AND source = ? AND created_at < ?",
                params![project_id, source, cutoff],
            );
        }
    }

    if settings.log_storage_mode == "memory" {
        let key = format!("{project_id}:{source}");
        let logs = state
            .memory_logs
            .lock()
            .map(|m| m.get(&key).cloned().unwrap_or_default())
            .unwrap_or_default();
        return Ok(Json(logs.into_iter().take(limit).collect()));
    }

    let conn = lock_db(&state.db)?;
    let mut stmt = conn.prepare(
        "SELECT * FROM request_logs WHERE project_id = ? AND source = ? ORDER BY created_at DESC LIMIT ?",
    )?;
    let logs = stmt
        .query_map(params![project_id, source, limit as i64], map_log)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(logs))
}

async fn clear_logs(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Query(q): Query<LogsQuery>,
) -> ApiResult<Json<Value>> {
    let source = normalize_log_source(q.source.as_deref());
    if let Ok(mut map) = state.memory_logs.lock() {
        map.remove(&format!("{project_id}:{source}"));
    }
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;
    conn.execute(
        "DELETE FROM request_logs WHERE project_id = ? AND source = ?",
        params![project_id, source],
    )?;
    let _ = conn.execute_batch("VACUUM;");
    Ok(Json(json!({ "cleared": true })))
}

async fn stream_logs(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Query(q): Query<LogsQuery>,
) -> ApiResult<Sse<impl Stream<Item = Result<Event, Infallible>>>> {
    {
        let conn = lock_db(&state.db)?;
        require_owned_project(&conn, &project_id)?;
    }

    let source = normalize_log_source(q.source.as_deref()).to_string();
    let rx = state.log_tx.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(move |msg| {
        let pid = project_id.clone();
        let src = source.clone();
        match msg {
            Ok(log) if log.project_id == pid && log.source == src => {
                let data = serde_json::to_string(&log).unwrap_or_default();
                Some(Ok(Event::default().event("log").data(data)))
            }
            _ => None,
        }
    });

    Ok(Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(20)).text("ok")))
}

// ---------------------------------------------------------------------------
// HTTP Client: Execute Proxy, Environments & Saved Requests
// ---------------------------------------------------------------------------
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExecuteHttpReq {
    project_id: Option<String>,
    method: Option<String>,
    url: Option<String>,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
}

async fn execute_http_client(
    State(state): State<AppState>,
    Json(body): Json<ExecuteHttpReq>,
) -> ApiResult<Json<Value>> {
    let url = body.url.unwrap_or_default().trim().to_string();
    if url.is_empty() || !is_http_url(&url) {
        return Err(AppError::bad_request(
            "Valid http:// or https:// URL is required",
        ));
    }

    let method_str = body
        .method
        .unwrap_or_else(|| "GET".to_string())
        .to_uppercase();
    let req_method = reqwest::Method::from_bytes(method_str.as_bytes())
        .map_err(|_| AppError::bad_request("Invalid HTTP method"))?;

    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .redirect(reqwest::redirect::Policy::limited(10))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| AppError::internal(e.to_string()))?;

    let req_headers_map = body.headers.unwrap_or_default();
    let req_body_str = body.body.unwrap_or_default();
    let mut builder = client.request(req_method.clone(), &url);
    for (k, v) in &req_headers_map {
        let lower = k.to_lowercase();
        if matches!(
            lower.as_str(),
            "host" | "connection" | "content-length" | "transfer-encoding" | "accept-encoding"
        ) {
            continue;
        }
        builder = builder.header(k.as_str(), v.as_str());
    }

    if req_method != reqwest::Method::GET && req_method != reqwest::Method::HEAD && !req_body_str.is_empty() {
        builder = builder.body(req_body_str.clone());
    }

    let start = Instant::now();
    let (ok, status, status_text, resp_headers, resp_body, duration_ms, size_bytes, error_msg) =
        match builder.send().await {
            Ok(res) => {
                let status = res.status().as_u16() as i64;
                let status_text = res.status().canonical_reason().unwrap_or("").to_string();
                let mut resp_headers = HashMap::new();
                for (k, v) in res.headers().iter() {
                    if let Ok(val) = v.to_str() {
                        resp_headers.insert(k.as_str().to_string(), val.to_string());
                    }
                }
                let bytes = res.bytes().await.unwrap_or_default();
                let duration_ms = start.elapsed().as_millis() as i64;
                let size_bytes = bytes.len();
                let resp_body = String::from_utf8_lossy(&bytes).to_string();
                (true, status, status_text, resp_headers, resp_body, duration_ms, size_bytes, None)
            }
            Err(err) => {
                let duration_ms = start.elapsed().as_millis() as i64;
                (
                    false,
                    0,
                    "Network Error".to_string(),
                    HashMap::new(),
                    String::new(),
                    duration_ms,
                    0,
                    Some(err.to_string()),
                )
            }
        };

    if let Some(pid) = body.project_id.filter(|s| !s.trim().is_empty()) {
        if let Ok(conn) = lock_db(&state.db) {
            if require_owned_project(&conn, &pid).is_ok() {
                let log_id = Uuid::new_v4().to_string();
                let created_at = Utc::now().to_rfc3339();
                let parsed_path = reqwest::Url::parse(&url)
                    .map(|u| u.path().to_string())
                    .unwrap_or_else(|_| "/".to_string());
                let rule_name = if ok {
                    format!("HTTP Client -> {}", url)
                } else {
                    format!("HTTP Client Failed -> {}", url)
                };
                let logged_body = if ok {
                    resp_body.clone()
                } else {
                    error_msg.clone().unwrap_or_else(|| "Network Error".to_string())
                };
                record_project_log(
                    &state,
                    RequestLog {
                        id: log_id,
                        project_id: pid,
                        source: "http_client".to_string(),
                        endpoint_id: None,
                        rule_id: None,
                        rule_name: Some(rule_name),
                        method: method_str,
                        path: parsed_path,
                        full_url: url.clone(),
                        request_headers: req_headers_map,
                        request_query: HashMap::new(),
                        request_body: req_body_str,
                        response_status: status,
                        response_headers: resp_headers.clone(),
                        response_body: logged_body,
                        delay_ms: 0,
                        duration_ms,
                        matched: ok,
                        created_at,
                    },
                );
            }
        }
    }

    Ok(Json(json!({
        "ok": ok,
        "status": status,
        "statusText": status_text,
        "headers": resp_headers,
        "body": resp_body,
        "durationMs": duration_ms,
        "sizeBytes": size_bytes,
        "error": error_msg,
    })))
}

async fn list_environments(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> ApiResult<Json<Vec<Environment>>> {
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;
    let mut stmt = conn
        .prepare("SELECT * FROM environments WHERE project_id = ? ORDER BY created_at ASC")?;
    let rows = stmt
        .query_map(params![project_id], map_environment)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EnvReq {
    name: Option<String>,
    variables: Option<Vec<KeyValueItem>>,
    is_active: Option<bool>,
}

async fn create_environment(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<EnvReq>,
) -> ApiResult<(StatusCode, Json<Environment>)> {
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;
    let id = Uuid::new_v4().to_string();
    let name = body
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Default Environment".to_string());
    let vars_json = serde_json::to_string(&body.variables.unwrap_or_default())
        .unwrap_or_else(|_| "[]".to_string());
    let is_active: i64 = if body.is_active == Some(true) { 1 } else { 0 };
    let now = Utc::now().to_rfc3339();

    let tx = conn.unchecked_transaction()?;
    if is_active == 1 {
        tx.execute(
            "UPDATE environments SET is_active = 0 WHERE project_id = ?",
            params![project_id],
        )?;
    }
    tx.execute(
        "INSERT INTO environments (id, project_id, name, variables, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        params![id, project_id, name, vars_json, is_active, now],
    )?;
    tx.commit()?;

    let created = conn.query_row(
        "SELECT * FROM environments WHERE id = ?",
        params![id],
        map_environment,
    )?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn update_environment(
    State(state): State<AppState>,
    Path(env_id): Path<String>,
    Json(body): Json<EnvReq>,
) -> ApiResult<Json<Environment>> {
    let conn = lock_db(&state.db)?;
    let existing = conn
        .query_row(
            "SELECT e.* FROM environments e JOIN projects p ON p.id = e.project_id WHERE e.id = ? AND p.owner_id = ?",
            params![env_id, LOCAL_USER_ID],
            map_environment,
        )
        .optional()?
        .ok_or_else(|| AppError::not_found("Environment not found"))?;

    let name = body
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.name);
    let variables = body.variables.unwrap_or(existing.variables);
    let is_active: i64 = if body.is_active.unwrap_or(existing.is_active) {
        1
    } else {
        0
    };

    let tx = conn.unchecked_transaction()?;
    if is_active == 1 {
        tx.execute(
            "UPDATE environments SET is_active = 0 WHERE project_id = ? AND id != ?",
            params![existing.project_id, env_id],
        )?;
    }
    tx.execute(
        "UPDATE environments SET name = ?, variables = ?, is_active = ? WHERE id = ?",
        params![
            name,
            serde_json::to_string(&variables).unwrap_or_else(|_| "[]".to_string()),
            is_active,
            env_id
        ],
    )?;
    tx.commit()?;

    let updated = conn.query_row(
        "SELECT * FROM environments WHERE id = ?",
        params![env_id],
        map_environment,
    )?;
    Ok(Json(updated))
}

async fn delete_environment(
    State(state): State<AppState>,
    Path(env_id): Path<String>,
) -> ApiResult<Json<Value>> {
    let conn = lock_db(&state.db)?;
    let changes = conn.execute(
        "DELETE FROM environments WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)",
        params![env_id, LOCAL_USER_ID],
    )?;
    if changes == 0 {
        return Err(AppError::not_found("Environment not found"));
    }
    Ok(Json(json!({ "deleted": true })))
}

async fn list_http_requests(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> ApiResult<Json<Vec<SavedHttpRequest>>> {
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;
    let mut stmt = conn.prepare(
        "SELECT * FROM http_requests WHERE project_id = ? ORDER BY position ASC, created_at ASC",
    )?;
    let rows = stmt
        .query_map(params![project_id], map_http_request)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpReqDto {
    folder: Option<String>,
    name: Option<String>,
    method: Option<String>,
    url: Option<String>,
    params: Option<Vec<KeyValueItem>>,
    headers: Option<Vec<KeyValueItem>>,
    auth: Option<HttpAuthConfig>,
    body_type: Option<String>,
    body: Option<String>,
    pre_request_script: Option<String>,
    test_script: Option<String>,
}

async fn create_http_request(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<HttpReqDto>,
) -> ApiResult<(StatusCode, Json<SavedHttpRequest>)> {
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;
    let id = Uuid::new_v4().to_string();
    let folder = body.folder.unwrap_or_default().trim().to_string();
    let name = body
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "New Request".to_string());
    let method = body
        .method
        .unwrap_or_else(|| "GET".to_string())
        .to_uppercase();
    let url = body.url.unwrap_or_default();
    let params_json =
        serde_json::to_string(&body.params.unwrap_or_default()).unwrap_or_else(|_| "[]".to_string());
    let headers_json = serde_json::to_string(&body.headers.unwrap_or_default())
        .unwrap_or_else(|_| "[]".to_string());
    let auth_json = serde_json::to_string(&body.auth.unwrap_or_default())
        .unwrap_or_else(|_| "{}".to_string());
    let body_type = body.body_type.unwrap_or_else(|| "none".to_string());
    let req_body = body.body.unwrap_or_default();
    let pre_script = body.pre_request_script.unwrap_or_default();
    let test_script = body.test_script.unwrap_or_default();
    let now = Utc::now().to_rfc3339();

    let tx = conn.unchecked_transaction()?;
    let max_pos: i64 = tx.query_row(
        "SELECT COALESCE(MAX(position), -1) FROM http_requests WHERE project_id = ?",
        params![project_id],
        |r| r.get(0),
    )?;
    let position = max_pos + 1;

    tx.execute(
        "INSERT INTO http_requests (id, project_id, folder, position, name, method, url, params, headers, auth, body_type, body, pre_request_script, test_script, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            id, project_id, folder, position, name, method, url, params_json, headers_json, auth_json,
            body_type, req_body, pre_script, test_script, now, now
        ],
    )?;
    if !folder.is_empty() {
        tx.execute(
            "INSERT OR IGNORE INTO http_folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
            params![Uuid::new_v4().to_string(), project_id, folder, now],
        )?;
    }
    tx.commit()?;

    let created = conn.query_row(
        "SELECT * FROM http_requests WHERE id = ?",
        params![id],
        map_http_request,
    )?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn update_http_request(
    State(state): State<AppState>,
    Path(request_id): Path<String>,
    Json(body): Json<HttpReqDto>,
) -> ApiResult<Json<SavedHttpRequest>> {
    let conn = lock_db(&state.db)?;
    let existing = conn
        .query_row(
            "SELECT r.* FROM http_requests r JOIN projects p ON p.id = r.project_id WHERE r.id = ? AND p.owner_id = ?",
            params![request_id, LOCAL_USER_ID],
            map_http_request,
        )
        .optional()?
        .ok_or_else(|| AppError::not_found("HTTP request not found"))?;

    let folder = body
        .folder
        .map(|s| s.trim().to_string())
        .unwrap_or(existing.folder);
    let name = body
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.name);
    let method = body
        .method
        .map(|s| s.to_uppercase())
        .unwrap_or(existing.method);
    let url = body.url.unwrap_or(existing.url);
    let params_val = body.params.unwrap_or(existing.params);
    let headers_val = body.headers.unwrap_or(existing.headers);
    let auth_val = body.auth.unwrap_or(existing.auth);
    let body_type = body.body_type.unwrap_or(existing.body_type);
    let req_body = body.body.unwrap_or(existing.body);
    let pre_script = body.pre_request_script.unwrap_or(existing.pre_request_script);
    let test_script = body.test_script.unwrap_or(existing.test_script);
    let now = Utc::now().to_rfc3339();

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE http_requests SET folder = ?, name = ?, method = ?, url = ?, params = ?, headers = ?, auth = ?, body_type = ?, body = ?, pre_request_script = ?, test_script = ?, updated_at = ? WHERE id = ?",
        params![
            folder,
            name,
            method,
            url,
            serde_json::to_string(&params_val).unwrap_or_else(|_| "[]".to_string()),
            serde_json::to_string(&headers_val).unwrap_or_else(|_| "[]".to_string()),
            serde_json::to_string(&auth_val).unwrap_or_else(|_| "{}".to_string()),
            body_type,
            req_body,
            pre_script,
            test_script,
            now,
            request_id
        ],
    )?;
    if !folder.is_empty() {
        tx.execute(
            "INSERT OR IGNORE INTO http_folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
            params![Uuid::new_v4().to_string(), existing.project_id, folder, now],
        )?;
    }
    tx.commit()?;

    let updated = conn.query_row(
        "SELECT * FROM http_requests WHERE id = ?",
        params![request_id],
        map_http_request,
    )?;
    Ok(Json(updated))
}

async fn delete_http_request(
    State(state): State<AppState>,
    Path(request_id): Path<String>,
) -> ApiResult<Json<Value>> {
    let conn = lock_db(&state.db)?;
    let changes = conn.execute(
        "DELETE FROM http_requests WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)",
        params![request_id, LOCAL_USER_ID],
    )?;
    if changes == 0 {
        return Err(AppError::not_found("HTTP request not found"));
    }
    Ok(Json(json!({ "deleted": true })))
}

fn map_http_example(row: &rusqlite::Row<'_>) -> rusqlite::Result<Value> {
    let req_headers_str: String = row.get("request_headers")?;
    let resp_headers_str: String = row.get("response_headers")?;
    Ok(json!({
        "id": row.get::<_, String>("id")?,
        "httpRequestId": row.get::<_, String>("http_request_id")?,
        "projectId": row.get::<_, String>("project_id")?,
        "name": row.get::<_, String>("name")?,
        "method": row.get::<_, String>("method")?,
        "url": row.get::<_, String>("url")?,
        "requestHeaders": serde_json::from_str::<Value>(&req_headers_str).unwrap_or_else(|_| json!({})),
        "requestBody": row.get::<_, String>("request_body")?,
        "statusCode": row.get::<_, i64>("status_code")?,
        "statusText": row.get::<_, String>("status_text")?,
        "responseHeaders": serde_json::from_str::<Value>(&resp_headers_str).unwrap_or_else(|_| json!({})),
        "responseBody": row.get::<_, String>("response_body")?,
        "createdAt": row.get::<_, String>("created_at")?,
    }))
}

async fn list_http_examples(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> ApiResult<Json<Vec<Value>>> {
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;
    let mut stmt = conn.prepare(
        "SELECT * FROM http_examples WHERE project_id = ? ORDER BY created_at ASC",
    )?;
    let rows = stmt
        .query_map(params![project_id], map_http_example)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(rows))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateHttpExampleReq {
    name: Option<String>,
    method: Option<String>,
    url: Option<String>,
    request_headers: Option<Value>,
    request_body: Option<String>,
    status_code: Option<i64>,
    status_text: Option<String>,
    response_headers: Option<Value>,
    response_body: Option<String>,
}

async fn create_http_example(
    State(state): State<AppState>,
    Path(request_id): Path<String>,
    Json(body): Json<CreateHttpExampleReq>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let conn = lock_db(&state.db)?;
    let (project_id, req_method, req_url): (String, String, String) = conn
        .query_row(
            "SELECT r.project_id, r.method, r.url FROM http_requests r JOIN projects p ON p.id = r.project_id WHERE r.id = ? AND p.owner_id = ?",
            params![request_id, LOCAL_USER_ID],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::not_found("HTTP request not found"))?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let name = body
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Example")
        .to_string();
    let method = body.method.unwrap_or(req_method);
    let url = body.url.unwrap_or(req_url);
    let req_headers = serde_json::to_string(&body.request_headers.unwrap_or_else(|| json!({})))
        .unwrap_or_else(|_| "{}".to_string());
    let req_body = body.request_body.unwrap_or_default();
    let status_code = body.status_code.unwrap_or(200);
    let status_text = body.status_text.unwrap_or_else(|| "OK".to_string());
    let resp_headers = serde_json::to_string(&body.response_headers.unwrap_or_else(|| json!({})))
        .unwrap_or_else(|_| "{}".to_string());
    let resp_body = body.response_body.unwrap_or_default();

    conn.execute(
        "INSERT INTO http_examples (id, http_request_id, project_id, name, method, url, request_headers, request_body, status_code, status_text, response_headers, response_body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            id,
            request_id,
            project_id,
            name,
            method,
            url,
            req_headers,
            req_body,
            status_code,
            status_text,
            resp_headers,
            resp_body,
            now
        ],
    )?;

    let created = conn.query_row(
        "SELECT * FROM http_examples WHERE id = ?",
        params![id],
        map_http_example,
    )?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
struct UpdateHttpExampleReq {
    name: Option<String>,
}

async fn update_http_example(
    State(state): State<AppState>,
    Path(example_id): Path<String>,
    Json(body): Json<UpdateHttpExampleReq>,
) -> ApiResult<Json<Value>> {
    let name = body.name.unwrap_or_default().trim().to_string();
    if name.is_empty() {
        return Err(AppError::bad_request("name is required"));
    }
    let conn = lock_db(&state.db)?;
    let changes = conn.execute(
        "UPDATE http_examples SET name = ? WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)",
        params![name, example_id, LOCAL_USER_ID],
    )?;
    if changes == 0 {
        return Err(AppError::not_found("Example not found"));
    }
    let updated = conn.query_row(
        "SELECT * FROM http_examples WHERE id = ?",
        params![example_id],
        map_http_example,
    )?;
    Ok(Json(updated))
}

async fn delete_http_example(
    State(state): State<AppState>,
    Path(example_id): Path<String>,
) -> ApiResult<Json<Value>> {
    let conn = lock_db(&state.db)?;
    let changes = conn.execute(
        "DELETE FROM http_examples WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)",
        params![example_id, LOCAL_USER_ID],
    )?;
    if changes == 0 {
        return Err(AppError::not_found("Example not found"));
    }
    Ok(Json(json!({ "deleted": true })))
}

fn home_dir() -> std::path::PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from("."))
}

async fn get_default_export_dir() -> Json<Value> {
    let home = home_dir();
    let downloads = home.join("Downloads");
    let dir = if downloads.exists() { downloads } else { home };
    Json(json!({ "dir": dir.to_string_lossy().to_string() }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PickExportPathReq {
    default_name: Option<String>,
}

async fn pick_export_path(Json(body): Json<PickExportPathReq>) -> Json<Value> {
    let raw_name = body
        .default_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("collection.postman_collection.json")
        .replace('"', "")
        .replace('\\', "");

    let picked = tokio::task::spawn_blocking(move || -> Option<String> {
        #[cfg(target_os = "macos")]
        {
            let script = format!(
                "POSIX path of (choose file name with prompt \"Save JSON Export\" default name \"{}\")",
                raw_name
            );
            let out = std::process::Command::new("osascript")
                .args(["-e", &script])
                .output()
                .ok()?;
            if !out.status.success() {
                return None;
            }
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return if s.is_empty() { None } else { Some(s) };
        }
        #[cfg(target_os = "windows")]
        {
            let ps = format!(
                "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.SaveFileDialog; $d.Filter = 'JSON files (*.json)|*.json|All files (*.*)|*.*'; $d.FileName = '{}'; if ($d.ShowDialog() -eq 'OK') {{ Write-Output $d.FileName }}",
                raw_name.replace('\'', "''")
            );
            let out = std::process::Command::new("powershell")
                .args(["-NoProfile", "-Command", &ps])
                .output()
                .ok()?;
            if !out.status.success() {
                return None;
            }
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return if s.is_empty() { None } else { Some(s) };
        }
        #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
        {
            let out = std::process::Command::new("zenity")
                .args([
                    "--file-selection",
                    "--save",
                    "--confirm-overwrite",
                    &format!("--filename={raw_name}"),
                ])
                .output()
                .ok()?;
            if !out.status.success() {
                return None;
            }
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if s.is_empty() { None } else { Some(s) }
        }
    })
    .await
    .ok()
    .flatten();

    Json(json!({
        "filePath": picked,
        "cancelled": picked.is_none(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveExportFileReq {
    file_path: Option<String>,
    content: Option<String>,
}

async fn save_export_file(Json(body): Json<SaveExportFileReq>) -> ApiResult<Json<Value>> {
    let raw_path = body.file_path.unwrap_or_default().trim().to_string();
    if raw_path.is_empty() {
        return Err(AppError::bad_request("filePath is required"));
    }
    let content = body.content.unwrap_or_default();
    let expanded = if let Some(rest) = raw_path.strip_prefix("~/") {
        home_dir().join(rest)
    } else {
        std::path::PathBuf::from(&raw_path)
    };
    if let Some(parent) = expanded.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| AppError::internal(format!("Failed to create directory: {e}")))?;
    }
    std::fs::write(&expanded, content.as_bytes())
        .map_err(|e| AppError::internal(format!("Failed to write file: {e}")))?;
    let resolved = std::fs::canonicalize(&expanded).unwrap_or(expanded);
    Ok(Json(json!({
        "saved": true,
        "path": resolved.to_string_lossy().to_string(),
    })))
}

async fn reorder_http_requests(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<ReorderReq>,
) -> ApiResult<Json<Value>> {
    let items = body
        .items
        .ok_or_else(|| AppError::bad_request("items array is required"))?;
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let tx = conn.unchecked_transaction()?;
    {
        let mut stmt = tx.prepare(
            "UPDATE http_requests SET folder = ?, position = ? WHERE id = ? AND project_id = ?",
        )?;
        for item in items {
            let folder = item.folder.unwrap_or_default().trim().to_string();
            let pos = item.position.round() as i64;
            stmt.execute(params![folder, pos, item.id, project_id])?;
        }
    }
    tx.commit()?;
    Ok(Json(json!({ "reordered": true })))
}

async fn list_http_folders(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> ApiResult<Json<Vec<String>>> {
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;
    let mut stmt =
        conn.prepare("SELECT name FROM http_folders WHERE project_id = ? ORDER BY name ASC")?;
    let names = stmt
        .query_map(params![project_id], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(names))
}

async fn create_http_folder(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<CreateFolderReq>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let name = body.name.unwrap_or_default().trim().to_string();
    if name.is_empty() {
        return Err(AppError::bad_request("Folder name is required"));
    }
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM http_folders WHERE project_id = ? AND name = ?)",
        params![project_id, name],
        |r| r.get(0),
    )?;
    if exists {
        return Err(AppError::conflict(format!(
            "Folder \"{}\" already exists",
            name
        )));
    }
    conn.execute(
        "INSERT INTO http_folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
        params![
            Uuid::new_v4().to_string(),
            project_id,
            name,
            Utc::now().to_rfc3339()
        ],
    )?;
    Ok((StatusCode::CREATED, Json(json!({ "name": name }))))
}

async fn rename_http_folder(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<RenameFolderReq>,
) -> ApiResult<Json<Value>> {
    let old_name = body
        .old_name
        .unwrap_or_default()
        .trim()
        .trim_matches('/')
        .to_string();
    let new_name = body
        .new_name
        .unwrap_or_default()
        .trim()
        .trim_matches('/')
        .to_string();
    if old_name.is_empty() || new_name.is_empty() {
        return Err(AppError::bad_request(
            "Both oldName and newName are required",
        ));
    }
    if old_name == new_name {
        return Ok(Json(
            json!({ "renamed": true, "oldName": old_name, "newName": new_name }),
        ));
    }
    let old_prefix = format!("{old_name}/");
    let old_len = old_name.chars().count() as i64;
    let prefix_len = old_prefix.chars().count() as i64;
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE OR IGNORE http_folders SET name = ? || substr(name, ?) WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)",
        params![new_name, old_len + 1, project_id, old_name, prefix_len, old_prefix],
    )?;
    if !new_name.starts_with(&old_prefix) {
        tx.execute(
            "DELETE FROM http_folders WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)",
            params![project_id, old_name, prefix_len, old_prefix],
        )?;
    }
    tx.execute(
        "UPDATE http_requests SET folder = ? || substr(folder, ?) WHERE project_id = ? AND (folder = ? OR substr(folder, 1, ?) = ?)",
        params![new_name, old_len + 1, project_id, old_name, prefix_len, old_prefix],
    )?;
    tx.commit()?;
    Ok(Json(
        json!({ "renamed": true, "oldName": old_name, "newName": new_name }),
    ))
}

async fn delete_http_folder(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(body): Json<DeleteFolderReq>,
) -> ApiResult<Json<Value>> {
    let folder_name = body
        .folder_name
        .unwrap_or_default()
        .trim()
        .trim_matches('/')
        .to_string();
    if folder_name.is_empty() {
        return Err(AppError::bad_request("folderName is required"));
    }
    let prefix = format!("{folder_name}/");
    let prefix_len = prefix.chars().count() as i64;
    let conn = lock_db(&state.db)?;
    require_owned_project(&conn, &project_id)?;

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "DELETE FROM http_folders WHERE project_id = ? AND (name = ? OR substr(name, 1, ?) = ?)",
        params![project_id, folder_name, prefix_len, prefix],
    )?;
    let deleted_requests = tx.execute(
        "DELETE FROM http_requests WHERE project_id = ? AND (folder = ? OR substr(folder, 1, ?) = ?)",
        params![project_id, folder_name, prefix_len, prefix],
    )?;
    tx.commit()?;
    Ok(Json(
        json!({ "deleted": true, "deletedRequests": deleted_requests }),
    ))
}

// ---------------------------------------------------------------------------
// Mock Engine & Pass-through
// ---------------------------------------------------------------------------
async fn handle_mock_root(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    handle_mock_request(state, slug, "/", method, uri, headers, body).await
}

async fn handle_mock_wildcard(
    State(state): State<AppState>,
    Path((slug, rest)): Path<(String, String)>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let raw_path = format!("/{}", rest);
    handle_mock_request(state, slug, &raw_path, method, uri, headers, body).await
}

struct MockResolution {
    matched: bool,
    rule_id: Option<String>,
    rule_name: Option<String>,
    status_code: i64,
    response_headers: HashMap<String, String>,
    response_body_text: String,
    response_body_bytes: Option<Vec<u8>>,
    simulated_delay_ms: i64,
    passthrough_target_url: Option<String>,
}

fn is_http_url(url: &str) -> bool {
    let lower = url.to_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

struct PassthroughRequest<'a> {
    client: &'a reqwest::Client,
    base_target: &'a str,
    mock_path: &'a str,
    search: &'a str,
    method: &'a Method,
    request_headers: &'a HashMap<String, String>,
    raw_body: &'a [u8],
    label_prefix: &'a str,
}

async fn forward_passthrough_request(params: PassthroughRequest<'_>) -> MockResolution {
    let target_url = format!("{}{}{}", params.base_target, params.mock_path, params.search);
    let req_method = reqwest::Method::from_bytes(params.method.as_str().as_bytes())
        .unwrap_or(reqwest::Method::GET);
    let mut builder = params.client.request(req_method, &target_url);

    for (k, v) in params.request_headers {
        let lower = k.to_lowercase();
        if matches!(
            lower.as_str(),
            "host"
                | "connection"
                | "keep-alive"
                | "proxy-authenticate"
                | "proxy-authorization"
                | "te"
                | "trailers"
                | "content-length"
                | "transfer-encoding"
                | "upgrade"
                | "expect"
                | "accept-encoding"
        ) {
            continue;
        }
        builder = builder.header(k.as_str(), v.as_str());
    }

    if *params.method != Method::GET && *params.method != Method::HEAD && !params.raw_body.is_empty() {
        builder = builder.body(params.raw_body.to_vec());
    }

    let failed = |message: String| MockResolution {
        matched: false,
        rule_id: None,
        rule_name: Some(format!("{} Failed -> {}", params.label_prefix, target_url)),
        status_code: 502,
        response_headers: HashMap::from([(
            "Content-Type".to_string(),
            "application/json".to_string(),
        )]),
        response_body_text: serde_json::to_string_pretty(&json!({
            "error": "PASSTHROUGH_FAILED",
            "message": message,
            "targetUrl": target_url,
        }))
        .unwrap_or_default(),
        response_body_bytes: None,
        simulated_delay_ms: 0,
        passthrough_target_url: Some(target_url.clone()),
    };

    match builder.send().await {
        Ok(res) => {
            let status_code = res.status().as_u16() as i64;
            let mut upstream_headers = HashMap::new();
            for (k, v) in res.headers().iter() {
                let lower = k.as_str().to_lowercase();
                if matches!(
                    lower.as_str(),
                    "connection"
                        | "keep-alive"
                        | "content-length"
                        | "transfer-encoding"
                        | "content-encoding"
                ) {
                    continue;
                }
                if let Ok(val_str) = v.to_str() {
                    upstream_headers.insert(k.as_str().to_string(), val_str.to_string());
                }
            }

            if status_code == 204 || status_code == 304 {
                return MockResolution {
                    matched: true,
                    rule_id: None,
                    rule_name: Some(format!("{} -> {}", params.label_prefix, target_url)),
                    status_code,
                    response_headers: upstream_headers,
                    response_body_text: String::new(),
                    response_body_bytes: None,
                    simulated_delay_ms: 0,
                    passthrough_target_url: Some(target_url),
                };
            }

            match res.bytes().await {
                Ok(bytes) => MockResolution {
                    matched: true,
                    rule_id: None,
                    rule_name: Some(format!("{} -> {}", params.label_prefix, target_url)),
                    status_code,
                    response_headers: upstream_headers,
                    response_body_text: String::from_utf8_lossy(&bytes).to_string(),
                    response_body_bytes: Some(bytes.to_vec()),
                    simulated_delay_ms: 0,
                    passthrough_target_url: Some(target_url),
                },
                Err(err) => failed(err.to_string()),
            }
        }
        Err(err) => failed(err.to_string()),
    }
}

async fn resolve_endpoint_rules(
    state: &AppState,
    ep: &Endpoint,
    request_headers: &HashMap<String, String>,
    request_query: &HashMap<String, String>,
    raw_body_str: &str,
) -> MockResolution {
    let rules = {
        let Ok(conn) = lock_db(&state.db) else {
            return MockResolution {
                matched: false,
                rule_id: None,
                rule_name: None,
                status_code: 500,
                response_headers: HashMap::from([(
                    "Content-Type".to_string(),
                    "application/json".to_string(),
                )]),
                response_body_text: r#"{"error":"INTERNAL_ERROR"}"#.to_string(),
                response_body_bytes: None,
                simulated_delay_ms: 0,
                passthrough_target_url: None,
            };
        };
        let Ok(mut stmt) = conn.prepare(
            "SELECT * FROM response_rules WHERE endpoint_id = ? ORDER BY is_default ASC, priority ASC",
        ) else {
            return MockResolution {
                matched: false,
                rule_id: None,
                rule_name: None,
                status_code: 500,
                response_headers: HashMap::from([(
                    "Content-Type".to_string(),
                    "application/json".to_string(),
                )]),
                response_body_text: r#"{"error":"INTERNAL_ERROR"}"#.to_string(),
                response_body_bytes: None,
                simulated_delay_ms: 0,
                passthrough_target_url: None,
            };
        };
        stmt.query_map(params![ep.id], map_rule)
            .map(|iter| iter.filter_map(Result::ok).collect::<Vec<_>>())
            .unwrap_or_default()
    };

    let ctx = IncomingRequestContext {
        headers: request_headers,
        query: request_query,
        raw_body: raw_body_str,
    };
    if let Some(rule) = select_matching_rule(&rules, &ctx) {
        let delay_ms = if rule.delay_enabled && rule.delay_ms > 0 {
            tokio::time::sleep(Duration::from_millis(rule.delay_ms as u64)).await;
            rule.delay_ms
        } else {
            0
        };
        MockResolution {
            matched: true,
            rule_id: Some(rule.id.clone()),
            rule_name: Some(rule.name.clone()),
            status_code: rule.status_code,
            response_headers: rule.response_headers.clone(),
            response_body_text: rule.response_body.clone(),
            response_body_bytes: None,
            simulated_delay_ms: delay_ms,
            passthrough_target_url: None,
        }
    } else {
        MockResolution {
            matched: false,
            rule_id: None,
            rule_name: None,
            status_code: 404,
            response_headers: HashMap::from([(
                "Content-Type".to_string(),
                "application/json".to_string(),
            )]),
            response_body_text: serde_json::to_string_pretty(&json!({
                "error": "NO_MATCHING_RULE",
                "message": format!("Endpoint {} {} matched, but none of its response rules matched the request.", ep.method, ep.path),
            }))
            .unwrap_or_default(),
            response_body_bytes: None,
            simulated_delay_ms: 0,
            passthrough_target_url: None,
        }
    }
}

async fn handle_mock_request(
    state: AppState,
    slug: String,
    raw_mock_path: &str,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let start = Instant::now();
    let mock_path = normalize_path(raw_mock_path);
    let method_str = method.as_str().to_uppercase();

    let (project, endpoints) = {
        let Ok(conn) = lock_db(&state.db) else {
            return AppError::internal("Database lock poisoned").into_response();
        };
        let proj = conn
            .query_row("SELECT * FROM projects WHERE slug = ?", params![slug], map_project)
            .optional()
            .ok()
            .flatten();
        let Some(proj) = proj else {
            return AppError::not_found(format!("Mock project \"{}\" not found", slug))
                .into_response();
        };
        let eps = conn
            .prepare("SELECT * FROM endpoints WHERE project_id = ?")
            .and_then(|mut stmt| {
                stmt.query_map(params![proj.id], map_endpoint)
                    .map(|iter| iter.filter_map(Result::ok).collect::<Vec<_>>())
            })
            .unwrap_or_default();
        (proj, eps)
    };

    let mut request_headers = HashMap::new();
    for (k, v) in headers.iter() {
        if let Ok(val) = v.to_str() {
            request_headers.insert(k.as_str().to_string(), val.to_string());
        }
    }

    let search = uri.query().map(|q| format!("?{}", q)).unwrap_or_default();
    let mut request_query = HashMap::new();
    if let Some(q) = uri.query() {
        for pair in q.split('&') {
            if pair.is_empty() {
                continue;
            }
            let mut parts = pair.splitn(2, '=');
            request_query.insert(
                parts.next().unwrap_or("").to_string(),
                parts.next().unwrap_or("").to_string(),
            );
        }
    }

    let raw_body_str = if method == Method::GET || method == Method::HEAD {
        String::new()
    } else {
        String::from_utf8_lossy(&body).to_string()
    };

    let matched_endpoint = find_best_matching_endpoint(&endpoints, &method_str, &mock_path).cloned();
    let active_port = state.active_port.load(Ordering::SeqCst);
    let global_settings = read_settings(&state.data_dir, active_port);
    let default_target_base = global_settings
        .default_passthrough_url
        .trim()
        .trim_end_matches('/')
        .to_string();

    let resolution = if let Some(ref ep) = matched_endpoint {
        if ep.passthrough {
            let proj_target = project.passthrough_url.trim().trim_end_matches('/').to_string();
            let base_target = if !proj_target.is_empty() {
                proj_target
            } else {
                default_target_base
            };
            if base_target.is_empty() || !is_http_url(&base_target) {
                MockResolution {
                    matched: false,
                    rule_id: None,
                    rule_name: None,
                    status_code: 502,
                    response_headers: HashMap::from([(
                        "Content-Type".to_string(),
                        "application/json".to_string(),
                    )]),
                    response_body_text: serde_json::to_string_pretty(&json!({
                        "error": "PASSTHROUGH_URL_MISSING",
                        "message": "Pass-through is enabled for this endpoint, but no valid Target URL (http/https) is configured on the project or in Settings."
                    }))
                    .unwrap_or_default(),
                    response_body_bytes: None,
                    simulated_delay_ms: 0,
                    passthrough_target_url: None,
                }
            } else {
                forward_passthrough_request(PassthroughRequest {
                    client: &state.http_client,
                    base_target: &base_target,
                    mock_path: &mock_path,
                    search: &search,
                    method: &method,
                    request_headers: &request_headers,
                    raw_body: &body,
                    label_prefix: "Pass-through",
                })
                .await
            }
        } else {
            resolve_endpoint_rules(&state, ep, &request_headers, &request_query, &raw_body_str)
                .await
        }
    } else if !default_target_base.is_empty() && is_http_url(&default_target_base) {
        forward_passthrough_request(PassthroughRequest {
            client: &state.http_client,
            base_target: &default_target_base,
            mock_path: &mock_path,
            search: &search,
            method: &method,
            request_headers: &request_headers,
            raw_body: &body,
            label_prefix: "Default Pass-through",
        })
        .await
    } else {
        MockResolution {
            matched: false,
            rule_id: None,
            rule_name: None,
            status_code: 404,
            response_headers: HashMap::from([(
                "Content-Type".to_string(),
                "application/json".to_string(),
            )]),
            response_body_text: serde_json::to_string_pretty(&json!({
                "error": "MOCK_NOT_FOUND",
                "message": format!("No enabled mock endpoint matched {} {}", method_str, mock_path),
            }))
            .unwrap_or_default(),
            response_body_bytes: None,
            simulated_delay_ms: 0,
            passthrough_target_url: None,
        }
    };

    let duration_ms = start.elapsed().as_millis() as i64;
    let log_id = Uuid::new_v4().to_string();
    let created_at = Utc::now().to_rfc3339();
    let full_url = format!("{}{}", mock_path, search);

    record_project_log(
        &state,
        RequestLog {
            id: log_id,
            project_id: project.id.clone(),
            source: "mock".to_string(),
            endpoint_id: matched_endpoint.as_ref().map(|e| e.id.clone()),
            rule_id: resolution.rule_id.clone(),
            rule_name: resolution.rule_name.clone(),
            method: method_str,
            path: mock_path,
            full_url,
            request_headers,
            request_query,
            request_body: raw_body_str,
            response_status: resolution.status_code,
            response_headers: resolution.response_headers.clone(),
            response_body: resolution.response_body_text.clone(),
            delay_ms: resolution.simulated_delay_ms,
            duration_ms,
            matched: resolution.matched,
            created_at,
        },
    );

    let http_status =
        StatusCode::from_u16(resolution.status_code as u16).unwrap_or(StatusCode::OK);
    let mut builder = Response::builder().status(http_status);

    for (k, v) in &resolution.response_headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            builder = builder.header(name, val);
        }
    }
    if let Ok(val) = HeaderValue::from_str(&project.slug) {
        builder = builder.header("X-MockShare-Project", val);
    }
    if let Some(ref rule_name) = resolution.rule_name {
        if let Ok(val) = HeaderValue::from_str(rule_name) {
            builder = builder.header("X-MockShare-Rule", val);
        }
    }
    if let Some(ref pt_url) = resolution.passthrough_target_url {
        if let Ok(val) = HeaderValue::from_str(pt_url) {
            builder = builder.header("X-MockShare-Passthrough", val);
        }
    }

    if resolution.status_code == 204 || resolution.status_code == 304 {
        return builder
            .body(axum::body::Body::empty())
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    let payload = resolution
        .response_body_bytes
        .unwrap_or_else(|| resolution.response_body_text.into_bytes());
    builder
        .body(axum::body::Body::from(payload))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

// ---------------------------------------------------------------------------
// Embedded Static Frontend (client/dist)
// ---------------------------------------------------------------------------
async fn serve_static(uri: Uri) -> Response {
    let raw = uri.path().trim_start_matches('/');
    let file = if raw.is_empty() {
        CLIENT_DIST.get_file("index.html")
    } else {
        CLIENT_DIST
            .get_file(raw)
            .or_else(|| CLIENT_DIST.get_file("index.html"))
    };

    let Some(file) = file else {
        return (StatusCode::NOT_FOUND, "Frontend assets not found").into_response();
    };

    let mime = mime_guess::from_path(file.path()).first_or_octet_stream();
    Response::builder()
        .status(StatusCode::OK)
        .header("Content-Type", mime.as_ref())
        .body(axum::body::Body::from(file.contents()))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_and_init_db;
    use axum::body::to_bytes;
    use axum::http::Request;
    use tower::ServiceExt;

    fn test_app() -> (Router, PathBuf) {
        let dir = std::env::temp_dir().join(format!("mockshare-test-{}", Uuid::new_v4()));
        let conn = open_and_init_db(&dir).expect("init test db");
        let (log_tx, _) = broadcast::channel(16);
        let (port_tx, _) = mpsc::unbounded_channel();
        let state = AppState {
            db: Arc::new(Mutex::new(conn)),
            data_dir: dir.clone(),
            active_port: Arc::new(AtomicU16::new(4785)),
            log_tx,
            http_client: build_http_client(),
            port_change_tx: port_tx,
            memory_logs: Arc::new(Mutex::new(HashMap::new())),
        };
        (build_router(state), dir)
    }

    #[tokio::test]
    async fn demo_project_and_rule_matching_work() {
        let (app, dir) = test_app();

        // 1. Listing projects seeds demo-shop
        let res = app
            .clone()
            .oneshot(Request::get("/api/projects").body(axum::body::Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = to_bytes(res.into_body(), usize::MAX).await.unwrap();
        let projects: Vec<Project> = serde_json::from_slice(&body).unwrap();
        assert_eq!(projects.len(), 1);
        let slug = &projects[0].slug;

        // 2. Hit VIP rule via X-Tier: vip header
        let vip_res = app
            .clone()
            .oneshot(
                Request::post(format!("/m/{}/orders", slug))
                    .header("X-Tier", "vip")
                    .body(axum::body::Body::from(r#"{"item":"BOOK"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(vip_res.status(), StatusCode::CREATED);

        // 3. Hit Sold Out rule via JSON body
        let oos_res = app
            .clone()
            .oneshot(
                Request::post(format!("/m/{}/orders", slug))
                    .body(axum::body::Body::from(r#"{"item":"SOLD_OUT"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(oos_res.status(), StatusCode::CONFLICT);

        // 4. Reject invalid port in settings
        let bad_port = app
            .oneshot(
                Request::put("/api/settings")
                    .header("Content-Type", "application/json")
                    .body(axum::body::Body::from(r#"{"port":80}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad_port.status(), StatusCode::BAD_REQUEST);

        let _ = std::fs::remove_dir_all(dir);
    }
}
