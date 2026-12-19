use agent_inside::{Agent, Tool, Turn};
use serde_json::{Value, json};
use std::cell::Cell;

#[test]
fn revoke_before_execution_and_hide_on_next_run() {
    let allowed = Cell::new(true);
    let stock =
        Tool::read("stock", "sku", |_| panic!("unauthorized read")).enabled(|| allowed.get());
    let mut agent = Agent::new(
        |_, request| {
            if !allowed.get() {
                assert_eq!(request["tools"], json!([]));
                return Err("hidden");
            }
            if request.get("review").is_some() {
                allowed.set(false);
                return Ok(json!("accept"));
            }
            Ok(json!({"calls":[{"name":"stock","args":{"sku":"red"}}]}))
        },
        [stock],
    );
    assert_eq!(agent.run("Red stock?"), Err("access changed"));
    assert_eq!(agent.run("Red stock?"), Err("hidden"));
}

#[test]
fn invalid_inputs_never_execute() {
    for args in [json!({"sku":42}), json!({}), json!({"sku":"red","other":1})] {
        let stock = Tool::read("stock", "sku", |_| panic!("invalid read"));
        let mut agent = Agent::new(
            |_, r| {
                assert!(r.get("review").is_none());
                Ok(json!({"calls":[{"name":"stock","args":args}]}))
            },
            [stock],
        );
        assert!(agent.run("Red stock?").is_err());
    }
}

fn step(turn: &mut Turn, receipt: Value) -> Value {
    serde_json::from_str(&turn.step(&receipt.to_string()).unwrap()).unwrap()
}

#[test]
fn revocation_during_final_generation_withholds_the_answer() {
    let allowed = Cell::new(true);
    let stock = Tool::read("stock", "sku", |_| Ok(json!(12))).enabled(|| allowed.get());
    let mut agent = Agent::new(
        |_, request| {
            if request.get("review").is_some() {
                return Ok(json!("accept"));
            }
            if request["evidence"][0]["result"] == 12 {
                allowed.set(false);
                return Ok(json!({"text":"12 bottles"}));
            }
            Ok(json!({"calls":[{"name":"stock","args":{"sku":"red"}}]}))
        },
        [stock],
    );
    assert_eq!(agent.run("Red stock?"), Err("access changed"));
    assert!(!allowed.get());
}

