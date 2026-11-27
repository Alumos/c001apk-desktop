//! 数盟设备 ID（Digital Union / Shuzilm ID）纯 Rust 注册实现。
//!
//! 协议变换移植自 `c001apk`（参考 `People-11/shuzilm_id` `DuCodec.kt` 与 `DuClient.kt`）。

use flate2::Compression;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use md5::{Digest as Md5Digest, Md5};
use reqwest::Client;
use serde_json::{Value, json};
use sha1::Sha1;
use std::io::{Read, Write};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const API_KEY: &str = "11e7b222083a4b732b4b14811f6fc05995a01415eb";
const PKG: &str = "com.coolapk.market";
const XOR_KEY: &[u8] = b"xp7j@&!v5]2k#+3z{n9$q^r%[8f1*d4e:c>0l?m/6)yb-=w}";
const HOSTS: &[&str] = &[
    "https://auni.telecome.cn",
    "https://global-auni.checktrustworthiness.com",
];
const MAX_RESPONSE_BYTES: usize = 64 * 1024;

pub fn xor_bytes(data: &[u8]) -> Vec<u8> {
    data.iter()
        .enumerate()
        .map(|(i, b)| b ^ XOR_KEY[i % XOR_KEY.len()])
        .collect()
}

pub fn deflate_zlib(data: &[u8]) -> Result<Vec<u8>, String> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    encoder
        .write_all(data)
        .map_err(|error| format!("数盟请求压缩失败：{error}"))?;
    encoder
        .finish()
        .map_err(|error| format!("数盟请求压缩完成失败：{error}"))
}

pub fn decode_response(raw: &[u8]) -> Result<String, String> {
    if raw.len() > MAX_RESPONSE_BYTES {
        return Err("数盟响应过大".to_string());
    }
    let decoded = xor_bytes(raw);
    let is_zlib = decoded.len() >= 2
        && decoded[0] == 0x78
        && ((((decoded[0] as u16) << 8) + decoded[1] as u16) % 31 == 0);
    let plain = if is_zlib {
        let mut decoder = ZlibDecoder::new(decoded.as_slice());
        let mut out = Vec::new();
        let mut buf = [0u8; 4096];
        loop {
            let count = decoder
                .read(&mut buf)
                .map_err(|error| format!("数盟响应解压失败：{error}"))?;
            if count == 0 {
                break;
            }
            if out.len() + count > MAX_RESPONSE_BYTES {
                return Err("数盟响应过大".to_string());
            }
            out.extend_from_slice(&buf[..count]);
        }
        out
    } else {
        decoded
    };
    String::from_utf8(plain).map_err(|error| format!("数盟响应编码无效：{error}"))
}

/// 编码参数 p：取时间字符串末尾 3 个字符，移除 '.' 后按十进制解析。
pub fn param(time: &str) -> usize {
    let tail: String = time
        .chars()
        .rev()
        .take(3)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .filter(|c| *c != '.')
        .collect();
    tail.parse::<usize>().unwrap_or(0)
}

pub fn shuffle(s: &str, p: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    let n = chars.len();
    let m = n / 2;
    let mut out = String::with_capacity(s.len());
    match (p / 100) % 4 {
        0 => {
            if n % 2 == 1 {
                out.push(chars[m]);
            }
            for i in 0..m {
                out.push(chars[n - 1 - i]);
                out.push(chars[m - 1 - i]);
            }
        }
        1 => {
            for i in 0..m {
                out.push(chars[n - 1 - i]);
                out.push(chars[i]);
            }
            if n % 2 == 1 {
                out.push(chars[m]);
            }
        }
        2 => {
            let mut i = n as isize - 1;
            while i >= 0 {
                out.push(chars[i as usize]);
                i -= 2;
            }
            let mut j = n as isize - 2;
            while j >= 0 {
                out.push(chars[j as usize]);
                j -= 2;
            }
        }
        _ => {
            let mut i = 0;
            while i < n {
                out.push(chars[i]);
                i += 2;
            }
            let mut j = 1;
            while j < n {
                out.push(chars[j]);
                j += 2;
            }
        }
    }
    out
}

pub fn enc(s: &str, p: usize) -> String {
    let k = (p % 100) % 57 + 1;
    let rotated: String = s
        .chars()
        .map(|c| {
            let code = c as u32;
            if (0x20..=0x7e).contains(&code) {
                char::from_u32(((code - 0x20 + k as u32) % 95) + 0x20).unwrap_or(c)
            } else {
                c
            }
        })
        .collect();
    shuffle(&rotated, p)
}

pub fn drop_char(s: &str, p: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    let n = chars.len();
    if n <= 1 {
        return s.to_string();
    }
    let idx = if n > 9 { n - 1 - (p % 10) } else { n - 1 };
    chars
        .into_iter()
        .enumerate()
        .filter_map(|(i, c)| if i == idx { None } else { Some(c) })
        .collect()
}

pub fn checksum(s: &str, p: usize) -> String {
    if s.chars().count() <= 1 {
        return "CFCD208".to_string();
    }
    let sum: u64 = s.chars().map(|c| c as u64).sum();
    let value = sum + ((p % 100) / 10) as u64;
    md5_upper(&value.to_string()).chars().take(7).collect()
}

pub fn fake_mac(sha1_upper: &str) -> String {
    if sha1_upper.len() < 19 {
        return "000000:000000:000000".to_string();
    }
    format!(
        "{}:{}:{}",
        &sha1_upper[1..7],
        &sha1_upper[13..19],
        &sha1_upper[7..13]
    )
}

