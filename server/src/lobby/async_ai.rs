use std::collections::BTreeMap;
use std::io;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError};
use std::sync::{Arc, Mutex};
use std::thread::{self, Thread};
use std::time::Instant;

use cpu_time::ThreadTime;
use rts_ai::{sdk::AiResourceTotals, AiAlivePolicy, AiController, AiThinkContext};
use rts_rules::EntityKind;
use rts_sim::game::{replay::ChatLogEntry, Game, SimCommand, WorkerRetreatObservation};

use super::live_tick::live_ai_alive_policy;
use super::projection::ai_observation_snapshot;
use crate::protocol::{Snapshot, StartPayload};

pub(super) struct AsyncAi {
    workers: Vec<AiWorker>,
    stats: AsyncAiStats,
    policy: AiAlivePolicy,
    opening_holds: u32,
}

/// What a worker needs to analyze the map before the match clock starts.
#[derive(Clone)]
struct Setup {
    start: Arc<StartPayload>,
    match_seed: u32,
}

struct Observation {
    start: Arc<StartPayload>,
    snapshot: Snapshot,
    alive_players: Arc<[u32]>,
    match_seed: u32,
    mined: AiResourceTotals,
    known_losses: BTreeMap<u32, BTreeMap<EntityKind, u32>>,
    retreat: WorkerRetreatObservation,
}

struct Completed {
    observed_tick: u32,
    commands: Vec<SimCommand>,
    chat: Vec<ChatLogEntry>,
}

#[derive(Default)]
struct Inbox {
    state: Mutex<InboxState>,
    closed: AtomicBool,
    /// Set once the worker's one-time map analysis is done.
    prepared: AtomicBool,
    think_ns: AtomicU64,
    clock_fallbacks: AtomicU64,
    observations_discarded_budget: AtomicU64,
}

#[derive(Default)]
struct InboxState {
    latest: Option<Observation>,
    budget: CpuBudget,
}

// Four bots earn 8 ms of CPU time per 33 ms of simulation time. Banking four ticks
// allows a short strategic turn to use idle credit from cheaper observations.
const CPU_NS_PER_TICK: i64 = 2_000_000;
const CPU_CREDIT_CAP_NS: i64 = 4 * CPU_NS_PER_TICK;
/// The most ticks bot thinking may cost at the start of a match: how long the match waits at tick
/// zero for map analysis, and how long CPU debt may keep a bot from acting during the opening.
const OPENING_THINK_CAP_TICKS: u32 = 10;
/// CPU debt is capped until this tick (10 seconds), so all starts open at the same time.
const OPENING_TICKS: u32 = 300;

struct CpuBudget {
    credit_ns: i64,
    refill_tick: u32,
}

impl Default for CpuBudget {
    fn default() -> Self {
        Self {
            credit_ns: CPU_NS_PER_TICK,
            refill_tick: 0,
        }
    }
}

impl CpuBudget {
    fn refill(&mut self, tick: u32) {
        let earned = i64::from(tick.saturating_sub(self.refill_tick)) * CPU_NS_PER_TICK;
        self.credit_ns = self.credit_ns.saturating_add(earned).min(CPU_CREDIT_CAP_NS);
        self.refill_tick = tick;
    }

    fn charge(&mut self, cost_ns: i64) {
        self.credit_ns = self.credit_ns.saturating_sub(cost_ns);
        if self.refill_tick < OPENING_TICKS {
            // One nanosecond short of the full debt: credit is positive again on the capping tick.
            let floor = 1 - i64::from(OPENING_THINK_CAP_TICKS) * CPU_NS_PER_TICK;
            self.credit_ns = self.credit_ns.max(floor);
        }
    }

    fn can_observe(&self) -> bool {
        self.credit_ns > 0
    }
}

impl Inbox {
    fn charge(&self, think_ns: u64) {
        let Ok(mut state) = self.state.lock() else {
            return;
        };
        let cost = i64::try_from(think_ns).unwrap_or(i64::MAX);
        state.budget.charge(cost);
        let discarded = if state.budget.can_observe() {
            None
        } else {
            state.latest.take()
        };
        drop(state);
        self.observations_discarded_budget
            .fetch_add(u64::from(discarded.is_some()), Ordering::Relaxed);
        drop(discarded);
        self.think_ns.fetch_add(think_ns, Ordering::Relaxed);
    }
}

