extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    vec,
};

struct Fixture {
    env: Env,
    client: ThreeSeatsClient<'static>,
    holders: [Address; 3],
    board: u32,
}

fn labels(env: &Env, values: [&str; 3]) -> Vec<String> {
    vec![
        env,
        String::from_str(env, values[0]),
        String::from_str(env, values[1]),
        String::from_str(env, values[2]),
    ]
}

const GROUPS: [&str; 3] = ["Brass", "Choir", "Strings"];
const SLOTS: [&str; 3] = ["18:00", "19:30", "21:00"];
const ROTATED: [&str; 3] = ["19:30", "21:00", "18:00"];

fn fixture() -> Fixture {
    let env = Env::default();
    let id = env.register(ThreeSeats, ());
    let client = ThreeSeatsClient::new(&env, &id);
    let holders = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    let board = 41;
    client.open(
        &board,
        &labels(&env, GROUPS),
        &labels(&env, SLOTS),
        &Vec::from_array(&env, holders.clone()),
    );
    Fixture {
        env,
        client,
        holders,
        board,
    }
}

/// Which `(give, take)` one holder signs for.
type Approval<'a> = (usize, &'a str, &'a str);

/// Calls `swap(takes)` with only the given holder approvals.
fn swap_with(f: &Fixture, takes: [&str; 3], approvals: &[Approval]) -> bool {
    let env = &f.env;
    let invokes: std::vec::Vec<(Address, MockAuthInvoke)> = approvals
        .iter()
        .map(|&(who, give, take)| {
            let args = (
                f.board,
                0u32,
                String::from_str(env, give),
                String::from_str(env, take),
            )
                .into_val(env);
            (
                f.holders[who].clone(),
                MockAuthInvoke {
                    contract: &f.client.address,
                    fn_name: "swap",
                    args,
                    sub_invokes: &[],
                },
            )
        })
        .collect();
    let auths: std::vec::Vec<MockAuth> = invokes
        .iter()
        .map(|(address, invoke)| MockAuth { address, invoke })
        .collect();
    f.client
        .mock_auths(&auths)
        .try_swap(&f.board, &0, &labels(env, takes))
        .is_ok()
}

fn slots(f: &Fixture) -> std::vec::Vec<String> {
    f.client
        .board(&f.board)
        .bookings
        .iter()
        .map(|booking| booking.slot)
        .collect()
}

fn text(f: &Fixture, values: [&str; 3]) -> std::vec::Vec<String> {
    labels(&f.env, values).iter().collect()
}

const ALL: [Approval; 3] = [
    (0, "18:00", "19:30"),
    (1, "19:30", "21:00"),
    (2, "21:00", "18:00"),
];

#[test]
fn three_matching_approvals_rotate_every_booking() {
    let f = fixture();
    assert!(swap_with(&f, ROTATED, &ALL));

    assert_eq!(slots(&f), text(&f, ROTATED));
    assert_eq!(f.client.board(&f.board).round, 1);
    let before = f.client.board_at(&f.board, &0);
    assert_eq!(before.bookings.get_unchecked(0).slot, text(&f, SLOTS)[0]);
}

#[test]
fn a_missing_approval_changes_nothing() {
    for missing in 0..3 {
        let f = fixture();
        let mut approvals = ALL.to_vec();
        approvals.remove(missing);
        assert!(!swap_with(&f, ROTATED, &approvals));
        assert_eq!(slots(&f), text(&f, SLOTS));
        assert_eq!(f.client.board(&f.board).round, 0);
    }
}

#[test]
fn an_approval_for_a_different_slot_changes_nothing() {
    let f = fixture();
    // The third group agreed to take 19:30, not 18:00.
    let approvals = [ALL[0], ALL[1], (2, "21:00", "19:30")];
    assert!(!swap_with(&f, ROTATED, &approvals));
    assert_eq!(slots(&f), text(&f, SLOTS));
}

