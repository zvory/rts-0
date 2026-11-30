//! Build order: the shared opening, then the Magic-first branch through the late game.
//!
//! Opening (soupman, 9 replays): Portal placed at once and done at about 0:20; Novices from the
//! Portal; Pavilion as soon as the Portal is up and 100 Steel / 25 Oil are in hand (about 0:35,
//! done 0:54); first Dao researched the moment the Pavilion finishes (done about 1:20).
//!
//! Magic branch (soupman's Magic-first games, his long ones 556 and 557 for the late game):
//! - Magic Adepts on repeat once Dao of Magic is done; the natural Nexus after the third Adept;
//! - after the natural, one more Nexus every 2 minutes (3, 4, 5 bases and on, up to eight) while
//!   the army can hold one more base (556: 3 at 4:00, 4 at 6:00, 5 at 8:00);
//! - Portals keep up with income (soupman banked 3,000 Steel / 4,700 Oil on three Portals at
//!   12:00; we do not copy that), see `production.rs`;
//! - spare Steel buys Novices for a Tournament Grounds, four Novices for one free Adept (540, 557);
//! - production pauses only to save for a Nexus (45 s at most) or a Dao (as long as it takes).
use std::collections::{BTreeMap, BTreeSet};

use super::{alive, armed_enemy, dist, is_fighter, power, toward, Census, NEXUS, SERF};
use crate::sdk::{
    AiActions, AiBaseSiteId, AiCompletion, AiEntity, AiEntityState, AiFrame, AiRulebook, AiTerrain,
    EntityKind, KnownBuildSite, KnownBuildSiteExclusions, WorldQueries,
};

mod production;

const PORTAL: EntityKind = EntityKind::Portal;
const PAVILION: EntityKind = EntityKind::ThreeDaoPavilion;
const GROUNDS: EntityKind = EntityKind::TournamentGrounds;
const LIBRARY: EntityKind = EntityKind::TechniqueLibrary;

/// The natural Nexus goes down after this many Adepts...
const NATURAL_AFTER_ADEPTS: usize = 3;
/// ...or at this time, whichever comes first.
const NATURAL_BY_SECONDS: u32 = 150;
/// The third Nexus is due this long after the natural was ordered (~4:00, before the first Tank
/// and the Dao of War take the Oil; 120 s here put it at ~4:56 and cost games), each later one
/// this long after the last was ordered (a lost Nexus is replaced at once)...
const THIRD_AFTER_NATURAL_SECONDS: u32 = 90;
const EXPAND_EVERY_SECONDS: u32 = 120;
/// ...and goes down only while the army can hold one more base: this many Adepts for every base
/// we would hold (6 for the third, 8 for the fourth, 10 for the fifth)...
const DEFEND_ADEPTS_PER_BASE: usize = 2;
/// ...at least as strong as the enemy army seen in the last minute...
const DEFEND_EDGE: f32 = 1.0;
/// ...and no attack on our bases right now (armed enemies this close to our buildings, with more
/// fighting value than a lone scout).
const DEFEND_THREAT_TILES: f32 = 14.0;
const DEFEND_THREAT_POWER: f32 = 2.0;
const MAX_NEXUSES: usize = 8;
/// A Nexus order that is neither walking nor placed after this long never landed.
const NEXUS_ORDER_GRACE_TICKS: u32 = rts_rules::balance::TICK_HZ * 3;
const MAX_PORTALS: usize = 10;
/// An extractor brings 90 a minute.
const EXTRACTOR_PER_MINUTE: f32 = 90.0;
/// A Tournament Grounds once this much Steel piles up after 5:00.
const GROUNDS_SECONDS: u32 = 300;
const GROUNDS_STEEL: u32 = 700;
/// Stop pausing production for a Nexus that still is not affordable after this long, then try
/// again after this long producing...
const SAVE_TIMEOUT_TICKS: u32 = rts_rules::balance::TICK_HZ * 45;
const SAVE_RETRY_TICKS: u32 = rts_rules::balance::TICK_HZ * 30;
/// ...unless the bank, filling as fast as it has since the save began, covers the Nexus within
/// this long; never past the cap. Late on, the mined-out main leaves ~700 Steel a minute, so 600
/// Steel from an empty bank takes ~50 s: a flat 45 s gave up just short and Portals spent it
/// (traces: base 5 due and defended, Steel 81 -> 497 in 35 s, released, repeated, never built).
const SAVE_FINISH_TICKS: u32 = rts_rules::balance::TICK_HZ * 30;
const SAVE_MAX_TICKS: u32 = rts_rules::balance::TICK_HZ * 90;
/// A second Serf from 5:00, so one dead Serf never stops construction.
const SECOND_SERF_SECONDS: u32 = 300;
/// A Shop once Oil piles up after 6:00: its items are the only Oil-only purchase.
const SHOP: EntityKind = EntityKind::Shop;
const SHOP_SECONDS: u32 = 360;
const SHOP_OIL: u32 = 450;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Saving {
    Nexus,
    /// A Nexus order is walking to its site; it pays on arrival, so keep the bank.
    NexusWalk,
    /// A Dao or the Shield technique: worth any wait, since Oil always comes in.
    Research(rts_rules::faction::UpgradeKind),
}

