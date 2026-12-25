use super::*;
use rts_rules::math::GameplayMath as _;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct DefendedBuildingSite {
    pub(super) x: f32,
    pub(super) y: f32,
    half_width: f32,
    half_height: f32,
}

impl DefendedBuildingSite {
    fn from_center(kind: EntityKind, x: f32, y: f32, tile_size: f32) -> Option<Self> {
        let stats = config::building_stats(kind)?;
        Some(Self {
            x,
            y,
            half_width: stats.foot_w as f32 * tile_size * 0.5,
            half_height: stats.foot_h as f32 * tile_size * 0.5,
        })
    }

    fn support(self, direction: (f32, f32)) -> (f32, f32) {
        (
            self.x + signed_extent(direction.0, self.half_width),
            self.y + signed_extent(direction.1, self.half_height),
        )
    }

    pub(super) fn distance2_to_footprint(self, point: (f32, f32)) -> f32 {
        let dx = (point.0 - self.x).abs() - self.half_width;
        let dy = (point.1 - self.y).abs() - self.half_height;
        squared(dx.max(0.0)) + squared(dy.max(0.0))
    }
}

fn signed_extent(direction: f32, extent: f32) -> f32 {
    if direction > 0.0 {
        extent
    } else if direction < 0.0 {
        -extent
    } else {
        0.0
    }
}

pub(super) fn defended_building_sites(
    observation: &AiObservation,
    include_planned_buildings: bool,
) -> Vec<DefendedBuildingSite> {
    let tile_size = observation.map.tile_size as f32;
    let mut sites: Vec<DefendedBuildingSite> = observation
        .owned
        .iter()
        .filter(|entity| entity.kind.is_building() && entity.hp > 0)
        .filter_map(|entity| {
            DefendedBuildingSite::from_center(entity.kind, entity.x, entity.y, tile_size)
        })
        .collect();
    if !include_planned_buildings {
        return sites;
    }
    for pending in &observation.pending_builds {
        let Some((x, y)) = building_center(
            (pending.tile_x, pending.tile_y),
            pending.kind,
            observation.map.tile_size,
        ) else {
            continue;
        };
        if sites
            .iter()
            .any(|site| dist2(site.x, site.y, x, y) <= squared(tile_size * 0.25))
        {
            continue;
        }
        if let Some(site) = DefendedBuildingSite::from_center(pending.kind, x, y, tile_size) {
            sites.push(site);
        }
    }
    sites
}

/// Core structures define the standing Rifleman line. Extractors and speculative build intents
/// remain protected by local incident detection, but cannot drag the permanent line away from the
/// main base and production belt.
pub(super) fn defensive_formation_sites(observation: &AiObservation) -> Vec<DefendedBuildingSite> {
    let tile_size = observation.map.tile_size as f32;
    observation
        .owned
        .iter()
        .filter(|entity| {
            entity.kind.is_building()
                && !matches!(entity.kind, EntityKind::SteelMine | EntityKind::PumpJack)
                && entity.hp > 0
        })
        .filter_map(|entity| {
            DefendedBuildingSite::from_center(entity.kind, entity.x, entity.y, tile_size)
        })
        .collect()
}

pub(super) fn defended_envelope_center(sites: &[DefendedBuildingSite]) -> Option<(f32, f32)> {
    (!sites.is_empty()).then(|| {
        let sum = sites
            .iter()
            .fold((0.0, 0.0), |sum, site| (sum.0 + site.x, sum.1 + site.y));
        (sum.0 / sites.len() as f32, sum.1 / sites.len() as f32)
    })
}

pub(super) fn defended_envelope_support(
    sites: &[DefendedBuildingSite],
    fallback: (f32, f32),
    direction: (f32, f32),
) -> (f32, f32) {
    sites
        .iter()
        .map(|site| site.support(direction))
        .max_by(|left, right| {
            (left.0 * direction.0 + left.1 * direction.1)
                .total_cmp(&(right.0 * direction.0 + right.1 * direction.1))
        })
        .unwrap_or(fallback)
}

#[derive(Clone, Debug, PartialEq)]
pub(in crate::ai_core::decision) struct LocalDefenseContact {
    pub(in crate::ai_core::decision) target_ids: Vec<u32>,
    pub(in crate::ai_core::decision) centroid: (f32, f32),
    pub(in crate::ai_core::decision) intercept: (f32, f32),
    pub(in crate::ai_core::decision) threat_value: u32,
    pub(in crate::ai_core::decision) armored_threat: bool,
}

