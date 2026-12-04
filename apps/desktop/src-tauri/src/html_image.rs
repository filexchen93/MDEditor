use regex::Regex;
use std::sync::OnceLock;

fn decode_attribute(value: &str) -> String {
    static ENTITIES: OnceLock<Regex> = OnceLock::new();
    ENTITIES
        .get_or_init(|| {
            Regex::new(r"&(?:amp|quot|apos|lt|gt|#[0-9]+|#x[0-9a-fA-F]+);").expect("entity pattern")
        })
        .replace_all(value, |captures: &regex::Captures<'_>| {
            let entity = &captures[0];
            let decoded = match entity {
                "&amp;" => Some('&'),
                "&quot;" => Some('"'),
                "&apos;" => Some('\''),
                "&lt;" => Some('<'),
                "&gt;" => Some('>'),
                _ => {
                    let number = &entity[2..entity.len() - 1];
                    let parsed = if let Some(hex) = number.strip_prefix('x') {
                        u32::from_str_radix(hex, 16)
                    } else {
                        number.parse::<u32>()
                    };
                    parsed.ok().and_then(char::from_u32)
                }
            };
            decoded
                .map(|value| value.to_string())
                .unwrap_or_else(|| entity.to_owned())
        })
        .into_owned()
}

/// Quoted HTML image sources on a Markdown line. Offsets address only the URL.
type ImageTarget = (usize, usize, String);
pub(crate) fn scan(
    line: &str,
    code_spans: &[(usize, usize)],
    in_comment: &mut bool,
) -> (Vec<ImageTarget>, Vec<(usize, usize)>) {
    let bytes = line.as_bytes();
    let mut cursor = 0;
    let mut result = Vec::new();
    let mut tags = Vec::new();
    while cursor < bytes.len() {
        if *in_comment {
            let close = line[cursor..].find("-->");
            let end = close.map_or(bytes.len(), |offset| cursor + offset + 3);
            tags.push((cursor, end));
            cursor = end;
            *in_comment = close.is_none();
            continue;
        }
        let Some(relative) = line[cursor..].find('<') else {
            break;
        };
        let start = cursor + relative;
        if let Some((_, end)) = code_spans
            .iter()
            .find(|(from, to)| start >= *from && start < *to)
        {
            cursor = *end;
            continue;
        }
        if line[..start]
            .bytes()
            .rev()
            .take_while(|byte| *byte == b'\\')
            .count()
            % 2
            == 1
        {
            cursor = start + 1;
            continue;
        }
        if line[start..].starts_with("<!--") {
            cursor = start;
            *in_comment = true;
            continue;
        }
        let name_start = start + 1 + usize::from(bytes.get(start + 1) == Some(&b'/'));
        if !bytes.get(name_start).is_some_and(u8::is_ascii_alphabetic) {
            cursor = start + 1;
            continue;
        }
        let mut name_end = name_start;
        while name_end < bytes.len()
            && (bytes[name_end].is_ascii_alphanumeric() || matches!(bytes[name_end], b'-' | b':'))
        {
            name_end += 1;
        }
        if !bytes
            .get(name_end)
            .is_some_and(|byte| byte.is_ascii_whitespace() || *byte == b'>')
            && bytes.get(name_end..name_end + 2) != Some(b"/>")
        {
            cursor = start + 1;
            continue;
        }
        let mut end = start + 1;
        let mut quote = None;
        while end < bytes.len() {
            match (quote, bytes[end]) {
                (Some(open), byte) if open == byte => quote = None,
                (None, b'\'' | b'"') => quote = Some(bytes[end]),
                (None, b'>') => break,
                _ => {}
            }
            end += 1;
        }
        if end == bytes.len() {
            break;
        }
        cursor = end + 1;
        tags.push((start, cursor));
        if line[..start]
            .bytes()
            .rev()
            .take_while(|byte| *byte == b'\\')
            .count()
            % 2
            == 1
            || !bytes
                .get(start + 1..start + 4)
                .is_some_and(|name| name.eq_ignore_ascii_case(b"img"))
            || !bytes.get(start + 4).is_some_and(u8::is_ascii_whitespace)
        {
            continue;
        }
        let mut attribute = start + 4;
        let mut image_source = None;
        while attribute < end {
            while attribute < end && bytes[attribute].is_ascii_whitespace() {
                attribute += 1;
            }
            if attribute == end || bytes[attribute] == b'/' {
                break;
            }
            let name_start = attribute;
            while attribute < end && bytes[attribute].is_ascii_alphabetic() {
                attribute += 1;
            }
            if attribute == name_start {
                break;
            }
            let name = &line[name_start..attribute];
            while attribute < end && bytes[attribute].is_ascii_whitespace() {
                attribute += 1;
            }
            if attribute == end || bytes[attribute] != b'=' {
                break;
            }
            attribute += 1;
            while attribute < end && bytes[attribute].is_ascii_whitespace() {
                attribute += 1;
            }
            if attribute == end || !matches!(bytes[attribute], b'\'' | b'"') {
                break;
            }
            let delimiter = bytes[attribute];
            let value_start = attribute + 1;
            attribute = value_start;
            while attribute < end && bytes[attribute] != delimiter {
                attribute += 1;
            }
            if attribute == end {
                break;
            }
            if name.eq_ignore_ascii_case("src") && image_source.is_none() {
                image_source = Some((
                    value_start,
                    attribute,
                    decode_attribute(&line[value_start..attribute]),
                ));
            }
            attribute += 1;
        }
        if let Some(source) = image_source {
            result.push(source);
        }
    }
    (result, tags)
}

#[cfg(test)]
mod tests {
    use super::scan;
    #[test]
    fn reads_quoted_image_sources_without_matching_comments_or_nested_attribute_text() {
        let source = r#"<!-- <img src="ignored.png"> --> <span title='<img src="ignored.png">'></span> <p align="center"><IMG alt="图 > 1" src='assets/a&amp;b&#32;1.png' width="320"></p>"#;
        let found = scan(source, &[], &mut false).0;
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].2, "assets/a&b 1.png");
        assert_eq!(&source[found[0].0..found[0].1], "assets/a&amp;b&#32;1.png");
        assert!(scan(r#"\<img src="escaped.png">"#, &[], &mut false)
            .0
            .is_empty());
    }
}
