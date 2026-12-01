//! Jeffs Cult Shield rules, checked against a real simulation: Magic Adepts and enemy Riflemen
//! are spawned with the lab, the micro step decides, and its commands are enqueued as a host
//! would. The opening and the full game are covered by the profile matchup test in
//! `selfplay/replay.rs`.

use rts_rules::faction::CULTIVATORS_FACTION_ID;
use rts_rules::math::GameplayMath as _;
use rts_sim::game::lab::{LabOp, LabSetCompletedResearch, LabSpawnEntity};
use rts_sim::game::{Game, PlayerInit};

use super::magic::Magic;
use super::Census;
use crate::sdk::{AiActions, AiFrame, EntityKind};

const CULT: u32 = 1;
const FOE: u32 = 2;

fn game() -> Game {
    let player = |id: u32, faction_id: &str| PlayerInit {
        id,
        team_id: id,
        faction_id: faction_id.to_string(),
        name: format!("P{id}"),
        color: "#808080".to_string(),
        is_ai: true,
    };
    Game::new_without_ai_controllers(
        &[
            player(CULT, CULTIVATORS_FACTION_ID),
            player(FOE, "kriegsia"),
        ],
        17,
    )
}

fn frame(game: &Game) -> AiFrame {
    AiFrame::from_host(
        &game.start_payload(),
        &game.snapshot_for(CULT),
        CULT,
        [],
        Some(&[CULT, FOE]),
    )
    .expect("player one frame")
}

fn tile(game: &Game) -> f32 {
    game.start_payload().map.tile_size as f32
}

/// Our Nexus, and a unit vector from it toward the map centre (open ground to fight on).
fn field(game: &Game) -> ((f32, f32), (f32, f32)) {
    let f = frame(game);
    let nexus = f
        .owned()
        .iter()
        .find(|e| e.kind == EntityKind::ResourceDepot)
        .expect("starting Nexus")
        .position;
    let size = tile(game);
    let centre = (
        f.map().width as f32 * size / 2.0,
        f.map().height as f32 * size / 2.0,
    );
    let d = super::dist(nexus, centre);
    (nexus, ((centre.0 - nexus.0) / d, (centre.1 - nexus.1) / d))
}

/// Spawn a completed unit at the first legal point near (x, y).
fn spawn(game: &mut Game, owner: u32, kind: EntityKind, at: (f32, f32)) -> u32 {
    let size = tile(game);
    let before: Vec<u32> = game
        .snapshot_for(owner)
        .entities
        .iter()
        .map(|e| e.id)
        .collect();
    for ring in 0..6 {
        for step in 0..8 {
            let angle = step as f32 * std::f32::consts::TAU / 8.0;
            let r = ring as f32 * size * 0.5;
            let spawn = LabSpawnEntity {
                owner,
                kind,
                x: at.0 + r * angle.det_cos(),
                y: at.1 + r * angle.det_sin(),
                completed: true,
                dao: None,
                dao_master: false,
                faction_id: None,
            };
            if game.apply_lab_op(LabOp::SpawnEntity(spawn)).is_ok() {
                return game
                    .snapshot_for(owner)
                    .entities
                    .iter()
                    .find(|e| e.owner == owner && !before.contains(&e.id))
                    .expect("spawned unit")
                    .id;
            }
        }
    }
    panic!("no legal spawn point for {kind:?}");
}

/// Two Magic Adepts side by side, and `riflemen` enemy Riflemen `gap` tiles in front of them.
fn skirmish(riflemen: usize, gap: f32) -> (Game, Vec<u32>) {
    skirmish_with(EntityKind::Rifleman, riflemen, gap)
}

/// Two Magic Adepts side by side, and `count` enemy units of `kind` `gap` tiles in front of them.
fn skirmish_with(kind: EntityKind, count: usize, gap: f32) -> (Game, Vec<u32>) {
    let riflemen = count;
    let mut game = game();
    // Shield is a Technique Library research.
    game.apply_lab_op(LabOp::SetCompletedResearch(LabSetCompletedResearch {
        player_id: CULT,
        upgrade: crate::sdk::UpgradeKind::TechniqueShield,
        completed: true,
    }))
    .expect("grant Shield research");
    let size = tile(&game);
    let (nexus, dir) = field(&game);
    let at = |forward: f32, side: f32| {
        (
            nexus.0 + dir.0 * forward * size - dir.1 * side * size,
            nexus.1 + dir.1 * forward * size + dir.0 * side * size,
        )
    };
    let adepts = vec![
        spawn(&mut game, CULT, EntityKind::MagicAdept, at(8.0, -0.6)),
        spawn(&mut game, CULT, EntityKind::MagicAdept, at(8.0, 0.6)),
    ];
    for i in 0..riflemen {
        let side = (i as f32 - (riflemen as f32 - 1.0) / 2.0) * 0.9;
        spawn(
            &mut game,
            FOE,
            kind,
            at(
                8.0 + gap,
                side * if kind == EntityKind::Tank { 2.0 } else { 1.0 },
            ),
        );
    }
    (game, adepts)
}

/// One Shield decision (no Vector Field, which would shove the Riflemen away): returns the
/// casters and enqueues their commands.
fn decide(game: &mut Game, _magic: &mut Magic) -> std::collections::BTreeSet<u32> {
    let f = frame(game);
    let census = Census::new(&f, None, Default::default());
    let mut actions = AiActions::for_frame(&f);
    let casters = super::magic::shields_only(&f, &census, &mut actions);
    for request in actions.into_requests() {
        game.enqueue(CULT, crate::action_emitter::emit_request(request));
    }
    casters
}

