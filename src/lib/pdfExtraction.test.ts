import { beforeEach, describe, expect, it, vi } from "vitest";
import { isOfficialPyqPaper } from "./difficulty";
import { getLocalPaper, isLocalPaperPointer, registerLocalPaper } from "./localPapers";
import { loadPaperById, paperFromLocalRecord } from "./papers";

const idb = vi.hoisted(() => ({ getPaper: vi.fn() }));
vi.mock("./indexedDb", () => ({ getPaper: idb.getPaper }));
import {
  BatchBudgetError,
  MAX_BATCH_BASE64,
  MAX_EXTRACT_PAGES,
  MAX_PDF_BYTES,
  batchPageImages,
  buildPaper,
  draftsFromExtraction,
  estimateDurationMinutes,
  normalizeAnswerKeyAnswer,
  flaggedQuestionNumbers,
  mergeExtractedAnswerKeys,
  normalizeExtraction,
  parseAnswerKey,
  resolvePaperConfig,
  serializeLocalPointer,
  parseExtractionJson,
  reviewWarnings,
  validatePdfFile,
  type DraftQuestion,
} from "./pdfExtraction";

beforeEach(() => {
  localStorage.clear();
  idb.getPaper.mockReset();
});

describe("MAX_EXTRACT_PAGES", () => {
  it("covers a full 75-question JEE Main paper in one pass", () => {
    expect(MAX_EXTRACT_PAGES).toBe(30);
  });
});

