use super::{Entity, EntityKind, WeaponSetup};
use crate::config;

impl Entity {
    pub fn can_focus_binoculars(&self) -> bool {
        self.kind == EntityKind::Binoculars
            || (self.kind == EntityKind::Rifleman
                && self
                    .combat
                    .as_ref()
                    .is_some_and(|c| c.binoculars_researched))
    }

    pub(in crate::game) fn can_set_up_manually(&self) -> bool {
        self.can_focus_binoculars() || super::supports_manual_emplacement(self.kind)
    }

    pub(in crate::game) fn tick_binoculars(&mut self) {
        self.tick_weapon_setup();
        if self.weapon_setup() == WeaponSetup::Packed {
            if let Some(facing) = self.emplacement_facing() {
                self.set_facing(facing);
                self.set_weapon_facing(facing);
                self.set_weapon_setup(WeaponSetup::SettingUp {
                    ticks: config::BINOCULARS_TRANSITION_TICKS,
                });
            }
        }
    }

    /// The cone grows during setup and stays at full reach through teardown.
    pub fn binocular_bearing(&self) -> Option<f32> {
        if self.can_focus_binoculars()
            && matches!(
                self.weapon_setup(),
                WeaponSetup::SettingUp { .. }
                    | WeaponSetup::Deployed
                    | WeaponSetup::TearingDown { .. }
                    | WeaponSetup::TearingDownToRedeploy { .. }
            )
        {
            self.emplacement_facing()
        } else {
            None
        }
    }

    pub(in crate::game) fn lower_binoculars(&mut self) {
        self.set_pending_redeploy_facing(None);
        let next = match self.weapon_setup() {
            WeaponSetup::Packed => WeaponSetup::Packed,
            WeaponSetup::SettingUp { .. } => {
                // A cancelled raise must not be mistaken for a fresh focus command
                // by tick_binoculars on the next simulation tick.
                self.set_emplacement_facing(None);
                WeaponSetup::Packed
            }
            WeaponSetup::TearingDown { ticks } | WeaponSetup::TearingDownToRedeploy { ticks } => {
                WeaponSetup::TearingDown { ticks }
            }
            WeaponSetup::Deployed => WeaponSetup::TearingDown {
                ticks: config::BINOCULARS_TRANSITION_TICKS,
            },
        };
        self.set_weapon_setup(next);
    }

    pub fn sight_tiles(&self) -> u32 {
        if let Some(s) = config::unit_stats(self.kind) {
            let passive_sight = if self.can_focus_binoculars() {
                config::BINOCULARS_PASSIVE_SIGHT_TILES
            } else {
                s.sight_tiles
            };
            if self.binocular_bearing().is_some() {
                let full = config::BINOCULARS_RANGE_TILES;
                if let WeaponSetup::SettingUp { ticks } = self.weapon_setup() {
                    let duration = config::BINOCULARS_TRANSITION_TICKS;
                    let elapsed = u32::from(duration.saturating_sub(ticks));
                    return passive_sight + (full - passive_sight) * elapsed / u32::from(duration);
                }
                return full;
            }
            passive_sight
                + if self.tank_plus() {
                    config::TANK_PLUS_SIGHT_BONUS
                } else {
                    0
                }
        } else if self.has_observation_post() {
            config::building_stats(EntityKind::ObservationPost).map_or(0, |s| s.sight_tiles)
        } else if let Some(s) = config::building_stats(self.kind) {
            s.sight_tiles
        } else {
            // Resource nodes contribute no sight.
            0
        }
    }
}
