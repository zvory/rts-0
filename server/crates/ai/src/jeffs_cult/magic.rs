//! Magic Adept micro: Shield and Vector Field.
//!
//! How Shield works (sim `EntityStore::shielded_damage`, game of 2026-11-27): a Shield is a fixed
//! 2.1-tile bubble with 150 HP that lasts 10 s (a Master's: 300 HP, 15 s); the cooldown is 10 s, so
//! one Adept can keep one up. Friendly units inside, and friendly buildings at least half covered
//! by it, take no damage from fire that starts outside the bubble except what armor penetration
//! lets through, and each such hit drains its full damage from the Shield. Fire from inside the
//! bubble is not blocked. Overlapping Shields do NOT add protection: each hit drains only the first
//! covering Shield (lowest caster id), so a second Shield on the same units is only a backup pool
//! until the first one breaks or expires. Shield needs the Technique Library's Shield research.
//!
//! soupman's Shields (125 placements in 8 replays, before the Library and the full block): cast at
//! contact (an enemy within 6 tiles in 86%) on units already taking damage (76%), about 4 tiles
//! from the caster (only 18% cover the caster itself), usually on other Magic Adepts and on Novices
//! or War Adepts in front. A fifth overlap a live Shield, mostly to replace one that is nearly
//! broken or about to expire.
//!
//! Rules:
//! 1. Count the fire landing on each of our fighters and larger buildings (Nexus, Portals and the
//!    like): every visible armed enemy shoots its current target, or the nearest fighter in its
//!    reach when the target is unknown, at its weapon's damage per second.
//! 2. A fighter or building is already covered while a friendly Shield with at least 60 HP and
//!    1 s left holds it, including Shields cast earlier in this same decision. Fire on covered
//!    targets is already being soaked, so it never pays for another Shield: Shields only overlap to
//!    replace one that is about to break or expire.
//! 3. Each ready Magic Adept, in id order, tries spots within cast range (each fighter under fire,
//!    the centre of the fighters under fire around it, and the centre of each building under fire,
//!    where the bubble covers the building). A spot is worth the damage the Shield would prevent:
//!    the blockable fire from outside the bubble onto uncovered targets inside it, for as long as
//!    the Shield lasts (it expires, or all of that fire drains its HP). Fire with armor penetration
//!    drains a Shield but goes through: a Tank's cannon pierces it, its coaxial machine gun does
//!    not. The Adept casts on the best spot only if it would prevent at least half of what a fully
//!    used Shield can (75 of 150); this is soupman's "cast at contact, on units taking damage",
//!    made exact.
//! 4. A new Shield's centre stays at least 3 tiles from every healthy friendly Shield (2.1-tile
//!    bubbles), so bubbles only touch at the edges and are never stacked on the same units.
//! 5. Vector Field (30 s cooldown, no research) goes on a clump of at least three enemies (a Tank
//!    counts as three), within cast range and with no own unit in or next to the field. Enemies in
//!    a trench are immune and do not count. It always pushes away from the army, so it never shoves
//!    shooters inside our Shields. soupman cast it at about 7 tiles on two to six enemies.
use std::collections::BTreeSet;

use rts_rules::balance;
use rts_rules::faction::{AbilityKind, UpgradeKind};

use super::{alive, armed_enemy, dist, is_fighter, reach, Census};
use crate::sdk::{AiActions, AiEntity, AiFrame, EntityKind, UnitGroup};

/// A Vector Field candidate: its weight, centre and push direction.
type FieldPick = (f32, (f32, f32), (f32, f32));

