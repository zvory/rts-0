//! AI Tank waypoint policy; native movement and physical collision radii remain unchanged.
/// Tank transit waypoint centers stay at least three world tiles from static obstacle edges.
/// Path planners add the native waypoint arrival tolerance so turning early does not cut this gap.
pub const TANK_TRANSIT_CLEARANCE_TILES: u32 = 3;
/// A source/actual destination inside the clearance apron may attach through at most this
/// much body-clear path. This permits production egress and exact target approach, never
/// a body-width fallback for the intervening transit route.
pub const TANK_ENDPOINT_APRON_TILES: u32 = 12;

/// Profile identity input for consumers whose authored decisions use these rules.
pub const NAVIGATION_POLICY_SOURCE: &str = include_str!("navigation.rs");

/// Include arrival slack in waypoint placement; physical Tank collision size is unchanged.
pub fn tank_transit_waypoint_radius_px(tile_size: f32) -> f32 {
    TANK_TRANSIT_CLEARANCE_TILES as f32 * tile_size
        + crate::balance::VEHICLE_WAYPOINT_ACCEPTANCE_RADIUS_PX
}
/// Tile-center consumers can round the protected AI waypoint radius outward.
pub fn tank_transit_grid_radius_tiles(tile_size: f32) -> u32 {
    (tank_transit_waypoint_radius_px(tile_size) / tile_size).ceil() as u32
}
/// Numeric dependencies join the source input when constructing an AI profile identity.
pub const NAVIGATION_POLICY_VALUES: (u32, u32, u32) = (
    TANK_TRANSIT_CLEARANCE_TILES,
    crate::balance::VEHICLE_WAYPOINT_ACCEPTANCE_RADIUS_PX.to_bits(),
    TANK_ENDPOINT_APRON_TILES,
);

/// Production egress stays inside a connected industrial campus and is still bounded.
pub const TANK_PRODUCTION_EGRESS_TILES: u32 = 32;
pub const TANK_PRODUCTION_CAMPUS_PADDING_TILES: u32 = 5;

pub type NavigationRect = (f32, f32, f32, f32);
/// Expanded known building clusters containing a Vehicle Works. The geometric envelope
/// confines the longer endpoint exception to industrial yards, never arbitrary terrain.
pub fn production_campus_rects(
    buildings: &[(bool, NavigationRect)],
    tile_size: f32,
) -> Vec<NavigationRect> {
    let padding = TANK_PRODUCTION_CAMPUS_PADDING_TILES as f32 * tile_size;
    let rects: Vec<_> = buildings
        .iter()
        .map(|(_, r)| (r.0 - padding, r.1 - padding, r.2 + padding, r.3 + padding))
        .collect();
    let mut included: Vec<_> = buildings.iter().map(|(producer, _)| *producer).collect();
    let mut queue: std::collections::VecDeque<_> = included
        .iter()
        .enumerate()
        .filter_map(|(i, &v)| v.then_some(i))
        .collect();
    while let Some(i) = queue.pop_front() {
        let a = rects[i];
        for (j, &b) in rects.iter().enumerate() {
            if !included[j] && a.0 <= b.2 && a.2 >= b.0 && a.1 <= b.3 && a.3 >= b.1 {
                included[j] = true;
                queue.push_back(j);
            }
        }
    }
    rects
        .into_iter()
        .zip(included)
        .filter_map(|(r, yes)| yes.then_some(r))
        .collect()
}
pub fn point_in_production_campus(point: (f32, f32), rects: &[NavigationRect]) -> bool {
    rects
        .iter()
        .any(|r| point.0 >= r.0 && point.0 <= r.2 && point.1 >= r.1 && point.1 <= r.3)
}
