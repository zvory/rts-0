//! Army: hold at home on Novices, hit the timing with the first Adepts, retreat from fights it
//! cannot win, and come home when the base is attacked. Once past the natural, every Nexus keeps a
//! few guards of the army's own Adept mix (twice as many at the front one) that fight raids they
//! outnumber, pull back from bigger attacks until the army gives them the numbers, and join the
//! army whenever it attacks.
//!
//! soupman moves out at about 2:00 with four Magic Adepts and his Novices, and his first Shields
//! go up roughly 100 tiles from his own Nexus on Classic, beside the enemy natural or main, by
//! 2:30-2:45. New Adepts walk straight to the army.
use std::collections::{BTreeMap, BTreeSet};

use super::{alive, armed_enemy, dist, is_fighter, power, toward, Census, NEXUS};
use crate::sdk::{
    AiActions, AiCompletion, AiEntity, AiEntityState, AiFrame, AiTerrain, EntityKind, UnitGroup,
};
use rts_rules::balance::TICK_HZ;
use rts_rules::math::GameplayMath as _;

/// The timing starts with this many Dao Adepts (soupman: four by about 2:00).
const ATTACK_ADEPTS: usize = 4;
/// Staging point distance from the front Nexus toward the enemy.
const STAGING_TILES: f32 = 8.0;
/// Enemies this close to any own building are attacking the base.
const BASE_THREAT_TILES: f32 = 14.0;
/// An attack aborts to defend when the threat at home is at least this strong.
const RECALL_POWER: f32 = 5.0;
/// The main Nexus has only 180 HP and losing it loses the game: come home for much less there...
const MAIN_RECALL_POWER: f32 = 2.0;
const MAIN_THREAT_TILES: f32 = 14.0;
/// ...unless the army is about to kill an enemy base itself (an enemy base this close to the army
/// and the fight won by half again).
const FINISHING_TILES: f32 = 12.0;
/// Base guards: from this many completed Nexuses on, each Nexus keeps this many fighters at home,
/// at most this share of the army, filled one post per Nexus per round (every Nexus gets some
/// before any gets its last), the bases nearest the enemy first...
const GUARDS_FROM_NEXUSES: usize = 3;
const GUARDS_PER_BASE: usize = 3;
const GUARD_SHARE: f32 = 0.3;
/// ...and the guarded Nexus nearest the enemy keeps this many times as many. (90 games vs Jeff's
/// AI: the Nexus second nearest the enemy, usually the first guarded one, drew 25 of the 82
/// attacks on outer bases and 15 of the 41 losses, the next one 16 and 6; a Nexus was attacked
/// again within 3 min only 11 times in 167 attacks, so doubling a Nexus after an attack is too
/// late. Doubled, guarded Nexuses held 17 of 21 attacks against 23 of 44.)
const FRONT_GUARD_FACTOR: usize = 2;
/// ...except a Nexus this close to the army's staging point, which the army itself covers...
const GUARD_SKIP_TILES: f32 = 20.0;
/// ...posted this far in front of their Nexus toward the enemy, watching this far around it.
const GUARD_POST_TILES: f32 = 4.0;
const GUARD_RANGE_TILES: f32 = 14.0;
/// Each post takes the Adept kind it has least of against the army's own Adept mix, so every
/// Nexus has roughly the same guard (nearest-Adept picks left 74% of the posts with two or more
/// guards all one kind; this leaves 25%).
const GUARD_KINDS: [EntityKind; 3] = [
    EntityKind::MagicAdept,
    EntityKind::WarAdept,
    EntityKind::WindAdept,
];
/// Guards go with the army while it attacks (those at a Nexus under attack stay) and go back to
/// their posts once it has been out of Attack this long; their power counts for the decision to
/// attack. (Standing guards idled 98% of their time and cost the pushes their freshest units:
/// mean push power 54 with standing guards, 60 with none, 60 with guards that push. Keeping them
/// with the army through a regroup halved their time at the bases and won nothing.)
const REPOST_TICKS: u32 = TICK_HZ * 10;
/// Guards fight the armed enemies at their Nexus only with this edge over them, counting every
/// own fighter at the Nexus, by the guards and at their rally point (within `GROUP_TILES`). Short
/// of that they walk to a rally point `RALLY_TILES` from the Nexus, away from the attackers and
/// toward the army, and wait there until the army (or anyone else) gives them the edge. A fight
/// lost by `RETREAT_RATIO` falls back again; they go back to their post once the Nexus has been
/// clear for `GUARD_RELEASE_TICKS`. (90 games vs Jeff's AI: guards that fought every attack lost
/// 0.26 Nexuses per 10 guarded minutes for 135 guard deaths and won 77; pulling back lost 0.35
/// for 43 deaths and won 78.)
const FIGHT_EDGE: f32 = 1.2;
const RALLY_TILES: f32 = 12.0;
const GROUP_TILES: f32 = 10.0;
const GUARD_RELEASE_TICKS: u32 = TICK_HZ * 6;
/// Units farther than this from the army's centre rejoin it before pushing.
const REGROUP_TILES: f32 = 9.0;
/// Fights are judged inside these radii around the army's centre.
const OUR_FIGHT_TILES: f32 = 10.0;
const ENEMY_FIGHT_TILES: f32 = 12.0;
/// Retreat when the enemy in the fight is this many times stronger than us.
const RETREAT_RATIO: f32 = 1.5;
/// Re-issue an unchanged order to a non-fighting unit at most this often.
const REORDER_TICKS: u32 = 90;
/// Enemy units seen only by their own fire (a unit shooting from forest, see
/// `AiFrame::revealed_enemies`) are remembered where they fired from for this long: a reveal lasts
/// 6.5 s and a settled machine gun fires in bursts. They always count in fights, but pull the army
/// only while the main Nexus is losing HP (`MAIN_HIT_TICKS`). (Wald des Todes vs Rush as side 2:
/// Rush machine guns firing from the forest beside the main were invisible to the army, which left
/// on its timing attack and lost the main in 3 of 5 games. Chasing every remembered shooter cost
/// more than it saved: vs Jeff's AI the Gather army marched ~80 tiles to one rifleman, and vs Rush
/// the starters walked into the forest after riflemen hitting mines and died.)
const SHOOTER_MEMORY_TICKS: u32 = TICK_HZ * 15;
/// An own building that loses HP with no known armed enemy this close has an unseen attacker: a
/// threat of this power at the building for this long. Like a remembered shooter it pulls the army
/// (which reveals the shooter when it fires again) only while the main is losing HP...
const HIDDEN_HIT_TILES: f32 = 12.0;
const HIDDEN_HIT_POWER: f32 = 2.0;
const HIDDEN_HIT_TICKS: u32 = TICK_HZ * 10;
/// ...and while the main Nexus is losing HP, by anyone, the threat at home counts at least
/// `MAIN_RECALL_POWER` (one machine gun, 1.7, would never bring the army back).
const MAIN_HIT_TICKS: u32 = TICK_HZ * 5;

