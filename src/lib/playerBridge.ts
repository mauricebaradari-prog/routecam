// One place for the few values the video player and the map share outside React state:
// the YouTube player, the latest editor state and the "seeking right now" flag.
// They stay on `window` (handy for debugging in the browser console), but code reads and
// writes them only through these functions.
import type { EditorState } from '@/hooks/useEditorState';

type Player = NonNullable<Window['__YT_PLAYER']>;

export const ytPlayer = (): Player | undefined => (typeof window === 'undefined' ? undefined : window.__YT_PLAYER);
export const setYtPlayer = (p: Player | undefined) => { window.__YT_PLAYER = p; };

export const editorState = (): EditorState | undefined => (typeof window === 'undefined' ? undefined : window.__EDITOR_STATE);
export const setEditorState = (s: EditorState) => { window.__EDITOR_STATE = s; };

export const isScrubbing = () => typeof window !== 'undefined' && !!window.__IS_SCRUBBING;
export const setScrubbing = (on: boolean) => { window.__IS_SCRUBBING = on; };

/** Seek the video without the player's own state events feeding back into the map for `quietMs`. */
export function seekQuietly(seconds: number, quietMs = 500) {
  const p = ytPlayer();
  if (!p?.seekTo) return;
  setScrubbing(true);
  p.seekTo(seconds, true);
  setTimeout(() => setScrubbing(false), quietMs);
}
