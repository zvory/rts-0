//! Eco's defensive combined-arms response. One launch decision owns the whole mobile force.
use super::cohesion::{fighting_value, weapon_reach};
use super::*;
use crate::shared_tactics::rally_line::{RallyLine, RallyPhase};
use rts_rules::math::GameplayMath as _;

const STANDOFF: f32 = 20.;
const NEAR: f32 = 15.;
const FAR: f32 = 25.;

#[derive(Debug, Default)]
pub(super) struct ArmoredFormation {
    pub(super) group: crate::shared_tactics::attack_group::AttackGroup,
    target_id: Option<u32>,
    pub(super) held: BTreeSet<u32>,
    pub(super) infantry: BTreeSet<u32>,
    points: Vec<Point>,
    staging: Option<(Point, Point)>,
    launched: bool,
    issued: u32,
    enemy: Option<Point>,
    pub(super) ready: bool,
    pub(super) tanks: usize,
    pub(super) friendly_value: f64,
    pub(super) enemy_value: f64,
}

/// A wide, open concave on the friendly side of the enemy, rather than one crowded rally point.
fn concave(
    enemy: Point,
    rear: Point,
    radius: f32,
    size: f32,
    frame: &AiFrame,
    span: (f32, f32),
) -> Vec<Point> {
    let (dx, dy) = (rear.0 - enemy.0, rear.1 - enemy.1);
    let heading = if dx.det_hypot(dy) > 1. {
        dy.det_atan2(dx)
    } else {
        -std::f32::consts::FRAC_PI_2
    };
    (0..=16)
        .map(|i| {
            let angle = heading + (span.0 + (span.1 - span.0) * i as f32 / 16. - 0.5) * 2.4;
            (
                (enemy.0 + angle.det_cos() * radius * size)
                    .clamp(size * 0.5, (frame.map().width as f32 - 0.5) * size),
                (enemy.1 + angle.det_sin() * radius * size)
                    .clamp(size * 0.5, (frame.map().height as f32 - 0.5) * size),
            )
        })
        .collect()
}

