//! Persistent 150%-value response: Pressure's home half, or opt-in protected defensive roles.
use super::{distance, Point};
use crate::sdk::{
    AiActions, AiCompletion, AiEntity, AiEntityState, AiFrame, AiRulebook, EntityKind, UnitGroup,
};
use std::collections::{BTreeMap, BTreeSet};

mod armored;
mod cohesion;
mod defended;
#[cfg(test)]
pub(in crate::shared_tactics) use cohesion::tests::fixture as test_fixture;
pub(crate) use defended::DefendedArea;

const MEMORY_TICKS: u32 = 30 * 30;

#[derive(Default, Debug)]
pub(crate) struct IncidentResponse {
    pub(crate) recorded_rules: Vec<&'static str>,
    pub(crate) recorded_phase: &'static str,
    include_machine_gunners: bool,
    cohesive: bool,
    /// Eco opt-in: ready Tanks still approaching an armored incident form a rally line.
    rally_tanks: bool,
    rally: super::rally_line::RallyLine,
    armored: armored::ArmoredFormation,
    armored_response: bool,
    prepared_defended_tick: Option<u32>,
    fighting: BTreeMap<u32, bool>,
    release_cleared_contacts: bool,
    defended: defended::DefendedResponse,
    contacts: BTreeMap<u32, Contact>,
    responders: BTreeSet<u32>,
    orders: crate::order_memory::OrderMemory<Point>,
}
#[derive(Debug, Clone)]
struct Contact {
    position: Point,
    value: u32,
    kind: EntityKind,
    seen: u32,
}
#[derive(Default)]
pub(crate) struct ResponsePlan {
    pub(crate) active: BTreeSet<u32>,
    pub(crate) released: BTreeSet<u32>,
}
fn mobile(kind: EntityKind) -> bool {
    matches!(
        kind,
        EntityKind::Rifleman | EntityKind::Panzerfaust | EntityKind::Tank
    )
}
fn value(book: AiRulebook, entity: &AiEntity) -> u32 {
    book.cost(entity.kind)
        .map_or(0, |cost| cost.steel.saturating_add(cost.oil))
}
/// Last observed HP discounts every troop identically, rounded up per troop to whole resources.
fn observed_value(book: AiRulebook, unit: &AiEntity) -> u32 {
    let maximum = u64::from(unit.health.maximum);
    if maximum == 0 {
        return 0;
    }
    let current = u64::from(unit.health.current.min(unit.health.maximum));
    (u64::from(value(book, unit)) * current).div_ceil(maximum) as u32
}
fn combat_troop(kind: EntityKind) -> bool {
    kind.is_unit()
        && kind != EntityKind::Worker
        && rts_rules::combat::attack_profile(kind).range_tiles > 0.
}
// The perpendicular bisector of the public starting-base axis splits the map in half.
fn on_home_half(position: Point, home: Point, enemy: Point) -> bool {
    let mid = ((home.0 + enemy.0) * 0.5, (home.1 + enemy.1) * 0.5);
    (position.0 - mid.0) * (enemy.0 - home.0) + (position.1 - mid.1) * (enemy.1 - home.1) <= 0.0
}

impl IncidentResponse {
    /// Detected attack value versus the entire current army, not just recruited/local units.
    pub(crate) fn expansion_values(&self, frame: &AiFrame) -> (u64, u64) {
        let Some(book) = AiRulebook::for_frame(frame) else {
            return (0, 0);
        };
        let attack = self
            .contacts
            .values()
            .filter(|c| combat_troop(c.kind))
            .map(|c| u64::from(c.value))
            .sum();
        let army = frame
            .owned()
            .iter()
            .filter(|e| {
                e.health.current > 0
                    && e.completion == AiCompletion::Complete
                    && combat_troop(e.kind)
            })
            .map(|e| u64::from(observed_value(book, e)))
            .sum();
        (attack, army)
    }

    pub(crate) fn recorded_state(&self, tick: u32, player_id: u32) -> crate::RecordedRuleState {
        crate::RecordedRuleState {
            tick,
            player_id,
            active_nodes: if self.active() {
                self.recorded_rules
                    .iter()
                    .map(|id| (*id).to_string())
                    .collect()
            } else {
                vec!["posts".into()]
            },
            phase: if self.active() {
                self.recorded_phase
            } else {
                "Posts"
            }
            .into(),
            expansion_paused: false,
            tanks: self.armored.tanks,
            held_infantry: self.armored.held.len(),
            staged_infantry: self.armored.infantry.len(),
            strength_ready: self.armored.ready,
        }
    }

