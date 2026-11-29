COMPOSE := docker compose

.PHONY: up down logs ps clean test dashboard dbt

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

dashboard:
	streamlit run dashboard/app.py

dbt:
	dbt build --project-dir dbt_airlytics
