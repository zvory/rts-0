use super::*;
use crate::eco::tests::fixture;
#[test]
fn hull_keeps_boundary_bases_but_excludes_interior() {
    let p = [(0., 0.), (4., 0.), (4., 4.), (0., 4.), (2., 0.), (2., 2.)];
    let points = p
        .into_iter()
        .enumerate()
        .map(|(i, p)| (AiBaseSiteId::ResourceCluster(i as u32), p))
        .collect::<Vec<_>>();
    let result = boundary(&points);
    assert_eq!(result.len(), 5);
    assert!(!result.contains(&points[5].0));
    assert!(result.contains(&points[4].0));
}
#[test]
fn collinear_sites_are_all_on_the_hull() {
    let p = (0..4)
        .map(|i| (AiBaseSiteId::ResourceCluster(i), (i as f32, 0.)))
        .collect::<Vec<_>>();
    assert_eq!(boundary(&p).len(), 4);
}
#[test]
fn unknown_is_not_zero_and_ranking_uses_observed_value() {
    let (_, _, sites) = fixture();
    let mut plan = Targeting {
        current: sites.into_iter().take(3).collect(),
        surveys: BTreeMap::new(),
        ..Default::default()
    };
    for (i, s) in plan.current.iter().enumerate() {
        if i < 2 {
            plan.surveys.insert(
                s.id,
                Survey {
                    value: [400., 100.][i],
                    empty: false,
                    tick: 0,
                },
            );
        }
    }
    assert!(plan.ranked().is_empty());
    let third = plan.current[2].id;
    plan.surveys.insert(
        third,
        Survey {
            value: 250.,
            empty: false,
            tick: 1,
        },
    );
    assert_eq!(
        plan.ranked(),
        vec![plan.current[1].id, third, plan.current[0].id]
    );
}
#[test]
fn survey_requires_plane_flyover_and_current_visibility() {
    use crate::eco::tests::{building, frame};
    let (start, mut s, sites) = fixture();
    let f = frame(&start, &s, &sites);
    let base = WorldQueries::new(&f).base(2, 1).unwrap().site.clone();
    let mut plan = Targeting::default();
    plan.update(&f, &BTreeSet::new(), false);
    assert!(plan.surveys.is_empty());
    building(&mut s, 9900, "scout_plane", base.position, None);
    let f = frame(&start, &s, &sites);
    plan.update(&f, &BTreeSet::new(), false);
    assert!(!plan.surveys.contains_key(&base.id));
    s.visible_tiles.fill(1);
    let f = frame(&start, &s, &sites);
    plan.update(&f, &BTreeSet::new(), false);
    assert!(plan.surveys.contains_key(&base.id));
}

#[test]
fn defense_value_discounts_wounded_visible_units() {
    use crate::eco::tests::{building, frame};
    let (start, mut s, sites) = fixture();
    let f = frame(&start, &s, &sites);
    let base = WorldQueries::new(&f).base(2, 1).unwrap().site.clone();
    building(&mut s, 9900, "scout_plane", base.position, None);
    let template = s
        .entities
        .iter()
        .find(|e| e.kind == "rifleman")
        .unwrap()
        .clone();
    for (id, hp) in [(9901, 100), (9902, 50)] {
        let mut e = template.clone();
        e.id = id;
        e.owner = 2;
        e.hp = hp;
        e.max_hp = 100;
        e.x = base.position.0;
        e.y = base.position.1;
        s.entities.push(e);
    }
    s.visible_tiles.fill(1);
    let f = frame(&start, &s, &sites);
    let mut plan = Targeting::default();
    plan.update(&f, &BTreeSet::new(), false);
    let price = AiRulebook::for_frame(&f)
        .unwrap()
        .cost(EntityKind::Rifleman)
        .unwrap();
    assert_eq!(
        plan.surveys[&base.id].value,
        1.5 * f64::from(price.steel + price.oil)
    );
}

#[test]
fn four_owned_bases_scout_the_three_nearest_hull_sites_and_keep_the_batch() {
    use crate::eco::tests::{building, frame};
    let (mut start, mut s, _) = fixture();
    start.map.terrain.fill(0);
    start.map.concealment_tiles.clear();
    s.entities
        .retain(|e| e.owner == 1 && e.kind == "resource_depot");
    s.entities[0].x = 200.;
    s.entities[0].y = 200.;
    let mut sites = Vec::new();
    for (i, p) in [(200., 200.), (200., 700.), (700., 200.), (700., 700.)]
        .into_iter()
        .enumerate()
    {
        let id = if i == 0 {
            AiBaseSiteId::Start(1)
        } else {
            AiBaseSiteId::ResourceCluster(100 + i as u32)
        };
        sites.push(AiBaseSite {
            id,
            position: p,
            resource_ids: Vec::new(),
            ground_distances_from_starts: BTreeMap::from([
                (1, i as f32 * 100.),
                (2, 5000. + i as f32 * 100.),
            ]),
        });
        if i > 0 {
            building(&mut s, 800 + i as u32, "resource_depot", p, None);
        }
    }
    for (j, p) in [
        (3400., 3400.),
        (2000., 3400.),
        (2000., 2000.),
        (3400., 2000.),
    ]
    .into_iter()
    .enumerate()
    {
        sites.push(AiBaseSite {
            id: if j == 0 {
                AiBaseSiteId::Start(2)
            } else {
                AiBaseSiteId::ResourceCluster(200 + j as u32)
            },
            position: p,
            resource_ids: Vec::new(),
            ground_distances_from_starts: BTreeMap::from([
                (1, 5000. + j as f32 * 100.),
                (2, j as f32 * 100.),
            ]),
        });
    }
    building(&mut s, 9000, "tank", (1800., 1800.), None);
    let f = frame(&start, &s, &sites);
    assert_eq!(super::super::owned_sites(&f).len(), 4);
    let mut plan = Targeting::default();
    let chosen = plan.update(&f, &BTreeSet::new(), false);
    let ids = chosen.iter().map(|s| s.id).collect::<Vec<_>>();
    assert_eq!(
        ids,
        vec![
            AiBaseSiteId::ResourceCluster(202),
            AiBaseSiteId::ResourceCluster(201),
            AiBaseSiteId::ResourceCluster(203)
        ]
    );
    plan.surveys.insert(
        ids[0],
        Survey {
            empty: true,
            value: 0.,
            tick: f.tick(),
        },
    );
    assert_eq!(
        plan.update(&f, &BTreeSet::new(), false)
            .iter()
            .map(|s| s.id)
            .collect::<Vec<_>>(),
        ids,
        "an empty surveyed site must not pull an unscouted distant main into this batch"
    );
}

#[test]
fn confirmed_empty_site_resolves_scouting_without_becoming_an_attack_target() {
    let (_, _, sites) = fixture();
    let mut plan = Targeting {
        current: sites.into_iter().take(3).collect(),
        ..Default::default()
    };
    for (i, site) in plan.current.iter().enumerate() {
        plan.surveys.insert(
            site.id,
            Survey {
                value: i as f64,
                empty: i == 0,
                tick: 1,
            },
        );
    }
    assert_eq!(plan.ranked(), vec![plan.current[1].id, plan.current[2].id]);
}