struct AiWorker {
    player_id: u32,
    #[cfg(test)]
    profile_id: &'static str,
    inbox: Arc<Inbox>,
    thread: Thread,
    completed: Receiver<Completed>,
    disconnected: bool,
}

impl AiWorker {
    fn start(controller: AiController, setup: Setup) -> io::Result<Self> {
        let player_id = controller.player_id();
        #[cfg(test)]
        let profile_id = controller.profile_id();
        let (sender, completed) = mpsc::sync_channel(1);
        let inbox = Arc::new(Inbox::default());
        let compute_inbox = inbox.clone();
        let handle = thread::Builder::new()
            .name(format!("rts-ai-{player_id}"))
            .spawn(move || run_worker(controller, setup, compute_inbox, sender))?;
        // Closing the inbox and receiver wakes idle and backpressured workers. In-flight work can
        // finish on its own thread, without delaying teardown or a new match on the room task.
        Ok(Self {
            player_id,
            #[cfg(test)]
            profile_id,
            inbox,
            thread: handle.thread().clone(),
            completed,
            disconnected: false,
        })
    }

    fn observe(&self, tick: u32, stats: &mut AsyncAiStats, capture: impl FnOnce() -> Observation) {
        let Ok(mut state) = self.inbox.state.try_lock() else {
            stats.publish_contention += 1;
            return;
        };
        state.budget.refill(tick);
        if !state.budget.can_observe() {
            stats.observations_skipped_budget += 1;
            return;
        }
        let replaced = state.latest.replace(capture());
        drop(state);
        stats.observations_published += 1;
        stats.observations_replaced += u64::from(replaced.is_some());
        self.thread.unpark();
    }
}

impl Drop for AiWorker {
    fn drop(&mut self) {
        self.inbox.closed.store(true, Ordering::Release);
        self.thread.unpark();
    }
}

fn run_worker(
    mut controller: AiController,
    setup: Setup,
    inbox: Arc<Inbox>,
    sender: SyncSender<Completed>,
) {
    // The map analysis costs far more than the CPU bank. Charged to it, the analysis held back the
    // first orders of whichever seats ran it before their first decision was due.
    controller.prepare(setup.match_seed, &setup.start);
    drop(setup);
    inbox.prepared.store(true, Ordering::Release);
    let mut previous_tick = None;
    while !inbox.closed.load(Ordering::Acquire) {
        let observation = match inbox.state.lock() {
            Ok(mut state) => state.latest.take(),
            Err(_) => return,
        };
        let Some(observation) = observation else {
            thread::park();
            continue;
        };
        let think_start = Instant::now();
        let cpu_start = ThreadTime::try_now().ok();
        let (observed_tick, commands) = {
            let Observation {
                start,
                snapshot,
                alive_players,
                match_seed,
                mined,
                known_losses,
                retreat,
            } = observation;
            let commands = controller.think_latest(
                AiThinkContext {
                    own_lifetime_mined: mined,
                    match_seed,
                    start: &start,
                    snapshot: &snapshot,
                    alive_player_ids: &alive_players,
                    known_losses,
                    retreat_commands: retreat.into_commands(),
                },
                previous_tick,
            );
            (snapshot.tick, commands)
        };
        previous_tick = Some(observed_tick);
        let chat = controller.take_chat_messages();
        let think_time = cpu_start
            .and_then(|start| start.try_elapsed().ok())
            .unwrap_or_else(|| {
                inbox.clock_fallbacks.fetch_add(1, Ordering::Relaxed);
                think_start.elapsed()
            });
        // Coarse thread clocks can read zero; a processed observation always counts.
        inbox.charge(
            u64::try_from(think_time.as_nanos())
                .unwrap_or(u64::MAX)
                .max(1),
        );
        if commands.is_empty() && chat.is_empty() {
            continue;
        }
        if sender
            .send(Completed {
                observed_tick,
                commands,
                chat,
            })
            .is_err()
        {
            return;
        }
    }
}