/// Cast range is 5 tiles; stay a little inside it so the cast never walks.
const SHIELD_CAST_TILES: f32 = 4.7;
/// A new Shield counts a fighter as inside only with margin, because fighters drift...
const NEW_COVER_FRACTION: f32 = 0.85;
/// ...but a live Shield already protects everything the simulation counts as inside it.
const LIVE_COVER_FRACTION: f32 = 1.0;
/// A live Shield still protects well with at least this much HP...
const COVER_MIN_HP: u32 = 60;
/// ...and at least this long left (1 s).
const COVER_MIN_TICKS: u16 = 30;
/// An enemy with no known target shoots the nearest fighter within its reach plus this much.
const AIM_MARGIN_TILES: f32 = 0.5;
/// Cast only when the Shield would prevent at least this share of what it can prevent at most.
const MIN_SOAK_SHARE: f32 = 0.5;
/// A new Shield's centre stays this far from every healthy friendly Shield.
const MIN_SPACING_TILES: f32 = 3.0;

/// A building is covered by a bubble centred within this of its centre (the simulation covers a
/// building when half the bubble overlaps its footprint; 3x3 and larger footprints qualify).
const BUILDING_CENTRE_TILES: f32 = 0.6;
const MIN_WARD_FOOTPRINT_TILES: u32 = 9;
/// Stay a little inside Vector Field's cast range so the cast never walks.
const FIELD_RANGE_MARGIN_TILES: f32 = 0.3;
/// Vector Field is a 4 x 4 tile square for an Adept.
const FIELD_HALF_TILES: f32 = 2.0;
const FIELD_MIN_WEIGHT: f32 = 3.0;
/// Do not cast a field within this many tiles of one cast in the last 10 s.
const FIELD_SPACING_TILES: f32 = 5.0;

#[derive(Default)]
pub(super) struct Magic {
    /// Recent Vector Fields: centre and tick.
    fields: Vec<((f32, f32), u32)>,
}

/// One enemy's fire: where it shoots from, which ward (fighter or building) it hits, and how hard.
struct Shot {
    from: (f32, f32),
    victim: usize,
    /// Damage a second this fire drains from a Shield (all of it).
    drain: f32,
    /// Damage a second a Shield can block (fire without armor penetration).
    blockable: f32,
}

impl Magic {
    /// Cast Shields and Vector Fields. Returns the casters, whose orders the cast cleared.
    pub(super) fn step(
        &mut self,
        frame: &AiFrame,
        census: &Census,
        actions: &mut AiActions,
    ) -> BTreeSet<u32> {
        let enemies: Vec<&AiEntity> = frame
            .visible_enemies()
            .iter()
            .filter(|e| armed_enemy(e))
            .collect();
        let fighters: Vec<&AiEntity> = frame
            .owned()
            .iter()
            .filter(|e| is_fighter(e.kind) && alive(e))
            .collect();
        let mut casters = BTreeSet::new();
        if !enemies.is_empty() {
            shields(frame, census, &fighters, &enemies, actions, &mut casters);
            self.vector_fields(census, &fighters, &enemies, actions, &mut casters);
        }
        self.fields
            .retain(|(_, at)| census.tick.saturating_sub(*at) < balance::TICK_HZ * 10);
        casters
    }

