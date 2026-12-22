use std::collections::BTreeSet;

use serde::{de::Error as _, Deserialize, Deserializer, Serialize, Serializer};

use super::{decal_for_id, GroundDecal, GroundDecalStore, GroundDecalView, TankTrailView};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum GroundDecalRevisionEntry {
    Created { id: u32, tick: u32 },
    Discovered { player: u32, id: u32, tick: u32 },
    TrailCreated { id: u32, tick: u32 },
    TrailDiscovered { player: u32, id: u32, tick: u32 },
}

impl Serialize for GroundDecalRevisionEntry {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        match self {
            Self::Created { id, tick } => (0u32, *id, *tick).serialize(serializer),
            Self::Discovered { player, id, tick } => {
                (1u32, *player, *id, *tick).serialize(serializer)
            }
            Self::TrailCreated { id, tick } => (2u32, *id, *tick).serialize(serializer),
            Self::TrailDiscovered { player, id, tick } => {
                (3u32, *player, *id, *tick).serialize(serializer)
            }
        }
    }
}

impl<'de> Deserialize<'de> for GroundDecalRevisionEntry {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let row = Vec::<u32>::deserialize(deserializer)?;
        match row.as_slice() {
            [0, id, tick] => Ok(Self::Created {
                id: *id,
                tick: *tick,
            }),
            [1, player, id, tick] => Ok(Self::Discovered {
                player: *player,
                id: *id,
                tick: *tick,
            }),
            [2, id, tick] => Ok(Self::TrailCreated {
                id: *id,
                tick: *tick,
            }),
            [3, player, id, tick] => Ok(Self::TrailDiscovered {
                player: *player,
                id: *id,
                tick: *tick,
            }),
            _ => Err(D::Error::custom("invalid ground decal revision row")),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(transparent)]
pub(super) struct GroundDecalRevisionLog(Vec<GroundDecalRevisionEntry>);

impl GroundDecalRevisionLog {
    pub(super) fn record(
        &mut self,
        current_revision: u32,
        entry: GroundDecalRevisionEntry,
    ) -> Option<u32> {
        if usize::try_from(current_revision).ok() != Some(self.0.len()) {
            return None;
        }
        let next = current_revision.checked_add(1)?;
        self.0.push(entry);
        Some(next)
    }

    pub(super) fn valid(&self, store: &GroundDecalStore, used_revision_count: usize) -> bool {
        if usize::try_from(store.revision).ok() != Some(used_revision_count)
            || self.0.len() != used_revision_count
            || self.0.iter().any(|entry| entry.tick() > store.current_tick)
            || self
                .0
                .windows(2)
                .any(|pair| pair[0].tick() > pair[1].tick())
        {
            return false;
        }
        self.0.iter().enumerate().all(|(index, entry)| {
            let Some(entry_revision) = u32::try_from(index)
                .ok()
                .and_then(|index| index.checked_add(1))
            else {
                return false;
            };
            match entry {
                GroundDecalRevisionEntry::Created { id, .. } => decal_for_id(&store.decals, *id)
                    .is_some_and(|decal| decal.created_revision == entry_revision),
                GroundDecalRevisionEntry::Discovered { player, id, .. } => store
                    .discovered_by_player
                    .get(player)
                    .and_then(|known| known.get(id))
                    .is_some_and(|known_revision| *known_revision == entry_revision),
                GroundDecalRevisionEntry::TrailCreated { id, .. } => store
                    .tank_trails
                    .created_revision(*id)
                    .is_some_and(|revision| revision == entry_revision),
                GroundDecalRevisionEntry::TrailDiscovered { player, id, .. } => store
                    .discovered_trails_by_player
                    .get(player)
                    .and_then(|known| known.get(id))
                    .is_some_and(|known_revision| *known_revision == entry_revision),
            }
        })
    }
}

impl GroundDecalRevisionEntry {
    fn tick(&self) -> u32 {
        match self {
            Self::Created { tick, .. }
            | Self::Discovered { tick, .. }
            | Self::TrailCreated { tick, .. }
            | Self::TrailDiscovered { tick, .. } => *tick,
        }
    }
}

impl GroundDecalStore {
    pub(crate) fn revision_for_players(&self, players: &[u32]) -> u32 {
        let player_set = players.iter().copied().collect::<BTreeSet<_>>();
        let decal_revision = players
            .iter()
            .filter_map(|player| self.discovered_by_player.get(player))
            .flat_map(|known| known.values().copied())
            .max()
            .unwrap_or(0);
        let trail_revision = players
            .iter()
            .filter_map(|player| self.discovered_trails_by_player.get(player))
            .flat_map(|known| known.values().copied())
            .max()
            .unwrap_or(0);
        let owned_trail_revision = self
            .tank_trails
            .owned_created_revisions(&player_set)
            .max()
            .unwrap_or(0);
        decal_revision.max(trail_revision).max(owned_trail_revision)
    }

