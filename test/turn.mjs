export function capture() {
  const turn = {};
  function record(event) {
    if (event.event === 'turn') Object.assign(turn, event);
  }
  return { turn, logger: { debug: record, info: record, warn: record, error: record } };
}