/// Orders to issue this decision: (point bucket x, y, attack) -> units.
type Plan = BTreeMap<(i64, i64, bool), Vec<u32>>;
/// Once enemy Tanks are out the timing is over: attack only with this edge over the enemy army
/// seen in the last minute...
const ATTACK_EDGE: f32 = 1.3;
/// ...or with this much supply in the army.
const MAXED_SUPPLY: u32 = 200;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Mode {
    #[default]
    Gather,
    Attack,
    Retreat,
}

/// A guarded Nexus under attack: whether its guards are fighting or falling back, where they
/// rally, and when armed enemies were last seen there.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Stance {
    fighting: bool,
    rally: (f32, f32),
    seen: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Order {
    point: (f32, f32),
    attack: bool,
    tick: u32,
}

#[derive(Default)]
pub(super) struct Army {
    mode: Mode,
    mode_tick: u32,
    /// When the army last left Attack (guards rejoin their posts `REPOST_TICKS` later).
    attack_ended: Option<u32>,
    target: Option<(f32, f32)>,
    /// Enemy fight power that made the army retreat, and when.
    retreat_from: Option<(f32, u32)>,
    /// Places the army reached and found empty.
    cleared: Vec<(f32, f32)>,
    orders: BTreeMap<u32, Order>,
    /// Base guard -> the Nexus it guards, and whether guarding has started.
    guards: BTreeMap<u32, u32>,
    guarding: bool,
    /// Guarded Nexus under attack -> its guards' stance.
    stances: BTreeMap<u32, Stance>,
    /// The army's centre (last decision).
    last_centre: Option<(f32, f32)>,
    /// Enemy units last seen only by their fire: id -> (the unit as seen, tick).
    shooters: BTreeMap<u32, (AiEntity, u32)>,
    /// Own buildings' HP at the last decision.
    building_hp: BTreeMap<u32, u32>,
    /// Own buildings hit with no known attacker near: (position, tick).
    hidden_hits: Vec<((f32, f32), u32)>,
    /// When the main Nexus last lost HP.
    main_hit: Option<u32>,
}

