use std::collections::{BTreeMap, BTreeSet};

use rts_rules::faction::{AbilityKind, UpgradeKind};
use rts_rules::terrain::*;
use rts_rules::EntityKind;
use rts_sim::game::entity::NEUTRAL;
use rts_sim::game::upgrade;
use rts_sim::protocol::{states, EntityView, Snapshot, StartPayload};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AiEconomy {
    pub steel: u32,
    pub oil: u32,
    pub supply_used: u32,
    pub supply_cap: u32,
}

/// Resources collected by this player since match start; excludes starting funds/refunds.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct AiResourceTotals {
    pub steel: u32,
    pub oil: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AiTerrain {
    Grass,
    Rock,
    Water,
    RoadBare,
    RoadHorizontal,
    RoadVertical,
    RoadDiagonalNwSe,
    RoadDiagonalNeSw,
    GravelA,
    GravelB,
    GravelC,
    DirtA,
    DirtB,
    DirtC,
    MudA,
    MudB,
    MudC,
    FrostedGround,
    Unknown(u8),
}

impl AiTerrain {
    fn from_code(code: u8) -> Self {
        match code {
            MAP_TERRAIN_GRASS => Self::Grass,
            MAP_TERRAIN_ROCK => Self::Rock,
            MAP_TERRAIN_WATER => Self::Water,
            MAP_TERRAIN_ROAD_BARE => Self::RoadBare,
            MAP_TERRAIN_ROAD_HORIZONTAL => Self::RoadHorizontal,
            MAP_TERRAIN_ROAD_VERTICAL => Self::RoadVertical,
            MAP_TERRAIN_ROAD_DIAGONAL_NW_SE => Self::RoadDiagonalNwSe,
            MAP_TERRAIN_ROAD_DIAGONAL_NE_SW => Self::RoadDiagonalNeSw,
            MAP_TERRAIN_GRAVEL_A => Self::GravelA,
            MAP_TERRAIN_GRAVEL_B => Self::GravelB,
            MAP_TERRAIN_GRAVEL_C => Self::GravelC,
            MAP_TERRAIN_DIRT_A => Self::DirtA,
            MAP_TERRAIN_DIRT_B => Self::DirtB,
            MAP_TERRAIN_DIRT_C => Self::DirtC,
            MAP_TERRAIN_MUD_A => Self::MudA,
            MAP_TERRAIN_MUD_B => Self::MudB,
            MAP_TERRAIN_MUD_C => Self::MudC,
            MAP_TERRAIN_FROSTED_GROUND => Self::FrostedGround,
            other => Self::Unknown(other),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AiMap {
    pub width: u32,
    pub height: u32,
    pub tile_size: u32,
    pub terrain: Vec<AiTerrain>,
    pub no_building_tiles: BTreeSet<(u32, u32)>,
    /// Public authored terrain overlays; independent of fog.
    pub no_entrenchment_tiles: BTreeSet<(u32, u32)>,
    pub slow_movement_tiles: BTreeSet<(u32, u32)>,
    pub concealment_tiles: BTreeSet<(u32, u32)>,
    pub unwalkable_tiles: BTreeSet<(u32, u32)>,
    pub no_vehicle_tiles: BTreeSet<(u32, u32)>,
    /// Public visual-tree trunk centers, in world pixels.
    pub tree_trunks: BTreeSet<(u32, u32)>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AiPlayer {
    pub id: u32,
    pub team_id: u32,
    pub faction_id: String,
    pub is_ai: bool,
    pub is_alive: bool,
    pub start_tile: (u32, u32),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum AiEntityState {
    Idle,
    Move,
    Attack,
    Gather,
    Build,
    Train,
    Construct,
    Dead,
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AiHealth {
    pub current: u32,
    pub maximum: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AiCompletion {
    Complete,
    UnderConstruction {
        progress: f32,
        /// Known only for entities owned by the frame's player.
        active: Option<bool>,
    },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AiProduction {
    /// Owner/allied queue detail; `None` for opponents.
    pub queue_len: Option<usize>,
    pub current_kind: Option<EntityKind>,
    pub current_upgrade: Option<UpgradeKind>,
    pub progress: Option<f32>,
    /// Owner/allied payment state; `None` for opponents.
    pub waiting_for_resources: Option<bool>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AiAbilityState {
    /// Remaining public/owned effect duration, distinct from cooldown.
    pub active_ticks: u16,
    pub kind: AbilityKind,
    pub cooldown_left: u16,
    pub remaining_uses: Option<u16>,
    pub available_tick: Option<u32>,
    pub lockout_until_tick: Option<u32>,
    pub charge_recharge_left: Option<u16>,
}

/// A Cultivator Dao path. Wind, War and Magic Adepts are their own entity kinds; this names the
/// path a Novice has chosen but not yet taken.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum AiDao {
    Wind,
    War,
    Magic,
}

impl AiDao {
    pub const ALL: [Self; 3] = [Self::Wind, Self::War, Self::Magic];

    /// The free Novice ability that chooses this path.
    pub const fn evolve_ability(self) -> AbilityKind {
        match self {
            Self::Wind => AbilityKind::EvolveWind,
            Self::War => AbilityKind::EvolveWar,
            Self::Magic => AbilityKind::EvolveMagic,
        }
    }

    /// The Pavilion research that unlocks training this path's Adept at a Portal.
    pub const fn research(self) -> UpgradeKind {
        match self {
            Self::Wind => UpgradeKind::DaoWind,
            Self::War => UpgradeKind::DaoOfHeaviness,
            Self::Magic => UpgradeKind::DaoOfMagic,
        }
    }

    /// The Adept this path becomes.
    pub const fn adept(self) -> EntityKind {
        match self {
            Self::Wind => EntityKind::WindAdept,
            Self::War => EntityKind::WarAdept,
            Self::Magic => EntityKind::MagicAdept,
        }
    }

    fn from_protocol(id: &str) -> Option<Self> {
        match id {
            "wind" => Some(Self::Wind),
            "war" => Some(Self::War),
            "magic" => Some(Self::Magic),
            _ => None,
        }
    }
}

/// Cultivator fighter state (Novices, Adepts and Masters), as the recipient snapshot shows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AiCultivatorState {
    /// Public for every visible fighter. Novices evolve at 60; Adepts become Masters at 200.
    pub insight: u32,
    /// Public: an Adept that has advanced to Master rank. Masters earn no more insight.
    pub master: bool,
    /// A Novice at full insight that has not evolved yet (it evolves once its body fits).
    pub dao_ready: bool,
    /// Owner/ally only: the path this Novice will take. `None` when none is chosen (it will pick
    /// one at random) and for every enemy.
    pub chosen_dao: Option<AiDao>,
    /// Public glow strength: how many distinct items it carries (0-6). `None` when the fighter is
    /// only seen, not actionable.
    pub item_radiance_tier: Option<u8>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AiSmokeCloud {
    pub id: u32,
    pub position: (f32, f32),
    pub radius_tiles: f32,
    pub expires_in: u16,
}

/// A Magic Adept's Shield in sight: a fixed bubble that gives every friendly unit inside it 75%
/// armor against fire from outside it, until its HP is spent or it expires. Overlapping Shields do
/// not add armor: each hit drains only the first covering Shield (lowest caster id).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AiShield {
    pub id: u32,
    pub owner: u32,
    /// The casting Adept, when the snapshot names it.
    pub caster_id: Option<u32>,
    pub position: (f32, f32),
    pub hp: u32,
    pub max_hp: u32,
    pub radius: f32,
    pub expires_in: u16,
}

#[derive(Clone, Debug, PartialEq)]
pub struct AiEntity {
    pub id: u32,
    pub owner: u32,
    pub kind: EntityKind,
    pub position: (f32, f32),
    pub health: AiHealth,
    pub state: AiEntityState,
    pub completion: AiCompletion,
    pub production: Option<AiProduction>,
    pub latched_resource: Option<u32>,
    /// Recipient-projected extractor activity; absent means unknown/not an extractor.
    pub extractor_active: Option<bool>,
    pub target: Option<u32>,
    /// Public active trench occupation, already gated by the recipient snapshot.
    pub occupied_trench_id: Option<u32>,
    /// Owner-only ability availability. Enemy entities intentionally expose no private state.
    pub abilities: Vec<AiAbilityState>,
    /// Owner-only: whether an own Panzerfaust still carries its rocket (`None` for every other
    /// kind and for allies' and enemies' units).
    pub panzerfaust_loaded: Option<bool>,
    /// Cultivator fighter state; `None` for every other kind.
    pub cultivator: Option<AiCultivatorState>,
    /// Owner/ally only: Novices waiting inside a Tournament Grounds (`None` for every other kind
    /// and for enemies' Grounds).
    pub tournament_entrants: Option<u8>,
    /// Hull heading in radians, `atan2(dy, dx)` in world pixels (y grows down), as the recipient
    /// snapshot shows it. `None` for kinds without movement facing.
    pub facing: Option<f32>,
}

impl AiEntity {
    /// Owner-only: the Shop items this unit carries, in snapshot order. Deliveries still in
    /// flight are not listed. Empty for allies' and enemies' units.
    pub fn carried_items(&self) -> impl Iterator<Item = AbilityKind> + '_ {
        self.abilities
            .iter()
            .map(|ability| ability.kind)
            .filter(|kind| is_shop_item(*kind))
    }
}

/// Goods a Shop sells and delivers to a friendly unit.
pub(crate) fn is_shop_item(kind: AbilityKind) -> bool {
    matches!(
        kind,
        AbilityKind::Regen
            | AbilityKind::EscapeTreasure
            | AbilityKind::Haste
            | AbilityKind::DoubleXp
            | AbilityKind::BreakthroughTreasure
            | AbilityKind::DoubleDamage
            | AbilityKind::ArmorTreasure
            | AbilityKind::VitalityTreasure
    )
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AiResourceAmount {
    Unknown,
    Known(u32),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AiResource {
    pub id: u32,
    pub kind: EntityKind,
    pub position: (f32, f32),
    pub remaining: AiResourceAmount,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AiRememberedContact {
    pub id: u32,
    pub owner: u32,
    pub kind: EntityKind,
    pub position: (f32, f32),
    pub observed_tick: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum AiBuildObservationPhase {
    TravelingToSite,
}

/// Controller-inferred submitted-build bookkeeping. This is observation, not confirmation that
/// the simulation accepted the build request or that the site is legal.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct AiBuildObservation {
    pub worker_id: u32,
    pub kind: EntityKind,
    pub tile_x: u32,
    pub tile_y: u32,
    pub phase: AiBuildObservationPhase,
}

/// An owned, deterministic, player-scoped view delivered to a strategy decision.
///
/// Collections are sorted by stable ids (and build observations by their full tuple). Current
/// contacts and remembered contacts are separate; a remembered contact must never be interpreted
/// as presently visible. Static resource positions are public, but their amount remains `Unknown`
/// until a recipient-scoped snapshot reveals it.
#[derive(Clone, Debug, PartialEq)]
pub struct AiFrame {
    player_id: u32,
    lifetime_mined: AiResourceTotals,
    own_losses: super::AiLosses,
    observed_enemy_losses: BTreeMap<u32, super::AiLosses>,
    base_sites: Vec<super::AiBaseSite>,
    faction_id: String,
    tick: u32,
    team_id: u32,
    economy: AiEconomy,
    map: AiMap,
    players: Vec<AiPlayer>,
    owned: Vec<AiEntity>,
    visible_allies: Vec<AiEntity>,
    visible_enemies: Vec<AiEntity>,
    /// Enemy units shown only because they fired: a firing reveal of a unit concealed in forest
    /// (or firing from fog). The snapshot marks them `vision_only`; a player sees them on screen
    /// but they are not ordinary contacts, so they stay out of `visible_enemies`.
    revealed_enemies: Vec<AiEntity>,
    visible_tiles: Vec<u8>,
    remembered_contacts: Vec<AiRememberedContact>,
    resources: Vec<AiResource>,
    submitted_builds: Vec<AiBuildObservation>,
    completed_upgrades: Vec<UpgradeKind>,
    smokes: Vec<AiSmokeCloud>,
    shields: Vec<AiShield>,
    /// Completed Tank Traps in sight. They are neutral once built, so they are neither allies nor
    /// enemies.
    tank_traps: Vec<AiEntity>,
}

impl AiFrame {
    pub fn lifetime_mined(&self) -> AiResourceTotals {
        self.lifetime_mined
    }
    pub(crate) fn with_lifetime_mined(mut self, totals: AiResourceTotals) -> Self {
        self.lifetime_mined = totals;
        self
    }
    /// Recipient visibility only; missing or malformed grids remain unknown.
    pub(crate) fn tile_visible(&self, x: u32, y: u32) -> bool {
        if x >= self.map.width || y >= self.map.height {
            return false;
        }
        let index = u64::from(y) * u64::from(self.map.width) + u64::from(x);
        usize::try_from(index)
            .ok()
            .and_then(|i| self.visible_tiles.get(i))
            .is_some_and(|v| *v != 0)
    }

    /// Static sites shared by every player; use WorldQueries for per-player ranking.
    pub fn base_sites(&self) -> &[super::AiBaseSite] {
        &self.base_sites
    }

    pub(crate) fn with_base_sites(mut self, sites: &[super::AiBaseSite]) -> Self {
        self.base_sites = sites.to_vec();
        self
    }

    /// All own simulated deaths, including deaths outside allied vision.
    pub fn own_losses(&self) -> &super::AiLosses {
        &self.own_losses
    }

    /// Cumulative witnessed deaths by enemy player id; absent entries mean zero observed.
    /// Leaving sight or disappearing from a snapshot never counts as a death.
    pub fn observed_enemy_losses(&self) -> &BTreeMap<u32, super::AiLosses> {
        &self.observed_enemy_losses
    }

    pub(crate) fn with_losses(mut self, losses: &BTreeMap<u32, BTreeMap<EntityKind, u32>>) -> Self {
        self.own_losses = losses
            .get(&self.player_id)
            .map(super::AiLosses::from_counts)
            .unwrap_or_default();
        self.observed_enemy_losses = losses
            .iter()
            .filter(|(id, _)| is_enemy(&self.players, self.player_id, self.team_id, **id))
            .map(|(&id, counts)| (id, super::AiLosses::from_counts(counts)))
            .collect();
        self
    }

    pub fn player_id(&self) -> u32 {
        self.player_id
    }
    pub fn faction_id(&self) -> &str {
        &self.faction_id
    }
    pub fn tick(&self) -> u32 {
        self.tick
    }
    pub fn team_id(&self) -> u32 {
        self.team_id
    }
    pub fn economy(&self) -> AiEconomy {
        self.economy
    }
    pub fn map(&self) -> &AiMap {
        &self.map
    }
    pub fn players(&self) -> &[AiPlayer] {
        &self.players
    }
    pub fn owned(&self) -> &[AiEntity] {
        &self.owned
    }
    pub fn visible_allies(&self) -> &[AiEntity] {
        &self.visible_allies
    }
    pub fn visible_enemies(&self) -> &[AiEntity] {
        &self.visible_enemies
    }
    /// Enemy units seen only by their own fire this tick (see the field), sorted by id. Their
    /// position is current; units in range return their fire and units that close to 2 tiles
    /// detect them.
    pub fn revealed_enemies(&self) -> &[AiEntity] {
        &self.revealed_enemies
    }
    pub fn remembered_contacts(&self) -> &[AiRememberedContact] {
        &self.remembered_contacts
    }
    pub fn resources(&self) -> &[AiResource] {
        &self.resources
    }
    pub fn submitted_builds(&self) -> &[AiBuildObservation] {
        &self.submitted_builds
    }
    pub fn completed_upgrades(&self) -> &[UpgradeKind] {
        &self.completed_upgrades
    }
    pub fn smokes(&self) -> &[AiSmokeCloud] {
        &self.smokes
    }
    /// Shields in sight, own and enemy, sorted by id.
    pub fn shields(&self) -> &[AiShield] {
        &self.shields
    }
    pub fn tank_traps(&self) -> &[AiEntity] {
        &self.tank_traps
    }

    pub(crate) fn from_host(
        start: &StartPayload,
        snapshot: &Snapshot,
        player_id: u32,
        submitted_builds: impl IntoIterator<Item = AiBuildObservation>,
        alive_player_ids: Option<&[u32]>,
    ) -> Option<Self> {
        let own = start.players.iter().find(|player| player.id == player_id)?;
        let team_id = own.team_id;
        let mut players = start
            .players
            .iter()
            .map(|player| AiPlayer {
                id: player.id,
                team_id: player.team_id,
                faction_id: player.faction_id.clone(),
                is_ai: player.is_ai,
                is_alive: alive_player_ids
                    .map(|ids| ids.contains(&player.id))
                    .unwrap_or(true),
                start_tile: (player.start_tile_x, player.start_tile_y),
            })
            .collect::<Vec<_>>();
        players.sort_by_key(|player| player.id);

        let mut owned = snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner == player_id)
            .filter_map(|entity| normalize_entity(entity, true, true, true))
            .filter(gameplay_entity)
            .collect::<Vec<_>>();
        owned.sort_by_key(|entity| entity.id);
        let mut visible_allies = snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner != NEUTRAL && entity.owner != player_id)
            .filter(|entity| !entity.vision_only)
            .filter(|entity| is_ally(&players, team_id, entity.owner))
            .filter_map(|entity| normalize_entity(entity, false, true, false))
            .filter(gameplay_entity)
            .collect::<Vec<_>>();
        visible_allies.sort_by_key(|entity| entity.id);
        let mut visible_enemies = snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner != NEUTRAL && entity.owner != player_id)
            .filter(|entity| !entity.vision_only)
            .filter(|entity| is_enemy(&players, player_id, team_id, entity.owner))
            .filter_map(|entity| normalize_entity(entity, false, false, false))
            .filter(gameplay_entity)
            .collect::<Vec<_>>();
        visible_enemies.sort_by_key(|entity| entity.id);
        let mut revealed_enemies = snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner != NEUTRAL && entity.owner != player_id)
            .filter(|entity| entity.vision_only)
            .filter(|entity| is_enemy(&players, player_id, team_id, entity.owner))
            .filter_map(|entity| normalize_entity(entity, false, false, false))
            .filter(|entity| entity.kind.is_unit())
            .collect::<Vec<_>>();
        revealed_enemies.sort_by_key(|entity| entity.id);
        let mut tank_traps = snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner == NEUTRAL && !entity.vision_only)
            .filter_map(|entity| normalize_entity(entity, false, false, false))
            .filter(|entity| entity.kind == EntityKind::TankTrap)
            .collect::<Vec<_>>();
        tank_traps.sort_by_key(|entity| entity.id);

        let mut resources = start
            .map
            .resources
            .iter()
            .filter_map(|resource| {
                let kind = resource.kind.parse::<EntityKind>().ok()?;
                kind.is_node().then_some((
                    resource.id,
                    AiResource {
                        id: resource.id,
                        kind,
                        position: (resource.x, resource.y),
                        remaining: AiResourceAmount::Unknown,
                    },
                ))
            })
            .collect::<BTreeMap<_, _>>();
        for delta in &snapshot.resource_deltas {
            if let Some(resource) = resources.get_mut(&delta.id) {
                resource.remaining = AiResourceAmount::Known(delta.remaining);
            }
        }
        for entity in snapshot
            .entities
            .iter()
            .filter(|entity| entity.owner == NEUTRAL)
        {
            let Some(kind) = entity
                .kind
                .parse::<EntityKind>()
                .ok()
                .filter(|kind| kind.is_node())
            else {
                continue;
            };
            resources.insert(
                entity.id,
                AiResource {
                    id: entity.id,
                    kind,
                    position: (entity.x, entity.y),
                    remaining: AiResourceAmount::Known(entity.remaining.unwrap_or(0)),
                },
            );
        }

        let mut remembered_contacts =
            snapshot
                .remembered_buildings
                .iter()
                .filter_map(|contact| {
                    Some(AiRememberedContact {
                        id: contact.id,
                        owner: contact.owner,
                        kind: contact.kind.parse().ok()?,
                        position: (contact.x, contact.y),
                        observed_tick: contact.observed_tick,
                    })
                })
                .chain(snapshot.remembered_anti_tank_guns.iter().map(|contact| {
                    AiRememberedContact {
                        id: contact.id,
                        owner: contact.owner,
                        kind: EntityKind::AntiTankGun,
                        position: (contact.x, contact.y),
                        observed_tick: contact.observed_tick,
                    }
                }))
                .collect::<Vec<_>>();
        let current_contact_ids = owned
            .iter()
            .chain(&visible_allies)
            .chain(&visible_enemies)
            .map(|entity| entity.id)
            .collect::<BTreeSet<_>>();
        remembered_contacts.retain(|contact| !current_contact_ids.contains(&contact.id));
        remembered_contacts.sort_by_key(|contact| (contact.id, contact.observed_tick));
        remembered_contacts.dedup_by_key(|contact| contact.id);

        let mut submitted_builds = submitted_builds.into_iter().collect::<Vec<_>>();
        submitted_builds.sort_unstable();
        submitted_builds.dedup();
        let mut completed_upgrades = snapshot
            .upgrades
            .iter()
            .filter_map(|id| id.parse::<UpgradeKind>().ok())
            .collect::<Vec<_>>();
        completed_upgrades.sort_unstable();
        completed_upgrades.dedup();
        let mut smokes = snapshot
            .smokes
            .iter()
            .map(|cloud| AiSmokeCloud {
                id: cloud.id,
                position: (cloud.x, cloud.y),
                radius_tiles: cloud.radius_tiles,
                expires_in: cloud.expires_in,
            })
            .collect::<Vec<_>>();
        smokes.sort_by_key(|cloud| cloud.id);
        let shield_radius =
            rts_rules::balance::DISCIPLE_SHIELD_RADIUS_TILES * start.map.tile_size as f32;
        let mut shields = snapshot
            .ability_objects
            .iter()
            .filter(|object| object.kind == rts_sim::protocol::ability_object_kinds::SHIELD)
            .map(|object| {
                let state = object.owner_state.as_ref();
                AiShield {
                    id: object.id,
                    owner: object.owner,
                    caster_id: object.source_caster_id,
                    position: (object.x, object.y),
                    hp: state.and_then(|s| s.hp).map_or(0, u32::from),
                    max_hp: state.and_then(|s| s.max_hp).map_or(0, u32::from),
                    radius: state.and_then(|s| s.radius).unwrap_or(shield_radius),
                    expires_in: object.expires_in.unwrap_or(0),
                }
            })
            .collect::<Vec<_>>();
        shields.sort_by_key(|shield| shield.id);

        Some(Self {
            lifetime_mined: AiResourceTotals::default(),
            own_losses: Default::default(),
            observed_enemy_losses: BTreeMap::new(),
            base_sites: Vec::new(),
            player_id,
            faction_id: own.faction_id.clone(),
            tick: snapshot.tick,
            team_id,
            visible_tiles: snapshot.visible_tiles.clone(),
            economy: AiEconomy {
                steel: snapshot.steel,
                oil: snapshot.oil,
                supply_used: snapshot.supply_used,
                supply_cap: snapshot.supply_cap,
            },
            map: AiMap {
                width: start.map.width,
                height: start.map.height,
                tile_size: start.map.tile_size,
                terrain: start
                    .map
                    .terrain
                    .iter()
                    .copied()
                    .map(AiTerrain::from_code)
                    .collect(),
                concealment_tiles: start
                    .map
                    .concealment_tiles
                    .iter()
                    .map(|t| (t.x, t.y))
                    .collect(),
                no_entrenchment_tiles: start
                    .map
                    .no_entrenchment_tiles
                    .iter()
                    .map(|t| (t.x, t.y))
                    .collect(),
                slow_movement_tiles: start
                    .map
                    .slow_movement_tiles
                    .iter()
                    .map(|t| (t.x, t.y))
                    .collect(),
                unwalkable_tiles: start
                    .map
                    .unwalkable_tiles
                    .iter()
                    .map(|tile| (tile.x, tile.y))
                    .collect(),
                no_vehicle_tiles: start
                    .map
                    .no_vehicle_tiles
                    .iter()
                    .map(|t| (t.x, t.y))
                    .collect(),
                tree_trunks: start
                    .map
                    .doodads
                    .iter()
                    .filter(|d| d.type_id.starts_with("tree."))
                    .map(|d| (d.x, d.y))
                    .collect(),
                no_building_tiles: start
                    .map
                    .no_building_tiles
                    .iter()
                    .map(|tile| (tile.x, tile.y))
                    .collect(),
            },
            players,
            owned,
            visible_allies,
            visible_enemies,
            revealed_enemies,
            remembered_contacts,
            resources: resources.into_values().collect(),
            submitted_builds,
            completed_upgrades,
            smokes,
            shields,
            tank_traps,
        })
    }
}

fn normalize_entity(
    view: &EntityView,
    completion_activity_known: bool,
    production_details_known: bool,
    owned: bool,
) -> Option<AiEntity> {
    let kind = view.kind.parse::<EntityKind>().ok()?;
    let state = match view.state.as_str() {
        states::IDLE => AiEntityState::Idle,
        states::MOVE => AiEntityState::Move,
        states::ATTACK => AiEntityState::Attack,
        states::GATHER => AiEntityState::Gather,
        states::BUILD => AiEntityState::Build,
        states::TRAIN => AiEntityState::Train,
        states::CONSTRUCT => AiEntityState::Construct,
        states::DEAD => AiEntityState::Dead,
        _ => AiEntityState::Unknown,
    };
    let can_produce = !rts_rules::economy::trainable_units(kind).is_empty()
        || !upgrade::researchable_upgrades(kind).is_empty();
    Some(AiEntity {
        id: view.id,
        owner: view.owner,
        kind,
        position: (view.x, view.y),
        health: AiHealth {
            current: view.hp,
            maximum: view.max_hp,
        },
        state,
        completion: view
            .build_progress
            .map_or(AiCompletion::Complete, |progress| {
                AiCompletion::UnderConstruction {
                    progress,
                    active: completion_activity_known.then_some(view.build_active),
                }
            }),
        production: can_produce.then_some(AiProduction {
            queue_len: production_details_known.then_some(view.prod_queue.unwrap_or(0) as usize),
            current_kind: view.prod_kind.as_deref().and_then(|id| id.parse().ok()),
            current_upgrade: view.prod_upgrade.as_deref().and_then(|id| id.parse().ok()),
            progress: view.prod_progress,
            waiting_for_resources: production_details_known.then_some(view.prod_waiting),
        }),
        latched_resource: view.latched_node,
        extractor_active: view.extractor_active,
        target: view.target_id,
        occupied_trench_id: view.occupied_trench_id,
        abilities: view
            .abilities
            .iter()
            .filter_map(|ability| {
                Some(AiAbilityState {
                    active_ticks: ability
                        .expires_in
                        .or(view
                            .breakthrough_ticks
                            .filter(|_| ability.ability == "breakthrough"))
                        .unwrap_or(0),
                    kind: ability.ability.parse().ok()?,
                    cooldown_left: ability.cooldown_left,
                    remaining_uses: ability.remaining_uses,
                    available_tick: ability.available_tick,
                    lockout_until_tick: ability.lockout_until_tick,
                    charge_recharge_left: ability.charge_recharge_left,
                })
            })
            .collect(),
        panzerfaust_loaded: view.panzerfaust_loaded.filter(|_| owned),
        // The snapshot already gates each field: insight, rank and glow are public for visible
        // fighters; chosen Dao and Grounds entrants reach only the owner and allies.
        cultivator: view.insight.map(|insight| AiCultivatorState {
            insight,
            master: view.dao_master.unwrap_or(false),
            dao_ready: view.dao_ready.unwrap_or(false),
            chosen_dao: view.chosen_dao.as_deref().and_then(AiDao::from_protocol),
            item_radiance_tier: view.item_radiance_tier,
        }),
        tournament_entrants: view.tournament_entrants,
        facing: view.facing,
    })
}

fn gameplay_entity(entity: &AiEntity) -> bool {
    entity.kind.is_unit() || entity.kind.is_building()
}

fn is_enemy(players: &[AiPlayer], player_id: u32, own_team: u32, owner: u32) -> bool {
    owner != player_id
        && players
            .iter()
            .find(|player| player.id == owner)
            .map(|player| player.team_id != own_team || own_team == 0)
            .unwrap_or(false)
}

fn is_ally(players: &[AiPlayer], own_team: u32, owner: u32) -> bool {
    own_team != 0
        && players
            .iter()
            .find(|player| player.id == owner)
            .map(|player| player.team_id == own_team)
            .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rts_sim::game::{Game, PlayerInit};

    fn players() -> Vec<PlayerInit> {
        vec![
            PlayerInit {
                id: 1,
                team_id: 1,
                faction_id: "kriegsia".to_string(),
                name: "One".to_string(),
                color: "#111111".to_string(),
                is_ai: true,
            },
            PlayerInit {
                id: 2,
                team_id: 2,
                faction_id: "kriegsia".to_string(),
                name: "Two".to_string(),
                color: "#222222".to_string(),
                is_ai: true,
            },
        ]
    }

    #[test]
    fn real_game_frame_excludes_hidden_entities_and_keeps_unknown_resource_amounts() {
        let game = Game::new_without_ai_controllers(&players(), 41);
        let mut start = game.start_payload();
        start.map.resources.push(rts_sim::protocol::ResourceNode {
            golden: false,
            id: 999_999,
            kind: rts_sim::protocol::kinds::OIL.to_string(),
            x: start.map.tile_size as f32 * 0.5,
            y: start.map.tile_size as f32 * 0.5,
        });
        let fogged = game.snapshot_for(1);
        let full = game.snapshot_full_for(1);
        let hidden = full
            .entities
            .iter()
            .find(|entity| {
                entity.owner == 2 && !fogged.entities.iter().any(|seen| seen.id == entity.id)
            })
            .expect("starting enemy entity is hidden from player one")
            .clone();

        let frame = AiFrame::from_host(&start, &fogged, 1, [], Some(&[1, 2])).unwrap();
        assert!(frame.visible_enemies().is_empty());
        assert_eq!(
            frame
                .resources()
                .iter()
                .find(|resource| resource.id == 999_999)
                .map(|resource| resource.remaining),
            Some(AiResourceAmount::Unknown)
        );

        let mut hidden_variant = fogged.clone();
        let mut memory_only = hidden.clone();
        memory_only.vision_only = true;
        hidden_variant.entities.push(memory_only);
        let variant = AiFrame::from_host(&start, &hidden_variant, 1, [], Some(&[1, 2])).unwrap();
        assert_eq!(frame, variant);

        let remembered = rts_sim::protocol::RememberedBuildingView {
            id: hidden.id,
            owner: hidden.owner,
            kind: hidden.kind.clone(),
            x: hidden.x,
            y: hidden.y,
            footprint: Vec::new(),
            observed_tick: fogged.tick,
            observation_post: false,
        };
        let mut remembered_variant = fogged.clone();
        remembered_variant
            .remembered_buildings
            .push(remembered.clone());
        let remembered_frame =
            AiFrame::from_host(&start, &remembered_variant, 1, [], Some(&[1, 2])).unwrap();
        assert!(remembered_frame.visible_enemies().is_empty());
        assert_eq!(remembered_frame.remembered_contacts()[0].id, hidden.id);

        remembered_variant.entities.push(hidden);
        let visible_frame =
            AiFrame::from_host(&start, &remembered_variant, 1, [], Some(&[1, 2])).unwrap();
        assert!(visible_frame
            .visible_enemies()
            .iter()
            .any(|entity| entity.id == remembered.id));
        assert!(visible_frame.remembered_contacts().is_empty());
    }

    #[test]
    fn panzerfaust_rocket_state_is_owner_only_and_matches_legacy_observation() {
        let game = Game::new_without_ai_controllers(&players(), 47);
        let mut start = game.start_payload();
        let mut ally = start.players[0].clone();
        ally.id = 3;
        start.players.push(ally);
        let mut snapshot = game.snapshot_for(1);
        let template = snapshot.entities[0].clone();
        for (id, owner, loaded) in [
            (9_000_001, 1, false),
            (9_000_002, 1, true),
            (9_000_003, 2, false),
            (9_000_004, 3, false),
        ] {
            let mut entity = template.clone();
            entity.id = id;
            entity.owner = owner;
            entity.kind = "panzerfaust".to_string();
            entity.panzerfaust_loaded = Some(loaded);
            snapshot.entities.push(entity);
        }

        let frame = AiFrame::from_host(&start, &snapshot, 1, [], Some(&[1, 2, 3])).unwrap();
        for (id, loaded) in [(9_000_001, false), (9_000_002, true)] {
            assert_eq!(
                frame
                    .owned()
                    .iter()
                    .find(|entity| entity.id == id)
                    .unwrap()
                    .panzerfaust_loaded,
                Some(loaded)
            );
        }
        for (entities, id) in [
            (frame.visible_enemies(), 9_000_003),
            (frame.visible_allies(), 9_000_004),
        ] {
            assert_eq!(
                entities
                    .iter()
                    .find(|entity| entity.id == id)
                    .unwrap()
                    .panzerfaust_loaded,
                None
            );
        }
        let observation = crate::ai_core::observation::AiObservation::from_frame(&frame).unwrap();
        assert_eq!(observation.spent_panzerfausts, vec![9_000_001]);
        assert_eq!(
            Some(observation),
            crate::ai_core::observation::AiObservation::from_snapshot_with_alive(
                &start,
                &snapshot,
                1,
                [],
                Some(&[1, 2, 3]),
            )
        );
    }

    #[test]
    fn public_and_legacy_resource_knowledge_are_deliberately_distinct() {
        let game = Game::new_without_ai_controllers(&players(), 43);
        let start = game.start_payload();
        let snapshot = game.snapshot_for(1);
        let frame = AiFrame::from_host(&start, &snapshot, 1, [], Some(&[1, 2])).unwrap();
        let legacy = crate::ai_core::observation::AiObservation::from_frame(&frame).unwrap();

        assert!(frame.players().iter().all(|player| player.is_ai));
        assert!(legacy.players.iter().all(|player| !player.is_ai));
        for resource in frame.resources() {
            if resource.remaining == AiResourceAmount::Unknown {
                assert_eq!(
                    legacy
                        .resources
                        .iter()
                        .find(|legacy| legacy.id == resource.id)
                        .unwrap()
                        .remaining,
                    1
                );
            }
        }
    }

    #[test]
    fn redacted_entity_details_remain_unknown_without_changing_legacy_projection() {
        let game = Game::new_without_ai_controllers(&players(), 47);
        let start = game.start_payload();
        let mut snapshot = game.snapshot_for(1);

        let owned_producer = snapshot
            .entities
            .iter_mut()
            .find(|entity| entity.owner == 1 && entity.kind == "resource_depot")
            .expect("player one starts with a resource depot");
        let producer_kind = owned_producer.kind.parse::<EntityKind>().unwrap();
        owned_producer.build_progress = Some(0.5);
        owned_producer.build_active = false;
        owned_producer.prod_upgrade = Some(UpgradeKind::TankUnlock.to_protocol_str().to_string());

        let hidden_enemy = game
            .snapshot_full_for(1)
            .entities
            .into_iter()
            .find(|entity| entity.owner == 2 && entity.kind == "resource_depot")
            .expect("player two starts with a resource depot");
        assert!(!snapshot
            .entities
            .iter()
            .any(|entity| entity.id == hidden_enemy.id));
        snapshot.entities.push(hidden_enemy);

        let frame = AiFrame::from_host(&start, &snapshot, 1, [], Some(&[1, 2])).unwrap();
        let owned = frame
            .owned()
            .iter()
            .find(|entity| entity.kind == producer_kind)
            .unwrap();
        assert_eq!(
            owned.completion,
            AiCompletion::UnderConstruction {
                progress: 0.5,
                active: Some(false),
            }
        );
        assert_eq!(owned.production.unwrap().queue_len, Some(0));
        assert_eq!(
            owned.production.unwrap().current_upgrade,
            Some(UpgradeKind::TankUnlock)
        );
        assert_eq!(owned.production.unwrap().waiting_for_resources, Some(false));

        let enemy = frame
            .visible_enemies()
            .iter()
            .find(|entity| entity.kind == producer_kind)
            .unwrap();
        assert_eq!(enemy.production.unwrap().queue_len, None);
        assert_eq!(enemy.production.unwrap().waiting_for_resources, None);

        let projected = crate::ai_core::observation::AiObservation::from_frame(&frame);
        let direct = crate::ai_core::observation::AiObservation::from_snapshot_with_alive(
            &start,
            &snapshot,
            1,
            [],
            Some(&[1, 2]),
        );
        assert_eq!(projected, direct);
    }
    #[test]
    fn units_seen_only_by_their_fire_are_revealed_not_visible() {
        let game = Game::new_without_ai_controllers(&players(), 41);
        let start = game.start_payload();
        let fogged = game.snapshot_for(1);
        let full = game.snapshot_full_for(1);
        let mut shooter = full
            .entities
            .iter()
            .find(|entity| {
                entity.owner == 2
                    && rts_sim::protocol::kind_from_wire(&entity.kind).is_some_and(|k| k.is_unit())
                    && !fogged.entities.iter().any(|seen| seen.id == entity.id)
            })
            .expect("an enemy starting unit is hidden from player one")
            .clone();
        shooter.vision_only = true;
        let mut revealed = fogged.clone();
        revealed.entities.push(shooter.clone());
        let frame = AiFrame::from_host(&start, &revealed, 1, [], Some(&[1, 2])).unwrap();
        assert!(frame.visible_enemies().is_empty());
        assert_eq!(
            frame
                .revealed_enemies()
                .iter()
                .map(|e| e.id)
                .collect::<Vec<_>>(),
            vec![shooter.id]
        );
        // A building shown vision-only is not a shooter.
        let mut building = full
            .entities
            .iter()
            .find(|entity| {
                entity.owner == 2
                    && rts_sim::protocol::kind_from_wire(&entity.kind)
                        .is_some_and(|k| k.is_building())
            })
            .expect("enemy starting building")
            .clone();
        building.vision_only = true;
        let mut ghost = fogged.clone();
        ghost.entities.push(building);
        let frame = AiFrame::from_host(&start, &ghost, 1, [], Some(&[1, 2])).unwrap();
        assert!(frame.revealed_enemies().is_empty());
    }

    fn base_test_frame() -> AiFrame {
        use super::super::{AiBaseSite, AiBaseSiteId};
        let game = Game::new_without_ai_controllers(&players(), 41);
        AiFrame::from_host(
            &game.start_payload(),
            &game.snapshot_for(1),
            1,
            [],
            Some(&[1, 2]),
        )
        .unwrap()
        .with_base_sites(&[
            AiBaseSite {
                id: AiBaseSiteId::Start(1),
                position: (100.0, 100.0),
                resource_ids: vec![10],
                ground_distances_from_starts: [(1, 0.0), (2, 400.0)].into_iter().collect(),
            },
            AiBaseSite {
                id: AiBaseSiteId::Start(2),
                position: (500.0, 100.0),
                resource_ids: vec![20],
                ground_distances_from_starts: [(1, 400.0), (2, 0.0)].into_iter().collect(),
            },
            AiBaseSite {
                id: AiBaseSiteId::ResourceCluster(2),
                position: (200.0, 100.0),
                resource_ids: vec![30],
                ground_distances_from_starts: [(1, 100.0), (2, 300.0)].into_iter().collect(),
            },
            AiBaseSite {
                id: AiBaseSiteId::ResourceCluster(3),
                position: (400.0, 100.0),
                resource_ids: vec![40],
                ground_distances_from_starts: [(1, 300.0), (2, 100.0)].into_iter().collect(),
            },
            AiBaseSite {
                id: AiBaseSiteId::ResourceCluster(4),
                position: (100.0, 200.0),
                resource_ids: vec![50],
                ground_distances_from_starts: [(1, 100.0), (2, 440.0)].into_iter().collect(),
            },
        ])
    }

    #[test]
    fn base_rankings_are_player_relative_one_based_and_stable() {
        use super::super::{AiBaseSiteId::*, WorldQueries};
        let mut frame = base_test_frame();
        let order = |frame: &AiFrame, player| {
            WorldQueries::new(frame)
                .ranked_bases(player)
                .iter()
                .map(|base| (base.rank, base.site.id))
                .collect::<Vec<_>>()
        };
        let expected = vec![
            (1, Start(1)),
            (2, ResourceCluster(2)),
            (3, ResourceCluster(4)),
            (4, ResourceCluster(3)),
            (5, Start(2)),
        ];
        assert_eq!(order(&frame, 1), expected);
        assert_eq!(
            WorldQueries::new(&frame).base(2, 2).unwrap().site.id,
            ResourceCluster(3)
        );
        assert!(WorldQueries::new(&frame).base(1, 0).is_none());
        assert!(WorldQueries::new(&frame).base(1, 6).is_none());
        assert!(WorldQueries::new(&frame).base(99, 1).is_none());
        frame.owned.clear();
        frame.resources.clear();
        frame.base_sites.reverse();
        assert_eq!(order(&frame, 1), expected);
    }

    #[test]
    fn base_occupation_keeps_fog_evidence_distinct_and_never_claims_vacancy() {
        use super::super::{AiBaseEvidence, AiBaseSiteId::*, WorldQueries};
        let mut frame = base_test_frame();
        let mut depot = frame
            .owned
            .iter()
            .find(|e| e.kind == EntityKind::ResourceDepot)
            .unwrap()
            .clone();
        frame.owned.clear();
        frame.visible_allies.clear();
        frame.visible_enemies.clear();
        frame.remembered_contacts.clear();
        assert!(WorldQueries::new(&frame)
            .known_base_depots(Start(2))
            .is_empty());
        depot.id = 987;
        depot.owner = 2;
        depot.position = (500.0, 100.0);
        frame.remembered_contacts.push(AiRememberedContact {
            id: depot.id,
            owner: 2,
            kind: depot.kind,
            position: depot.position,
            observed_tick: 17,
        });
        let query = WorldQueries::new(&frame);
        assert_eq!(
            query.known_base_depots(Start(2))[0].evidence,
            AiBaseEvidence::Remembered { observed_tick: 17 }
        );
        frame.visible_enemies.push(depot.clone());
        assert_eq!(
            WorldQueries::new(&frame).known_base_depots(Start(2))[0].evidence,
            AiBaseEvidence::Visible
        );
        frame.visible_enemies.clear();
        depot.position = (100.0, 100.0);
        depot.owner = 1;
        frame.owned.push(depot);
        assert!(WorldQueries::new(&frame)
            .known_base_depots(Start(2))
            .is_empty());
        assert_eq!(
            WorldQueries::new(&frame).known_base_depots(Start(1))[0].evidence,
            AiBaseEvidence::Owned
        );
    }
}
