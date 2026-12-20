// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasCollabClient } from '@/lib/collab/canvasClient';
import { ThemeProvider } from '../ThemeProvider';
import { ToastProvider } from '../ToastProvider';
import { TooltipProvider } from '../ui';
import { CanvasWorkspace } from './CanvasWorkspace';

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1', name: 'Ada', email: 'ada@example.com' } }),
}));

let frames: Array<(t: number) => void> = [];
const flushFrames = () => {
  const run = frames;
  frames = [];
  act(() => run.forEach((cb) => cb(performance.now())));
};

beforeAll(() => {
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver = RO;
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1000,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 700,
  });
  HTMLElement.prototype.setPointerCapture = () => undefined;
  HTMLElement.prototype.releasePointerCapture = () => undefined;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  window.requestAnimationFrame = ((cb: (t: number) => void) => {
    frames.push(cb);
    return frames.length;
  }) as typeof window.requestAnimationFrame;
  window.cancelAnimationFrame = (() => {
    frames = [];
  }) as typeof window.cancelAnimationFrame;
});

let client: CanvasCollabClient;

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider>
        <TooltipProvider>
          <ToastProvider>{children}</ToastProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

function mount(role: 'owner' | 'editor' | 'viewer' = 'owner', opts: { autoFit?: boolean } = {}) {
  // A saved view pins the origin to the centre of the 1000x700 test surface and disables the
  // one-time auto-fit, so shapes seeded after mount do not move the viewport under the pointer.
  if (!opts.autoFit) {
    localStorage.setItem(
      'collabdocs-canvas-viewport:doc-1',
      JSON.stringify({ x: 500, y: 350, zoom: 1 }),
    );
  }
  render(
    <CanvasWorkspace client={client} docId="doc-1" role={role} user={{ id: 'u1', name: 'Ada' }} />,
    {
      wrapper: Providers,
    },
  );
  return screen.getByTestId('canvas-surface');
}

