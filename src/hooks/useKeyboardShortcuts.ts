import { useEffect, useCallback } from 'react';

interface KeyboardShortcutActions {
  onToggleRecording?: () => void;
  onSave?: () => void;
  onExtractNotes?: () => void;
  onCloseModal?: () => void;
  onToggleSettings?: () => void;
  onRefreshNotes?: () => void;
}

/**
 * Global keyboard shortcuts for the app.
 * 
 * Shortcuts:
 * - Ctrl+Shift+R: Toggle recording start/stop
 * - Ctrl+S: Save to Google Drive
 * - Ctrl+Shift+E: Extract/Generate AI Notes
 * - Ctrl+,: Toggle settings
 * - Ctrl+Shift+F: Refresh notes list
 * - Escape: Close modals/settings
 * 
 * All shortcuts are suppressed when the user is typing in an input/textarea.
 */
export function useKeyboardShortcuts(actions: KeyboardShortcutActions) {
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    // Don't fire shortcuts when typing in inputs (unless it's Escape)
    const target = e.target as HTMLElement;
    const isTyping = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;

    // Escape always works
    if (e.key === 'Escape') {
      e.preventDefault();
      actions.onCloseModal?.();
      return;
    }

    // Skip all other shortcuts when typing
    if (isTyping) return;

    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;

    // Ctrl+Shift+R: Toggle recording
    if (ctrl && shift && e.key === 'R') {
      e.preventDefault();
      actions.onToggleRecording?.();
      return;
    }

    // Ctrl+S: Save
    if (ctrl && !shift && e.key === 's') {
      e.preventDefault();
      actions.onSave?.();
      return;
    }

    // Ctrl+Shift+E: Extract notes
    if (ctrl && shift && e.key === 'E') {
      e.preventDefault();
      actions.onExtractNotes?.();
      return;
    }

    // Ctrl+,: Toggle settings
    if (ctrl && !shift && e.key === ',') {
      e.preventDefault();
      actions.onToggleSettings?.();
      return;
    }

    // Ctrl+Shift+F: Refresh notes
    if (ctrl && shift && e.key === 'F') {
      e.preventDefault();
      actions.onRefreshNotes?.();
      return;
    }
  }, [actions]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}

/**
 * Formats a shortcut for display as tooltip text.
 * Uses ⌘ on Mac, Ctrl on Windows/Linux.
 */
export function formatShortcut(keys: string): string {
  const isMac = navigator.platform.toUpperCase().includes('MAC');
  return keys
    .replace('Ctrl', isMac ? '⌘' : 'Ctrl')
    .replace('Shift', isMac ? '⇧' : 'Shift');
}