    pub(crate) fn views_for_players_after(
        &self,
        players: &[u32],
        after_revision: u32,
    ) -> (u32, Vec<GroundDecalView>, Vec<TankTrailView>) {
        let revision = self.revision_for_players(players);
        let decals = self
            .decals
            .iter()
            .filter(|decal| {
                players.iter().any(|player| {
                    self.discovered_by_player
                        .get(player)
                        .and_then(|known| known.get(&decal.id))
                        .is_some_and(|revision| *revision > after_revision)
                })
            })
            .map(GroundDecal::to_view)
            .collect();
        let player_set = players.iter().copied().collect::<BTreeSet<_>>();
        let trail_ids = players
            .iter()
            .filter_map(|player| self.discovered_trails_by_player.get(player))
            .flat_map(|known| known.iter())
            .filter_map(|(id, revision)| (*revision > after_revision).then_some(*id))
            .chain(
                self.tank_trails
                    .owned_views_after(&player_set, after_revision)
                    .into_iter()
                    .map(|trail| trail.id),
            )
            .collect::<BTreeSet<_>>();
        let trails = trail_ids
            .into_iter()
            .filter_map(|id| self.tank_trails.view(id))
            .collect();
        (revision, decals, trails)
    }

    pub(crate) fn recent_views_for_players(
        &self,
        players: &[u32],
        max_revisions: usize,
    ) -> (u32, u32, Vec<GroundDecalView>, Vec<TankTrailView>) {
        self.recent_views(Some(players), max_revisions)
    }

    pub(crate) fn full_world_views_after(
        &self,
        after_revision: u32,
    ) -> (u32, Vec<GroundDecalView>, Vec<TankTrailView>) {
        (
            self.revision,
            self.decals
                .iter()
                .filter(|decal| decal.created_revision > after_revision)
                .map(GroundDecal::to_view)
                .collect(),
            self.tank_trails.full_world_views_after(after_revision),
        )
    }

    pub(crate) fn recent_full_world_views(
        &self,
        max_revisions: usize,
    ) -> (u32, u32, Vec<GroundDecalView>, Vec<TankTrailView>) {
        self.recent_views(None, max_revisions)
    }

    /// The log is ordered by tick and revision. Read back to the previous entitled
    /// revision, skipping hidden gaps. A union view can receive several discoveries
    /// of one mark, so apply the revision cap before deduplicating and sorting IDs.
    fn recent_views(
        &self,
        players: Option<&[u32]>,
        max_revisions: usize,
    ) -> (u32, u32, Vec<GroundDecalView>, Vec<TankTrailView>) {
        use GroundDecalRevisionEntry::*;
        let mut revision = if players.is_none() { self.revision } else { 0 };
        let mut after = 0;
        let mut retained = 0;
        let mut decals = BTreeSet::new();
        let mut trails = BTreeSet::new();
        for (index, entry) in self.revision_log.0.iter().enumerate().rev() {
            let entitled = match (players, entry) {
                (None, Created { .. } | TrailCreated { .. }) => true,
                (Some(ids), Discovered { player, .. } | TrailDiscovered { player, .. }) => {
                    ids.contains(player)
                }
                (Some(ids), TrailCreated { id, .. }) => self
                    .tank_trails
                    .owner(*id)
                    .is_some_and(|owner| ids.contains(&owner)),
                _ => false,
            };
            if !entitled {
                continue;
            }
            // The append path and checkpoint validation bound the log to u32::MAX.
            let cursor = (index + 1) as u32;
            revision = revision.max(cursor);
            if entry.tick() != self.current_tick || retained == max_revisions {
                after = if retained == 0 { revision } else { cursor };
                break;
            }
            retained += 1;
            match *entry {
                Created { id, .. } | Discovered { id, .. } => {
                    decals.insert(id);
                }
                TrailCreated { id, .. } | TrailDiscovered { id, .. } => {
                    trails.insert(id);
                }
            }
        }
        (
            revision,
            after,
            decals
                .into_iter()
                .filter_map(|id| decal_for_id(&self.decals, id).map(GroundDecal::to_view))
                .collect(),
            trails
                .into_iter()
                .filter_map(|id| self.tank_trails.view(id))
                .collect(),
        )
    }

    pub(super) fn record_revision(&mut self, entry: GroundDecalRevisionEntry) -> Option<u32> {
        let next = self.revision_log.record(self.revision, entry)?;
        self.revision = next;
        Some(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checkpoint_revision_rows_use_compact_numeric_tuples() {
        let entry = GroundDecalRevisionEntry::TrailDiscovered {
            player: 2,
            id: 17,
            tick: 900,
        };
        let json = serde_json::to_string(&entry).unwrap();
        assert_eq!(json, "[3,2,17,900]");
        assert_eq!(
            serde_json::from_str::<GroundDecalRevisionEntry>(&json).unwrap(),
            entry
        );
    }
}
