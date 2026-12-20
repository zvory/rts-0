use super::{building_rect_for_entity, Entity, EntityKind, EntityStore, Map, RectBody};

const POINT_IN_RECT_EPS_PX: f32 = 0.001;

pub(super) fn live_nodes_in_rect<'a>(
    entities: impl Iterator<Item = &'a Entity>,
    resource: EntityKind,
    rect: RectBody,
    centered: bool,
) -> Vec<u32> {
    entities
        .into_iter()
        .filter_map(|entity| {
            (entity.kind == resource
                && entity.remaining().unwrap_or(0) > 0
                && if centered {
                    (entity.pos_x() - (rect.min_x + rect.max_x) * 0.5).abs() <= POINT_IN_RECT_EPS_PX
                        && (entity.pos_y() - (rect.min_y + rect.max_y) * 0.5).abs()
                            <= POINT_IN_RECT_EPS_PX
                } else {
                    node_center_in_rect(entity, rect)
                })
            .then_some(entity.id)
        })
        .collect()
}

pub(super) fn node_center_in_rect(entity: &Entity, rect: RectBody) -> bool {
    point_inside_rect((entity.pos_x(), entity.pos_y()), rect)
}

pub(super) fn node_has_extractor(
    map: &Map,
    entities: &EntityStore,
    node_id: u32,
    building: EntityKind,
) -> bool {
    let Some(node) = entities.get(node_id) else {
        return false;
    };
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
