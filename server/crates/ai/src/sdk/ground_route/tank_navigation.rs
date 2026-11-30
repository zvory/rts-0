//! Contextual Tank endpoints. Wide components are never bridged by normal transit.
use super::*;
use std::collections::BTreeMap;
impl RouteGrid {
    pub(super) fn transit_labels(&self) -> Vec<usize> {
        let mut labels = vec![usize::MAX; self.walk.len()];
        let mut component = 0;
        for i in 0..labels.len() {
            if !self.walk[i] || labels[i] != usize::MAX {
                continue;
            }
            let mut queue = VecDeque::from([i]);
            labels[i] = component;
            while let Some(j) = queue.pop_front() {
                for next in self.neighbors(j) {
                    if labels[next] == usize::MAX {
                        labels[next] = component;
                        queue.push_back(next);
                    }
                }
            }
            component += 1;
        }
        labels
    }
    fn wide_label(&self, i: usize, wide: &Self, labels: &[usize]) -> Option<usize> {
        wide.world_index(self.point(i))
            .and_then(|j| labels.get(j))
            .copied()
            .filter(|&v| v != usize::MAX)
    }
    pub(super) fn tank_attachments(
        &self,
        start: usize,
        wide: &Self,
        labels: &[usize],
    ) -> BTreeMap<usize, Vec<usize>> {
        let mut result = BTreeMap::new();
        if !self.walk.get(start).copied().unwrap_or(false) {
            return result;
        }
        let allowed = self.wide_label(start, wide, labels);
        self.collect_attachments(start, wide, labels, allowed, false, &mut result);
        if allowed.is_none() && self.production_campus.get(start) == Some(&true) {
            self.collect_attachments(start, wide, labels, allowed, true, &mut result);
        }
        result
    }
    fn collect_attachments(
        &self,
        start: usize,
        wide: &Self,
        labels: &[usize],
        allowed: Option<usize>,
        campus: bool,
        out: &mut BTreeMap<usize, Vec<usize>>,
    ) {
        let tiles = if campus {
            rts_rules::navigation::TANK_PRODUCTION_EGRESS_TILES
        } else {
            rts_rules::navigation::TANK_ENDPOINT_APRON_TILES
        };
        let limit = (tiles as f32 * wide.size / self.size * 10.) as u32;
        let mut open = BinaryHeap::from([Reverse((0, start))]);
        let mut costs = BTreeMap::from([(start, 0u32)]);
        let mut parent = BTreeMap::new();
        while let Some(Reverse((cost, i))) = open.pop() {
            if costs.get(&i) != Some(&cost) {
                continue;
            }
            if let Some(label) = self.wide_label(i, wide, labels) {
                if allowed.is_none_or(|a| a == label) {
                    let anchor = wide
                        .world_index(self.point(i))
                        .and_then(|j| self.world_index(wide.point(j)));
                    if let Some(anchor) = anchor {
                        let step = if anchor == i {
                            0
                        } else if i % self.w != anchor % self.w && i / self.w != anchor / self.w {
                            14
                        } else {
                            10
                        };
                        if cost + step <= limit
                            && (anchor == i || self.neighbors(i).any(|next| next == anchor))
                            && (!campus || self.production_campus.get(anchor) == Some(&true))
                        {
                            let mut path = vec![i];
                            let mut cursor = i;
                            while cursor != start {
                                let Some(&p) = parent.get(&cursor) else {
                                    return;
                                };
                                cursor = p;
                                path.push(cursor);
                            }
                            path.reverse();
                            if anchor != i {
                                path.push(anchor);
                            }
                            if out.get(&label).is_none_or(|old| old.len() > path.len()) {
                                out.insert(label, path);
                            }
                        }
                    }
                }
                // Crossing a wide component is transit, never an endpoint connector.
                continue;
            }
            for next in self.neighbors(i) {
                if campus && self.production_campus.get(next) != Some(&true) {
                    continue;
                }
                let step = if i % self.w != next % self.w && i / self.w != next / self.w {
                    14
                } else {
                    10
                };
                let nextcost = cost + step;
                if nextcost <= limit && costs.get(&next).is_none_or(|&old| old > nextcost) {
                    costs.insert(next, nextcost);
                    parent.insert(next, i);
                    open.push(Reverse((nextcost, next)));
                }
            }
        }
    }
    /// Reverse bounded floods precompute endpoint membership once. `contains` is
    /// then a single checked lookup, even for hundreds of reserve candidate posts.
    pub(super) fn tank_endpoint_membership(
        &self,
        wide: &Self,
        labels: &[usize],
        components: &BTreeSet<usize>,
    ) -> Vec<bool> {
        let mut reached = vec![false; self.walk.len()];
        for campus in [false, true] {
            let tiles = if campus {
                rts_rules::navigation::TANK_PRODUCTION_EGRESS_TILES
            } else {
                rts_rules::navigation::TANK_ENDPOINT_APRON_TILES
            };
            let limit = (tiles as f32 * wide.size / self.size * 10.) as usize;
            let mut buckets = vec![Vec::new(); limit + 1];
            let mut costs = vec![usize::MAX; self.walk.len()];
            for (i, slot) in costs.iter_mut().enumerate() {
                if self.walk[i]
                    && (!campus || self.production_campus.get(i) == Some(&true))
                    && wide
                        .world_index(self.point(i))
                        .is_some_and(|j| wide.point(j) == self.point(i))
                    && self
                        .wide_label(i, wide, labels)
                        .is_some_and(|c| components.contains(&c))
                {
                    *slot = 0;
                    buckets[0].push(i);
                }
            }
            for cost in 0..=limit {
                while let Some(i) = buckets[cost].pop() {
                    if costs[i] != cost {
                        continue;
                    }
                    reached[i] = true;
                    for next in self.neighbors(i) {
                        if campus && self.production_campus.get(next) != Some(&true) {
                            continue;
                        }
                        if self
                            .wide_label(next, wide, labels)
                            .is_some_and(|c| !components.contains(&c))
                        {
                            continue;
                        }
                        let step = if i % self.w != next % self.w && i / self.w != next / self.w {
                            14
                        } else {
                            10
                        };
                        let nextcost = cost + step;
                        if nextcost <= limit && costs[next] > nextcost {
                            costs[next] = nextcost;
                            buckets[nextcost].push(next);
                        }
                    }
                }
            }
        }
        reached
    }
}
