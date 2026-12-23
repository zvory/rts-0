use std::{
    collections::{BTreeMap, HashMap},
    hash::{BuildHasherDefault, Hasher},
    sync::OnceLock,
};

use super::{Entity, EntityKind, GatherPhase};
use serde::{Deserialize, Serialize};

const RESOURCE_EXTRACTOR_POSITION_EPS_PX: f32 = 0.001;

/// Hashes the server-allocated `u32` ids used only by [`EntityStore`].
///
/// The identity fast path preserves distinct low bucket bits for monotonically allocated ids. The
/// phase benchmark also checked it against an odd-multiplier mix because sequential ids share
/// high-bit control fingerprints.
///
/// The fallback byte path is total because `Hasher` supplies the other integer writers in terms of
/// it, even though this private map's `u32` keys use `write_u32` directly.
#[derive(Default)]
struct EntityIdHasher(u64);

impl Hasher for EntityIdHasher {
    fn finish(&self) -> u64 {
        self.0
    }

    fn write(&mut self, bytes: &[u8]) {
        for &byte in bytes {
            self.0 ^= u64::from(byte);
            self.0 = self.0.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }

    fn write_u32(&mut self, value: u32) {
        self.0 = u64::from(value);
    }
}

type EntityMap = HashMap<u32, Entity, BuildHasherDefault<EntityIdHasher>>;

/// The authoritative collection of all entities, keyed by stable id.
///
/// Ids increase monotonically and are never reused. All access is fallible so the tick loop
/// can freely reference ids that may have been removed (dead units, depleted state) without
/// risking a panic.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EntityStore {
    next_id: u32,
    map: EntityMap,
    // Derived from membership alone. Every insert/remove invalidates this, including
    // changes between two service passes in the same tick.
    #[serde(skip)]
    ordered_ids: OnceLock<Vec<u32>>,
}

impl EntityStore {
    pub fn new() -> Self {
        EntityStore {
            // Start ids at 1 so 0 can never collide with the neutral-owner sentinel in
            // any accidental id/owner confusion, and so `0` reads as "no entity".
            next_id: 1,
            map: EntityMap::default(),
            ordered_ids: OnceLock::new(),
        }
    }

    /// Allocate the next stable id.
    fn alloc_id(&mut self) -> u32 {
        let id = self.next_id;
        self.next_id = self.next_id.wrapping_add(1);
        id
    }

    /// Insert a fully-formed entity, assigning it a fresh id. Returns the new id.
    pub fn insert(&mut self, mut e: Entity) -> u32 {
        let id = self.alloc_id();
        e.id = id;
        self.ordered_ids.take();
        self.map.insert(id, e);
        id
    }

    /// Spawn a unit of `kind` for `owner` at a world position, fully built and idle.
    /// Returns `None` if `kind` is not a known unit.
    pub fn spawn_unit(&mut self, owner: u32, kind: EntityKind, x: f32, y: f32) -> Option<u32> {
        let e = Entity::new_unit(owner, kind, x, y)?;
        Some(self.insert(e))
    }

    /// Spawn a building of `kind` for `owner`. The position is the building center in world
    /// pixels. If `finished` is true the building starts fully built; otherwise it begins in
    /// CONSTRUCT state with zero progress. Returns `None` if `kind` is not a known building.
    pub fn spawn_building(
        &mut self,
        owner: u32,
        kind: EntityKind,
        x: f32,
        y: f32,
        finished: bool,
    ) -> Option<u32> {
        let e = Entity::new_building(owner, kind, x, y, finished)?;
        Some(self.insert(e))
    }

    /// Spawn a neutral resource node of `kind` (`steel` | `oil`) at a world position.
    pub fn spawn_node(&mut self, kind: EntityKind, x: f32, y: f32) -> Option<u32> {
        self.spawn_base_node(kind, x, y, false)
    }

    pub(in crate::game) fn spawn_base_node(
        &mut self,
        kind: EntityKind,
        x: f32,
        y: f32,
        golden: bool,
    ) -> Option<u32> {
        let mut entity = Entity::new_node(kind, x, y)?;
        if let Some(node) = entity.resource_node.as_mut() {
            node.golden = golden;
            if golden {
                node.remaining = node.remaining.saturating_mul(2);
            }
        }
        Some(self.insert(entity))
    }

    pub fn get(&self, id: u32) -> Option<&Entity> {
        self.map.get(&id)
    }

    pub fn get_mut(&mut self, id: u32) -> Option<&mut Entity> {
        self.map.get_mut(&id)
    }

    pub(in crate::game) fn can_place_shield(&self, caster: u32) -> bool {
        self.get(caster).is_some_and(|e| e.shield.is_some())
            || self.map.values().filter(|e| e.shield.is_some()).count()
                < crate::game::ability_runtime::MAX_ACTIVE_ABILITY_OBJECTS
    }

