//! Public authoring surface for custom Rust AI strategies.
//!
//! The SDK is intentionally small. Frames are owned, normalized snapshots of what one player is
//! allowed to know, and action requests still pass through the ordinary simulation command path.

pub(crate) mod actions;
pub(crate) mod base_placement;
mod bases;
mod chat;
mod claims;
mod defense;
mod frame;
mod ground_route;
mod losses;
mod pullback;
mod rulebook;
mod strategy;
mod world_queries;

pub use actions::{
    ActionBlocker, ActionBudgetSnapshot, ActionError, AiActions, ReservationCounts,
    ReservationNamespace, UnitGroup, MAX_ACTIONS_PER_STEP,
};
pub use bases::{AiBaseDepot, AiBaseEvidence, AiBaseSite, AiBaseSiteId, AiRankedBase};
pub use chat::AiChatTag;
pub use claims::UnitClaims;
pub use defense::{
    DefenseMode, DefensePlan, DefensePlanner, DefenseReservation, DefenseSector, DefenseSlot,
    DEFENSE_PLANNER_SOURCE,
};
pub use frame::{
    AiAbilityState, AiBuildObservation, AiBuildObservationPhase, AiCompletion, AiCultivatorState,
    AiDao, AiEconomy, AiEntity, AiEntityState, AiFrame, AiHealth, AiMap, AiPlayer, AiProduction,
    AiRememberedContact, AiResource, AiResourceAmount, AiResourceTotals, AiShield, AiSmokeCloud,
    AiTerrain,
};
pub(crate) use ground_route::ground_route_corners;
pub use ground_route::AiGroundReachability;
pub use losses::AiLosses;
pub use pullback::{PullbackMemory, PullbackMove, PullbackParams, PullbackPlan, PullbackUnit};
pub(crate) use rts_rules::balance::unit_placement_radius;
pub use rts_rules::faction::{AbilityKind, UpgradeKind};
pub use rts_rules::EntityKind;
pub use rts_sim::game::entity::RallyKind;
pub use rulebook::{AiCost, AiEntityRule, AiFootprint, AiPrerequisites, AiRulebook};
pub use strategy::AiStrategy;
pub(crate) use world_queries::unit_circle_touches_rect;
pub use world_queries::{
    AiTile, AiWorldPoint, KnownBuildSite, KnownBuildSiteBlocker, KnownBuildSiteExclusions,
    KnownResourceState, WorldQueries,
};