const key = (k: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(window, {
    key: k,
    code: init.code ?? (k.length === 1 ? `Key${k.toUpperCase()}` : k),
    ...init,
  });

/** Drags on the surface: down, move(s), up. Coordinates are screen pixels (viewport is 1000x700, origin centred). */
function drag(
  surface: HTMLElement,
  from: [number, number],
  to: [number, number],
  extra: PointerEventInit = {},
) {
  fireEvent.pointerDown(surface, {
    clientX: from[0],
    clientY: from[1],
    button: 0,
    pointerId: 1,
    ...extra,
  });
  fireEvent.pointerMove(surface, {
    clientX: (from[0] + to[0]) / 2,
    clientY: (from[1] + to[1]) / 2,
    pointerId: 1,
    ...extra,
  });
  flushFrames();
  fireEvent.pointerMove(surface, { clientX: to[0], clientY: to[1], pointerId: 1, ...extra });
  flushFrames();
  fireEvent.pointerUp(surface, {
    clientX: to[0],
    clientY: to[1],
    button: 0,
    pointerId: 1,
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  frames = [];
  client = new CanvasCollabClient('doc-1', { id: 'u1', name: 'Ada' });
  vi.spyOn(client, 'connect').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  client.destroy();
  vi.restoreAllMocks();
});

describe('CanvasWorkspace', () => {
  it('renders the tools, an empty-state, and zoom controls', () => {
    mount();
    expect(screen.getByRole('toolbar', { name: 'Drawing tools' })).toBeTruthy();
    expect(screen.getByText('Your canvas is empty')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom options' }).textContent).toBe('100%');
  });

  it('draws a rectangle with the rectangle tool, selects it, and reverts to the select tool', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    const shapes = client.getShapes();
    expect(shapes).toHaveLength(1);
    expect(shapes[0]).toMatchObject({ kind: 'rect', x: -200, y: -150, width: 160, height: 100 });
    const panel = screen.getByRole('complementary', { name: 'Properties' });
    expect(within(panel).getByText('Rectangle')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('creates a default-size shape on a plain click', () => {
    const surface = mount();
    key('o');
    fireEvent.pointerDown(surface, { clientX: 500, clientY: 350, button: 0, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 500, clientY: 350, button: 0, pointerId: 1 });
    expect(client.getShapes()[0]).toMatchObject({ kind: 'ellipse', width: 150, height: 100 });
  });

  it('undoes and redoes with the keyboard', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    expect(client.getShapes()).toHaveLength(1);
    key('z', { ctrlKey: true, code: 'KeyZ' });
    expect(client.getShapes()).toHaveLength(0);
    key('z', { ctrlKey: true, shiftKey: true, code: 'KeyZ' });
    expect(client.getShapes()).toHaveLength(1);
  });

  it('moves a shape by dragging and records one undo step', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    const before = client.getShapes()[0]!;
    drag(surface, [380, 250], [440, 290]);
    const moved = client.getShapes()[0]!;
    expect(moved.x - before.x).toBe(60);
    expect(moved.y - before.y).toBe(40);
    key('z', { ctrlKey: true, code: 'KeyZ' });
    expect(client.getShapes()[0]!.x).toBe(before.x);
    expect(client.getShapes()).toHaveLength(1);
  });

  it('resizes from a corner handle', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    // The south-east handle sits at the bottom-right corner of the box: (460, 300) on screen.
    drag(surface, [460, 300], [560, 380]);
    expect(client.getShapes()[0]).toMatchObject({ width: 260, height: 180 });
  });

  it('deletes the selection with Backspace', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    key('Backspace', { code: 'Backspace' });
    expect(client.getShapes()).toHaveLength(0);
    key('z', { ctrlKey: true, code: 'KeyZ' });
    expect(client.getShapes()).toHaveLength(1);
  });

  it('edits text in place on double-click and commits on blur', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    fireEvent.doubleClick(surface, { clientX: 380, clientY: 250 });
    const area = screen.getByLabelText('Text content') as HTMLTextAreaElement;
    fireEvent.change(area, { target: { value: 'Hello canvas' } });
    fireEvent.blur(area);
    expect(client.getShapes()[0]!.text).toBe('Hello canvas');
    expect(screen.queryByLabelText('Text content')).toBeNull();
  });

  it('adds text with the text tool and discards it when left empty', () => {
    const surface = mount();
    key('t');
    fireEvent.pointerDown(surface, { clientX: 400, clientY: 300, button: 0, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 400, clientY: 300, button: 0, pointerId: 1 });
    const area = screen.getByLabelText('Text content');
    fireEvent.blur(area);
    expect(client.getShapes()).toHaveLength(0);
  });

  it('draws arrows and freehand strokes', () => {
    const surface = mount();
    key('a');
    drag(surface, [300, 300], [500, 300]);
    expect(client.getShapes()[0]).toMatchObject({ kind: 'arrow' });
    expect(JSON.parse(client.getShapes()[0]!.points)).toHaveLength(2);

    key('p');
    fireEvent.pointerDown(surface, { clientX: 300, clientY: 500, button: 0, pointerId: 1 });
    for (const [x, y] of [
      [320, 520],
      [340, 510],
      [360, 540],
      [380, 520],
    ] as const) {
      fireEvent.pointerMove(surface, { clientX: x, clientY: y, pointerId: 1 });
      flushFrames();
    }
    fireEvent.pointerUp(surface, { clientX: 380, clientY: 520, button: 0, pointerId: 1 });
    expect(client.getShapes().some((s) => s.kind === 'draw')).toBe(true);
  });

  it('erases what the eraser drags over with trail and fade animation', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    const id = client.getShapes()[0]!.id;
    key('e');
    fireEvent.pointerDown(surface, { clientX: 350, clientY: 250, button: 0, pointerId: 1 });
    fireEvent.pointerMove(surface, { clientX: 400, clientY: 260, pointerId: 1 });
    flushFrames();
    expect(screen.getByTestId('eraser-trail')).toBeTruthy();
    expect(screen.getByTestId('eraser-cursor')).toBeTruthy();
    expect(surface.querySelector(`[data-shape-id="${id}"]`)!.getAttribute('opacity')).toBe('0.25');
    fireEvent.pointerUp(surface, { clientX: 400, clientY: 260, button: 0, pointerId: 1 });
    expect(client.getShapes()).toHaveLength(0);
  });

  it('marquee-selects several shapes and offers alignment', () => {
    const surface = mount();
    act(() => {
      client.createShapes([
        { kind: 'rect', x: -300, y: -100, width: 100, height: 60 },
        { kind: 'rect', x: 0, y: 50, width: 100, height: 60 },
      ]);
    });
    drag(surface, [100, 100], [900, 600]);
    const panel = screen.getByRole('complementary', { name: 'Properties' });
    expect(within(panel).getByText('2 items')).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Align left' }));
    const xs = client.getShapes().map((s) => s.x);
    expect(new Set(xs).size).toBe(1);
  });

  it('inserts a template from the library and a single asset on click', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Templates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert template Flowchart' }));
    expect(client.getShapes().length).toBeGreaterThan(8);
    fireEvent.click(screen.getByRole('button', { name: 'Elements' }));
    const before = client.getShapes().length;
    fireEvent.click(screen.getByRole('button', { name: 'Add Star' }));
    expect(client.getShapes()).toHaveLength(before + 1);
  });

  it('lists layers and locks one', () => {
    mount();
    act(() => {
      client.createShapes([
        { kind: 'rect', x: 0, y: 0, width: 100, height: 60, name: 'Hero card' },
      ]);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Layers' }));
    expect(screen.getByText('Hero card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lock Hero card' }));
    expect(client.getShapes()[0]!.locked).toBe(true);
  });

  it('changes properties from the panel', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    const panel = screen.getByRole('complementary', { name: 'Properties' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Fill #fef08a' }));
    expect(client.getShapes()[0]!.fill).toBe('#fef08a');
    fireEvent.change(within(panel).getByRole('slider', { name: 'Opacity' }), {
      target: { value: '40' },
    });
    expect(client.getShapes()[0]!.opacity).toBe(40);
  });

  it('zooms with ctrl+wheel and pans with the wheel', () => {
    const surface = mount();
    fireEvent.wheel(surface, { deltaY: -100, ctrlKey: true, clientX: 500, clientY: 350 });
    const pct = Number.parseInt(
      screen.getByRole('button', { name: 'Zoom options' }).textContent ?? '0',
      10,
    );
    expect(pct).toBeGreaterThan(100);
    const before = screen.getByRole('button', { name: 'Zoom options' }).textContent;
    fireEvent.wheel(surface, { deltaY: 80, deltaX: 0, clientX: 500, clientY: 350 });
    expect(screen.getByRole('button', { name: 'Zoom options' }).textContent).toBe(before);
  });

  it('copies and pastes through clipboard events', () => {
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    const store: Record<string, string> = {};
    const dt = {
      setData: (k: string, v: string) => void (store[k] = v),
      getData: (k: string) => store[k] ?? '',
      files: [] as File[],
    };
    const fire = (type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { clipboardData: dt });
      act(() => void window.dispatchEvent(e));
    };
    fire('copy');
    expect(store['text/plain']).toContain('collabdocs-canvas:v1:');
    fire('paste');
    expect(client.getShapes()).toHaveLength(2);
  });

  it('keeps viewers read-only', () => {
    const surface = mount('viewer');
    expect((screen.getByRole('button', { name: 'Rectangle' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    key('r');
    drag(surface, [300, 200], [460, 300]);
    expect(client.getShapes()).toHaveLength(0);
  });

  it('opens the shortcuts dialog with ?', () => {
    mount();
    key('?', { code: 'Slash', shiftKey: true });
    expect(screen.getByText('Keyboard shortcuts', { selector: 'h2' })).toBeTruthy();
  });
});

describe('CanvasWorkspace interactions', () => {
  const seedRect = (
    over: Partial<Parameters<CanvasCollabClient['createShapes']>[0][number]> = {},
  ) => {
    let id = '';
    act(() => {
      id = client.createShapes([
        { kind: 'rect', x: -50, y: -50, width: 100, height: 100, ...over },
      ])[0]!.id;
    });
    return id;
  };
  const worldTransform = (surface: HTMLElement) =>
    surface.querySelector('svg g')!.getAttribute('transform');

  it('creates sticky notes and keeps their text', () => {
    const surface = mount();
    key('s');
    fireEvent.pointerDown(surface, { clientX: 500, clientY: 350, button: 0, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 500, clientY: 350, button: 0, pointerId: 1 });
    fireEvent.change(screen.getByLabelText('Text content'), { target: { value: 'Remember' } });
    fireEvent.blur(screen.getByLabelText('Text content'));
    expect(client.getShapes()[0]).toMatchObject({
      kind: 'sticky',
      text: 'Remember',
      fill: '#fef08a',
      x: -85,
      y: -70,
    });
  });

  it('creates text boxes with content and undoes them in one step', () => {
    const surface = mount();
    key('t');
    fireEvent.pointerDown(surface, { clientX: 400, clientY: 300, button: 0, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 400, clientY: 300, button: 0, pointerId: 1 });
    fireEvent.change(screen.getByLabelText('Text content'), { target: { value: 'Title' } });
    fireEvent.blur(screen.getByLabelText('Text content'));
    expect(client.getShapes()[0]).toMatchObject({ kind: 'text', text: 'Title' });
    key('z', { ctrlKey: true, code: 'KeyZ' });
    expect(client.getShapes()).toHaveLength(0);
  });

  it('rotates from the rotation handle', () => {
    const surface = mount();
    seedRect();
    fireEvent.pointerDown(surface, { clientX: 500, clientY: 350, button: 0, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 500, clientY: 350, button: 0, pointerId: 1 });
    drag(surface, [500, 274], [600, 350]);
    expect(client.getShapes()[0]!.rotation).toBe(90);
  });

  it('drags a line endpoint', () => {
    const surface = mount();
    key('a');
    drag(surface, [300, 300], [500, 300]);
    drag(surface, [500, 300], [500, 400]);
    const arrow = client.getShapes()[0]!;
    expect(arrow).toMatchObject({ x: -200, y: -50, width: 200, height: 100 });
    expect(JSON.parse(arrow.points)).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('resizes a multi-selection as a group', () => {
    const surface = mount();
    act(() => {
      client.createShapes([
        { kind: 'rect', x: -300, y: -100, width: 100, height: 60 },
        { kind: 'rect', x: 0, y: 50, width: 100, height: 60 },
      ]);
    });
    drag(surface, [100, 100], [900, 600]);
    drag(surface, [600, 460], [700, 560]);
    const widths = client.getShapes().map((sh) => sh.width);
    expect(widths).toEqual([125, 125]);
  });

  it('refuses to move locked shapes but lets you unlock them from the panel', () => {
    const surface = mount();
    const id = seedRect({ locked: true });
    drag(surface, [500, 350], [560, 400]);
    expect(client.getShapes().find((sh) => sh.id === id)!.x).toBe(-50);
    const panel = screen.getByRole('complementary', { name: 'Properties' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Unlock' }));
    expect(client.getShapes().find((sh) => sh.id === id)!.locked).toBe(false);
  });

  it('duplicates with alt-drag', () => {
    const surface = mount();
    seedRect();
    drag(surface, [500, 350], [600, 350], { altKey: true });
    const shapes = client.getShapes();
    expect(shapes).toHaveLength(2);
    expect(new Set(shapes.map((sh) => sh.x))).toEqual(new Set([-50, 50]));
  });

  it('adds to the selection with shift-click', () => {
    const surface = mount();
    act(() => {
      client.createShapes([
        { kind: 'rect', x: -300, y: -100, width: 100, height: 60 },
        { kind: 'rect', x: 0, y: 50, width: 100, height: 60 },
      ]);
    });
    fireEvent.pointerDown(surface, { clientX: 250, clientY: 280, button: 0, pointerId: 1 });
    fireEvent.pointerUp(surface, { clientX: 250, clientY: 280, button: 0, pointerId: 1 });
    fireEvent.pointerDown(surface, {
      clientX: 550,
      clientY: 430,
      button: 0,
      pointerId: 1,
      shiftKey: true,
    });
    fireEvent.pointerUp(surface, {
      clientX: 550,
      clientY: 430,
      button: 0,
      pointerId: 1,
      shiftKey: true,
    });
    expect(
      within(screen.getByRole('complementary', { name: 'Properties' })).getByText('2 items'),
    ).toBeTruthy();
  });

  it('pans with space+drag and with the hand tool, without touching content', () => {
    const surface = mount();
    seedRect();
    key(' ', { code: 'Space' });
    drag(surface, [500, 350], [560, 380]);
    fireEvent.keyUp(window, { key: ' ', code: 'Space' });
    expect(worldTransform(surface)).toBe('translate(560 380) scale(1)');
    key('h');
    drag(surface, [100, 100], [90, 90]);
    expect(worldTransform(surface)).toBe('translate(550 370) scale(1)');
    expect(client.getShapes()[0]!.x).toBe(-50);
  });

  it('zooms to fit with Shift+1', () => {
    window.matchMedia = ((q: string) => ({
      matches: q.includes('reduced-motion'),
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    const surface = mount();
    seedRect({ x: 3000, y: 2000 });
    key('1', { shiftKey: true, code: 'Digit1' });
    expect(worldTransform(surface)).not.toBe('translate(500 350) scale(1)');
  });

  it('nudges with arrow keys and re-stacks with bracket shortcuts', () => {
    mount();
    const a = seedRect({ x: 0, y: 0 });
    const b = seedRect({ x: 200, y: 0 });
    // Selecting via the layers panel avoids depending on hit-testing here.
    fireEvent.click(screen.getByRole('button', { name: 'Layers' }));
    fireEvent.click(
      screen
        .getAllByRole('option')
        .find((o) => o.getAttribute('aria-selected') !== null)!
        .querySelector('button')!,
    );
    key('ArrowRight', { shiftKey: true, code: 'ArrowRight' });
    const moved = client.getShapes().find((sh) => sh.x === 10 || sh.x === 210);
    expect(moved).toBeTruthy();
    const selected = client.getShapes().find((sh) => sh.id === a || sh.id === b)!;
    const order = () => client.getShapes().map((sh) => sh.id);
    const before = order();
    const top = before[before.length - 1]!;
    key('[', { ctrlKey: true, code: 'BracketLeft' });
    // The selected layer was the top-most row, so sending it backward changes the stack.
    expect(order()).not.toEqual(before);
    expect(order()[order().length - 1]).not.toBe(top);
    void selected;
  });

  it('inserts a dropped library asset at the drop point', () => {
    const surface = mount();
    fireEvent.dragOver(surface, {
      dataTransfer: { types: ['application/x-collabdocs-asset'], dropEffect: 'none' },
    });
    // jsdom drag events carry no coordinates, so attach them explicitly.
    const drop = createEvent.drop(surface, {
      dataTransfer: {
        types: ['application/x-collabdocs-asset'],
        getData: (t: string) => (t === 'application/x-collabdocs-asset' ? 'v-star' : ''),
        files: [],
      },
    });
    Object.defineProperty(drop, 'clientX', { value: 600 });
    Object.defineProperty(drop, 'clientY', { value: 400 });
    fireEvent(surface, drop);
    const star = client.getShapes()[0]!;
    expect(star).toMatchObject({ kind: 'shape', src: 'star' });
    expect(star.x + star.width / 2).toBe(100);
    expect(star.y + star.height / 2).toBe(50);
  });

  it("shows collaborators' cursors and selections", () => {
    mount();
    const id = seedRect();
    act(() => {
      (client.awareness.getStates() as Map<number, unknown>).set(999, {
        user: { id: 'u2', name: 'Grace', color: '#e11d48' },
        pointer: { x: 20, y: 30 },
        selection: [id],
      });
      client.awareness.emit('update', [{ added: [999], updated: [], removed: [] }, 'remote']);
    });
    const overlay = screen.getByTestId('canvas-overlay');
    expect(within(overlay).getAllByText('Grace').length).toBeGreaterThanOrEqual(2);
  });

  it('writes valid wire ops for every field it can touch', async () => {
    const { canvasOpSchema } = await import('@collabdocs/shared');
    const sent: unknown[] = [];
    const doc = (client as unknown as { canvasDoc: { createShape: (s: unknown) => unknown[] } })
      .canvasDoc;
    const surface = mount();
    key('r');
    drag(surface, [300, 200], [460, 300]);
    const ops = doc.createShape({
      id: 'x',
      kind: 'shape',
      zIndex: 'V',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      stroke: 'auto',
      strokeWidth: 2,
      strokeStyle: 'dashed',
      opacity: 80,
      rotation: 15,
      radius: 4,
      fontSize: 12,
      fontFamily: 'hand',
      textAlign: 'left',
      color: 'auto',
      points: '[[0,0],[1,1]]',
      src: 'star',
      locked: false,
      name: 'n',
    });
    for (const op of ops) sent.push(canvasOpSchema.safeParse(op).success);
    expect(sent.every(Boolean)).toBe(true);
  });

  it('fits existing content on first open when there is no saved view', () => {
    seedRect({ x: 3000, y: 2000 });
    const surface = mount('owner', { autoFit: true });
    expect(worldTransform(surface)).not.toBe('translate(500 350) scale(1)');
  });

  it('restores the saved view for the canvas', () => {
    localStorage.setItem(
      'collabdocs-canvas-viewport:doc-1',
      JSON.stringify({ x: 40, y: 60, zoom: 2 }),
    );
    render(
      <CanvasWorkspace
        client={client}
        docId="doc-1"
        role="owner"
        user={{ id: 'u1', name: 'Ada' }}
      />,
      {
        wrapper: Providers,
      },
    );
    expect(screen.getByRole('button', { name: 'Zoom options' }).textContent).toBe('200%');
  });

  it('never writes NaN when a drop carries no coordinates', () => {
    const surface = mount();
    fireEvent.drop(surface, {
      dataTransfer: {
        types: ['application/x-collabdocs-asset'],
        getData: (t: string) => (t === 'application/x-collabdocs-asset' ? 'v-star' : ''),
        files: [],
      },
    });
    const star = client.getShapes()[0]!;
    expect(Number.isFinite(star.x) && Number.isFinite(star.y)).toBe(true);
    expect(star.x + star.width / 2).toBe(0);
  });

  it('supports board styles, monochrome mode, random colors, and shortcuts', () => {
    const surface = mount();

    expect(surface.style.backgroundImage).toBe('');
    key('g');
    expect(surface.style.backgroundImage).toContain('radial-gradient');
    key('g');
    expect(surface.style.backgroundImage).toBe('');

    key('b');
    expect(surface.style.backgroundColor).toBe('rgb(251, 248, 241)');
    key('b');
    expect(surface.style.backgroundColor).toBe('rgb(53, 104, 78)');

    key('c');
    key('r');
    drag(surface, [200, 150], [320, 230]);
    key('r');
    drag(surface, [360, 150], [480, 230]);
    const rects = client.getShapes();
    expect(rects).toHaveLength(2);
    expect(rects[0]!.fill).not.toBe(rects[1]!.fill);

    key('m');
    expect(surface.style.backgroundColor).toBe('rgb(53, 104, 78)');
    const firstRectEl = surface.querySelector(`[data-shape-id="${rects[0]!.id}"] rect`)!;
    expect(firstRectEl.getAttribute('stroke')).toBe('#000000');
    expect(firstRectEl.getAttribute('fill')).toBe('#ffffff');
  });
});