    fn vector_fields(
        &mut self,
        census: &Census,
        fighters: &[&AiEntity],
        enemies: &[&AiEntity],
        actions: &mut AiActions,
        casters: &mut BTreeSet<u32>,
    ) {
        let tile = census.tile;
        let half = FIELD_HALF_TILES * tile;
        let ready: Vec<&AiEntity> = fighters
            .iter()
            .copied()
            .filter(|f| f.kind == EntityKind::MagicAdept && ready(f, AbilityKind::VectorField))
            .filter(|f| !casters.contains(&f.id))
            .collect();
        for caster in ready {
            let mut best: Option<FieldPick> = None;
            // Enemies in a trench are immune to Vector Field.
            let pushable: Vec<&&AiEntity> = enemies
                .iter()
                .filter(|e| e.occupied_trench_id.is_none())
                .collect();
            for anchor in &pushable {
                let clump: Vec<&&&AiEntity> = pushable
                    .iter()
                    .filter(|e| dist(e.position, anchor.position) <= half)
                    .collect();
                let n = clump.len() as f32;
                let centre = (
                    clump.iter().map(|e| e.position.0).sum::<f32>() / n,
                    clump.iter().map(|e| e.position.1).sum::<f32>() / n,
                );
                if dist(caster.position, centre)
                    > (balance::VECTOR_FIELD_RANGE_TILES - FIELD_RANGE_MARGIN_TILES) * tile
                {
                    continue;
                }
                if self
                    .fields
                    .iter()
                    .any(|(p, _)| dist(*p, centre) <= FIELD_SPACING_TILES * tile)
                {
                    continue;
                }
                // Push away from our nearby army.
                let near: Vec<&&AiEntity> = fighters
                    .iter()
                    .filter(|f| dist(f.position, centre) <= 12.0 * tile)
                    .collect();
                if near.is_empty() {
                    continue;
                }
                let k = near.len() as f32;
                let ours = (
                    near.iter().map(|f| f.position.0).sum::<f32>() / k,
                    near.iter().map(|f| f.position.1).sum::<f32>() / k,
                );
                let d = dist(ours, centre);
                if d < 1.0 {
                    continue;
                }
                let dir = ((centre.0 - ours.0) / d, (centre.1 - ours.1) / d);
                let in_field = |p: (f32, f32), margin: f32| {
                    let (dx, dy) = (p.0 - centre.0, p.1 - centre.1);
                    (dx * dir.0 + dy * dir.1).abs() <= half + margin
                        && (-dx * dir.1 + dy * dir.0).abs() <= half + margin
                };
                if fighters.iter().any(|f| in_field(f.position, tile)) {
                    continue;
                }
                let weight: f32 = pushable
                    .iter()
                    .filter(|e| in_field(e.position, 0.0))
                    .map(|e| if e.kind == EntityKind::Tank { 3.0 } else { 1.0 })
                    .sum();
                if weight >= FIELD_MIN_WEIGHT && best.is_none_or(|(w, _, _)| weight > w) {
                    best = Some((weight, centre, dir));
                }
            }
            let Some((_, centre, dir)) = best else {
                continue;
            };
            let Ok(group) = UnitGroup::new([caster.id]) else {
                continue;
            };
            if actions.vector_field(&group, centre, dir).is_ok() {
                casters.insert(caster.id);
                self.fields.push((centre, census.tick));
            }
        }
    }
}

/// Shields only, without Vector Field, for tests of the Shield rules.
#[cfg(test)]
pub(super) fn shields_only(
    frame: &AiFrame,
    census: &Census,
    actions: &mut AiActions,
) -> BTreeSet<u32> {
    let enemies: Vec<&AiEntity> = frame
        .visible_enemies()
        .iter()
        .filter(|e| armed_enemy(e))
        .collect();
    let fighters: Vec<&AiEntity> = frame
        .owned()
        .iter()
        .filter(|e| is_fighter(e.kind) && alive(e))
        .collect();
    let mut casters = BTreeSet::new();
    shields(frame, census, &fighters, &enemies, actions, &mut casters);
    casters
}