/// Where the army waits and new units rally: in front of the Nexus nearest the enemy.
pub(super) fn staging(frame: &AiFrame, census: &Census) -> (f32, f32) {
    let Some(enemy) = census.enemy_start else {
        return census.home;
    };
    let front = frame
        .owned()
        .iter()
        .filter(|e| e.kind == NEXUS && e.completion == AiCompletion::Complete)
        .map(|e| e.position)
        .min_by(|a, b| dist(*a, enemy).total_cmp(&dist(*b, enemy)))
        .unwrap_or(census.home);
    toward(front, enemy, STAGING_TILES * census.tile)
}

impl Army {
    pub(super) fn step(
        &mut self,
        frame: &AiFrame,
        census: &Census,
        casters: &BTreeSet<u32>,
        actions: &mut AiActions,
    ) {
        let tile = census.tile;
        let all: Vec<&AiEntity> = frame
            .owned()
            .iter()
            .filter(|e| is_fighter(e.kind) && alive(e))
            // Novices bound for the Tournament Grounds are not soldiers.
            .filter(|e| !(census.grounds_ready && e.kind == super::NOVICE))
            .collect();
        self.orders.retain(|id, _| all.iter().any(|f| f.id == *id));
        // Armed enemies in sight, plus those seen only by their own fire (remembered a while).
        for e in frame.revealed_enemies().iter().filter(|e| armed_enemy(e)) {
            self.shooters.insert(e.id, (e.clone(), census.tick));
        }
        let in_sight: BTreeSet<u32> = frame.visible_enemies().iter().map(|e| e.id).collect();
        self.shooters.retain(|id, (_, at)| {
            !in_sight.contains(id) && census.tick.saturating_sub(*at) < SHOOTER_MEMORY_TICKS
        });
        let shooters: Vec<AiEntity> = self.shooters.values().map(|(e, _)| e.clone()).collect();
        let enemies: Vec<&AiEntity> = frame
            .visible_enemies()
            .iter()
            .filter(|e| armed_enemy(e))
            .chain(shooters.iter())
            .collect();
        self.note_hits(frame, census, &enemies);
        let mut plan: Plan = BTreeMap::new();
        let staging = staging(frame, census);
        let pushing = self.mode == Mode::Attack
            || self
                .attack_ended
                .is_some_and(|t| census.tick.saturating_sub(t) < REPOST_TICKS);
        if pushing {
            // With the army on the attack only guards already defending their Nexus stay.
            let stances = &self.stances;
            self.guards.retain(|unit, nexus| {
                stances.contains_key(nexus) && all.iter().any(|f| f.id == *unit)
            });
        } else {
            self.assign_guards(frame, census, &all, staging);
        }
        self.fallback_guards(frame, census, &all, &enemies, staging, casters, &mut plan);
        // The army proper: everyone not guarding a base.
        let fighters: Vec<&AiEntity> = all
            .iter()
            .copied()
            .filter(|f| !self.guards.contains_key(&f.id))
            .collect();
        if fighters.is_empty() {
            self.set_mode(Mode::Gather, census.tick);
            self.issue(plan, actions);
            return;
        }
        // Unseen shooters and hits pull the army only while the main is losing HP.
        let main_hit = self
            .main_hit
            .is_some_and(|at| census.tick.saturating_sub(at) < MAIN_HIT_TICKS);
        let threat_enemies: Vec<&AiEntity> = if main_hit {
            enemies.clone()
        } else {
            frame
                .visible_enemies()
                .iter()
                .filter(|e| armed_enemy(e))
                .collect()
        };
        let threat = base_threat(frame, &threat_enemies, tile).or_else(|| {
            self.hidden_hits
                .last()
                .filter(|_| main_hit)
                .map(|(at, _)| (*at, HIDDEN_HIT_POWER))
        });
        let total_power: f32 = fighters.iter().map(|f| power(f)).sum();
        // The guards join an attack, so they count for starting one.
        let reserve: f32 = all
            .iter()
            .filter(|f| self.guards.contains_key(&f.id))
            .map(|f| power(f))
            .sum();
        let centre = army_centre(&fighters, self.target.unwrap_or(staging), tile);
        let ours: f32 = fighters
            .iter()
            .filter(|f| dist(f.position, centre) <= OUR_FIGHT_TILES * tile)
            .map(|f| power(f))
            .sum();
        let theirs: f32 = enemies
            .iter()
            .filter(|e| dist(e.position, centre) <= ENEMY_FIGHT_TILES * tile)
            .map(|e| power(e))
            .sum();
        let war = census.count(EntityKind::WarAdept);
        let tanks_near = enemies
            .iter()
            .filter(|e| e.kind == EntityKind::Tank && dist(e.position, centre) <= 14.0 * tile)
            .count();
        let mut main_threat: f32 = threat_enemies
            .iter()
            .filter(|e| dist(e.position, census.home) <= MAIN_THREAT_TILES * tile)
            .map(|e| power(e))
            .sum();
        if main_hit {
            main_threat = main_threat.max(MAIN_RECALL_POWER);
        }
        let finishing = ours >= theirs * 1.5
            && frame
                .visible_enemies()
                .iter()
                .any(|e| e.kind == NEXUS && dist(e.position, centre) <= FINISHING_TILES * tile);
        let recall = (main_threat >= MAIN_RECALL_POWER
            || threat.is_some_and(|(_, p)| p >= RECALL_POWER))
            && !finishing;

        match self.mode {
            Mode::Gather => {
                let strength = total_power + reserve;
                let fresh = self.retreat_from.is_none_or(|(enemy, since)| {
                    strength >= enemy * 1.2 || census.tick.saturating_sub(since) >= TICK_HZ * 60
                });
                // Before Tanks: the timing, at four Adepts. After: only with a clear edge.
                let window = census.tank_seen_tick.is_none();
                let edge = strength >= census.enemy.power * ATTACK_EDGE;
                let maxed = frame.economy().supply_used >= MAXED_SUPPLY;
                let ready = census.adepts() >= ATTACK_ADEPTS && (window || edge);
                if (ready || maxed) && fresh && threat.is_none() {
                    self.retreat_from = None;
                    self.target = pick_target(frame, census, centre, &self.cleared);
                    if self.target.is_some() {
                        self.set_mode(Mode::Attack, census.tick);
                    }
                }
            }
            Mode::Attack => {
                let outmatched = theirs >= 4.0 && theirs > ours * RETREAT_RATIO;
                let tank_wall = tanks_near >= 2 && war < 2;
                if outmatched || tank_wall {
                    self.retreat_from = Some((theirs.max(ours), census.tick));
                    self.set_mode(Mode::Retreat, census.tick);
                } else if recall && dist(centre, census.home) > 30.0 * tile {
                    self.set_mode(Mode::Gather, census.tick);
                } else if let Some(target) = self.target {
                    let near_target = dist(centre, target) <= 6.0 * tile;
                    let buildings_left = frame
                        .visible_enemies()
                        .iter()
                        .any(|e| e.kind.is_building() && dist(e.position, target) <= 10.0 * tile);
                    if near_target && !buildings_left {
                        self.cleared.push(target);
                        self.target = pick_target(frame, census, centre, &self.cleared);
                    }
                    if self.target.is_none() {
                        self.set_mode(Mode::Gather, census.tick);
                    }
                } else {
                    self.set_mode(Mode::Gather, census.tick);
                }
            }
            Mode::Retreat => {
                let home_safe = dist(centre, staging) <= 8.0 * tile;
                if home_safe || census.tick.saturating_sub(self.mode_tick) >= TICK_HZ * 20 {
                    self.set_mode(Mode::Gather, census.tick);
                }
            }
        }

        self.last_centre = Some(centre);
        for f in &fighters {
            let (point, attack) = match self.mode {
                Mode::Gather => match threat {
                    Some((at, _)) => (at, true),
                    None => (staging, true),
                },
                Mode::Retreat => (staging, false),
                Mode::Attack => {
                    let target = self.target.unwrap_or(staging);
                    let lagging = dist(f.position, centre) > REGROUP_TILES * tile;
                    let ahead = dist(f.position, target) + 6.0 * tile < dist(centre, target)
                        && dist(f.position, centre) > 5.0 * tile;
                    if lagging || ahead {
                        (centre, true)
                    } else {
                        (target, true)
                    }
                }
            };
            self.order_unit(f, point, attack, casters, census, &mut plan);
        }
        self.issue(plan, actions);
    }