#[derive(Default)]
pub(super) struct Builder {
    exclusions: KnownBuildSiteExclusions,
    /// Serf -> the footprint it was last sent to build.
    last_builds: BTreeMap<u32, (EntityKind, u32, u32)>,
    failed_sites: usize,
    /// Portal -> the unit it repeats.
    repeats: BTreeMap<u32, EntityKind>,
    /// Portal -> its current rally point.
    rallies: BTreeMap<u32, (f32, f32)>,
    /// What production is saving for this decision.
    saving: Option<Saving>,
    /// When the current Nexus save began; survives one-decision gaps and restarts after a
    /// round of production (`SAVE_TIMEOUT_TICKS` paused, then `SAVE_RETRY_TICKS` producing).
    nexus_save_since: Option<u32>,
    /// The bank (Steel, Oil) when the current Nexus save began, and when the save gave up (Portals
    /// produce for `SAVE_RETRY_TICKS`, then it starts over).
    nexus_save_bank: (u32, u32),
    nexus_save_released: Option<u32>,
    /// The War Portal nudge (-1, 0, +1), and when it was decided.
    war_nudge: Option<(i64, u32)>,
    /// Whether one Portal makes Novices for the Tournament Grounds.
    novice_portal: bool,
    /// Novices sent into the Grounds, and when.
    entering: BTreeMap<u32, u32>,
    /// Novices on their way into the Grounds -> where they last moved half a tile,
    /// and when; and the Novices whose walk stalled and were stopped for good.
    entry_progress: BTreeMap<u32, ((f32, f32), u32)>,
    entry_stopped: std::collections::BTreeSet<u32>,
    /// Shop items bought, by recipient, and when (deliveries in flight are not in the frame).
    bought: BTreeMap<(u32, rts_rules::faction::AbilityKind), u32>,
    /// When the last Nexus was ordered, and the most Nexuses we have held.
    last_nexus_order: Option<u32>,
    most_nexuses: usize,
    /// The Nexus count when the last Nexus order went out, and the order time before it: an
    /// order that never lands (the game rejects the footprint, or the Serf dies on the way)
    /// gives its 2-minute slot back, so the next footprint is tried at once.
    nexus_order_pending: Option<(usize, Option<u32>)>,
}

