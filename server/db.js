import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import {
  cleanGrade, cleanSettings, cleanSubject, cleanYear, defaultSettings, nextColor, autoShort, ValidationError,
} from '../public/js/model.js';
import { schoolYearOf, schoolYearLabel } from '../public/js/calc.js';

const BACKUPS_TO_KEEP = 30;

export class NotFoundError extends Error {}

const today = () => new Date().toLocaleDateString('sv-SE'); // JJJJ-MM-TT in Ortszeit

export function openStore(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'noten.db'));
  // Jedes Schuljahr hat eigene Bewertung und eigene Fächer; Noten hängen am Fach.
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS years (year INTEGER PRIMARY KEY, settings TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS subjects (
      id TEXT PRIMARY KEY, year INTEGER NOT NULL REFERENCES years(year) ON DELETE CASCADE,
      name TEXT NOT NULL, short TEXT NOT NULL, color TEXT NOT NULL,
      core INTEGER NOT NULL, profile_id TEXT, weight REAL NOT NULL, sort INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS grades (
      id TEXT PRIMARY KEY, subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      type_id TEXT NOT NULL, value REAL NOT NULL, scale TEXT NOT NULL, date TEXT NOT NULL,
      title TEXT NOT NULL, factor REAL NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);

  const sql = {
    years: db.prepare('SELECT * FROM years ORDER BY year'),
    year: db.prepare('SELECT * FROM years WHERE year = ?'),
    putYear: db.prepare('INSERT INTO years (year,settings) VALUES (?,?) ON CONFLICT(year) DO UPDATE SET settings = excluded.settings'),
    deleteYear: db.prepare('DELETE FROM years WHERE year = ?'),
    subjects: db.prepare('SELECT * FROM subjects ORDER BY year, sort, name'),
    subjectsOf: db.prepare('SELECT * FROM subjects WHERE year = ? ORDER BY sort, name'),
    subject: db.prepare('SELECT * FROM subjects WHERE id = ?'),
    insertSubject: db.prepare('INSERT INTO subjects (id,year,name,short,color,core,profile_id,weight,sort) VALUES (?,?,?,?,?,?,?,?,?)'),
    updateSubject: db.prepare('UPDATE subjects SET name=?, short=?, color=?, core=?, profile_id=?, weight=? WHERE id=?'),
    deleteSubject: db.prepare('DELETE FROM subjects WHERE id = ?'),
    maxSort: db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM subjects'),
    grades: db.prepare('SELECT * FROM grades ORDER BY date, created_at'),
    grade: db.prepare('SELECT * FROM grades WHERE id = ?'),
    insertGrade: db.prepare('INSERT INTO grades (id,subject_id,type_id,value,scale,date,title,factor,note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)'),
    updateGrade: db.prepare('UPDATE grades SET subject_id=?, type_id=?, value=?, scale=?, date=?, title=?, factor=?, note=? WHERE id=?'),
    deleteGrade: db.prepare('DELETE FROM grades WHERE id = ?'),
    usedTypes: db.prepare('SELECT DISTINCT g.type_id AS id FROM grades g JOIN subjects s ON s.id = g.subject_id WHERE s.year = ?'),
  };

  const toYear = (r) => ({ year: r.year, settings: JSON.parse(r.settings) });
  const toSubject = (r) => ({
    id: r.id, year: r.year, name: r.name, short: r.short, color: r.color, core: !!r.core,
    profileId: r.profile_id, weight: r.weight,
  });
  const toGrade = (r) => ({
    id: r.id, subjectId: r.subject_id, typeId: r.type_id, value: r.value, scale: r.scale,
    date: r.date, title: r.title, factor: r.factor, note: r.note, createdAt: r.created_at,
  });

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Es gibt immer mindestens ein Schuljahr. */
  function ensureYear() {
    if (!sql.years.all().length) sql.putYear.run(schoolYearOf(today()), JSON.stringify(defaultSettings()));
  }

  function getSettings(year) {
    const row = sql.year.get(year);
    if (!row) throw new NotFoundError('Dieses Schuljahr gibt es nicht');
    return JSON.parse(row.settings);
  }

  const listSubjects = (year) => (year === undefined ? sql.subjects.all() : sql.subjectsOf.all(year)).map(toSubject);
  const listGrades = () => sql.grades.all().map(toGrade);

  function snapshot() {
    ensureYear();
    return { years: sql.years.all().map(toYear), subjects: listSubjects(), grades: listGrades() };
  }

  function assertUniqueName(year, name, ownId) {
    // In JavaScript vergleichen, weil SQLite Umlaute nicht ohne Groß-/Kleinschreibung vergleicht.
    const lower = name.toLocaleLowerCase('de');
    if (listSubjects(year).some((s) => s.id !== ownId && s.name.toLocaleLowerCase('de') === lower)) {
      throw new ValidationError(`Das Fach „${name}“ gibt es in diesem Schuljahr schon`);
    }
  }

  function insertSubject(subject, id = randomUUID()) {
    getSettings(subject.year);
    assertUniqueName(subject.year, subject.name, id);
    sql.insertSubject.run(id, subject.year, subject.name, subject.short, subject.color, subject.core ? 1 : 0,
      subject.profileId, subject.weight, sql.maxSort.get().m + 1);
    return toSubject(sql.subject.get(id));
  }

  function writeSubject(id, subject) {
    assertUniqueName(subject.year, subject.name, id);
    sql.updateSubject.run(subject.name, subject.short, subject.color, subject.core ? 1 : 0,
      subject.profileId, subject.weight, id);
    return toSubject(sql.subject.get(id));
  }

  function assertGradeRefs(grade) {
    const subject = sql.subject.get(grade.subjectId);
    if (!subject) throw new ValidationError('Dieses Fach gibt es nicht (mehr)');
    if (!getSettings(subject.year).types.some((t) => t.id === grade.typeId)) {
      throw new ValidationError('Diese Leistungsart gibt es nicht (mehr)');
    }
    if (schoolYearOf(grade.date) !== subject.year) {
      throw new ValidationError(`Das Datum liegt nicht im Schuljahr ${schoolYearLabel(subject.year)} (1. August bis 31. Juli)`);
    }
  }

  function insertGrade(grade, id = randomUUID(), createdAt = new Date().toISOString()) {
    sql.insertGrade.run(id, grade.subjectId, grade.typeId, grade.value, grade.scale, grade.date,
      grade.title, grade.factor, grade.note, createdAt);
    return toGrade(sql.grade.get(id));
  }

  return {
    snapshot,
    close: () => db.close(),

    /**
     * Legt ein Schuljahr an. Mit copyFrom werden Bewertung und (auf Wunsch) Fächer übernommen.
     * Ein schon vorhandenes Jahr darf nur neu befüllt werden, solange es keine Fächer hat.
     */
    createYear(input) {
      const year = cleanYear(input?.year);
      const copyFrom = input.copyFrom ? cleanYear(input.copyFrom) : null;
      if (listSubjects(year).length) throw new ValidationError(`Das Schuljahr ${schoolYearLabel(year)} gibt es schon`);
      if (copyFrom === year) throw new ValidationError('Quelle und Ziel sind dasselbe Schuljahr');
      return transaction(() => {
        const settings = copyFrom ? getSettings(copyFrom) : defaultSettings();
        sql.putYear.run(year, JSON.stringify(settings));
        let copied = 0;
        if (copyFrom && input.copySubjects) {
          for (const subject of listSubjects(copyFrom)) {
            insertSubject({ ...subject, year });
            copied++;
          }
        }
        return { year, copied };
      });
    },
    deleteYear(year) {
      if (!sql.deleteYear.run(year).changes) throw new NotFoundError('Dieses Schuljahr gibt es nicht');
      ensureYear();
    },

    createSubject: (input) => insertSubject(cleanSubject(input)),
    updateSubject(id, input) {
      const old = sql.subject.get(id);
      if (!old) throw new NotFoundError('Fach nicht gefunden');
      // Ein Fach bleibt in seinem Schuljahr.
      return writeSubject(id, cleanSubject({ ...input, year: old.year }));
    },
    deleteSubject(id) {
      if (!sql.deleteSubject.run(id).changes) throw new NotFoundError('Fach nicht gefunden');
    },

    /** Legt neue Fächer an und aktualisiert vorhandene (gleicher Name) – nur mit den gelieferten Feldern. */
    importSubjects(year, list) {
      getSettings(year);
      if (!Array.isArray(list) || !list.length || list.length > 100) throw new ValidationError('1 bis 100 Fächer erwartet');
      return transaction(() => {
        let created = 0;
        let updated = 0;
        for (const entry of list) {
          const subjects = listSubjects(year);
          const name = String(entry?.name ?? '').trim();
          const existing = subjects.find((s) => s.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'));
          if (existing) {
            writeSubject(existing.id, cleanSubject({ ...existing, ...entry, year }));
            updated++;
          } else {
            insertSubject(cleanSubject({
              color: nextColor(subjects.map((s) => s.color)), short: autoShort(name), core: false, weight: 1, ...entry, year,
            }));
            created++;
          }
        }
        return { created, updated };
      });
    },

    createGrade(input) {
      const grade = cleanGrade(input);
      assertGradeRefs(grade);
      return insertGrade(grade);
    },
    updateGrade(id, input) {
      if (!sql.grade.get(id)) throw new NotFoundError('Note nicht gefunden');
      const g = cleanGrade(input);
      assertGradeRefs(g);
      sql.updateGrade.run(g.subjectId, g.typeId, g.value, g.scale, g.date, g.title, g.factor, g.note, id);
      return toGrade(sql.grade.get(id));
    },
    deleteGrade(id) {
      if (!sql.deleteGrade.run(id).changes) throw new NotFoundError('Note nicht gefunden');
    },

    /** subjectProfiles: optional { fachId: profilId | null } */
    saveSettings(year, input, subjectProfiles) {
      getSettings(year);
      const settings = cleanSettings(input);
      return transaction(() => {
        const missing = sql.usedTypes.all(year).filter((row) => !settings.types.some((t) => t.id === row.id));
        if (missing.length) throw new ValidationError('Eine Leistungsart mit eingetragenen Noten kann nicht gelöscht werden');
        sql.putYear.run(year, JSON.stringify(settings));
        const valid = new Set(settings.profiles.map((p) => p.id));
        for (const subject of listSubjects(year)) {
          let profileId = subjectProfiles && Object.hasOwn(subjectProfiles, subject.id)
            ? subjectProfiles[subject.id]
            : subject.profileId;
          if (!valid.has(profileId)) profileId = null;
          if (profileId !== subject.profileId) writeSubject(subject.id, { ...subject, profileId });
        }
        return settings;
      });
    },

    exportData() {
      return { app: 'notentracker', version: 1, exportedAt: new Date().toISOString(), ...snapshot() };
    },

    /** Ersetzt den gesamten Bestand. Bei einem Fehler bleibt alles wie vorher. */
    restore(backup) {
      if (backup?.app !== 'notentracker' || backup.version !== 1 || !Array.isArray(backup.years) ||
          !Array.isArray(backup.subjects) || !Array.isArray(backup.grades) || !backup.years.length) {
        throw new ValidationError('Das ist keine Notentracker-Sicherung');
      }
      if (backup.years.length > 50 || backup.subjects.length > 2000 || backup.grades.length > 20000) {
        throw new ValidationError('Die Sicherung ist zu groß');
      }
      const idOf = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : randomUUID());
      return transaction(() => {
        db.exec('DELETE FROM grades; DELETE FROM subjects; DELETE FROM years;');
        for (const entry of backup.years) {
          sql.putYear.run(cleanYear(entry?.year), JSON.stringify(cleanSettings(entry.settings)));
        }
        for (const s of backup.subjects) {
          const subject = cleanSubject(s);
          if (!sql.year.get(subject.year)) throw new ValidationError('Die Sicherung ist unvollständig (Schuljahr fehlt)');
          insertSubject(subject, idOf(s.id));
        }
        for (const g of backup.grades) {
          const grade = cleanGrade(g);
          assertGradeRefs(grade);
          const createdAt = typeof g.createdAt === 'string' ? g.createdAt.slice(0, 30) : undefined;
          insertGrade(grade, idOf(g.id), createdAt);
        }
        return { years: backup.years.length, subjects: backup.subjects.length, grades: backup.grades.length };
      });
    },

    /** Schreibt höchstens eine Sicherung pro Tag nach data/backups (überschreibt die von heute). */
    writeBackup(label = today()) {
      const data = this.exportData();
      if (!data.subjects.length && !data.grades.length) return null;
      const dir = join(dataDir, 'backups');
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${label}.json`);
      writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
      renameSync(`${file}.tmp`, file);
      const daily = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
      for (const old of daily.slice(0, Math.max(0, daily.length - BACKUPS_TO_KEEP))) rmSync(join(dir, old));
      return file;
    },
  };
}
