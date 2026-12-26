import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Paper } from "../types";
import type { AttemptRecord } from "./attempts";

const db = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rows: new Map<string, any>(),
  available: true,
}));

vi.mock("idb", () => {
  const guard = () => {
    if (!db.available) throw new Error("IndexedDB is unavailable.");
  };
  const handle = {
    get: async (_store: string, key: string) => {
      guard();
      return db.rows.get(key);
    },
    put: async (_store: string, value: Record<string, unknown>) => {
      guard();
      db.rows.set(String(value.id), value);
    },
    delete: async (_store: string, key: string) => {
      guard();
      db.rows.delete(key);
    },
    getAllFromIndex: async () => {
      guard();
      return [...db.rows.values()];
    },
    transaction: () => ({
      objectStore: () => ({
        get: async (key: string) => {
          guard();
          return db.rows.get(key);
        },
        put: async (value: Record<string, unknown>) => {
          guard();
          db.rows.set(String(value.id), value);
        },
      }),
      done: Promise.resolve(),
    }),
  };
  return { openDB: vi.fn(async () => handle) };
});

const supa = vi.hoisted(() => ({
  insert: vi.fn(async (_notebooks: unknown[], _profile: unknown) => 1),
  remove: vi.fn(async (_name: string, _profile: unknown) => true),
}));

vi.mock("./supabase", () => ({
  isSupabaseConfigured: false,
  supabase: { from: vi.fn() },
  canUseCloudSync: (profile: { plan_tier?: string } | null) =>
    Boolean(
      profile &&
        (profile.plan_tier === "pro" ||
          profile.plan_tier === "pro_plus" ||
          profile.plan_tier === "ultra"),
    ),
  syncRevisionNotebooks: (notebooks: unknown[], profile: unknown) =>
    supa.insert(notebooks, profile),
  deleteRevisionNotebookFromCloud: (name: string, profile: unknown) =>
    supa.remove(name, profile),
}));

import {
  CUSTOM_NOTEBOOKS_KEY,
  DEFAULT_REVISION_NOTEBOOK,
  EMPTY_MISTAKE_FILTERS,
  ERROR_TAGS,
  MISTAKE_PAGE_SIZE,
  addToRevisionNotebook,
  collectMistakeEntries,
  createCustomNotebook,
  deleteCustomNotebook,
  deleteMistake,
  filterMistakes,
  getMistake,
  hasActiveMistakeFilters,
  hasNotebook,
  listMistakes,
  listNotebooks,
  mergeMistakeEntry,
  mistakeSearchText,
  mistakeSummary,
  normalizeMistakeEntry,
  normalizeMistakeEntries,
  notebookCounts,
  paginateMistakes,
  recordReattemptOutcome,
  removeNotebookMembership,
  restoreDeletedMistake,
  toggleNotebookMembership,
  upsertMistakes,
  type MistakeEntry,
} from "./mistakesStore";

function makeEntry(overrides: Partial<MistakeEntry> = {}): MistakeEntry {
  return {
    id: "paper::q1",
    questionId: "q1",
    testId: "paper",
    testTitle: "Paper One",
    subject: "Physics",
    chapter: "Kinematics",
    difficulty: "Medium",
    questionNumber: 1,
    questionSnapshot: {
      statement: "A body moves with $v = u + at$",
      options: [
        { id: "A", text: "1" },
        { id: "B", text: "2" },
        { id: "C", text: "3" },
        { id: "D", text: "4" },
      ],
      correctAnswer: "B",
      diagramRef: null,
      questionNumber: 1,
      solution: "",
    },
    wrongCount: 1,
    lastStatus: "incorrect",
    errorTag: null,
    masteryStatus: "active",
    notebookIds: [],
    personalNote: "",
    updatedAt: 100,
    ...overrides,
  };
}

// jsdom ships no IndexedDB; the mocked `openDB` owns the in-memory store.
vi.stubGlobal("indexedDB", {});

beforeEach(() => {
  localStorage.clear();
  db.rows.clear();
  db.available = true;
});