    /// Apply one shield armor layer to an incoming hostile hit. The first eligible field
    /// in caster-id order takes the full unmitigated hit, including the hit that breaks it.
    #[allow(clippy::too_many_arguments)]
    pub(in crate::game) fn shielded_damage(
        &mut self,
        victim: u32,
        attacker_owner: u32,
        damage: u32,
        full_damage: u32,
        armor_penetration: f32,
        source: (f32, f32),
        teams: &crate::game::teams::TeamRelations,
    ) -> u32 {
        let Some(target) = self.get(victim) else {
            return damage;
        };
        if (!target.is_unit() && !target.is_building())
            || target.hp == 0
            || target.invulnerable()
            || !teams.is_enemy_owner(attacker_owner, target.owner)
        {
            return damage;
        }
        let (owner, x, y) = (target.owner, target.pos_x(), target.pos_y());
        // Match occupancy's tile-centered rectangular building footprint.
        let footprint = crate::config::building_stats(target.kind).map(|stats| {
            let ts = crate::config::TILE_SIZE as f32;
            let left = ((x / ts).floor() - (stats.foot_w / 2) as f32).max(0.0) * ts;
            let top = ((y / ts).floor() - (stats.foot_h / 2) as f32).max(0.0) * ts;
            let right = ((x / ts).floor() + (stats.foot_w - stats.foot_w / 2) as f32) * ts;
            let bottom = ((y / ts).floor() + (stats.foot_h - stats.foot_h / 2) as f32) * ts;
            (left, top, right, bottom)
        });
        let radius = crate::config::DISCIPLE_SHIELD_RADIUS_TILES * crate::config::TILE_SIZE as f32;
        let mut shields: Vec<_> = self
            .map
            .values()
            .filter(|e| e.shield.is_some())
            .map(|e| e.id)
            .collect();
        shields.sort_unstable();
        for id in shields {
            let Some(caster) = self.get_mut(id) else {
                continue;
            };
            if caster.hp == 0
                || (caster.owner != owner && !teams.same_team_player(owner, caster.owner))
            {
                continue;
            }
            let Some(shield) = caster.shield.as_mut() else {
                continue;
            };
            let dx = x - shield.x.to_world();
            let dy = y - shield.y.to_world();
            let covered = footprint.map_or(dx * dx + dy * dy <= radius * radius, |rect| {
                crate::rules::combat::shield_covers_building(
                    (shield.x.to_world(), shield.y.to_world()),
                    radius,
                    rect,
                )
            });
            if !covered {
                continue;
            }
            let sx = source.0 - shield.x.to_world();
            let sy = source.1 - shield.y.to_world();
            if sx * sx + sy * sy <= radius * radius {
                continue;
            }
            if shield.remaining == 0 || full_damage == 0 {
                continue;
            }
            shield.remaining = shield.remaining.saturating_sub(full_damage);
            if shield.remaining == 0 {
                caster.shield = None;
            }
            return crate::rules::combat::damage_after_armor_reduction(
                damage,
                crate::config::DISCIPLE_SHIELD_ARMOR_REDUCTION,
                armor_penetration,
            );
        }
        damage
    }

    /// Whether an entity with this id still exists.
    pub fn contains(&self, id: u32) -> bool {
        self.map.contains_key(&id)
    }

    /// Remove an entity, returning it if present.
    pub fn remove(&mut self, id: u32) -> Option<Entity> {
        self.ordered_ids.take();
        self.map.remove(&id)
    }

    /// Iterate over all entities (shared).
    pub fn iter(&self) -> impl Iterator<Item = &Entity> {
        self.ordered_ids().iter().filter_map(|id| self.map.get(id))
    }

    fn ordered_ids(&self) -> &[u32] {
        self.ordered_ids.get_or_init(|| {
            let mut ids: Vec<_> = self.map.keys().copied().collect();
            ids.sort_unstable();
            ids
        })
    }

    /// Stable snapshot of live ids for passes that mutate the store during traversal.
    pub fn ids(&self) -> Vec<u32> {
        self.ordered_ids().to_vec()
    }

    #[cfg(test)]
    pub(crate) fn next_id_for_test(&self) -> u32 {
        self.next_id
    }

    pub(in crate::game) fn checkpoint_next_id(&self) -> u32 {
        self.next_id
    }

    pub(in crate::game) fn checkpoint_entities(&self) -> Vec<Entity> {
        let mut entities = self.iter().cloned().collect::<Vec<_>>();
        entities.sort_by_key(|entity| entity.id);
        entities
    }

    pub(in crate::game) fn from_checkpoint_entities(next_id: u32, entities: Vec<Entity>) -> Self {
        let map = entities
            .into_iter()
            .map(|entity| (entity.id, entity))
            .collect::<BTreeMap<_, _>>()
            .into_iter()
            .collect();
        Self {
            next_id,
            map,
            ordered_ids: OnceLock::new(),
        }
    }

