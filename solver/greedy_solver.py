"""
Sequential greedy solver for the Minecraft guessing game.

The solver uses the same expected-remaining-candidates strategy as the
JavaScript game analyzer, but plays the game live. It does not analyze a
completed sequence of player guesses and does not calculate a score.

Expected base_game.py interface:
    GuessingGame(game_type, data_dir=...)
    game.set_mystery(key)
    game.data                         # dict[key, element]
    game.guessed_keys                 # set/list of submitted keys
    game.possible_keys                # candidates consistent with feedback
    game.submit_guess(key)            # submits a guess and returns feedback
    game.feedback_signature(guess, target)  # string describing feedback

Example:
    from solver import GreedySolver

    solver = GreedySolver("blocks", data_dir="data")
    guesses = solver.solve("stone")
    print(guesses)
    print("Solved in", len(guesses), "guesses")
"""

from __future__ import annotations

from typing import Any, Optional

from base_game import GuessingGame


EPSILON = 1e-9


class GreedySolver:
    """Choose the guess with the lowest expected remaining candidate count.

    By default, every not-yet-guessed element is considered as a possible
    guess, matching the JavaScript analyzer. Elements do not have to remain
    possible answers to be considered as guesses.
    """

    def __init__(
        self,
        game_type: str,
        *,
        data: Optional[dict[str, dict[str, Any]]] = None,
        possible_guesses_only: bool = False,
    ) -> None:
        self.game_type = game_type
        self.data = data
        self.possible_guesses_only = possible_guesses_only

        self.game: Optional[GuessingGame] = None
        self._signature_cache: dict[tuple[str, str], str] = {}

    def solve(self, mystery_key: str) -> list[str]:
        """Play a complete game and return the ordered list of guessed keys.

        A new game is created for every call. The mystery is fixed to
        `mystery_key`. The returned list includes the final correct guess.
        """
        self.game = GuessingGame(
            self.game_type,
            data=self.data,
            mystery_key=mystery_key,
        )
        self._signature_cache.clear()

        while not self.game.finished:
            possible = list(self.game.possible_keys)
            if not possible:
                raise RuntimeError(
                    "No possible answers remain. The game's feedback logic "
                    "and the solver's feedback signatures may be inconsistent."
                )

            guess_key = self._best_guess(possible)
            self.game.submit_guess(guess_key)

        return list(self.game.guesses)

    def solve_detailed(self, mystery_key: str) -> dict[str, Any]:
        """Like solve(), but also return per-turn expected-candidate metrics.

        This is optional diagnostic information, not a score or post-game
        analysis. Each turn's choice is made before that guess is submitted.
        """
        self.game = GuessingGame(
            self.game_type,
            data=self.data,
            mystery_key=mystery_key,
        )
        self._signature_cache.clear()
        turns: list[dict[str, Any]] = []

        while not self.game.finished:
            possible = list(self.game.possible_keys)
            guess_key, expected = self._best_guess_with_value(possible)
            before = len(possible)
            result = self.game.submit_guess(guess_key)

            turns.append({
                "guess": guess_key,
                "expected_remaining": expected,
                "possible_before": before,
                "possible_after": result["possible_count"],
                "correct": result["correct"],
            })

        return {
            "mystery_key": mystery_key,
            "guesses": list(self.game.guesses),
            "guess_count": len(self.game.guesses),
            "turns": turns,
        }

    def _best_guess(self, possible: list[str]) -> str:
        return self._best_guess_with_value(possible)[0]

    def _best_guess_with_value(
        self, possible: list[str]
    ) -> tuple[str, float]:
        """Find the unguessed guess minimizing sum(group_size²) / N."""
        assert self.game is not None

        possible_set = set(possible)
        already_guessed = set(self.game.guessed_keys)

        if self.possible_guesses_only:
            guess_options = [
                key for key in possible if key not in already_guessed
            ]
        else:
            guess_options = [
                key for key in self.game.data if key not in already_guessed
            ]

        if not guess_options:
            # Normally impossible before the answer is guessed, but keep the
            # failure explicit rather than silently repeating a guess.
            raise RuntimeError("There are no unused guesses left.")

        number_possible = len(possible)
        best_key: Optional[str] = None
        best_expected = float("inf")
        best_is_possible = False

        for guess_key in guess_options:
            # Partition the remaining possible mysteries by the feedback
            # this candidate guess would produce.
            group_sizes: dict[str, int] = {}

            for target_key in possible:
                signature = self._signature(guess_key, target_key)
                group_sizes[signature] = group_sizes.get(signature, 0) + 1

            sum_of_squares = sum(size * size for size in group_sizes.values())
            expected = sum_of_squares / number_possible
            is_possible = guess_key in possible_set

            # Same tie handling as the JavaScript analyzer:
            # lower expected value wins; on a tie prefer a possible answer.
            if (
                best_key is None
                or expected < best_expected - EPSILON
                or (
                    abs(expected - best_expected) <= EPSILON
                    and is_possible
                    and not best_is_possible
                )
            ):
                best_key = guess_key
                best_expected = expected
                best_is_possible = is_possible

        assert best_key is not None
        return best_key, best_expected

    def _signature(self, guess_key: str, target_key: str) -> str:
        """Return cached feedback signature for a guess/target pair."""
        assert self.game is not None
        cache_key = (guess_key, target_key)

        if cache_key not in self._signature_cache:
            self._signature_cache[cache_key] = self.game.feedback_signature(
                self.game.data[guess_key],
                self.game.data[target_key],
            )

        return self._signature_cache[cache_key]