describe("Task 4.1 — questionNumber, solution and safe normalisers", () => {
  it("collects the printed questionNumber and inline solution, never the raw id", () => {
    const paper = {
      paperId: "paper",
      title: "Paper One",
      durationMinutes: 180,
      marking: { correct: 4, incorrect: -1, unattempted: 0 },
      questions: [
        {
          id: "jm_2026_04_02_s1_q21",
          questionNumber: 21,
          subject: "Physics",
          type: "single",
          chapter: "Kinematics",
          difficulty: "Medium",
          question: "Printed question",
          options: [
            { id: "A", text: "1" },
            { id: "B", text: "2" },
            { id: "C", text: "3" },
            { id: "D", text: "4" },
          ],
          correctAnswer: "B",
          solution: "  Worked $x$  ",
        },
      ],
    } as unknown as Paper;
    const attempt = {
      attemptId: "attempt-1",
      testId: "paper",
      testTitle: "Paper One",
      questionMetrics: [
        {
          qId: "jm_2026_04_02_s1_q21",
          questionNumber: 21,
          subject: "Physics",
          chapter: "Kinematics",
          difficulty: "Medium",
          type: "single",
          selectedAnswer: "A",
          correctAnswer: "B",
          status: "incorrect",
          timeSec: 40,
          answeredBucket: 0,
          bookmarked: false,
        },
      ],
    } as unknown as AttemptRecord;

    const [entry] = collectMistakeEntries(paper, attempt);

    expect(entry.questionNumber).toBe(21);
    expect(entry.questionSnapshot.questionNumber).toBe(21);
    expect(entry.questionSnapshot.solution).toBe("Worked $x$");
    expect(entry.questionId).toBe("jm_2026_04_02_s1_q21");
  });

  it("falls back to the paper's 1-based index when no number was printed", () => {
    const paper = {
      paperId: "paper",
      title: "Paper One",
      durationMinutes: 180,
      marking: { correct: 4, incorrect: -1, unattempted: 0 },
      questions: [
        {
          id: "q1",
          subject: "Physics",
          type: "single",
          chapter: "Kinematics",
          difficulty: "Medium",
          question: "One",
          options: [],
          correctAnswer: "A",
          solution: "",
        },
      ],
    } as unknown as Paper;
    const attempt = {
      attemptId: "attempt-1",
      testId: "paper",
      testTitle: "Paper One",
      questionMetrics: [
        {
          qId: "q1",
          questionNumber: 0,
          subject: "Physics",
          chapter: "Kinematics",
          difficulty: "Medium",
          type: "single",
          selectedAnswer: null,
          correctAnswer: "A",
          status: "incorrect",
          timeSec: 10,
          answeredBucket: null,
          bookmarked: false,
        },
      ],
    } as unknown as AttemptRecord;

    const [entry] = collectMistakeEntries(paper, attempt);
    expect(entry.questionNumber).toBe(1);
  });

  it("seeds questionNumber and solution when creating a notebook entry", async () => {
    const created = await addToRevisionNotebook("paper::q7", {
      questionId: "q7",
      testId: "paper",
      testTitle: "Paper One",
      subject: "Chemistry",
      chapter: "Mole concept",
      difficulty: "Easy",
      questionSnapshot: {
        statement: "How many moles?",
        options: [],
        correctAnswer: "2",
        diagramRef: null,
        questionNumber: 7,
        solution: "Use $n = m/M$",
      },
    });

    expect(created?.questionNumber).toBe(7);
    expect(created?.questionSnapshot.solution).toBe("Use $n = m/M$");
    expect(created?.notebookIds).toContain(DEFAULT_REVISION_NOTEBOOK);
  });

  it("normalises corrupt payloads without throwing and defaults legacy numbers", () => {
    expect(normalizeMistakeEntry(null)).toBeNull();
    expect(normalizeMistakeEntry("garbage")).toBeNull();
    expect(normalizeMistakeEntry([])).toBeNull();
    expect(normalizeMistakeEntry({})).toBeNull();

    const legacy = normalizeMistakeEntry({
      id: "paper::q1",
      subject: "Chemistry",
      chapter: "Mole concept",
      questionSnapshot: { statement: "Legacy", options: [] },
    });
    expect(legacy?.questionNumber).toBe(1);
    expect(legacy?.questionSnapshot.questionNumber).toBe(1);
    expect(legacy?.subject).toBe("Chemistry");

    const numbered = normalizeMistakeEntry(makeEntry({ questionNumber: 7 }));
    expect(numbered?.questionNumber).toBe(7);
  });

  it("normalises arrays but rejects non-arrays", () => {
    expect(normalizeMistakeEntries(null)).toEqual([]);
    expect(normalizeMistakeEntries("garbage")).toEqual([]);
    expect(normalizeMistakeEntries({})).toEqual([]);
    expect(normalizeMistakeEntries([{}])).toEqual([]);

    const rows = normalizeMistakeEntries([makeEntry(), {}, null]);
    expect(rows).toHaveLength(1);
    expect(rows[0].questionNumber).toBe(1);
  });

  it("degrades to an empty list / undefined when storage is unavailable", async () => {
    db.available = false;

    await expect(listMistakes()).resolves.toEqual([]);
    await expect(listMistakes({ throwOnError: true })).rejects.toThrow();
    await expect(getMistake("paper::q1")).resolves.toBeUndefined();
  });

  it("normalises a legacy stored row read back from IndexedDB", async () => {
    db.rows.set("legacy", {
      id: "legacy",
      subject: "Physics",
      chapter: "Kinematics",
      questionSnapshot: { statement: "Old row", options: [] },
    });

    const entry = await getMistake("legacy");
    expect(entry?.questionNumber).toBe(1);
    expect(entry?.questionSnapshot.questionNumber).toBe(1);
  });
});

