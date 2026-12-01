//! Which faction each AI profile plays.
//!
//! Every profile plays Kriegsia unless [`PROFILE_FACTION_LOCKS`] locks it to another faction.
//! Hosts read the seat's faction from its profile through [`live_profile_faction_id`], so the
//! seat always plays the faction its strategy was written for.

use rts_rules::faction::{CULTIVATORS_FACTION_ID, DEFAULT_FACTION_ID};

use super::canonical_live_profile_id;
use crate::jeffs_cult::JEFFS_CULT_ID;

/// Profiles locked to one faction, as `(profile id, faction id)`.
///
/// A locked profile may not be a composition member or part of the random pool: those hosts
/// fix the seat's faction before they pick a member profile.
pub(crate) const PROFILE_FACTION_LOCKS: &[(&str, &str)] =
    &[(JEFFS_CULT_ID, CULTIVATORS_FACTION_ID)];

/// The faction a seat running `profile_id` plays: the profile's lock, or Kriegsia.
pub fn live_profile_faction_id(profile_id: &str) -> &'static str {
    locked_faction(PROFILE_FACTION_LOCKS, profile_id).unwrap_or(DEFAULT_FACTION_ID)
}

/// The lock for `profile_id`, after resolving aliases such as `ai` and `default`.
fn locked_faction(
    locks: &[(&'static str, &'static str)],
    profile_id: &str,
) -> Option<&'static str> {
    let profile_id = canonical_live_profile_id(profile_id).unwrap_or(profile_id);
    locks
        .iter()
        .find(|(locked, _)| *locked == profile_id)
        .map(|(_, faction)| *faction)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::compositions::COMPOSITIONS;
    use crate::live::{DEFAULT_LIVE_PROFILE_ID, LIVE_PROFILE_IDS, RANDOM_LIVE_PROFILE_IDS};
    use rts_rules::faction::catalog_for;

    #[test]
    fn jeffs_cult_plays_cultivators() {
        assert_eq!(
            live_profile_faction_id(JEFFS_CULT_ID),
            CULTIVATORS_FACTION_ID
        );
    }

    #[test]
    fn unlocked_and_unknown_profiles_play_kriegsia() {
        for profile_id in LIVE_PROFILE_IDS {
            if locked_faction(PROFILE_FACTION_LOCKS, profile_id).is_none() {
                assert_eq!(live_profile_faction_id(profile_id), DEFAULT_FACTION_ID);
            }
        }
        assert_eq!(live_profile_faction_id("not_a_profile"), DEFAULT_FACTION_ID);
        assert_eq!(live_profile_faction_id(""), DEFAULT_FACTION_ID);
    }

    #[test]
    fn a_lock_applies_to_its_profile_and_aliases_only() {
        let locks = &[(DEFAULT_LIVE_PROFILE_ID, CULTIVATORS_FACTION_ID)];
        assert_eq!(
            locked_faction(locks, DEFAULT_LIVE_PROFILE_ID),
            Some(CULTIVATORS_FACTION_ID)
        );
        assert_eq!(locked_faction(locks, "ai"), Some(CULTIVATORS_FACTION_ID));
        assert_eq!(
            locked_faction(locks, "default"),
            Some(CULTIVATORS_FACTION_ID)
        );
        assert_eq!(locked_faction(locks, crate::rush::RUSH_AI_ID), None);
        assert_eq!(locked_faction(locks, "not_a_profile"), None);
    }

    #[test]
    fn every_lock_names_a_live_profile_and_another_known_faction() {
        for (profile_id, faction_id) in PROFILE_FACTION_LOCKS {
            assert_eq!(
                canonical_live_profile_id(profile_id),
                Some(*profile_id),
                "{profile_id} must be a canonical live profile id"
            );
            assert!(
                catalog_for(faction_id).is_some(),
                "{profile_id} is locked to unknown faction {faction_id}"
            );
            assert_ne!(
                *faction_id, DEFAULT_FACTION_ID,
                "{profile_id} needs no lock to play Kriegsia"
            );
            assert_eq!(
                PROFILE_FACTION_LOCKS
                    .iter()
                    .filter(|(other, _)| other == profile_id)
                    .count(),
                1,
                "{profile_id} is locked twice"
            );
        }
    }

    #[test]
    fn compositions_and_the_random_pool_never_pick_a_locked_profile() {
        for composition in COMPOSITIONS {
            assert_eq!(live_profile_faction_id(composition.id), DEFAULT_FACTION_ID);
            for member in composition.members {
                assert_eq!(
                    live_profile_faction_id(member.profile_id),
                    DEFAULT_FACTION_ID,
                    "composition {} member {} is faction-locked",
                    composition.id,
                    member.profile_id
                );
            }
        }
        for profile_id in RANDOM_LIVE_PROFILE_IDS {
            assert_eq!(
                live_profile_faction_id(profile_id),
                DEFAULT_FACTION_ID,
                "random pool member {profile_id} is faction-locked"
            );
        }
    }
}
