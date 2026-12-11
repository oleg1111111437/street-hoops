export function seasonFor(date = new Date()) {
  let start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
    end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return {
    id: start.toISOString().slice(0, 7),
    start: start.toISOString(),
    end: end.toISOString(),
  };
}
export const day = (date = new Date()) => date.toISOString().slice(0, 10),
  week = (date = new Date()) => {
    const d = new Date(date);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  };
