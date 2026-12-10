import json
import tqdm

from greedy_solver import GreedySolver
from entropy_solver import EntropySolver


for name in ("blocks", "items", "mobs"):
    with open(f"../data/{name}.json") as f:
        all_data = json.load(f)

    all_elements: list[str] = all_data.keys()

    print(f"\nComparing solvers for {name}\n")
    progress_bar = tqdm.tqdm(total=len(all_elements))

    greedy_solver = GreedySolver(name)
    entropy_solver = EntropySolver(name)

    for element in all_elements:
        greedy_guesses = greedy_solver.solve(element)
        entropy_guesses = entropy_solver.solve(element)
        progress_bar.update(1)

        if greedy_guesses != entropy_guesses:
            print(f"\nGreedy guessed {element} in {len(greedy_guesses)} steps ({', '.join(greedy_guesses)})")
            print(f"Entropy guessed {element} in {len(entropy_guesses)} steps ({', '.join(entropy_guesses)}) \n")

    progress_bar.close()