pub fn md5_upper(s: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(s.as_bytes());
    hex::encode_upper(hasher.finalize())
}

pub fn sha1_upper(s: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(s.as_bytes());
    hex::encode_upper(hasher.finalize())
}

fn generate_hex_seed(salt: &str, length: usize) -> String {
    let now_nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let digest = md5_upper(&format!("{salt}-{now_nanos}-{}", std::process::id())).to_lowercase();
    digest.chars().take(length).collect()
}

fn build_report_payload(
    android_id: &str,
    boot_uuid: &str,
    manufacturer: &str,
    model: &str,
    android_release: &str,
    sdk_int: u32,
    previous_id: Option<&str>,
) -> Value {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let secs = now.as_secs();
    let nanos = now.subsec_nanos().max(1);
    let time = format!("{secs}.{nanos}");
    let p = param(&time);
    let sha1 = sha1_upper(android_id);

    // 模拟设备启动时间（约 1~4 小时前），避免上报固定 0 值。
    let uptime_secs = 3600 + (secs % 10800);
    let boot_secs = secs.saturating_sub(uptime_secs);
    let boot_time = format!("{boot_secs}.{nanos}");

    let mut payload = json!({
        "foO": enc(&drop_char(android_id, p), p),
        "sfOo": checksum(android_id, p),
        "P1J": fake_mac(&sha1),
        "AYk": fake_mac(&sha1),
        "dLH": enc(boot_uuid, p),
        "75c": API_KEY,
        "DUv": PKG,
        "3mS": "v9.0.1",
        "AAA": "v1.0",
        "BBB": "v1.0",
        "UOv": enc(&boot_time, p),
        "2cO": time,
        "R37": manufacturer,
        "R3d": model,
        "R41": android_release,
        "SAN": sdk_int,
    });
    if let Some(prev) = previous_id.map(str::trim).filter(|value| !value.is_empty()) {
        payload["ubF"] = json!(prev);
    }
    payload
}

/// 向数盟节点自动注册并获取有效的 `DU...` 设备 ID。
pub async fn register_digital_union_id(
    client: &Client,
    android_id: &str,
    boot_uuid: &str,
    manufacturer: &str,
    model: &str,
    android_release: &str,
    sdk_int: u32,
    previous_id: Option<&str>,
) -> Result<String, String> {
    let payload = build_report_payload(
        android_id,
        boot_uuid,
        manufacturer,
        model,
        android_release,
        sdk_int,
        previous_id,
    );
    let body = xor_bytes(&deflate_zlib(payload.to_string().as_bytes())?);
    let p_hash = md5_upper(&format!("{PKG}.37be8a1ee106979a"));
    let req_id = generate_hex_seed("du-req", 32);
    let path = format!("/a/mdna/report?v=8.7&t=m&p={p_hash}&r={req_id}&n=0&l=2&h=0");

    let mut errors = Vec::new();
    for host in HOSTS {
        let url = format!("{host}{path}");
        match report_to_host(client, &url, &body).await {
            Ok(did) => return Ok(did),
            Err(error) => errors.push(format!("{host}: {error}")),
        }
    }
    Err(format!("自动注册数盟设备 ID 失败：{}", errors.join("；")))
}

async fn report_to_host(client: &Client, url: &str, body: &[u8]) -> Result<String, String> {
    let response = client
        .post(url)
        .timeout(Duration::from_secs(20))
        .body(body.to_vec())
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }
    let bytes = response.bytes().await.map_err(|error| error.to_string())?;
    let text = decode_response(&bytes)?;
    let reply: Value =
        serde_json::from_str(&text).map_err(|error| format!("数盟响应解析失败：{error}"))?;
    let err = reply
        .get("err")
        .map(|v| match v {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            _ => String::new(),
        })
        .unwrap_or_default();
    if err != "0" {
        return Err(format!("数盟返回错误码 err={err}"));
    }
    let id = reply
        .get("n_a")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            reply
                .get("cdd")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
        })
        .filter(|s| !s.chars().all(|c| c == '0'))
        .ok_or_else(|| "数盟响应未包含有效设备 ID".to_string())?;
    Ok(id.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codec_matches_c001apk_reference_vectors() {
        assert_eq!(param("1700000000.123456"), 456);
        assert_eq!(param("1700000000.7"), 7);
        assert_eq!(drop_char("0123456789abcdef", 123), "0123456789abdef");
        assert_eq!(drop_char("abc", 123), "ab");
        assert_eq!(checksum("a", 123), "CFCD208");
        assert_eq!(checksum("0123456789abcdef", 123).len(), 7);

        let sha1 = sha1_upper("0123456789abcdef");
        let mac = fake_mac(&sha1);
        assert_eq!(mac.len(), 20);
        assert_eq!(mac.matches(':').count(), 2);

        // Shuffle round-trip structural check across all 4 modes
        for p in [50, 150, 250, 350] {
            let shuffled = shuffle("abcdefg", p);
            assert_eq!(shuffled.len(), 7);
            let encoded = enc("boot-uuid-1234", p);
            assert_eq!(encoded.len(), "boot-uuid-1234".len());
        }
    }

    #[test]
    fn xor_and_zlib_decode_response_round_trips() {
        let json_text = r#"{"err":"0","n_a":"DUtest1234567890"}"#;
        let compressed = deflate_zlib(json_text.as_bytes()).unwrap();
        let wire = xor_bytes(&compressed);
        assert_eq!(decode_response(&wire).unwrap(), json_text);

        let plain_wire = xor_bytes(json_text.as_bytes());
        assert_eq!(decode_response(&plain_wire).unwrap(), json_text);
    }
}
