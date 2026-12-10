"""
Sequential entropy solver for the Minecraft guessing game.

The solver plays the game live. Each round it picks the guess with the highest
expected information gain (Shannon entropy of the feedback patterns over the
remaining candidates), as in the Java NextGuessComputer. It does not analyze a
completed sequence of guesses and does not calculate a score.

Expected base_game.py interface:
    GuessingGame(game_type, data=..., mystery_key=...)
    game.data                         # dict[key, element]
    game.guesses                      # ordered list of submitted keys
    game.guessed_keys                 # set of submitted keys
    game.possible_keys                # candidates consistent with feedback
    game.finished                     # True once the mystery is guessed
    game.submit_guess(key)            # submits a guess and returns feedback
    game.feedback_signature(guess, target)  # string describing feedback

Example:
    from solver import EntropySolver

    solver = EntropySolver("blocks")
    guesses = solver.solve("stone")
    print(guesses)
    print("Solved in", len(guesses), "guesses")
"""

from __future__ import annotations

import math
from typing import Any, Optional

from base_game import GuessingGame


EPSILON = 1e-9


class EntropySolver:
    """Choose the guess with the highest expected information gain.

    By default, every not-yet-guessed element is considered as a possible
    guess, matching the Java solver. Elements do not have to remain possible
    answers to be considered as guesses.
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
        self._start_game(mystery_key)
        assert self.game is not None

        while not self.game.finished:
            possible = self._remaining_candidates()
            guess_key = self._best_guess(possible)
            self.game.submit_guess(guess_key)

        return list(self.game.guesses)

    def solve_detailed(self, mystery_key: str) -> dict[str, Any]:
        """Like solve(), but also return per-turn entropy metrics.

        This is optional diagnostic information, not a score or post-game
        analysis. Each turn's choice is made before that guess is submitted.
        """
        self._start_game(mystery_key)
        assert self.game is not None
        turns: list[dict[str, Any]] = []

        while not self.game.finished:
            possible = self._remaining_candidates()
            guess_key, entropy = self._best_guess_with_value(possible)
            before = len(possible)
            result = self.game.submit_guess(guess_key)

            turns.append({
                "guess": guess_key,
                "entropy": entropy,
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

    def _start_game(self, mystery_key: str) -> None:
        self.game = GuessingGame(
            self.game_type,
            data=self.data,
            mystery_key=mystery_key,
        )
        self._signature_cache.clear()

    def _remaining_candidates(self) -> list[str]:
        """Candidates consistent with feedback, minus already-wrong guesses.

        A guess that was submitted but did not finish the game is known to be
        wrong, even if it matched the mystery in every field (ambiguous twin).
        """
        assert self.game is not None
        already_guessed = set(self.game.guessed_keys)
        possible = [
            key for key in self.game.possible_keys if key not in already_guessed
        ]
        if not possible:
            raise RuntimeError(
                "No possible answers remain. The game's feedback logic "
                "and the solver's feedback signatures may be inconsistent."
            )
        return possible

    def _best_guess(self, possible: list[str]) -> str:
        return self._best_guess_with_value(possible)[0]

    def _best_guess_with_value(
        self, possible: list[str]
    ) -> tuple[str, float]:
        """Find the unguessed guess maximizing the entropy of its feedback."""
        assert self.game is not None

        # Only one answer left: guessing it is always best.
        if len(possible) == 1:
            return possible[0], 0.0

        possible_set = set(possible)
        already_guessed = set(self.game.guessed_keys)

        if self.possible_guesses_only:
            guess_options = list(possible)
        else:
            guess_options = [
                key for key in self.game.data if key not in already_guessed
            ]

        if not guess_options:
            raise RuntimeError("There are no unused guesses left.")

        number_possible = len(possible)
        best_key: Optional[str] = None
        best_entropy = -1.0
        best_is_possible = False

        for guess_key in guess_options:
            # Partition the remaining possible mysteries by the feedback
            # this candidate guess would produce.
            group_sizes: dict[str, int] = {}

            for target_key in possible:
                signature = self._signature(guess_key, target_key)
                group_sizes[signature] = group_sizes.get(signature, 0) + 1

            entropy = 0.0
            for size in group_sizes.values():
                probability = size / number_possible
                entropy -= probability * math.log2(probability)

            is_possible = guess_key in possible_set

            # Higher entropy wins; on a tie prefer a possible answer, then
            # the alphabetically first key (same tie handling as the Java
            # solver).
            if (
                best_key is None
                or entropy > best_entropy + EPSILON
                or (
                    abs(entropy - best_entropy) <= EPSILON
                    and (
                        (is_possible and not best_is_possible)
                        or (
                            is_possible == best_is_possible
                            and guess_key < best_key
                        )
                    )
                )
            ):
                best_key = guess_key
                best_entropy = entropy
                best_is_possible = is_possible

        assert best_key is not None
        return best_key, best_entropy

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