fn tick(game: &mut Game, ticks: u32) {
    for _ in 0..ticks {
        game.tick();
    }
}

fn own_shields(game: &Game) -> Vec<crate::sdk::AiShield> {
    frame(game)
        .shields()
        .iter()
        .filter(|s| s.owner == CULT)
        .copied()
        .collect()
}

/// Shield ids live after the commands of one decision land.
fn shield_ids(game: &Game) -> std::collections::BTreeSet<u32> {
    own_shields(game).iter().map(|s| s.id).collect()
}

#[test]
fn adepts_under_heavy_fire_get_one_shield_that_covers_both() {
    let (mut game, adepts) = skirmish(6, 4.5);
    // Let the Riflemen open fire.
    tick(&mut game, 45);
    let mut magic = Magic::default();
    decide(&mut game, &mut magic);
    tick(&mut game, 2);
    // Two Adepts are ready, but the first Shield holds both, so only one is cast.
    let shields = own_shields(&game);
    assert_eq!(shields.len(), 1, "one Shield, not two stacked: {shields:?}");
    let f = frame(&game);
    for id in &adepts {
        let unit = f.owned().iter().find(|e| e.id == *id).expect("Adept alive");
        assert!(
            super::dist(unit.position, shields[0].position) <= shields[0].radius,
            "the Shield holds Adept {id}"
        );
    }
}

#[test]
fn no_shield_goes_on_units_a_healthy_shield_already_holds() {
    let (mut game, _) = skirmish(6, 4.5);
    tick(&mut game, 45);
    let mut magic = Magic::default();
    decide(&mut game, &mut magic);
    tick(&mut game, 2);
    let first = shield_ids(&game);
    assert_eq!(first.len(), 1);
    // While the first Shield is healthy, the other ready Adept keeps its Shield.
    for _ in 0..6 {
        tick(&mut game, 9);
        let healthy = own_shields(&game)
            .iter()
            .all(|s| s.hp >= 60 && s.expires_in >= 30);
        if !healthy {
            break;
        }
        decide(&mut game, &mut magic);
        tick(&mut game, 2);
        assert!(
            shield_ids(&game).is_subset(&first),
            "no stacking on a healthy Shield"
        );
    }
}

#[test]
fn a_failing_shield_is_replaced_by_the_next_adept() {
    let (mut game, _) = skirmish(6, 4.5);
    tick(&mut game, 45);
    let mut magic = Magic::default();
    decide(&mut game, &mut magic);
    tick(&mut game, 2);
    let first = shield_ids(&game);
    assert_eq!(first.len(), 1);
    let mut replaced = false;
    for _ in 0..30 {
        tick(&mut game, 9);
        let before = own_shields(&game);
        decide(&mut game, &mut magic);
        tick(&mut game, 2);
        let now = shield_ids(&game);
        let new: Vec<&u32> = now.iter().filter(|id| !first.contains(id)).collect();
        if new.is_empty() {
            continue;
        }
        assert_eq!(new.len(), 1);
        assert!(
            before.iter().all(|s| s.hp < 60 || s.expires_in < 30),
            "replace only a Shield that is breaking or expiring: {before:?}"
        );
        replaced = true;
        break;
    }
    assert!(
        replaced,
        "the second Adept takes over when the first Shield fails"
    );
}

#[test]
fn light_fire_is_not_worth_a_shield() {
    // One Rifleman deals about 4.7 damage a second: 47 over a Shield's 10 s, under half of 150.
    let (mut game, _) = skirmish(1, 4.5);
    tick(&mut game, 45);
    let mut magic = Magic::default();
    decide(&mut game, &mut magic);
    tick(&mut game, 2);
    assert!(own_shields(&game).is_empty());
}

#[test]
fn no_shield_without_enemies_in_reach() {
    let (mut game, _) = skirmish(6, 12.0);
    tick(&mut game, 45);
    let mut magic = Magic::default();
    decide(&mut game, &mut magic);
    tick(&mut game, 2);
    assert!(own_shields(&game).is_empty());
}

#[test]
fn tank_cannon_fire_alone_is_not_worth_a_shield() {
    // A Tank's cannon pierces a Shield and drains 60 HP a shot; only its coaxial machine gun is
    // blocked. Three Tanks drain a Shield in about 2 s while it blocks about 67 damage, under 75.
    let (mut game, _) = skirmish_with(EntityKind::Tank, 3, 4.5);
    tick(&mut game, 45);
    let mut magic = Magic::default();
    decide(&mut game, &mut magic);
    tick(&mut game, 2);
    assert!(own_shields(&game).is_empty());
}

#[test]
fn visible_rebuilt_base_overrides_a_cleared_location() {
    let (mut game, _) = skirmish(1, 5.0);
    let size = tile(&game);
    let (home, dir) = field(&game);
    let location = (home.0 + dir.0 * 13.0 * size, home.1 + dir.1 * 13.0 * size);
    let rebuilt = spawn(&mut game, FOE, EntityKind::ResourceDepot, location);
    let f = frame(&game);
    let target = f
        .visible_enemies()
        .iter()
        .find(|e| e.id == rebuilt)
        .expect("the rebuilt base must be currently visible")
        .position;
    let census = Census::new(&f, None, Default::default());
    assert_eq!(
        super::army::pick_target(&f, &census, home, &[target]),
        Some(target),
        "current visual evidence must override a prior cleared-location memory"
    );
}
