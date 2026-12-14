"""Adaptive conformal inference (Gibbs and Candes, arXiv 2202.07282).

Prices are not exchangeable: the market has booms and slumps, so a range calibrated on the past can stop covering.
ACI watches whether recent outcomes landed inside their ranges and widens or narrows the next range to keep the
long-run miss rate near the target, with no assumption that the future looks like the past.
"""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class ACI:
    target_miss: float = 0.2     # a 10th to 90th range should miss 20% of the time
    gamma: float = 0.02          # how fast the miss level is corrected
    alpha: float = 0.2           # the miss level currently being used
    scores: list[float] = field(default_factory=list)
    max_scores: int = 2000

    def widen_by(self) -> float:
        """How far to push the range outwards, in the same units as the scores (share of price).
        With no scores yet there is nothing to base a correction on."""
        if len(self.scores) < 20:
            return 0.0
        a = min(max(self.alpha, 0.0), 1.0)
        s = sorted(self.scores)
        k = min(len(s) - 1, max(0, int((1 - a) * (len(s) + 1)) - 1))
        return max(0.0, s[k])

    def update(self, lo: float, hi: float, y: float, scale: float) -> bool:
        """Record an outcome. The score is how far outside the raw range it fell (negative if inside), as a share of
        price. Returns True if the outcome was inside the widened range that was used."""
        score = max(lo - y, y - hi) / scale
        used = self.widen_by()
        covered = score <= used
        self.alpha += self.gamma * (self.target_miss - (0.0 if covered else 1.0))
        self.scores.append(score)
        if len(self.scores) > self.max_scores:
            self.scores = self.scores[-self.max_scores :]
        return covered

    def apply(self, lo: float, hi: float, scale: float) -> tuple[float, float]:
        w = self.widen_by() * scale
        return lo - w, hi + w
