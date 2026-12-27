(() => {
  if (window.desktop) return;

  let nextId = 1;
  const pending = new Map();
  const listeners = {
    resume: [],
    lock: [],
    sync: null,
    close: null,
  };

  function post(payload) {
    window.ipc.postMessage(JSON.stringify(payload));
  }

  function invoke(method, args) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      post({ kind: 'invoke', id, method, args });
    });
  }

  Object.defineProperty(window, '__iwriteResolve', {
    value(id, ok, value) {
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      if (ok) entry.resolve(value);
      else entry.reject(new Error(typeof value === 'string' ? value : 'IPC error'));
    },
    configurable: false,
    enumerable: false,
    writable: false,
  });

  Object.defineProperty(window, '__iwriteEvent', {
    value(name, payload) {
      if (name === 'resume') {
        for (const fn of listeners.resume) {
          try { fn(); } catch {}
        }
        return;
      }
      if (name === 'lock') {
        for (const fn of listeners.lock) {
          try { fn(); } catch {}
        }
        return;
      }
      if (name === 'closing') {
        const fn = listeners.close;
        if (!fn) {
          post({ kind: 'ready_close', ok: true });
          return;
        }
        Promise.resolve()
          .then(() => fn())
          .then(
            ok => post({ kind: 'ready_close', ok: Boolean(ok) }),
            () => post({ kind: 'ready_close', ok: false })
          );
        return;
      }
      if (name === 'incoming') {
        const nonce = payload && payload.nonce;
        const box = payload && payload.box;
        const fn = listeners.sync;
        if (!fn) {
          post({ kind: 'sync_return', nonce, result: null });
          return;
        }
        Promise.resolve()
          .then(() => fn(nonce, box))
          .then(
            result => post({ kind: 'sync_return', nonce, result: result ?? null }),
            () => post({ kind: 'sync_return', nonce, result: null })
          );
      }
    },
    configurable: false,
    enumerable: false,
    writable: false,
  });

  const desktopApi = Object.freeze({
    pages: (op,data) => invoke('pages',[op,data]),
    hello: verify => invoke('hello', [Boolean(verify)]),
    load: previous => invoke('load', [Boolean(previous)]),
    save: (raw, recover) => invoke('save', [raw, Boolean(recover)]),
    backupZip: (stamp, data) => invoke('backupZip', [stamp, data]),
    readDrafts: files => invoke('readDrafts', [files]),
    saveDrafts: (raw, changes, recovery, migrating) => invoke('saveDrafts', [raw, changes, recovery, migrating]),
    revealDraft: path => invoke('revealDraft', [path]),
    assistant: (op, id, value = '') => invoke('assistant', [op, id, value]),
    exportFile: (name, data) => invoke('export', [name, data]),
    host: (on, mode) => invoke('host', [on, mode ?? null]),
    localKey: wrapped => invoke('localKey', [wrapped || '']),
    onResume: fn => { if (typeof fn === 'function') listeners.resume.push(fn); },
    onSync: fn => { if (typeof fn === 'function') listeners.sync = fn; },
    onClose: fn => { if (typeof fn === 'function') listeners.close = fn; },
    onLock: fn => { if (typeof fn === 'function') listeners.lock.push(fn); },
    win: cmd => post({ kind: 'win', cmd }),
  });

  Object.defineProperty(window, 'desktop', {
    value: desktopApi,
    configurable: false,
    enumerable: true,
    writable: false,
  });

  // Block F5 and Ctrl+R refresh shortcuts to match Electron behavior
  window.addEventListener('keydown', e => {
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  // Native frameless header drag & double-click maximize
  const isNoDrag = el => Boolean(
    el && el.closest('button, input, select, textarea, a, [data-act], dialog, #windows, #quick, #nav, #bookBar')
  );

  document.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const header = e.target && e.target.closest && e.target.closest('header');
    if (!header || isNoDrag(e.target)) return;
    if (e.detail === 2) {
      e.preventDefault();
      post({ kind: 'win', cmd: 'max' });
    } else if (e.detail === 1) {
      post({ kind: 'win', cmd: 'drag' });
    }
  });

  // Notify host once first frame is painted to show window cleanly with zero white flash
  const notifyReady = () => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      post({ kind: 'ready' });
    }));
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', notifyReady, { once: true });
  } else {
    notifyReady();
  }
})();
