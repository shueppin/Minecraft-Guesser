# Minecraft-Guesser

A guessing game where you identify Minecraft mobs, items, and blocks. Get hints from the integrated wiki, track your scores, and test your Minecraft knowledge!

Visit it on [https://shueppin.github.io/Minecraft-Guesser/](https://shueppin.github.io/Minecraft-Guesser/).

The data of this project is obtained from the [Minecraft wiki](https://minecraft.wiki).  
This project is inspired by [mcdle.net](https://mcdle.net).


## Features

- **Multiple Game Modes**: Guess mobs, items, or blocks
- **Analyzer**: Analyze your performance and get insights on best guesses
- **Rating System**: Track your performance and scores (based on the number of guesses)
- **Responsive Web Interface**: Play the game in your browser
- **Java Solver**: It contains a proof-of-concept of a solver, for local use


## Quick Start

### Run the data scraper
1. Go to the `data_scraper` directory
2. Install dependencies: `pip install -r requirements.txt`
3. Download the data: `python download/download_blocks_items_mobs.py`
4. Normalize the data individually: `python normalize/normalize_[blocks/items/mobs].py`
5. If any messages about versions occur, add them to `json_files/versions.json` and rerun the normalization script
6. If any KeyErrors occur, add them to the corresponding normalization script where they happened.


### Run the testing server (not for production)
1. Run the server: `python testing_server.py`
2. Open your browser and visit the game interface (with `http://localhost:8000`)


## Attribution

Big thanks to the [Minecraft wiki](https://minecraft.wiki) for providing the data and their API.


## Notice

This product is not affiliated with Mojang or Microsoft.
