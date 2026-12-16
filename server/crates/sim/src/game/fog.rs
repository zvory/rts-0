//! Per-player fog of war. See `docs/design/server-sim.md` (`fog.rs`).
//!
//! The server is authoritative about visibility: at 15 Hz we recompute, for every player, a
//! boolean grid of which tiles that player can see in the latest visibility sample. A tile is
//! visible if it falls
//! within the sight area of any of that player's entities (`sight_tiles` plus the capped absolute
//! elevation bonus for ordinary units/sight-granting buildings) and the line from
//! the entity to that tile is not blocked by stone, smoke, or sight-blocking building footprints.
//! Units stamp a circle from their body center; buildings stamp their full footprint plus
//! `sight_tiles` around the footprint edge. Observation Posts instead stamp a center-origin
//! circle and ignore building blockers, retaining terrain, smoke, and elevation rules.
//! Scout Planes add a separate team aerial sight pass
//! that ignores stone and building blockers but still respects active smoke clouds. The snapshot
//! layer uses this to withhold neutral/enemy entities standing on non-visible tiles, making the fog
//! cheat-proof. During the same rebuild, firing-reveal stamps retain bounded entity-level
//! provenance so combat can distinguish ordinary visibility from reveal-only visibility without
//! maintaining a duplicate fog grid.
//!
//! The server also owns cumulative per-player exploration. Keeping that history beside the
//! authoritative current grids makes observer perspective changes and replay seeks independent of
//! which views a particular client happened to render.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use crate::config;
use crate::game::entity::{blocks_line_of_sight, Entity, EntityKind, EntityStore};
use crate::game::map::Map;
use crate::game::services::line_of_sight::LineOfSight;
use crate::game::services::occupancy::building_footprint;
use crate::game::smoke::SmokeCloudStore;
use crate::game::teams::TeamRelations;
use crate::rules::terrain::elevation_sight_bonus_tiles;
use serde::{Deserialize, Serialize};

mod concealment_detection;
mod presentation;
mod reveal_provenance;
mod smoke_melee;
pub(in crate::game) use reveal_provenance::FiringRevealVisibility;

/// Temporary sight left behind by an owned unit/building after it dies.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct LingeringSightSource {
    owner: u32,
    x: f32,
    y: f32,
    sight_tiles: u32,
    expires_at_tick: u32,
}

impl LingeringSightSource {
    pub(crate) fn new(
        owner: u32,
        x: f32,
        y: f32,
        sight_tiles: u32,
        expires_at_tick: u32,
    ) -> Option<Self> {
        if owner == 0 || sight_tiles == 0 || !x.is_finite() || !y.is_finite() {
            return None;
        }
        Some(Self {
            owner,
            x,
            y,
            sight_tiles,
            expires_at_tick,
        })
    }

    pub(crate) fn is_active_at(self, tick: u32) -> bool {
        self.expires_at_tick > tick
    }

    pub(crate) fn owner(self) -> u32 {
        self.owner
    }
}

/// Visible-tile grids, one per player. Recomputed from scratch at 15 Hz and held between samples.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Fog {
    width: u32,
    height: u32,
    /// player id -> row-major visibility grid (`true` = visible in the latest sample).
    grids: HashMap<u32, Vec<bool>>,
    /// player id -> cumulative row-major exploration grid (`true` = ever visible).
    explored_grids: HashMap<u32, Vec<bool>>,
    /// Sampled firing-reveal provenance, rebuilt atomically with `grids`.
    ///
    /// The nested keys are viewer id -> revealed entity id. `reveal_only` means the entity needs
    /// its firing reveal for targeting; `terrain_reveal_only` separately records whether the tile
    /// itself was dark before the stamp. Combat uses this instead of inferring provenance from the
    /// flattened actionable grid.
    firing_reveal_visibility: BTreeMap<u32, BTreeMap<u32, FiringRevealVisibility>>,
    /// Viewer -> concealed entity -> exclusive expiry tick for close-contact detection.
    concealment_detection_until: BTreeMap<u32, BTreeMap<u32, u32>>,
}