impl AsyncAi {
    /// Start the workers on their map analysis. Called when the match is prepared, so a countdown
    /// covers it; `observe` begins play at launch.
    pub(super) fn prepare(
        game: &Game,
        match_player_count: usize,
        bots: impl Iterator<Item = (u32, &'static str)>,
    ) -> io::Result<Option<Self>> {
        let controllers: Vec<_> = bots
            .map(|(id, profile_id)| {
                let profile_id = rts_ai::resolve_live_profile_id_for_match(profile_id);
                AiController::with_profile_id(id, profile_id)
            })
            .collect();
        if controllers.is_empty() {
            return Ok(None);
        }
        let policy = live_ai_alive_policy(match_player_count, controllers.len());
        Self::start(game, controllers, policy).map(Some)
    }

    pub(super) fn start(
        game: &Game,
        controllers: Vec<AiController>,
        policy: AiAlivePolicy,
    ) -> io::Result<Self> {
        let setup = Setup {
            start: Arc::new(game.start_payload()),
            match_seed: game.seed(),
        };
        let workers = controllers
            .into_iter()
            .map(|controller| AiWorker::start(controller, setup.clone()))
            .collect::<io::Result<_>>()?;
        Ok(Self {
            workers,
            stats: AsyncAiStats::default(),
            policy,
            opening_holds: 0,
        })
    }

    pub(super) fn is_prepared(&self) -> bool {
        self.workers
            .iter()
            .all(|worker| worker.disconnected || worker.inbox.prepared.load(Ordering::Acquire))
    }

    /// Whether the match should stay at tick zero this turn because a bot is still analyzing the
    /// map. Matches without a countdown need this; it gives up after `OPENING_THINK_CAP_TICKS`.
    pub(super) fn hold_opening(&mut self, tick: u32) -> bool {
        let hold = tick == 0 && self.opening_holds < OPENING_THINK_CAP_TICKS && !self.is_prepared();
        self.opening_holds += u32::from(hold);
        hold
    }

    #[cfg(test)]
    pub(super) fn profiles(&self) -> impl Iterator<Item = &'static str> + '_ {
        self.workers.iter().map(|worker| worker.profile_id)
    }

    /// Capture fog-filtered inputs after a committed tick, or once at launch for tick zero.
    pub(super) fn observe(&mut self, game: &Game) {
        if self.workers.iter().all(|worker| worker.disconnected) {
            return;
        }
        let alive_players: Arc<[u32]> = ai_alive_players(game, self.policy).into();
        let mut start: Option<Arc<StartPayload>> = None;
        let tick = game.tick_count();
        for worker in &self.workers {
            let player_id = worker.player_id;
            if worker.disconnected || !alive_players.contains(&player_id) {
                continue;
            }
            worker.observe(tick, &mut self.stats, || {
                let mined = game.lifetime_mined_for(player_id);
                Observation {
                    start: start
                        .get_or_insert_with(|| Arc::new(game.start_payload()))
                        .clone(),
                    snapshot: ai_observation_snapshot(game, player_id),
                    alive_players: alive_players.clone(),
                    match_seed: game.seed(),
                    mined: AiResourceTotals {
                        steel: mined.steel,
                        oil: mined.oil,
                    },
                    known_losses: game.known_losses_for(player_id),
                    retreat: game.worker_retreat_observation_for(player_id),
                }
            });
        }
    }

    /// Apply up to one completed batch per seat in stable seat order before the next game tick.
    pub(super) fn apply_ready(&mut self, game: &mut Game) -> Vec<ChatLogEntry> {
        let alive_players = ai_alive_players(game, self.policy);
        let current_tick = game.tick_count();
        let mut chat = Vec::new();
        for worker in &mut self.workers {
            if worker.disconnected {
                continue;
            }
            match worker.completed.try_recv() {
                Ok(batch) => {
                    self.stats.completed_batches += 1;
                    if !alive_players.contains(&worker.player_id) {
                        self.stats.batches_after_defeat += 1;
                        continue;
                    }
                    self.stats.record_commands(
                        current_tick
                            .saturating_add(1)
                            .saturating_sub(batch.observed_tick),
                        batch.commands.len() as u64,
                    );
                    for command in batch.commands {
                        game.enqueue(worker.player_id, command);
                    }
                    chat.extend(batch.chat.into_iter().map(|mut entry| {
                        // Replay chat is chronological even when workers finish out of order.
                        entry.tick = current_tick;
                        entry
                    }));
                }
                Err(TryRecvError::Empty) => {}
                Err(TryRecvError::Disconnected) => {
                    worker.disconnected = true;
                    crate::log_warn!(player_id = worker.player_id, "async AI worker disconnected");
                }
            }
        }
        chat
    }

    pub(super) fn log_summary(&self, room: &str, match_run_id: Option<&str>, tick: Option<u32>) {
        let stats = &self.stats;
        let think_us = self
            .workers
            .iter()
            .map(|worker| worker.inbox.think_ns.load(Ordering::Relaxed) / 1_000)
            .sum::<u64>();
        let clock_fallbacks = self
            .workers
            .iter()
            .map(|worker| worker.inbox.clock_fallbacks.load(Ordering::Relaxed))
            .sum::<u64>();
        let observations_discarded_budget = self
            .workers
            .iter()
            .map(|worker| {
                worker
                    .inbox
                    .observations_discarded_budget
                    .load(Ordering::Relaxed)
            })
            .sum::<u64>();
        crate::log_info!(
            event = "async_ai_summary",
            room,
            match_run_id = match_run_id.unwrap_or(""),
            tick = tick.unwrap_or_default(),
            finished = tick.is_none(),
            workers = self.workers.len(),
            cpu_budget_us_per_tick = CPU_NS_PER_TICK / 1_000,
            cpu_credit_cap_us = CPU_CREDIT_CAP_NS / 1_000,
            observations_published = stats.observations_published,
            observations_replaced = stats.observations_replaced,
            observations_skipped_budget = stats.observations_skipped_budget,
            observations_discarded_budget,
            publish_contention = stats.publish_contention,
            completed_batches = stats.completed_batches,
            batches_after_defeat = stats.batches_after_defeat,
            think_us,
            clock_fallbacks,
            commands_enqueued = stats.commands_enqueued,
            command_age_mean_ticks =
                stats.total_age_ticks as f64 / stats.commands_enqueued.max(1) as f64,
            command_age_p95_ticks = stats.age_p95(),
            command_age_max_ticks = stats.max_age_ticks,
            "async AI summary"
        );
    }
}

fn ai_alive_players(game: &Game, policy: AiAlivePolicy) -> Vec<u32> {
    match policy {
        AiAlivePolicy::Normal => game.alive_players(),
        AiAlivePolicy::StartingPrimaryBase => game.primary_base_alive_players(),
    }
}

const AGE_OVERFLOW: usize = 31;

#[derive(Default)]
struct AsyncAiStats {
    observations_published: u64,
    observations_replaced: u64,
    observations_skipped_budget: u64,
    publish_contention: u64,
    completed_batches: u64,
    batches_after_defeat: u64,
    commands_enqueued: u64,
    total_age_ticks: u64,
    max_age_ticks: u32,
    age_counts: [u64; AGE_OVERFLOW + 1],
}

impl AsyncAiStats {
    fn record_commands(&mut self, age: u32, count: u64) {
        if count == 0 {
            return;
        }
        self.commands_enqueued += count;
        self.total_age_ticks += u64::from(age) * count;
        self.max_age_ticks = self.max_age_ticks.max(age);
        self.age_counts[(age as usize).min(AGE_OVERFLOW)] += count;
    }

    fn age_p95(&self) -> u32 {
        let target = (self.commands_enqueued * 95).div_ceil(100);
        let mut count = 0;
        for (age, bucket) in self.age_counts.iter().enumerate() {
            count += bucket;
            if count >= target {
                return if age == AGE_OVERFLOW {
                    self.max_age_ticks
                } else {
                    age as u32
                };
            }
        }
        self.max_age_ticks
    }
}

#[cfg(test)]
mod tests;