impl Builder {
    pub(super) fn step(
        &mut self,
        frame: &AiFrame,
        census: &Census,
        rules: AiRulebook,
        actions: &mut AiActions,
    ) {
        self.replace_serfs(frame, census, actions);
        let research = self.research(frame, census, actions);
        self.most_nexuses = self.most_nexuses.max(census.count(NEXUS));
        let nexus_walking = nexus_order_walking(frame, rules);
        if let Some((count_then, before)) = self.nexus_order_pending {
            let since = census
                .tick
                .saturating_sub(self.last_nexus_order.unwrap_or(census.tick));
            if census.count(NEXUS) > count_then {
                self.nexus_order_pending = None;
            } else if !nexus_walking && since >= NEXUS_ORDER_GRACE_TICKS {
                self.last_nexus_order = before;
                self.nexus_order_pending = None;
            }
        }
        let gate = self.expansion_gate(frame, census, nexus_walking);
        let mut next = next_building(frame, census, gate);
        // A Nexus with nowhere to go must not hold up the rest of the build.
        let mut nexus_site = None;
        if next == Some(NEXUS) {
            let queries = WorldQueries::new(frame);
            nexus_site = expansion_site(frame, census, &queries, &self.exclusions);
            if nexus_site.is_none() {
                let no_site = ExpansionGate {
                    site: false,
                    ..gate
                };
                next = next_building(frame, census, no_site);
            }
        }
        let construction = self.construct(frame, census, rules, actions, next, nexus_site);
        // An order not yet seen walking may have been rejected: keep the bank for the retry.
        let walking = nexus_walking
            || construction == Some(Saving::NexusWalk)
            || self.nexus_order_pending.is_some();
        self.saving = research.or(if walking {
            Some(Saving::NexusWalk)
        } else {
            construction
        });
        if walking {
            self.nexus_save_since = None;
            self.nexus_save_released = None;
        } else if self.saving == Some(Saving::Nexus) {
            let bank = frame.economy();
            let bank = (bank.steel, bank.oil);
            let since = match self.nexus_save_since {
                Some(since) => since,
                None => self.start_nexus_save(census.tick, bank),
            };
            match self.nexus_save_released {
                Some(at) => {
                    if census.tick.saturating_sub(at) >= SAVE_RETRY_TICKS {
                        self.start_nexus_save(census.tick, bank);
                    }
                }
                None => {
                    let elapsed = census.tick.saturating_sub(since);
                    if elapsed >= SAVE_TIMEOUT_TICKS
                        && (elapsed >= SAVE_MAX_TICKS || !self.save_on_track(bank, elapsed))
                    {
                        self.nexus_save_released = Some(census.tick);
                    }
                }
            }
        }
        self.portals(frame, census, actions);
        self.feed_grounds(frame, census, actions);
        self.shop(frame, census, actions);
        production::choose_novice_daos(frame, census, actions);
    }

    /// How many of `portals` Portals stop to save. A Dao stops them all for as long as it takes
    /// (Oil always comes in). A Nexus stops them all for the first expansion, and for later ones
    /// until the bank covers its price; after that later ones leave about half the
    /// income-matched production running, so the army keeps growing. A Nexus save gives up after
    /// 45 s (up to 90 s while the bank would cover it within 30 s) and tries again after 30 s of
    /// production. While the Serf walks to a paid Nexus site, Portals keep going
    /// as long as the bank still covers the Nexus and one more Adept.
    fn paused_portals(&self, frame: &AiFrame, census: &Census, portals: usize) -> usize {
        // Later Nexuses leave about half the income-matched production running, so the bank
        // fills at about half the income, but only once the bank already covers the Nexus:
        // until then every Portal stops, or Adepts eat the Oil as it comes in and the Nexus's
        // 135 Oil never builds up (probe games: third Nexus 1:45-2:45 late).
        let (nexus_steel, nexus_oil) = rts_rules::economy::cost(NEXUS);
        let bank = frame.economy();
        let short = bank.steel < nexus_steel || bank.oil < nexus_oil;
        let share = if census.count(NEXUS) < 2 || short {
            portals
        } else {
            let keep = (income_portals(census) * 0.5).round() as usize;
            portals - keep.min(portals)
        };
        match self.saving {
            None => 0,
            Some(Saving::Research(_)) => portals,
            Some(Saving::Nexus) => {
                if self.nexus_save_released.is_none() {
                    share
                } else {
                    0
                }
            }
            Some(Saving::NexusWalk) => {
                let (steel, oil) = rts_rules::economy::cost(NEXUS);
                let (adept_steel, adept_oil) = rts_rules::economy::cost(EntityKind::MagicAdept);
                let bank = frame.economy();
                if bank.steel >= steel + adept_steel && bank.oil >= oil + adept_oil {
                    0
                } else {
                    share
                }
            }
        }
    }

