use crate::models::{
    BodyCondition, Endpoint, Environment, HeaderCondition, HttpAuthConfig, KeyValueItem, Project,
    QueryCondition, RequestLog, ResponseRule, SavedHttpRequest,
};
use chrono::Utc;
use rusqlite::{params, Connection, Row};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use uuid::Uuid;

pub fn open_and_init_db(data_dir: &Path) -> rusqlite::Result<Connection> {
    let _ = fs::create_dir_all(data_dir);
    let db_path = data_dir.join("mockshare.db");
    let conn = Connection::open(db_path)?;

    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS projects (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT '',
            name TEXT NOT NULL,
            slug TEXT NOT NULL UNIQUE,
            description TEXT NOT NULL DEFAULT '',
            passthrough_url TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS folders (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            name TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE(project_id, name),
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS endpoints (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            folder TEXT NOT NULL DEFAULT '',
            position INTEGER NOT NULL DEFAULT 0,
            method TEXT NOT NULL,
            path TEXT NOT NULL,
            name TEXT NOT NULL DEFAULT '',
            enabled INTEGER NOT NULL DEFAULT 1,
            passthrough INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS response_rules (
            id TEXT PRIMARY KEY,
            endpoint_id TEXT NOT NULL,
            name TEXT NOT NULL,
            priority INTEGER NOT NULL DEFAULT 0,
            is_default INTEGER NOT NULL DEFAULT 0,
            match_mode TEXT NOT NULL DEFAULT 'all',
            match_headers TEXT NOT NULL DEFAULT '[]',
            match_query TEXT NOT NULL DEFAULT '[]',
            match_body TEXT NOT NULL DEFAULT '[]',
            status_code INTEGER NOT NULL DEFAULT 200,
            response_headers TEXT NOT NULL DEFAULT '{}',
            response_body TEXT NOT NULL DEFAULT '',
            delay_enabled INTEGER NOT NULL DEFAULT 0,
            delay_ms INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (endpoint_id) REFERENCES endpoints(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS request_logs (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT 'mock',
            endpoint_id TEXT,
            rule_id TEXT,
            rule_name TEXT,
            method TEXT NOT NULL,
            path TEXT NOT NULL,
            full_url TEXT NOT NULL,
            request_headers TEXT NOT NULL DEFAULT '{}',
            request_query TEXT NOT NULL DEFAULT '{}',
            request_body TEXT NOT NULL DEFAULT '',
            response_status INTEGER NOT NULL,
            response_headers TEXT NOT NULL DEFAULT '{}',
            response_body TEXT NOT NULL DEFAULT '',
            delay_ms INTEGER NOT NULL DEFAULT 0,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            matched INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_endpoints_project ON endpoints(project_id);
        CREATE INDEX IF NOT EXISTS idx_rules_endpoint ON response_rules(endpoint_id, priority);
        CREATE INDEX IF NOT EXISTS idx_logs_project_created ON request_logs(project_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS environments (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            name TEXT NOT NULL,
            variables TEXT NOT NULL DEFAULT '[]',
            is_active INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS http_folders (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            name TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE(project_id, name),
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS http_requests (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL,
            folder TEXT NOT NULL DEFAULT '',
            position INTEGER NOT NULL DEFAULT 0,
            name TEXT NOT NULL,
            method TEXT NOT NULL DEFAULT 'GET',
            url TEXT NOT NULL DEFAULT '',
            params TEXT NOT NULL DEFAULT '[]',
            headers TEXT NOT NULL DEFAULT '[]',
            auth TEXT NOT NULL DEFAULT '{}',
            body_type TEXT NOT NULL DEFAULT 'none',
            body TEXT NOT NULL DEFAULT '',
            pre_request_script TEXT NOT NULL DEFAULT '',
            test_script TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS http_examples (
            id TEXT PRIMARY KEY,
            http_request_id TEXT NOT NULL,
            project_id TEXT NOT NULL,
            name TEXT NOT NULL,
            method TEXT NOT NULL DEFAULT 'GET',
            url TEXT NOT NULL DEFAULT '',
            request_headers TEXT NOT NULL DEFAULT '{}',
            request_body TEXT NOT NULL DEFAULT '',
            status_code INTEGER NOT NULL DEFAULT 200,
            status_text TEXT NOT NULL DEFAULT 'OK',
            response_headers TEXT NOT NULL DEFAULT '{}',
            response_body TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            FOREIGN KEY (http_request_id) REFERENCES http_requests(id) ON DELETE CASCADE,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_envs_project ON environments(project_id);
        CREATE INDEX IF NOT EXISTS idx_http_reqs_project ON http_requests(project_id, created_at ASC);
        CREATE INDEX IF NOT EXISTS idx_http_examples_req ON http_examples(http_request_id, created_at ASC);
        ",
    )?;

    ensure_column(&conn, "projects", "owner_id", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(&conn, "projects", "passthrough_url", "TEXT NOT NULL DEFAULT ''")?;
    conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id);")?;

    ensure_column(&conn, "endpoints", "folder", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(&conn, "endpoints", "position", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(&conn, "endpoints", "passthrough", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(&conn, "http_requests", "position", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(&conn, "request_logs", "source", "TEXT NOT NULL DEFAULT 'mock'")?;

    Ok(conn)
}

fn ensure_column(conn: &Connection, table: &str, col_name: &str, col_def: &str) -> rusqlite::Result<()> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let cols: Vec<String> = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .filter_map(Result::ok)
        .collect();
    if !cols.iter().any(|c| c == col_name) {
        conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {col_name} {col_def};"))?;
    }
    Ok(())
}

pub fn map_project(row: &Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get("id")?,
        name: row.get("name")?,
        slug: row.get("slug")?,
        description: row.get::<_, Option<String>>("description")?.unwrap_or_default(),
        passthrough_url: row.get::<_, Option<String>>("passthrough_url")?.unwrap_or_default(),
        created_at: row.get("created_at")?,
    })
}

pub fn map_endpoint(row: &Row<'_>) -> rusqlite::Result<Endpoint> {
    Ok(Endpoint {
        id: row.get("id")?,
        project_id: row.get("project_id")?,
        folder: row.get::<_, Option<String>>("folder")?.unwrap_or_default(),
        position: row.get::<_, Option<i64>>("position")?.unwrap_or(0),
        method: row.get("method")?,
        path: row.get("path")?,
        name: row.get::<_, Option<String>>("name")?.unwrap_or_default(),
        enabled: row.get::<_, i64>("enabled")? != 0,
        passthrough: row.get::<_, Option<i64>>("passthrough")?.unwrap_or(0) != 0,
        created_at: row.get("created_at")?,
    })
}

pub fn map_rule(row: &Row<'_>) -> rusqlite::Result<ResponseRule> {
    let match_headers_raw: String = row.get("match_headers")?;
    let match_query_raw: String = row.get("match_query")?;
    let match_body_raw: String = row.get("match_body")?;
    let response_headers_raw: String = row.get("response_headers")?;
    let match_mode_raw: String = row.get("match_mode")?;

    Ok(ResponseRule {
        id: row.get("id")?,
        endpoint_id: row.get("endpoint_id")?,
        name: row.get("name")?,
        priority: row.get("priority")?,
        is_default: row.get::<_, i64>("is_default")? != 0,
        match_mode: if match_mode_raw == "any" {
            "any".to_string()
        } else {
            "all".to_string()
        },
        match_headers: serde_json::from_str::<Vec<HeaderCondition>>(&match_headers_raw).unwrap_or_default(),
        match_query: serde_json::from_str::<Vec<QueryCondition>>(&match_query_raw).unwrap_or_default(),
        match_body: serde_json::from_str::<Vec<BodyCondition>>(&match_body_raw).unwrap_or_default(),
        status_code: row.get("status_code")?,
        response_headers: serde_json::from_str::<HashMap<String, String>>(&response_headers_raw).unwrap_or_default(),
        response_body: row.get::<_, Option<String>>("response_body")?.unwrap_or_default(),
        delay_enabled: row.get::<_, i64>("delay_enabled")? != 0,
        delay_ms: row.get::<_, Option<i64>>("delay_ms")?.unwrap_or(0),
        created_at: row.get("created_at")?,
    })
}

pub fn map_log(row: &Row<'_>) -> rusqlite::Result<RequestLog> {
    let req_h: String = row.get("request_headers")?;
    let req_q: String = row.get("request_query")?;
    let res_h: String = row.get("response_headers")?;

    Ok(RequestLog {
        id: row.get("id")?,
        project_id: row.get("project_id")?,
        source: row.get::<_, Option<String>>("source")?.unwrap_or_else(|| "mock".to_string()),
        endpoint_id: row.get("endpoint_id")?,
        rule_id: row.get("rule_id")?,
        rule_name: row.get("rule_name")?,
        method: row.get("method")?,
        path: row.get("path")?,
        full_url: row.get("full_url")?,
        request_headers: serde_json::from_str::<HashMap<String, String>>(&req_h).unwrap_or_default(),
        request_query: serde_json::from_str::<HashMap<String, String>>(&req_q).unwrap_or_default(),
        request_body: row.get::<_, Option<String>>("request_body")?.unwrap_or_default(),
        response_status: row.get("response_status")?,
        response_headers: serde_json::from_str::<HashMap<String, String>>(&res_h).unwrap_or_default(),
        response_body: row.get::<_, Option<String>>("response_body")?.unwrap_or_default(),
        delay_ms: row.get::<_, Option<i64>>("delay_ms")?.unwrap_or(0),
        duration_ms: row.get::<_, Option<i64>>("duration_ms")?.unwrap_or(0),
        matched: row.get::<_, i64>("matched")? != 0,
        created_at: row.get("created_at")?,
    })
}

pub fn map_environment(row: &Row<'_>) -> rusqlite::Result<Environment> {
    let vars_raw: String = row.get("variables")?;
    Ok(Environment {
        id: row.get("id")?,
        project_id: row.get("project_id")?,
        name: row.get("name")?,
        variables: serde_json::from_str::<Vec<KeyValueItem>>(&vars_raw).unwrap_or_default(),
        is_active: row.get::<_, i64>("is_active")? != 0,
        created_at: row.get("created_at")?,
    })
}

pub fn map_http_request(row: &Row<'_>) -> rusqlite::Result<SavedHttpRequest> {
    let params_raw: String = row.get("params")?;
    let headers_raw: String = row.get("headers")?;
    let auth_raw: String = row.get("auth")?;
    Ok(SavedHttpRequest {
        id: row.get("id")?,
        project_id: row.get("project_id")?,
        folder: row.get::<_, Option<String>>("folder")?.unwrap_or_default(),
        position: row.get::<_, Option<i64>>("position")?.unwrap_or(0),
        name: row.get("name")?,
        method: row.get("method")?,
        url: row.get::<_, Option<String>>("url")?.unwrap_or_default(),
        params: serde_json::from_str::<Vec<KeyValueItem>>(&params_raw).unwrap_or_default(),
        headers: serde_json::from_str::<Vec<KeyValueItem>>(&headers_raw).unwrap_or_default(),
        auth: serde_json::from_str::<HttpAuthConfig>(&auth_raw).unwrap_or_default(),
        body_type: row.get::<_, Option<String>>("body_type")?.unwrap_or_else(|| "none".to_string()),
        body: row.get::<_, Option<String>>("body")?.unwrap_or_default(),
        pre_request_script: row.get::<_, Option<String>>("pre_request_script")?.unwrap_or_default(),
        test_script: row.get::<_, Option<String>>("test_script")?.unwrap_or_default(),
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

pub fn seed_demo_project_for_user(conn: &Connection, owner_id: &str) -> rusqlite::Result<()> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM projects WHERE owner_id = ?",
        params![owner_id],
        |r| r.get(0),
    )?;
    if count > 0 {
        return Ok(());
    }

    let now = Utc::now().to_rfc3339();
    let project_id = Uuid::new_v4().to_string();
    let base_slug = "demo-shop";
    let slug_exists: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM projects WHERE slug = ?)",
            params![base_slug],
            |r| r.get(0),
        )
        .unwrap_or(false);
    let slug = if slug_exists {
        format!("demo-shop-{}", &project_id[..5])
    } else {
        base_slug.to_string()
    };

    conn.execute(
        "INSERT INTO projects (id, owner_id, name, slug, description, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        params![
            project_id,
            owner_id,
            "Demo E-Commerce API",
            slug,
            "Sample multi-response mock API with header, query, and body matching.",
            now
        ],
    )?;

    conn.execute(
        "INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
        params![Uuid::new_v4().to_string(), project_id, "Orders", now],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO folders (id, project_id, name, created_at) VALUES (?, ?, ?, ?)",
        params![Uuid::new_v4().to_string(), project_id, "Users", now],
    )?;

    let orders_ep_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO endpoints (id, project_id, folder, method, path, name, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        params![orders_ep_id, project_id, "Orders", "POST", "/orders", "Create Order", 1, now],
    )?;

    conn.execute(
        "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            Uuid::new_v4().to_string(),
            orders_ep_id,
            "VIP Express Order (Header X-Tier: vip)",
            1,
            0,
            "all",
            r#"[{"key":"X-Tier","operator":"equals","value":"vip"}]"#,
            "[]",
            "[]",
            201,
            r#"{"Content-Type":"application/json","X-Mock-Rule":"vip-order"}"#,
            serde_json::to_string_pretty(&serde_json::json!({
                "status": "created",
                "tier": "vip",
                "priorityShipping": true,
                "orderId": "ORD-VIP-9001"
            })).unwrap_or_default(),
            0,
            0,
            now
        ],
    )?;

    conn.execute(
        "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            Uuid::new_v4().to_string(),
            orders_ep_id,
            r#"Out of Stock (Body item == "SOLD_OUT")"#,
            2,
            0,
            "all",
            "[]",
            "[]",
            r#"[{"path":"item","operator":"equals","value":"SOLD_OUT"}]"#,
            409,
            r#"{"Content-Type":"application/json","X-Mock-Rule":"out-of-stock"}"#,
            serde_json::to_string_pretty(&serde_json::json!({
                "error": "OUT_OF_STOCK",
                "message": "The requested item is currently unavailable."
            })).unwrap_or_default(),
            0,
            0,
            now
        ],
    )?;

    conn.execute(
        "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            Uuid::new_v4().to_string(),
            orders_ep_id,
            "Default Success Response",
            3,
            1,
            "all",
            "[]",
            "[]",
            "[]",
            200,
            r#"{"Content-Type":"application/json","X-Mock-Rule":"default"}"#,
            serde_json::to_string_pretty(&serde_json::json!({
                "status": "created",
                "tier": "standard",
                "orderId": "ORD-1001"
            })).unwrap_or_default(),
            0,
            0,
            now
        ],
    )?;

    let users_ep_id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO endpoints (id, project_id, folder, method, path, name, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        params![users_ep_id, project_id, "Users", "GET", "/users/:id", "Get User Profile", 1, now],
    )?;

    conn.execute(
        "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            Uuid::new_v4().to_string(),
            users_ep_id,
            "Admin View (Query include=secrets)",
            1,
            0,
            "all",
            "[]",
            r#"[{"key":"include","operator":"equals","value":"secrets"}]"#,
            "[]",
            200,
            r#"{"Content-Type":"application/json"}"#,
            serde_json::to_string_pretty(&serde_json::json!({
                "id": "usr_123",
                "name": "Alya Pratama",
                "role": "admin",
                "apiKeyPreview": "sk_live_****8821"
            })).unwrap_or_default(),
            0,
            0,
            now
        ],
    )?;

    conn.execute(
        "INSERT INTO response_rules (id, endpoint_id, name, priority, is_default, match_mode, match_headers, match_query, match_body, status_code, response_headers, response_body, delay_enabled, delay_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            Uuid::new_v4().to_string(),
            users_ep_id,
            "Default User Response",
            2,
            1,
            "all",
            "[]",
            "[]",
            "[]",
            200,
            r#"{"Content-Type":"application/json"}"#,
            serde_json::to_string_pretty(&serde_json::json!({
                "id": "usr_123",
                "name": "Alya Pratama",
                "role": "member"
            })).unwrap_or_default(),
            0,
            0,
            now
        ],
    )?;

    Ok(())
}