impl Fog {
    pub fn new(width: u32, height: u32) -> Self {
        Fog {
            width,
            height,
            grids: HashMap::new(),
            explored_grids: HashMap::new(),
            firing_reveal_visibility: BTreeMap::new(),
            concealment_detection_until: BTreeMap::new(),
        }
    }

    pub(in crate::game) fn from_checkpoint_grids(
        width: u32,
        height: u32,
        grids: BTreeMap<u32, Vec<bool>>,
        mut explored_grids: BTreeMap<u32, Vec<bool>>,
        firing_reveal_visibility: BTreeMap<u32, BTreeMap<u32, FiringRevealVisibility>>,
        concealment_detection_until: BTreeMap<u32, BTreeMap<u32, u32>>,
    ) -> Self {
        // Normalize legacy/malformed state to keep ordinary visible tiles explored. Actionable
        // firing-reveal stamps are intentionally presentation-dark and must stay unexplored when
        // a replay, Lab rewind, or checkpoint restore rebuilds this state.
        for (&player, visible_grid) in &grids {
            let terrain_reveal_only_tiles = firing_reveal_visibility
                .get(&player)
                .into_iter()
                .flat_map(|by_entity| by_entity.values())
                .filter_map(|visibility| {
                    visibility
                        .terrain_reveal_only
                        .then_some(visibility.revealed_tile)
                        .flatten()
                })
                .collect::<BTreeSet<_>>();
            let explored_grid = explored_grids
                .entry(player)
                .or_insert_with(|| vec![false; visible_grid.len()]);
            for (index, (explored, visible)) in
                explored_grid.iter_mut().zip(visible_grid).enumerate()
            {
                *explored =
                    *explored || (*visible && !terrain_reveal_only_tiles.contains(&(index as u32)));
            }
        }
        Fog {
            width,
            height,
            grids: grids.into_iter().collect(),
            explored_grids: explored_grids.into_iter().collect(),
            firing_reveal_visibility,
            concealment_detection_until,
        }
    }

    pub(in crate::game) fn checkpoint_dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    pub(in crate::game) fn checkpoint_grids(&self) -> BTreeMap<u32, Vec<bool>> {
        self.grids
            .iter()
            .map(|(&player, grid)| (player, grid.clone()))
            .collect()
    }

    pub(in crate::game) fn checkpoint_explored_grids(&self) -> BTreeMap<u32, Vec<bool>> {
        self.explored_grids
            .iter()
            .map(|(&player, grid)| (player, grid.clone()))
            .collect()
    }

    pub(in crate::game) fn checkpoint_firing_reveal_visibility(
        &self,
    ) -> BTreeMap<u32, BTreeMap<u32, FiringRevealVisibility>> {
        self.firing_reveal_visibility.clone()
    }

    pub(in crate::game) fn checkpoint_concealment_detection_until(
        &self,
    ) -> BTreeMap<u32, BTreeMap<u32, u32>> {
        self.concealment_detection_until.clone()
    }

    /// Recompute visibility for all `players` from the union of their entities' sight circles.
    /// Players with no entities get an all-dark grid.
    #[allow(dead_code)]
    pub fn recompute(&mut self, players: &[u32], store: &EntityStore, map: &Map) {
        self.recompute_inner(players, store, map, None);
    }

    pub(crate) fn recompute_with_smoke(
        &mut self,
        players: &[u32],
        store: &EntityStore,
        map: &Map,
        smokes: &SmokeCloudStore,
    ) {
        self.recompute_inner(players, store, map, Some(smokes));
    }