    /// Record own building HP losses: the main Nexus being hit, and hits with no known armed enemy
    /// within `HIDDEN_HIT_TILES` (an unseen attacker).
    fn note_hits(&mut self, frame: &AiFrame, census: &Census, enemies: &[&AiEntity]) {
        let tick = census.tick;
        let reach = HIDDEN_HIT_TILES * census.tile;
        let main = frame
            .owned()
            .iter()
            .filter(|e| e.kind == NEXUS && dist(e.position, census.home) <= 4.0 * census.tile)
            .map(|e| e.id)
            .min();
        let mut hp = BTreeMap::new();
        for b in frame.owned().iter().filter(|e| e.kind.is_building()) {
            hp.insert(b.id, b.health.current);
            if self
                .building_hp
                .get(&b.id)
                .is_none_or(|before| b.health.current >= *before)
            {
                continue;
            }
            if Some(b.id) == main {
                self.main_hit = Some(tick);
            }
            if !enemies
                .iter()
                .any(|e| dist(e.position, b.position) <= reach)
            {
                self.hidden_hits.push((b.position, tick));
            }
        }
        self.building_hp = hp;
        self.hidden_hits
            .retain(|(_, at)| tick.saturating_sub(*at) < HIDDEN_HIT_TICKS);
    }

    fn issue(&self, plan: Plan, actions: &mut AiActions) {
        for ((_, _, attack), ids) in plan {
            let Some(order) = ids.first().and_then(|id| self.orders.get(id)).copied() else {
                continue;
            };
            let Ok(group) = UnitGroup::new(ids) else {
                continue;
            };
            let _ = if attack {
                actions.attack_move(&group, order.point.0, order.point.1, false)
            } else {
                actions.move_group(&group, order.point.0, order.point.1, false)
            };
        }
    }