fn shields(
    frame: &AiFrame,
    census: &Census,
    fighters: &[&AiEntity],
    enemies: &[&AiEntity],
    actions: &mut AiActions,
    casters: &mut BTreeSet<u32>,
) {
    if !census.has(UpgradeKind::TechniqueShield) {
        return;
    }
    let tile = census.tile;
    let radius = balance::DISCIPLE_SHIELD_RADIUS_TILES * tile;
    let centre = BUILDING_CENTRE_TILES * tile;
    let friendly_owner = |owner: u32| {
        owner == frame.player_id()
            || frame
                .players()
                .iter()
                .any(|p| p.id == owner && p.team_id == frame.team_id())
    };
    let mut live: Vec<(f32, f32)> = frame
        .shields()
        .iter()
        .filter(|s| friendly_owner(s.owner))
        .filter(|s| s.hp >= COVER_MIN_HP && s.expires_in >= COVER_MIN_TICKS)
        .map(|s| s.position)
        .collect();
    let wards = wards(frame, fighters);
    let holds = |ward: &Ward, spot: (f32, f32), unit_reach: f32| {
        if ward.building {
            dist(ward.entity.position, spot) <= centre
        } else {
            dist(ward.entity.position, spot) <= unit_reach
        }
    };
    let mut covered: Vec<bool> = wards
        .iter()
        .map(|w| {
            live.iter()
                .any(|s| holds(w, *s, radius * LIVE_COVER_FRACTION))
        })
        .collect();
    let shots = incoming_fire(&wards, enemies, tile);
    if shots.is_empty() {
        return;
    }
    let ready: Vec<&AiEntity> = fighters
        .iter()
        .copied()
        .filter(|f| f.kind == EntityKind::MagicAdept && ready(f, AbilityKind::DiscipleShield))
        .collect();
    let inside = radius * NEW_COVER_FRACTION;
    for caster in ready {
        let master = caster.cultivator.is_some_and(|c| c.master);
        let capacity = if master {
            balance::MAGIC_MASTER_SHIELD_CAPACITY
        } else {
            balance::DISCIPLE_SHIELD_CAPACITY
        } as f32;
        let seconds =
            balance::disciple_shield_duration_ticks(master) as f32 / balance::TICK_HZ as f32;
        let mut best: Option<(f32, usize, (f32, f32))> = None;
        for spot in candidate_spots(&wards, &shots, &covered, inside) {
            if dist(caster.position, spot) > SHIELD_CAST_TILES * tile {
                continue;
            }
            // Rule 4: never on top of a healthy Shield; bubbles may only touch at the edges.
            if live
                .iter()
                .any(|s| dist(*s, spot) < MIN_SPACING_TILES * tile)
            {
                continue;
            }
            let held: Vec<usize> = (0..wards.len())
                .filter(|&i| !covered[i] && holds(&wards[i], spot, inside))
                .collect();
            let into: Vec<&Shot> = shots
                .iter()
                .filter(|s| held.contains(&s.victim) && dist(s.from, spot) > radius)
                .collect();
            let drain: f32 = into.iter().map(|s| s.drain).sum();
            let blockable: f32 = into.iter().map(|s| s.blockable).sum();
            // The Shield lasts until it expires or the fire drains it, and blocks its share of the
            // blockable fire for that long.
            let lasts = if drain > 0.0 {
                seconds.min(capacity / drain)
            } else {
                0.0
            };
            let soak = blockable * balance::DISCIPLE_SHIELD_ARMOR_REDUCTION * lasts;
            let better = best.is_none_or(|(b, n, _)| soak > b || (soak == b && held.len() > n));
            if better {
                best = Some((soak, held.len(), spot));
            }
        }
        let Some((soak, _, spot)) = best else {
            continue;
        };
        if soak < capacity * balance::DISCIPLE_SHIELD_ARMOR_REDUCTION * MIN_SOAK_SHARE {
            continue;
        }
        let Ok(group) = UnitGroup::new([caster.id]) else {
            continue;
        };
        if actions
            .cast_at(&group, AbilityKind::DiscipleShield, spot.0, spot.1, false)
            .is_ok()
        {
            casters.insert(caster.id);
            live.push(spot);
            for (i, w) in wards.iter().enumerate() {
                if holds(w, spot, inside) {
                    covered[i] = true;
                }
            }
        }
    }
}

/// Something worth a Shield: one of our fighters, or one of our buildings with a 3x3 or larger
/// footprint (a centred bubble covers half its area or more).
struct Ward<'a> {
    entity: &'a AiEntity,
    building: bool,
}