    fn recompute_inner(
        &mut self,
        players: &[u32],
        store: &EntityStore,
        map: &Map,
        smokes: Option<&SmokeCloudStore>,
    ) {
        self.firing_reveal_visibility.clear();
        let width = self.width;
        let height = self.height;
        let cells = self.width.saturating_mul(self.height) as usize;
        // Reset / allocate a grid per player.
        for &p in players {
            let g = self.grids.entry(p).or_insert_with(|| vec![false; cells]);
            if g.len() != cells {
                *g = vec![false; cells];
            } else {
                g.iter_mut().for_each(|v| *v = false);
            }
        }

        let building_mask = BuildingLosMask::new(store, map);
        // All sight rays in this pass use the same canonical concealment tiles.
        let concealment_mask = (!map.concealment_tiles.is_empty()).then(|| {
            let mut mask = vec![false; map.width.saturating_mul(map.height) as usize];
            for &(x, y) in &map.concealment_tiles {
                if x < map.width && y < map.height {
                    if let Some(concealed) = mask.get_mut(map.index(x, y)) {
                        *concealed = true;
                    }
                }
            }
            mask
        });
        let los = match smokes {
            Some(smokes) => {
                LineOfSight::with_smoke_and_building_blockers(map, smokes, &building_mask.blockers)
            }
            None => LineOfSight::with_building_blockers(map, &building_mask.blockers),
        }
        .with_concealment_mask(concealment_mask.as_deref());
        let observation_post_los = match smokes {
            Some(smokes) => LineOfSight::with_smoke(map, smokes),
            None => LineOfSight::new(map),
        }
        .with_concealment_mask(concealment_mask.as_deref());
        for e in store.iter() {
            if e.owner == 0 {
                continue; // neutral world entities do not grant player vision
            }
            if !entity_grants_standard_sight(e) {
                continue;
            }
            if smokes
                .map(|smokes| smokes.point_inside(e.pos_x(), e.pos_y()))
                .unwrap_or(false)
            {
                continue;
            }
            // Only stamp sight for players we are tracking this tick.
            let Some(grid) = self.grids.get_mut(&e.owner) else {
                continue;
            };
            let entity_los = if e.kind == EntityKind::ObservationPost || e.has_observation_post() {
                &observation_post_los
            } else {
                &los
            };
            stamp_sight(grid, width, height, e, map, entity_los);
        }
        if let Some(smokes) = smokes {
            smoke_melee::stamp_visibility(&mut self.grids, width, height, store, smokes, map);
        }
        reveal_visible_building_footprints(&mut self.grids, &building_mask);
        self.accumulate_explored_for_players(players);
    }

    /// Add temporary death-vision sight sources to already-recomputed grids.
    #[allow(dead_code)]
    pub(crate) fn stamp_lingering_sources(
        &mut self,
        sources: &[LingeringSightSource],
        map: &Map,
        store: &EntityStore,
    ) {
        self.stamp_lingering_sources_inner(sources, map, store, None);
    }

    pub(in crate::game) fn stamp_lingering_sources_for_teams_with_smoke(
        &mut self,
        sources: &[LingeringSightSource],
        map: &Map,
        store: &EntityStore,
        smokes: &SmokeCloudStore,
        teams: &TeamRelations,
    ) {
        self.stamp_lingering_sources_for_teams_inner(sources, map, store, smokes, teams);
    }

    fn stamp_lingering_sources_inner(
        &mut self,
        sources: &[LingeringSightSource],
        map: &Map,
        store: &EntityStore,
        smokes: Option<&SmokeCloudStore>,
    ) {
        let width = self.width;
        let height = self.height;
        let building_mask = BuildingLosMask::new(store, map);
        let los = match smokes {
            Some(smokes) => {
                LineOfSight::with_smoke_and_building_blockers(map, smokes, &building_mask.blockers)
            }
            None => LineOfSight::with_building_blockers(map, &building_mask.blockers),
        };
        for source in sources {
            if smokes
                .map(|smokes| smokes.point_inside(source.x, source.y))
                .unwrap_or(false)
            {
                continue;
            }
            let Some(grid) = self.grids.get_mut(&source.owner) else {
                continue;
            };
            stamp_sight_at(
                grid,
                width,
                height,
                source.x,
                source.y,
                sight_tiles_at_elevation(map, source.x, source.y, source.sight_tiles),
                &los,
            );
        }
        reveal_visible_building_footprints(&mut self.grids, &building_mask);
    }

