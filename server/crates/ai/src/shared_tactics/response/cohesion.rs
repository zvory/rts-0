//! Eco's opt-in concentration gate. Other profiles retain their original response orders.
use super::*;
use crate::sdk::WorldQueries;
use rts_rules::math::GameplayMath as _;

pub(super) fn fighting_value(book: AiRulebook, unit: &AiEntity) -> f64 {
    if unit.health.current == 0 || unit.health.maximum == 0 {
        return 0.;
    }
    f64::from(value(book, unit)) * f64::from(unit.health.current) / f64::from(unit.health.maximum)
}
pub(super) fn weapon_reach(frame: &AiFrame, unit: &AiEntity) -> f32 {
    let base = rts_rules::combat::attack_profile(unit.kind).range_tiles;
    // The native stationary ramp reaches14tiles. Enemy ramp timers are private: use the
    // public maximum, not an inferred timer or the five-tile moving cannon range.
    let range = if unit.kind == EntityKind::Tank {
        base.max(14.)
    } else {
        base
    };
    let trench = if unit.occupied_trench_id.is_some() {
        rts_rules::balance::ENTRENCHMENT_RANGE_BONUS_TILES as f32
    } else {
        0.
    };
    (range.max(0.) + trench) * frame.map().tile_size as f32
}
impl IncidentResponse {
    pub(super) fn armor_target(&self, size: f32) -> Option<Point> {
        // Concentrate on one armored incident. Independently choosing every Tank's nearest
        // enemy would split the reserve between attacks and recreate piecemeal arrivals.
        self.contacts
            .iter()
            .filter(|(_, c)| c.kind == EntityKind::Tank)
            .max_by(|(aid, a), (bid, b)| {
                let cluster = |p| {
                    self.contacts
                        .values()
                        .filter(|c| {
                            c.kind == EntityKind::Tank && distance(c.position, p) <= 15. * size
                        })
                        .count()
                };
                cluster(a.position)
                    .cmp(&cluster(b.position))
                    .then(bid.cmp(aid))
            })
            .map(|(_, c)| c.position)
    }

