//! Jeff's AI V1.1 APM cap: command helpers (what a command orders, which units it moves,
//! formation line slots and economy keys) for the queue in the parent module.

use super::*;

/// An armed enemy unit (workers and unarmed units don't count).
pub(super) fn armed(e: &AiEntity) -> bool {
    e.kind.is_unit()
        && e.health.current > 0
        && !matches!(e.kind, EntityKind::Worker)
        && rts_rules::balance::unit_stats(e.kind)
            .is_some_and(|s| s.dmg > 0 || e.kind == EntityKind::Artillery)
}

/// Whether a command of this tier may use one of the `left` free slots in the window.
pub(super) fn room(tier: usize, left: usize, (tier2, tier3): (usize, usize)) -> bool {
    match tier {
        0 | 1 => left > 0,
        2 => left > tier2,
        _ => left > tier3,
    }
}

pub(super) fn dist2(a: (f32, f32), b: (f32, f32)) -> f32 {
    let (dx, dy) = (a.0 - b.0, a.1 - b.1);
    dx * dx + dy * dy
}

pub(super) fn sig(command: &SimCommand) -> Option<Sig> {
    match command {
        SimCommand::Move { x, y, .. } => Some(Sig::Move(*x, *y)),
        SimCommand::AttackMove { x, y, .. } => Some(Sig::AttackMove(*x, *y)),
        SimCommand::Attack { target, .. } => Some(Sig::Attack(*target)),
        SimCommand::HoldPosition { .. } => Some(Sig::Hold),
        _ => None,
    }
}

pub(super) fn same_sig(a: Sig, b: Sig, near: f32) -> bool {
    match (a, b) {
        (Sig::Move(ax, ay), Sig::Move(bx, by))
        | (Sig::AttackMove(ax, ay), Sig::AttackMove(bx, by)) => {
            dist2((ax, ay), (bx, by)) <= near * near
        }
        (Sig::Attack(a), Sig::Attack(b)) => a == b,
        (Sig::Hold, Sig::Hold) => true,
        _ => false,
    }
}

/// The units a command orders to stop what they are doing and go (non-queued move/attack/hold).
pub(super) fn replacing_units(command: &SimCommand) -> Option<&[u32]> {
    match command {
        SimCommand::Move {
            units,
            queued: false,
            ..
        }
        | SimCommand::AttackMove {
            units,
            queued: false,
            ..
        }
        | SimCommand::Attack {
            units,
            queued: false,
            ..
        }
        | SimCommand::HoldPosition {
            units,
            queued: false,
        } => Some(units),
        _ => None,
    }
}

/// `apmforget`: the units whose current order this command replaces, for orders the repeat test
/// does not record. In 72 capped games vs Pressure (2026-12-04) Jeff's Hold right after a Tank aim
/// (`PointTanks`) was dropped as a repeat of the Hold before it 2 times in 3, leaving the Tank in
/// its aim order, which does not turn the hull to an attacker (Tank-time aiming 4.0% -> 7.3%).
pub(super) fn order_changing_units(command: &SimCommand) -> Option<&[u32]> {
    match command {
        SimCommand::FormationMove {
            units,
            queued: false,
            ..
        }
        | SimCommand::ClearObstacleArea {
            units,
            queued: false,
            ..
        }
        | SimCommand::AttackTankTrapCluster {
            units,
            queued: false,
            ..
        }
        | SimCommand::Repair {
            units,
            queued: false,
            ..
        }
        | SimCommand::Deconstruct {
            units,
            queued: false,
            ..
        }
        | SimCommand::SetupAntiTankGuns {
            units,
            queued: false,
            ..
        }
        | SimCommand::UseAbility {
            units,
            queued: false,
            ..
        }
        | SimCommand::ArtilleryFire {
            units,
            queued: false,
            ..
        }
        | SimCommand::Gather {
            units,
            queued: false,
            ..
        }
        | SimCommand::Build {
            units,
            queued: false,
            ..
        }
        | SimCommand::PointTanks {
            units,
            queued: false,
            ..
        }
        | SimCommand::TearDownAntiTankGuns { units, .. }
        | SimCommand::VectorField { units, .. }
        | SimCommand::Stop { units } => Some(units),
        _ => None,
    }
}

