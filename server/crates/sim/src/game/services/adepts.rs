//! One shared Adept/Master slot per Cultivator. Only a death creates a pending return.
use super::{occupancy::Occupancy, standability};
use crate::config;
use crate::game::{
    entity::{Entity, EntityKind, EntityStore},
    map::Map,
    PlayerState,
};
use rand::Rng;
use serde::{Deserialize, Serialize};

const UNLOCK_ENERGY: u32 = 100;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Respawn {
    kind: EntityKind,
    master: bool,
    insight: u32,
    ready_tick: u32,
}

impl Respawn {
    pub(in crate::game) fn valid_at(&self, tick: u32) -> bool {
        self.kind.dao().is_some()
            && self.insight <= config::DISCIPLE_EVOLVED_INSIGHT_CAP
            && (!self.master || self.insight == 0)
            && self.ready_tick <= tick.saturating_add(wait_ticks(tick))
    }

    pub(super) fn seconds_left(&self, tick: u32) -> u32 {
        self.ready_tick
            .saturating_sub(tick)
            .div_ceil(config::TICK_HZ)
    }

    pub(super) fn after_death(unit: &Entity, tick: u32) -> Self {
        Self {
            kind: unit.kind,
            master: unit.dao_master,
            insight: unit.insight,
            ready_tick: tick.saturating_add(wait_ticks(tick)),
        }
    }
}

// Summoner's Rift base waits (half seconds) and time increase factor.
// https://wiki.leagueoflegends.com/en-us/Death
// There are no champion levels here. Advance one table row per full match minute.
fn wait_ticks(tick: u32) -> u32 {
    const BASE: [u32; 18] = [
        20, 20, 24, 24, 28, 32, 40, 50, 56, 65, 70, 75, 80, 85, 90, 95, 100, 105,
    ];
    const MINUTE: u32 = 60 * config::TICK_HZ;
    let base = BASE[(tick / MINUTE).min(17) as usize] * config::TICK_HZ;
    let steps = tick.saturating_sub(15 * MINUTE).div_ceil(MINUTE / 2);
    // Thousandths of a percent per half minute, changing rates at 30 and 45 minutes.
    let bonus = 425 * steps.min(30)
        + 300 * steps.saturating_sub(30).min(30)
        + 1450 * steps.saturating_sub(60).min(20);
    (base * (100_000 + bonus.min(50_000))).div_ceil(200_000)
}

pub(in crate::game) fn spawn_due(
    map: &Map,
    entities: &mut EntityStore,
    players: &mut [PlayerState],
    tick: u32,
    rng: &mut impl Rng,
) {
    let mut occupancy = None;
    for player in players {
        if player.faction_id != crate::rules::faction::CULTIVATORS_FACTION_ID {
            continue;
        }
        let pending = player.adept_respawn.as_ref();
        if pending.map_or(player.cosmic_energy < UNLOCK_ENERGY, |r| {
            tick < r.ready_tick
        }) {
            continue;
        }
        if entities
            .iter()
            .any(|e| e.owner == player.id && e.kind.dao().is_some() && e.hp > 0)
        {
            continue;
        }
        let anchor = if pending.is_some() {
            crate::rules::faction::CULTIVATORS_NEXUS
        } else {
            EntityKind::Portal
        };
        let mut sites: Vec<_> = entities
            .iter()
            .filter(|e| {
                e.owner == player.id && e.kind == anchor && e.hp > 0 && !e.under_construction()
            })
            .map(|e| e.id)
            .collect();
        if sites.is_empty() {
            continue;
        }
        sites.sort_unstable();
        let (site, kind) = if let Some(r) = pending {
            if r.kind.dao().is_none() {
                continue;
            }
            (sites[0], r.kind)
        } else {
            let kinds = [
                EntityKind::WindAdept,
                EntityKind::WarAdept,
                EntityKind::MagicAdept,
            ];
            (
                sites[rng.gen_range(0..sites.len() as u32) as usize],
                kinds[rng.gen_range(0..3u32) as usize],
            )
        };
        let Some(building) = entities.get(site) else {
            continue;
        };
        let Some(mut unit) = Entity::new_unit(player.id, kind, 0., 0.) else {
            continue;
        };
        if let Some(r) = pending {
            unit.insight = r.insight.min(config::DISCIPLE_EVOLVED_INSIGHT_CAP);
            if r.master {
                unit.insight = config::DISCIPLE_EVOLVED_INSIGHT_CAP;
                unit.advance_dao_master();
            }
        }
        let occ = occupancy.get_or_insert_with(|| Occupancy::build(map, entities));
        let Some((x, y)) = exit(map, occ, entities, building, &unit) else {
            continue;
        };
        unit.set_position(x, y);
        entities.insert(unit);
        player.record_entity_created(kind);
        player.adept_respawn = None;
    }
}

fn exit(
    map: &Map,
    occ: &Occupancy,
    entities: &EntityStore,
    building: &Entity,
    unit: &Entity,
) -> Option<(f32, f32)> {
    let tile = config::TILE_SIZE as f32;
    for ring in 1_i32..=8 {
        for dy in -ring..=ring {
            for dx in -ring..=ring {
                if dx.abs().max(dy.abs()) != ring {
                    continue;
                }
                let x = building.pos_x() + dx as f32 * tile;
                let y = building.pos_y() + dy as f32 * tile;
                if standability::unit_spawn_standable_for_entity(map, occ, entities, unit, x, y) {
                    return Some((x, y));
                }
            }
        }
    }
    None
}

#[test]
fn wait_grows_and_caps() {
    let hz = config::TICK_HZ;
    assert_eq!(wait_ticks(0), 10 * hz);
    assert_eq!(wait_ticks(8 * 60 * hz), 28 * hz);
    assert_eq!(wait_ticks(55 * 60 * hz), (315 * hz).div_ceil(4));
    assert_eq!(wait_ticks(u32::MAX), wait_ticks(55 * 60 * hz));
}