    /// Whether `player` owns at least one entity (unit or building).
    pub fn player_alive(&self, player: u32) -> bool {
        self.map.values().any(|e| e.owner == player)
    }

    /// Whichever gatherer currently holds `node_id`'s single harvest slot, if any.
    ///
    /// A reservation is only authoritative while the recorded gatherer is alive, is still
    /// gathering this exact node, and is in the `Harvesting` phase. Stale ids are ignored so
    /// command handling and economy progression agree on when a slot is actually occupied.
    pub fn node_slot_holder(&self, node_id: u32) -> Option<u32> {
        let miner_id = self.get(node_id).and_then(|n| n.miner())?;
        if self.worker_holds_node_slot(miner_id, node_id) {
            Some(miner_id)
        } else {
            None
        }
    }

    /// Living extractor bound to this exact resource node, if any.
    ///
    /// Direct gatherers and depot production share this query so the two economy paths cannot
    /// claim one Steel patch in the same tick.
    pub fn resource_extractor_for_node(&self, node_id: u32) -> Option<u32> {
        let node = self
            .get(node_id)
            .filter(|node| node.is_node() && node.remaining().unwrap_or(0) > 0)?;
        self.iter()
            .find(|entity| {
                entity.hp > 0
                    && entity.kind.extracted_resource_kind() == Some(node.kind)
                    && (entity.pos_x() - node.pos_x()).abs() <= RESOURCE_EXTRACTOR_POSITION_EPS_PX
                    && (entity.pos_y() - node.pos_y()).abs() <= RESOURCE_EXTRACTOR_POSITION_EPS_PX
            })
            .map(|entity| entity.id)
    }

    /// Claim `node_id`'s harvest slot for `worker_id` if the gatherer is in the authoritative
    /// slot-holding state and no other valid gatherer already holds it.
    pub fn claim_miner(&mut self, node_id: u32, worker_id: u32) -> bool {
        if matches!(self.node_slot_holder(node_id), Some(holder) if holder != worker_id) {
            return false;
        }
        if !self.worker_holds_node_slot(worker_id, node_id) {
            return false;
        }
        let Some(node) = self.get_mut(node_id).and_then(|n| n.resource_node.as_mut()) else {
            return false;
        };
        node.miner = Some(worker_id);
        true
    }

    /// Clear any stale node `miner` fields that no longer point at a valid slot holder.
    pub fn clear_stale_miner_slots(&mut self) {
        let stale_nodes: Vec<u32> = self
            .iter()
            .filter(|e| e.miner().is_some() && self.node_slot_holder(e.id).is_none())
            .map(|e| e.id)
            .collect();
        for node_id in stale_nodes {
            if let Some(node) = self.get_mut(node_id).and_then(|n| n.resource_node.as_mut()) {
                node.miner = None;
            }
        }
    }

    fn worker_holds_node_slot(&self, worker_id: u32, node_id: u32) -> bool {
        let Some(worker) = self.get(worker_id) else {
            return false;
        };
        worker.hp > 0
            && matches!(worker.kind, EntityKind::Worker | EntityKind::Golem)
            && worker.order().gather_node() == Some(node_id)
            && worker.gather_phase() == Some(GatherPhase::Harvesting)
    }

    /// Clear every node reservation pointing to this gatherer, even if the gatherer's order has
    /// already changed or the gatherer has already been removed.
    pub fn release_miner(&mut self, worker_id: u32) {
        // Order-independent: every matching resource node receives the same idempotent clear.
        for entity in self.map.values_mut() {
            if let Some(node) = entity.resource_node.as_mut() {
                if node.miner == Some(worker_id) {
                    node.miner = None;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordered_ids_follow_membership_across_clones_and_restore() {
        let mut store = EntityStore::new();
        assert!(store.ids().is_empty());
        let a = store.spawn_unit(1, EntityKind::Rifleman, 32., 32.).unwrap();
        let b = store.spawn_unit(1, EntityKind::Rifleman, 64., 32.).unwrap();
        let original = store.ids();
        let copy = store.clone();
        store.remove(a);
        let c = store.spawn_unit(1, EntityKind::Rifleman, 96., 32.).unwrap();
        assert_eq!(original, [a, b]);
        assert_eq!(copy.ids(), original);
        assert_eq!(store.iter().map(|e| e.id).collect::<Vec<_>>(), [b, c]);
        let encoded = serde_json::to_value(&store).unwrap();
        assert!(encoded.get("ordered_ids").is_none());
        let mut restored: EntityStore = serde_json::from_value(encoded).unwrap();
        assert_eq!(restored.ids(), [b, c]);
        restored.remove(b);
        assert_eq!(restored.ids(), [c]);
    }
}
