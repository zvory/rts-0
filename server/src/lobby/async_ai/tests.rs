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
    finish_order: Receiver<()>,
    exited: mpsc::Sender<()>,
}

impl AiStrategy for BlockFirstDecision {
    fn step(&mut self, frame: &AiFrame, actions: &mut AiActions) {
        self.ticks.send(frame.tick()).unwrap();
        if let Some(permit) = self.permit.take() {
            permit.recv_timeout(TIMEOUT).unwrap();
            return;
        }
        self.finish_order.recv_timeout(TIMEOUT).unwrap();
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
    let (complete, finish_order) = mpsc::channel();
    let (exited, watch_exit) = mpsc::channel();
    let controller = AiController::with_strategy(
        1,
        Box::new(BlockFirstDecision {
            ticks,
            permit: Some(permit),
            finish_order,
            exited,
        }),
    );
    let mut game = game();
    let mut ai = AsyncAi::start(&game, vec![controller], AiAlivePolicy::Normal).unwrap();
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
    let deadline = Instant::now() + TIMEOUT;
    while ai.workers[0].inbox.think_ns.load(Ordering::Relaxed) == 0 {
        assert!(Instant::now() < deadline, "empty decision was not charged");
        thread::yield_now();
    }
    // The first worker call can include controller initialization. If it spends the bank,
    // wait for the actual recorded debt to refill before expecting the next decision.
    while !ai.workers[0]
        .inbox
        .state
        .lock()
        .unwrap()
        .budget
        .can_observe()
    {
        game.tick();
        ai.observe(&game);
    }
    let observed_tick = game.tick_count();
    assert_eq!(seen.recv_timeout(TIMEOUT).unwrap(), observed_tick);
    complete.send(()).unwrap();
    let first_batch = ai.workers[0].completed.recv_timeout(TIMEOUT).unwrap();
    assert_eq!(first_batch.observed_tick, observed_tick);
    assert_eq!(first_batch.commands.len(), 1);
    drop(ai);
    watch_exit.recv_timeout(TIMEOUT).unwrap();
}

fn manual_ai() -> (SyncSender<Completed>, AsyncAi) {
    let (sender, completed) = mpsc::sync_channel(1);
    let ai = AsyncAi {
        policy: AiAlivePolicy::Normal,
        stats: AsyncAiStats::default(),
        opening_holds: 0,
        workers: vec![AiWorker {
            player_id: 1,
            profile_id: rts_ai::DEFAULT_LIVE_PROFILE_ID,
            inbox: Arc::new(Inbox::default()),
            thread: thread::current(),
            completed,
            disconnected: false,
        }],
    };
    (sender, ai)
}

#[test]
fn cpu_debt_discards_a_pending_view_and_resumes_from_the_current_tick() {
    let (_sender, mut ai) = manual_ai();
    let mut game = game();
    for _ in 0..8 {
        game.tick();
    }
    ai.observe(&game);
    assert_eq!(ai.stats.observations_published, 1);
    ai.workers[0].inbox.charge(12_000_000);
    assert!(ai.workers[0].inbox.state.lock().unwrap().latest.is_none());

    for _ in 0..2 {
        game.tick();
        ai.observe(&game);
        assert_eq!(ai.stats.observations_published, 1);
    }
    assert_eq!(ai.stats.observations_skipped_budget, 2);
    game.tick();
    ai.observe(&game);
    let state = ai.workers[0].inbox.state.lock().unwrap();
    assert_eq!(state.latest.as_ref().unwrap().snapshot.tick, 11);
    assert_eq!(ai.stats.observations_published, 2);
}

#[test]
fn opening_cpu_debt_never_blocks_a_bot_past_the_cap() {
    let blocked_ticks = |charged_at: u32| {
        let mut budget = CpuBudget::default();
        budget.refill(charged_at);
        budget.charge(500_000_000);
        (1..)
            .find(|wait| {
                budget.refill(charged_at + wait);
                budget.can_observe()
            })
            .unwrap()
    };
    assert_eq!(blocked_ticks(7), OPENING_THINK_CAP_TICKS);
    assert!(blocked_ticks(OPENING_TICKS) > 200);
}

#[test]
fn match_waits_at_tick_zero_for_map_analysis_up_to_the_cap() {
    let (_sender, mut ai) = manual_ai();
    assert!(!ai.hold_opening(1), "a running match never waits");
    for _ in 0..OPENING_THINK_CAP_TICKS {
        assert!(ai.hold_opening(0));
    }
    assert!(
        !ai.hold_opening(0),
        "a slow bot cannot hold the match longer"
    );

    let (_sender, mut ai) = manual_ai();
    ai.workers[0].inbox.prepared.store(true, Ordering::Release);
    assert!(!ai.hold_opening(0), "a ready bot needs no wait");
}

#[test]
fn completed_orders_use_authoritative_tick_and_defeated_orders_are_discarded() {
    let (sender, mut ai) = manual_ai();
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
