COMPOSE := docker compose

.PHONY: up down logs ps clean test test-all api frontend dashboard dbt

up:
	$(COMPOSE) up -d kafka kafka-ui

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f kafka kafka-ui

ps:
	$(COMPOSE) ps

clean:
	$(COMPOSE) down -v

test:
	PYTHONPATH=. python -m pytest -q ingest/tests spark/tests dashboard/tests tests

test-all:
	PYTHONPATH=. .venv/bin/python -m unittest discover -s ingest/tests -v
	PYTHONPATH=. .venv/bin/python -m unittest discover -s api/tests -v
	PYTHONPATH=. .venv/bin/python -m unittest discover -s tests -v
	npm --prefix frontend test
	npm --prefix frontend run typecheck
	npm --prefix frontend run build

api:
	.venv/bin/uvicorn api.main:app --host 127.0.0.1 --port 8001

frontend:
	npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173

dashboard:
	streamlit run dashboard/app.py

dbt:
	dbt build --project-dir dbt_airlytics
