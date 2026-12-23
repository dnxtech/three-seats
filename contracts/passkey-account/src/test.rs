extern crate std;

use super::*;
use p256::ecdsa::{signature::hazmat::PrehashSigner, Signature, SigningKey};
use soroban_sdk::{Address, IntoVal};
use std::{format, string::String, vec::Vec as StdVec};

const PAYLOAD: [u8; 32] = [7; 32];

fn key(seed: u8) -> SigningKey {
    SigningKey::from_slice(&[seed; 32]).unwrap()
}

fn account(env: &Env, key: &SigningKey) -> Address {
    let point = key.verifying_key().to_encoded_point(false);
    let bytes: [u8; 65] = point.as_bytes().try_into().unwrap();
    let public_key = BytesN::from_array(env, &bytes);
    env.register(PasskeyAccount, (public_key,))
}

fn client_data(kind: &str, payload: [u8; 32]) -> String {
    let challenge = base64url(&payload);
    let challenge = std::str::from_utf8(&challenge).unwrap();
    format!(
        r#"{{"type":"{kind}","challenge":"{challenge}","origin":"http://localhost:4303","crossOrigin":false}}"#
    )
}

/// What a browser returns when the passkey signs `json`.
fn assertion(env: &Env, signer: &SigningKey, flags: u8, json: &str) -> Assertion {
    let mut data = [0u8; 37];
    data[32] = flags;
    let mut signed: StdVec<u8> = data.to_vec();
    let json = Bytes::from_slice(env, json.as_bytes());
    signed.extend_from_slice(&env.crypto().sha256(&json).to_array());
    let digest = env
        .crypto()
        .sha256(&Bytes::from_slice(env, &signed))
        .to_array();
    let signature: Signature = signer.sign_prehash(&digest).unwrap();
    let signature = signature.normalize_s().unwrap_or(signature);
    Assertion {
        authenticator_data: Bytes::from_array(env, &data),
        client_data_json: json,
        signature: BytesN::from_array(env, &signature.to_bytes().into()),
    }
}

fn check(env: &Env, account: &Address, assertion: Assertion) -> bool {
    env.try_invoke_contract_check_auth::<Error>(
        account,
        &BytesN::from_array(env, &PAYLOAD),
        assertion.into_val(env),
        &Vec::new(env),
    )
    .is_ok()
}

#[test]
fn base64url_matches_the_standard_encoding() {
    assert_eq!(
        &base64url(&[0xff; 32]),
        b"__________________________________________8"
    );
    assert_eq!(
        &base64url(&[0; 32]),
        b"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
    );
}

#[test]
fn the_passkey_approves_the_payload_it_signed() {
    let env = Env::default();
    let owner = key(1);
    let id = account(&env, &owner);
    let json = client_data("webauthn.get", PAYLOAD);
    assert!(check(&env, &id, assertion(&env, &owner, 0x05, &json)));
}

#[test]
fn anything_else_is_refused() {
    let env = Env::default();
    let owner = key(1);
    let id = account(&env, &owner);
    let good = client_data("webauthn.get", PAYLOAD);

    let another_payload = client_data("webauthn.get", [8; 32]);
    let registration = client_data("webauthn.create", PAYLOAD);
    let refused = [
        ("another passkey", assertion(&env, &key(2), 0x05, &good)),
        (
            "another payload",
            assertion(&env, &owner, 0x05, &another_payload),
        ),
        (
            "not an assertion",
            assertion(&env, &owner, 0x05, &registration),
        ),
        ("user not verified", assertion(&env, &owner, 0x01, &good)),
        ("not JSON", assertion(&env, &owner, 0x05, "challenge")),
    ];
    for (reason, attempt) in refused {
        assert!(!check(&env, &id, attempt), "{reason}");
    }
}