    fn start_nexus_save(&mut self, tick: u32, bank: (u32, u32)) -> u32 {
        self.nexus_save_since = Some(tick);
        self.nexus_save_bank = bank;
        self.nexus_save_released = None;
        tick
    }

    /// Whether the bank, filling at its rate since the save began, covers the Nexus within
    /// `SAVE_FINISH_TICKS`.
    fn save_on_track(&self, bank: (u32, u32), elapsed: u32) -> bool {
        let (steel, oil) = rts_rules::economy::cost(NEXUS);
        let eta = |have: u32, start: u32, price: u32| {
            let need = price.saturating_sub(have) as f32;
            let gained = have as f32 - start as f32;
            if need <= 0.0 {
                0.0
            } else if gained <= 0.0 {
                f32::INFINITY
            } else {
                need * elapsed as f32 / gained
            }
        };
        let steel_eta = eta(bank.0, self.nexus_save_bank.0, steel);
        let oil_eta = eta(bank.1, self.nexus_save_bank.1, oil);
        steel_eta.max(oil_eta) <= SAVE_FINISH_TICKS as f32
    }

    /// One Serf builds everything until 5:00, then two, so a dead Serf never stops the build;
    /// train a replacement at once.
    fn replace_serfs(&self, frame: &AiFrame, census: &Census, actions: &mut AiActions) {
        let wanted = if census.seconds() >= SECOND_SERF_SECONDS {
            2
        } else {
            1
        };
        if census.count(SERF) + census.training(SERF) >= wanted {
            return;
        }
        if let Some(nexus) = frame.owned().iter().find(|e| e.kind == NEXUS && idle(e)) {
            let _ = actions.train(&[nexus.id], SERF);
        }
    }

