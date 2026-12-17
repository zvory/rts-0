use rts_rules::math::GameplayMath as _;

use super::{
    entity::{BuildPhase, EntityKind},
    Game, SimCommand,
};
use crate::config;

const AI_WORKER_RETREAT_TILES: f32 = 5.0;

struct WorkerHit {
    id: u32,
    position: (f32, f32),
    damage_position: (f32, f32),
}

/// An owned, side-specific sample of the hit facts used for the worker retreat reflex.
pub struct WorkerRetreatObservation {
    workers: Vec<WorkerHit>,
    world_max_x: f32,
    world_max_y: f32,
}

impl WorkerRetreatObservation {
    pub fn into_commands(self) -> Vec<SimCommand> {
        self.workers
            .into_iter()
            .map(|worker| worker.retreat_command(self.world_max_x, self.world_max_y))
            .collect()
    }
}

impl WorkerHit {
    fn retreat_command(self, world_max_x: f32, world_max_y: f32) -> SimCommand {
        let retreat_px = AI_WORKER_RETREAT_TILES * config::TILE_SIZE as f32;
        let (vx, vy) = self.position;
        let (ax, ay) = self.damage_position;
        let dx = vx - ax;
        let dy = vy - ay;
        let dist = (dx * dx + dy * dy).det_sqrt();
        let (ux, uy) = if dist > f32::EPSILON && dist.is_finite() {
            (dx / dist, dy / dist)
        } else {
            (1.0, 0.0)
        };
        SimCommand::Move {
            units: vec![self.id],
            x: (vx + ux * retreat_px).clamp(0.0, world_max_x),
            y: (vy + uy * retreat_px).clamp(0.0, world_max_y),
            queued: false,
        }
    }
}

impl Game {
    fn retreat_worker_hits(&self, player: u32) -> impl Iterator<Item = WorkerHit> + '_ {
        let last_tick = self.state.tick.checked_sub(1);
        self.state.entities.iter().filter_map(move |entity| {
            if entity.owner != player || entity.kind != EntityKind::Worker || entity.hp == 0 {
                return None;
            }
            if matches!(entity.build_phase(), Some(BuildPhase::Constructing { .. }))
                || entity.last_damage_tick() != last_tick
            {
                return None;
            }
            Some(WorkerHit {
                id: entity.id,
                position: (entity.pos_x(), entity.pos_y()),
                damage_position: entity.last_damage_pos()?,
            })
        })
    }

    /// Capture the authoritative hit facts without making a retreat decision on this thread.
    pub fn worker_retreat_observation_for(&self, player: u32) -> WorkerRetreatObservation {
        WorkerRetreatObservation {
            workers: self.retreat_worker_hits(player).collect(),
            world_max_x: self.state.map.world_width_px() - 0.01,
            world_max_y: self.state.map.world_height_px() - 0.01,
        }
    }

    /// Ordinary retreat commands for AI-owned workers hit on the previous tick.
    /// Callers enqueue the commands through [`Game::enqueue`] for normal validation and replay.
    pub fn worker_retreat_commands_for(&self, player: u32) -> Vec<SimCommand> {
        let world_max_x = self.state.map.world_width_px() - 0.01;
        let world_max_y = self.state.map.world_height_px() - 0.01;
        self.retreat_worker_hits(player)
            .map(|worker| worker.retreat_command(world_max_x, world_max_y))
            .collect()
    }
}
