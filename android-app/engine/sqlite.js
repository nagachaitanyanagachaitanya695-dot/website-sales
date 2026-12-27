// node:sqlite, as far as src/ uses it, on top of sql.js (SQLite compiled for the browser).
let SQL = null;
export const setSql = (s) => { SQL = s; };
export const opened = { db: null };

const clean = (v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v);

export class DatabaseSync {
  constructor(bytes) {
    this.raw = new SQL.Database(bytes instanceof Uint8Array ? bytes : undefined);
    this.dirty = false; this.onWrite = () => {};
    opened.db = this;
  }
  exec(sql) {
    this.raw.exec(sql);
    if (!/^\s*(BEGIN|PRAGMA)/i.test(sql)) this.onWrite();
  }
  prepare(sql) {
    const self = this;
    const query = (args, first) => {
      const st = self.raw.prepare(sql); const out = [];
      try { st.bind(args.map(clean)); while (st.step()) { out.push(st.getAsObject()); if (first) break; } } finally { st.free(); }
      return out;
    };
    return {
      all: (...args) => query(args, false),
      get: (...args) => query(args, true)[0],
      run(...args) {
        self.raw.run(sql, args.map(clean));
        const changes = self.raw.getRowsModified();
        const lastInsertRowid = self.raw.exec('SELECT last_insert_rowid()')[0].values[0][0];
        self.onWrite();
        return { changes, lastInsertRowid };
      },
    };
  }
  bytes() {
    const b = this.raw.export();
    this.raw.exec('PRAGMA foreign_keys = ON;'); // export() reopens the database, which resets this
    return b;
  }
}
