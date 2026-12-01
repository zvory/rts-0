//! Per-decision unit ownership: which caller-defined role controls each owned unit id.
//!
//! A strategy declares its roles as an `Ord` enum whose order is the command priority: the
//! smallest claimed role owns the unit. A unit may hold several claims at once (for example a
//! wave member borrowed by a home-defense response), and callers ask either who owns a unit or
//! whether it holds a particular claim. The ledger is plain bookkeeping: it emits no commands,
//! reads no frame, and makes no claim about simulation acceptance.
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug)]
pub struct UnitClaims<R: Ord + Copy> {
    claims: BTreeMap<u32, BTreeSet<R>>,
    released: BTreeSet<u32>,
}

impl<R: Ord + Copy> Default for UnitClaims<R> {
    fn default() -> Self {
        Self {
            claims: BTreeMap::new(),
            released: BTreeSet::new(),
        }
    }
}

impl<R: Ord + Copy> UnitClaims<R> {
    /// Add `role` to every id, keeping any other claims the ids already hold.
    pub fn claim(&mut self, role: R, ids: impl IntoIterator<Item = u32>) {
        for id in ids {
            self.claims.entry(id).or_default().insert(role);
        }
    }
    /// Claim, under `role`, only candidates that hold no claim yet. Returns the newly claimed ids.
    pub fn claim_unclaimed(
        &mut self,
        role: R,
        candidates: impl IntoIterator<Item = u32>,
    ) -> BTreeSet<u32> {
        let taken: BTreeSet<u32> = candidates
            .into_iter()
            .filter(|id| self.claims.get(id).is_none_or(|roles| roles.is_empty()))
            .collect();
        self.claim(role, taken.iter().copied());
        taken
    }
    /// Make `ids` exactly the holders of `role`.
    pub fn replace(&mut self, role: R, ids: impl IntoIterator<Item = u32>) {
        for roles in self.claims.values_mut() {
            roles.remove(&role);
        }
        self.claims.retain(|_, roles| !roles.is_empty());
        self.claim(role, ids);
    }
    /// The highest-priority (smallest) role claiming `id`.
    pub fn owner(&self, id: u32) -> Option<R> {
        self.claims
            .get(&id)
            .and_then(|roles| roles.first().copied())
    }
    /// Whether `id` holds a claim under `role`, whoever owns it.
    pub fn holds(&self, id: u32, role: R) -> bool {
        self.claims
            .get(&id)
            .is_some_and(|roles| roles.contains(&role))
    }
    /// Whether a role with higher priority than `role` owns `id`.
    pub fn outranks(&self, id: u32, role: R) -> bool {
        self.owner(id).is_some_and(|owner| owner < role)
    }
    /// Whether `id` is owned by `role` or a higher-priority role.
    pub fn owned_at_or_above(&self, id: u32, role: R) -> bool {
        self.owner(id).is_some_and(|owner| owner <= role)
    }
    /// Every id holding a claim under `role`, in stable id order.
    pub fn holders(&self, role: R) -> BTreeSet<u32> {
        self.claims
            .iter()
            .filter(|(_, roles)| roles.contains(&role))
            .map(|(id, _)| *id)
            .collect()
    }
    /// Every id owned by `role` or a higher-priority role, in stable id order.
    pub fn ids_owned_at_or_above(&self, role: R) -> BTreeSet<u32> {
        self.claims
            .iter()
            .filter(|(_, roles)| roles.first().is_some_and(|owner| *owner <= role))
            .map(|(id, _)| *id)
            .collect()
    }
    /// Every id owned by a role with higher priority than `role`, in stable id order.
    pub fn ids_outranking(&self, role: R) -> BTreeSet<u32> {
        self.claims
            .iter()
            .filter(|(_, roles)| roles.first().is_some_and(|owner| *owner < role))
            .map(|(id, _)| *id)
            .collect()
    }
    /// Record that a higher-priority role gave these units back this decision, so their
    /// lower-priority owner should reissue its own order instead of assuming it still stands.
    pub fn release(&mut self, ids: impl IntoIterator<Item = u32>) {
        self.released.extend(ids);
    }
    pub fn released(&self) -> &BTreeSet<u32> {
        &self.released
    }
}

#[cfg(test)]
mod tests {
    use super::UnitClaims;

    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
    enum Role {
        Retreat,
        Fight,
        Post,
    }

    #[test]
    fn smallest_role_owns_and_other_claims_remain_visible() {
        let mut claims = UnitClaims::default();
        claims.claim(Role::Post, [1, 2]);
        claims.claim(Role::Retreat, [2]);
        assert_eq!(claims.owner(1), Some(Role::Post));
        assert_eq!(claims.owner(2), Some(Role::Retreat));
        assert!(claims.holds(2, Role::Post));
        assert!(claims.outranks(2, Role::Fight));
        assert!(!claims.outranks(1, Role::Fight));
        assert!(claims.owned_at_or_above(2, Role::Retreat));
        assert_eq!(claims.owner(3), None);
    }

    #[test]
    fn claim_unclaimed_skips_any_holder_and_replace_resets_one_role() {
        let mut claims = UnitClaims::default();
        claims.claim(Role::Post, [1]);
        assert_eq!(
            claims.claim_unclaimed(Role::Fight, [1, 2, 3]),
            [2, 3].into()
        );
        claims.replace(Role::Fight, [3, 4]);
        assert_eq!(claims.holders(Role::Fight), [3, 4].into());
        assert_eq!(claims.owner(2), None);
        claims.release([5]);
        assert!(claims.released().contains(&5));
    }
}
