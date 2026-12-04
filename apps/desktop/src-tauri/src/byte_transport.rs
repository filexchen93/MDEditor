use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Deserializer, Serializer};

pub(crate) fn encode(bytes: &[u8]) -> String {
    STANDARD.encode(bytes)
}

pub(crate) fn decode(encoded: &str) -> Result<Vec<u8>, String> {
    STANDARD
        .decode(encoded)
        .map_err(|_| "字节传输数据无效".to_owned())
}

pub(crate) fn serialize<S>(bytes: &[u8], serializer: S) -> Result<S::Ok, S::Error>
where
    S: Serializer,
{
    serializer.serialize_str(&encode(bytes))
}

pub(crate) fn deserialize<'de, D>(deserializer: D) -> Result<Vec<u8>, D::Error>
where
    D: Deserializer<'de>,
{
    let encoded = String::deserialize(deserializer)?;
    decode(&encoded).map_err(serde::de::Error::custom)
}

#[cfg(test)]
mod tests {
    use super::{decode, encode};
    use crate::{OpenDocumentResponse, SaveDocumentAsRequest, SaveDocumentRequest};

    #[test]
    fn document_wire_round_trip_preserves_binary_and_metadata() {
        let bytes = [0xff, 0xfe, 0x2d, 0x4e, 0x0d, 0, 0x0a, 0];
        let response = OpenDocumentResponse {
            path: "中文/文档.md".to_owned(),
            bytes: bytes.to_vec(),
            disk_fingerprint: "unchanged-fingerprint".to_owned(),
        };
        let wire = serde_json::to_value(response).expect("serialize response");
        assert_eq!(wire["bytes"], "//4tTg0ACgA=");
        assert_eq!(wire["path"], "中文/文档.md");
        let request: SaveDocumentRequest = serde_json::from_value(serde_json::json!({
            "path": wire["path"],
            "bytes": wire["bytes"],
            "expectedFingerprint": wire["diskFingerprint"]
        }))
        .expect("deserialize save request");
        assert_eq!(request.bytes, bytes);
        assert_eq!(request.expected_fingerprint, "unchanged-fingerprint");
        let copy: SaveDocumentAsRequest = serde_json::from_value(serde_json::json!({
            "bytes": encode(&bytes),
            "suggestedName": "中文.md",
            "protectedPath": "原文.md"
        }))
        .expect("deserialize save copy");
        assert_eq!(copy.bytes, bytes);
        assert_eq!(copy.protected_path.as_deref(), Some("原文.md"));
    }

    #[test]
    fn exact_bytes_round_trip_at_base64_boundaries_and_large_sizes() {
        for length in [0, 1, 2, 3, 24 * 1024 - 1, 24 * 1024 + 1, 1024 * 1024] {
            let bytes: Vec<u8> = (0..length).map(|index| (index % 251) as u8).collect();
            assert_eq!(decode(&encode(&bytes)).expect("decode bytes"), bytes);
        }
        assert_eq!(
            encode("\u{feff}中文🙂\r\n".as_bytes()),
            "77u/5Lit5paH8J+Zgg0K"
        );
    }

    #[test]
    fn malformed_wire_data_is_rejected_before_a_save_request_exists() {
        for invalid in [
            "YQ", "YQ=", "YQ===", "YQ==\n", "Y=Q=", "YR==", "YWJ=", "_w==",
        ] {
            assert!(decode(invalid).is_err(), "accepted {invalid}");
            assert!(
                serde_json::from_value::<SaveDocumentRequest>(serde_json::json!({
                    "path": "文档.md", "bytes": invalid, "expectedFingerprint": "fingerprint"
                }))
                .is_err()
            );
        }
        assert!(
            serde_json::from_value::<SaveDocumentRequest>(serde_json::json!({
                "path": "文档.md", "bytes": [0, 255], "expectedFingerprint": "fingerprint"
            }))
            .is_err()
        );
    }
}