/// Select the strongest currently visible local sector. Concentrating the response on one sector
/// avoids averaging a flank raid back toward the base center and lets a weak edge pull reserves.
pub(in crate::ai_core::decision) fn local_defense_contact(
    observation: &AiObservation,
) -> Option<LocalDefenseContact> {
    let geometry = LocalDefenseGeometry::from_observation_with_plans(observation, true);
    let center = geometry.envelope_center();
    let mut sectors: BTreeMap<u8, Vec<&AiEntitySummary>> = BTreeMap::new();
    for enemy in observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.kind.is_unit() || enemy.kind.is_building())
        .filter(|enemy| geometry.contains(enemy))
    {
        sectors
            .entry(defense_sector(center, (enemy.x, enemy.y)))
            .or_default()
            .push(enemy);
    }
    let (_, enemies) =
        sectors
            .into_iter()
            .max_by(|(left_sector, left), (right_sector, right)| {
                sector_threat_value(left)
                    .cmp(&sector_threat_value(right))
                    .then_with(|| right_sector.cmp(left_sector))
            })?;
    let threat_value = sector_threat_value(&enemies);
    let armored_threat = enemies
        .iter()
        .any(|enemy| matches!(enemy.kind, EntityKind::Tank | EntityKind::ScoutCar));
    let centroid = enemies
        .iter()
        .fold((0.0, 0.0), |sum, enemy| (sum.0 + enemy.x, sum.1 + enemy.y));
    let centroid = (
        centroid.0 / enemies.len() as f32,
        centroid.1 / enemies.len() as f32,
    );
    let intercept = defensive_intercept_point(observation, &geometry.buildings, center, centroid);
    let mut target_ids = enemies.iter().map(|enemy| enemy.id).collect::<Vec<_>>();
    target_ids.sort_unstable();
    Some(LocalDefenseContact {
        target_ids,
        centroid,
        intercept,
        threat_value,
        armored_threat,
    })
}

/// A Tank that has stood still for three seconds hits from 14 tiles; half a tile more covers the
/// edge of a building's footprint.
const TANK_SIEGE_REACH_TILES: f32 = 14.5;

/// Enemy Tanks close enough to shell one of the base's buildings but outside the local defense
/// zone, which only reaches `BUILDING_DEFENSE_RADIUS_TILES` past a building. A Tank shelling the
/// natural from ten tiles away was never an attacker, even in plain sight: in the lost games AI 2.1
/// parked Tanks 7-13 tiles from a base and shelled it for up to two minutes while Jeff's Tanks
/// stood out of range. Only called when the zone itself holds no enemy.
pub(in crate::ai_core::decision) fn tank_siege_contact(
    observation: &AiObservation,
) -> Option<LocalDefenseContact> {
    tank_siege_contact_within(observation, TANK_SIEGE_REACH_TILES)
}

/// `tank_siege_contact` with another reach past the buildings (`recallwarn`).
pub(in crate::ai_core::decision) fn tank_siege_contact_within(
    observation: &AiObservation,
    reach_tiles: f32,
) -> Option<LocalDefenseContact> {
    let sites = defended_building_sites(observation, false);
    let reach2 = squared(reach_tiles * observation.map.tile_size as f32);
    let tanks: Vec<&AiEntitySummary> = observation
        .visible_enemies
        .iter()
        .filter(|enemy| enemy.kind == EntityKind::Tank && enemy.hp > 0)
        .filter(|enemy| {
            sites
                .iter()
                .any(|site| site.distance2_to_footprint((enemy.x, enemy.y)) <= reach2)
        })
        .collect();
    if tanks.is_empty() {
        return None;
    }
    let centroid = tanks
        .iter()
        .fold((0.0, 0.0), |sum, enemy| (sum.0 + enemy.x, sum.1 + enemy.y));
    let centroid = (
        centroid.0 / tanks.len() as f32,
        centroid.1 / tanks.len() as f32,
    );
    let mut target_ids: Vec<u32> = tanks.iter().map(|enemy| enemy.id).collect();
    target_ids.sort_unstable();
    Some(LocalDefenseContact {
        target_ids,
        centroid,
        intercept: centroid,
        threat_value: sector_threat_value(&tanks),
        armored_threat: true,
    })
}

fn defensive_intercept_point(
    observation: &AiObservation,
    sites: &[DefendedBuildingSite],
    fallback: (f32, f32),
    contact: (f32, f32),
) -> (f32, f32) {
    let site = sites.iter().min_by(|left, right| {
        left.distance2_to_footprint(contact)
            .total_cmp(&right.distance2_to_footprint(contact))
    });
    let anchor = site.map_or(fallback, |site| (site.x, site.y));
    let Some(direction) = normalized_direction(anchor, contact) else {
        return anchor;
    };
    let support = site.map_or(anchor, |site| site.support(direction));
    let contact_ahead =
        (contact.0 - support.0) * direction.0 + (contact.1 - support.1) * direction.1;
    if contact_ahead <= 0.0 {
        return clamp_to_map(contact, observation.map);
    }
    let contact_distance = dist2(support.0, support.1, contact.0, contact.1).det_sqrt();
    let forward_distance = (1.5 * observation.map.tile_size as f32).min(contact_distance * 0.5);
    clamp_to_map(
        (
            support.0 + direction.0 * forward_distance,
            support.1 + direction.1 * forward_distance,
        ),
        observation.map,
    )
}

fn defense_sector(center: (f32, f32), point: (f32, f32)) -> u8 {
    let angle = (point.1 - center.1).det_atan2(point.0 - center.0);
    (((angle + std::f32::consts::PI) * 8.0 / std::f32::consts::TAU).floor() as i32).rem_euclid(8)
        as u8
}

fn sector_threat_value(enemies: &[&AiEntitySummary]) -> u32 {
    enemies
        .iter()
        .map(|enemy| {
            if enemy.kind.is_unit() {
                unit_value(enemy.kind).max(1)
            } else {
                1
            }
        })
        .sum()
}
