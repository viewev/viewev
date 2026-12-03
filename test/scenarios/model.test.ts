import { describe, expect, it } from 'vitest';
import {
  MAX_SCENARIO_ID_LENGTH,
  isValidScenarioId,
  scenarioIdProblem,
} from '../../src/scenarios/model.js';

describe('scenario ids', () => {
  it.each(['button--primary', 'a', 'button--primary@g100', 'tile-v1.2', 'x_y-z', '0-start'])(
    'accepts %s',
    (id) => {
      expect(isValidScenarioId(id)).toBe(true);
    },
  );

  it.each([
    ['empty', ''],
    ['uppercase (case-insensitive file systems)', 'Button--Primary'],
    ['space', 'button primary'],
    ['path separator', 'button/primary'],
    ['backslash', 'button\\primary'],
    ['colon (invalid on Windows)', 'button:primary'],
    ['leading dash', '-button'],
    ['leading dot', '.hidden'],
    ['trailing dot', 'button.'],
  ])('rejects %s', (_label, id) => {
    expect(isValidScenarioId(id)).toBe(false);
  });

  it.each(['con', 'nul', 'aux', 'prn', 'com1', 'lpt9', 'con.variant'])(
    'rejects the Windows reserved name %s',
    (id) => {
      expect(scenarioIdProblem(id)).toMatch(/reserved/);
    },
  );

  it('does not reject ids that merely start with a reserved name', () => {
    expect(isValidScenarioId('console--default')).toBe(true);
    expect(isValidScenarioId('con--default')).toBe(true);
  });

  it('rejects ids that are too long', () => {
    expect(isValidScenarioId('a'.repeat(MAX_SCENARIO_ID_LENGTH))).toBe(true);
    expect(isValidScenarioId('a'.repeat(MAX_SCENARIO_ID_LENGTH + 1))).toBe(false);
  });
});
