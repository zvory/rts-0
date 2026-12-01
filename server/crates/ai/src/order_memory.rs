//! Per-unit memory of the last movement order and Hold Position a controller issued.
//!
//! Controllers re-issue an order only when it changed, the unit stalled, or a retry interval
//! passed; otherwise they would spam identical commands every decision. This is that shared
//! bookkeeping. It records only what this controller *emitted* locally: it is not a command
//! receipt, and callers keep their own reissue rules (target tolerance, retry ticks, state checks).
use std::collections::{BTreeMap, BTreeSet};

/// The last movement-style order emitted for a unit: when, and toward what (`()` if untracked).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Issued<P> {
    pub(crate) tick: u32,
    pub(crate) target: P,
}

#[derive(Clone, Debug)]
pub(crate) struct OrderMemory<P = ()> {
    issued: BTreeMap<u32, Issued<P>>,
    held: BTreeSet<u32>,
}

impl<P> Default for OrderMemory<P> {
    fn default() -> Self {
        Self {
            issued: BTreeMap::new(),
            held: BTreeSet::new(),
        }
    }
}

impl<P> OrderMemory<P> {
    pub(crate) fn clear(&mut self) {
        self.issued.clear();
        self.held.clear();
    }
    /// Forget everything about `id`, so its next decision issues a fresh order.
    pub(crate) fn forget(&mut self, id: u32) {
        self.issued.remove(&id);
        self.held.remove(&id);
    }
    /// Keep both records only for ids satisfying `keep`.
    pub(crate) fn retain(&mut self, mut keep: impl FnMut(u32) -> bool) {
        self.issued.retain(|id, _| keep(*id));
        self.held.retain(|id| keep(*id));
    }
    pub(crate) fn retain_issued(&mut self, mut keep: impl FnMut(u32, &Issued<P>) -> bool) {
        self.issued.retain(|id, issued| keep(*id, issued));
    }
    pub(crate) fn retain_held(&mut self, mut keep: impl FnMut(u32) -> bool) {
        self.held.retain(|id| keep(*id));
    }
    pub(crate) fn issued(&self, id: u32) -> Option<&Issued<P>> {
        self.issued.get(&id)
    }
    pub(crate) fn was_issued(&self, id: u32) -> bool {
        self.issued.contains_key(&id)
    }
    pub(crate) fn is_held(&self, id: u32) -> bool {
        self.held.contains(&id)
    }
    /// A movement order was emitted: remember it and drop any Hold record.
    pub(crate) fn record_move(&mut self, id: u32, tick: u32, target: P) {
        self.issued.insert(id, Issued { tick, target });
        self.held.remove(&id);
    }
    /// Remember a movement order without touching the Hold record.
    pub(crate) fn note_issued(&mut self, id: u32, tick: u32, target: P) {
        self.issued.insert(id, Issued { tick, target });
    }
    pub(crate) fn forget_issued(&mut self, id: u32) {
        self.issued.remove(&id);
    }
    /// Remove and return the movement record, if any.
    pub(crate) fn take_issued(&mut self, id: u32) -> Option<Issued<P>> {
        self.issued.remove(&id)
    }
    pub(crate) fn record_hold(&mut self, id: u32) {
        self.held.insert(id);
    }
    pub(crate) fn clear_hold(&mut self, id: u32) {
        self.held.remove(&id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn move_replaces_hold_and_forget_clears_both() {
        let mut memory = OrderMemory::<(f32, f32)>::default();
        memory.record_hold(4);
        memory.record_move(4, 10, (1., 2.));
        assert!(!memory.is_held(4));
        assert_eq!(
            memory.issued(4),
            Some(&Issued {
                tick: 10,
                target: (1., 2.)
            })
        );
        memory.record_hold(4);
        assert!(memory.is_held(4) && memory.was_issued(4));
        memory.forget(4);
        assert!(!memory.is_held(4) && !memory.was_issued(4));
    }

    #[test]
    fn note_issued_keeps_hold_and_retain_filters_both() {
        let mut memory = OrderMemory::<()>::default();
        memory.record_hold(1);
        memory.note_issued(1, 3, ());
        memory.record_hold(2);
        assert!(memory.is_held(1));
        memory.retain(|id| id == 1);
        assert!(memory.is_held(1) && !memory.is_held(2));
        memory.clear_hold(1);
        memory.forget_issued(1);
        assert!(!memory.is_held(1) && !memory.was_issued(1));
    }
}
