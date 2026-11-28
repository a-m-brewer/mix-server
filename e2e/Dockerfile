# Playwright runner. Keep the tag in sync with @playwright/test in package.json
# (scripts/check-e2e.sh fails otherwise).
FROM mcr.microsoft.com/playwright:v1.65.1-noble
WORKDIR /e2e
COPY package.json package-lock.json ./
RUN npm ci
COPY playwright.config.ts ./
COPY tests/ tests/
CMD ["./node_modules/.bin/playwright", "test"]
