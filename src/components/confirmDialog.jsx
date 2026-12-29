import React from 'react';
import { createRoot } from 'react-dom/client';

/**
 * Ask before doing something, inside the page: resolves true or false.
 * Use this instead of window.confirm: on Windows, Electron can stop sending
 * typing to the page after a native confirm box closes.
 */
export function confirmDialog(message, action) {
  return new Promise((resolve) => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const close = (answer) => {
      document.removeEventListener('keydown', onKey, true);
      root.unmount();
      host.remove();
      resolve(answer);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close(false);
    };
    document.addEventListener('keydown', onKey, true);

    root.render(
      <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 px-4" onClick={() => close(false)}>
        <div role="alertdialog" aria-modal="true" aria-label={message} onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-gray-200 space-y-4">
          <p className="text-sm text-gray-900 break-words" dir="auto">{message}</p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => close(false)}
              className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">Cancel</button>
            <button type="button" onClick={() => close(true)}
              className="px-3 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors">{action}</button>
          </div>
        </div>
      </div>
    );
  });
}
