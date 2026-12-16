use std::collections::BTreeMap;
use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError};
use std::sync::{Arc, Mutex};
use std::thread::{self, Thread};
use std::time::Instant;

use rts_ai::{sdk::AiResourceTotals, AiAlivePolicy, AiController, AiThinkContext};
use rts_rules::EntityKind;
use rts_sim::game::{replay::ChatLogEntry, Game, SimCommand, WorkerRetreatObservation};

use super::projection::ai_observation_snapshot;
use crate::protocol::{Snapshot, StartPayload};

pub(super) struct AsyncAi {
    workers: Vec<AiWorker>,
    stats: AsyncAiStats,
    policy: AiAlivePolicy,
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
    think_us: u64,
}

#[derive(Default)]
struct Inbox {
    latest: Mutex<Option<Observation>>,
    closed: AtomicBool,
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
    fn start(controller: AiController) -> io::Result<Self> {
        let player_id = controller.player_id();
        #[cfg(test)]
        let profile_id = controller.profile_id();
        let (sender, completed) = mpsc::sync_channel(1);
        let inbox = Arc::new(Inbox::default());
        let compute_inbox = inbox.clone();
        let handle = thread::Builder::new()
            .name(format!("rts-ai-{player_id}"))
            .spawn(move || run_worker(controller, compute_inbox, sender))?;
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

    fn observe(&self, observation: Observation, stats: &mut AsyncAiStats) {
        let Ok(mut slot) = self.inbox.latest.try_lock() else {
            stats.publish_contention += 1;
            return;
        };
        let replaced = slot.replace(observation);
        drop(slot);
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

fn run_worker(mut controller: AiController, inbox: Arc<Inbox>, sender: SyncSender<Completed>) {
    let mut previous_tick = None;
    while !inbox.closed.load(Ordering::Acquire) {
        let observation = match inbox.latest.lock() {
            Ok(mut slot) => slot.take(),
            Err(_) => return,
        };
        let Some(observation) = observation else {
            thread::park();
            continue;
        };
        let observed_tick = observation.snapshot.tick;
        let think_start = Instant::now();
        let commands = controller.think_latest(
            AiThinkContext {
                own_lifetime_mined: observation.mined,
                match_seed: observation.match_seed,
                start: &observation.start,
                snapshot: &observation.snapshot,
                alive_player_ids: &observation.alive_players,
                known_losses: observation.known_losses,
                retreat_commands: observation.retreat.into_commands(),
            },
            previous_tick,
        );
        previous_tick = Some(observed_tick);
        let chat = controller.take_chat_messages();
        if commands.is_empty() && chat.is_empty() {
            continue;
        }
        if sender
            .send(Completed {
                observed_tick,
                commands,
                chat,
                think_us: u64::try_from(think_start.elapsed().as_micros()).unwrap_or(u64::MAX),
            })
            .is_err()
        {
            return;
        }
    }
}

impl AsyncAi {
    pub(super) fn enabled() -> bool {
        std::env::var("RTS_ASYNC_AI").as_deref() != Ok("0")
    }

    pub(super) fn configure(
        game: &Game,
        policy: AiAlivePolicy,
        controllers: impl Fn() -> Vec<AiController>,
    ) -> (Vec<AiController>, Option<Self>) {
        let synchronous = controllers();
        if synchronous.is_empty() || !Self::enabled() {
            return (synchronous, None);
        }
        match Self::start(synchronous, policy) {
            Ok(mut asynchronous) => {
                asynchronous.observe(game);
                (Vec::new(), Some(asynchronous))
            }
            Err(error) => {
                crate::log_warn!(%error, "async AI worker startup failed");
                (controllers(), None)
            }
        }
    }

    pub(super) fn start(controllers: Vec<AiController>, policy: AiAlivePolicy) -> io::Result<Self> {
        let workers = controllers
            .into_iter()
            .map(AiWorker::start)
            .collect::<io::Result<_>>()?;
        Ok(Self {
            workers,
            stats: AsyncAiStats::default(),
            policy,
        })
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
        let start = Arc::new(game.start_payload());
        for worker in &self.workers {
            let player_id = worker.player_id;
            if worker.disconnected || !alive_players.contains(&player_id) {
                continue;
            }
            let mined = game.lifetime_mined_for(player_id);
            worker.observe(
                Observation {
                    start: start.clone(),
                    snapshot: ai_observation_snapshot(game, player_id),
                    alive_players: alive_players.clone(),
                    match_seed: game.seed(),
                    mined: AiResourceTotals {
                        steel: mined.steel,
                        oil: mined.oil,
                    },
                    known_losses: game.known_losses_for(player_id),
                    retreat: game.worker_retreat_observation_for(player_id),
                },
                &mut self.stats,
            );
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
                    self.stats.think_us += batch.think_us;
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
        crate::log_info!(
            event = "async_ai_summary",
            room,
            match_run_id = match_run_id.unwrap_or(""),
            tick = tick.unwrap_or_default(),
            finished = tick.is_none(),
            workers = self.workers.len(),
            observations_published = stats.observations_published,
            observations_replaced = stats.observations_replaced,
            publish_contention = stats.publish_contention,
            completed_batches = stats.completed_batches,
            batches_after_defeat = stats.batches_after_defeat,
            think_us = stats.think_us,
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
    publish_contention: u64,
    completed_batches: u64,
    batches_after_defeat: u64,
    think_us: u64,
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
mod tests {
    use super::*;
    use rts_ai::sdk::{AiActions, AiFrame, AiStrategy, UnitGroup};
    use rts_sim::game::PlayerInit;
    use std::time::Duration;

    const TIMEOUT: Duration = Duration::from_secs(3);

    fn game() -> Game {
        let players = [1, 2].map(|id| PlayerInit {
            id,
            team_id: id,
            faction_id: "kriegsia".to_string(),
            name: format!("Player {id}"),
            color: "#123456".to_string(),
            is_ai: id == 1,
        });
        Game::new_without_ai_controllers(&players, 41)
    }

    struct BlockFirstDecision {
        ticks: mpsc::Sender<u32>,
        permit: Option<Receiver<()>>,
        exited: mpsc::Sender<()>,
    }

    impl AiStrategy for BlockFirstDecision {
        fn step(&mut self, frame: &AiFrame, actions: &mut AiActions) {
            self.ticks.send(frame.tick()).unwrap();
            if let Some(permit) = self.permit.take() {
                permit.recv_timeout(TIMEOUT).unwrap();
                return;
            }
            let worker = frame
                .owned()
                .iter()
                .find(|unit| unit.kind == EntityKind::Worker)
                .unwrap();
            let group = UnitGroup::new([worker.id]).unwrap();
            actions.hold_position(&group, false).unwrap();
        }
    }

    impl Drop for BlockFirstDecision {
        fn drop(&mut self) {
            let _ = self.exited.send(());
        }
    }

    #[test]
    fn busy_worker_coalesces_input_and_catches_the_missed_decision() {
        let (ticks, seen) = mpsc::channel();
        let (unblock, permit) = mpsc::channel();
        let (exited, watch_exit) = mpsc::channel();
        let controller = AiController::with_strategy(
            1,
            Box::new(BlockFirstDecision {
                ticks,
                permit: Some(permit),
                exited,
            }),
        );
        let mut ai = AsyncAi::start(vec![controller], AiAlivePolicy::Normal).unwrap();
        let mut game = game();
        for _ in 0..8 {
            game.tick();
        }
        ai.observe(&game);
        assert_eq!(seen.recv_timeout(TIMEOUT).unwrap(), 8);

        for _ in 0..12 {
            ai.apply_ready(&mut game);
            game.tick();
            ai.observe(&game);
        }
        assert_eq!(ai.stats.observations_replaced, 11);
        assert_eq!(ai.stats.completed_batches, 0);
        assert_eq!(game.tick_count(), 20);

        unblock.send(()).unwrap();
        assert_eq!(seen.recv_timeout(TIMEOUT).unwrap(), 20);
        let first_batch = ai.workers[0].completed.recv_timeout(TIMEOUT).unwrap();
        assert_eq!(first_batch.observed_tick, 20);
        assert_eq!(first_batch.commands.len(), 1);
        drop(ai);
        watch_exit.recv_timeout(TIMEOUT).unwrap();
    }

    #[test]
    fn completed_orders_use_authoritative_tick_and_defeated_orders_are_discarded() {
        let (sender, completed) = mpsc::sync_channel(1);
        let mut ai = AsyncAi {
            policy: AiAlivePolicy::Normal,
            stats: AsyncAiStats::default(),
            workers: vec![AiWorker {
                player_id: 1,
                profile_id: rts_ai::DEFAULT_LIVE_PROFILE_ID,
                inbox: Arc::new(Inbox::default()),
                thread: thread::current(),
                completed,
                disconnected: false,
            }],
        };
        let mut game = game();
        let worker_id = ai_observation_snapshot(&game, 1)
            .entities
            .iter()
            .find(|entity| entity.owner == 1 && entity.kind == "worker")
            .unwrap()
            .id;
        let batch = || Completed {
            observed_tick: 0,
            commands: vec![SimCommand::Move {
                units: vec![worker_id],
                x: 100.0,
                y: 100.0,
                queued: false,
            }],
            chat: Vec::new(),
            think_us: 100,
        };
        game.tick();
        sender.send(batch()).unwrap();
        ai.apply_ready(&mut game);
        assert!(game.command_log().is_empty());
        game.tick();
        let entry = game.command_log().last().unwrap();
        assert_eq!((entry.tick, entry.player_id), (2, 1));
        assert_eq!(ai.stats.commands_enqueued, 1);
        assert_eq!(ai.stats.age_p95(), 2);

        game.eliminate(1);
        sender.send(batch()).unwrap();
        ai.apply_ready(&mut game);
        game.tick();
        assert_eq!(ai.stats.batches_after_defeat, 1);
        assert_eq!(game.command_log().len(), 1);
    }
}