describe("Task 4.2 — mergeMistakeEntry and reattempt counters", () => {
  it("preserves tags, notebooks, notes and questionNumber while bumping wrongCount", () => {
    const existing = makeEntry({
      errorTag: "Conceptual Gap",
      notebookIds: ["revision", "custom-x"],
      personalNote: "Read again",
      questionNumber: 21,
      wrongCount: 2,
      masteryStatus: "mastered",
    });
    const incoming = makeEntry({
      questionNumber: 21,
      wrongCount: 1,
      lastStatus: "incorrect",
      updatedAt: 200,
    });

    const merged = mergeMistakeEntry(existing, incoming);

    expect(merged.errorTag).toBe("Conceptual Gap");
    expect(merged.notebookIds).toEqual(["revision", "custom-x"]);
    expect(merged.personalNote).toBe("Read again");
    expect(merged.questionNumber).toBe(21);
    expect(merged.wrongCount).toBe(3);
    expect(merged.masteryStatus).toBe("reattempted");
    expect(merged.updatedAt).toBe(200);

    expect(mergeMistakeEntry(undefined, incoming)).toBe(incoming);
  });

  it("upsertMistakes merges an existing row instead of duplicating it", async () => {
    db.rows.set("paper::q1", makeEntry({ wrongCount: 2 }));

    const saved = await upsertMistakes([makeEntry({ updatedAt: 300 })]);

    expect(db.rows.size).toBe(1);
    expect(saved).toHaveLength(1);
    expect(saved[0].wrongCount).toBe(3);
  });

  it("recordReattemptOutcome increments attempts and streak only while correct", async () => {
    db.rows.set(
      "paper::q1",
      makeEntry({ reattemptCount: 2, correctStreak: 1 }),
    );

    const correct = await recordReattemptOutcome("paper::q1", true);
    expect(correct?.reattemptCount).toBe(3);
    expect(correct?.correctStreak).toBe(2);
    expect(correct?.masteryStatus).toBe("mastered");

    const incorrect = await recordReattemptOutcome("paper::q1", false);
    expect(incorrect?.reattemptCount).toBe(4);
    expect(incorrect?.correctStreak).toBe(0);
    expect(incorrect?.masteryStatus).toBe("reattempted");

    await expect(recordReattemptOutcome("missing", true)).resolves.toBeNull();
  });
});

