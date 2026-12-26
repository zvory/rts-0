import { MAX_COMPACT_TRENCHES } from "./protocol_constants.js";

function emptyWindow() {
  return {
    deliverySamples: 0,
    deliveryExcessMaxMs: 0,
    deliveryWriterGapMs: 0,
    deliveryArrivalGapMs: 0,
    deliveryTick: 0,
    deliverySequence: 0,
    deliveryBytes: 0,
    deliverySequenceGaps: 0,
    trenchBaselineMisses: 0,
  };
}

// Per socket. The baseline belongs to the decoder, independent of whether a
// subscriber applies this snapshot (e.g. during a replay seek).
export class SnapshotDelivery {
  constructor() {
    this.stats = emptyWindow();
    this.reset();
  }

  reset() {
    this.baseline = null;
    this.previous = null;
  }

  consume() {
    const stats = this.stats;
    this.stats = emptyWindow();
    return stats;
  }

  apply(snapshot, header, arrival, bytes) {
    if (!Array.isArray(header) || header.length !== 5 ||
        !header.every((v) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff)) {
      throw new Error("Invalid snapshot delivery header");
    }
    const [seq, stamp, base, prefix, suffix] = header;
    if (!seq || (base && (base >= seq || snapshot.resourceReset)) || (!base && (prefix || suffix))) {
      throw new Error("Invalid trench baseline");
    }
    const rows = snapshot.trenches;
    if (base) {
      if (this.baseline?.seq !== base) {
        this.stats.trenchBaselineMisses++;
        throw new Error("Missing trench baseline");
      }
      const saved = this.baseline.rows;
      if (prefix + suffix > saved.length || prefix + suffix + rows.length > MAX_COMPACT_TRENCHES) {
        throw new Error("Invalid trench splice");
      }
      snapshot.trenches = prefix === saved.length && rows.length === 0
        ? saved.slice()
        : saved.slice(0, prefix).concat(rows, saved.slice(saved.length - suffix));
    } else {
      this.baseline = { seq, rows: rows.slice() };
    }

    const prev = this.previous;
    this.previous = { seq, stamp, arrival };
    if (!prev) return;
    if (seq !== (prev.seq === 0xffffffff ? 1 : prev.seq + 1)) {
      this.stats.deliverySequenceGaps++;
      return;
    }
    // Compare intervals, never absolute browser and server clocks.
    const writerGap = (stamp - prev.stamp) >>> 0;
    const arrivalGap = Math.max(0, Math.round(arrival - prev.arrival));
    const excess = Math.max(0, arrivalGap - writerGap);
    if (++this.stats.deliverySamples === 1 || excess > this.stats.deliveryExcessMaxMs) {
      Object.assign(this.stats, {
        deliveryExcessMaxMs: excess,
        deliveryWriterGapMs: writerGap,
        deliveryArrivalGapMs: arrivalGap,
        deliveryTick: snapshot.tick,
        deliverySequence: seq,
        deliveryBytes: bytes,
      });
    }
  }
}
