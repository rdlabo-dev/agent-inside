pub const MIN_CONFIDENCE: f64 = 0.8;

// Retry in capability order, respecting the minimum tier and availability.
#[derive(Default)]
pub struct Route {
    cursor: usize,
    eligible: [bool; 3],
}

impl Route {
    pub fn begin(
        &mut self,
        classified: bool,
        routine: bool,
        advanced: bool,
        confidence: f64,
        threshold: f64,
        reasoning: bool,
    ) -> usize {
        let confident = routine && confidence >= threshold && confidence <= 1.0;
        let minimum = if advanced {
            2
        } else if reasoning || (classified && !confident) {
            1
        } else {
            0
        };
        *self = Self {
            cursor: minimum,
            ..Self::default()
        };
        minimum
    }

    pub fn offer(&mut self, tier: usize) {
        if let Some(slot) = self.eligible.get_mut(tier) {
            *slot = true;
        }
    }
}

impl Iterator for Route {
    type Item = usize;

    fn next(&mut self) -> Option<usize> {
        let tier = (self.cursor..self.eligible.len()).find(|&i| self.eligible[i])?;
        self.cursor = tier + 1;
        Some(tier)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn route_resets_eligibility_and_retries_in_order() {
        let mut route = Route::default();
        assert_eq!(
            route.begin(false, false, false, f64::NAN, MIN_CONFIDENCE, false),
            0
        );
        route.offer(0);
        route.offer(1);
        route.offer(2);
        assert_eq!(route.by_ref().collect::<Vec<_>>(), [0, 1, 2]);
        assert_eq!(
            route.begin(true, true, false, f64::NAN, MIN_CONFIDENCE, false),
            1
        );
        route.offer(0);
        assert_eq!(route.next(), None);
        route.offer(1);
        route.offer(2);
        assert_eq!(route.collect::<Vec<_>>(), [1, 2]);
    }
}
