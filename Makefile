# ==============================================================================
# Makefile — Bibliografia (v1.2.1)
# Comandos unificados para frontend (Node/Electron) e backend (Python/Poetry).
# ==============================================================================

.PHONY: help install install-frontend install-backend lint lint:fix format format:check test test:calibracao test:benchmark build dist dev clean

# Variáveis
NPM := npm
POETRY := poetry
PYTHON := python
BACKEND_DIR := backend
FRONTEND_TEST_DIR := tests

# ------------------------------------------------------------------------------
# Ajuda
# ------------------------------------------------------------------------------
help: ## Mostra esta ajuda
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

# ------------------------------------------------------------------------------
# Instalação
# ------------------------------------------------------------------------------
install: install-frontend install-backend ## Instala todas as dependências (frontend + backend)

install-frontend: ## Instala dependências do frontend (Node)
	$(NPM) install

install-backend: ## Instala dependências do backend (Python/Poetry)
	cd $(BACKEND_DIR) && $(POETRY) install

# ------------------------------------------------------------------------------
# Qualidade de código
# ------------------------------------------------------------------------------
lint: ## Executa linter (ESLint no frontend, Ruff no backend)
	$(NPM) run lint
	cd $(BACKEND_DIR) && $(POETRY) run ruff check app

lint:fix: ## Auto-corrigi problemas de lint (ESLint --fix + Ruff --fix)
	$(NPM) run lint:fix
	cd $(BACKEND_DIR) && $(POETRY) run ruff check app --fix

format: ## Formata código (Prettier no frontend, Black no backend)
	$(NPM) run format
	cd $(BACKEND_DIR) && $(POETRY) run black app

format:check: ## Verifica formatação sem alterar arquivos (Prettier + Black --check)
	$(NPM) run format:check
	cd $(BACKEND_DIR) && $(POETRY) run black --check app

# ------------------------------------------------------------------------------
# Testes
# ------------------------------------------------------------------------------
test: ## Executa suíte de testes (Node + Python)
	$(NPM) run test:calibracao
	cd $(BACKEND_DIR) && $(POETRY) run pytest

test:calibracao: ## Executa testes de calibragem e red-team (Node)
	$(NPM) run test:calibracao

test:benchmark: ## Executa benchmark dourado (Node)
	$(NPM) run test:benchmark

# ------------------------------------------------------------------------------
# Build
# ------------------------------------------------------------------------------
build: ## Compila assets de produção (Vite build)
	$(NPM) run build

dist: ## Gera instalador Windows NSIS (electron-builder)
	$(NPM) run dist

# ------------------------------------------------------------------------------
# Desenvolvimento
# ------------------------------------------------------------------------------
dev: ## Inicia ambiente de desenvolvimento (Vite + Electron)
	$(NPM) run dev

# ------------------------------------------------------------------------------
# Limpeza
# ------------------------------------------------------------------------------
clean: ## Remove artefatos de build e node_modules/.cache
	rm -rf dist release node_modules/.cache
	cd $(BACKEND_DIR) && rm -rf .pytest_cache __pycache__ app/__pycache__