    /// Completed Nexuses, the one nearest the enemy start first.
    fn bases<'a>(frame: &'a AiFrame, census: &Census) -> Vec<&'a AiEntity> {
        let front = census.enemy_start.unwrap_or(census.home);
        let mut bases: Vec<&AiEntity> = frame
            .owned()
            .iter()
            .filter(|e| e.kind == NEXUS && e.completion == AiCompletion::Complete && alive(e))
            .collect();
        bases.sort_by(|a, b| dist(a.position, front).total_cmp(&dist(b.position, front)));
        bases
    }

    fn guard_count(&self, nexus: u32) -> usize {
        self.guards.values().filter(|n| **n == nexus).count()
    }

    /// Keeps guards at every completed Nexus away from the staging point once there have been
    /// `GUARDS_FROM_NEXUSES` (and while two stand), within the army share (`GUARDS_PER_BASE`,
    /// `FRONT_GUARD_FACTOR` and `GUARD_SHARE`), one post per Nexus per round from the front. A
    /// guard stays with its base until it or the base dies or the army attacks; a missing guard
    /// is the nearest free Adept of the kind its post lacks (`GUARD_KINDS`), so fresh units out of
    /// the Portals usually fill the slots.
    fn assign_guards(
        &mut self,
        frame: &AiFrame,
        census: &Census,
        all: &[&AiEntity],
        staging: (f32, f32),
    ) {
        let skip = GUARD_SKIP_TILES * census.tile;
        let bases: Vec<&AiEntity> = Self::bases(frame, census);
        self.guarding |= bases.len() >= GUARDS_FROM_NEXUSES;
        if bases.len() < 2 {
            self.guarding = false;
        }
        let bases: Vec<&AiEntity> = bases
            .into_iter()
            .filter(|b| dist(b.position, staging) > skip)
            .collect();
        self.guards.retain(|unit, nexus| {
            all.iter().any(|f| f.id == *unit) && bases.iter().any(|b| b.id == *nexus)
        });
        if !self.guarding {
            self.guards.clear();
            return;
        }
        // `bases` runs from the front: the first keeps the extra guards.
        let want: Vec<(&AiEntity, usize)> = bases
            .iter()
            .enumerate()
            .map(|(i, b)| {
                (
                    *b,
                    if i == 0 {
                        GUARDS_PER_BASE * FRONT_GUARD_FACTOR
                    } else {
                        GUARDS_PER_BASE
                    },
                )
            })
            .collect();
        // A Nexus that stopped being the front one gives its extra guards back.
        for (base, n) in &want {
            while self.guard_count(base.id) > *n {
                let Some(unit) = self
                    .guards
                    .iter()
                    .find(|(_, g)| **g == base.id)
                    .map(|(u, _)| *u)
                else {
                    break;
                };
                self.guards.remove(&unit);
            }
        }
        let budget = (all.len() as f32 * GUARD_SHARE).floor() as usize;
        // Over budget (the army shrank): the rearmost bases give theirs back first.
        for (base, _) in want.iter().rev() {
            while self.guards.len() > budget {
                let Some(unit) = self
                    .guards
                    .iter()
                    .find(|(_, g)| **g == base.id)
                    .map(|(u, _)| *u)
                else {
                    break;
                };
                self.guards.remove(&unit);
            }
        }
        // One post per Nexus per round.
        let rounds = want.iter().map(|(_, n)| *n).max().unwrap_or(0);
        for round in 0..rounds {
            for (base, n) in &want {
                if self.guards.len() >= budget {
                    return;
                }
                if *n > round && self.guard_count(base.id) <= round {
                    let Some(unit) = self.pick_guard(base, all) else {
                        return;
                    };
                    self.guards.insert(unit, base.id);
                }
            }
        }
    }

    /// The next guard for `base`: the nearest free Adept of the kind the post has least of
    /// against the army's Adept mix, else the nearest free fighter.
    fn pick_guard(&self, base: &AiEntity, all: &[&AiEntity]) -> Option<u32> {
        let free = |ok: &dyn Fn(EntityKind) -> bool| {
            all.iter()
                .filter(|f| !self.guards.contains_key(&f.id) && ok(f.kind))
                .min_by(|a, b| {
                    dist(a.position, base.position).total_cmp(&dist(b.position, base.position))
                })
                .map(|f| f.id)
        };
        let army = GUARD_KINDS.map(|k| all.iter().filter(|f| f.kind == k).count());
        let here = GUARD_KINDS.map(|k| {
            self.guards
                .iter()
                .filter(|(_, n)| **n == base.id)
                .filter(|(u, _)| all.iter().any(|f| f.id == **u && f.kind == k))
                .count()
        });
        // Highest army count per post already holding that kind first (D'Hondt), so every post
        // repeats the army's own mix.
        let mut order: Vec<usize> = (0..GUARD_KINDS.len()).filter(|i| army[*i] > 0).collect();
        order.sort_by(|a, b| {
            let score = |i: usize| army[i] as f32 / (here[i] + 1) as f32;
            score(*b).total_cmp(&score(*a))
        });
        for i in order {
            if let Some(unit) = free(&|k| k == GUARD_KINDS[i]) {
                return Some(unit);
            }
        }
        free(&is_adept).or_else(|| free(&|_| true))
    }

    /// Guards: see `FIGHT_EDGE`.
    #[allow(clippy::too_many_arguments)]
    fn fallback_guards(
        &mut self,
        frame: &AiFrame,
        census: &Census,
        all: &[&AiEntity],
        enemies: &[&AiEntity],
        staging: (f32, f32),
        casters: &BTreeSet<u32>,
        plan: &mut Plan,
    ) {
        let tile = census.tile;
        let now = census.tick;
        let front = census.enemy_start.unwrap_or(census.home);
        let bases = Self::bases(frame, census);
        self.stances
            .retain(|nexus, _| bases.iter().any(|b| b.id == *nexus));
        let find = |id: u32| all.iter().copied().find(|f| f.id == id);
        let help = self.last_centre.unwrap_or(staging);
        for base in &bases {
            let guards: Vec<&AiEntity> = self
                .guards
                .iter()
                .filter(|(_, n)| **n == base.id)
                .filter_map(|(u, _)| find(*u))
                .collect();
            let prev = self.stances.get(&base.id).copied();
            if guards.is_empty() && prev.is_none() {
                continue;
            }
            let anchor = mean_position(&guards).unwrap_or(base.position);
            let rally = prev.map(|s| s.rally);
            // The fight zone: the Nexus, the guards, and their rally point.
            let in_zone = |p: (f32, f32)| {
                dist(p, base.position) <= GUARD_RANGE_TILES * tile
                    || dist(p, anchor) <= GROUP_TILES * tile
                    || rally.is_some_and(|r| dist(p, r) <= GROUP_TILES * tile)
            };
            let attackers: Vec<&AiEntity> = enemies
                .iter()
                .copied()
                .filter(|e| in_zone(e.position))
                .collect();
            let threat: f32 = attackers.iter().map(|e| power(e)).sum();
            let ours: f32 = all
                .iter()
                .filter(|f| in_zone(f.position))
                .map(|f| power(f))
                .sum();
            let stance = if attackers.is_empty() {
                prev.filter(|s| now.saturating_sub(s.seen) < GUARD_RELEASE_TICKS)
            } else {
                let fighting = match prev {
                    Some(s) if s.fighting => threat <= ours * RETREAT_RATIO,
                    _ => ours >= threat * FIGHT_EDGE,
                };
                // A fresh fall back picks its rally point; a standing one keeps it.
                let rally = match prev {
                    Some(s) if !s.fighting => s.rally,
                    _ => rally_point(frame, base.position, &attackers, help, RALLY_TILES * tile),
                };
                Some(Stance {
                    fighting,
                    rally,
                    seen: now,
                })
            };
            let post = toward(base.position, front, GUARD_POST_TILES * tile);
            let Some(stance) = stance else {
                self.stances.remove(&base.id);
                for g in &guards {
                    self.order_unit(g, post, true, casters, census, plan);
                }
                continue;
            };
            self.stances.insert(base.id, stance);
            let target = attackers
                .iter()
                .min_by(|a, b| {
                    dist(a.position, base.position).total_cmp(&dist(b.position, base.position))
                })
                .map(|e| e.position);
            for g in &guards {
                let (point, attack) = match (stance.fighting, target) {
                    (true, Some(at)) => (at, true),
                    (true, None) => (post, true),
                    // Outnumbered: walk out of the fight.
                    (false, _) => (stance.rally, false),
                };
                self.order_unit(g, point, attack, casters, census, plan);
            }
        }
    }

    fn order_unit(
        &mut self,
        f: &AiEntity,
        point: (f32, f32),
        attack: bool,
        casters: &BTreeSet<u32>,
        census: &Census,
        plan: &mut Plan,
    ) {
        if self.needs_order(f, point, attack, casters, census) {
            let key = ((point.0 / 8.0) as i64, (point.1 / 8.0) as i64, attack);
            plan.entry(key).or_default().push(f.id);
            self.orders.insert(
                f.id,
                Order {
                    point,
                    attack,
                    tick: census.tick,
                },
            );
        }
    }

    fn set_mode(&mut self, mode: Mode, tick: u32) {
        if self.mode != mode {
            if self.mode == Mode::Attack {
                self.attack_ended = Some(tick);
            }
            self.mode = mode;
            self.mode_tick = tick;
        }
    }

    fn needs_order(
        &self,
        f: &AiEntity,
        point: (f32, f32),
        attack: bool,
        casters: &BTreeSet<u32>,
        census: &Census,
    ) -> bool {
        if casters.contains(&f.id) {
            return true;
        }
        let Some(last) = self.orders.get(&f.id) else {
            return true;
        };
        if last.attack != attack || dist(last.point, point) > 3.0 * census.tile {
            return true;
        }
        let stale = census.tick.saturating_sub(last.tick) >= REORDER_TICKS;
        stale && f.state == AiEntityState::Idle && dist(f.position, point) > 3.0 * census.tile
    }
}