impl IncidentResponse {
    pub(super) fn order_armored(
        &mut self,
        frame: &AiFrame,
        eligible: &BTreeSet<u32>,
        book: AiRulebook,
        actions: &mut AiActions,
        enemy: Point,
    ) {
        self.armored_response = true;
        let preferred = self.armored.enemy.unwrap_or(enemy);
        let chosen = self
            .armored
            .target_id
            .and_then(|id| self.contacts.get(&id).map(|c| (id, c.position)))
            .or_else(|| {
                self.contacts
                    .iter()
                    .min_by(|(aid, a), (bid, b)| {
                        distance(a.position, preferred)
                            .total_cmp(&distance(b.position, preferred))
                            .then(aid.cmp(bid))
                    })
                    .map(|(id, c)| (*id, c.position))
            });
        let enemy = chosen.map_or(enemy, |(_, p)| p);
        self.armored.target_id = chosen.map(|(id, _)| id);
        let size = frame.map().tile_size as f32;
        let defenders = frame
            .owned()
            .iter()
            .filter(|e| {
                eligible.contains(&e.id) && self.responders.contains(&e.id) && e.health.current > 0
            })
            .collect::<Vec<_>>();
        let tanks = defenders
            .iter()
            .filter(|e| e.kind == EntityKind::Tank)
            .map(|e| e.id)
            .collect::<Vec<_>>();
        let visible = frame
            .visible_enemies()
            .iter()
            .filter(|e| e.health.current > 0 && weapon_reach(frame, e) > 0.)
            .collect::<Vec<_>>();
        let rear = frame
            .owned()
            .iter()
            .filter(|e| e.kind == EntityKind::ResourceDepot && e.health.current > 0)
            .map(|e| e.position)
            .min_by(|a, b| distance(*a, enemy).total_cmp(&distance(*b, enemy)))
            .or_else(|| defenders.first().map(|e| e.position))
            .unwrap_or(enemy);
        if self.rally.anchor().is_none() {
            self.rally = RallyLine::fixed();
        }
        // One staging update owns both arms. The infantry keeps its 15–25 tile deadband;
        // Tanks stand three tiles behind its middle, with room for the visible firing envelope.
        let outside_band = self.armored.staging.is_some_and(|(target, rear)| {
            concave(target, rear, STANDOFF, size, frame, (0., 1.))
                .iter()
                .any(|p| !(NEAR..=FAR).contains(&(distance(*p, enemy) / size)))
        });
        let forward = (enemy.0 - rear.0, enemy.1 - rear.1);
        let length = forward.0.det_hypot(forward.1).max(1.);
        let forward = if length > 1. {
            (forward.0 / length, forward.1 / length)
        } else {
            (0., 1.)
        };
        // Remembered Tank positions remain threats until the same incident policy releases
        // them. Their private stationary-ramp timers are never queried: use public max reach.
        let threats = visible
            .iter()
            .map(|e| (e.position, weapon_reach(frame, e)))
            .chain(
                self.contacts
                    .values()
                    .filter(|c| c.kind == EntityKind::Tank)
                    .map(|c| (c.position, 14. * size)),
            )
            .filter(|(p, _)| distance(*p, enemy) <= 15. * size)
            .collect::<Vec<_>>();
        let safety = threats
            .iter()
            .map(|(p, reach)| {
                (enemy.0 - p.0) * forward.0 + (enemy.1 - p.1) * forward.1 + reach + 4. * size
            })
            .fold(23. * size, f32::max);
        let unsafe_line = self.rally.anchor().is_some_and(|(p, _)| {
            threats.iter().any(|(position, reach)| {
                (position.0 - p.0) * forward.0 + (position.1 - p.1) * forward.1 < reach + 3. * size
            })
        });
        let had_line = self.armored.staging.is_some();
        let restage = !self.rally.launched()
            && (self.rally.anchor().is_none()
                || self.armored.staging.is_none()
                || outside_band
                || unsafe_line);
        if restage {
            // Keep the rear side stable even if the enemy has already crossed the old line.
            self.armored.staging = Some((enemy, rear));
            self.rally.stage(
                (enemy.0 - forward.0 * safety, enemy.1 - forward.1 * safety),
                enemy,
                (
                    enemy.0 + forward.0 * 7. * size,
                    enemy.1 + forward.1 * 7. * size,
                ),
            );
        }
        let centre = self.rally.anchor().map_or(rear, |a| a.0);
        self.armored.group.prepare(frame, &defenders, centre, enemy);
        let joined = self
            .armored
            .group
            .view(frame, |_| true)
            .map(|g| g.members)
            .unwrap_or_default();
        // The same reachable front membership controls readiness and support assignment.
        let friendly: f64 = defenders
            .iter()
            .filter(|e| joined.contains(&e.id))
            .map(|e| fighting_value(book, e))
            .sum();
        let hostile: f64 = visible
            .iter()
            .filter(|e| distance(e.position, enemy) <= 15. * size)
            .map(|e| fighting_value(book, e))
            .sum();
        let hostile = if hostile > 0. {
            hostile
        } else {
            self.contacts
                .values()
                .filter(|c| distance(c.position, enemy) <= 15. * size)
                .map(|c| f64::from(c.value))
                .sum()
        };
        self.armored.tanks = tanks.len();
        let ready = friendly >= hostile * 0.9;
        self.armored.ready = ready;
        self.armored.friendly_value = friendly;
        self.armored.enemy_value = hostile;
        let (dx, dy) = (enemy.0 - centre.0, enemy.1 - centre.1);
        let length = dx.det_hypot(dy).max(1.);
        let goal = (
            enemy.0 + dx / length * 7. * size,
            enemy.1 + dy / length * 7. * size,
        );
        let before = self.rally.phase();
        let phase = self
            .rally
            .assemble_group(frame, actions, &tanks, enemy, goal, ready);
        let launched = phase == RallyPhase::Advancing;
        if !launched {
            if let Some((anchor, _)) = self.rally.anchor() {
                self.armored.group.prepare(frame, &defenders, anchor, enemy);
            }
        }

        for id in &tanks {
            self.fighting.insert(*id, launched);
        }

        let mut held = BTreeSet::new();
        let mut infantry = BTreeSet::new();
        for unit in defenders.iter().filter(|e| e.kind != EntityKind::Tank) {
            // Exposure only affects prelaunch staging. Go-time releases every infantry
            // responder, including entrenched defenders; wounded pullback still owns its units.
            if !launched
                && visible.iter().any(|e| {
                    e.target == Some(unit.id)
                        || distance(e.position, unit.position) <= weapon_reach(frame, e)
                })
            {
                held.insert(unit.id);
                if !self.armored.held.contains(&unit.id) {
                    if let Ok(group) = UnitGroup::new([unit.id]) {
                        if actions.hold_position(&group, false).is_err() {
                            held.remove(&unit.id);
                        }
                    }
                }
                self.fighting.insert(unit.id, true);
            } else {
                infantry.insert(unit.id);
                self.fighting.insert(unit.id, launched);
            }
        }
        self.armored.held = held;
        self.recorded_rules
            .extend(["counterattack-ownership", "shared-target"]);
        self.recorded_phase = match phase {
            RallyPhase::Advancing => "Advancing",
            RallyPhase::Pointing => "Pointing",
            RallyPhase::Forming if restage && had_line => "Reforming",
            RallyPhase::Forming => "Forming",
        };
        if !self.armored.held.is_empty() {
            self.recorded_rules.push("exposed");
        }
        if launched {
            self.recorded_rules.push(if before == phase {
                "continue"
            } else {
                "launch"
            });
        } else {
            self.recorded_rules.extend(["infantry", "tanks"]);
            if restage && had_line {
                self.recorded_rules.push("reform");
            }
            if !ready {
                self.recorded_rules.push("wait-strength");
            }
            if phase == RallyPhase::Pointing {
                self.recorded_rules.push("pointing");
            }
            if ready {
                self.recorded_rules.push("wait");
            }
        }

        if launched {
            let assembled = self.rally.assembled_ids(frame);
            self.armored
                .group
                .start(frame, &defenders, &assembled, enemy);
            self.armored.group.refresh(frame, &defenders, enemy);
            let front = self
                .armored
                .group
                .view(frame, |_| true)
                .map(|g| g.members)
                .unwrap_or_default();
            for unit in &defenders {
                self.fighting.insert(unit.id, front.contains(&unit.id));
            }
            self.armored.friendly_value = defenders
                .iter()
                .filter(|e| front.contains(&e.id))
                .map(|e| fighting_value(book, e))
                .sum();
            self.armored.ready = self.armored.friendly_value >= hostile * 0.9;
            self.recorded_rules
                .extend(["shared-target", "joined-group"]);
            if self.armored.group.catching_up(&defenders) {
                self.recorded_rules.push("catch-up");
            }
            let sent = self.armored.group.order(frame, actions, &defenders);
            if sent && before != phase {
                actions.announce(crate::sdk::AiChatTag::Counterattacking);
            }
            self.armored.infantry = infantry;
            self.armored.launched = true;
            self.armored.enemy = Some(enemy);
            return;
        }

        // Keep the line while it remains inside the distance band. Inspect destinations, not
        // travelling recruits, so a far-away reinforcement cannot continually reset the force.
        let changed = infantry != self.armored.infantry || launched != self.armored.launched;
        let stalled = !launched
            && frame.tick().saturating_sub(self.armored.issued) >= 90
            && defenders.iter().any(|e| {
                infantry.contains(&e.id)
                    && e.state == AiEntityState::Idle
                    && self
                        .armored
                        .points
                        .iter()
                        .all(|p| distance(e.position, *p) > 2. * size)
            });
        if !infantry.is_empty() && (changed || self.armored.points.is_empty() || restage || stalled)
        {
            // Membership/reissue changes reuse the shared cached geometry too. Moving just
            // infantry toward a slightly newer target could put them behind their own Tanks.
            let (staging_enemy, staging_rear) = if launched {
                (enemy, rear)
            } else {
                self.armored.staging.unwrap_or((enemy, rear))
            };
            let mut points = Vec::new();
            let mut sent = true;
            let mut ids = infantry.iter().copied().collect::<Vec<_>>();
            ids.sort_by(|a, b| {
                let p = |id| {
                    defenders
                        .iter()
                        .find(|e| e.id == id)
                        .map_or(rear, |e| e.position)
                };
                distance(p(*a), enemy)
                    .total_cmp(&distance(p(*b), enemy))
                    .then(a.cmp(b))
            });

            // About two tiles along each arc, plus two tiles between ranks. Advancing
            // translates those lanes through the enemy; it never compresses them onto a point.
            for (rank, chunk) in ids
                .chunks(24.min(rts_contract::MAX_UNITS_PER_COMMAND))
                .enumerate()
            {
                let segment = concave(
                    staging_enemy,
                    staging_rear,
                    STANDOFF + rank as f32 * 2.,
                    size,
                    frame,
                    (0., 1.),
                );
                points.extend(&segment);
                if UnitGroup::new(chunk.iter().copied())
                    .and_then(|g| actions.formation_move(&g, &segment, launched, false))
                    .is_err()
                {
                    sent = false;
                }
            }
            if sent {
                self.armored.infantry = infantry;
                self.armored.points = points;
                self.armored.launched = launched;
                self.armored.issued = frame.tick();
                self.armored.enemy = Some(enemy);
            }
        } else if infantry.is_empty() {
            self.armored.infantry.clear();
            self.armored.points.clear();
            self.armored.launched = launched;
        }
    }
}

#[cfg(test)]
mod tests;
