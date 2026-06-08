# Convenience wrapper for local deployment (Linux / macOS).
# On Windows use:  .\deploy\deploy.ps1
#
# Kubernetes (Helm):  make deploy | make logs | make status | make undeploy
# docker-compose:     make up | make down

RELEASE ?= tiktok-bot

.PHONY: deploy logs status undeploy build up down

deploy:
	./deploy/deploy.sh

build:
	docker build -t tiktok-bot:local .

logs:
	kubectl logs -f deploy/$(RELEASE)

status:
	kubectl rollout status deploy/$(RELEASE)

undeploy:
	helm uninstall $(RELEASE)

# docker-compose fallback
up:
	docker compose up --build -d

down:
	docker compose down
