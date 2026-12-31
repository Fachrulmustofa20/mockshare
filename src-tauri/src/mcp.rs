use crate::server::AppState;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use uuid::Uuid;

fn mcp_tools_schema() -> Value {
    json!([
        {
            "name": "list_projects",
            "description": "List all MockShare projects with their id, name, slug, and pass-through URL.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "create_project",
            "description": "Create a new MockShare project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string", "description": "Project name" },
                    "slug": { "type": "string", "description": "Optional URL slug (defaults to slugified name)" },
                    "description": { "type": "string", "description": "Optional project description" },
                    "passthroughUrl": { "type": "string", "description": "Optional upstream pass-through base URL" }
                },
                "required": ["name"]
            }
        },
        {
            "name": "list_endpoints",
            "description": "List mock endpoints in a project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string", "description": "Project ID" }
                },
                "required": ["projectId"]
            }
        },
        {
            "name": "create_endpoint",
            "description": "Create a mock endpoint in a project (and optionally customize its initial default response status/body).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string", "description": "Project ID" },
                    "method": {
                        "type": "string",
                        "enum": ["GET", "POST", "PUT", "PATCH", "DELETE", "ANY"],
                        "description": "HTTP method"
                    },
                    "path": { "type": "string", "description": "Endpoint path, e.g. /users/:id" },
                    "name": { "type": "string", "description": "Optional display name" },
                    "folder": { "type": "string", "description": "Optional folder path, e.g. Auth/Login" },
                    "enabled": { "type": "boolean", "description": "Whether endpoint is enabled (default true)" },
                    "passthrough": { "type": "boolean", "description": "Enable pass-through fallback (default false)" },
                    "statusCode": { "type": "number", "description": "Optional initial default response status code" },
                    "responseBody": { "type": "string", "description": "Optional initial default response body (JSON/text)" }
                },
                "required": ["projectId", "method", "path"]
            }
        },
        {
            "name": "update_endpoint",
            "description": "Update an existing mock endpoint.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "endpointId": { "type": "string", "description": "Endpoint ID" },
                    "method": { "type": "string", "enum": ["GET", "POST", "PUT", "PATCH", "DELETE", "ANY"] },
                    "path": { "type": "string" },
                    "name": { "type": "string" },
                    "folder": { "type": "string" },
                    "enabled": { "type": "boolean" },
                    "passthrough": { "type": "boolean" }
                },
                "required": ["endpointId"]
            }
        },
        {
            "name": "delete_endpoint",
            "description": "Delete a mock endpoint by ID.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "endpointId": { "type": "string", "description": "Endpoint ID" }
                },
                "required": ["endpointId"]
            }
        },
        {
            "name": "list_rules",
            "description": "List conditional response rules for a mock endpoint.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "endpointId": { "type": "string", "description": "Endpoint ID" }
                },
                "required": ["endpointId"]
            }
        },
        {
            "name": "create_rule",
            "description": "Create a conditional response rule for a mock endpoint.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "endpointId": { "type": "string", "description": "Endpoint ID" },
                    "name": { "type": "string", "description": "Rule name" },
                    "statusCode": { "type": "number", "description": "HTTP status code (default 200)" },
                    "responseBody": { "type": "string", "description": "Response body string (JSON or text)" },
                    "responseHeaders": { "type": "object", "description": "Response headers object" },
                    "priority": { "type": "number", "description": "Rule priority (lower = higher priority)" },
                    "isDefault": { "type": "boolean", "description": "Use as default fallback rule" },
                    "matchMode": { "type": "string", "enum": ["all", "any"] },
                    "matchHeaders": { "type": "array", "description": "Header match conditions" },
                    "matchQuery": { "type": "array", "description": "Query param match conditions" },
                    "matchBody": { "type": "array", "description": "Body match conditions" },
                    "delayEnabled": { "type": "boolean" },
                    "delayMs": { "type": "number", "description": "Simulated delay in ms (0-30000)" }
                },
                "required": ["endpointId", "name"]
            }
        },
        {
            "name": "update_rule",
            "description": "Update an existing conditional response rule.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "ruleId": { "type": "string", "description": "Rule ID" },
                    "name": { "type": "string" },
                    "statusCode": { "type": "number" },
                    "responseBody": { "type": "string" },
                    "responseHeaders": { "type": "object" },
                    "priority": { "type": "number" },
                    "isDefault": { "type": "boolean" },
                    "delayEnabled": { "type": "boolean" },
                    "delayMs": { "type": "number" }
                },
                "required": ["ruleId"]
            }
        },
        {
            "name": "get_live_logs",
            "description": "Get recent live request logs for a project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string", "description": "Project ID" },
                    "source": {
                        "type": "string",
                        "enum": ["mock", "http", "all"],
                        "description": "Filter by log source (default mock)"
                    },
                    "limit": { "type": "number", "description": "Max logs to return (default 30)" }
                },
                "required": ["projectId"]
            }
        },
        {
            "name": "clear_logs",
            "description": "Clear live request logs for a project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string", "description": "Project ID" },
                    "source": { "type": "string", "enum": ["mock", "http"] }
                },
                "required": ["projectId"]
            }
        },
        {
            "name": "list_http_requests",
            "description": "List saved HTTP Client requests in a project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string", "description": "Project ID" }
                },
                "required": ["projectId"]
            }
        },
        {
            "name": "create_http_request",
            "description": "Create a saved HTTP Client request in a project.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "string", "description": "Project ID" },
                    "name": { "type": "string", "description": "Request name" },
                    "method": { "type": "string", "description": "HTTP method (GET, POST, PUT, PATCH, DELETE)" },
                    "url": { "type": "string", "description": "Target URL" },
                    "folder": { "type": "string", "description": "Optional folder path" },
                    "bodyType": { "type": "string", "enum": ["none", "json", "raw", "urlencoded"] },
                    "body": { "type": "string" }
                },
                "required": ["projectId", "name", "method", "url"]
            }
        },
        {
            "name": "execute_http_request",
            "description": "Execute an HTTP request through MockShare and return status, headers, and body.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "method": { "type": "string", "description": "HTTP method (GET, POST, etc.)" },
                    "url": { "type": "string", "description": "Full http:// or https:// URL" },
                    "headers": { "type": "object", "description": "Optional headers object" },
                    "body": { "type": "string", "description": "Optional request body" },
                    "projectId": { "type": "string", "description": "Optional project ID to record in HTTP Client logs" }
                },
                "required": ["method", "url"]
            }
        }
    ])
}

