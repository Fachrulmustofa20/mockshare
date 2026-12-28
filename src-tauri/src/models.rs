use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeaderCondition {
    pub key: String,
    pub operator: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryCondition {
    pub key: String,
    pub operator: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyCondition {
    pub path: String,
    pub operator: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub description: String,
    pub passthrough_url: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Endpoint {
    pub id: String,
    pub project_id: String,
    pub folder: String,
    pub position: i64,
    pub method: String,
    pub path: String,
    pub name: String,
    pub enabled: bool,
    pub passthrough: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EndpointWithCount {
    #[serde(flatten)]
    pub endpoint: Endpoint,
    pub rules_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseRule {
    pub id: String,
    pub endpoint_id: String,
    pub name: String,
    pub priority: i64,
    pub is_default: bool,
    pub match_mode: String,
    pub match_headers: Vec<HeaderCondition>,
    pub match_query: Vec<QueryCondition>,
    pub match_body: Vec<BodyCondition>,
    pub status_code: i64,
    pub response_headers: HashMap<String, String>,
    pub response_body: String,
    pub delay_enabled: bool,
    pub delay_ms: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestLog {
    pub id: String,
    pub project_id: String,
    pub endpoint_id: Option<String>,
    pub rule_id: Option<String>,
    pub rule_name: Option<String>,
    pub method: String,
    pub path: String,
    pub full_url: String,
    pub request_headers: HashMap<String, String>,
    pub request_query: HashMap<String, String>,
    pub request_body: String,
    pub response_status: i64,
    pub response_headers: HashMap<String, String>,
    pub response_body: String,
    pub delay_ms: i64,
    pub duration_ms: i64,
    pub matched: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub port: u16,
    #[serde(default)]
    pub guide_seen: bool,
    #[serde(default)]
    pub default_passthrough_url: String,
}
