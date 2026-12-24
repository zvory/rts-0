//! Count observed effects, not the scripted commands that requested them.
use crate::protocol::{Event, Snapshot};
use rts_rules::balance::MORTAR_OUTER_RADIUS_TILES;
use serde::Serialize;

use super::{DEFAULT_TICKS, TICK_RATE_HZ};

// Frame 1 is delivered at time zero. /stress-test warms for 3 s, then measures 5 s.
const WINDOW_START: u32 = 3 * TICK_RATE_HZ + 1;
const WINDOW_END: u32 = 8 * TICK_RATE_HZ;

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Coverage {
    pub full_run: Effects,
    pub client_window: Effects,
}

impl Coverage {
    pub fn record(&mut self, snapshot: &Snapshot) -> usize {
        let mut planes = 0;
        let mut breakthrough = false;
        for entity in &snapshot.entities {
            planes += usize::from(entity.kind == "scout_plane");
            breakthrough |= entity.breakthrough_ticks.unwrap_or_default() > 0;
        }
        self.full_run.record(snapshot, planes, breakthrough);
        if (WINDOW_START..=WINDOW_END).contains(&snapshot.tick) {
            self.client_window.record(snapshot, planes, breakthrough);
        }
        planes
    }

    pub fn validate(&self, ticks: u32) -> Result<(), String> {
        if ticks >= WINDOW_END {
            self.client_window.validate("ticks 91–240", 1)?;
        }
        if ticks >= DEFAULT_TICKS {
            // A single occurrence during the client window cannot satisfy the full workload.
            self.full_run.validate("full run", 2)?;
        }
        Ok(())
    }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Effects {
    tentative_warnings: usize,
    smoke_launches: usize,
    mortar_launches: usize,
    mortar_impacts: usize,
    rocket_launches: usize,
    rocket_impacts: usize,
    smoke_ticks: usize,
    breakthrough_ticks: usize,
    peak_scout_planes: usize,
}

impl std::fmt::Display for Effects {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "tentative_warnings={} smoke_launches={} mortar_launches={} mortar_impacts={} rocket_launches={} rocket_impacts={} smoke_ticks={} breakthrough_ticks={} peak_scout_planes={}",
            self.tentative_warnings, self.smoke_launches, self.mortar_launches, self.mortar_impacts, self.rocket_launches, self.rocket_impacts,
            self.smoke_ticks, self.breakthrough_ticks, self.peak_scout_planes
        )
    }
}

impl Effects {
    fn record(&mut self, snapshot: &Snapshot, planes: usize, breakthrough: bool) {
        for event in &snapshot.events {
            self.record_event(event);
        }
        self.smoke_ticks += usize::from(!snapshot.smokes.is_empty());
        self.breakthrough_ticks += usize::from(breakthrough);
        self.peak_scout_planes = self.peak_scout_planes.max(planes);
    }

    fn record_event(&mut self, event: &Event) {
        match event {
            Event::MortarWarning {
                tentative: true, ..
            } => self.tentative_warnings += 1,
            Event::SmokeLaunch { .. } => self.smoke_launches += 1,
            Event::MortarLaunch { rocket: true, .. } => self.rocket_launches += 1,
            Event::MortarLaunch { rocket: false, .. } => self.mortar_launches += 1,
            Event::MortarImpact { rocket: true, .. } => self.rocket_impacts += 1,
            // The firing team always gets the anonymous impact. The event union may
            // also contain a copy with the attacker revealed to a damaged enemy.
            // Tank HE uses the same event with a different radius.
            Event::MortarImpact {
                rocket: false,
                from: None,
                radius_tiles,
                ..
            } if *radius_tiles == MORTAR_OUTER_RADIUS_TILES => self.mortar_impacts += 1,
            _ => {}
        }
    }

    fn validate(&self, interval: &str, minimum: usize) -> Result<(), String> {
        let missing: Vec<_> = [
            (self.tentative_warnings, "autocast warnings"),
            (self.smoke_launches, "Scout Car smoke launches"),
            (self.mortar_launches, "mortar launches"),
            (self.mortar_impacts, "mortar shell impacts"),
            (self.rocket_launches, "rocket launches"),
            (self.rocket_impacts, "rocket impacts"),
            (self.smoke_ticks, "smoke clouds"),
            (self.breakthrough_ticks, "active Breakthrough"),
            (self.peak_scout_planes, "Scout Planes"),
        ]
        .into_iter()
        .filter_map(|(count, name)| (count < minimum).then_some(name))
        .collect();
        if !missing.is_empty() {
            return Err(format!(
                "Hellhole insufficient coverage during {interval} (minimum {minimum} per counter): {}",
                missing.join(", ")
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tank_he_and_rockets_do_not_count_as_mortar_shells() {
        let mut effects = Effects::default();
        for (rocket, radius_tiles) in [
            (false, rts_rules::balance::TANK_HE_RADIUS_TILES),
            (true, rts_rules::balance::ROCKET_BARRAGE_OUTER_RADIUS_TILES),
        ] {
            effects.record_event(&Event::MortarImpact {
                from: None,
                x: 0.0,
                y: 0.0,
                radius_tiles,
                reveal: None,
                rocket,
            });
        }
        assert_eq!(effects.rocket_impacts, 1);
        assert_eq!(effects.mortar_impacts, 0);
    }

    #[test]
    fn mortar_reveal_does_not_double_count_the_firing_teams_impact() {
        let mut effects = Effects::default();
        for from in [None, Some(42)] {
            effects.record_event(&Event::MortarImpact {
                from,
                x: 32.0,
                y: 64.0,
                radius_tiles: MORTAR_OUTER_RADIUS_TILES,
                reveal: None,
                rocket: false,
            });
        }
        assert_eq!(effects.mortar_impacts, 1);
    }

    #[test]
    fn partial_runs_only_require_coverage_once_the_window_finishes() {
        let coverage = Coverage::default();
        coverage.validate(WINDOW_END - 1).unwrap();
        let error = coverage.validate(WINDOW_END).unwrap_err();
        assert!(error.contains("91–240"));
        assert!(error.contains("mortar shell impacts"));
    }
}