describe("validatePdfFile", () => {
  it("accepts a .pdf announced with the PDF MIME type", () => {
    const result = validatePdfFile({
      name: "jee-main-shift-1.pdf",
      size: 1024,
      type: "application/pdf",
    });

    expect(result.ok).toBe(true);
    expect(result.code).toBeNull();
    expect(result.message).toBeNull();
    expect(result.sizeBytes).toBe(1024);
  });

  it("accepts a .pdf when a Windows browser reports an empty MIME type", () => {
    const result = validatePdfFile({ name: "Physics Paper.PDF", size: 2048, type: "" });

    expect(result.ok).toBe(true);
    expect(result.code).toBeNull();
  });

  it("rejects an explicit non-PDF MIME type even when the name ends in .pdf", () => {
    const result = validatePdfFile({
      name: "disguised.pdf",
      size: 1024,
      type: "text/plain",
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("not-pdf");
    expect(result.message).toBe("Please choose a PDF file.");
  });

  it("rejects a file that is neither a PDF MIME type nor a .pdf name", () => {
    const result = validatePdfFile({ name: "notes.txt", size: 1024, type: "text/plain" });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("not-pdf");
  });

  it("rejects an empty PDF before rendering it", () => {
    const result = validatePdfFile({
      name: "empty.pdf",
      size: 0,
      type: "application/pdf",
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("empty");
    expect(result.message).toContain("empty");
  });

  it("rejects a PDF above the 15 MB limit and names the file and limit", () => {
    const result = validatePdfFile({
      name: "  huge-scan.pdf  ",
      size: MAX_PDF_BYTES + 1,
      type: "application/pdf",
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe("too-large");
    expect(result.message).toContain("15 MB");
    expect(result.message).toContain("huge-scan.pdf");
    expect(result.message).not.toContain("  huge-scan.pdf  ");
  });
});

function page(pageNumber: number, payload: string) {
  return { pageNumber, dataUrl: `data:image/jpeg;base64,${payload}` };
}

describe("batchPageImages", () => {
  it("packs pages two per request by default and strips the data-URL prefix", () => {
    const batches = batchPageImages([
      page(1, "aaa"),
      page(2, "bbb"),
      page(3, "ccc"),
      page(4, "ddd"),
      page(5, "eee"),
    ]);

    expect(batches.map((batch) => batch.length)).toEqual([2, 2, 1]);
    expect(batches[0]).toEqual([
      { page: 1, data: "aaa" },
      { page: 2, data: "bbb" },
    ]);
    expect(batches[2]).toEqual([{ page: 5, data: "eee" }]);
  });

  it("starts a new batch before the base64 budget is exceeded", () => {
    const payload = "x".repeat(40);
    const batches = batchPageImages(
      [page(1, payload), page(2, payload), page(3, payload)],
      10,
      100,
    );

    expect(batches.map((batch) => batch.length)).toEqual([2, 1]);
    for (const batch of batches) {
      const chars = batch.reduce((sum, item) => sum + item.data.length, 0);
      expect(chars).toBeLessThanOrEqual(100);
    }
  });

  it("returns no batches for an empty page list", () => {
    expect(batchPageImages([])).toEqual([]);
  });

  it("rejects a single page that cannot fit the request budget", () => {
    expect(() => batchPageImages([page(7, "x".repeat(120))], 2, 100)).toThrow(
      BatchBudgetError,
    );

    try {
      batchPageImages([page(7, "x".repeat(120))], 2, 100);
    } catch (error) {
      expect(error).toBeInstanceOf(BatchBudgetError);
      expect((error as BatchBudgetError).code).toBe("page-too-large");
      expect((error as BatchBudgetError).pageNumber).toBe(7);
    }
  });

  it("keeps the default budget under Vercel's 4.5 MB body cap", () => {
    expect(MAX_BATCH_BASE64).toBe(3_500_000);
  });
});

describe("parseExtractionJson", () => {
  it("parses a fenced JSON object", () => {
    const parsed = parseExtractionJson('```json\n{"questions":[{"qNum":1}]}\n```');

    expect(parsed).toEqual({ questions: [{ qNum: 1 }] });
  });

  it("extracts the object when the model adds prose around it", () => {
    const parsed = parseExtractionJson(
      'Here are the questions:\n{"questions":[]}\nLet me know if you need more.',
    );

    expect(parsed).toEqual({ questions: [] });
  });

  it("parses a bare array response as an array, not the first nested object", () => {
    const parsed = parseExtractionJson('[{"statementLatex":"Q1"},{"statementLatex":"Q2"}]');

    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(2);
  });

  it("tolerates trailing commas in objects and arrays", () => {
    expect(parseExtractionJson('{"questions":[{"qNum":1},],}')).toEqual({
      questions: [{ qNum: 1 }],
    });
    expect(parseExtractionJson('[{"qNum":1},]')).toEqual([{ qNum: 1 }]);
  });

  it("returns null for garbage and unbalanced output instead of throwing", () => {
    expect(parseExtractionJson("I could not read this PDF.")).toBeNull();
    expect(parseExtractionJson("")).toBeNull();
    expect(parseExtractionJson('{"questions": [')).toBeNull();
    expect(parseExtractionJson("null")).toBeNull();
  });
});

describe("parseAnswerKey", () => {
  it("reads common JEE key formats without converting numeric tokens to letters", () => {
    const key = parseAnswerKey(
      "1:A, 2:(B), 3) C, 4. Option D\n5: 42; 6 - -1.5",
    );

    expect(key).toEqual({
      1: "A",
      2: "(B)",
      3: "C",
      4: "Option D",
      5: "42",
      6: "-1.5",
    });
  });

  it("ignores prose and entries without a question number", () => {
    expect(parseAnswerKey("Answer key below\nnonsense\n1: A")).toEqual({ 1: "A" });
  });
});

describe("normalizeAnswerKeyAnswer", () => {
  it("normalises option letters and 1..4 only for MCQ questions", () => {
    expect(normalizeAnswerKeyAnswer("a", "mcq")).toBe("A");
    expect(normalizeAnswerKeyAnswer("(A)", "mcq")).toBe("A");
    expect(normalizeAnswerKeyAnswer("A.", "mcq")).toBe("A");
    expect(normalizeAnswerKeyAnswer("Option A", "mcq")).toBe("A");
    expect(normalizeAnswerKeyAnswer("1", "mcq")).toBe("A");
    expect(normalizeAnswerKeyAnswer("4", "mcq")).toBe("D");
  });

  it("keeps numerical answers numeric and untouched", () => {
    expect(normalizeAnswerKeyAnswer("1", "numerical")).toBe("1");
    expect(normalizeAnswerKeyAnswer("42", "numerical")).toBe("42");
    expect(normalizeAnswerKeyAnswer("-1.5", "numerical")).toBe("-1.5");
  });

  it("rejects invalid tokens for both types", () => {
    expect(normalizeAnswerKeyAnswer("E", "mcq")).toBeNull();
    expect(normalizeAnswerKeyAnswer("5", "mcq")).toBeNull();
    expect(normalizeAnswerKeyAnswer("abc", "mcq")).toBeNull();
    expect(normalizeAnswerKeyAnswer("", "mcq")).toBeNull();
    expect(normalizeAnswerKeyAnswer("(A)", "numerical")).toBeNull();
    expect(normalizeAnswerKeyAnswer("abc", "numerical")).toBeNull();
  });
});

describe("normalizeExtraction", () => {
  const raw = {
    qNum: 99,
    subject: "maths",
    type: "mcq",
    chapter: "  Kinematics  ",
    difficulty: "Easy",
    statementLatex: "  A body moves at $5 m/s$.  ",
    options: ["(A) 5 m/s", "B) 6 m/s", "3. 7 m/s", "Option D: 8 m/s"],
    hasDiagram: false,
    diagramPage: null,
  };

  it("renumbers 1..N, trims prompts, coerces fields and cleans option labels", () => {
    const result = normalizeExtraction([
      raw,
      { ...raw, statementLatex: "   " },
      { statementLatex: "Second question", subject: "Chemistry", type: "numerical", options: ["x"] },
    ]);

    expect(result).toHaveLength(2);
    expect(result.map((item) => item.qNum)).toEqual([1, 2]);
    expect(result[0].statementLatex).toBe("A body moves at $5 m/s$.");
    expect(result[0].subject).toBe("Mathematics");
    expect(result[0].options).toEqual(["5 m/s", "6 m/s", "7 m/s", "8 m/s"]);
    expect(result[0].chapter).toBe("Kinematics");
    expect(result[0].difficulty).toBe("easy");
    expect(result[1].type).toBe("mcq");
    expect(result[1].options).toEqual(["x", "", "", ""]);
    expect(result[1].needsReview).toBe(true);
  });

  it("accepts { questions } payloads and never throws on garbage", () => {
    expect(normalizeExtraction({ questions: [raw] })).toHaveLength(1);
    expect(normalizeExtraction(null)).toEqual([]);
    expect(normalizeExtraction("nope" as unknown)).toEqual([]);
    expect(normalizeExtraction([null, 7, {}, { statementLatex: 42 }])).toEqual([]);
  });

  it("is applied by draftsFromExtraction so drafts are sequential", () => {
    const drafts = draftsFromExtraction(
      normalizeExtraction([
        { ...raw, statementLatex: "" },
        { ...raw, statementLatex: "Kept" },
      ]),
    );

    expect(drafts.map((draft) => draft.qNum)).toEqual([1]);
    expect(drafts[0].statementLatex).toBe("Kept");
    expect(drafts[0].id).toBe("draft-1");
  });
});

describe("printed answers and solutions", () => {
  const printedMcq = {
    subject: "Physics",
    type: "mcq",
    statementLatex: "Printed answer question",
    options: ["1", "2", "3", "4"],
    hasDiagram: false,
    diagramPage: null,
    sourceNumber: 21,
    correctOption: "(B)",
    solution: "  Use $v = u + at$.  ",
  };

  it("preserves a printed correctOption type-aware and the printed solution", () => {
    const [mcq] = normalizeExtraction([printedMcq]);
    expect(mcq.correctOption).toBe("B");
    expect(mcq.solution).toBe("Use $v = u + at$.");
    expect(mcq.sourceNumber).toBe(21);

    const [numerical] = normalizeExtraction([
      { ...printedMcq, type: "numerical", options: [], correctOption: "42" },
    ]);
    expect(numerical.correctOption).toBe("42");

    const [labelled] = normalizeExtraction([
      { ...printedMcq, correctOption: "Option C" },
    ]);
    expect(labelled.correctOption).toBe("C");
  });

  it("leaves answers and solutions blank when nothing was printed", () => {
    const [question] = normalizeExtraction([
      {
        ...printedMcq,
        correctOption: null,
        solution: undefined,
        sourceNumber: null,
      },
    ]);
    expect(question.correctOption).toBeNull();
    expect(question.solution).toBe("");
    expect(question.sourceNumber).toBeNull();

    const drafts = draftsFromExtraction([question]);
    expect(drafts[0].answer).toBe("");
    expect(drafts[0].solution).toBe("");
  });

  it("seeds draft.answer and draft.solution from what was printed", () => {
    const drafts = draftsFromExtraction(normalizeExtraction([printedMcq]));

    expect(drafts[0].answer).toBe("B");
    expect(drafts[0].solution).toBe("Use $v = u + at$.");
    expect(drafts[0].sourceNumber).toBe(21);
  });
});

describe("mergeExtractedAnswerKeys", () => {
  it("fills only missing answers, preferring the printed sourceNumber", () => {
    const drafts = draftsFromExtraction(
      normalizeExtraction([
        { statementLatex: "Twenty-one", sourceNumber: 21, correctOption: null },
        { statementLatex: "Already keyed", correctOption: "A" },
      ]),
    );

    const merged = mergeExtractedAnswerKeys(drafts, { "21": "(D)", "1": "C" });

    expect(merged[0].answer).toBe("D");
    expect(merged[1].answer).toBe("A");
    expect(merged[0].statementLatex).toBe("Twenty-one");
    expect(merged[0].options).toEqual(drafts[0].options);
  });

  it("falls back to the sequential number and respects each question type", () => {
    const drafts = draftsFromExtraction(
      normalizeExtraction([
        { statementLatex: "Tail one", correctOption: null },
        {
          statementLatex: "Numerical one",
          type: "numerical",
          options: [],
          correctOption: null,
        },
      ]),
    );

    const merged = mergeExtractedAnswerKeys(drafts, { "1": "2", "2": "42" });

    expect(merged[0].answer).toBe("B");
    expect(merged[1].answer).toBe("42");
  });

  it("ignores invalid tokens and unknown numbers without mutating drafts", () => {
    const drafts = draftsFromExtraction(
      normalizeExtraction([{ statementLatex: "No key", correctOption: null }]),
    );

    const merged = mergeExtractedAnswerKeys(drafts, { "1": "E", "9": "A" });

    expect(merged[0].answer).toBe("");
    expect(drafts[0].answer).toBe("");
  });
});

function makeDraft(overrides: Partial<DraftQuestion> = {}): DraftQuestion {
  return {
    id: "draft-1",
    qNum: 1,
    subject: "Physics",
    type: "mcq",
    chapter: "Kinematics",
    difficulty: "medium",
    statementLatex: "Question one",
    options: ["1", "2", "3", "4"],
    hasDiagram: false,
    diagramPage: null,
    answer: "A",
    ...overrides,
  };
}

describe("buildPaper question numbers and answers", () => {
  it("writes sequential questionNumber 1..N", () => {
    const paper = buildPaper(
      [
        makeDraft({ qNum: 7, id: "draft-7" }),
        makeDraft({ qNum: 9, id: "draft-9", type: "numerical", options: [], answer: "42" }),
      ],
      "Custom Paper",
    );

    expect(paper.questions.map((question) => question.questionNumber)).toEqual([1, 2]);
  });

  it("validates the correct answer against the question type", () => {
    const paper = buildPaper(
      [
        makeDraft({ answer: "a" }),
        makeDraft({ qNum: 2, id: "draft-2", answer: "E" }),
        makeDraft({
          qNum: 3,
          id: "draft-3",
          type: "numerical",
          options: [],
          answer: "42",
        }),
      ],
      "Custom Paper",
    );

    expect(paper.questions[0].correctAnswer).toBe("A");
    expect(paper.questions[1].correctAnswer).toBe("");
    expect(paper.questions[2].correctAnswer).toBe("42");
  });

  it("persists an edited solution and defaults it to an empty string", () => {
    const paper = buildPaper(
      [
        makeDraft({ solution: "Use $v = u + at$ and solve." }),
        makeDraft({ qNum: 2, id: "draft-2", answer: "B" }),
      ],
      "With Solutions",
    );

    expect(paper.questions[0].solution).toBe("Use $v = u + at$ and solve.");
    expect(paper.questions[1].solution).toBe("");
  });
});

describe("custom provenance", () => {
  it("marks buildPaper output as custom and non-PYQ", () => {
    const paper = buildPaper([makeDraft()], "Custom Paper");

    expect(paper.source).toBe("custom");
    expect(paper.paperId.startsWith("pdf-")).toBe(true);
    expect(isOfficialPyqPaper(paper)).toBe(false);
  });
});

describe("local paper pointer", () => {
  it("serializes only paperId, title and questionCount", () => {
    const paper = buildPaper(
      [
        makeDraft({
          statementLatex: "SECRET QUESTION TEXT",
          diagram: {
            src: "data:image/jpeg;base64,SECRETBASE64",
            alt: "secret diagram",
          },
        }),
      ],
      "Pointer Paper",
    );

    const raw = serializeLocalPointer(paper);

    expect(JSON.parse(raw)).toEqual({
      paperId: paper.paperId,
      title: "Pointer Paper",
      questionCount: 1,
    });
    expect(raw).not.toContain("SECRET QUESTION");
    expect(raw).not.toContain("data:image");
  });

  it("writes a pointer, reports true, and never reads it back as a paper", () => {
    const paper = buildPaper([makeDraft()], "Pointer");

    expect(registerLocalPaper(paper)).toBe(true);
    const raw = localStorage.getItem(`jee-cbt:local-paper:${paper.paperId}`);
    expect(isLocalPaperPointer(raw)).toBe(true);
    expect(getLocalPaper(paper.paperId)).toBeNull();
  });

  it("returns false when localStorage refuses the write", () => {
    const spy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
      });

    expect(registerLocalPaper(buildPaper([makeDraft()], "No store"))).toBe(
      false,
    );

    spy.mockRestore();
  });

  it("still reads an older full-paper localStorage record", () => {
    const paper = buildPaper([makeDraft()], "Legacy");
    localStorage.setItem(
      `jee-cbt:local-paper:${paper.paperId}`,
      JSON.stringify(paper),
    );

    expect(getLocalPaper(paper.paperId)?.title).toBe("Legacy");
  });
});

describe("paperFromLocalRecord", () => {
  const question = buildPaper([makeDraft()], "T").questions[0];
  const record = {
    id: "pdf-stored",
    title: "Stored Paper",
    sourceFileName: "stored.pdf",
    createdAt: 1,
    questionCount: 1,
    questions: [question],
    origin: "local" as const,
    durationMinutes: 90,
    marking: { correct: 5, incorrect: -2, unattempted: 0 },
    source: "custom" as const,
  };

  it("preserves stored duration, marking and source", () => {
    expect(paperFromLocalRecord(record)).toMatchObject({
      paperId: "pdf-stored",
      title: "Stored Paper",
      durationMinutes: 90,
      marking: { correct: 5, incorrect: -2, unattempted: 0 },
      source: "custom",
    });
  });

  it("falls back to canonical defaults for legacy records", () => {
    const legacy = {
      ...record,
      durationMinutes: undefined,
      marking: undefined,
      source: undefined,
    };

    expect(paperFromLocalRecord(legacy)).toMatchObject({
      durationMinutes: 180,
      marking: { correct: 4, incorrect: -1, unattempted: 0 },
      source: "custom",
    });
  });
});

describe("loadPaperById IndexedDB fallback", () => {
  it("resolves the stored record when localStorage holds only a pointer", async () => {
    const paper = buildPaper([makeDraft()], "Stored");
    localStorage.setItem(
      `jee-cbt:local-paper:${paper.paperId}`,
      serializeLocalPointer(paper),
    );
    idb.getPaper.mockResolvedValue({
      id: paper.paperId,
      title: "Stored from IDB",
      sourceFileName: "stored.pdf",
      createdAt: 1,
      questionCount: 1,
      questions: paper.questions,
      origin: "local",
      durationMinutes: 90,
      marking: { correct: 3, incorrect: -1, unattempted: 0 },
      source: "custom",
    });

    const loaded = await loadPaperById(paper.paperId);

    expect(idb.getPaper).toHaveBeenCalledWith(paper.paperId);
    expect(loaded?.title).toBe("Stored from IDB");
    expect(loaded?.durationMinutes).toBe(90);
    expect(loaded?.source).toBe("custom");
  });

  it("resolves the stored record when localStorage is empty", async () => {
    idb.getPaper.mockResolvedValue({
      id: "pdf-empty-local",
      title: "IDB only",
      sourceFileName: "x.pdf",
      createdAt: 1,
      questionCount: 1,
      questions: buildPaper([makeDraft()], "T").questions,
      origin: "local",
    });

    const loaded = await loadPaperById("pdf-empty-local");

    expect(loaded?.title).toBe("IDB only");
    expect(loaded?.durationMinutes).toBe(180);
  });
});

describe("reviewWarnings", () => {
  it("returns no warnings for a clean draft", () => {
    expect(reviewWarnings([makeDraft()])).toEqual([]);
  });

  it("flags a missing answer key", () => {
    const warnings = reviewWarnings([makeDraft({ answer: "  " })]);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      code: "missing-answer",
      questionNumber: 1,
    });
  });

  it("flags fewer than four, empty or duplicate MCQ options", () => {
    const short = reviewWarnings([
      makeDraft({ options: ["1", "2", "3", ""] }),
    ]);
    expect(short.map((warning) => warning.code)).toEqual(["missing-options"]);

    const duplicate = reviewWarnings([
      makeDraft({ options: ["1", "1", "3", "4"] }),
    ]);
    expect(duplicate.map((warning) => warning.code)).toEqual(["missing-options"]);

    const numerical = reviewWarnings([
      makeDraft({ type: "numerical", options: [], answer: "42" }),
    ]);
    expect(numerical).toEqual([]);
  });

  it("flags a figure that was never attached", () => {
    const warnings = reviewWarnings([makeDraft({ hasDiagram: true })]);

    expect(warnings.map((warning) => warning.code)).toEqual([
      "diagram-not-attached",
    ]);
  });

  it("does not warn about an empty solution on a raw import", () => {
    const warnings = reviewWarnings([
      makeDraft({ solution: "" } as Partial<DraftQuestion>),
    ]);

    expect(warnings).toEqual([]);
  });

  it("flags an empty statement", () => {
    const warnings = reviewWarnings([makeDraft({ statementLatex: "   " })]);

    expect(warnings.map((warning) => warning.code)).toEqual(["empty-statement"]);
  });

  it("collects unique, sorted flagged question numbers", () => {
    const warnings = reviewWarnings([
      makeDraft({ qNum: 2, answer: "" }),
      makeDraft({ qNum: 1, id: "draft-1", hasDiagram: true }),
      makeDraft({ qNum: 2, id: "draft-2b", statementLatex: "" }),
    ]);

    expect(flaggedQuestionNumbers(warnings)).toEqual([1, 2]);
  });
});

describe("estimateDurationMinutes", () => {
  it("scales 2.4 minutes per question with 30/180 clamps", () => {
    expect(estimateDurationMinutes(1)).toBe(30);
    expect(estimateDurationMinutes(25)).toBe(60);
    expect(estimateDurationMinutes(50)).toBe(120);
    expect(estimateDurationMinutes(75)).toBe(180);
    expect(estimateDurationMinutes(0)).toBe(30);
    expect(estimateDurationMinutes(200)).toBe(180);
  });
});

describe("resolvePaperConfig", () => {
  const drafts = Array.from({ length: 25 }, (_, index) =>
    makeDraft({ qNum: index + 1, id: `draft-${index + 1}` }),
  );

  it("falls back to the file name and the duration estimate", () => {
    const config = resolvePaperConfig(drafts, "JEE Main Shift 1.pdf");

    expect(config.title).toBe("JEE Main Shift 1");
    expect(config.durationMinutes).toBe(60);
    expect(config.marking).toEqual({ correct: 4, incorrect: -1, unattempted: 0 });
  });

  it("lets overrides win and trims the title", () => {
    const config = resolvePaperConfig(drafts, "ignored.pdf", {
      title: "  My Custom Paper  ",
      durationMinutes: 45,
      marking: { correct: 5, incorrect: -2, unattempted: 0 },
    });

    expect(config.title).toBe("My Custom Paper");
    expect(config.durationMinutes).toBe(45);
    expect(config.marking).toEqual({ correct: 5, incorrect: -2, unattempted: 0 });
  });

  it("clamps a wild duration and keeps a fallback title", () => {
    expect(
      resolvePaperConfig(drafts, "paper.pdf", { durationMinutes: 999 })
        .durationMinutes,
    ).toBe(180);
    expect(resolvePaperConfig(drafts, " .pdf").title).toBe("Custom PDF Test");
  });

  it("is applied by buildPaper while 2-arg calls stay valid", () => {
    const paper = buildPaper(drafts, "Plain Title");
    expect(paper.title).toBe("Plain Title");
    expect(paper.durationMinutes).toBe(60);

    const configured = buildPaper(drafts, "Plain Title", {
      durationMinutes: 90,
      marking: { correct: 3, incorrect: -1, unattempted: 0 },
    });
    expect(configured.durationMinutes).toBe(90);
    expect(configured.marking.correct).toBe(3);
  });
});
