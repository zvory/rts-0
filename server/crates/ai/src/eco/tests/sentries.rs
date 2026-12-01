use super::*;
use rts_rules::math::GameplayMath as _;
use std::collections::BTreeSet;

fn two_base_scene(count: usize) -> (StartPayload, Snapshot, Vec<AiBaseSite>) {
    let (start, mut s, sites) = fixture();
    let template = s
        .entities
        .iter()
        .find(|e| e.owner == 1 && e.kind == "rifleman")
        .unwrap()
        .clone();
    s.entities.retain(|e| e.kind != "rifleman");
    let home = sites
        .iter()
        .find(|b| b.id == AiBaseSiteId::Start(1))
        .unwrap();
    let second = sites
        .iter()
        .filter(|b| b.id != home.id && !matches!(b.id, AiBaseSiteId::Start(_)))
        .min_by(|a, b| {
            construction::dist2(home.position, a.position)
                .total_cmp(&construction::dist2(home.position, b.position))
        })
        .unwrap();
    building(&mut s, 800, "resource_depot", second.position, None);
    let f = frame(&start, &s, &sites);
    let owned = owned_sites(&f);
    let plan = DefensePlanner::with_garrison_posts_per_base(4).plan(&f, &owned, 8);
    let rings = [home.id, second.id].map(|id| {
        plan.sectors
            .iter()
            .find(|sector| sector.base_ids == [id])
            .unwrap()
            .slots
            .clone()
    });
    for i in 0..count {
        let mut e = template.clone();
        e.id = 1000 + i as u32;
        let post = rings[i % 2][(i / 2) % 4].position;
        e.x = post.0;
        e.y = post.1;
        e.hp = 100;
        e.max_hp = 100;
        s.entities.push(e);
    }
    (start, s, sites)
}
#[test]
fn responses_and_outbound_pushes_leave_each_bases_local_eighth() {
    let (start, mut s, sites) = two_base_scene(24);
    let f = frame(&start, &s, &sites);
    let owned = owned_sites(&f);
    let mut defense = tactics::DefenseAssignments::default();
    let protected = defense.prepare_sentries(&f, &owned);
    assert_eq!(protected.len(), 2);
    let initial = defense.assigned_sentry_posts().clone();
    let mut enemy = s.entities.iter().find(|e| e.id == 1000).unwrap().clone();
    enemy.id = 9000;
    enemy.owner = 2;
    enemy.kind = "tank".into();
    enemy.x = initial.values().next().unwrap().0;
    enemy.y = initial.values().next().unwrap().1;
    enemy.target_id = protected.iter().next().copied();
    s.entities.push(enemy);
    s.tick += 9;
    let f = frame(&start, &s, &sites);
    let protected_now = defense.prepare_sentries(&f, &owned);
    assert_eq!(protected_now, protected);
    let mut claims = crate::eco::Claims::default();
    claims.claim(
        crate::eco::Role::Offense,
        f.owned()
            .iter()
            .filter(|e| tactics::infantry(e.kind) && !protected.contains(&e.id))
            .map(|e| e.id),
    );
    let mut actions = AiActions::for_frame(&f);
    let mut planner = DefensePlanner::default();
    defense.step_claimed(&f, &mut actions, &mut planner, &owned, &mut claims);
    assert!(claims
        .ids_outranking(crate::eco::Role::Offense)
        .is_superset(&protected));
    assert_eq!(defense.assigned_sentry_posts(), &initial);
    let requests = actions.into_requests();
    let first_guards = requests
        .iter()
        .take(protected.len())
        .flat_map(|r| match r {
            AiActionRequest::Move { units, .. } | AiActionRequest::HoldPosition { units, .. } => {
                units.clone()
            }
            _ => Vec::new(),
        })
        .collect::<BTreeSet<_>>();
    assert_eq!(
        first_guards, protected,
        "observation guard commands precede combat batches"
    );
    assert!(!requests.iter().any(|r| matches!(r,AiActionRequest::AttackMove{units,x,y,..} if units.iter().any(|id|protected.contains(id)) && *x==enemy_position(&s).0 && *y==enemy_position(&s).1)));
    for site in sites.iter().filter(|site| owned.contains(&site.id)) {
        assert_eq!(
            initial
                .values()
                .filter(|p| construction::dist2(**p, site.position) <= (9. * 32f32).det_powi(2))
                .count(),
            1
        );
    }
}
fn enemy_position(s: &Snapshot) -> (f32, f32) {
    let e = s.entities.iter().find(|e| e.id == 9000).unwrap();
    (e.x, e.y)
}
#[test]
fn local_eighth_rounds_down_caps_at_four_and_spreads_posts_for_vision() {
    for per_base in [1, 7, 8, 15, 16, 24, 32, 40] {
        let (start, s, sites) = two_base_scene(per_base * 2);
        let f = frame(&start, &s, &sites);
        let owned = owned_sites(&f);
        let mut watchers = crate::eco::sentries::Sentries::default();
        let ids = watchers.refresh(&f, &owned, &Default::default());
        let wanted = (per_base / 8).min(4);
        assert_eq!(ids.len(), wanted * 2, "{per_base} infantry per base");
        for site in sites.iter().filter(|site| owned.contains(&site.id)) {
            let posts = watchers
                .posts()
                .values()
                .filter(|p| construction::dist2(**p, site.position) <= (9. * 32f32).det_powi(2))
                .collect::<Vec<_>>();
            assert_eq!(posts.len(), wanted);
            if wanted == 4 {
                for (i, a) in posts.iter().enumerate() {
                    for b in posts.iter().skip(i + 1) {
                        let av = (a.0 - site.position.0, a.1 - site.position.1);
                        let bv = (b.0 - site.position.0, b.1 - site.position.1);
                        let cosine = (av.0 * bv.0 + av.1 * bv.1)
                            / (av.0.det_hypot(av.1) * bv.0.det_hypot(bv.1));
                        assert!(cosine<0.8,"watchers should face different directions, including cardinal posts on quadrant boundaries");
                    }
                }
            }
        }
    }
}
#[test]
fn sparse_base_does_not_import_guards_from_another_base() {
    let (start, mut s, sites) = two_base_scene(80);
    s.entities
        .retain(|e| e.id < 1000 || e.id % 2 == 0 || e.id < 1008);
    let f = frame(&start, &s, &sites);
    let mut watchers = crate::eco::sentries::Sentries::default();
    let ids = watchers.refresh(&f, &owned_sites(&f), &Default::default());
    assert_eq!(ids.len(), 4);
    assert!(
        ids.iter().all(|id| id % 2 == 0),
        "the four-infantry base leaves none, rather than borrowing a fixed minimum"
    );
}
#[test]
fn mobilization_uses_home_assignments_instead_of_erasing_its_watcher_quota() {
    let (start, mut s, sites) = two_base_scene(64);
    let f = frame(&start, &s, &sites);
    let owned = owned_sites(&f);
    let homes = f
        .owned()
        .iter()
        .filter(|e| tactics::infantry(e.kind))
        .map(|e| (e.id, e.position))
        .collect();
    let mut watchers = crate::eco::sentries::Sentries::default();
    let initial = watchers.refresh(&f, &owned, &homes);
    assert_eq!(initial.len(), 8);
    let fight = *watchers.posts().values().next().unwrap();
    for e in s.entities.iter_mut().filter(|e| e.kind == "rifleman") {
        e.x = fight.0;
        e.y = fight.1;
    }
    s.tick += 9;
    let f = frame(&start, &s, &sites);
    assert_eq!(watchers.refresh(&f, &owned, &homes), initial);
}
#[test]
fn local_guard_casualty_is_replaced_without_stealing_other_bases_posts() {
    let (start, mut s, sites) = two_base_scene(80);
    let f = frame(&start, &s, &sites);
    let owned = owned_sites(&f);
    let homes = f
        .owned()
        .iter()
        .filter(|e| tactics::infantry(e.kind))
        .map(|e| (e.id, e.position))
        .collect();
    let mut watchers = crate::eco::sentries::Sentries::default();
    let initial = watchers.refresh(&f, &owned, &homes);
    let dead = *initial.first().unwrap();
    s.entities.retain(|e| e.id != dead);
    s.tick += 9;
    let f = frame(&start, &s, &sites);
    let replacement = watchers.refresh(&f, &owned, &homes);
    assert_eq!(replacement.len(), 8);
    assert_eq!(initial.intersection(&replacement).count(), 7);
}
#[test]
fn newly_assigned_attacking_guards_hold_once_then_keep_shooting() {
    let (start, mut s, sites) = two_base_scene(64);
    let f = frame(&start, &s, &sites);
    let owned = owned_sites(&f);
    let homes = f
        .owned()
        .iter()
        .filter(|e| tactics::infantry(e.kind))
        .map(|e| (e.id, e.position))
        .collect();
    let mut watchers = crate::eco::sentries::Sentries::default();
    let ids = watchers.refresh(&f, &owned, &homes);
    for e in s.entities.iter_mut().filter(|e| ids.contains(&e.id)) {
        let p = watchers.posts()[&e.id];
        e.x = p.0;
        e.y = p.1;
        e.state = "attack".into();
    }
    let f = frame(&start, &s, &sites);
    let mut actions = AiActions::for_frame(&f);
    watchers.step(&f, &mut actions, &Default::default());
    let held = actions
        .into_requests()
        .into_iter()
        .filter_map(|r| match r {
            AiActionRequest::HoldPosition { units, .. } => Some(units),
            _ => None,
        })
        .flatten()
        .collect::<BTreeSet<_>>();
    assert_eq!(held, ids);
    s.tick += 9;
    let f = frame(&start, &s, &sites);
    watchers.refresh(&f, &owned, &homes);
    let mut actions = AiActions::for_frame(&f);
    watchers.step(&f, &mut actions, &Default::default());
    assert!(actions.into_requests().is_empty());
}
#[test]
fn unreachable_infantry_cannot_be_reserved_as_watchers_even_with_a_full_quota() {
    let (mut start, mut s, sites) = two_base_scene(64);
    start.map.terrain.fill(0);
    start.map.unwalkable_tiles.clear();
    start.map.no_vehicle_tiles.clear();
    start.map.doodads.clear();
    let f = frame(&start, &s, &sites);
    let owned = owned_sites(&f);
    let homes = f
        .owned()
        .iter()
        .filter(|e| tactics::infantry(e.kind))
        .map(|e| (e.id, e.position))
        .collect();
    let wall = start.map.width / 2;
    for y in 0..start.map.height {
        start
            .map
            .unwalkable_tiles
            .push(rts_sim::protocol::MapTile { x: wall, y });
    }
    let home = sites
        .iter()
        .find(|site| site.id == AiBaseSiteId::Start(1))
        .unwrap()
        .position;
    let far = if home.0 < wall as f32 * 32. {
        (wall + 10) as f32 * 32. + 16.
    } else {
        (wall - 10) as f32 * 32. + 16.
    };
    for e in s.entities.iter_mut().filter(|e| e.kind == "rifleman") {
        e.x = far;
        e.y = home.1;
    }
    let f = frame(&start, &s, &sites);
    let mut watchers = crate::eco::sentries::Sentries::default();
    assert!(watchers.refresh(&f, &owned, &homes).is_empty());
}