/// `apmadopt`: the units an unqueued order sends to a place of its own (a move, a line, work).
pub(super) fn relocating_units(command: &SimCommand) -> Option<&[u32]> {
    match command {
        SimCommand::Move {
            units,
            queued: false,
            ..
        }
        | SimCommand::AttackMove {
            units,
            queued: false,
            ..
        }
        | SimCommand::FormationMove {
            units,
            queued: false,
            ..
        }
        | SimCommand::ClearObstacleArea {
            units,
            queued: false,
            ..
        }
        | SimCommand::AttackTankTrapCluster {
            units,
            queued: false,
            ..
        }
        | SimCommand::Repair {
            units,
            queued: false,
            ..
        }
        | SimCommand::Deconstruct {
            units,
            queued: false,
            ..
        }
        | SimCommand::Gather {
            units,
            queued: false,
            ..
        }
        | SimCommand::Build {
            units,
            queued: false,
            ..
        }
        | SimCommand::VectorField { units, .. } => Some(units),
        _ => None,
    }
}

/// `apmadopt`: the point (index into `set`) the game gives each unit of `set` in a line whose slots
/// are the set's own points: by id, each unit takes the free point nearest where it stands (ties by
/// slot order, here the set's). None when a unit's pick is not `margin` nearer than its next (it
/// moves a little before the game reads it) or a unit is unknown.
pub(super) fn game_picks(
    set: &[(u32, (f32, f32))],
    position: impl Fn(u32) -> Option<(f32, f32)>,
    margin: f32,
) -> Option<Vec<usize>> {
    let mut order: Vec<usize> = (0..set.len()).collect();
    order.sort_by_key(|&i| set[i].0);
    let mut free: Vec<usize> = (0..set.len()).collect();
    let mut picks = vec![0; set.len()];
    for i in order {
        let at = position(set[i].0)?;
        let mut ranked: Vec<(f32, usize)> = free
            .iter()
            .map(|&j| (dist2(at, set[j].1).det_sqrt(), j))
            .collect();
        ranked.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let &(best_d, best) = ranked.first()?;
        if ranked.get(1).is_some_and(|(d, _)| d - best_d < margin) {
            return None;
        }
        picks[i] = best;
        free.retain(|&j| j != best);
    }
    Some(picks)
}

/// The units of any unit order (for per-unit ordering).
pub(super) fn command_units(command: &SimCommand) -> &[u32] {
    match command {
        SimCommand::Move { units, .. }
        | SimCommand::FormationMove { units, .. }
        | SimCommand::AttackMove { units, .. }
        | SimCommand::ClearObstacleArea { units, .. }
        | SimCommand::Attack { units, .. }
        | SimCommand::AttackTankTrapCluster { units, .. }
        | SimCommand::Repair { units, .. }
        | SimCommand::Deconstruct { units, .. }
        | SimCommand::SetupAntiTankGuns { units, .. }
        | SimCommand::TearDownAntiTankGuns { units, .. }
        | SimCommand::UseAbility { units, .. }
        | SimCommand::VectorField { units, .. }
        | SimCommand::ArtilleryFire { units, .. }
        | SimCommand::RecastAbility { units, .. }
        | SimCommand::SetAutocast { units, .. }
        | SimCommand::Gather { units, .. }
        | SimCommand::Build { units, .. }
        | SimCommand::PointTanks { units, .. }
        | SimCommand::Stop { units }
        | SimCommand::HoldPosition { units, .. } => units,
        _ => &[],
    }
}

