//! Detached direct-fire impacts. Launch facts survive caster death and checkpoint restore.
use rts_rules::math::{Coord, GameplayMath as _};
use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
pub(in crate::game) enum Flight {
    #[default]
    Orb,
    Rifle,
    TankCannon,
    TankHe {
        doubled: bool,
    },
    AntiTankGun,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(in crate::game) struct DirectShot {
    #[serde(default)]
    pub flight: Flight,
    pub owner: u32,
    pub attacker: u32,
    pub target: u32,
    pub source: [Coord; 2],
    pub endpoint: [Coord; 2],
    pub damage: u32,
    pub penetration: f32,
    pub impact_tick: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(in crate::game) struct DirectShotStore {
    pub shots: Vec<DirectShot>,
}

impl DirectShotStore {
    #[allow(clippy::too_many_arguments)]
    pub fn schedule(
        &mut self,
        flight: Flight,
        owner: u32,
        attacker: u32,
        target: u32,
        source: (f32, f32),
        endpoint: (f32, f32),
        damage: u32,
        penetration: f32,
        tick: u32,
    ) {
        let dx = endpoint.0 - source.0;
        let dy = endpoint.1 - source.1;
        let distance = (dx * dx + dy * dy).det_sqrt();
        let hz = crate::config::TICK_HZ as f32;
        let delay = match flight {
            Flight::Orb => ((0.1 + (distance / 650.0).max(0.06)) * hz).ceil() as u32,
            Flight::TankCannon | Flight::TankHe { .. } | Flight::AntiTankGun => {
                (distance * hz / 1500.0).ceil() as u32
            }
            Flight::Rifle => (distance * hz / 2700.0).ceil() as u32,
        };
        self.shots.push(DirectShot {
            flight,
            owner,
            attacker,
            target,
            source: [Coord::from_world(source.0), Coord::from_world(source.1)],
            endpoint: [Coord::from_world(endpoint.0), Coord::from_world(endpoint.1)],
            damage,
            penetration,
            impact_tick: tick.saturating_add(delay.max(1)),
        });
    }
}
