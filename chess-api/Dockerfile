FROM python:3.12-slim

# Stockfish from Debian packages. It installs to /usr/games/stockfish,
# which find_stockfish() in main.py already checks.
RUN apt-get update && apt-get install -y --no-install-recommends stockfish \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py coach_rules.py ./

EXPOSE 8000
# Hosts such as Render provide the port in $PORT
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