#[test]
fn reject_malformed_receipts_without_affecting_another_turn() {
    let mut first = Turn::open(1, "[]").unwrap();
    let mut second = Turn::open(1, "[]").unwrap();
    assert!(first.step("invalid").is_err());
    assert!(first.step(r#"{"value":null}"#).is_err());
    assert!(step(&mut second, json!({"value":null}))["generate"].is_object());
}

#[test]
fn reviewed_reads() {
    use std::cell::RefCell;
    let cases: Vec<Value> = serde_json::from_str(include_str!(
        "../../../test/fixtures/tool-contract/agent-reads.v1.json"
    ))
    .unwrap();
    for case in cases {
        let (mut replies, mut verdicts) = (
            case["generate"].as_array().unwrap().iter(),
            case["review"].as_array().unwrap().iter(),
        );
        let name = case["name"].as_str().unwrap();
        let enabled = Cell::new(true);
        let history = RefCell::new(Vec::new());
        let mut pending_review = None;
        let stock = Tool::read("stock", "sku", |sku| {
            let count = match sku {
                "red" => 12,
                "white" => 4,
                _ => panic!("unknown sku"),
            };
            history
                .borrow_mut()
                .push(json!({"call":{"name":"stock","args":{"sku":sku}},"result":count}));
            Ok(json!(count))
        })
        .enabled(|| enabled.get());
        let mut agent = Agent::new(
            |_, request| {
                assert_eq!(request["evidence"], json!(*history.borrow()));
                assert!(request.get("steerable").is_none());
                if let Some(review) = request.get("review") {
                    assert_eq!(pending_review.take().as_ref(), Some(review), "{name}");
                    enabled.set(name != "revoked");
                    return Ok(verdicts.next().unwrap().clone());
                }
                assert!(request["generate"].get("view").is_none());
                assert!(request["generate"].get("tier").is_none());
                let reply = replies.next().unwrap().as_str().unwrap();
                assert!(pending_review.is_none(), "{name}");
                let Some(sku) = reply.strip_prefix('@') else {
                    return Ok(json!({"text":reply}));
                };
                let call = json!({"name":"stock","args":{"sku":sku}});
                pending_review = Some(call.clone());
                Ok(json!({"calls":[call]}))
            },
            [stock],
        );
        let result = agent.run(name);
        if name == "revoked" {
            assert_eq!(result, Err("access changed"));
        } else {
            assert_eq!(
                result.unwrap(),
                case["generate"]
                    .as_array()
                    .unwrap()
                    .last()
                    .unwrap()
                    .as_str()
                    .unwrap()
            );
        }
        assert!(pending_review.is_none(), "{name}");
        assert_eq!(replies.len() + verdicts.len(), 0);
        let reads: Vec<_> = history
            .borrow()
            .iter()
            .map(|r| r["call"]["args"]["sku"].clone())
            .collect();
        assert_eq!(json!(reads), case["reads"]);
    }
}

#[test]
fn direct_steps_and_wire_receipts_have_identical_results() {
    let catalog = json!([{"name":"stock","kind":"read","parameters":{
        "type":"object","properties":{"sku":{"type":"string"}},"required":["sku"],"additionalProperties":false
    }}])
    .to_string();
    let mut direct = turn_probe::start(4, &catalog).unwrap();
    let mut wire = Turn::open(4, &catalog).unwrap();
    let mut advance = |value: Value| {
        let next = step(&mut wire, json!({"value":value}));
        assert_eq!(direct.step_value(value).unwrap(), next);
        next
    };
    let call = json!({"name":"stock","args":{"sku":"red"}});
    assert!(advance(Value::Null)["generate"].is_object());
    assert_eq!(advance(json!({"calls":[call]}))["review"], call);
    assert_eq!(advance(json!("accept"))["execute"], json!([call]));
    assert!(advance(json!([12]))["generate"].is_object());
    assert_eq!(
        advance(json!({"text":"12 bottles"}))["complete"],
        "12 bottles"
    );
}

#[test]
fn correct_only_from_the_current_question_and_rejected_sku() {
    let cases: Vec<Value> = serde_json::from_str(include_str!(
        "../../../test/fixtures/tool-contract/argument-correction.v1.json"
    ))
    .unwrap();
    for case in cases {
        let question = case["question"].as_str().unwrap();
        let initial = case["initialSku"].as_str().unwrap();
        let reads = Cell::new(0);
        let stock = Tool::read("stock", "sku", |sku| {
            assert_eq!(sku, question);
            reads.set(reads.get() + 1);
            Ok(json!(if sku == "red" { 12 } else { 4 }))
        });
        let model = |question: &str, request: &Value| {
            let rejected = &request["generate"]["rejectedArguments"];
            let result = &request["evidence"][0]["result"];
            if let Some(review) = request.get("review") {
                assert!(request.get("generate").is_none());
                assert!(request.get("rejectedArguments").is_none());
                return Ok(json!(if review["args"]["sku"] == question {
                    "accept"
                } else {
                    "arguments"
                }));
            }
            if !result.is_null() {
                assert!(rejected.is_null());
                return Ok(json!({"text":result.to_string()}));
            }
            let sku = match rejected["sku"].as_str() {
                None => initial,
                Some(sku) if sku == initial && sku != question => question,
                _ => return Err("unexpected rejected SKU"),
            };
            Ok(json!({"calls":[{"name":"stock","args":{"sku":sku}}]}))
        };
        let mut agent = Agent::new(model, [stock]);
        assert_eq!(
            agent.run(question).unwrap(),
            if question == "red" { "12" } else { "4" }
        );
        assert_eq!(reads.get(), 1);
    }
}
