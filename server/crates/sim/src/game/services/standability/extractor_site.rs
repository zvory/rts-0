use super::{
    building_rect_for_entity, building_rect_for_footprint, BuildSiteStatus, Entity, EntityKind,
    EntityStore, Map, RectBody,
};
use crate::game::services::dist2;

const POINT_IN_RECT_EPS_PX: f32 = 0.001;

pub(super) fn placement_status(
    map: &Map,
    entities: &EntityStore,
    resource: EntityKind,
    building: EntityKind,
    rect: RectBody,
) -> BuildSiteStatus {
    if building == EntityKind::SteelMine {
        let Some(node) = nearest_patch_in_tile(entities, resource, rect) else {
            return BuildSiteStatus::InvalidFootprint;
        };
        // A mine binds at the patch position. The ordinary building check handles footprint
        // occupancy, which is independent of whether an extractor is attached to this patch.
        return if entities.resource_extractor_for_node(node.id).is_some() {
            BuildSiteStatus::BlockedByBuilding
        } else {
            BuildSiteStatus::Clear
        };
    }

    let mut patches = live_patches(entities, resource)
        .filter(|node| node_center_in_rect(node, rect))
        .peekable();
    if patches.peek().is_none() {
        BuildSiteStatus::InvalidFootprint
    } else if patches.all(|node| node_has_extractor(map, entities, node, building)) {
        BuildSiteStatus::BlockedByBuilding
    } else {
        BuildSiteStatus::Clear
    }
}

pub(in crate::game::services) fn steel_mine_position(
    entities: &EntityStore,
    tile_x: u32,
    tile_y: u32,
) -> Option<(f32, f32)> {
    let building = EntityKind::SteelMine;
    let rect = building_rect_for_footprint(building, tile_x, tile_y)?;
    let node = nearest_patch_in_tile(entities, building.extracted_resource_kind()?, rect)?;
    Some((node.pos_x(), node.pos_y()))
}

/// Build orders address tiles. Within one tile, prefer the nearest live patch, then lowest id.
fn nearest_patch_in_tile(
    entities: &EntityStore,
    resource: EntityKind,
    rect: RectBody,
) -> Option<&Entity> {
    let cx = (rect.min_x + rect.max_x) * 0.5;
    let cy = (rect.min_y + rect.max_y) * 0.5;
    live_patches(entities, resource)
        .filter_map(|node| {
            let (x, y) = (node.pos_x(), node.pos_y());
            (x >= rect.min_x && x < rect.max_x && y >= rect.min_y && y < rect.max_y)
                .then(|| (dist2(x, y, cx, cy), node))
        })
        .min_by(|(a_dist, a), (b_dist, b)| a_dist.total_cmp(b_dist).then_with(|| a.id.cmp(&b.id)))
        .map(|(_, node)| node)
}

fn live_patches(entities: &EntityStore, resource: EntityKind) -> impl Iterator<Item = &Entity> {
    entities
        .iter()
        .filter(move |node| node.kind == resource && node.remaining().unwrap_or(0) > 0)
}

pub(super) fn node_center_in_rect(entity: &Entity, rect: RectBody) -> bool {
    point_inside_rect((entity.pos_x(), entity.pos_y()), rect)
}

fn node_has_extractor(
    map: &Map,
    entities: &EntityStore,
    node: &Entity,
    building: EntityKind,
) -> bool {
    entities.iter().any(|entity| {
        entity.kind == building
            && entity.hp > 0
            && building_rect_for_entity(map, entity)
                .is_some_and(|rect| node_center_in_rect(node, rect))
    })
}

fn point_inside_rect(point: (f32, f32), rect: RectBody) -> bool {
    point.0 >= rect.min_x - POINT_IN_RECT_EPS_PX
        && point.0 <= rect.max_x + POINT_IN_RECT_EPS_PX
        && point.1 >= rect.min_y - POINT_IN_RECT_EPS_PX
        && point.1 <= rect.max_y + POINT_IN_RECT_EPS_PX
}
