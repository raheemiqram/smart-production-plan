# DevPlanner - thin wrapper around scripts/run.sh (single source of truth for every command).
# Usage: make <target> [ENV=local|staging|production]     e.g.  make up ENV=staging
# Windows without make: scripts\run.ps1 <command> [-Env staging]
ENV ?= local
RUN := ENV=$(ENV) ./scripts/run.sh

TARGETS := setup up down restart build logs ps migrate seed seed-demo shell psql backup test clean \
           install dev-api dev-web test-local lint
.PHONY: help restore $(TARGETS)

help:
	@$(RUN) help

$(TARGETS):
	@$(RUN) $@ $(ARGS)

restore:
	@$(RUN) restore $(FILE)