    /// Serf construction. Returns what production must save for: a Nexus we cannot afford yet,
    /// or one just ordered (it pays when the Serf arrives, and the order only shows up in the
    /// next frame's submitted builds).
    fn construct(
        &mut self,
        frame: &AiFrame,
        census: &Census,
        rules: AiRulebook,
        actions: &mut AiActions,
        next: Option<EntityKind>,
        nexus_site: Option<(u32, u32)>,
    ) -> Option<Saving> {
        let size = census.tile;
        let queries = WorldQueries::new(frame);
        // Free Serfs: alive, not building, and not walking to a submitted site.
        let free: Vec<&AiEntity> = frame
            .owned()
            .iter()
            .filter(|e| e.kind == SERF && e.health.current > 0)
            .filter(|e| e.state != AiEntityState::Build)
            .filter(|e| !frame.submitted_builds().iter().any(|b| b.worker_id == e.id))
            .collect();
        self.last_builds.retain(|id, _| {
            frame
                .owned()
                .iter()
                .any(|e| e.id == *id && e.health.current > 0)
        });
        for serf in &free {
            let Some((kind, x, y)) = self.last_builds.remove(&serf.id) else {
                continue;
            };
            // A rejected order must not keep picking the same footprint.
            let built = frame.owned().iter().any(|e| {
                e.kind == kind
                    && rules
                        .entity(kind)
                        .and_then(|r| r.footprint)
                        .is_some_and(|f| {
                            (e.position.0 / size - (x as f32 + f.width_tiles as f32 / 2.0)).abs()
                                < 0.1
                                && (e.position.1 / size - (y as f32 + f.height_tiles as f32 / 2.0))
                                    .abs()
                                    < 0.1
                        })
            });
            if !built {
                if let Some(tile) = queries.tile(x, y) {
                    self.exclusions.exclude(kind, tile);
                    self.failed_sites += 1;
                }
            }
        }
        if self.failed_sites >= 64 {
            self.exclusions = Default::default();
            self.failed_sites = 0;
        }
        let serf = free.first()?;
        // Finish anything left half-built before starting something new. Extractors are the
        // Nexus's own free jobs: never send a Serf to them.
        if let Some(building) = frame.owned().iter().find(|e| {
            rules.can_build(serf.kind, e.kind)
                && !e.kind.is_resource_extractor()
                && matches!(
                    e.completion,
                    AiCompletion::UnderConstruction {
                        active: Some(false),
                        ..
                    }
                )
        }) {
            if let Some(foot) = rules.entity(building.kind).and_then(|r| r.footprint) {
                let x = (building.position.0 / size - foot.width_tiles as f32 / 2.0 + 0.5).max(0.0)
                    as u32;
                let y = (building.position.1 / size - foot.height_tiles as f32 / 2.0 + 0.5).max(0.0)
                    as u32;
                let _ = actions.resume_build(&[serf.id], building.kind, x, y);
            }
            return None;
        }
        let kind = next?;
        let cost = rules.cost(kind)?;
        // The Nexus site is found first: never pause production for a Nexus that has nowhere to go.
        if kind == NEXUS && nexus_site.is_none() {
            return None;
        }
        let budget = actions.remaining_budget();
        if budget.steel < cost.steel || budget.oil < cost.oil {
            return (kind == NEXUS).then_some(Saving::Nexus);
        }
        let site = if kind == NEXUS {
            nexus_site
        } else {
            let anchor = match census.enemy_start {
                Some(enemy) => toward(census.home, enemy, 6.0 * size),
                None => census.home,
            };
            let start = queries
                .world_point(anchor.0, anchor.1)
                .and_then(|p| queries.world_to_tile(p));
            start.and_then(|tile| {
                let map = frame.map();
                crate::ai_shared::find_build_spot_near_start_with(
                    map.width,
                    map.height,
                    tile.as_tuple(),
                    kind,
                    crate::ai_shared::BuildSearch {
                        max_radius: SPACED_SEARCH_TILES,
                        ..Default::default()
                    },
                    &BTreeSet::new(),
                    |x, y| {
                        queries.tile(x, y).is_some_and(|t| {
                            queries.known_build_site_with_access(kind, t, &self.exclusions)
                                == KnownBuildSite::NoKnownConflict
                        }) && adept_lanes(frame, kind, x, y)
                    },
                )
            })
        };
        if let Some((x, y)) = site {
            if actions.paid_build(&[serf.id], kind, x, y).is_ok() {
                self.last_builds.insert(serf.id, (kind, x, y));
                if kind == NEXUS {
                    self.nexus_order_pending = Some((census.count(NEXUS), self.last_nexus_order));
                    self.last_nexus_order = Some(census.tick);
                }
                return (kind == NEXUS).then_some(Saving::NexusWalk);
            }
        }
        None
    }
}

/// Clear tiles kept around a new building (own buildings other than extractors, and
/// rock, water or the map edge). Adepts' bodies (26 px on 32 px tiles) count as one tile of
/// radius in the game's path grid, so they need lanes three tiles wide: gaps of one or two tiles
/// sealed pockets of the main (Classic: 14 Adepts, 50 power, stuck at home at 12:00; Vintage:
/// Adepts boxed in from 6:26 on). Searched this far from the anchor.
const ADEPT_LANE_TILES: i64 = 3;
const SPACED_SEARCH_TILES: i32 = 30;