/// The centre of the main body: the mean of the units within 15 tiles of the unit nearest the
/// target, so stragglers at home do not drag the centre backwards.
fn army_centre(fighters: &[&AiEntity], target: (f32, f32), size: f32) -> (f32, f32) {
    let Some(lead) = fighters
        .iter()
        .min_by(|a, b| dist(a.position, target).total_cmp(&dist(b.position, target)))
    else {
        return target;
    };
    let body: Vec<&&AiEntity> = fighters
        .iter()
        .filter(|f| dist(f.position, lead.position) <= 15.0 * size)
        .collect();
    let n = body.len().max(1) as f32;
    (
        body.iter().map(|f| f.position.0).sum::<f32>() / n,
        body.iter().map(|f| f.position.1).sum::<f32>() / n,
    )
}

fn mean_position(units: &[&AiEntity]) -> Option<(f32, f32)> {
    if units.is_empty() {
        return None;
    }
    let n = units.len() as f32;
    Some((
        units.iter().map(|u| u.position.0).sum::<f32>() / n,
        units.iter().map(|u| u.position.1).sum::<f32>() / n,
    ))
}

/// Where outnumbered guards wait: `length` from the Nexus, away from the attackers and toward
/// `help` (the army), on walkable ground inside the map (shortened until it is).
fn rally_point(
    frame: &AiFrame,
    base: (f32, f32),
    attackers: &[&AiEntity],
    help: (f32, f32),
    length: f32,
) -> (f32, f32) {
    let unit = |to: (f32, f32)| {
        let d = dist(base, to);
        if d < 1.0 {
            (0.0, 0.0)
        } else {
            ((to.0 - base.0) / d, (to.1 - base.1) / d)
        }
    };
    let away = mean_position(attackers).map_or((0.0, 0.0), unit);
    let help = unit(help);
    let mut dir = (help.0 - away.0, help.1 - away.1);
    let mut len = (dir.0 * dir.0 + dir.1 * dir.1).det_sqrt();
    if len < 0.1 {
        // The army is right behind the attackers (or at the Nexus itself): straight away from them.
        dir = (-away.0, -away.1);
        len = (dir.0 * dir.0 + dir.1 * dir.1).det_sqrt();
    }
    if len < 0.1 {
        return base;
    }
    let dir = (dir.0 / len, dir.1 / len);
    for step in [1.0, 0.75, 0.5, 0.25] {
        let p = (
            base.0 + dir.0 * length * step,
            base.1 + dir.1 * length * step,
        );
        if walkable(frame, p) {
            return p;
        }
    }
    base
}

