use super::cohesion::tests::{fixture, run};
use super::*;

#[test]
fn current_whole_army_and_last_observed_attack_use_the_same_hp_discount() {
    let (start, mut snapshot) = fixture(2, 0, 0);
    // One troop is distant, still part of the denominator. Noncombatants, incomplete
    // troops and dead troops do not count even if their purchase price is large.
    snapshot.entities.iter_mut().find(|e| e.id == 1).unwrap().x = 20. * 32.;
    let template = snapshot
        .entities
        .iter()
        .find(|e| e.id == 0)
        .unwrap()
        .clone();
    for (id, kind, incomplete, dead) in [
        (300, "worker", false, false),
        (301, "command_car", false, false),
        (302, "resource_depot", false, false),
        (303, "tank", true, false),
        (304, "tank", false, true),
    ] {
        let mut e = template.clone();
        e.id = id;
        e.kind = kind.into();
        if incomplete {
            e.build_progress = Some(0.5);
        }
        if dead {
            e.hp = 0;
        }
        snapshot.entities.push(e);
    }
    for (id, kind) in [(950, "worker"), (951, "resource_depot")] {
        let mut enemy = template.clone();
        enemy.id = id;
        enemy.kind = kind.into();
        enemy.owner = 2;
        enemy.x = 67.5 * 32.;
        snapshot.entities.push(enemy);
    }
    let frame = AiFrame::from_host(&start, &snapshot, 1, [], Some(&[1, 2])).unwrap();
    let book = AiRulebook::for_frame(&frame).unwrap();
    let cost = book.cost(EntityKind::Rifleman).unwrap();
    let full = cost.steel + cost.oil;
    snapshot.entities.iter_mut().find(|e| e.id == 0).unwrap().hp = 50;
    let enemy = snapshot.entities.iter_mut().find(|e| e.id == 900).unwrap();
    enemy.hp = 50;
    let mut response = IncidentResponse::with_cohesive_reserve();
    run(&mut response, &start, &snapshot);
    let frame = AiFrame::from_host(&start, &snapshot, 1, [], Some(&[1, 2])).unwrap();
    let half = full.div_ceil(2);
    assert_eq!(
        response.expansion_values(&frame),
        (u64::from(half), u64::from(full + half))
    );
    snapshot.entities.retain(|e| e.owner != 2);
    snapshot.visible_tiles.fill(0);
    snapshot.tick += 9;
    run(&mut response, &start, &snapshot);
    let frame = AiFrame::from_host(&start, &snapshot, 1, [], Some(&[1, 2])).unwrap();
    assert_eq!(
        response.expansion_values(&frame).0,
        u64::from(half),
        "fog retains observed HP value, never hidden health"
    );
}