/// Whether a `kind` footprint at tile (`x`, `y`) leaves `ADEPT_LANE_TILES` of open ground to
/// every own building (extractors aside), rock, water and the map edge.
fn adept_lanes(frame: &AiFrame, kind: EntityKind, x: u32, y: u32) -> bool {
    let Some(stats) = rts_rules::balance::building_stats(kind) else {
        return false;
    };
    let map = frame.map();
    let size = map.tile_size as f32;
    let gap = ADEPT_LANE_TILES;
    let (left, top) = (i64::from(x), i64::from(y));
    let (right, bottom) = (
        left + i64::from(stats.foot_w),
        top + i64::from(stats.foot_h),
    );
    let crowded = frame.owned().iter().any(|e| {
        if !e.kind.is_building() || e.kind.is_resource_extractor() {
            return false;
        }
        let Some(o) = rts_rules::balance::building_stats(e.kind) else {
            return false;
        };
        let ox = (e.position.0 / size - o.foot_w as f32 / 2.0).round() as i64;
        let oy = (e.position.1 / size - o.foot_h as f32 / 2.0).round() as i64;
        !(left >= ox + i64::from(o.foot_w) + gap
            || ox >= right + gap
            || top >= oy + i64::from(o.foot_h) + gap
            || oy >= bottom + gap)
    });
    if crowded {
        return false;
    }
    for ty in top - gap..bottom + gap {
        for tx in left - gap..right + gap {
            if tx < 0 || ty < 0 || tx >= i64::from(map.width) || ty >= i64::from(map.height) {
                return false;
            }
            let (ux, uy) = (tx as u32, ty as u32);
            let open = map
                .terrain
                .get((uy * map.width + ux) as usize)
                .is_some_and(|t| {
                    !matches!(
                        t,
                        AiTerrain::Rock | AiTerrain::Water | AiTerrain::Unknown(_)
                    )
                });
            if !open || map.unwalkable_tiles.contains(&(ux, uy)) {
                return false;
            }
        }
    }
    true
}

/// What the Serf builds next.
fn next_building(frame: &AiFrame, census: &Census, gate: ExpansionGate) -> Option<EntityKind> {
    let complete = |kind: EntityKind| {
        frame
            .owned()
            .iter()
            .filter(|e| e.kind == kind && e.completion == AiCompletion::Complete)
            .count()
    };
    // Buildings, counting sites a Serf is walking to, so a second Serf does not double up.
    let count = |kind: EntityKind| {
        census.count(kind)
            + frame
                .submitted_builds()
                .iter()
                .filter(|b| b.kind == kind)
                .count()
    };
    let portals = count(PORTAL);
    let nexuses = count(NEXUS);
    let adepts = census.adepts()
        + census.training(EntityKind::MagicAdept)
        + census.training(EntityKind::WarAdept)
        + census.training(EntityKind::WindAdept);
    let seconds = census.seconds();
    let steel = frame.economy().steel;
    if portals == 0 {
        return Some(PORTAL);
    }
    if count(PAVILION) == 0 {
        return (complete(PORTAL) > 0).then_some(PAVILION);
    }
    // The Technique Library once the first Dao is paid: Shield is researched there.
    if count(LIBRARY) == 0 && census.has_or_researching(super::FIRST_DAO.research()) {
        return Some(LIBRARY);
    }
    if census.daos_done.is_empty() && census.daos_researching.is_empty() {
        return None;
    }
    if nexuses < 2 && gate.site {
        return (adepts >= NATURAL_AFTER_ADEPTS || seconds >= NATURAL_BY_SECONDS).then_some(NEXUS);
    }
    if portals < 2 {
        return Some(PORTAL);
    }
    // One Nexus at a time, every 2 minutes, while the army can hold it.
    if gate.site
        && gate.due
        && gate.defended
        && (2..MAX_NEXUSES).contains(&nexuses)
        && complete(NEXUS) == nexuses
    {
        return Some(NEXUS);
    }
    if portals < portal_target(frame, census) {
        return Some(PORTAL);
    }
    if count(GROUNDS) == 0 && seconds >= GROUNDS_SECONDS && steel >= GROUNDS_STEEL && portals >= 3 {
        return Some(GROUNDS);
    }
    if count(SHOP) == 0 && seconds >= SHOP_SECONDS && frame.economy().oil >= SHOP_OIL {
        return Some(SHOP);
    }
    None
}