/// Open ground inside the map: not rock, water, unknown or an unwalkable tile.
fn walkable(frame: &AiFrame, p: (f32, f32)) -> bool {
    let map = frame.map();
    let tile = map.tile_size as f32;
    if p.0 < tile || p.1 < tile {
        return false;
    }
    let (x, y) = ((p.0 / tile) as u32, (p.1 / tile) as u32);
    if x + 1 >= map.width || y + 1 >= map.height || map.unwalkable_tiles.contains(&(x, y)) {
        return false;
    }
    let index = (y * map.width + x) as usize;
    map.terrain.get(index).is_some_and(|t| {
        !matches!(
            t,
            AiTerrain::Rock | AiTerrain::Water | AiTerrain::Unknown(_)
        )
    })
}

/// Armed enemies near own buildings: where they are and how strong.
fn base_threat(frame: &AiFrame, enemies: &[&AiEntity], tile: f32) -> Option<((f32, f32), f32)> {
    let buildings: Vec<(f32, f32)> = frame
        .owned()
        .iter()
        .filter(|e| e.kind.is_building())
        .map(|e| e.position)
        .collect();
    let near: Vec<&&AiEntity> = enemies
        .iter()
        .filter(|e| {
            buildings
                .iter()
                .any(|b| dist(*b, e.position) <= BASE_THREAT_TILES * tile)
        })
        .collect();
    let first = near.first()?;
    let total: f32 = near.iter().map(|e| power(e)).sum();
    Some((first.position, total))
}

