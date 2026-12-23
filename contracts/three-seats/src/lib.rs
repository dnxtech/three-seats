//! Three rehearsal groups exchange their booked slots in one transaction.
//!
//! A board holds three bookings. The only thing that can change them is `swap`,
//! and `swap` needs a signed authorization from all three holders, each naming
//! the slot that holder gives up and the slot it takes. There is no
//! administrator, no upgrade and no other writer.

#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, IntoVal, String, Vec,
};

/// Every board has exactly this many bookings.
const SEATS: u32 = 3;
/// Longest slot label or group name, in bytes.
const MAX_LABEL: u32 = 48;

/// One group's current booking.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Booking {
    pub group: String,
    pub holder: Address,
    pub slot: String,
}

/// The bookings of one board after `round` exchanges.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Board {
    pub round: u32,
    pub bookings: Vec<Booking>,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    /// A board needs three groups, three slots and three holders.
    NeedThree = 1,
    /// A slot label or group name is empty or longer than 48 bytes.
    BadLabel = 2,
    /// Slots, group names and holders must all be different.
    Duplicate = 3,
    UnknownBoard = 4,
    /// The board has been exchanged since these approvals were prepared.
    StaleRound = 5,
    /// Each group must take one of the other two booked slots, each slot once.
    NotAnExchange = 6,
    /// There is already a board with this number.
    BoardTaken = 7,
}

#[contracttype]
enum DataKey {
    /// Current round of a board.
    Round(u32),
    /// Bookings of a board at one round. Kept, so an exchange can be checked
    /// against the bookings before and after it.
    Bookings(u32, u32),
}

/// Emitted by every exchange. A convenience for indexers, not proof of consent.
#[contractevent]
pub struct Swapped {
    #[topic]
    pub board: u32,
    pub round: u32,
}

#[contract]
pub struct ThreeSeats;

#[contractimpl]
impl ThreeSeats {
    /// Opens a board of synthetic bookings: group `i` holds `slots[i]` and
    /// approves exchanges with `holders[i]`.
    ///
    /// The caller chooses the board number. A shared counter would make two
    /// people booking at the same moment collide, because a transaction has to
    /// declare what it writes before it runs.
    pub fn open(
        env: Env,
        board: u32,
        groups: Vec<String>,
        slots: Vec<String>,
        holders: Vec<Address>,
    ) {
        if env.storage().persistent().has(&DataKey::Round(board)) {
            panic_with_error!(&env, Error::BoardTaken);
        }
        if groups.len() != SEATS || slots.len() != SEATS || holders.len() != SEATS {
            panic_with_error!(&env, Error::NeedThree);
        }
        for label in groups.iter().chain(slots.iter()) {
            if label.is_empty() || label.len() > MAX_LABEL {
                panic_with_error!(&env, Error::BadLabel);
            }
        }
        let mut bookings = Vec::new(&env);
        for i in 0..SEATS {
            let booking = Booking {
                group: groups.get_unchecked(i),
                holder: holders.get_unchecked(i),
                slot: slots.get_unchecked(i),
            };
            let clashes = |other: Booking| {
                other.group == booking.group
                    || other.holder == booking.holder
                    || other.slot == booking.slot
            };
            if bookings.iter().any(clashes) {
                panic_with_error!(&env, Error::Duplicate);
            }
            bookings.push_back(booking);
        }

        keep_contract_alive(&env);
        save(&env, board, 0, &bookings);
    }

    /// Exchanges all three bookings at once: group `i` gives up its slot and
    /// takes `takes[i]`.
    ///
    /// Each holder must authorize exactly `(board, round, give, take)` for its
    /// own booking. If any authorization is missing or names something else,
    /// the whole transaction fails and no booking changes.
    pub fn swap(env: Env, board: u32, round: u32, takes: Vec<String>) {
        let current = read(&env, board);
        if round != current.round {
            panic_with_error!(&env, Error::StaleRound);
        }
        if takes.len() != SEATS {
            panic_with_error!(&env, Error::NeedThree);
        }

        let mut next = Vec::new(&env);
        for (i, booking) in current.bookings.iter().enumerate() {
            let take = takes.get_unchecked(i as u32);
            let is_booked = current.bookings.iter().any(|other| other.slot == take);
            let taken_twice = takes.iter().filter(|other| *other == take).count() > 1;
            if take == booking.slot || !is_booked || taken_twice {
                panic_with_error!(&env, Error::NotAnExchange);
            }
            booking.holder.require_auth_for_args(
                (board, round, booking.slot.clone(), take.clone()).into_val(&env),
            );
            next.push_back(Booking {
                slot: take,
                ..booking
            });
        }

        keep_contract_alive(&env);
        save(&env, board, round + 1, &next);
        Swapped {
            board,
            round: round + 1,
        }
        .publish(&env);
    }

    /// The current bookings of a board.
    pub fn board(env: Env, board: u32) -> Board {
        read(&env, board)
    }

    /// The bookings of a board as they were at `round`.
    pub fn board_at(env: Env, board: u32, round: u32) -> Board {
        let bookings = env
            .storage()
            .persistent()
            .get(&DataKey::Bookings(board, round))
            .unwrap_or_else(|| panic_with_error!(&env, Error::UnknownBoard));
        Board { round, bookings }
    }
}

fn read(env: &Env, board: u32) -> Board {
    let round: u32 = env
        .storage()
        .persistent()
        .get(&DataKey::Round(board))
        .unwrap_or_else(|| panic_with_error!(env, Error::UnknownBoard));
    ThreeSeats::board_at(env.clone(), board, round)
}

/// Stores the bookings of `round` and makes it the current one.
fn save(env: &Env, board: u32, round: u32, bookings: &Vec<Booking>) {
    let storage = env.storage().persistent();
    let longest = env.storage().max_ttl();
    let history = DataKey::Bookings(board, round);
    storage.set(&history, bookings);
    storage.extend_ttl(&history, longest, longest);
    let pointer = DataKey::Round(board);
    storage.set(&pointer, &round);
    storage.extend_ttl(&pointer, longest, longest);
}

fn keep_contract_alive(env: &Env) {
    let longest = env.storage().max_ttl();
    env.storage().instance().extend_ttl(longest, longest);
}

#[cfg(test)]
mod test;
