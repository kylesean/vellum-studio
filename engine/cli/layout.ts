/**
 * Static layout lint for custom TSX episodes.
 *
 * `audit` can verify structure, schema and timing, but until now nothing looked at
 * whether two pieces of type were stacked on top of each other. The bug that
 * motivated this — a caption landing 10px above a hand-drawn rule — is invisible to
 * every other check.
 *
 * Design constraints, learned the hard way:
 *   - Boxes are compared ONLY inside the same `<Scene>` block. Two shots never render
 *     together, so comparing them yields nothing but noise (a first version reported
 *     28 false collisions on a known-good episode).
 *   - A box needs an explicit `left` AND `width` (or `right`) before it can be proven
 *     to intersect horizontally. Guessing the horizontal extent produced almost all
 *     of the remaining false positives.
 *   - Findings are warnings. A regex lint that blocks a build would be worse than no
 *     lint; anything authoritative belongs in a real browser measurement pass.
 */

export interface LayoutBox {
  /** 1-based line of the `top` literal that positioned this box. */
  line: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  size: number;
  /** Short source excerpt for the warning message. */
  label: string;
}

export interface LayoutFinding {
  a: LayoutBox;
  b: LayoutBox;
  overlapY: number;
  overlapX: number;
}

/** Approximate line box height per px of font size (EB Garamond's ~1.35 ratio). */
const LINE_RATIO = 1.35;

/** Frame width used to resolve `right:` offsets into an absolute x. */
const FRAME_W = 1080;

interface SceneSlice {
  startLine: number;
  text: string;
}

/** Splits source into `<Scene ...>…</Scene>` regions, plus a synthetic whole-file slice. */
function splitScenes(source: string): SceneSlice[] {
  const lines = source.split('\n');
  const slices: SceneSlice[] = [];
  let openAt = -1;

  for (let i = 0; i < lines.length; i++) {
    if (/<Scene\b/.test(lines[i]) && openAt === -1) openAt = i;
    else if (/<\/Scene>/.test(lines[i]) && openAt !== -1) {
      slices.push({ startLine: openAt, text: lines.slice(openAt, i + 1).join('\n') });
      openAt = -1;
    }
  }
  // Content outside any Scene (shared primitives) is linted as one region: those
  // elements are invoked from inside scenes, so their declared geometry still counts.
  if (openAt !== -1) slices.push({ startLine: openAt, text: lines.slice(openAt).join('\n') });
  return slices;
}

/** Reads one numeric property (`top: 566,`, `left: 96,`) from a style-object window. */
function numProp(window: string, key: 'top' | 'left' | 'right' | 'width'): number | undefined {
  const m = window.match(new RegExp(`\\b${key}:\\s*(-?\\d+(?:\\.\\d+)?)\\s*,`));
  return m ? Number(m[1]) : undefined;
}

/**
 * Extracts absolutely-positioned type boxes from one scene region.
 *
 * A candidate must carry a vertical position, a font size and enough horizontal
 * information (left+width, or left+right) to be placed on a real rectangle.
 */
export function extractLayoutBoxes(sceneText: string, lineOffset = 0): LayoutBox[] {
  const lines = sceneText.split('\n');
  const boxes: LayoutBox[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const topM = line.match(/\btop:\s*(-?\d+(?:\.\d+)?)\s*,/) ?? line.match(/\by=\{(-?\d+(?:\.\d+)?)\}/);
    if (!topM) continue;
    const top = Number(topM[1]);
    if (!Number.isFinite(top)) continue;

    // The style object for this element, bounded to a short window.
    const windowEnd = Math.min(lines.length, i + 24);
    const window = lines.slice(i, windowEnd).join('\n');

    const sizeM =
      window.match(/font:\s*fontCss\([^,]+,\s*(\d+(?:\.\d+)?)\)/) ??
      window.match(/\bsize=\{(\d+(?:\.\d+)?)\}/) ??
      window.match(/\bfontSize:\s*(\d+(?:\.\d+)?)/);
    if (!sizeM) continue;
    const size = Number(sizeM[1]);
    if (size < 12) continue;

    const left = numProp(window, 'left');
    const right = numProp(window, 'right');
    const width = numProp(window, 'width');

    let x0: number;
    let x1: number;
    if (left !== undefined && width !== undefined) {
      x0 = left;
      x1 = left + width;
    } else if (left !== undefined && right !== undefined) {
      x0 = left;
      x1 = FRAME_W - right;
    } else {
      // Without a provable horizontal extent we cannot assert a collision.
      continue;
    }

    boxes.push({
      line: i + 1 + lineOffset,
      top,
      bottom: top + size * LINE_RATIO,
      left: x0,
      right: x1,
      size,
      label: line.trim().slice(0, 72),
    });
  }

  return boxes;
}

/**
 * Reports type boxes inside the same scene whose rectangles intersect by more than
 * half the shorter box's height. Half a line box is unambiguously a collision rather
 * than tight leading, which keeps deliberate dense stacks quiet.
 */
export function findLayoutCollisions(source: string): LayoutFinding[] {
  const findings: LayoutFinding[] = [];

  for (const slice of splitScenes(source)) {
    const boxes = extractLayoutBoxes(slice.text, slice.startLine);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (a.line === b.line) continue;
        // NOTE: no "encloses" exemption here. A 122px word box fully covering a 36px
        // caption box IS the bug this lint exists to catch — an earlier version
        // treated it as benign nesting and reported zero collisions on a fixture
        // built from the exact overlap that shipped.

        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        if (overlapY <= 0 || overlapX <= 0) continue;

        const shorter = Math.min(a.bottom - a.top, b.bottom - b.top);
        if (shorter <= 0 || overlapY / shorter <= 0.5) continue;

        findings.push({ a, b, overlapY, overlapX });
      }
    }
  }

  return findings;
}
