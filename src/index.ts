// Public API: what config files and future integrations may import.
export { defineConfig } from './config/schema.js';
export type { ViewevConfig, ViewevConfigInput } from './config/schema.js';

export type {
  ScenarioId,
  ScenarioProvider,
  ScenarioProviderContext,
  VisualScenario,
} from './scenarios/model.js';

export { ExitCode } from './shared/errors.js';