describe("Task 4.3 — multi-axis filtering", () => {
  it("exports the five canonical tags and an inactive default filter set", () => {
    expect(ERROR_TAGS).toEqual([
      "Conceptual Gap",
      "Formula Forgotten",
      "Silly Mistake",
      "Time Pressure",
      "Misread Question",
    ]);
    expect(hasActiveMistakeFilters(EMPTY_MISTAKE_FILTERS)).toBe(false);
    expect(
      hasActiveMistakeFilters({ ...EMPTY_MISTAKE_FILTERS, search: "x" }),
    ).toBe(true);
    expect(
      hasActiveMistakeFilters({ ...EMPTY_MISTAKE_FILTERS, subject: "Physics" }),
    ).toBe(true);
  });

  const conceptual = makeEntry({
    id: "paper::q1",
    testTitle: "Mechanics Paper",
    chapter: "Kinematics",
    subject: "Physics",
    errorTag: "Conceptual Gap",
    notebookIds: ["revision"],
    questionSnapshot: {
      ...makeEntry().questionSnapshot,
      statement: "Projectile motion",
    },
  });
  const mole = makeEntry({
    id: "paper::q2",
    testId: "paper",
    testTitle: "Mole Paper",
    subject: "Chemistry",
    chapter: "Mole concept",
    errorTag: null,
    masteryStatus: "mastered",
    notebookIds: [],
    personalNote: "Forgot Avogadro",
  });
  const calculus = makeEntry({
    id: "paper::q3",
    testTitle: "Calculus Paper",
    subject: "Mathematics",
    chapter: "Calculus",
    errorTag: "Silly Mistake",
    notebookIds: ["custom-x"],
  });
  const entries = [conceptual, mole, calculus];

  it("combines subject, tag, mastery, notebook and case-insensitive search", () => {
    expect(
      filterMistakes(entries, { ...EMPTY_MISTAKE_FILTERS, subject: "Chemistry" }),
    ).toEqual([mole]);
    expect(
      filterMistakes(entries, {
        ...EMPTY_MISTAKE_FILTERS,
        errorTag: "untagged",
      }),
    ).toEqual([mole]);
    expect(
      filterMistakes(entries, { ...EMPTY_MISTAKE_FILTERS, mastery: "mastered" }),
    ).toEqual([mole]);
    expect(
      filterMistakes(entries, { ...EMPTY_MISTAKE_FILTERS, mastery: "pending" }),
    ).toEqual([conceptual, calculus]);
    expect(
      filterMistakes(entries, {
        ...EMPTY_MISTAKE_FILTERS,
        notebook: "revision",
      }),
    ).toEqual([conceptual]);
    expect(
      filterMistakes(entries, {
        ...EMPTY_MISTAKE_FILTERS,
        notebook: "untagged",
      }),
    ).toEqual([mole]);

    expect(
      filterMistakes(entries, {
        ...EMPTY_MISTAKE_FILTERS,
        search: "  AVOGADRO ",
      }),
    ).toEqual([mole]);
    expect(
      filterMistakes(entries, { ...EMPTY_MISTAKE_FILTERS, search: "mole paper" }),
    ).toEqual([mole]);
    expect(
      filterMistakes(entries, {
        subject: "Physics",
        errorTag: "Conceptual Gap",
        mastery: "pending",
        notebook: "revision",
        search: "projectile",
      }),
    ).toEqual([conceptual]);
    expect(mistakeSearchText(conceptual)).toContain("projectile motion");
  });

  it("returns the full list for the empty filter set and none for a miss", () => {
    expect(filterMistakes(entries, EMPTY_MISTAKE_FILTERS)).toHaveLength(3);
    expect(
      filterMistakes(entries, { ...EMPTY_MISTAKE_FILTERS, search: "zzz" }),
    ).toEqual([]);
  });
});

describe("Task 4.4 — zero-safe summary metrics", () => {
  it("returns all zeros and no NaN for an empty list", () => {
    const summary = mistakeSummary([]);

    expect(summary).toEqual({
      total: 0,
      mastered: 0,
      pending: 0,
      inNotebook: 0,
      byTag: [],
      topTag: null,
    });
    expect(Number.isFinite(summary.total)).toBe(true);
    expect(Number.isFinite(summary.pending)).toBe(true);
  });

  it("counts mastered, pending, notebook and tag breakdown", () => {
    const summary = mistakeSummary([
      makeEntry({ id: "a", errorTag: "Conceptual Gap", notebookIds: ["revision"] }),
      makeEntry({ id: "b", masteryStatus: "mastered", errorTag: null }),
      makeEntry({ id: "c", errorTag: "Conceptual Gap", notebookIds: ["custom-x"] }),
    ]);

    expect(summary.total).toBe(3);
    expect(summary.mastered).toBe(1);
    expect(summary.pending).toBe(2);
    expect(summary.inNotebook).toBe(1);
    expect(summary.byTag).toEqual([
      { tag: "Conceptual Gap", count: 2 },
      { tag: "Untagged", count: 1 },
    ]);
    expect(summary.topTag).toBe("Conceptual Gap");
  });
});