/// Whether a Nexus past the natural may go down now.
#[derive(Clone, Copy, Debug)]
struct ExpansionGate {
    /// A free base site with a legal footprint is known (assumed until checked).
    site: bool,
    /// Two minutes since the last Nexus order, or a Nexus was lost.
    due: bool,
    /// The army can hold one more base.
    defended: bool,
}

impl Builder {
    fn expansion_gate(&self, frame: &AiFrame, census: &Census, walking: bool) -> ExpansionGate {
        let nexuses = census.count(NEXUS);
        let seconds = if nexuses == 2 {
            THIRD_AFTER_NATURAL_SECONDS
        } else {
            EXPAND_EVERY_SECONDS
        };
        let every = seconds * rts_rules::balance::TICK_HZ;
        // One Nexus order at a time: a second Serf must not start another while one walks.
        let due = !walking
            && (nexuses < self.most_nexuses
                || self
                    .last_nexus_order
                    .is_none_or(|at| census.tick.saturating_sub(at) >= every));
        let tile = census.tile;
        let ours: f32 = frame
            .owned()
            .iter()
            .filter(|e| is_fighter(e.kind) && alive(e))
            .filter(|e| !(census.grounds_ready && e.kind == super::NOVICE))
            .map(power)
            .sum();
        let buildings: Vec<(f32, f32)> = frame
            .owned()
            .iter()
            .filter(|e| e.kind.is_building())
            .map(|e| e.position)
            .collect();
        let threat: f32 = frame
            .visible_enemies()
            .iter()
            .filter(|e| armed_enemy(e))
            .filter(|e| {
                buildings
                    .iter()
                    .any(|b| dist(*b, e.position) <= DEFEND_THREAT_TILES * tile)
            })
            .map(power)
            .sum();
        let defended = threat < DEFEND_THREAT_POWER
            && census.adepts() >= DEFEND_ADEPTS_PER_BASE * (nexuses + 1)
            && ours >= census.enemy.power * DEFEND_EDGE;
        ExpansionGate {
            site: true,
            due,
            defended,
        }
    }
}

/// Enough Portals to spend the extractors' income on Adepts, plus one to burn the bank, plus
/// one more while Steel and Oil pile up. At least two once the natural is down.
fn portal_target(frame: &AiFrame, census: &Census) -> usize {
    let floating = frame.economy().steel >= 600 && frame.economy().oil >= 200;
    (income_portals(census).ceil() as usize + 1 + usize::from(floating)).clamp(2, MAX_PORTALS)
}

/// How many Portals repeating Adepts the extractors pay for (by the scarcer of Steel and Oil).
fn income_portals(census: &Census) -> f32 {
    // One Portal repeating Magic Adepts spends their price once per build time.
    let (steel, oil) = rts_rules::economy::cost(EntityKind::MagicAdept);
    let build_ticks = rts_rules::balance::unit_stats(EntityKind::MagicAdept)
        .map_or(300, |s| s.build_ticks)
        .max(1);
    let per_minute = (rts_rules::balance::TICK_HZ * 60) as f32 / build_ticks as f32;
    let by_steel = census.count(EntityKind::SteelMine) as f32 * EXTRACTOR_PER_MINUTE
        / (steel as f32 * per_minute).max(1.0);
    let by_oil = census.count(EntityKind::PumpJack) as f32 * EXTRACTOR_PER_MINUTE
        / (oil as f32 * per_minute).max(1.0);
    by_steel.min(by_oil)
}

