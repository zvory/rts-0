//! Eco's army policy and persistent movement state. Economy supplies defended sites and
//! expansion reservations; all combat movement is coordinated here in its original order.
use crate::sdk::{AiActions, AiBaseSiteId, AiChatTag, AiFrame, DefensePlanner, UnitClaims};
use crate::shared_tactics::army::ArmyController;

/// Who commands an Eco combat unit this decision. Earlier variants own a unit over later ones;
/// a unit may hold several claims (a wave member borrowed by a home response keeps its wave
/// claim). Screen and Escort are the defense's own expansion roles: they are claimed first so the
/// offensive never takes them, but they yield to every other role for commands.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Role {
    /// Shared wounded-unit pull-back.
    Pullback,
    /// Fixed per-base observation guards.
    Sentry,
    /// Home-defense incident response.
    Response,
    /// Offensive wave membership (staging and launched attackers).
    Offense,
    /// Infantry screening a prospective expansion.
    Screen,
    /// Tanks escorting an expansion claim.
    Escort,
}
pub(super) type Claims = UnitClaims<Role>;

pub(super) struct EcoArmy {
    pub(super) planner: DefensePlanner,
    pub(super) defense: super::tactics::DefenseAssignments,
    offense: super::offense::EcoOffense,
    support: super::support::CommandSupport,
    recon: super::recon::Recon,
    targeting: super::targeting::Targeting,
}
impl Default for EcoArmy {
    fn default() -> Self {
        Self {
            planner: DefensePlanner::with_firing_range_tiles(4.8),
            defense: Default::default(),
            offense: Default::default(),
            support: Default::default(),
            recon: Default::default(),
            targeting: Default::default(),
        }
    }
}

impl EcoArmy {
    pub(super) fn recorded_state(&self, tick: u32, player_id: u32) -> crate::RecordedRuleState {
        let mut state = self.defense.recorded_state(tick, player_id);
        if self.support.assigned_to(1) && state.active_nodes.iter().any(|id| id == "shared-target")
        {
            state.active_nodes.push("support-group".into());
        }
        if self.offense.group_active() {
            state.active_nodes.push("offense-target".into());
            if self.offense.group_catching_up() {
                state.active_nodes.push("offense-arrivals".into());
            }
            if self.support.assigned_to(2) {
                state.active_nodes.push("offense-support".into());
            }
        }
        state
    }
    pub(crate) fn diagnostics(&self, frame: &AiFrame) -> Vec<String> {
        let mined = frame.lifetime_mined();
        let gathered = u64::from(mined.steel) + u64::from(mined.oil);
        let lost = frame
            .observed_enemy_losses()
            .values()
            .map(|v| u64::from(v.steel_value) + u64::from(v.oil_value))
            .sum::<u64>();
        let mut lines = vec![
            format!("attack_threshold=15% witnessed_enemy_loss={lost} lifetime_mined={gathered}"),
            self.offense.diagnostic(frame),
        ];
        lines.extend(self.targeting.diagnostics(frame));
        lines.extend(self.defense.diagnostic());
        lines
    }
}
impl ArmyController<&[AiBaseSiteId]> for EcoArmy {
    fn command_army(&mut self, frame: &AiFrame, sites: &[AiBaseSiteId], actions: &mut AiActions) {
        let scout_sites = self.targeting.update(
            frame,
            self.offense.cleared_sites(),
            self.offense.has_targets(),
        );
        self.recon.prioritize(&scout_sites);
        let was_activated = self.offense.activated();
        self.offense.observe(frame, &self.targeting.ranked());
        if !was_activated && self.offense.activated() {
            actions.announce(AiChatTag::AttackThreshold);
        }
        // A chosen offensive owns the armor; optional expansion escorts cannot hold it home.
        // Active defensive incidents pause the optional expansion roles below.
        let mut push = if self.offense.has_targets() {
            Default::default()
        } else {
            self.defense.expansion_push_ids(frame)
        };
        let mut claims = Claims::default();
        claims.claim(Role::Screen, self.defense.screen_ids().iter().copied());
        claims.claim(Role::Escort, push.iter().copied());
        claims.claim(Role::Sentry, self.defense.prepare_sentries(frame, sites));
        self.offense.claim(frame, &mut claims);
        let incoming = self.defense.prepare_recon(frame, &claims);
        claims.replace(Role::Response, self.defense.response_ids().iter().copied());
        self.defense.pause_expansion(frame);
        if self.defense.expansion_paused() {
            claims.replace(Role::Screen, []);
            claims.replace(Role::Escort, []);
            push.clear();
        } else if !self.offense.has_targets() {
            // A smaller/newly cleared attack releases the pause on this decision too.
            push = self.defense.expansion_push_ids(frame);
            claims.replace(Role::Escort, push.iter().copied());
        }
        self.recon.step(frame, actions, incoming);
        // Give the support vehicle a turn before large infantry batches consume action capacity.
        // Engagement (who is fighting), not command ownership, picks the car's escort group.
        let mut mobilized: std::collections::BTreeSet<u32> = self
            .defense
            .attacking_ids()
            .union(self.offense.attacking_ids())
            .copied()
            .collect();
        mobilized.extend(&push);
        let mut groups = Vec::new();
        if let Some(group) = self.defense.attack_group(frame) {
            groups.push((1, group));
        }
        if let Some(group) = self.offense.attack_group(frame, &claims) {
            groups.push((2, group));
        }
        self.support
            .step_groups(frame, actions, &groups, &mobilized, !push.is_empty());
        self.defense
            .step_claimed(frame, actions, &mut self.planner, sites, &mut claims);
        self.offense.step(frame, actions, &claims);
    }
}