    pub(super) fn recruit_cohesive(
        &mut self,
        frame: &AiFrame,
        eligible: &BTreeSet<u32>,
        book: AiRulebook,
        infantry_required: u64,
    ) {
        let tanks_required = self
            .contacts
            .values()
            .filter(|c| c.kind == EntityKind::Tank)
            .count()
            .saturating_mul(2);
        self.responders.retain(|id| {
            eligible.contains(id)
                && frame.owned().iter().any(|u| {
                    u.id == *id
                        && u.health.current > 0
                        && (u.kind != EntityKind::Tank
                            || tanks_required > 0
                            || self.rally.launched())
                })
        });
        let armor_target = self.armor_target(frame.map().tile_size as f32);
        for armor in [false, true] {
            let mut committed: u64 = frame
                .owned()
                .iter()
                .filter(|u| {
                    self.responders.contains(&u.id) && (u.kind == EntityKind::Tank) == armor
                })
                .map(|u| {
                    if armor {
                        1
                    } else {
                        fighting_value(book, u) as u64
                    }
                })
                .sum();
            let required = if armor {
                tanks_required as u64
            } else {
                infantry_required
            };
            let nearest = |p: Point| {
                if armor {
                    armor_target.map_or(f32::INFINITY, |target| distance(p, target))
                } else {
                    self.contacts
                        .values()
                        .filter(|c| !armor || c.kind == EntityKind::Tank)
                        .map(|c| distance(p, c.position))
                        .min_by(f32::total_cmp)
                        .unwrap_or(f32::INFINITY)
                }
            };
            let mut candidates: Vec<_> = frame
                .owned()
                .iter()
                .filter(|u| {
                    eligible.contains(&u.id)
                        && u.health.current > 0
                        && u.completion == AiCompletion::Complete
                        && (u.kind == EntityKind::Tank) == armor
                        && (mobile(u.kind) || u.kind == EntityKind::MachineGunner)
                        && !self.responders.contains(&u.id)
                })
                .collect();
            candidates.sort_by(|a, b| {
                nearest(a.position)
                    .total_cmp(&nearest(b.position))
                    .then(a.id.cmp(&b.id))
            });
            for unit in candidates {
                if committed >= required {
                    break;
                }
                self.responders.insert(unit.id);
                committed += if armor {
                    1
                } else {
                    fighting_value(book, unit) as u64
                };
            }
        }
    }
    pub(super) fn order_cohesive(
        &mut self,
        frame: &AiFrame,
        eligible: &BTreeSet<u32>,
        book: AiRulebook,
        actions: &mut AiActions,
    ) {
        let size = frame.map().tile_size as f32;
        if let Some(enemy) = self
            .armor_target(size)
            .or_else(|| {
                // Losing the last enemy Tank does not send a launched counterattack back into
                // local infantry retreat logic while the defensive battle is still active.
                self.rally
                    .launched()
                    .then(|| self.contacts.values().next().map(|c| c.position))
                    .flatten()
            })
            .filter(|_| self.rally_tanks)
        {
            self.order_armored(frame, eligible, book, actions, enemy);
            return;
        }
        self.armored = Default::default();
        self.rally = Default::default();
        // Infantry-only incidents retain their existing local response policy. Tanks are
        // not recruited for these incidents, and armored incidents use the one force above.
        let visible = frame
            .visible_enemies()
            .iter()
            .filter(|e| e.health.current > 0 && weapon_reach(frame, e) > 0.)
            .collect::<Vec<_>>();
        let defenders = frame
            .owned()
            .iter()
            .filter(|e| {
                eligible.contains(&e.id) && self.responders.contains(&e.id) && e.health.current > 0
            })
            .collect::<Vec<_>>();
        let rear = frame
            .owned()
            .iter()
            .filter(|e| e.kind == EntityKind::ResourceDepot && e.health.current > 0)
            .fold((0., 0., 0.), |a, e| {
                (a.0 + e.position.0, a.1 + e.position.1, a.2 + 1.)
            });
        let rear = if rear.2 > 0. {
            (rear.0 / rear.2, rear.1 / rear.2)
        } else {
            defenders.first().map_or((0., 0.), |e| e.position)
        };
        self.orders
            .retain_issued(|id, _| self.responders.contains(&id));
        self.fighting.retain(|id, _| self.responders.contains(id));
        for unit in &defenders {
            let Some(contact) = self.contacts.values().min_by(|a, b| {
                distance(unit.position, a.position).total_cmp(&distance(unit.position, b.position))
            }) else {
                continue;
            };
            let target = contact.position;
            let hostile: f64 = visible
                .iter()
                .filter(|e| distance(e.position, target) <= 15. * size)
                .map(|e| fighting_value(book, e))
                .sum();
            let hostile = if hostile > 0. {
                hostile
            } else {
                f64::from(contact.value)
            };
            let friendly: f64 = defenders
                .iter()
                .filter(|e| distance(e.position, unit.position) <= 15. * size)
                .map(|e| fighting_value(book, e))
                .sum();
            let ready = friendly >= hostile * 0.9;
            let rule = if ready { "attack" } else { "withdraw" };
            if !self.recorded_rules.contains(&rule) {
                self.recorded_rules.push(rule);
            }
            self.recorded_phase = "Local response";
            let cached = self
                .orders
                .issued(unit.id)
                .filter(|i| {
                    self.fighting.get(&unit.id) == Some(&false)
                        && frame.tick().saturating_sub(i.tick) < 90
                        && visible.iter().all(|e| {
                            distance(unit.position, e.position)
                                >= weapon_reach(frame, e) + 2. * size
                        })
                        && visible.iter().all(|e| {
                            distance(i.target, e.position) >= weapon_reach(frame, e) + 2. * size
                        })
                })
                .map(|i| i.target);
            let point = if ready {
                Some(target)
            } else {
                cached.or_else(|| staging_point(frame, unit, target, rear, &visible, (0., 0.), &[]))
            };
            let changed = self.fighting.get(&unit.id) != Some(&ready);
            if changed && !ready {
                actions.announce(crate::sdk::AiChatTag::InsufficientForces);
            }
            let Some(point) = point else {
                if changed || self.orders.take_issued(unit.id).is_some() {
                    if let Ok(group) = UnitGroup::new([unit.id]) {
                        let _ = actions.hold_position(&group, false);
                    }
                }
                self.fighting.insert(unit.id, ready);
                continue;
            };
            let unsafe_goal = !ready
                && self.orders.issued(unit.id).is_some_and(|i| {
                    visible.iter().any(|e| {
                        distance(i.target, e.position) < weapon_reach(frame, e) + 2. * size
                    })
                });
            let reissue = changed
                || unsafe_goal
                || self.orders.issued(unit.id).is_none_or(|i| {
                    distance(i.target, point) >= size
                        || frame.tick().saturating_sub(i.tick) >= 30
                            && unit.state == AiEntityState::Idle
                });
            if reissue {
                if let Ok(group) = UnitGroup::new([unit.id]) {
                    let sent = if ready {
                        actions.attack_move(&group, point.0, point.1, false)
                    } else {
                        actions.move_group(&group, point.0, point.1, false)
                    };
                    if sent.is_ok() {
                        if changed {
                            actions.announce(if ready {
                                crate::sdk::AiChatTag::Counterattacking
                            } else {
                                crate::sdk::AiChatTag::RetreatOverwhelmed
                            });
                        }
                        self.orders.note_issued(unit.id, frame.tick(), point);
                        self.fighting.insert(unit.id, ready);
                    }
                }
            }
        }
    }
}
// Route safety is current-visible geometry only. Preserve the checked turns in
// native movement; this does not retain a threat formation or a group encounter.
fn retreat_route(
    frame: &AiFrame,
    q: &WorldQueries<'_>,
    unit: &AiEntity,
    point: Point,
    enemies: &[&AiEntity],
) -> Option<Vec<Point>> {
    let size = frame.map().tile_size as f32;
    let clearance = |p: Point| {
        enemies
            .iter()
            .map(|e| distance(p, e.position) - weapon_reach(frame, e) - 2. * size)
            .min_by(f32::total_cmp)
            .unwrap_or(f32::INFINITY)
    };
    if clearance(point) < 0. {
        return None;
    }
    let route = q
        .world_point(unit.position.0, unit.position.1)
        .zip(q.world_point(point.0, point.1))
        .and_then(|(from, to)| q.ground_route(from, to, unit.kind))?;
    route
        .iter()
        .all(|p| clearance(p.as_tuple()) >= clearance(unit.position).min(0.) - size * 0.25)
        .then(|| route.into_iter().map(|p| p.as_tuple()).collect())
}
fn staging_point(
    frame: &AiFrame,
    unit: &AiEntity,
    target: Point,
    rear: Point,
    enemies: &[&AiEntity],
    slot: Point,
    reserved: &[Point],
) -> Option<Point> {
    let size = frame.map().tile_size as f32;
    let clearance = |p: Point| {
        enemies
            .iter()
            .map(|e| distance(p, e.position) - weapon_reach(frame, e) - 2. * size)
            .min_by(f32::total_cmp)
            .unwrap_or(f32::INFINITY)
    };
    let under_fire = clearance(unit.position) < 0.;
    let axis = if under_fire {
        (unit.position.0 - target.0, unit.position.1 - target.1)
    } else {
        (rear.0 - target.0, rear.1 - target.1)
    };
    let length = axis.0.det_hypot(axis.1);
    let away = if length > 1. {
        (axis.0 / length, axis.1 / length)
    } else {
        (0., -1.)
    };
    let reach = enemies
        .iter()
        .filter(|e| distance(e.position, target) <= 15. * size)
        .map(|e| distance(e.position, target) + weapon_reach(frame, e))
        .max_by(f32::total_cmp)
        .unwrap_or(4. * size);
    let q = WorldQueries::new(frame);
    for depth in [3., 5., 8., 12.] {
        for side in [0., 2., -2., 4., -4.] {
            let r = reach + depth * size + slot.1.max(0.) * 2. * size;
            let side = side + slot.0 * 2.;
            let p = (
                target.0 + away.0 * r - away.1 * side * size,
                target.1 + away.1 * r + away.0 * side * size,
            );
            if clearance(p) < 0.
                || reserved
                    .iter()
                    .any(|other| distance(*other, p) < 2. * size - 0.01)
            {
                continue;
            }
            // Never walk through an enemy firing envelope to reach the rally. When already under
            // fire, allow a retreat route that does not go deeper into the observed danger.
            if retreat_route(frame, &q, unit, p, enemies).is_some() {
                return Some(p);
            }
        }
    }
    None
}

#[cfg(test)]
pub(super) mod tests;
