//! Crate-internal tactical pieces shared by built-in strategies: the incident response first
//! written for Pressure and Pressure's staging lines, both also used by Eco. They emit commands
//! and carry policy, so they stay out of the public SDK.
use rts_rules::math::GameplayMath as _;

pub(crate) mod army;
pub(crate) mod attack_group;
pub(crate) mod rally_line;
pub(crate) mod response;
pub(crate) mod staging;
pub(crate) use staging::{ground_reachable, StagingLine};

pub(crate) type Point = (f32, f32);

pub(crate) fn distance(a: Point, b: Point) -> f32 {
    (a.0 - b.0).det_hypot(a.1 - b.1)
}