/// The nearest free base site (by ground distance from the main) that has a legal Nexus
/// footprint, and that footprint. A site with no legal footprint (some hand-placed naturals) is
/// skipped for the next one.
fn expansion_site(
    frame: &AiFrame,
    census: &Census,
    queries: &WorldQueries<'_>,
    exclusions: &KnownBuildSiteExclusions,
) -> Option<(u32, u32)> {
    queries
        .ranked_bases(frame.player_id())
        .into_iter()
        .filter(|b| b.distance_from_main.is_some())
        .filter(|b| !matches!(b.site.id, AiBaseSiteId::Start(id) if id != frame.player_id()))
        .filter(|b| queries.known_base_depots(b.site.id).is_empty())
        .find_map(|b| nexus_footprint_at(frame, census, queries, exclusions, b.site.position))
}

fn nexus_footprint_at(
    frame: &AiFrame,
    census: &Census,
    queries: &WorldQueries<'_>,
    exclusions: &KnownBuildSiteExclusions,
    site: (f32, f32),
) -> Option<(u32, u32)> {
    let size = census.tile;
    let rules = AiRulebook::for_frame(frame)?;
    let foot = rules.entity(NEXUS).and_then(|r| r.footprint)?;
    let center_tile = ((site.0 / size) as i32, (site.1 / size) as i32);
    let mut candidates = Vec::new();
    for dy in -12i32..=12 {
        for dx in -12i32..=12 {
            let (x, y) = (center_tile.0 + dx, center_tile.1 + dy);
            let (Ok(x), Ok(y)) = (u32::try_from(x), u32::try_from(y)) else {
                continue;
            };
            let center = (
                (x as f32 + foot.width_tiles as f32 / 2.0) * size,
                (y as f32 + foot.height_tiles as f32 / 2.0) * size,
            );
            if dist(center, site) > 12.0 * size {
                continue;
            }
            // Keep the Nexus tied to this landmark, not a neighbouring base.
            if frame
                .base_sites()
                .iter()
                .min_by(|a, b| dist(a.position, center).total_cmp(&dist(b.position, center)))
                .is_some_and(|nearest| nearest.position != site)
            {
                continue;
            }
            let Some(tile) = queries.tile(x, y) else {
                continue;
            };
            if queries.known_build_site(NEXUS, tile, exclusions) == KnownBuildSite::NoKnownConflict
            {
                candidates.push((dist(center, site), x, y));
            }
        }
    }
    candidates.sort_by(|a, b| {
        a.0.total_cmp(&b.0)
            .then_with(|| (a.1, a.2).cmp(&(b.1, b.2)))
    });
    candidates.first().map(|&(_, x, y)| (x, y))
}

/// A paid Nexus order whose Serf has not reached the site yet (no scaffold there).
fn nexus_order_walking(frame: &AiFrame, rules: AiRulebook) -> bool {
    let Some(foot) = rules.entity(NEXUS).and_then(|r| r.footprint) else {
        return false;
    };
    let size = frame.map().tile_size as f32;
    frame
        .submitted_builds()
        .iter()
        .filter(|b| b.kind == NEXUS)
        .any(|b| {
            let centre = (
                (b.tile_x as f32 + foot.width_tiles as f32 / 2.0) * size,
                (b.tile_y as f32 + foot.height_tiles as f32 / 2.0) * size,
            );
            !frame
                .owned()
                .iter()
                .any(|e| e.kind == NEXUS && dist(e.position, centre) < size)
        })
}

fn idle(e: &AiEntity) -> bool {
    e.completion == AiCompletion::Complete
        && e.production.is_some_and(|p| {
            p.queue_len == Some(0) && p.current_kind.is_none() && p.current_upgrade.is_none()
        })
}

/// Units in a set that are still alive.
fn live_ids(frame: &AiFrame, kind: EntityKind) -> BTreeSet<u32> {
    frame
        .owned()
        .iter()
        .filter(|e| e.kind == kind && e.health.current > 0)
        .map(|e| e.id)
        .collect()
}
