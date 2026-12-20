// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Select } from './index';

describe('Select', () => {
  afterEach(() => {
    cleanup();
  });

  it('opens a custom menu and calls onChange with the chosen option', async () => {
    const onChange = vi.fn();
    render(
      <Select
        label="Invite role"
        value="editor"
        onChange={onChange}
        options={[
          { value: 'owner', label: 'Owner', description: 'Full access' },
          { value: 'editor', label: 'Editor', description: 'Can edit content' },
          { value: 'viewer', label: 'Viewer', description: 'Read-only' },
        ]}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Invite role' });
    expect(trigger.textContent).toContain('Editor');

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    const viewerItem = await screen.findByRole('menuitem', { name: /Viewer/i });
    expect(screen.getByText('Full access')).toBeTruthy();

    fireEvent.click(viewerItem);
    expect(onChange).toHaveBeenCalledWith('viewer');
  });
});
