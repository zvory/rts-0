use std::collections::BTreeSet;

use super::Fog;

impl Fog {
    /// Build a temporary fog view where `viewer` can see every tile visible to any of `players`.
    pub fn union_for(&self, viewer: u32, players: &[u32]) -> Self {
        let cells = self.width.saturating_mul(self.height) as usize;
        let mut union = vec![false; cells];
        let mut explored_union = vec![false; cells];
        for player in players {
            if let Some(grid) = self.grids.get(player) {
                for (dst, src) in union.iter_mut().zip(grid.iter()) {
                    *dst |= *src;
                }
            }
            if let Some(grid) = self.explored_grids.get(player) {
                for (dst, src) in explored_union.iter_mut().zip(grid.iter()) {
                    *dst |= *src;
                }
            }
        }

        let mut fog = Fog::new(self.width, self.height);
        fog.grids.insert(viewer, union);
        fog.explored_grids.insert(viewer, explored_union);
        fog
    }

    /// The snapshot already contains the actionable union. Only firing reveals can
    /// differ, and another viewer's ordinary sight still wins over a firing reveal.
    pub(in crate::game) fn mask_firing_reveals(&self, players: &[u32], visible: &mut [u8]) {
        if self.firing_reveal_visibility.is_empty() {
            return;
        }
        let sources = players
            .iter()
            .filter_map(|&id| {
                let grid = self.grids.get(&id)?;
                let excluded = self
                    .firing_reveal_visibility
                    .get(&id)
                    .map(terrain_reveal_only_tiles)
                    .unwrap_or_default();
                Some((grid, excluded))
            })
            .collect::<Vec<_>>();
        for (_, excluded) in &sources {
            for &tile in excluded {
                if let Some(value) = visible.get_mut(tile as usize) {
                    *value = u8::from(sources.iter().any(|(grid, hidden)| {
                        grid.get(tile as usize) == Some(&true) && !hidden.contains(&tile)
                    }));
                }
            }
        }
    }

    /// Accumulate the current fog unions into each viewer's durable exploration history.
    pub(in crate::game) fn accumulate_explored_for_viewers(
        &mut self,
        viewer_sources: &[(u32, Vec<u32>)],
    ) {
        let cells = self.width.saturating_mul(self.height) as usize;
        for (viewer, sources) in viewer_sources {
            let explored = self
                .explored_grids
                .entry(*viewer)
                .or_insert_with(|| vec![false; cells]);
            if explored.len() != cells {
                *explored = vec![false; cells];
            }
            for source in sources {
                let Some(grid) = self.grids.get(source) else {
                    continue;
                };
                // Merge contiguous spans between the sparse reveal-only tiles. Never
                // clear an already explored tile or erase another ally's contribution.
                let end = grid.len().min(explored.len());
                let mut start = 0;
                for stop in self
                    .firing_reveal_visibility
                    .get(source)
                    .map(terrain_reveal_only_tiles)
                    .unwrap_or_default()
                    .into_iter()
                    .map(|tile| tile as usize)
                    .take_while(|&tile| tile < end)
                    .chain(std::iter::once(end))
                {
                    for (dst, src) in explored[start..stop].iter_mut().zip(&grid[start..stop]) {
                        *dst |= *src;
                    }
                    start = stop + 1;
                }
            }
        }
    }

    pub(super) fn accumulate_explored_for_players(&mut self, players: &[u32]) {
        let viewer_sources = players
            .iter()
            .map(|player| (*player, vec![*player]))
            .collect::<Vec<_>>();
        self.accumulate_explored_for_viewers(&viewer_sources);
    }
}
fn terrain_reveal_only_tiles(
    by_entity: &std::collections::BTreeMap<u32, super::FiringRevealVisibility>,
) -> BTreeSet<u32> {
    by_entity
        .values()
        .filter_map(|visibility| {
            visibility
                .terrain_reveal_only
                .then_some(visibility.revealed_tile)
                .flatten()
        })
        .collect()
}
