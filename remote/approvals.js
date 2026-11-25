// Approval codes that survive between requests. A preview and the apply that follows it are two separate requests, and the hosted server
// is built again for each one, so the codes live in the user's own database. Every operation reloads the stored state first and saves
// right after changing it (the database is synchronous, so nothing else can run in between).
import { ApprovalStore } from "../src/approval.js";

export class PersistentApprovalStore extends ApprovalStore {
  constructor(sql, options) {
    super(options);
    this.sql = sql;
    sql.exec("CREATE TABLE IF NOT EXISTS approvals (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL)");
  }

  load() {
    const row = this.sql.exec("SELECT data FROM approvals WHERE id = 1").toArray()[0];
    const data = row ? JSON.parse(row.data) : { tokens: [], executed: [] };
    this.tokens = new Map(data.tokens);
    this.executed = new Map(data.executed);
  }

  save() {
    this.prune();
    const data = JSON.stringify({ tokens: [...this.tokens], executed: [...this.executed] });
    this.sql.exec("INSERT INTO approvals (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data", data);
  }

  issue(...args) {
    this.load();
    try {
      return super.issue(...args);
    } finally {
      this.save();
    }
  }

  precheck(...args) {
    this.load();
    try {
      return super.precheck(...args);
    } finally {
      this.save();
    }
  }

  consume(...args) {
    this.load();
    try {
      return super.consume(...args);
    } finally {
      this.save();
    }
  }

  recentRepeat(...args) {
    this.load();
    return super.recentRepeat(...args);
  }

  recordExecuted(...args) {
    this.load();
    try {
      return super.recordExecuted(...args);
    } finally {
      this.save();
    }
  }

  clear() {
    this.sql.exec("DELETE FROM approvals");
    this.tokens = new Map();
    this.executed = new Map();
  }
}