#[test]
fn approvals_cannot_be_used_for_the_other_rotation() {
    let f = fixture();
    assert!(!swap_with(&f, ["21:00", "18:00", "19:30"], &ALL));
    assert_eq!(slots(&f), text(&f, SLOTS));
}

#[test]
fn without_holder_approvals_nobody_can_swap() {
    let f = fixture();
    let takes = labels(&f.env, ROTATED);
    // Whoever submits the transaction, including whoever opened the board.
    assert!(f.client.try_swap(&f.board, &0, &takes).is_err());
    assert_eq!(slots(&f), text(&f, SLOTS));
}

#[test]
fn each_holder_is_asked_for_their_own_exact_move() {
    let f = fixture();
    f.env.mock_all_auths();
    f.client.swap(&f.board, &0, &labels(&f.env, ROTATED));

    let asked = f.env.auths();
    assert_eq!(asked.len(), 3);
    for (i, (address, _)) in asked.iter().enumerate() {
        assert_eq!(address, &f.holders[i]);
    }
}

#[test]
fn only_a_full_exchange_of_the_booked_slots_is_accepted() {
    let f = fixture();
    f.env.mock_all_auths();
    for takes in [
        SLOTS,                       // nobody moves
        ["19:30", "18:00", "21:00"], // one group stays
        ["19:30", "19:30", "18:00"], // one slot twice
        ["19:30", "21:00", "23:00"], // a slot nobody holds
    ] {
        let result = f.client.try_swap(&f.board, &0, &labels(&f.env, takes));
        assert_eq!(result, Err(Ok(Error::NotAnExchange.into())), "{takes:?}");
    }
    assert_eq!(slots(&f), text(&f, SLOTS));
}

#[test]
fn approvals_of_an_earlier_round_are_refused() {
    let f = fixture();
    f.env.mock_all_auths();
    f.client.swap(&f.board, &0, &labels(&f.env, ROTATED));
    let result = f.client.try_swap(&f.board, &0, &labels(&f.env, ROTATED));
    assert_eq!(result, Err(Ok(Error::StaleRound.into())));
}

#[test]
fn a_board_needs_three_different_groups_slots_and_holders() {
    let f = fixture();
    let env = &f.env;
    let holders = Vec::from_array(env, f.holders.clone());
    let same = Vec::from_array(
        env,
        [
            f.holders[0].clone(),
            f.holders[0].clone(),
            f.holders[2].clone(),
        ],
    );
    let duplicate = Err(Ok(Error::Duplicate.into()));
    assert_eq!(
        f.client
            .try_open(&1, &labels(env, GROUPS), &labels(env, SLOTS), &same),
        duplicate
    );
    assert_eq!(
        f.client.try_open(
            &1,
            &labels(env, GROUPS),
            &labels(env, ["18:00", "18:00", "21:00"]),
            &holders
        ),
        duplicate
    );
    assert_eq!(
        f.client.try_open(
            &1,
            &labels(env, ["Brass", "", "Strings"]),
            &labels(env, SLOTS),
            &holders
        ),
        Err(Ok(Error::BadLabel.into()))
    );
    assert_eq!(
        f.client.try_open(
            &1,
            &vec![env, String::from_str(env, "Brass")],
            &labels(env, SLOTS),
            &holders
        ),
        Err(Ok(Error::NeedThree.into()))
    );
    assert_eq!(f.client.try_board(&99), Err(Ok(Error::UnknownBoard.into())));
}

#[test]
fn a_board_number_cannot_be_reused() {
    let f = fixture();
    let env = &f.env;
    let holders = Vec::from_array(env, f.holders.clone());
    let again = f.client.try_open(
        &f.board,
        &labels(env, ["Harps", "Drums", "Flutes"]),
        &labels(env, SLOTS),
        &holders,
    );
    assert_eq!(again, Err(Ok(Error::BoardTaken.into())));
    let first = f.client.board(&f.board).bookings.get_unchecked(0);
    assert_eq!(first.group, String::from_str(env, GROUPS[0]));
}
