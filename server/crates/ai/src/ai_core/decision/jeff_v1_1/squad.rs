//! Squad orders (Jeff control groups plan, phase 1; `plans/jeffctl`). Under the 200 APM cap (33
//! commands in any 10 s) Jeff cannot order its army one unit at a time: uncapped it sends about 970
//! army commands a minute in the Pressure games the cap loses (minutes 6-12), nearly all naming one
//! unit. A squad gets one command for all its members when something changes instead.
//!
//! **Lines the game lays out itself.** A FormationMove puts its slots evenly along the drawn line
//! (first and last on its ends) and hands them out by unit id, each unit taking the free slot
//! nearest it; each unit then walks to the tile its slot is in (`move_coordinator/formation`).
//! Drawn through the squad's posts with every gap bent out to one path length, the slots land on
//! the posts, so one command seats every member on a post. Which member gets which post is the
//! game's choice: `line` works it out the game's way, and the sender seats each member on that
//! post. Queue-side lines lost because the senders checked each unit against its own post, and a
//! unit the game swapped never "arrived" (`apmadopt`, 2026-12-05).

use super::*;
use rts_rules::math::GameplayMath as _;

/// The most points a FormationMove takes.
const MAX_LINE_POINTS: usize = 128;
/// The most units one line seats: one point per post and one bend per gap.
pub(in crate::ai_core::decision) const MAX_LINE_UNITS: usize = MAX_LINE_POINTS.div_ceil(2);
/// A slot must land this close to its post.
const SLOT_PX: f32 = 1.0;
/// And this far inside the post's tile, so the game's own float sums put it in that tile too.
const EDGE_PX: f32 = 0.05;

/// Whether a squad switch is on (Jeff's AI V1.1 only; every `ctl*` switch is off by default).
pub(in crate::ai_core::decision) fn on(switch: &str) -> bool {
    !super::off(switch)
}

/// The game's slot spacing for a line of `kind`: the unit's diameter and a quarter tile, at least a
/// tile.
pub(in crate::ai_core::decision) fn spacing(kind: EntityKind, tile: f32) -> f32 {
    let radius = rts_rules::balance::unit_stats(kind)
        .map_or(0.0, |stats| stats.radius)
        .max(rts_rules::balance::unit_placement_radius(kind));
    (2.0 * radius + 0.25 * tile).max(tile)
}

/// One FormationMove seating a squad on its posts.
#[derive(Debug, Clone, PartialEq)]
pub(in crate::ai_core::decision) struct Line {
    /// The line to draw.
    pub(in crate::ai_core::decision) points: Vec<(f32, f32)>,
    /// Each member and the post the game will send it to.
    pub(in crate::ai_core::decision) seats: Vec<(u32, (f32, f32))>,
}

/// A line that seats `members` (id, position) on `posts`, one each, or None when the posts cannot
/// all get a slot (fewer than two, more than `MAX_LINE_UNITS`, a count that differs, two posts in
/// one tile, a bend off the map, or a slot off its post's tile). `bounds`: the map's far corner in
/// world pixels.
pub(in crate::ai_core::decision) fn line(
    members: &[(u32, (f32, f32))],
    posts: &[(f32, f32)],
    spacing: f32,
    bounds: (f32, f32),
    tile: f32,
) -> Option<Line> {
    let n = members.len();
    if n != posts.len() || !(2..=MAX_LINE_UNITS).contains(&n) {
        return None;
    }
    let mut tiles = BTreeSet::new();
    if !posts.iter().all(|post| tiles.insert(cell(*post, tile))) {
        return None;
    }
    let (points, chain) = padded(posts, spacing, bounds)?;
    let slots = slots_on(&points, n);
    let lands = slots.iter().zip(&chain).all(|(slot, post)| {
        d2(*slot, *post) <= SLOT_PX * SLOT_PX && inside_tile(*slot, *post, tile)
    });
    if !lands {
        return None;
    }
    let seats = game_picks(members, &slots)
        .into_iter()
        .map(|(id, slot)| (id, chain[slot]))
        .collect();
    Some(Line { points, seats })
}

/// The game's slot hand-out: units by ascending id, each to the free slot nearest it (ties to the
/// lower slot).
pub(in crate::ai_core::decision) fn game_picks(
    members: &[(u32, (f32, f32))],
    slots: &[(f32, f32)],
) -> Vec<(u32, usize)> {
    let mut units = members.to_vec();
    units.sort_by_key(|(id, _)| *id);
    let mut free: Vec<usize> = (0..slots.len()).collect();
    let mut picks = Vec::with_capacity(units.len());
    for (id, at) in units {
        let Some((index, _)) = free.iter().enumerate().min_by(|(ai, a), (bi, b)| {
            d2(at, slots[**a])
                .total_cmp(&d2(at, slots[**b]))
                .then_with(|| free[*ai].cmp(&free[*bi]))
        }) else {
            break;
        };
        picks.push((id, free.remove(index)));
    }
    picks
}