describe("Task 4.5 — notebook helpers, custom notebooks and deletion", () => {
  it("toggles default membership without mutating the entry", () => {
    const entry = makeEntry({ notebookIds: ["custom-x"], updatedAt: 100 });

    expect(hasNotebook(entry)).toBe(false);
    const added = toggleNotebookMembership(entry, undefined, 500);
    expect(added.notebookIds).toEqual(["custom-x", "revision"]);
    expect(added.updatedAt).toBe(500);
    expect(entry.notebookIds).toEqual(["custom-x"]);

    const removed = toggleNotebookMembership(added, undefined, 600);
    expect(removed.notebookIds).toEqual(["custom-x"]);
    expect(removed.updatedAt).toBe(600);
  });

  it("counts notebook membership and seeds zeros for known notebooks", () => {
    const entries = [
      makeEntry({ id: "a", notebookIds: ["revision"] }),
      makeEntry({ id: "b", notebookIds: ["custom-x"] }),
    ];

    expect(notebookCounts([])).toEqual({ revision: 0 });
    expect(notebookCounts(entries, ["revision", "custom-x", "unused"])).toEqual({
      revision: 1,
      "custom-x": 1,
      unused: 0,
    });
  });

  it("removes a notebook id and deletes a mistake row", async () => {
    db.rows.set(
      "paper::q1",
      makeEntry({ notebookIds: ["revision", "custom-x"] }),
    );

    const updated = await removeNotebookMembership("paper::q1", "custom-x");
    expect(updated?.notebookIds).toEqual(["revision"]);
    expect(db.rows.has("paper::q1")).toBe(true);

    await expect(deleteMistake("paper::q1")).resolves.toBe(true);
    expect(db.rows.has("paper::q1")).toBe(false);
    await expect(deleteMistake("missing")).resolves.toBe(true);
  });

  it("surfaces storage failures as a false delete instead of throwing", async () => {
    db.available = false;
    await expect(deleteMistake("paper::q1")).resolves.toBe(false);
  });

  it("restores a deleted row without overwriting newer work", async () => {
    const deleted = makeEntry({ personalNote: "Original", wrongCount: 2 });
    await restoreDeletedMistake(deleted);
    expect((await getMistake(deleted.id))?.personalNote).toBe("Original");
    db.rows.set(deleted.id, makeEntry({ personalNote: "Newer", wrongCount: 3 }));
    const restored = await restoreDeletedMistake(deleted);
    expect(restored.personalNote).toBe("Newer");
    expect(restored.wrongCount).toBe(3);
  });

  it("reads custom notebooks safely and persists trimmed names", () => {
    expect(listNotebooks()).toEqual([]);
    localStorage.setItem(CUSTOM_NOTEBOOKS_KEY, "{not json");
    expect(listNotebooks()).toEqual([]);

    const created = createCustomNotebook("  Rotate  ");
    expect(created?.name).toBe("Rotate");
    expect(listNotebooks()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(CUSTOM_NOTEBOOKS_KEY) ?? "[]")).toHaveLength(1);

    expect(createCustomNotebook("   ")).toBeNull();
    expect(createCustomNotebook("rotate")).toBeNull();
  });

  it("returns null instead of throwing when localStorage refuses the write", () => {
    const spy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });

    expect(createCustomNotebook("Rotate")).toBeNull();
    spy.mockRestore();
  });

  it("keeps the default notebook and strips a deleted custom id from mistakes", async () => {
    const created = createCustomNotebook("Rotate");
    expect(created).not.toBeNull();
    db.rows.set(
      "paper::q1",
      makeEntry({ notebookIds: ["revision", created?.id ?? ""] }),
    );

    await expect(deleteCustomNotebook(DEFAULT_REVISION_NOTEBOOK)).resolves.toBe(
      false,
    );
    expect(listNotebooks()).toHaveLength(1);

    await expect(deleteCustomNotebook(created?.id ?? "")).resolves.toBe(true);
    expect(listNotebooks()).toHaveLength(0);

    const row = db.rows.get("paper::q1") as MistakeEntry;
    expect(row.notebookIds).toEqual(["revision"]);
    expect(db.rows.has("paper::q1")).toBe(true);
  });
});

