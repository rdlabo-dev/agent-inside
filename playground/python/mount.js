export function mount(py, core, { files, session }) {
  py.FS.mkdir('agent_inside');
  py.registerJsModule('turn_wasm', core);
  for (const [path, source] of Object.entries(files)) py.FS.writeFile(path, source);
  py.runPython(session);
  return py.globals.get('Session');
}