    pub(crate) fn diagnostic(&self) -> Option<String> {
        if !self.cohesive || !self.contacts.values().any(|c| c.kind == EntityKind::Tank) {
            return None;
        }
        Some(format!(
            "defense_army phase={:?} ready={} friendly_value={:.0} enemy_value={:.0} tanks={} held_infantry={} staged_infantry={}",
            self.rally.phase(), self.armored.ready, self.armored.friendly_value,
            self.armored.enemy_value, self.armored.tanks,
            self.armored.held.len(), self.armored.infantry.len(),
        ))
    }

    pub(crate) fn recon_target(&self, frame: &AiFrame) -> Option<Point> {
        self.contacts
            .iter()
            .max_by_key(|(id, c)| {
                let strength: u64 = self
                    .contacts
                    .values()
                    .filter(|other| {
                        distance(c.position, other.position) <= 15. * frame.map().tile_size as f32
                    })
                    .map(|other| u64::from(other.value))
                    .sum();
                (strength, std::cmp::Reverse(**id))
            })
            .map(|(_, c)| c.position)
    }
    /// Read-only tactical ownership for support vehicles; staging/withdrawal is not an attack.
    pub(crate) fn attack_group(
        &self,
        frame: &AiFrame,
    ) -> Option<crate::shared_tactics::attack_group::AttackGroupView> {
        if !self.active() {
            return None;
        }
        self.armored
            .group
            .view(frame, |id| self.responders.contains(&id))
    }
    pub(crate) fn attacking_ids(&self) -> BTreeSet<u32> {
        self.fighting
            .iter()
            .filter(|(id, fighting)| **fighting && self.responders.contains(id))
            .map(|(id, _)| *id)
            .collect()
    }

    pub(crate) fn active(&self) -> bool {
        !self.contacts.is_empty()
    }

    pub(crate) fn with_cohesive_reserve() -> Self {
        Self {
            cohesive: true,
            rally_tanks: true,
            ..Self::with_machine_gunners()
        }
    }
    /// Eco borrows the same persistent response policy with its defensive MGs eligible.
    /// Default remains Pressure's original Rifleman/Panzerfaust/Tank roster.
    pub(crate) fn with_machine_gunners() -> Self {
        Self {
            include_machine_gunners: true,
            release_cleared_contacts: true,
            ..Self::default()
        }
    }
    pub(crate) fn step(
        &mut self,
        frame: &AiFrame,
        eligible: &BTreeSet<u32>,
        actions: &mut AiActions,
    ) -> ResponsePlan {
        self.step_inner(frame, eligible, None, actions)
    }
    /// Opt into defended-sector relevance without changing Pressure's default half-map policy.
    pub(crate) fn step_defended(
        &mut self,
        frame: &AiFrame,
        eligible: &BTreeSet<u32>,
        areas: &[DefendedArea],
        actions: &mut AiActions,
    ) -> ResponsePlan {
        self.step_inner(frame, eligible, Some(areas), actions)
    }
    /// Reserve the same responder cohort before expansion/support selects dependencies.
    pub(crate) fn reserve_defended(
        &mut self,
        frame: &AiFrame,
        eligible: &BTreeSet<u32>,
    ) -> BTreeSet<u32> {
        if self.contacts.is_empty() {
            return BTreeSet::new();
        }
        let Some(book) = AiRulebook::for_frame(frame) else {
            return BTreeSet::new();
        };
        let required = self
            .contacts
            .values()
            .map(|c| u64::from(c.value))
            .sum::<u64>()
            .saturating_mul(3)
            .div_ceil(2);
        self.recruit_cohesive(frame, eligible, book, required);
        self.responders.clone()
    }

