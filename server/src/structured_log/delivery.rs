use super::{append_log_field, ClientNetReport};

pub(super) fn append(line: &mut String, report: &ClientNetReport) {
    append_log_field(line, "delivery_samples", report.delivery_samples);
    append_log_field(
        line,
        "delivery_excess_max_ms",
        report.delivery_excess_max_ms,
    );
    append_log_field(
        line,
        "delivery_writer_gap_ms",
        report.delivery_writer_gap_ms,
    );
    append_log_field(
        line,
        "delivery_arrival_gap_ms",
        report.delivery_arrival_gap_ms,
    );
    append_log_field(line, "delivery_tick", report.delivery_tick);
    append_log_field(line, "delivery_sequence", report.delivery_sequence);
    append_log_field(line, "delivery_bytes", report.delivery_bytes);
    append_log_field(
        line,
        "delivery_sequence_gaps",
        report.delivery_sequence_gaps,
    );
    append_log_field(
        line,
        "trench_baseline_misses",
        report.trench_baseline_misses,
    );
}
