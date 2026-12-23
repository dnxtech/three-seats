//! A Stellar account that one passkey controls.
//!
//! The account approves something only when the passkey signs a WebAuthn
//! assertion whose challenge is the hash of exactly that authorization. It
//! holds no funds in this project; it exists so that a group can approve an
//! exchange with a passkey instead of a wallet.

#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

/// Longest `clientDataJSON` a browser is expected to produce.
const MAX_CLIENT_DATA: usize = 1024;
/// Authenticator data is at least a 32-byte RP id hash, flags and a counter.
const MIN_AUTHENTICATOR_DATA: u32 = 37;
/// Flag bits: the user was present, and was verified (PIN or biometric).
const USER_PRESENT_AND_VERIFIED: u8 = 0x01 | 0x04;
/// A 32-byte challenge is 43 characters of unpadded base64url.
const CHALLENGE_LENGTH: usize = 43;

/// The parts of a WebAuthn assertion, with the signature as `r || s`, low-S.
#[contracttype]
#[derive(Clone)]
pub struct Assertion {
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    pub signature: BytesN<64>,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    BadClientData = 1,
    NotAnAssertion = 2,
    WrongChallenge = 3,
    UserNotVerified = 4,
}

#[derive(serde::Deserialize)]
struct ClientData<'a> {
    #[serde(rename = "type")]
    kind: &'a str,
    challenge: &'a str,
}

#[contracttype]
enum DataKey {
    PublicKey,
}

#[contract]
pub struct PasskeyAccount;

#[contractimpl]
impl PasskeyAccount {
    /// `public_key` is the passkey's P-256 key as an uncompressed point.
    pub fn __constructor(env: Env, public_key: BytesN<65>) {
        env.storage()
            .instance()
            .set(&DataKey::PublicKey, &public_key);
        let longest = env.storage().max_ttl();
        env.storage().instance().extend_ttl(longest, longest);
    }

    pub fn public_key(env: Env) -> BytesN<65> {
        env.storage()
            .instance()
            .get(&DataKey::PublicKey)
            .expect("set by the constructor")
    }
}

#[contractimpl]
impl CustomAccountInterface for PasskeyAccount {
    type Signature = Assertion;
    type Error = Error;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        assertion: Assertion,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let data = &assertion.authenticator_data;
        if data.len() < MIN_AUTHENTICATOR_DATA {
            return Err(Error::NotAnAssertion);
        }
        let flags = data.get_unchecked(32);
        if flags & USER_PRESENT_AND_VERIFIED != USER_PRESENT_AND_VERIFIED {
            return Err(Error::UserNotVerified);
        }
        check_client_data(&assertion.client_data_json, &signature_payload)?;

        // WebAuthn signs sha256(authenticatorData || sha256(clientDataJSON)).
        let mut signed = data.clone();
        signed.append(&Bytes::from(
            env.crypto().sha256(&assertion.client_data_json).to_bytes(),
        ));
        // Traps, and so rejects the authorization, if the signature is wrong.
        env.crypto().secp256r1_verify(
            &PasskeyAccount::public_key(env.clone()),
            &env.crypto().sha256(&signed),
            &assertion.signature,
        );
        Ok(())
    }
}

/// The assertion must be a sign-in whose challenge is this payload.
fn check_client_data(json: &Bytes, payload: &Hash<32>) -> Result<(), Error> {
    let length = json.len() as usize;
    if length > MAX_CLIENT_DATA {
        return Err(Error::BadClientData);
    }
    let mut buffer = [0u8; MAX_CLIENT_DATA];
    json.copy_into_slice(&mut buffer[..length]);
    let (client, _) = serde_json_core::de::from_slice::<ClientData>(&buffer[..length])
        .map_err(|_| Error::BadClientData)?;

    if client.kind != "webauthn.get" {
        return Err(Error::NotAnAssertion);
    }
    if client.challenge.as_bytes() != base64url(&payload.to_array()) {
        return Err(Error::WrongChallenge);
    }
    Ok(())
}

fn base64url(input: &[u8; 32]) -> [u8; CHALLENGE_LENGTH] {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut output = [0u8; CHALLENGE_LENGTH];
    let mut bits: u32 = 0;
    let mut count = 0;
    let mut next = 0;
    for &byte in input {
        bits = (bits << 8) | u32::from(byte);
        count += 8;
        while count >= 6 {
            count -= 6;
            output[next] = ALPHABET[(bits >> count) as usize & 63];
            next += 1;
        }
    }
    // 256 bits leave 4 over after 42 characters.
    output[next] = ALPHABET[(bits << (6 - count)) as usize & 63];
    output
}

#[cfg(test)]
mod test;
