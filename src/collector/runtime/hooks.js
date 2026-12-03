// Read native URL/Request fields and ordinary data properties only. Calling a second getter or
// string conversion on an application argument could change the operation being observed.
function requestInfo(win, input, init) {
  let raw = null;
  let method = null;
  if (typeof input === 'string') { raw = input; method = 'GET'; }
  else if (win.URL && input instanceof win.URL) {
    raw = Object.getOwnPropertyDescriptor(win.URL.prototype, 'href').get.call(input);
    method = 'GET';
  } else if (win.Request && input instanceof win.Request) {
    raw = Object.getOwnPropertyDescriptor(win.Request.prototype, 'url').get.call(input);
    method = Object.getOwnPropertyDescriptor(win.Request.prototype, 'method').get.call(input);
  }
  if (init != null) {
    const descriptor = Object.getOwnPropertyDescriptor(init, 'method');
    if (descriptor) method = typeof descriptor.value === 'string' ? descriptor.value : null;
    else if ('method' in Object(init)) method = null;
  }
  return {raw, method};
}

function exposedStatus(response, constructor) {
  try {
    const getter = constructor && Object.getOwnPropertyDescriptor(constructor.prototype, 'status')?.get;
    if (getter) return getter.call(response);
    return Object.getOwnPropertyDescriptor(response, 'status')?.value ?? null;
  } catch { return null; }
}

function patch(target, name, build, undo, onError) {
  try {
    const original = target[name];
    if (typeof original !== 'function') return;
    const own = Object.getOwnPropertyDescriptor(target, name);
    const wrapper = build(original);
    target[name] = wrapper;
    if (target[name] !== wrapper) throw new Error('unavailable');
    undo.push(() => {
      if (target[name] !== wrapper) return;
      if (own) Object.defineProperty(target, name, own);
      else delete target[name];
    });
  } catch { onError(name); }
}

export function installHooks(win, observe, onError) {
  const undo = [];
  const cleanups = new Set();
  let listening = true;
  const emit = (info, phase, status) => {
    try { if (listening && info) observe(info, phase, Number.isInteger(status) && status >= 100 && status <= 599 ? status : null); }
    catch { /* Diagnostics must not change the app's result. */ }
  };
  const describe = (args, api) => {
    try {
      const info = api === 'fetch' ? requestInfo(win, args[0], args[1]) : {
        raw: typeof args[1] === 'string' ? args[1] : requestInfo(win, args[1], null).raw,
        method: typeof args[0] === 'string' ? args[0] : null,
      };
      return {...info, api, baseUrl: win.document.baseURI, documentUrl: win.location.href};
    } catch { return {raw: null, method: null, api}; }
  };
  patch(win, 'fetch', original => function (...args) {
    if (!listening) return Reflect.apply(original, this, args);
    const info = describe(args, 'fetch');
    emit(info, 'attempt');
    let value;
    try { value = Reflect.apply(original, this, args); }
    catch (error) { emit(info, 'failure'); throw error; }
    try {
      Promise.prototype.then.call(value, response => {
        emit(info, 'response', exposedStatus(response, win.Response || globalThis.Response));
      }, () => emit(info, 'failure'));
    } catch { /* Non-native wrappers may return something other than a Promise. */ }
    return value;
  }, undo, onError);
  const proto = win.XMLHttpRequest?.prototype;
  if (proto) {
    const pending = new WeakMap();
    patch(proto, 'open', original => function (...args) {
      const result = Reflect.apply(original, this, args);
      if (listening) pending.set(this, describe(args, 'xhr'));
      return result;
    }, undo, onError);
    patch(proto, 'send', original => function (...args) {
      const info = pending.get(this);
      if (!listening || !info) return Reflect.apply(original, this, args);
      emit(info, 'attempt');
      const xhr = this;
      const names = ['load', 'error', 'abort', 'timeout'];
      const cleanup = () => {
        for (const name of names) { try { xhr.removeEventListener(name, finish); } catch { /* inaccessible */ } }
        cleanups.delete(cleanup);
      };
      const finish = event => {
        cleanup();
        emit(info, event.type === 'load' ? 'response' : 'failure', exposedStatus(xhr, win.XMLHttpRequest));
      };
      try {
        cleanups.add(cleanup);
        for (const name of names) xhr.addEventListener(name, finish);
      } catch { cleanup(); }
      try { return Reflect.apply(original, xhr, args); }
      catch (error) { cleanup(); emit(info, 'failure'); throw error; }
    }, undo, onError);
  }
  return () => {
    listening = false;
    for (const cleanup of [...cleanups]) cleanup();
    for (const restore of undo.reverse()) { try { restore(); } catch { /* A later replacement owns the property. */ } }
  };
}
