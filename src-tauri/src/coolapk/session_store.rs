//! 作用域化的 `SESSID` 会话管理，语义移植自 `c001apk` 的 `ApiSessionStore`。
//!
//! 仅在 `https://api.coolapk.com` 与 `https://api2.coolapk.com` 上保存并回传 `SESSID`，
//! 并在账号或设备身份变化时自动隔离/清空，防止不同身份之间串用会话 Cookie。

use reqwest::Url;
use reqwest::header::{HeaderMap, SET_COOKIE};
use sha2::{Digest, Sha256};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_TTL_SECS: u64 = 7 * 86_400;

#[derive(Clone, Debug)]
struct SessionRecord {
    identity: String,
    value: String,
    domain: String,
    host_only: bool,
    path: String,
    expires_at: u64,
}

#[derive(Default)]
pub struct ApiSessionStore {
    record: RwLock<Option<SessionRecord>>,
}

impl ApiSessionStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn identity_hash(uid: Option<&str>, device_code: &str) -> String {
        let mut hasher = Sha256::new();
        hasher.update(uid.unwrap_or("guest").as_bytes());
        hasher.update(b"::");
        hasher.update(device_code.as_bytes());
        hex::encode(hasher.finalize())
    }

    pub fn is_api_url(url: &Url) -> bool {
        url.scheme() == "https"
            && url.port_or_known_default() == Some(443)
            && matches!(url.host_str(), Some("api.coolapk.com" | "api2.coolapk.com"))
    }

    pub fn cookie_for(&self, url: &Url, identity_hash: &str) -> Option<String> {
        if !Self::is_api_url(url) {
            return None;
        }
        let now = now_secs();
        let guard = self.record.read().ok()?;
        let rec = guard.as_ref()?;
        if rec.identity != identity_hash || rec.expires_at <= now {
            return None;
        }
        let host = url.host_str()?;
        if rec.host_only && rec.domain != host {
            return None;
        }
        if rec.domain != host && rec.domain != "coolapk.com" {
            return None;
        }
        let path = url.path();
        let prefix = rec.path.trim_end_matches('/');
        if path != rec.path && !path.starts_with(&format!("{prefix}/")) {
            return None;
        }
        Some(format!("SESSID={}", rec.value))
    }

    pub fn save_from_headers(&self, url: &Url, headers: &HeaderMap, identity_hash: &str) {
        if !Self::is_api_url(url) {
            return;
        }
        let Some(host) = url.host_str() else {
            return;
        };
        let now = now_secs();
        for header in headers.get_all(SET_COOKIE) {
            let Ok(raw) = header.to_str() else { continue };
            let mut parts = raw.split(';');
            let Some(pair) = parts.next() else { continue };
            let Some((name, value)) = pair.split_once('=') else { continue };
            if name.trim() != "SESSID" {
                continue;
            }
            let value = value.trim();
            let mut domain = host.to_string();
            let mut host_only = true;
            let mut path = "/".to_string();
            let mut expires_at = now + MAX_TTL_SECS;

            for attr in parts {
                let attr = attr.trim();
                let Some((k, v)) = attr.split_once('=') else { continue };
                let k = k.trim().to_ascii_lowercase();
                let v = v.trim();
                match k.as_str() {
                    "domain" => {
                        let normalized = v.trim_start_matches('.').to_ascii_lowercase();
                        if !normalized.is_empty() {
                            domain = normalized;
                            host_only = false;
                        }
                    }
                    "path" => {
                        if v.starts_with('/') && v.len() <= 256 {
                            path = v.to_string();
                        }
                    }
                    "max-age" => {
                        if let Ok(seconds) = v.parse::<i64>() {
                            expires_at = if seconds <= 0 {
                                0
                            } else {
                                now.saturating_add((seconds as u64).min(MAX_TTL_SECS))
                            };
                        }
                    }
                    _ => {}
                }
            }

            if domain != host && domain != "coolapk.com" {
                continue;
            }
            if value.is_empty() || expires_at <= now {
                self.clear();
                return;
            }
            if !is_valid_sessid_value(value) {
                continue;
            }
            if let Ok(mut guard) = self.record.write() {
                *guard = Some(SessionRecord {
                    identity: identity_hash.to_string(),
                    value: value.to_string(),
                    domain,
                    host_only,
                    path,
                    expires_at,
                });
            }
            return;
        }
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.record.write() {
            *guard = None;
        }
    }
}

fn is_valid_sessid_value(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 512
        && value.bytes().all(|b| {
            b.is_ascii_alphanumeric()
                || matches!(b, b',' | b'.' | b'_' | b'~' | b'%' | b'+' | b'/' | b'-')
        })
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::header::HeaderValue;

    #[test]
    fn stores_and_scopes_sessid_by_identity_and_domain() {
        let store = ApiSessionStore::new();
        let api1 = Url::parse("https://api.coolapk.com/v6/feed/detail").unwrap();
        let api2 = Url::parse("https://api2.coolapk.com/v6/main/indexV8").unwrap();
        let cdn = Url::parse("https://dl-cdn.coolapkmarket.com/app.apk").unwrap();

        let id_a = ApiSessionStore::identity_hash(Some("1001"), "dev-a");
        let id_b = ApiSessionStore::identity_hash(Some("1002"), "dev-b");

        let mut headers = HeaderMap::new();
        headers.insert(
            SET_COOKIE,
            HeaderValue::from_static("SESSID=abc123_XYZ; Domain=.coolapk.com; Path=/; Max-Age=3600"),
        );
        store.save_from_headers(&api1, &headers, &id_a);

        assert_eq!(store.cookie_for(&api1, &id_a).as_deref(), Some("SESSID=abc123_XYZ"));
        assert_eq!(store.cookie_for(&api2, &id_a).as_deref(), Some("SESSID=abc123_XYZ"));
        assert_eq!(store.cookie_for(&api1, &id_b), None);
        assert_eq!(store.cookie_for(&cdn, &id_a), None);
    }

    #[test]
    fn clears_session_when_max_age_zero_or_empty() {
        let store = ApiSessionStore::new();
        let api1 = Url::parse("https://api.coolapk.com/v6/feed/detail").unwrap();
        let id = ApiSessionStore::identity_hash(None, "guest-dev");

        let mut set_headers = HeaderMap::new();
        set_headers.insert(SET_COOKIE, HeaderValue::from_static("SESSID=valid123; Path=/"));
        store.save_from_headers(&api1, &set_headers, &id);
        assert!(store.cookie_for(&api1, &id).is_some());

        let mut clear_headers = HeaderMap::new();
        clear_headers.insert(SET_COOKIE, HeaderValue::from_static("SESSID=; Max-Age=0; Path=/"));
        store.save_from_headers(&api1, &clear_headers, &id);
        assert!(store.cookie_for(&api1, &id).is_none());
    }
}