    fn stamp_lingering_sources_for_teams_inner(
        &mut self,
        sources: &[LingeringSightSource],
        map: &Map,
        store: &EntityStore,
        smokes: &SmokeCloudStore,
        teams: &TeamRelations,
    ) {
        let width = self.width;
        let height = self.height;
        let building_mask = BuildingLosMask::new(store, map);
        let los =
            LineOfSight::with_smoke_and_building_blockers(map, smokes, &building_mask.blockers);
        for source in sources {
            if smokes.point_inside(source.x, source.y) {
                continue;
            }
            let mut recipients = teams.same_team_player_ids(source.owner);
            if recipients.is_empty() {
                recipients.push(source.owner);
            }
            for recipient in recipients {
                let Some(grid) = self.grids.get_mut(&recipient) else {
                    continue;
                };
                stamp_sight_at(
                    grid,
                    width,
                    height,
                    source.x,
                    source.y,
                    sight_tiles_at_elevation(map, source.x, source.y, source.sight_tiles),
                    &los,
                );
            }
        }
        reveal_visible_building_footprints(&mut self.grids, &building_mask);
    }

    pub(in crate::game) fn stamp_scout_plane_sources_for_teams_with_smoke(
        &mut self,
        map: &Map,
        store: &EntityStore,
        smokes: &SmokeCloudStore,
        teams: &TeamRelations,
    ) {
        let width = self.width;
        let height = self.height;
        let building_mask = BuildingLosMask::new(store, map);
        let los = LineOfSight::with_smoke_only(map, smokes);
        for plane in store.iter() {
            if plane.kind != EntityKind::ScoutPlane
                || plane.owner == 0
                || plane.hp == 0
                || smokes.point_inside(plane.pos_x(), plane.pos_y())
            {
                continue;
            }
            let mut recipients = teams.same_team_player_ids(plane.owner);
            if recipients.is_empty() {
                recipients.push(plane.owner);
            }
            for recipient in recipients {
                let Some(grid) = self.grids.get_mut(&recipient) else {
                    continue;
                };
                stamp_sight_at(
                    grid,
                    width,
                    height,
                    plane.pos_x(),
                    plane.pos_y(),
                    plane.sight_tiles(),
                    &los,
                );
            }
        }
        reveal_visible_building_footprints(&mut self.grids, &building_mask);
    }

    /// Whether `player` can currently see the tile `(tx, ty)`.
    pub fn is_visible(&self, player: u32, tx: u32, ty: u32) -> bool {
        if tx >= self.width || ty >= self.height {
            return false;
        }
        match self.grids.get(&player) {
            Some(g) => g[(ty * self.width + tx) as usize],
            None => false,
        }
    }

    /// Whether a grid has been allocated for `player`.
    pub fn has_grid(&self, player: u32) -> bool {
        self.grids.contains_key(&player)
    }

    pub(crate) fn visible_tiles_for(&self, player: u32) -> Vec<u8> {
        self.grids
            .get(&player)
            .map(|grid| grid.iter().map(|visible| u8::from(*visible)).collect())
            .unwrap_or_default()
    }

    pub(in crate::game) fn visible_grid_for(&self, player: u32) -> Option<(u32, &[bool])> {
        self.grids
            .get(&player)
            .map(|grid| (self.width, grid.as_slice()))
    }

    pub(crate) fn explored_tiles_for(&self, player: u32) -> Vec<u8> {
        self.explored_grids
            .get(&player)
            .map(|grid| grid.iter().map(|explored| u8::from(*explored)).collect())
            .unwrap_or_default()
    }