/// A bent line's path points and the posts on it.
type Padded = (Vec<(f32, f32)>, Vec<(f32, f32)>);

/// A line through every post (nearest-neighbour order from the post farthest from their middle),
/// each gap bent out at its middle to one path length (the longest gap, and a little over the
/// game's spacing so it never folds into a second rank), and the posts in that order.
fn padded(posts: &[(f32, f32)], spacing: f32, bounds: (f32, f32)) -> Option<Padded> {
    let n = posts.len() as f32;
    let mid = posts
        .iter()
        .fold((0.0, 0.0), |s, p| (s.0 + p.0 / n, s.1 + p.1 / n));
    let mut left = posts.to_vec();
    let first = (0..left.len()).max_by(|a, b| {
        d2(left[*a], mid)
            .total_cmp(&d2(left[*b], mid))
            .then(b.cmp(a))
    })?;
    let mut chain = vec![left.remove(first)];
    while let Some(last) = chain.last().copied() {
        let Some(next) = (0..left.len()).min_by(|a, b| {
            d2(left[*a], last)
                .total_cmp(&d2(left[*b], last))
                .then(a.cmp(b))
        }) else {
            break;
        };
        chain.push(left.remove(next));
    }
    let longest = chain
        .windows(2)
        .map(|w| d2(w[0], w[1]).det_sqrt())
        .fold(0.0, f32::max);
    let step = longest.max(spacing * 1.02 + 1.0);
    let inside = |p: (f32, f32)| p.0 >= 0.0 && p.1 >= 0.0 && p.0 <= bounds.0 && p.1 <= bounds.1;
    let mut points = vec![chain[0]];
    for w in chain.windows(2) {
        let (a, b) = (w[0], w[1]);
        let gap = d2(a, b).det_sqrt();
        if step - gap > 0.5 {
            let rise = ((step * 0.5).det_powi(2) - (gap * 0.5).det_powi(2))
                .max(0.0)
                .det_sqrt();
            let middle = ((a.0 + b.0) * 0.5, (a.1 + b.1) * 0.5);
            let across = if gap > 1e-3 {
                (-(b.1 - a.1) / gap, (b.0 - a.0) / gap)
            } else {
                (0.0, 1.0)
            };
            let bend = [1.0, -1.0]
                .into_iter()
                .map(|side| {
                    (
                        middle.0 + across.0 * rise * side,
                        middle.1 + across.1 * rise * side,
                    )
                })
                .find(|p| inside(*p))?;
            points.push(bend);
        }
        points.push(b);
    }
    (points.len() <= MAX_LINE_POINTS).then_some((points, chain))
}

/// The game's slots for `n` units on `points`: evenly spaced by path length, one rank.
fn slots_on(points: &[(f32, f32)], n: usize) -> Vec<(f32, f32)> {
    let mut cumulative = vec![0.0f32];
    for w in points.windows(2) {
        let last = cumulative.last().copied().unwrap_or(0.0);
        cumulative.push(last + d2(w[0], w[1]).det_sqrt());
    }
    let total = cumulative.last().copied().unwrap_or(0.0);
    (0..n)
        .map(|i| {
            let d = if n <= 1 {
                total * 0.5
            } else {
                total * i as f32 / (n - 1) as f32
            };
            let k = cumulative
                .iter()
                .skip(1)
                .position(|c| d <= *c)
                .map_or(points.len() - 1, |k| k + 1);
            let (a, b) = (points[k - 1], points[k]);
            let span = (cumulative[k] - cumulative[k - 1]).max(1e-6);
            let t = ((d - cumulative[k - 1]) / span).clamp(0.0, 1.0);
            (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
        })
        .collect()
}

fn d2(a: (f32, f32), b: (f32, f32)) -> f32 {
    (a.0 - b.0).det_powi(2) + (a.1 - b.1).det_powi(2)
}

fn cell(p: (f32, f32), tile: f32) -> (i64, i64) {
    ((p.0 / tile).floor() as i64, (p.1 / tile).floor() as i64)
}

/// `slot` is in `post`'s tile, and not within `EDGE_PX` of its edge.
fn inside_tile(slot: (f32, f32), post: (f32, f32), tile: f32) -> bool {
    let clear = |v: f32| {
        let off = v - (v / tile).floor() * tile;
        off >= EDGE_PX && tile - off >= EDGE_PX
    };
    cell(slot, tile) == cell(post, tile) && clear(slot.0) && clear(slot.1)
}

/// The centre of the tile `p` is in.
pub(in crate::ai_core::decision) fn tile_centre(p: (f32, f32), tile: f32) -> (f32, f32) {
    (
        ((p.0 / tile).floor() + 0.5) * tile,
        ((p.1 / tile).floor() + 0.5) * tile,
    )
}

#[cfg(test)]
mod tests;
