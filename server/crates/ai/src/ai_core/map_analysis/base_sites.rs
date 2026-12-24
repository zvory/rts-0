use super::{tile_center_world, AiMapAnalysis};

impl AiMapAnalysis {
    pub(super) fn sdk_base_sites(&self) -> Vec<crate::sdk::AiBaseSite> {
        use crate::sdk::{AiBaseSite, AiBaseSiteId};
        let mut sites = Vec::new();
        let mut home_clusters = std::collections::BTreeSet::new();
        for start in &self.starts {
            let cluster = self
                .resource_clusters
                .iter()
                .find(|cluster| Some(cluster.id) == start.nearest_resource_cluster_id);
            if let Some(cluster) = cluster {
                home_clusters.insert(cluster.id);
            }
            sites.push(AiBaseSite {
                id: AiBaseSiteId::Start(start.player_id),
                position: tile_center_world(start.start_tile, self.tile_size),
                resource_ids: cluster.map(|c| c.resource_ids.clone()).unwrap_or_default(),
                ground_distances_from_starts: self.sdk_base_distances(start.start_tile),
            });
        }
        for cluster in &self.resource_clusters {
            if !home_clusters.contains(&cluster.id) {
                sites.push(AiBaseSite {
                    id: AiBaseSiteId::ResourceCluster(cluster.id),
                    position: tile_center_world(cluster.center_tile, self.tile_size),
                    resource_ids: cluster.resource_ids.clone(),
                    ground_distances_from_starts: self.sdk_base_distances(cluster.center_tile),
                });
            }
        }
        sites.sort_by_key(|site| site.id);
        sites
    }

    fn sdk_base_distances(&self, tile: super::AiTile) -> std::collections::BTreeMap<u32, f32> {
        self.starts
            .iter()
            .filter_map(|start| {
                // The original main is rank 1 even on a degenerate map with no passable terrain.
                let distance = if start.start_tile == tile {
                    Some(0.0)
                } else {
                    self.ground_distance_from_start(start.player_id, (tile.x, tile.y))
                }?;
                Some((start.player_id, distance * self.tile_size as f32))
            })
            .collect()
    }
}

/// Setup spawns each site's Steel fields followed by its Oil. Use that public ID order
/// only when the geometry agrees: two complete symmetric Steel fields average to the
/// authored tile center. A radius search alone can mix the facing fields of nearby bases.
pub(super) fn spawned_clusters(
    map: &super::MapInfo,
    resources: &[super::ResourcePoint],
    components: &[Option<u32>],
    radius2: f32,
) -> Option<Vec<super::ClusterCandidate>> {
    use super::{
        component_id_for_tile, distance2_to_tile_center, AiTile, ClusterCandidate,
        ResourcePointKind::{Oil, Steel},
    };
    let mut offset = 0;
    let mut groups = Vec::new();
    let ts = map.tile_size as f32;
    for group in resources.chunk_by(|a, b| !(a.kind == Oil && b.kind == Steel)) {
        let count = group.iter().take_while(|r| r.kind == Steel).count();
        if count == 0 || count == group.len() || count % 2 != 0 {
            return None;
        }
        let (sx, sy) = group[..count]
            .iter()
            .fold((0., 0.), |(x, y), r| (x + r.x, y + r.y));
        let x = sx / count as f32 / ts;
        let y = sy / count as f32 / ts;
        let center = AiTile::new(x.floor() as u32, y.floor() as u32);
        let component = component_id_for_tile(map.width, map.height, components, center)?;
        if (x.fract() - 0.5).abs() > 0.01
            || (y.fract() - 0.5).abs() > 0.01
            || !group.iter().all(|r| {
                super::same_component_or_unknown(Some(component), r.component_id)
                    && distance2_to_tile_center(map, center, r) <= radius2
            })
        {
            return None;
        }
        groups.push(ClusterCandidate {
            center,
            clearance_tiles: 0,
            resource_indices: (offset..offset + group.len()).collect(),
        });
        offset += group.len();
    }
    Some(groups)
}
