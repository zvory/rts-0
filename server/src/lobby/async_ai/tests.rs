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