    /// Seed permanent map knowledge for entity-backed neutral buildings authored into the map.
    /// This changes exploration history only; the buildings do not grant current vision.
    pub(in crate::game) fn explore_building_footprints(
        &mut self,
        players: &[u32],
        building_ids: &[u32],
        store: &EntityStore,
        map: &Map,
    ) {
        for &player in players {
            let Some(explored) = self.explored_grids.get_mut(&player) else {
                continue;
            };
            for &building_id in building_ids {
                let Some(building) = store.get(building_id) else {
                    continue;
                };
                if building.owner != 0 || !building.is_building() || building.hp == 0 {
                    continue;
                }
                for (tx, ty) in building_footprint(map, building) {
                    let Some(index) = ty
                        .checked_mul(self.width)
                        .and_then(|row| row.checked_add(tx))
                        .map(|index| index as usize)
                    else {
                        continue;
                    };
                    if let Some(tile) = explored.get_mut(index) {
                        *tile = true;
                    }
                }
            }
        }
    }

    pub(crate) fn all_visible_tiles(&self) -> Vec<u8> {
        vec![1; self.width.saturating_mul(self.height) as usize]
    }

    /// Whether `player` can currently see the world-pixel point `(x, y)`.
    pub fn is_visible_world(&self, player: u32, x: f32, y: f32) -> bool {
        let ts = config::TILE_SIZE as f32;
        if x < 0.0 || y < 0.0 {
            return false;
        }
        let tx = (x / ts).floor() as i64;
        let ty = (y / ts).floor() as i64;
        if tx < 0 || ty < 0 || tx as u32 >= self.width || ty as u32 >= self.height {
            return false;
        }
        self.is_visible(player, tx as u32, ty as u32)
    }
}

fn entity_grants_standard_sight(entity: &Entity) -> bool {
    // Scout Plane aerial fog has its own smoke-only team sight pass, so it must not also fall
    // through to ordinary ground line-of-sight stamping.
    entity.kind != EntityKind::ScoutPlane
}

fn stamp_point(grid: &mut [bool], width: u32, height: u32, x: f32, y: f32) {
    let Some(tile) = world_tile_index(width, height, x, y) else {
        return;
    };
    if let Some(visible) = grid.get_mut(tile as usize) {
        *visible = true;
    }
}

fn world_tile_index(width: u32, height: u32, x: f32, y: f32) -> Option<u32> {
    let ts = config::TILE_SIZE as f32;
    if !x.is_finite() || !y.is_finite() || x < 0.0 || y < 0.0 {
        return None;
    }
    let tx = (x / ts).floor() as i64;
    let ty = (y / ts).floor() as i64;
    if tx < 0 || ty < 0 || tx as u32 >= width || ty as u32 >= height {
        return None;
    }
    Some(ty as u32 * width + tx as u32)
}

/// Mark every tile within an entity's sight area as visible.
fn stamp_sight(
    grid: &mut [bool],
    width: u32,
    height: u32,
    e: &Entity,
    map: &Map,
    los: &LineOfSight<'_>,
) {
    let sight_tiles = sight_tiles_at_elevation(map, e.pos_x(), e.pos_y(), e.sight_tiles());
    if e.is_building() && e.kind != EntityKind::ObservationPost && !e.has_observation_post() {
        stamp_building_sight(grid, width, height, e, map, sight_tiles, los);
        return;
    }
    stamp_sight_at(grid, width, height, e.pos_x(), e.pos_y(), sight_tiles, los);
}

fn sight_tiles_at_elevation(map: &Map, x: f32, y: f32, base_sight_tiles: u32) -> u32 {
    if base_sight_tiles == 0 {
        return 0;
    }
    let (tx, ty) = map.tile_of(x, y);
    let elevation = map.elevation.get(map.index(tx, ty)).copied().unwrap_or(0);
    base_sight_tiles.saturating_add(elevation_sight_bonus_tiles(elevation))
}