async fn call_local_api(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    body: Option<Value>,
) -> Result<(bool, Value), String> {
    let port = state.active_port.load(Ordering::SeqCst);
    let url = format!("http://127.0.0.1:{}{}", port, path);
    let mut req = state.http_client.request(method, &url);
    if let Some(payload) = body {
        req = req
            .header("Content-Type", "application/json")
            .body(payload.to_string());
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    let ok = res.status().is_success();
    let text = res.text().await.map_err(|e| e.to_string())?;
    let data = if text.is_empty() {
        json!({})
    } else {
        serde_json::from_str(&text).unwrap_or_else(|_| Value::String(text))
    };
    Ok((ok, data))
}

async fn execute_mcp_tool(
    state: &AppState,
    name: &str,
    args: &Value,
) -> Result<(bool, Value), String> {
    match name {
        "list_projects" => call_local_api(state, reqwest::Method::GET, "/api/projects", None).await,
        "create_project" => {
            call_local_api(state, reqwest::Method::POST, "/api/projects", Some(args.clone())).await
        }
        "list_endpoints" => {
            let pid = args.get("projectId").and_then(Value::as_str).unwrap_or("");
            call_local_api(
                state,
                reqwest::Method::GET,
                &format!("/api/projects/{}/endpoints", pid),
                None,
            )
            .await
        }
        "create_endpoint" => {
            let pid = args.get("projectId").and_then(Value::as_str).unwrap_or("");
            let payload = json!({
                "method": args.get("method").cloned().unwrap_or(json!("GET")),
                "path": args.get("path").cloned().unwrap_or(json!("/")),
                "name": args.get("name").cloned().unwrap_or(Value::Null),
                "folder": args.get("folder").cloned().unwrap_or(json!("")),
                "enabled": args.get("enabled").cloned().unwrap_or(json!(true)),
                "passthrough": args.get("passthrough").cloned().unwrap_or(json!(false)),
            });
            let (ok, created) = call_local_api(
                state,
                reqwest::Method::POST,
                &format!("/api/projects/{}/endpoints", pid),
                Some(payload),
            )
            .await?;
            if !ok {
                return Ok((false, created));
            }
            let has_status = args.get("statusCode").and_then(Value::as_i64).is_some();
            let has_body = args.get("responseBody").and_then(Value::as_str).is_some();
            if (has_status || has_body) && created.get("id").and_then(Value::as_str).is_some() {
                let ep_id = created.get("id").and_then(Value::as_str).unwrap_or("");
                if let Ok((true, Value::Array(rules))) = call_local_api(
                    state,
                    reqwest::Method::GET,
                    &format!("/api/endpoints/{}/rules", ep_id),
                    None,
                )
                .await
                {
                    if let Some(rule_id) = rules.first().and_then(|r| r.get("id")).and_then(Value::as_str) {
                        let mut patch = serde_json::Map::new();
                        if let Some(sc) = args.get("statusCode").and_then(Value::as_i64) {
                            patch.insert("statusCode".into(), json!(sc));
                        }
                        if let Some(rb) = args.get("responseBody").and_then(Value::as_str) {
                            patch.insert("responseBody".into(), json!(rb));
                        }
                        let _ = call_local_api(
                            state,
                            reqwest::Method::PATCH,
                            &format!("/api/rules/{}", rule_id),
                            Some(Value::Object(patch)),
                        )
                        .await;
                    }
                }
            }
            Ok((true, created))
        }
        "update_endpoint" => {
            let eid = args.get("endpointId").and_then(Value::as_str).unwrap_or("");
            call_local_api(
                state,
                reqwest::Method::PATCH,
                &format!("/api/endpoints/{}", eid),
                Some(args.clone()),
            )
            .await
        }
        "delete_endpoint" => {
            let eid = args.get("endpointId").and_then(Value::as_str).unwrap_or("");
            call_local_api(
                state,
                reqwest::Method::DELETE,
                &format!("/api/endpoints/{}", eid),
                None,
            )
            .await
        }
        "list_rules" => {
            let eid = args.get("endpointId").and_then(Value::as_str).unwrap_or("");
            call_local_api(
                state,
                reqwest::Method::GET,
                &format!("/api/endpoints/{}/rules", eid),
                None,
            )
            .await
        }
        "create_rule" => {
            let eid = args.get("endpointId").and_then(Value::as_str).unwrap_or("");
            call_local_api(
                state,
                reqwest::Method::POST,
                &format!("/api/endpoints/{}/rules", eid),
                Some(args.clone()),
            )
            .await
        }
        "update_rule" => {
            let rid = args.get("ruleId").and_then(Value::as_str).unwrap_or("");
            call_local_api(
                state,
                reqwest::Method::PATCH,
                &format!("/api/rules/{}", rid),
                Some(args.clone()),
            )
            .await
        }
        "get_live_logs" => {
            let pid = args.get("projectId").and_then(Value::as_str).unwrap_or("");
            let source = args.get("source").and_then(Value::as_str).unwrap_or("mock");
            let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(30);
            call_local_api(
                state,
                reqwest::Method::GET,
                &format!("/api/projects/{}/logs?source={}&limit={}", pid, source, limit),
                None,
            )
            .await
        }
        "clear_logs" => {
            let pid = args.get("projectId").and_then(Value::as_str).unwrap_or("");
            let query = args
                .get("source")
                .and_then(Value::as_str)
                .map(|s| format!("?source={}", s))
                .unwrap_or_default();
            call_local_api(
                state,
                reqwest::Method::DELETE,
                &format!("/api/projects/{}/logs{}", pid, query),
                None,
            )
            .await
        }
        "list_http_requests" => {
            let pid = args.get("projectId").and_then(Value::as_str).unwrap_or("");
            call_local_api(
                state,
                reqwest::Method::GET,
                &format!("/api/projects/{}/http-requests", pid),
                None,
            )
            .await
        }
        "create_http_request" => {
            let pid = args.get("projectId").and_then(Value::as_str).unwrap_or("");
            let payload = json!({
                "name": args.get("name").cloned().unwrap_or(json!("New Request")),
                "method": args.get("method").cloned().unwrap_or(json!("GET")),
                "url": args.get("url").cloned().unwrap_or(json!("")),
                "folder": args.get("folder").cloned().unwrap_or(json!("")),
                "bodyType": args.get("bodyType").cloned().unwrap_or(json!("none")),
                "body": args.get("body").cloned().unwrap_or(json!("")),
            });
            call_local_api(
                state,
                reqwest::Method::POST,
                &format!("/api/projects/{}/http-requests", pid),
                Some(payload),
            )
            .await
        }
        "execute_http_request" => {
            call_local_api(
                state,
                reqwest::Method::POST,
                "/api/http-client/execute",
                Some(args.clone()),
            )
            .await
        }
        _ => Err(format!("Unknown tool: {}", name)),
    }
}

pub async fn handle_mcp_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<Value>,
) -> Response {
    let session_id = headers
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(String::from)
        .unwrap_or_else(|| Uuid::new_v4().to_string());

    let method = req.get("method").and_then(Value::as_str).unwrap_or("");
    let id = req.get("id").cloned();

    let mut resp_headers = HeaderMap::new();
    if let Ok(hv) = HeaderValue::from_str(&session_id) {
        resp_headers.insert("Mcp-Session-Id", hv);
    }

    if id.is_none() || method.starts_with("notifications/") {
        return (StatusCode::ACCEPTED, resp_headers).into_response();
    }

    let id_val = id.unwrap_or(Value::Null);

    let payload = match method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": id_val,
            "result": {
                "protocolVersion": "2025-03-26",
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "mockshare", "version": "1.2.6" }
            }
        }),
        "ping" => json!({ "jsonrpc": "2.0", "id": id_val, "result": {} }),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": id_val,
            "result": { "tools": mcp_tools_schema() }
        }),
        "tools/call" => {
            let params = req.get("params").cloned().unwrap_or_else(|| json!({}));
            let tool_name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let tool_args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));

            match execute_mcp_tool(&state, tool_name, &tool_args).await {
                Ok((ok, data)) => {
                    let text = serde_json::to_string_pretty(&data).unwrap_or_else(|_| data.to_string());
                    let mut result = json!({
                        "content": [{ "type": "text", "text": text }]
                    });
                    if !ok {
                        result["isError"] = json!(true);
                    }
                    json!({ "jsonrpc": "2.0", "id": id_val, "result": result })
                }
                Err(err) => json!({
                    "jsonrpc": "2.0",
                    "id": id_val,
                    "error": { "code": -32603, "message": err }
                }),
            }
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": id_val,
            "error": { "code": -32601, "message": format!("Method not found: {}", method) }
        }),
    };

    (StatusCode::OK, resp_headers, Json(payload)).into_response()
}

pub async fn handle_mcp_get() -> Response {
    (
        StatusCode::METHOD_NOT_ALLOWED,
        [("Allow", "POST, DELETE")],
        Json(json!({ "error": "Use POST /mcp for Streamable HTTP MCP requests." })),
    )
        .into_response()
}

pub async fn handle_mcp_delete() -> Response {
    (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
}