/// Prefer visible or uncleared remembered enemy buildings, with bases first. Current sight
/// overrides a cleared location so rebuilt bases can be attacked. Fall back to the enemy start
/// or the nearest unexplored base site.
pub(super) fn pick_target(
    frame: &AiFrame,
    census: &Census,
    from: (f32, f32),
    cleared: &[(f32, f32)],
) -> Option<(f32, f32)> {
    let tile = census.tile;
    let fresh = |p: &(f32, f32)| cleared.iter().all(|c| dist(*c, *p) > 8.0 * tile);
    let enemy_ids: BTreeSet<u32> = frame
        .players()
        .iter()
        .filter(|p| p.team_id != frame.team_id())
        .map(|p| p.id)
        .collect();
    let mut known: Vec<((f32, f32), bool)> = frame
        .visible_enemies()
        .iter()
        .filter(|e| e.kind.is_building())
        .map(|e| (e.position, e.kind == NEXUS))
        .chain(
            frame
                .remembered_contacts()
                .iter()
                .filter(|c| {
                    enemy_ids.contains(&c.owner) && c.kind.is_building() && fresh(&c.position)
                })
                .map(|c| (c.position, c.kind == NEXUS)),
        )
        .collect();
    // Bases first, nearest first.
    known.sort_by(|a, b| {
        b.1.cmp(&a.1)
            .then_with(|| dist(a.0, from).total_cmp(&dist(b.0, from)))
    });
    if let Some((p, _)) = known.first() {
        return Some(*p);
    }
    if let Some(start) = census.enemy_start.filter(|p| fresh(p)) {
        return Some(start);
    }
    frame
        .base_sites()
        .iter()
        .map(|s| s.position)
        .filter(|p| fresh(p) && dist(*p, census.home) > 20.0 * tile)
        .min_by(|a, b| dist(*a, from).total_cmp(&dist(*b, from)))
}

fn is_adept(kind: EntityKind) -> bool {
    matches!(
        kind,
        EntityKind::MagicAdept | EntityKind::WarAdept | EntityKind::WindAdept
    )
}
