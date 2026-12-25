//! One encoder per ordered WebSocket, downstream of the latest-only snapshot slot.
//! Keep a fixed keyframe so a discarded intermediate patch cannot poison the next one.
use crate::{
    compact_snapshot, Snapshot, SnapshotEncodeError, SnapshotFrame, SnapshotPayloadDiagnostics,
    TrenchView,
};

const REFRESH_AFTER: u32 = 30;

#[derive(Default)]
pub struct SnapshotDelivery {
    sequence: u32,
    tick: Option<u32>,
    baseline: u32,
    trenches: Vec<TrenchView>,
}

impl SnapshotDelivery {
    pub fn reset(&mut self) {
        self.tick = None;
        self.trenches.clear();
    }

    pub fn encode(
        &mut self,
        mut snapshot: Snapshot,
        elapsed_ms: u32,
    ) -> Result<(SnapshotFrame, SnapshotPayloadDiagnostics), SnapshotEncodeError> {
        let seq = self.sequence.wrapping_add(1).max(1);
        let reset = snapshot.resource_reset
            || self.tick.is_none_or(|tick| snapshot.tick <= tick)
            || seq <= self.baseline
            || seq - self.baseline >= REFRESH_AFTER;
        let (prefix, suffix) = if reset {
            (0, 0)
        } else {
            shared_edges(&self.trenches, &snapshot.trenches)
        };
        let full = prefix + suffix == 0;
        if !full {
            snapshot.trenches.truncate(snapshot.trenches.len() - suffix);
            snapshot.trenches.drain(..prefix);
        }
        let delivery = [
            seq,
            elapsed_ms,
            if full { 0 } else { self.baseline },
            prefix as u32,
            suffix as u32,
        ];
        let (bytes, diagnostics) = compact_snapshot::encode_delivery(&snapshot, Some(delivery))?;
        // The writer terminates on a failed socket write. Never advance on encode failure.
        self.sequence = seq;
        self.tick = Some(snapshot.tick);
        if full {
            self.baseline = seq;
            self.trenches = snapshot.trenches;
        }
        Ok((SnapshotFrame::Binary(bytes), diagnostics))
    }
}

// Projected rows are ordered by id. Preserve both sides of a discovery in the middle,
// comparing the complete geometry because ids may be reused after timeline changes.
fn shared_edges(old: &[TrenchView], new: &[TrenchView]) -> (usize, usize) {
    let prefix = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    let suffix = old
        .iter()
        .rev()
        .zip(new.iter().rev())
        .take(old.len().min(new.len()) - prefix)
        .take_while(|(a, b)| a == b)
        .count();
    (prefix, suffix)
}