fn wards<'a>(frame: &'a AiFrame, fighters: &[&'a AiEntity]) -> Vec<Ward<'a>> {
    let mut wards: Vec<Ward> = fighters
        .iter()
        .map(|f| Ward {
            entity: f,
            building: false,
        })
        .collect();
    wards.extend(
        frame
            .owned()
            .iter()
            .filter(|e| e.kind.is_building() && e.health.current > 0)
            .filter(|e| {
                balance::building_stats(e.kind)
                    .is_some_and(|s| s.foot_w * s.foot_h >= MIN_WARD_FOOTPRINT_TILES)
            })
            .map(|e| Ward {
                entity: e,
                building: true,
            }),
    );
    wards
}

/// Rule 1: who is shooting whom, and how hard.
fn incoming_fire(wards: &[Ward], enemies: &[&AiEntity], tile: f32) -> Vec<Shot> {
    let mut shots = Vec::new();
    for e in enemies {
        let (drain, blockable) = fire_rates(e.kind);
        if drain <= 0.0 {
            continue;
        }
        // A building is hit at its edge, up to about two tiles from its centre.
        let aimed = e
            .target
            .and_then(|t| wards.iter().position(|w| w.entity.id == t))
            .filter(|&i| {
                let slack = if wards[i].building { 3.0 } else { 1.0 };
                dist(wards[i].entity.position, e.position) <= reach(e, tile) + slack * tile
            });
        let victim = aimed.or_else(|| {
            wards
                .iter()
                .enumerate()
                .filter(|(_, w)| !w.building)
                .filter(|(_, w)| {
                    dist(w.entity.position, e.position) <= reach(e, tile) + AIM_MARGIN_TILES * tile
                })
                .min_by(|a, b| {
                    dist(a.1.entity.position, e.position)
                        .total_cmp(&dist(b.1.entity.position, e.position))
                })
                .map(|(i, _)| i)
        });
        if let Some(victim) = victim {
            shots.push(Shot {
                from: e.position,
                victim,
                drain,
                blockable,
            });
        }
    }
    shots
}

/// Spots worth testing: each uncovered fighter under fire and the centre of the uncovered
/// fighters under fire around it, and the centre of each uncovered building under fire.
fn candidate_spots(
    wards: &[Ward],
    shots: &[Shot],
    covered: &[bool],
    inside: f32,
) -> Vec<(f32, f32)> {
    let targets: BTreeSet<usize> = shots
        .iter()
        .map(|s| s.victim)
        .filter(|&i| !covered[i])
        .collect();
    let mut spots = Vec::new();
    for &i in &targets {
        let here = wards[i].entity.position;
        spots.push(here);
        if wards[i].building {
            continue;
        }
        let group: Vec<(f32, f32)> = targets
            .iter()
            .filter(|&&j| !wards[j].building)
            .map(|&j| wards[j].entity.position)
            .filter(|p| dist(*p, here) <= inside * 2.0)
            .collect();
        if group.len() > 1 {
            let n = group.len() as f32;
            spots.push((
                group.iter().map(|p| p.0).sum::<f32>() / n,
                group.iter().map(|p| p.1).sum::<f32>() / n,
            ));
        }
    }
    spots
}

fn ready(unit: &AiEntity, ability: AbilityKind) -> bool {
    super::ability_ready(unit, ability)
}

/// An enemy's damage a second: all of it (what drains a Shield), and the part without armor
/// penetration (what a Shield's armor reduces). A Tank fires its cannon, which pierces Shields
/// completely, and its coaxial machine gun, which does not.
fn fire_rates(kind: EntityKind) -> (f32, f32) {
    use rts_rules::combat::{default_weapon_profile, weapon_profile, WeaponKind};
    let rate = |dmg: u32, cooldown: u32| {
        if cooldown == 0 {
            0.0
        } else {
            dmg as f32 * balance::TICK_HZ as f32 / cooldown as f32
        }
    };
    let mut weapons: Vec<_> = default_weapon_profile(kind).into_iter().collect();
    if kind == EntityKind::Tank {
        weapons.extend(weapon_profile(WeaponKind::TankCoax));
    }
    if weapons.is_empty() {
        // Kinds without a weapon profile (Adepts) use their unit stats, without penetration.
        let Some(stats) = balance::unit_stats(kind) else {
            return (0.0, 0.0);
        };
        let r = rate(stats.dmg, stats.cooldown);
        return (r, r);
    }
    weapons.iter().fold((0.0, 0.0), |(drain, blockable), w| {
        let r = rate(w.dmg, w.cooldown);
        (
            drain + r,
            blockable + r * (1.0 - w.armor_penetration.clamp(0.0, 1.0)),
        )
    })
}