/// The points sorted along their main axis, when the game's formation move (slots evenly spaced
/// along that line, one rank while they are at least `tile` apart on average) puts a slot within
/// `dev` of every point.
pub(super) fn formation_line(
    points: &[(f32, f32)],
    tile: f32,
    dev: f32,
) -> Option<Vec<(f32, f32)>> {
    let n = points.len();
    if n < 2 {
        return None;
    }
    let (cx, cy) = points.iter().fold((0.0, 0.0), |s, p| {
        (s.0 + p.0 / n as f32, s.1 + p.1 / n as f32)
    });
    let (mut sxx, mut syy, mut sxy) = (0.0f32, 0.0f32, 0.0f32);
    for p in points {
        sxx += (p.0 - cx) * (p.0 - cx);
        syy += (p.1 - cy) * (p.1 - cy);
        sxy += (p.0 - cx) * (p.1 - cy);
    }
    let angle = 0.5 * (2.0 * sxy).det_atan2(sxx - syy);
    let (ux, uy) = (angle.det_cos(), angle.det_sin());
    let mut sorted = points.to_vec();
    sorted.sort_by(|a, b| {
        ((a.0 - cx) * ux + (a.1 - cy) * uy).total_cmp(&((b.0 - cx) * ux + (b.1 - cy) * uy))
    });
    let mut cumulative = vec![0.0f32];
    for w in sorted.windows(2) {
        let last = cumulative.last().copied().unwrap_or(0.0);
        cumulative.push(last + dist2(w[0], w[1]).det_sqrt());
    }
    let total = cumulative.last().copied().unwrap_or(0.0);
    if total / ((n - 1) as f32) < tile {
        return None;
    }
    for (i, want) in sorted.iter().enumerate() {
        let d = total * i as f32 / (n - 1) as f32;
        let k = cumulative
            .iter()
            .skip(1)
            .position(|c| d <= *c)
            .map_or(n - 1, |k| k + 1);
        let (a, b) = (sorted[k - 1], sorted[k]);
        let span = (cumulative[k] - cumulative[k - 1]).max(1e-6);
        let t = ((d - cumulative[k - 1]) / span).clamp(0.0, 1.0);
        let slot = (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
        if dist2(slot, *want) > dev * dev {
            return None;
        }
    }
    Some(sorted)
}

/// The game's formation slots: evenly spaced along the polyline (one rank).
pub(super) fn line_slots(line: &[(f32, f32)]) -> Vec<(f32, f32)> {
    let n = line.len();
    if n < 2 {
        return line.to_vec();
    }
    let mut cumulative = vec![0.0f32];
    for w in line.windows(2) {
        let last = cumulative.last().copied().unwrap_or(0.0);
        cumulative.push(last + dist2(w[0], w[1]).det_sqrt());
    }
    let total = cumulative.last().copied().unwrap_or(0.0);
    (0..n)
        .map(|i| {
            let d = total * i as f32 / (n - 1) as f32;
            let k = cumulative
                .iter()
                .skip(1)
                .position(|c| d <= *c)
                .map_or(n - 1, |k| k + 1);
            let (a, b) = (line[k - 1], line[k]);
            let span = (cumulative[k] - cumulative[k - 1]).max(1e-6);
            let t = ((d - cumulative[k - 1]) / span).clamp(0.0, 1.0);
            (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
        })
        .collect()
}

/// A bent line's path points and the game's slots on it.
pub(super) type Line = (Vec<(f32, f32)>, Vec<(f32, f32)>);

/// `apmpad`: a line through every point of `set` (nearest-neighbour order, from the point farthest
/// from their middle), each gap bent out at its middle to one path length (the longest gap, at least
/// `spacing`), and the game's slots on it: evenly spaced by path length, so one on every point.
/// None when a bend would leave the map (the game would move it) or a slot misses its point by
/// more than `dev`.
pub(super) fn padded_line(
    set: &[(u32, (f32, f32))],
    spacing: f32,
    bounds: (f32, f32),
    dev: f32,
    tile: f32,
) -> Option<Line> {
    let n = set.len();
    if !(2..=PAD_UNITS).contains(&n) {
        return None;
    }
    let mid = set.iter().fold((0.0, 0.0), |s, (_, p)| {
        (s.0 + p.0 / n as f32, s.1 + p.1 / n as f32)
    });
    let mut left: Vec<(f32, f32)> = set.iter().map(|(_, p)| *p).collect();
    let first = (0..n).max_by(|a, b| {
        dist2(left[*a], mid)
            .total_cmp(&dist2(left[*b], mid))
            .then(b.cmp(a))
    })?;
    let mut chain = vec![left.remove(first)];
    while let Some(last) = chain.last().copied() {
        let Some(next) = (0..left.len()).min_by(|a, b| {
            dist2(left[*a], last)
                .total_cmp(&dist2(left[*b], last))
                .then(a.cmp(b))
        }) else {
            break;
        };
        chain.push(left.remove(next));
    }
    let longest = chain
        .windows(2)
        .map(|w| dist2(w[0], w[1]).det_sqrt())
        .fold(0.0, f32::max);
    // Every gap as long as the longest, which needs no bend (nor do evenly spaced points); a
    // little over the game's own spacing, so it never folds the line into a second rank.
    let step = longest.max(spacing * 1.02 + 1.0);
    let mut line = vec![chain[0]];
    for w in chain.windows(2) {
        let (a, b) = (w[0], w[1]);
        let gap = dist2(a, b).det_sqrt();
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
            let inside =
                |p: (f32, f32)| p.0 >= 0.0 && p.1 >= 0.0 && p.0 <= bounds.0 && p.1 <= bounds.1;
            let bend = [1.0, -1.0]
                .into_iter()
                .map(|side| {
                    (
                        middle.0 + across.0 * rise * side,
                        middle.1 + across.1 * rise * side,
                    )
                })
                .find(|p| inside(*p))?;
            line.push(bend);
        }
        line.push(b);
    }
    if line.len() > MAX_LINE_POINTS {
        return None;
    }
    let slots = slots_on(&line, n);
    let lands = slots
        .iter()
        .zip(&chain)
        .all(|(slot, want)| dist2(*slot, *want) <= dev * dev && same_tile(*slot, *want, tile));
    lands.then_some((line, slots))
}

/// The game sends a unit to the tile its point is in: true when `slot` is in `want`'s tile, and not
/// within `PAD_EDGE_PX` of its edge (so the game's own float sums land there too).
pub(super) fn same_tile(slot: (f32, f32), want: (f32, f32), tile: f32) -> bool {
    let cell = |v: f32| (v / tile).floor();
    let clear = |v: f32| {
        let off = v - cell(v) * tile;
        off >= PAD_EDGE_PX && tile - off >= PAD_EDGE_PX
    };
    cell(slot.0) == cell(want.0) && cell(slot.1) == cell(want.1) && clear(slot.0) && clear(slot.1)
}

/// The game's formation slots for `n` units: evenly spaced by path length along `line` (one rank).
pub(super) fn slots_on(line: &[(f32, f32)], n: usize) -> Vec<(f32, f32)> {
    let mut cumulative = vec![0.0f32];
    for w in line.windows(2) {
        let last = cumulative.last().copied().unwrap_or(0.0);
        cumulative.push(last + dist2(w[0], w[1]).det_sqrt());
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
                .map_or(line.len() - 1, |k| k + 1);
            let (a, b) = (line[k - 1], line[k]);
            let span = (cumulative[k] - cumulative[k - 1]).max(1e-6);
            let t = ((d - cumulative[k - 1]) / span).clamp(0.0, 1.0);
            (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
        })
        .collect()
}

/// `apmown`: the game hands out formation slots to units by id, each taking the free slot nearest
/// where it stands. True when that gives every unit a slot within `dev` of its own point, and the
/// next free slot is at least `margin` farther (units move a little before the game reads it).
pub(super) fn own_slots(
    set: &[(u32, (f32, f32))],
    line: &[(f32, f32)],
    position: impl Fn(u32) -> Option<(f32, f32)>,
    dev: f32,
    margin: f32,
) -> bool {
    own_slots_at(set, &line_slots(line), position, dev, margin)
}

/// `own_slots` with the slots given.
pub(super) fn own_slots_at(
    set: &[(u32, (f32, f32))],
    slots: &[(f32, f32)],
    position: impl Fn(u32) -> Option<(f32, f32)>,
    dev: f32,
    margin: f32,
) -> bool {
    if slots.len() != set.len() {
        return false;
    }
    let mut free: Vec<usize> = (0..slots.len()).collect();
    let mut units: Vec<(u32, (f32, f32))> = set.to_vec();
    units.sort_by_key(|(id, _)| *id);
    for (id, point) in units {
        let Some(at) = position(id) else {
            return false;
        };
        let mut ranked: Vec<(f32, usize)> = free
            .iter()
            .map(|&i| (dist2(at, slots[i]).det_sqrt(), i))
            .collect();
        ranked.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let Some(&(best_d, best)) = ranked.first() else {
            return false;
        };
        if dist2(slots[best], point) > dev * dev
            || ranked.get(1).is_some_and(|(d, _)| d - best_d < margin)
        {
            return false;
        }
        free.retain(|&i| i != best);
    }
    true
}

/// Economy: training, rallies, builds, research, production repeat, and other orders to no unit.
/// A few commands a minute; with `apmeco` they go before everything else.
pub(super) fn is_econ(command: &SimCommand) -> bool {
    matches!(
        command,
        SimCommand::Train { .. }
            | SimCommand::SetRally { .. }
            | SimCommand::Research { .. }
            | SimCommand::Build { .. }
            | SimCommand::AdjustProductionRepeat { .. }
    ) || command_units(command).is_empty()
}

/// What an economy order is for: one waiting order per key.
pub(super) fn econ_key(command: &SimCommand) -> Option<String> {
    match command {
        SimCommand::Train { building, unit } => Some(format!("train {building} {unit:?}")),
        SimCommand::SetRally { building, kind, .. } => Some(format!("rally {building} {kind:?}")),
        SimCommand::Research { building, upgrade } => {
            Some(format!("research {building} {upgrade:?}"))
        }
        SimCommand::Build {
            building,
            tile_x,
            tile_y,
            ..
        } => Some(format!("build {building:?} {tile_x} {tile_y}")),
        SimCommand::AdjustProductionRepeat {
            buildings, unit, ..
        } => Some(format!("repeat {buildings:?} {unit:?}")),
        SimCommand::PointTanks {
            units,
            queued: false,
            ..
        } => Some(format!("point {units:?}")),
        _ => None,
    }
}

pub(super) fn units_of_movement(command: &SimCommand) -> Option<&[u32]> {
    match command {
        SimCommand::Move { units, .. }
        | SimCommand::AttackMove { units, .. }
        | SimCommand::Attack { units, .. }
        | SimCommand::HoldPosition { units, .. } => Some(units),
        _ => None,
    }
}

pub(super) fn kind_name(command: &SimCommand) -> String {
    let debug = format!("{command:?}");
    debug
        .split(|c: char| !c.is_alphanumeric())
        .next()
        .unwrap_or("")
        .to_string()
}

pub(super) fn units_mut(command: &mut SimCommand) -> Option<&mut Vec<u32>> {
    match command {
        SimCommand::Move { units, .. }
        | SimCommand::AttackMove { units, .. }
        | SimCommand::Attack { units, .. }
        | SimCommand::HoldPosition { units, .. } => Some(units),
        _ => None,
    }
}

/// Two non-queued moves (or attack-moves) to points at most `near` apart (exactly the same point
/// when `near` is 0).
pub(super) fn same_order(a: &SimCommand, b: &SimCommand, near: f32) -> bool {
    let close = |ax: f32, ay: f32, bx: f32, by: f32| {
        (ax.to_bits() == bx.to_bits() && ay.to_bits() == by.to_bits())
            || (near > 0.0 && dist2((ax, ay), (bx, by)) <= near * near)
    };
    match (a, b) {
        (
            SimCommand::Move {
                x: ax,
                y: ay,
                queued: false,
                ..
            },
            SimCommand::Move {
                x: bx,
                y: by,
                queued: false,
                ..
            },
        )
        | (
            SimCommand::AttackMove {
                x: ax,
                y: ay,
                queued: false,
                ..
            },
            SimCommand::AttackMove {
                x: bx,
                y: by,
                queued: false,
                ..
            },
        ) => close(*ax, *ay, *bx, *by),
        _ => false,
    }
}

/// Point a queued move/attack-move at a newer order's point.
pub(super) fn retarget(queued: &mut SimCommand, newer: &SimCommand) {
    if let (
        SimCommand::Move { x, y, .. } | SimCommand::AttackMove { x, y, .. },
        SimCommand::Move { x: nx, y: ny, .. } | SimCommand::AttackMove { x: nx, y: ny, .. },
    ) = (queued, newer)
    {
        *x = *nx;
        *y = *ny;
    }
}
