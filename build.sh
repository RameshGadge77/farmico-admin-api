#!/bin/bash

# Install dependencies
pnpm install

# Build the application
pnpm run build

# Remove dev dependencies to reduce size
pnpm prune --prod
