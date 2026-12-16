import { describe, expect, it } from 'vitest';
import { SLASH_COMMANDS, filterSlashCommands } from '../slashCommands';

describe('slash command fuzzy filtering', () => {
  it('returns all commands for empty query', () => {
    expect(filterSlashCommands('')).toHaveLength(SLASH_COMMANDS.length);
  });

  it('matches exact prefix, keyword, and fuzzy character subsequences', () => {
    expect(filterSlashCommands('tbl').map((c) => c.id)).toContain('table');
    expect(filterSlashCommands('todo').map((c) => c.id)[0]).toBe('taskList');
    expect(filterSlashCommands('callout').map((c) => c.id)[0]).toBe('callout');
    expect(filterSlashCommands('h2').map((c) => c.id)[0]).toBe('heading2');
    expect(filterSlashCommands('zzzzzz')).toEqual([]);
  });
});
