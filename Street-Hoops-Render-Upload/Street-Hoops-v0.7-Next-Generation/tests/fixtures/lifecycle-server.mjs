import { register } from 'node:module';
import { Accounts } from '../../accounts.mjs';

const wall = Date.now;
let offset = 0;
Date.now = () => wall() + offset;

/** @type {Map<string, 'before-commit'|'after-commit'>} */
const faults = new Map();
for (const name of /** @type {const} */ (['settle', 'settleTeam', 'finishSolo'])) {
  const persist = /** @type {(...args: any[]) => any} */ (Accounts.prototype[name]);
  Accounts.prototype[name] = async function (/** @type {any[]} */ ...args) {
    const fault = faults.get(name);
    if (!fault) return persist.apply(this, args);
    if (fault === 'after-commit') {
      await persist.apply(this, args);
      process.send?.({ type: 'fault', stage: fault, id: args[0] });
      throw Error('Fixture lost the committed receipt before delivery');
    }
    const exec = this.db.exec;
    this.db.exec = function (sql) {
      if (sql === 'COMMIT') throw Error('Fixture stopped the transaction at commit');
      return exec.call(this, sql);
    };
    try {
      return await persist.apply(this, args);
    } finally {
      this.db.exec = exec;
      process.send?.({ type: 'fault', stage: fault, id: args[0] });
    }
  };
}
const finish = Symbol.for('street-hoops.test.finish');
process.on('message', (/** @type {any} */ command) => {
  if (command.type === 'advance') offset += command.ms;
  if (command.type === 'finish') Reflect.set(globalThis, finish, command.winner);
  if (command.type === 'fault') {
    if (command.stage) faults.set(command.method, command.stage);
    else faults.delete(command.method);
  }
  process.send?.({ type: 'ack', command: command.type });
});
register('./lifecycle-simulation-loader.mjs', import.meta.url);
const { startFromEnvironment } = await import('../../server/bootstrap.mjs');
await startFromEnvironment();

// The HTTP listener keeps the fixture alive. The test control channel must not
// keep the process alive after the HTTP listener has shut down.
process.channel?.unref();