describe("Task 4.6 — bounded page slices", () => {
  it("exposes a positive page size", () => {
    expect(MISTAKE_PAGE_SIZE).toBe(12);
  });

  it("slices a large list and clamps invalid page numbers", () => {
    const items = Array.from({ length: 30 }, (_, index) => index);

    const first = paginateMistakes(items, 1);
    expect(first).toMatchObject({ page: 1, pageCount: 3, total: 30 });
    expect(first.items).toHaveLength(12);

    const last = paginateMistakes(items, 3);
    expect(last.items).toHaveLength(6);

    for (const page of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 99]) {
      const clamped = paginateMistakes(items, page);
      expect(clamped.page).toBeGreaterThanOrEqual(1);
      expect(clamped.page).toBeLessThanOrEqual(clamped.pageCount);
      expect(clamped.items.length).toBeGreaterThan(0);
    }
  });

  it("keeps pageCount at least 1 for an empty list", () => {
    expect(paginateMistakes([], 4)).toEqual({
      items: [],
      page: 1,
      pageCount: 1,
      total: 0,
    });
  });
});

function profileOf(tier: string) {
  return {
    id: "user-1",
    email: "aspirant@example.com",
    full_name: null,
    plan_tier: tier,
    pdf_parses_used: 0,
    pdf_parse_limit: 3,
    created_at: "2026-01-01T00:00:00Z",
  } as never;
}

describe("Task 8.12 — revision notebook cloud mirror", () => {
  beforeEach(() => {
    supa.insert.mockReset();
    supa.insert.mockResolvedValue(1);
    supa.remove.mockReset();
    supa.remove.mockResolvedValue(true);
  });

  it("saves locally first in every tier and skips the cloud for Starter", () => {
    const starter = createCustomNotebook("Starter book", profileOf("starter"));
    expect(starter).not.toBeNull();
    expect(listNotebooks().map((notebook) => notebook.name)).toContain(
      "Starter book",
    );
    expect(supa.insert).not.toHaveBeenCalled();

    const ultra = createCustomNotebook("Ultra book", profileOf("ultra"));
    expect(ultra).not.toBeNull();
    expect(listNotebooks()).toHaveLength(2);
    expect(supa.insert).toHaveBeenCalledTimes(1);
    expect(supa.insert).toHaveBeenCalledWith(
      [ultra],
      expect.objectContaining({ plan_tier: "ultra" }),
    );
  });

  it("mirrors Pro trial and Pro Plus notebooks without blocking the local write", () => {
    expect(createCustomNotebook("Trial book", profileOf("pro"))).not.toBeNull();
    expect(
      createCustomNotebook("Pro Plus book", profileOf("pro_plus")),
    ).not.toBeNull();

    expect(supa.insert).toHaveBeenCalledTimes(2);
    expect(listNotebooks()).toHaveLength(2);
  });

  it("keeps the local notebook when the cloud mirror rejects", () => {
    supa.insert.mockRejectedValueOnce(new Error("network down"));

    const created = createCustomNotebook("Offline book", profileOf("ultra"));

    expect(created).not.toBeNull();
    expect(listNotebooks().map((notebook) => notebook.name)).toContain(
      "Offline book",
    );
  });

  it("mirrors deletions for cloud tiers only", async () => {
    const starter = createCustomNotebook("Starter book", profileOf("starter"));
    expect(starter).not.toBeNull();
    await expect(deleteCustomNotebook(starter!.id, profileOf("starter"))).resolves.toBe(
      true,
    );
    expect(supa.remove).not.toHaveBeenCalled();

    const ultra = createCustomNotebook("Ultra book", profileOf("ultra"));
    expect(ultra).not.toBeNull();
    await expect(deleteCustomNotebook(ultra!.id, profileOf("ultra"))).resolves.toBe(
      true,
    );
    expect(supa.remove).toHaveBeenCalledWith(
      "Ultra book",
      expect.objectContaining({ plan_tier: "ultra" }),
    );
  });

  it("preserves local notebooks and mistakes after a downgrade to Starter", async () => {
    createCustomNotebook("Kept book", profileOf("pro_plus"));
    await upsertMistakes([makeEntry({ id: "kept::q1" })]);

    createCustomNotebook("After downgrade", profileOf("starter"));

    expect(listNotebooks().map((notebook) => notebook.name)).toEqual([
      "Kept book",
      "After downgrade",
    ]);
    expect((await listMistakes()).map((entry) => entry.id)).toContain(
      "kept::q1",
    );
  });
});