fn stamp_building_sight(
    grid: &mut [bool],
    width: u32,
    height: u32,
    e: &Entity,
    map: &Map,
    sight_tiles: u32,
    los: &LineOfSight<'_>,
) {
    let r = sight_tiles as i32;
    if r <= 0 {
        return;
    }
    let footprint = building_footprint(map, e);
    for (origin_tx, origin_ty) in footprint {
        if origin_tx >= width || origin_ty >= height {
            continue;
        }
        let origin = map.tile_center(origin_tx, origin_ty);
        for dy in -r..=r {
            for dx in -r..=r {
                let tx = origin_tx as i32 + dx;
                let ty = origin_ty as i32 + dy;
                if tx < 0 || ty < 0 || tx as u32 >= width || ty as u32 >= height {
                    continue;
                }
                let index = (ty as u32 * width + tx as u32) as usize;
                // Sight stamping only adds to this union. An earlier footprint/source already
                // proved visible cells, so another ray cannot change their final value.
                if grid.get(index).copied().unwrap_or(false) {
                    continue;
                }
                if !los.tile_visible_from_world(origin, (tx as u32, ty as u32)) {
                    continue;
                }
                if let Some(visible) = grid.get_mut(index) {
                    *visible = true;
                }
            }
        }
    }
}

fn stamp_sight_at(
    grid: &mut [bool],
    width: u32,
    height: u32,
    x: f32,
    y: f32,
    sight_tiles: u32,
    los: &LineOfSight<'_>,
) {
    let r = sight_tiles as i32;
    if r <= 0 {
        return;
    }
    let ts = config::TILE_SIZE as f32;
    let cx = (x / ts).floor() as i32;
    let cy = (y / ts).floor() as i32;
    let r2 = r * r;
    for dy in -r..=r {
        for dx in -r..=r {
            if dx * dx + dy * dy > r2 {
                continue;
            }
            let tx = cx + dx;
            let ty = cy + dy;
            if tx < 0 || ty < 0 || tx as u32 >= width || ty as u32 >= height {
                continue;
            }
            let index = (ty as u32 * width + tx as u32) as usize;
            if grid.get(index).copied().unwrap_or(false) {
                continue;
            }
            if !los.tile_visible_from_world((x, y), (tx as u32, ty as u32)) {
                continue;
            }
            if let Some(visible) = grid.get_mut(index) {
                *visible = true;
            }
        }
    }
}

struct BuildingLosMask {
    blockers: Vec<bool>,
    footprints: Vec<Vec<usize>>,
}

impl BuildingLosMask {
    fn new(store: &EntityStore, map: &Map) -> Self {
        let cells = map.width.saturating_mul(map.height) as usize;
        let mut blockers = vec![false; cells];
        let mut footprints = Vec::new();
        for entity in store.iter() {
            if entity.hp == 0 || !blocks_line_of_sight(entity.kind) {
                continue;
            }
            let footprint = building_footprint(map, entity)
                .into_iter()
                .filter(|(tx, ty)| *tx < map.width && *ty < map.height)
                .map(|(tx, ty)| (ty * map.width + tx) as usize)
                .collect::<Vec<_>>();
            if footprint.is_empty() {
                continue;
            }
            for idx in &footprint {
                blockers[*idx] = true;
            }
            footprints.push(footprint);
        }
        Self {
            blockers,
            footprints,
        }
    }
}

fn reveal_visible_building_footprints(
    grids: &mut HashMap<u32, Vec<bool>>,
    building_mask: &BuildingLosMask,
) {
    if building_mask.footprints.is_empty() {
        return;
    }
    for grid in grids.values_mut() {
        for footprint in &building_mask.footprints {
            if footprint
                .iter()
                .any(|idx| grid.get(*idx).copied().unwrap_or(false))
            {
                for idx in footprint {
                    if let Some(visible) = grid.get_mut(*idx) {
                        *visible = true;
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests;
