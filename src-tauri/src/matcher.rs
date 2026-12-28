use crate::models::{Endpoint, ResponseRule};
use regex::Regex;
use serde_json::Value;
use std::collections::HashMap;

pub fn normalize_path(p: &str) -> String {
    let trimmed = p.trim();
    if trimmed.is_empty() || trimmed == "/" {
        return "/".to_string();
    }
    let with_leading = if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{}", trimmed)
    };
    if with_leading.len() > 1 && with_leading.ends_with('/') {
        with_leading.trim_end_matches('/').to_string()
    } else {
        with_leading
    }
}

pub fn match_endpoint_path(pattern: &str, actual_path: &str) -> i32 {
    let norm_pattern = normalize_path(pattern);
    let norm_actual = normalize_path(actual_path);

    if norm_pattern == norm_actual {
        return 1000;
    }

    let pattern_parts: Vec<&str> = norm_pattern.split('/').filter(|s| !s.is_empty()).collect();
    let actual_parts: Vec<&str> = norm_actual.split('/').filter(|s| !s.is_empty()).collect();

    let mut score: i32 = 0;
    for (i, &p_seg) in pattern_parts.iter().enumerate() {
        if p_seg == "*" {
            return score + 1;
        }
        if i >= actual_parts.len() {
            return -1;
        }
        let a_seg = actual_parts[i];
        if p_seg.starts_with(':') && p_seg.len() > 1 {
            score += 10;
        } else if p_seg == a_seg {
            score += 100;
        } else {
            return -1;
        }
    }

    if pattern_parts.len() == actual_parts.len() {
        score
    } else {
        -1
    }
}

pub fn find_best_matching_endpoint<'a>(
    endpoints: &'a [Endpoint],
    method: &str,
    actual_path: &str,
) -> Option<&'a Endpoint> {
    let upper_method = method.to_uppercase();
    let mut best: Option<(&'a Endpoint, i32)> = None;

    for ep in endpoints {
        if !ep.enabled {
            continue;
        }
        if ep.method != "ANY" && ep.method != upper_method {
            continue;
        }

        let path_score = match_endpoint_path(&ep.path, actual_path);
        if path_score < 0 {
            continue;
        }

        let method_bonus = if ep.method == upper_method { 500 } else { 0 };
        let total_score = path_score + method_bonus;

        if best.is_none_or(|(_, best_score)| total_score > best_score) {
            best = Some((ep, total_score));
        }
    }

    best.map(|(ep, _)| ep)
}

fn evaluate_operator(exists: bool, actual: &str, operator: &str, expected: &str) -> bool {
    match operator {
        "exists" => exists,
        "equals" => exists && actual == expected,
        "contains" => exists && actual.contains(expected),
        "regex" => {
            if !exists {
                return false;
            }
            Regex::new(expected)
                .map(|re| re.is_match(actual))
                .unwrap_or(false)
        }
        _ => false,
    }
}

fn get_by_dot_path(obj: Option<&Value>, dot_path: &str) -> (bool, String) {
    let Some(mut current) = obj else {
        return (false, String::new());
    };

    for part in dot_path.split('.').filter(|s| !s.is_empty()) {
        match current {
            Value::Array(arr) => {
                if let Ok(idx) = part.parse::<usize>() {
                    if let Some(item) = arr.get(idx) {
                        current = item;
                    } else {
                        return (false, String::new());
                    }
                } else {
                    return (false, String::new());
                }
            }
            Value::Object(map) => {
                if let Some(val) = map.get(part) {
                    current = val;
                } else {
                    return (false, String::new());
                }
            }
            _ => return (false, String::new()),
        }
    }

    match current {
        Value::Null => (true, "null".to_string()),
        Value::Bool(b) => (true, b.to_string()),
        Value::Number(n) => (true, n.to_string()),
        Value::String(s) => (true, s.clone()),
        Value::Array(_) | Value::Object(_) => (
            true,
            serde_json::to_string(current).unwrap_or_default(),
        ),
    }
}

pub struct IncomingRequestContext<'a> {
    pub headers: &'a HashMap<String, String>,
    pub query: &'a HashMap<String, String>,
    pub raw_body: &'a str,
}

fn evaluate_rule_conditions(rule: &ResponseRule, ctx: &IncomingRequestContext<'_>) -> bool {
    let mut results: Vec<bool> = Vec::new();

    let lower_headers: HashMap<String, &str> = ctx
        .headers
        .iter()
        .map(|(k, v)| (k.to_lowercase(), v.as_str()))
        .collect();

    for cond in &rule.match_headers {
        let key = cond.key.trim().to_lowercase();
        if key.is_empty() {
            continue;
        }
        match lower_headers.get(&key) {
            Some(&actual) => results.push(evaluate_operator(true, actual, &cond.operator, &cond.value)),
            None => results.push(evaluate_operator(false, "", &cond.operator, &cond.value)),
        }
    }

    for cond in &rule.match_query {
        let key = cond.key.trim();
        if key.is_empty() {
            continue;
        }
        match ctx.query.get(key) {
            Some(actual) => results.push(evaluate_operator(true, actual, &cond.operator, &cond.value)),
            None => results.push(evaluate_operator(false, "", &cond.operator, &cond.value)),
        }
    }

    let mut parsed_body: Option<Option<Value>> = None;
    for cond in &rule.match_body {
        let p = cond.path.trim();
        if p.is_empty() {
            continue;
        }
        if p == "$raw" {
            let exists = !ctx.raw_body.is_empty();
            results.push(evaluate_operator(exists, ctx.raw_body, &cond.operator, &cond.value));
        } else {
            let json = parsed_body.get_or_insert_with(|| {
                if ctx.raw_body.is_empty() {
                    None
                } else {
                    serde_json::from_str::<Value>(ctx.raw_body).ok()
                }
            });
            let (exists, val) = get_by_dot_path(json.as_ref(), p);
            results.push(evaluate_operator(exists, &val, &cond.operator, &cond.value));
        }
    }

    if results.is_empty() {
        return true;
    }

    if rule.match_mode == "any" {
        results.into_iter().any(|b| b)
    } else {
        results.into_iter().all(|b| b)
    }
}

pub fn select_matching_rule<'a>(
    rules: &'a [ResponseRule],
    ctx: &IncomingRequestContext<'_>,
) -> Option<&'a ResponseRule> {
    let mut non_default: Vec<&ResponseRule> = rules.iter().filter(|r| !r.is_default).collect();
    non_default.sort_by_key(|r| r.priority);

    for rule in non_default {
        if evaluate_rule_conditions(rule, ctx) {
            return Some(rule);
        }
    }

    rules.iter().find(|r| r.is_default)
}