    /// Refresh the same observations used by troop control before spending support abilities.
    pub(crate) fn prepare_defended(
        &mut self,
        frame: &AiFrame,
        areas: &[DefendedArea],
    ) -> Option<Point> {
        let book = AiRulebook::for_frame(frame)?;
        self.observe_contacts(frame, Some(areas), book);
        self.prepared_defended_tick = Some(frame.tick());
        self.recon_target(frame)
    }
    fn observe_contacts(
        &mut self,
        frame: &AiFrame,
        areas: Option<&[DefendedArea]>,
        book: AiRulebook,
    ) {
        let size = frame.map().tile_size as f32;
        let base_position = |player: &crate::sdk::AiPlayer| {
            (
                (player.start_tile.0 as f32 + 0.5) * size,
                (player.start_tile.1 as f32 + 0.5) * size,
            )
        };
        let home = frame
            .players()
            .iter()
            .find(|player| player.id == frame.player_id())
            .map(base_position);
        let enemy = frame
            .players()
            .iter()
            .find(|player| player.team_id != frame.team_id() && player.is_alive)
            .map(base_position);
        self.contacts
            .retain(|_, contact| frame.tick().saturating_sub(contact.seen) < MEMORY_TICKS);
        let committed_contacts = self.rally.launched().then(|| self.contacts.clone());
        let previous_contacts = self.contacts.keys().copied().collect::<BTreeSet<_>>();
        let mut changed_incident = false;
        if let Some(areas) = areas {
            self.contacts = self.defended.update(frame, book, areas);
            changed_incident = self.defended.changed_incident;
        } else {
            // Only sightings on our half start or refresh a response. Crossing the midpoint cannot
            // drag the response into the enemy base: retain the last in-bounds position for 30 s.
            // Read only this player's fog-filtered frame; unknown enemy positions stay unknown.
            if let (Some(home), Some(enemy_base)) = (home, enemy) {
                for enemy in frame.visible_enemies().iter().filter(|enemy| {
                    enemy.kind.is_unit()
                        && enemy.health.current > 0
                        && on_home_half(enemy.position, home, enemy_base)
                }) {
                    self.contacts.insert(
                        enemy.id,
                        Contact {
                            position: enemy.position,
                            value: value(book, enemy),
                            kind: enemy.kind,
                            seen: frame.tick(),
                        },
                    );
                }
            }
            if self.release_cleared_contacts {
                let q = crate::sdk::WorldQueries::new(frame);
                self.contacts.retain(|id, contact| {
                    if let Some(current) = frame
                        .visible_enemies()
                        .iter()
                        .find(|e| e.id == *id && e.health.current > 0)
                    {
                        return home.zip(enemy).is_none_or(|(home, enemy)| {
                            on_home_half(current.position, home, enemy)
                        });
                    }
                    !q.world_point(contact.position.0, contact.position.1)
                        .is_some_and(|point| q.ground_position_is_observable(point))
                });
            }
        }
        // Launch commits to the already admitted battle. A visible surviving target cannot
        // end that commitment by crossing a guard's relevance/leash boundary. This does not
        // acquire new targets, query hidden positions, or extend ordinary fog memory.
        if let Some(committed) = committed_contacts {
            let q = crate::sdk::WorldQueries::new(frame);
            for (id, contact) in committed {
                if let Some(enemy) = frame.visible_enemies().iter().find(|e| e.id == id) {
                    if enemy.health.current > 0 {
                        self.contacts.insert(
                            id,
                            Contact {
                                position: enemy.position,
                                value: observed_value(book, enemy),
                                kind: enemy.kind,
                                seen: frame.tick(),
                            },
                        );
                    } else {
                        self.contacts.remove(&id);
                    }
                } else if !q
                    .world_point(contact.position.0, contact.position.1)
                    .is_some_and(|point| q.ground_position_is_observable(point))
                {
                    self.contacts.entry(id).or_insert(contact);
                }
            }
        }
        if areas.is_some()
            && (changed_incident
                || previous_contacts
                    .iter()
                    .any(|id| !self.contacts.contains_key(id)))
        {
            self.orders.clear();
            if self.cohesive && changed_incident && !self.rally.launched() {
                // Before launch a different protected role needs fresh staging. After launch,
                // role/anchor churn cannot revoke commitment while any response remains active.
                self.rally = Default::default();
                // Keep the force identity and shared target while its staging geometry refreshes.
                self.fighting.clear();
            }
        }
    }
    fn step_inner(
        &mut self,
        frame: &AiFrame,
        eligible: &BTreeSet<u32>,
        areas: Option<&[DefendedArea]>,
        actions: &mut AiActions,
    ) -> ResponsePlan {
        self.recorded_rules.clear();
        self.recorded_phase = "Posts";
        let Some(book) = AiRulebook::for_frame(frame) else {
            return ResponsePlan::default();
        };
        let owned: BTreeSet<_> = frame.owned().iter().map(|unit| unit.id).collect();
        self.responders.retain(|id| owned.contains(id));
        // Construction clearance may replace the unit's order while we cannot command it.
        // Its next eligible decision must issue a fresh response, even if it is still moving.
        self.orders.retain_issued(|id, _| eligible.contains(&id));
        if self.prepared_defended_tick.take() != Some(frame.tick()) {
            self.observe_contacts(frame, areas, book);
        }
        if self.contacts.is_empty() {
            self.orders.clear();
            self.fighting.clear();
            // A later incident plans its own line rather than reusing this one's anchor.
            self.rally = Default::default();
            self.armored = Default::default();
            self.armored_response = false;
            return ResponsePlan {
                active: BTreeSet::new(),
                released: std::mem::take(&mut self.responders),
            };
        }
        let required = self
            .contacts
            .values()
            .map(|c| u64::from(c.value))
            .sum::<u64>()
            .saturating_mul(3)
            .div_ceil(2);
        if self.cohesive {
            self.recruit_cohesive(frame, eligible, book, required);
        } else {
            let nearest = |position: Point| {
                self.contacts
                    .values()
                    .min_by(|a, b| {
                        distance(position, a.position).total_cmp(&distance(position, b.position))
                    })
                    .map(|contact| contact.position)
                    .unwrap_or(position)
            };
            let mut committed: u64 = frame
                .owned()
                .iter()
                .filter(|unit| self.responders.contains(&unit.id) && eligible.contains(&unit.id))
                .map(|unit| u64::from(value(book, unit)))
                .sum();
            let mut candidates: Vec<_> = frame
                .owned()
                .iter()
                .filter(|unit| {
                    eligible.contains(&unit.id)
                        && (mobile(unit.kind)
                            || self.include_machine_gunners
                                && unit.kind == EntityKind::MachineGunner)
                        && unit.completion == AiCompletion::Complete
                        && unit.health.current > 0
                        && !self.responders.contains(&unit.id)
                })
                .collect();
            candidates.sort_by(|a, b| {
                distance(a.position, nearest(a.position))
                    .total_cmp(&distance(b.position, nearest(b.position)))
                    .then(a.id.cmp(&b.id))
            });
            for unit in candidates {
                if committed >= required {
                    break;
                }
                self.responders.insert(unit.id);
                committed += u64::from(value(book, unit));
            }
        }
        if self.cohesive {
            self.order_cohesive(frame, eligible, book, actions);
            return ResponsePlan {
                active: self.responders.clone(),
                released: BTreeSet::new(),
            };
        }
        let nearest = |position: Point| {
            self.contacts
                .values()
                .min_by(|a, b| {
                    distance(position, a.position).total_cmp(&distance(position, b.position))
                })
                .map(|contact| contact.position)
                .unwrap_or(position)
        };
        let responders = &self.responders;
        self.orders.retain_issued(|id, _| responders.contains(&id));
        for unit in frame
            .owned()
            .iter()
            .filter(|unit| self.responders.contains(&unit.id) && eligible.contains(&unit.id))
        {
            let point = nearest(unit.position);
            let reissue = self.orders.issued(unit.id).is_none_or(|i| {
                frame.tick().saturating_sub(i.tick) >= 90
                    && (distance(i.target, point) >= frame.map().tile_size as f32 * 2.0
                        || unit.state == AiEntityState::Idle)
            });
            if reissue {
                if let Ok(group) = UnitGroup::new([unit.id]) {
                    if actions.attack_move(&group, point.0, point.1, false).is_ok() {
                        self.orders.note_issued(unit.id, frame.tick(), point);
                    }
                }
            }
        }
        ResponsePlan {
            active: self.responders.clone(),
            released: BTreeSet::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::on_home_half;

    #[test]
    fn home_half_uses_the_start_axis_in_both_orientations() {
        let home = (100.0, 200.0);
        let enemy = (900.0, 800.0);
        assert!(on_home_half(home, home, enemy));
        assert!(!on_home_half(enemy, home, enemy));
        assert!(on_home_half((500.0, 500.0), home, enemy));
        assert!(on_home_half((400.0, 600.0), home, enemy));
        assert!(!on_home_half((600.0, 400.0), home, enemy));
        assert!(on_home_half(enemy, enemy, home));
        assert!(!on_home_half(home, enemy, home));
    }
}

#[cfg(test)]
mod expansion_value_tests;
