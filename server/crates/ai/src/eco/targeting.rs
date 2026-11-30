//! Scout a small frontier, then commit to its observed weakest bases in a fixed order.
use super::construction::dist2;
use crate::sdk::{AiBaseSite, AiBaseSiteId, AiFrame, AiRulebook, EntityKind, WorldQueries};
use rts_rules::math::GameplayMath as _;
use std::collections::{BTreeMap, BTreeSet};
type Point = (f32, f32);
#[derive(Clone, Copy)]
struct Survey {
    value: f64,
    empty: bool,
    tick: u32,
}
#[derive(Default)]
pub(super) struct Targeting {
    current: Vec<AiBaseSite>,
    base_count: usize,
    surveys: BTreeMap<AiBaseSiteId, Survey>,
}
impl Targeting {
    pub(super) fn diagnostics(&self, frame: &AiFrame) -> Vec<String> {
        self.current
            .iter()
            .map(|s| match self.surveys.get(&s.id) {
                Some(v) => format!(
                    "hull_candidate={:?} defense_value={:.0} empty={} survey_age_s={}",
                    s.id,
                    v.value,
                    v.empty,
                    frame.tick().saturating_sub(v.tick) / rts_rules::balance::TICK_HZ
                ),
                None => format!("hull_candidate={:?} defense_value=unknown", s.id),
            })
            .collect()
    }
    pub(super) fn update(
        &mut self,
        frame: &AiFrame,
        cleared: &BTreeSet<AiBaseSiteId>,
        committed: bool,
    ) -> Vec<AiBaseSite> {
        let q = WorldQueries::new(frame);
        let Some(enemy) = frame.players().iter().find(|p| {
            p.is_alive
                && p.id != frame.player_id()
                && (p.team_id == 0 || p.team_id != frame.team_id())
        }) else {
            self.current.clear();
            return Vec::new();
        };
        let owned = super::owned_sites(frame).len().max(1);
        let possible = q
            .ranked_bases(enemy.id)
            .into_iter()
            .take(owned.min(frame.base_sites().len().div_ceil(2)))
            .map(|b| b.site.clone())
            .filter(|site| {
                !cleared.contains(&site.id)
                    && !q.known_base_depots(site.id).iter().any(|d| {
                        frame.players().iter().any(|p| {
                            p.id == d.owner
                                && (p.id == frame.player_id()
                                    || p.team_id != 0 && p.team_id == frame.team_id())
                        })
                    })
            })
            .collect::<Vec<_>>();
        let size = frame.map().tile_size as f32;
        if let Some(book) = AiRulebook::for_frame(frame) {
            for site in &possible {
                // A visible occupied base can be evaluated from scout sight. Confirming an
                // empty site requires a close flyover, so edge vision cannot invent vacancy.
                let scout_distance = frame
                    .owned()
                    .iter()
                    .filter(|e| e.kind == EntityKind::ScoutPlane && e.health.current > 0)
                    .map(|e| dist2(e.position, site.position))
                    .min_by(f32::total_cmp);
                let near_plane = scout_distance.is_some_and(|d| d <= (18. * size).det_powi(2));
                if !near_plane
                    || !q
                        .world_point(site.position.0, site.position.1)
                        .is_some_and(|p| q.ground_position_is_observable(p))
                {
                    continue;
                }
                let nearby = frame
                    .visible_enemies()
                    .iter()
                    .filter(|e| {
                        e.health.current > 0
                            && dist2(e.position, site.position) <= (14. * size).det_powi(2)
                    })
                    .collect::<Vec<_>>();
                let value = nearby
                    .iter()
                    .filter(|e| rts_rules::combat::attack_profile(e.kind).dmg > 0)
                    .map(|e| {
                        book.cost(e.kind)
                            .map_or(0., |c| f64::from(c.steel) + f64::from(c.oil))
                            * f64::from(e.health.current)
                            / f64::from(e.health.maximum.max(1))
                    })
                    .sum();
                let empty = !q
                    .known_base_depots(site.id)
                    .iter()
                    .any(|d| d.owner == enemy.id)
                    && !nearby.iter().any(|e| e.kind.is_building());
                if empty && !scout_distance.is_some_and(|d| d <= (5. * size).det_powi(2)) {
                    continue;
                }
                self.surveys.insert(
                    site.id,
                    Survey {
                        value,
                        empty,
                        tick: frame.tick(),
                    },
                );
            }
        }
        self.current
            .retain(|site| possible.iter().any(|p| p.id == site.id));
        let all_empty = !self.current.is_empty()
            && self
                .current
                .iter()
                .all(|site| self.surveys.get(&site.id).is_some_and(|v| v.empty));
        if !committed && (self.current.is_empty() || self.base_count != owned || all_empty) {
            self.base_count = owned;
            let possible = possible
                .into_iter()
                .filter(|s| {
                    self.surveys.get(&s.id).is_none_or(|v| {
                        !v.empty
                            || frame.tick().saturating_sub(v.tick)
                                > 60 * rts_rules::balance::TICK_HZ
                    })
                })
                .collect::<Vec<_>>();
            let points = possible
                .iter()
                .map(|s| (s.id, s.position))
                .collect::<Vec<_>>();
            let hull = boundary(&points);
            let origin = armor_center(frame);
            self.current = possible
                .into_iter()
                .filter(|s| hull.contains(&s.id))
                .collect();
            self.current.sort_by(|a, b| {
                dist2(a.position, origin)
                    .total_cmp(&dist2(b.position, origin))
                    .then(a.id.cmp(&b.id))
            });
            self.current.truncate(3);
        }
        self.current.clone()
    }
    pub(super) fn ranked(&self) -> Vec<AiBaseSiteId> {
        // Unknown is not zero defense. Wait for all current candidates to be surveyed.
        if self
            .current
            .iter()
            .any(|s| !self.surveys.contains_key(&s.id))
        {
            return Vec::new();
        }
        let mut ranked = self
            .current
            .iter()
            .filter_map(|s| {
                self.surveys
                    .get(&s.id)
                    .filter(|v| !v.empty)
                    .map(|v| (s.id, v.value))
            })
            .collect::<Vec<_>>();
        ranked.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)));
        ranked.into_iter().map(|(id, _)| id).collect()
    }
}
fn armor_center(frame: &AiFrame) -> Point {
    let tanks = frame
        .owned()
        .iter()
        .filter(|e| e.kind == EntityKind::Tank && e.health.current > 0)
        .collect::<Vec<_>>();
    let positions = if tanks.is_empty() {
        frame
            .owned()
            .iter()
            .filter(|e| e.kind == EntityKind::ResourceDepot && e.health.current > 0)
            .map(|e| e.position)
            .collect::<Vec<_>>()
    } else {
        tanks.into_iter().map(|e| e.position).collect()
    };
    let n = positions.len().max(1) as f32;
    positions
        .iter()
        .fold((0., 0.), |a, p| (a.0 + p.0 / n, a.1 + p.1 / n))
}
/// Monotone chains retain collinear boundary bases; duplicate endpoints are removed by id.
fn boundary(points: &[(AiBaseSiteId, Point)]) -> BTreeSet<AiBaseSiteId> {
    let mut p = points.to_vec();
    p.sort_by(|a, b| {
        a.1 .0
            .total_cmp(&b.1 .0)
            .then(a.1 .1.total_cmp(&b.1 .1))
            .then(a.0.cmp(&b.0))
    });
    let cross = |a: Point, b: Point, c: Point| {
        (b.0 - a.0).det_mul_add(c.1 - a.1, -(b.1 - a.1) * (c.0 - a.0))
    };
    let mut result = BTreeSet::new();
    for reverse in [false, true] {
        let ordered = if reverse {
            p.iter().rev().copied().collect::<Vec<_>>()
        } else {
            p.clone()
        };
        let mut chain: Vec<(AiBaseSiteId, Point)> = Vec::new();
        for point in ordered {
            while chain.len() >= 2
                && cross(chain[chain.len() - 2].1, chain[chain.len() - 1].1, point.1) < 0.
            {
                chain.pop();
            }
            chain.push(point);
        }
        result.extend(chain.into_iter().map(|p| p.0));
    }
    result
}
#[cfg(test)]
mod tests;
