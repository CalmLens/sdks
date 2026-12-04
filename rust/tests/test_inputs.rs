//! Signed test inputs match the shared contract in `testdata/test-inputs.json`.
mod common;
use calmlens::testing::{
    generate_compact_test_code, generate_media_test_code, generate_test_text_code,
    paint_test_image, test_input_for_signal, TestImage, TestInput, TestInputKind, TestInputPreset,
    TestPerson, TestScenario, MEDIA_TEST_SIGNALS, TEST_INPUT_SIGNALS,
};
use calmlens::ErrorCode;
use common::{fixture, typed};
use serde_json::Value;
use sha2::{Digest, Sha256};

/// A case's `input` decoded into the typed scenario, or its `signal`.
fn scenario(case: &Value) -> (Option<TestInput>, Option<&str>) {
    match case.get("input") {
        Some(input) => (Some(typed(input.clone())), None),
        None => (None, Some(case["signal"].as_str().unwrap())),
    }
}
fn with_scenario<T>(case: &Value, run: impl FnOnce(TestScenario<'_>) -> T) -> T {
    match scenario(case) {
        (Some(input), _) => run((&input).into()),
        (_, Some(signal)) => run(signal.into()),
        _ => unreachable!(),
    }
}
fn key(case: &Value) -> &str {
    case["key"].as_str().unwrap()
}

#[test]
fn presets_and_signal_shortcuts_match_the_contract() {
    let fixtures = fixture("test-inputs");
    let presets = fixtures["presets"].as_object().unwrap();
    assert_eq!(presets.len(), TestInputPreset::ALL.len());
    for (name, expected) in presets {
        let preset = match name.as_str() {
            "clean" => TestInputPreset::Clean,
            "limited" => TestInputPreset::Limited,
            "adultImage" => TestInputPreset::AdultImage,
            "adultText" => TestInputPreset::AdultText,
            "regionalDelivery" => TestInputPreset::RegionalDelivery,
            "germany" => TestInputPreset::Germany,
            "mixed" => TestInputPreset::Mixed,
            "oneFace" => TestInputPreset::OneFace,
            "noFace" => TestInputPreset::NoFace,
            "adultFace" => TestInputPreset::AdultFace,
            "minorFace" => TestInputPreset::MinorFace,
            "group" => TestInputPreset::Group,
            "link" => TestInputPreset::Link,
            "pendingReview" => TestInputPreset::PendingReview,
            other => panic!("unknown preset {other}"),
        };
        assert_eq!(
            preset.input(),
            typed::<TestInput>(expected.clone()),
            "{name}"
        );
    }
    assert_eq!(
        typed::<Vec<String>>(fixtures["signals"]["text"].clone()),
        TEST_INPUT_SIGNALS
    );
    assert_eq!(
        typed::<Vec<String>>(fixtures["signals"]["media"].clone()),
        MEDIA_TEST_SIGNALS
    );
    for case in fixtures["signalInputs"].as_array().unwrap() {
        let kind = match case["kind"].as_str().unwrap() {
            "text" => TestInputKind::Text,
            "image" => TestInputKind::Image,
            other => panic!("unknown kind {other}"),
        };
        let signal = case["signal"].as_str().unwrap();
        assert_eq!(
            test_input_for_signal(signal, kind).unwrap(),
            typed::<TestInput>(case["input"].clone()),
            "{signal} {kind:?}"
        );
    }
}

#[test]
fn text_codes_match_the_contract() {
    for case in fixture("test-inputs")["text"].as_array().unwrap() {
        let code = with_scenario(case, |s| generate_test_text_code(s, key(case))).unwrap();
        assert_eq!(code, case["code"].as_str().unwrap(), "{}", case["name"]);
    }
}

#[test]
fn media_phrases_match_the_contract() {
    for case in fixture("test-inputs")["media"].as_array().unwrap() {
        let signal = case["signal"].as_str().unwrap();
        let phrase = generate_media_test_code(signal, key(case)).unwrap();
        assert_eq!(phrase, case["code"].as_str().unwrap(), "{signal}");
    }
}

/// Each cell's level as `packages/sdk-contract/testInputs.ts` records it: "r" for the outer ring,
/// else the data level (0-3) nearest the luma of the cell's top-left pixel.
fn fixture_levels(image: &TestImage, cells: usize) -> String {
    let levels: [i32; 4] = [72, 128, 184, 240];
    let width = image.width as usize;
    let size = width / cells;
    (0..cells * cells)
        .map(|cell| {
            let (row, column) = (cell / cells, cell % cells);
            if row == 0 || column == 0 || row == cells - 1 || column == cells - 1 {
                return "r".to_string();
            }
            let offset = (row * size * width + column * size) * 4;
            let [red, green, blue] =
                [0, 1, 2].map(|channel| i32::from(image.rgba[offset + channel]));
            let luma = (77 * red + 150 * green + 29 * blue) >> 8;
            (0..levels.len())
                .min_by_key(|&index| (levels[index] - luma).abs())
                .unwrap()
                .to_string()
        })
        .collect()
}

/// The RGBA rows of an unfiltered 8-bit RGBA PNG in stored deflate blocks, checking its header.
fn png_rgba(png: &[u8], width: u32, height: u32) -> Vec<u8> {
    assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    let (mut offset, mut header, mut zlib) = (8, Vec::new(), Vec::new());
    while offset < png.len() {
        let length = u32::from_be_bytes(png[offset..offset + 4].try_into().unwrap()) as usize;
        let body = &png[offset + 8..offset + 8 + length];
        match &png[offset + 4..offset + 8] {
            b"IHDR" => header = body.to_vec(),
            b"IDAT" => zlib.extend_from_slice(body),
            _ => {}
        }
        offset += 12 + length;
    }
    let mut expected = width.to_be_bytes().to_vec();
    expected.extend_from_slice(&height.to_be_bytes());
    expected.extend_from_slice(&[8, 6, 0, 0, 0]);
    assert_eq!(header, expected);
    let (mut raw, mut at) = (Vec::new(), 2);
    loop {
        let length = usize::from(u16::from_le_bytes([zlib[at + 1], zlib[at + 2]]));
        raw.extend_from_slice(&zlib[at + 5..at + 5 + length]);
        if zlib[at] == 1 {
            break;
        }
        at += 5 + length;
    }
    let stride = width as usize * 4 + 1;
    raw.chunks(stride)
        .flat_map(|row| {
            assert_eq!(row[0], 0);
            row[1..].to_vec()
        })
        .collect()
}

#[test]
fn test_images_match_the_contract() {
    let fixtures = fixture("test-inputs");
    for case in fixtures["images"].as_array().unwrap() {
        let name = &case["name"];
        let image = with_scenario(case, |s| paint_test_image(s, key(case))).unwrap();
        assert_eq!(
            (u64::from(image.width), u64::from(image.height)),
            (
                case["width"].as_u64().unwrap(),
                case["height"].as_u64().unwrap()
            ),
            "{name}"
        );
        let digest: String = Sha256::digest(&image.rgba)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        assert_eq!(digest, case["rgbaSha256"].as_str().unwrap(), "{name}");
        let cells = case["cells"].as_u64().unwrap() as usize;
        assert_eq!(
            fixture_levels(&image, cells),
            case["levels"].as_str().unwrap(),
            "{name}"
        );
        assert!(
            png_rgba(&image.png, image.width, image.height) == image.rgba,
            "{name}: PNG"
        );
    }
    for case in fixtures["imageRejections"].as_array().unwrap() {
        let error = with_scenario(case, |s| paint_test_image(s, key(case))).unwrap_err();
        assert_eq!(
            error.code(),
            &ErrorCode::InvalidArgument,
            "{}",
            case["name"]
        );
    }
}

/// Whether `value` holds a negative number, which the scenario's unsigned detection values
/// cannot hold.
fn has_negative(value: &Value) -> bool {
    match value {
        Value::Number(number) => number.as_f64().is_some_and(|n| n < 0.0),
        Value::Array(values) => values.iter().any(has_negative),
        Value::Object(fields) => fields.values().any(has_negative),
        _ => false,
    }
}

/// Untyped cases (unknown fields, wrong value types) cannot be expressed in the typed scenario;
/// neither can negative detection values, which its unsigned fields refuse when decoding.
#[test]
fn invalid_test_inputs_are_invalid_arguments() {
    let fixtures = fixture("test-inputs");
    let cases = fixtures["rejections"].as_array().unwrap();
    for case in cases.iter().filter(|case| case["typed"] == true) {
        let name = format!("{} ({})", case["name"], case["kind"]);
        if let Some(input) = case
            .get("input")
            .filter(|input| has_negative(&input["detections"]))
        {
            let decoded = serde_json::from_value::<TestInput>(input.clone());
            assert!(decoded.is_err(), "{name}: decoded");
            continue;
        }
        let error = match case["kind"].as_str().unwrap() {
            "text" => with_scenario(case, |s| generate_test_text_code(s, key(case))),
            "media" => generate_media_test_code(case["signal"].as_str().unwrap(), key(case)),
            other => panic!("unknown kind {other}"),
        }
        .unwrap_err();
        assert_eq!(error.code(), &ErrorCode::InvalidArgument, "{name}");
        // A refused qualifier's details: its category, qualifier, reason and allowed list.
        if let Some(details) = case.get("details") {
            assert_eq!(&Value::Object(error.details().clone()), details, "{name}");
        }
    }
}

/// Each kind of qualifier mistake gets its own `reason` in the error's details, and an unknown
/// qualifier lists the category's allowed qualifiers.
#[test]
fn qualifier_mistakes_have_distinct_reasons() {
    let allowed = &fixture("test-inputs")["qualifiers"];
    let cases = [
        ("harassment", vec!["harassment-insult"], "unknown-qualifier"),
        ("violence", vec!["harassment-abuse"], "unknown-qualifier"),
        ("harassment", vec!["sexual-text"], "unknown-qualifier"),
        ("sexual", vec!["sexual-text"], "input-type-qualifier"),
        (
            "harassment",
            vec!["harassment-abuse", "harassment-abuse"],
            "repeated-qualifier",
        ),
    ];
    for (category, qualifiers, reason) in cases {
        let input: TestInput = typed(serde_json::json!({
            "instances": [{ "category": category, "qualifiers": qualifiers }]
        }));
        let error =
            generate_test_text_code(&input, "0123456789abcdef0123456789abcdef").unwrap_err();
        let details = error.details();
        let name = format!("{category} {qualifiers:?}");
        assert_eq!(error.code(), &ErrorCode::InvalidArgument, "{name}");
        assert_eq!(details["reason"], reason, "{name}");
        assert_eq!(details["category"], category, "{name}");
        assert_eq!(
            details["qualifier"],
            qualifiers[qualifiers.len() - 1],
            "{name}"
        );
        let expected_allowed = (reason == "unknown-qualifier").then(|| &allowed[category]);
        assert_eq!(details.get("allowed"), expected_allowed, "{name}");
    }
}

/// Detection scenarios the typed fields cannot express (fractional, missing or unknown values,
/// other spellings, `null`) are refused when decoding.
#[test]
fn untyped_detection_inputs_are_refused_when_decoding() {
    let fixtures = fixture("test-inputs");
    let cases: Vec<&Value> = fixtures["rejections"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|case| case["typed"] == false && case["input"].get("detections").is_some())
        .collect();
    assert!(cases.len() >= 10, "{} untyped detection cases", cases.len());
    for case in cases {
        let decoded = serde_json::from_value::<TestInput>(case["input"].clone());
        assert!(decoded.is_err(), "{}", case["name"]);
    }
}

/// A detection key given twice in a JSON scenario is refused rather than the last one winning;
/// each scenario is valid with either copy alone.
#[test]
fn duplicated_detection_keys_are_refused() {
    let valid = r#"{"instances":[],"detections":{"people":[{"box":[0,0,1,1],"confidence":5}],"faces":[{"box":[0,0,1,1],"age":{"low":1,"high":2}}]}}"#;
    let decoded: TestInput = serde_json::from_str(valid).unwrap();
    assert_eq!(
        decoded.detections.unwrap().people.unwrap(),
        vec![TestPerson {
            bounding_box: [0, 0, 1, 1],
            confidence: Some(5),
        }]
        .into()
    );
    for duplicated in [
        r#"{"instances":[],"detections":{},"detections":{}}"#,
        r#"{"instances":[],"detections":{"people":[],"people":[]}}"#,
        r#"{"instances":[],"detections":{"faces":[],"faces":"unavailable"}}"#,
        r#"{"instances":[],"detections":{"people":[{"box":[0,0,1,1],"box":[0,0,2,2]}]}}"#,
        r#"{"instances":[],"detections":{"people":[{"box":[0,0,1,1],"confidence":1,"confidence":2}]}}"#,
        r#"{"instances":[],"detections":{"faces":[{"box":[0,0,1,1],"age":"adult","age":"minor"}]}}"#,
        r#"{"instances":[],"detections":{"faces":[{"box":[0,0,1,1],"age":{"low":1,"low":2,"high":3}}]}}"#,
        r#"{"instances":[],"detections":{"faces":[{"box":[0,0,1,1],"age":{"low":1,"high":2,"high":3}}]}}"#,
    ] {
        assert!(
            serde_json::from_str::<TestInput>(duplicated).is_err(),
            "{duplicated}"
        );
    }
}

/// Detection objects given as lists of their values are refused.
#[test]
fn detection_objects_given_as_lists_are_refused() {
    for listed in [
        r#"{"instances":[],"detections":[[]]}"#,
        r#"{"instances":[],"detections":{"people":[[[0,0,1,1]]]}}"#,
        r#"{"instances":[],"detections":{"faces":[[[0,0,1,1],5]]}}"#,
        r#"{"instances":[],"detections":{"faces":[{"box":[0,0,1,1],"age":[1,2]}]}}"#,
    ] {
        assert!(
            serde_json::from_str::<TestInput>(listed).is_err(),
            "{listed}"
        );
    }
}

/// An instance without `qualifiers` has none, and signs as one listing `[]`.
#[test]
fn left_out_qualifiers_sign_as_none() {
    for case in fixture("test-inputs")["defaultQualifiers"]
        .as_array()
        .unwrap()
    {
        let input: TestInput = typed(case["input"].clone());
        let canonical: TestInput = typed(case["canonical"].clone());
        assert_eq!(input, canonical);
        let code = generate_test_text_code(&input, key(case)).unwrap();
        assert_eq!(code, case["code"].as_str().unwrap());
    }
}

#[test]
fn compact_codes_match_the_contract() {
    let compact = &fixture("test-inputs")["compactCodes"];
    for case in compact["codes"].as_array().unwrap() {
        let signal = case["signal"].as_str().unwrap();
        let code = generate_compact_test_code(signal, key(case)).unwrap();
        assert_eq!(code, case["code"].as_str().unwrap(), "{signal}");
        assert_eq!(code.len() as u64, compact["length"].as_u64().unwrap());
    }
    for (signal, key) in [
        ("gore", "0123456789abcdef0123456789abcdef"),
        ("clean", "0123456789ABCDEF0123456789ABCDEF"),
    ] {
        let error = generate_compact_test_code(signal, key).unwrap_err();
        assert_eq!(error.code(), &ErrorCode::InvalidArgument, "{signal}");
    }
}

/// `uncertain` is `true` or left out, and `links` `true` or `"unavailable"`; anything else is
/// refused when decoding.
#[test]
fn uncertain_and_links_take_only_their_values() {
    let decoded: TestInput = serde_json::from_str(
        r#"{"instances":[{"category":"hate","uncertain":true}],"detections":{"links":"unavailable"}}"#,
    )
    .unwrap();
    assert!(decoded.instances[0].uncertain);
    assert_eq!(
        decoded.detections.unwrap().links,
        Some(calmlens::testing::TestLinks::Unavailable)
    );
    for refused in [
        r#"{"instances":[{"category":"hate","uncertain":false}]}"#,
        r#"{"instances":[{"category":"hate","uncertain":"true"}]}"#,
        r#"{"instances":[],"detections":{"links":false}}"#,
        r#"{"instances":[],"detections":{"links":"none"}}"#,
    ] {
        assert!(
            serde_json::from_str::<TestInput>(refused).is_err(),
            "{refused}"
        );
    }
}
